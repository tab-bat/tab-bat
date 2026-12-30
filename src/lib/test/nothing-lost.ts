/**
 * "Nothing lost": one randomized harness for everything that merges, orders or syncs. Each
 * layer (the merge of events, a list's record with its places, the background's list sync)
 * plugs its devices in through `Layer`; the harness plays the users, the clocks and the
 * storage locations, and checks after the run, always all of it:
 *
 * - the devices agree on the shared list;
 * - every entry a user made and no user deleted is there, on every device that should have it;
 * - no entry changed its list;
 * - no change is lost: a tab's title, a window's name and the parent an entry was moved to are
 *   not what a user had replaced, what was set last went out, and the newest time holds
 *   (`Changes`);
 * - no read position (cursor) claims a pack whose events are not in the record.
 *
 * What a run does (fixed seeds, so that a failing run can be repeated with its seed):
 *
 * - each device has its own clock: one right, some ahead within the day `MAX_AHEAD_MS` allows,
 *   one beyond it (its changes are held elsewhere until their time comes);
 * - every device has windows and tabs open, opens and closes them, adds, renames, moves and
 *   deletes entries, also in a list of its own that is not shared;
 * - packs reach the other devices late, twice and out of order: through a folder that a sync
 *   program copies between the devices, and through a shared place (`dav`) that fails for a
 *   while, and for a while refuses snapshots only (full), or takes them only in parts (each
 *   whole one too large for it);
 * - a device is removed during the run, and one comes back with an old copy of itself;
 * - the users go on editing while a round awaits a place: a read resolves only after the next
 *   scheduled edit;
 * - a device stops in the middle of a round, as its pack is written (after the round stored
 *   the list's record): it starts again from what it stored.
 *
 * `NOTHING_LOST=long` runs many more seeds and steps.
 */
import { vi } from 'vitest';
import { isRecord, isSnapshotFile, own, parseAs, setOwn } from '../guards';
import { isPartList } from '../sync/split';
import { MemoryStore, type LogCursor } from '../lists/event-log';
import { MAX_AHEAD_MS } from '../limits';
import { applyEvents, type RoomEvent, type RoomState } from '../shared/crdt';
import { listOf } from '../tree/lists';
import { listId } from '../tree/test-tree';
import { Tree } from '../tree/tree';
import { isOpen, ROOT_ID, type ListId, type NodeId, type TreeNode } from '../tree/types';

/** Whether the long run was asked for (`NOTHING_LOST=long`). */
export const LONG = process.env.NOTHING_LOST === 'long';

/** How long one seed may take, as the test's timeout. */
export const TIMEOUT = LONG ? 300_000 : 120_000;

/** The seeds of a test: the given ones, and in the long run many more. */
export function seeds(fast: readonly number[], long = 60): number[] {
  if (!LONG) return [...fast];
  return [...new Set([...fast, ...Array.from({ length: long }, (_, i) => 1000 + i * 7919)])];
}

// --- Randomness ----------------------------------------------------------------------------

export interface Random {
  next(): number;
  int(n: number): number;
  chance(p: number): boolean;
  pick<T>(list: readonly T[]): T;
  shuffle<T>(list: readonly T[]): T[];
}

/** A small seeded random generator (mulberry32), so that a failing run can be repeated. */
export function seeded(seed: number): Random {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)]!,
    shuffle(list) {
      const copy = [...list];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j]!, copy[i]!];
      }
      return copy;
    },
  };
}

// --- What the users did ----------------------------------------------------------------------

/** What of an entry is followed through a run: a tab's title, a window's name, the parent. */
type Followed = 'title' | 'name' | 'parent';

/** One value of a followed part of an entry. */
interface Value {
  /** How often it was set: made with the entry, set by a user, or set again by an old copy. */
  set: number;
  /** The device of the user who set it last. */
  by: string;
  /** A user saw it and put another one in its place, on this device. */
  replacedOn?: string;
}

/**
 * What users set, and what they saw when they did. Which of two changes made at once wins is
 * decided by times this does not know; but what a user saw and replaced was older on every
 * clock, so it can never be what holds at the end. If it is, the change that replaced it is
 * lost, also when all devices agree. Titles and names are given out once each; a parent can be
 * set again (moved away and back), and then either of the two may hold: it is not judged.
 */
export class Changes {
  private readonly values = new Map<string, Map<string, Value>>();

  private of(what: Followed, id: NodeId): Map<string, Value> {
    const key = `${what} ${id}`;
    let values = this.values.get(key);
    if (!values) this.values.set(key, (values = new Map()));
    return values;
  }

  /** A value was set on a device: with the entry, by a user, or again by an old copy. */
  set(what: Followed, id: NodeId, value: string, by: string): void {
    const values = this.of(what, id);
    values.set(value, { set: (values.get(value)?.set ?? 0) + 1, by });
  }

  /** A user replaced the value the device showed by another one. */
  replace(what: Followed, id: NodeId, from: string, to: string, by: string): void {
    const seen = this.of(what, id).get(from);
    if (seen) seen.replacedOn ??= by;
    this.set(what, id, to, by);
  }

  /**
   * A user deleted the entry: what that user changed in it before may not have gone out any
   * more, so that a change made elsewhere can bring it back without it.
   */
  deleted(id: NodeId, by: string): void {
    for (const what of ['title', 'name', 'parent'] as const) {
      for (const value of this.of(what, id).values()) {
        if (value.replacedOn === by) delete value.replacedOn;
      }
    }
  }

  /** What a user set and nobody replaced since: it has to have gone out. */
  *standing(): Generator<{ what: Followed; id: NodeId; value: string; by: string }> {
    for (const [key, values] of this.values) {
      const [what, id] = key.split(' ') as [Followed, NodeId];
      for (const [value, { by, replacedOn }] of values) {
        if (replacedOn === undefined) yield { what, id, value, by };
      }
    }
  }

  /** The device where a user replaced the value for good, if one did. */
  replaced(what: Followed, id: NodeId, value: string): string | undefined {
    const known = this.of(what, id).get(value);
    return known?.set === 1 ? known.replacedOn : undefined;
  }
}

/** A followed part of an entry as text (a window without a name: empty). */
function followed(node: TreeNode, what: Followed): string {
  if (what === 'parent') return node.parentId ?? '';
  return String((node as unknown as Record<string, unknown>)[what] ?? '');
}

/** What is followed of an entry of the shared list. */
const followedOf = (node: TreeNode): Followed[] =>
  node.type === 'window' ? ['name'] : ['title', 'parent'];

/** Every entry a user made (with its list), every one a user deleted, and what users changed. */
export class Ledger {
  readonly made = new Map<NodeId, { list: ListId; by: string }>();
  readonly deleted = new Set<NodeId>();
  readonly changes = new Changes();
}

// --- The world ------------------------------------------------------------------------------

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** A list id as the sync takes it, for the list all devices share. */
export const SHARED_LIST = listId('0a0b0c0d-1111-2222-3333-444455556666');

export interface Device {
  readonly name: string;
  /** Its tree as it is now (a device that comes back old has another one). */
  readonly tree: Tree;
  /** One sync round. */
  round(): Promise<void>;
  /** What its record of the shared list holds now, for the check of its cursors. */
  record?(): Promise<HeldRecord | undefined>;
  /** A copy of itself, to come back to later (old). */
  save?(): Promise<unknown>;
  restore?(saved: unknown): Promise<void>;
  /** Another device was removed here (by the user, or learnt from elsewhere). */
  removed?(member: string): Promise<void>;
  /**
   * The background stopped (its round is abandoned where it was): it starts again from what
   * it stored. A device without it never stops.
   */
  restart?(): Promise<void>;
}

/** What a record of a list holds: how far it read each place, its state and what it holds. */
export interface HeldRecord {
  cursors: Record<string, LogCursor>;
  state: RoomState;
  ahead?: RoomEvent[];
}

export interface Layer {
  name: string;
  /** The list the shared entries are in (a layer without lists: the first list). */
  list: ListId;
  /** Whether devices have a list of their own beside the shared one. */
  ownLists: boolean;
  /** Whether entries can be open (device-only state the layer keeps). */
  open: boolean;
  /** Whether a round awaits places (and users can edit in between). */
  places: boolean;
  /** Makes a device; `world` gives its places, its clock and the users. */
  create(name: string, world: World): Promise<Device>;
  /** The events of a pack as written, for the check of the cursors. */
  openPack?(data: string): Promise<RoomEvent[]>;
  /** Called once after the run, also when it failed. */
  dispose?(): Promise<void>;
}

export interface RunOptions {
  seed: number;
  /** How many steps; one step: time passes, users edit, one device syncs. */
  steps?: number;
}

/** What a run found. Empty `problems`: nothing lost. */
export interface Outcome {
  problems: string[];
  /** What happened, for a failing seed. */
  trace: string[];
  /** Event files tidied away in the places. */
  pruned: number;
}

/** The four devices: their clocks' offsets, and their parts in the run. */
const DEVICES = [
  { name: 'a', offset: 0 },
  // Beyond the bound: what it changes is held elsewhere until its time comes.
  { name: 'b', offset: MAX_AHEAD_MS + 6 * HOUR },
  // Comes back old.
  { name: 'c', offset: 5 * HOUR },
  // Ahead within the bound; removed during the run.
  { name: 'd', offset: MAX_AHEAD_MS - HOUR },
] as const;
const COMES_BACK_OLD = 'c';
/** New to the list at the end: it reads what the places have then. */
const LATE = 'e';
const REMOVED = 'd';

/**
 * The world of one run: the time, the devices' clocks, the users, the places and what went
 * through them.
 */
export class World {
  readonly rng: Random;
  readonly ledger = new Ledger();
  readonly trace: string[] = [];
  readonly problems: string[] = [];
  /** The time of the world; each device's clock is off by its offset. */
  wall = Date.UTC(2026, 0, 1);
  step = 0;
  readonly folder: SyncedFolder;
  readonly dav: SharedPlace;
  /** Packs handed from device to device, for a layer without places. */
  readonly bus: Bus<RoomEvent[]>;
  /** Event files tidied away in the places. */
  pruned = 0;
  /** The devices that read the list now (not removed): those tidying up waits for. */
  readonly members = new Set<string>();
  /** Every pack written into a place, by `member/seq`: the first text written. */
  readonly archive = new Map<string, string>();
  /** The device whose round runs: users edit it while a place is read. */
  private current: Device | undefined;
  private editsInRound = 0;
  /** Set while the round that runs is to stop at its first pack: ends it there. */
  private stopNow: (() => void) | undefined;
  interleave = true;
  /** The end of the run: everything still on its way arrives. */
  settling = false;
  private made = 0;
  private renamed = 0;
  private chromeIds = 1;

  constructor(
    seed: number,
    readonly layer: Layer,
  ) {
    this.rng = seeded(seed);
    this.folder = new SyncedFolder(this);
    this.dav = new SharedPlace(this);
    this.bus = new Bus(this);
  }

  offset(name: string): number {
    return DEVICES.find((d) => d.name === name)?.offset ?? 0;
  }

  /** The device's clock becomes `Date.now()`. */
  at(name: string): void {
    vi.setSystemTime(this.wall + this.offset(name));
  }

  /**
   * Runs a device's round; while it awaits a place, its user may edit. Now and then the
   * device stops as its round writes its first pack (`beforeWrite`), and starts again.
   */
  async round(device: Device): Promise<void> {
    this.at(device.name);
    this.current = device;
    this.editsInRound = 0;
    let stopped = false;
    try {
      const stop =
        device.restart && this.interleave && this.rng.chance(0.1)
          ? new Promise<void>((resolve) => {
              this.stopNow = () => {
                stopped = true;
                resolve();
              };
            })
          : undefined;
      await (stop ? Promise.race([device.round(), stop]) : device.round());
    } finally {
      this.current = undefined;
      this.stopNow = undefined;
    }
    if (stopped) {
      this.trace.push(`${device.name}: stops while it writes a pack`);
      await device.restart!();
    }
    await this.checkCursors(device);
    await this.checkSnapshots();
  }

  /**
   * A place is read: before the read resolves, the user of the device whose round runs may
   * edit (as a step in the queue between the round's awaits would).
   */
  beforeRead(): void {
    const device = this.current;
    if (!device || !this.interleave || this.editsInRound >= 3) return;
    if (!this.rng.chance(0.08)) return;
    this.editsInRound++;
    this.trace.push(`  (during ${device.name}'s round)`);
    this.edit(device);
    this.at(device.name);
  }

  /**
   * Before a place writes: a pack of the device whose round is to stop is never written, and
   * that round never goes on (the background stopped there).
   */
  beforeWrite(path: string): Promise<void> {
    const stop = this.stopNow;
    const device = this.current?.name;
    if (!stop || !device || !path.includes(`/events/${device}/`)) return Promise.resolve();
    this.stopNow = undefined;
    stop();
    return new Promise<void>(() => undefined);
  }

  /** A pack was written into a place: noted, and a number used twice is a problem. */
  wrote(path: string, text: string): void {
    const part = /^lists\/[^/]+\/snapshots\/[^/]+\/([0-9a-f]{64})\.part$/.exec(path);
    if (part) this.parts.set(part[1]!, text);
    const snapshot = /^lists\/([^/]+)\/snapshots\/([^/]+)\.json$/.exec(path);
    if (snapshot && snapshot[1] === this.layer.list) this.snapshots.push({ path, text });
    const match = /^lists\/([^/]+)\/events\/([^/]+)\/(\d+)\.json$/.exec(path);
    if (!match || match[1] !== this.layer.list) return;
    const key = `${match[2]}/${Number(match[3])}`;
    const before = this.archive.get(key);
    if (before === undefined) this.archive.set(key, text);
    else if (before !== text) this.problem(`pack ${key} written twice with different events`);
  }

  /** Every event that went out so far (into a place, or handed over). */
  async sent(): Promise<RoomEvent[]> {
    const open = this.layer.openPack;
    if (!open) return this.bus.sent.flat();
    const events: RoomEvent[] = [];
    for (const data of this.archive.values()) events.push(...(await open(data)));
    return events;
  }

  problem(text: string): void {
    if (!this.problems.includes(text)) this.problems.push(text);
  }

  // --- Users ----------------------------------------------------------------------------------

  /** A new entry of the shared list, with what is followed of it. */
  private noteMade(device: Device, id: NodeId): void {
    this.ledger.made.set(id, { list: this.layer.list, by: device.name });
    const node = device.tree.require(id);
    for (const what of followedOf(node)) {
      this.ledger.changes.set(what, id, followed(node, what), device.name);
    }
  }

  /** A title or name no other change gives, so that the end tells which one holds. */
  private rename(device: Device, node: TreeNode, what: 'title' | 'name', text: string): string {
    const to = `${text}@${this.step}.${this.renamed++}`;
    this.ledger.changes.replace(what, node.id, followed(node, what), to, device.name);
    return to;
  }

  /**
   * What a copy of a device holds that never went out: sent when the copy comes back, with a
   * time of then, it may win over what replaced it elsewhere meanwhile.
   */
  async unsent(device: Device): Promise<{ what: Followed; id: NodeId; value: string }[]> {
    const state = (await device.record?.())?.state;
    const out: { what: Followed; id: NodeId; value: string }[] = [];
    for (const node of listNodes(device.tree, this.layer.list)) {
      const known = state?.get(node.id);
      // New in the copy: all of it goes out again, also a name it does not have.
      const isNew = known === undefined;
      for (const what of followedOf(node)) {
        const value = followed(node, what);
        // On the top level as its parent is gone: no one moved it there.
        if (value === ROOT_ID) continue;
        const there =
          what === 'parent' ? known?.place?.value.parent : own(known?.fields ?? {}, what)?.value;
        if (isNew || value !== String(there ?? '')) out.push({ what, id: node.id, value });
      }
    }
    return out;
  }

  private newId(by: string): NodeId {
    return `${by}${this.made++}`;
  }

  private chromeId(): number {
    return this.chromeIds++;
  }

  /** The device's first window of its own list, made when missing. */
  private ownWindow(device: Device): NodeId {
    const id = `own-${device.name}`;
    if (!device.tree.get(id)) {
      device.tree.insert(
        { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: listId(id) },
        ROOT_ID,
      );
      this.ledger.made.set(id, { list: listId(id), by: device.name });
    }
    return id;
  }

  /** One thing a user does on a device. */
  edit(device: Device): void {
    this.at(device.name);
    const tree = device.tree;
    const list = this.layer.list;
    const nodes = [...listNodes(tree, list)];
    const windows = nodes.filter((n) => n.type === 'window');
    const tabs = nodes.filter((n) => n.type === 'tab');
    const r = this.rng.next();
    const say = (what: string) => this.trace.push(`${device.name}: ${what}`);
    if (windows.length === 0 || r < 0.1) {
      const id = this.newId(device.name);
      const open = this.layer.open && this.rng.chance(0.5);
      tree.insert(
        {
          id,
          type: 'window',
          chromeWindowId: open ? this.chromeId() : null,
          createdAt: this.wall,
          listId: list,
        },
        ROOT_ID,
      );
      this.noteMade(device, id);
      say(`window ${id}${open ? ' (open)' : ''}`);
    } else if (r < 0.4) {
      const id = this.newId(device.name);
      // Under a window, or under a tab (a tree of tabs).
      const parent = tabs.length > 0 && this.rng.chance(0.3) ? this.rng.pick(tabs) : null;
      const window = parent ? windowOf(tree, parent.id) : this.rng.pick(windows);
      const open = this.layer.open && isOpen(window) && this.rng.chance(0.6);
      tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: open ? this.chromeId() : null,
          url: `https://${id}`,
          title: id,
          pinned: false,
          active: false,
        },
        parent?.id ?? window.id,
      );
      this.noteMade(device, id);
      say(`tab ${id} in ${parent?.id ?? window.id}${open ? ' (open)' : ''}`);
    } else if (r < 0.55 && tabs.length > 0) {
      const tab = this.rng.pick(tabs);
      // Its place in the queue as well, which several devices change at once.
      const queueOrder = this.step % 3 === 0 ? undefined : (this.step % 7) / 2;
      const title = this.rename(device, tab, 'title', tab.id);
      tree.update(tab.id, { title, queueOrder } as never);
      say(`rename ${tab.id} to ${title}`);
    } else if (r < 0.6) {
      const window = this.rng.pick(windows);
      const name = this.rename(device, window, 'name', 'w');
      tree.update(window.id, { name } as never);
      say(`name ${window.id} ${name}`);
    } else if (r < 0.72 && tabs.length > 0) {
      const tab = this.rng.pick(tabs);
      const targets = [...windows, ...tabs].filter(
        (n) => n.id !== tab.id && !tree.descendantsOf(tab.id).some((d) => d.id === n.id),
      );
      if (targets.length === 0) return;
      const target = this.rng.pick(targets);
      if (target.id !== tab.parentId) {
        this.ledger.changes.replace('parent', tab.id, tab.parentId!, target.id, device.name);
      }
      tree.move(tab.id, target.id, this.rng.int(target.children.length + 1));
      say(`move ${tab.id} to ${target.id}`);
    } else if (r < 0.8 && this.layer.open) {
      // Opening or closing a window, as the browser does (device-only).
      const window = this.rng.pick(windows);
      if (isOpen(window)) {
        for (const node of [window, ...tree.descendantsOf(window.id)]) closeNode(tree, node);
        say(`close ${window.id}`);
      } else {
        tree.update(window.id, { chromeWindowId: this.chromeId() } as never);
        say(`open ${window.id}`);
      }
    } else if (r < 0.92) {
      // Deleted by the user: with what is below it here.
      const node = this.rng.chance(0.7) && tabs.length > 0 ? this.rng.pick(tabs) : null;
      const gone = node ?? this.rng.pick(windows);
      for (const n of [gone, ...tree.descendantsOf(gone.id)]) {
        this.ledger.deleted.add(n.id);
        this.ledger.changes.deleted(n.id, device.name);
      }
      tree.remove(gone.id);
      say(`delete ${gone.id}`);
    } else if (this.layer.ownLists) {
      const window = this.ownWindow(device);
      const id = this.newId(device.name);
      tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url: `https://${id}`,
          title: id,
          pinned: false,
          active: false,
        },
        window,
      );
      this.ledger.made.set(id, { list: listId(window), by: device.name });
      say(`own tab ${id}`);
    }
  }

  // --- Checks ---------------------------------------------------------------------------------

  /** No cursor claims a pack whose events the record does not hold. */
  async checkCursors(device: Device): Promise<void> {
    if (!device.record || !this.layer.openPack) return;
    const record = await device.record();
    if (!record) return;
    const holds = structuredClone(record.state);
    applyEvents(holds, record.ahead ?? []);
    // A record's state only grows: a pack found in it once stays in it (until the device comes
    // back old, which forgets this).
    const checked = this.checked.get(device.name) ?? new Map<string, number>();
    this.checked.set(device.name, checked);
    for (const [place, cursor] of Object.entries(record.cursors)) {
      for (const [member, upTo] of Object.entries(cursor)) {
        if (member === '@pos') continue;
        const from = checked.get(`${place}|${member}`) ?? 0;
        for (let seq = from + 1; seq <= upTo; seq++) {
          const data = this.archive.get(`${member}/${seq}`);
          if (data === undefined) {
            this.problem(`${device.name} claims ${member}/${seq} in ${place}, never written`);
            continue;
          }
          const events = await this.layer.openPack(data);
          if (applyEvents(structuredClone(holds), events)) {
            this.problem(`${device.name} claims ${member}/${seq} in ${place} without its events`);
          }
        }
        checked.set(`${place}|${member}`, Math.max(from, upTo));
      }
    }
  }

  /** Snapshots written and not checked yet. */
  private snapshots: { path: string; text: string }[] = [];
  /** Parts of snapshots written, by their digest. */
  private readonly parts = new Map<string, string>();

  /** No snapshot claims a pack whose events it does not hold. */
  async checkSnapshots(): Promise<void> {
    const open = this.layer.openPack;
    const written = this.snapshots;
    this.snapshots = [];
    if (!open) return;
    for (const { path, text } of written) {
      const writer = /\/snapshots\/([^/]+)\.json$/.exec(path)![1]!;
      // One in parts: its parts were written before it, and make it whole.
      const listed = parseAs(
        text,
        (value: unknown): value is { parts: string[] } =>
          isRecord(value) && value.v === 2 && isPartList(value.parts),
      );
      const pieces = listed?.parts.map((digest) => this.parts.get(digest));
      if (pieces?.some((piece) => piece === undefined)) {
        this.problem(`snapshot ${path} names a part never written`);
        continue;
      }
      const file = parseAs(pieces ? pieces.join('') : text, isSnapshotFile);
      if (!file) {
        this.problem(`snapshot ${path} does not read as one`);
        continue;
      }
      const holds: RoomState = new Map();
      applyEvents(holds, await open(file.data));
      // A device's state only grows: what one of its snapshots held, the next holds too.
      const checked = this.checked.get(`snapshot ${writer}`) ?? new Map<string, number>();
      this.checked.set(`snapshot ${writer}`, checked);
      for (const [member, upTo] of Object.entries(file.cursor)) {
        if (member === '@pos') continue;
        const from = checked.get(member) ?? 0;
        for (let seq = from + 1; seq <= upTo; seq++) {
          const data = this.archive.get(`${member}/${seq}`);
          if (data === undefined) {
            this.problem(`snapshot ${path} claims ${member}/${seq}, never written`);
          } else if (applyEvents(structuredClone(holds), await open(data))) {
            this.problem(`snapshot ${path} claims ${member}/${seq} without its events`);
          }
        }
        checked.set(member, Math.max(from, upTo));
      }
    }
  }

  /** Per device, place and member: how far its cursor was found true. */
  readonly checked = new Map<string, Map<string, number>>();
}

/** The nodes of a list below its top level, in tree order. */
function* listNodes(tree: Tree, list: ListId): Generator<TreeNode> {
  for (const id of tree.root.children) {
    if (listOf(tree.map, id) !== list) continue;
    yield tree.require(id);
    yield* tree.descendantsOf(id);
  }
}

function windowOf(tree: Tree, id: NodeId): TreeNode {
  let node = tree.require(id);
  while (node.parentId !== ROOT_ID) node = tree.require(node.parentId!);
  return node;
}

function closeNode(tree: Tree, node: TreeNode): void {
  if (node.type === 'window') tree.update(node.id, { chromeWindowId: null } as never);
  if (node.type === 'tab') tree.update(node.id, { chromeTabId: null } as never);
}

/** What the browser does when the sync says to close: the entries are no longer open. */
export function closeInBrowser(tree: Tree, close: { windows: number[]; tabs: number[] }): void {
  for (const node of [...tree.all()]) {
    const closes =
      (node.type === 'window' && close.windows.includes(node.chromeWindowId!)) ||
      (node.type === 'tab' && close.tabs.includes(node.chromeTabId!));
    if (!closes) continue;
    for (const shut of [node, ...tree.descendantsOf(node.id)]) closeNode(tree, shut);
  }
}

/** The shared part of a list in a tree: each entry's place and shared fields. */
export function shape(tree: Tree, list: ListId): Record<NodeId, unknown> {
  const out: Record<NodeId, unknown> = {};
  for (const node of listNodes(tree, list)) {
    const fields = node as unknown as Record<string, unknown>;
    setOwn(out, node.id, {
      parent: node.parentId,
      children: node.children,
      title: fields.title,
      url: fields.url,
      name: fields.name,
    });
  }
  return out;
}

// --- Places ----------------------------------------------------------------------------------

interface FileOp {
  order: number;
  from: string;
  to: string;
  path: string;
  /** Undefined: deleted. */
  text: string | undefined;
  due: number;
}

/**
 * A folder that a sync program copies between devices: each device writes into its own copy
 * at once; the others get each file late, in any order, some twice. A file overwritten (a
 * snapshot) reaches a copy as its newest version: an older one arriving late is not taken.
 */
export class SyncedFolder {
  private readonly copies = new Map<string, FolderCopy>();
  private transit: FileOp[] = [];
  private order = 0;
  /** Per copy and path: the newest change taken. */
  private readonly taken = new Map<string, number>();

  constructor(private readonly world: World) {}

  copy(device: string): FolderCopy {
    let copy = this.copies.get(device);
    if (!copy) {
      copy = new FolderCopy(this.world, this, device);
      // A device new to the folder gets what is there now.
      const source = [...this.copies.values()][0];
      if (source) for (const [path, text] of source.files) copy.files.set(path, text);
      this.copies.set(device, copy);
    }
    return copy;
  }

  spread(from: string, path: string, text: string | undefined): void {
    const order = this.order++;
    for (const to of this.copies.keys()) {
      if (to === from) continue;
      this.transit.push({
        order,
        from,
        to,
        path,
        text,
        due: this.world.step + this.world.rng.int(6),
      });
    }
  }

  /** The sync program at work: some of what is due arrives, in any order, some twice. */
  deliver(all = false): void {
    const rng = this.world.rng;
    const due = this.transit.filter((op) => all || op.due <= this.world.step);
    const now = all ? due : due.filter(() => rng.chance(0.7));
    for (const op of all ? now : rng.shuffle(now)) {
      const key = `${op.to}|${op.path}`;
      if ((this.taken.get(key) ?? -1) <= op.order) {
        this.taken.set(key, op.order);
        const copy = this.copies.get(op.to)!;
        if (op.text === undefined) copy.files.delete(op.path);
        else copy.files.set(op.path, op.text);
      }
    }
    // Some arrive twice: they stay in transit once more.
    const twice = all ? [] : now.filter(() => rng.chance(0.1));
    this.transit = [
      ...this.transit.filter((op) => !now.includes(op)),
      ...twice.map((op) => ({ ...op, due: this.world.step + 1 + rng.int(3) })),
    ];
  }

  get pending(): number {
    return this.transit.length;
  }
}

/**
 * Packs handed to every other device directly (a layer without places): late, in any order,
 * some twice.
 */
export class Bus<T> {
  private readonly members = new Set<string>();
  private transit: { to: string; item: T; due: number }[] = [];

  constructor(private readonly world: World) {}

  /** Everything handed over so far. */
  readonly sent: T[] = [];

  /** A device joins; one joining late gets everything sent before. */
  join(member: string): void {
    this.members.add(member);
    for (const item of this.sent) this.transit.push({ to: member, item, due: this.world.step });
  }

  send(from: string, item: T): void {
    this.sent.push(item);
    for (const to of this.members) {
      if (to !== from) {
        this.transit.push({ to, item, due: this.world.step + this.world.rng.int(6) });
      }
    }
  }

  /** What arrives for a device now; with `all`, everything still on its way. */
  receive(to: string, all = false): T[] {
    const rng = this.world.rng;
    const now = this.transit.filter(
      (op) => op.to === to && (all || (op.due <= this.world.step && rng.chance(0.7))),
    );
    const twice = all ? [] : now.filter(() => rng.chance(0.1));
    this.transit = [
      ...this.transit.filter((op) => !now.includes(op)),
      ...twice.map((op) => ({ ...op, due: this.world.step + 1 + rng.int(3) })),
    ];
    return rng.shuffle(now.map((op) => op.item));
  }
}

const isEventFile = (path: string) => /^lists\/[^/]+\/events\/[^/]+\/\d+\.json$/.test(path);

/** One device's copy of the synced folder. */
class FolderCopy extends MemoryStore {
  constructor(
    private readonly world: World,
    private readonly folder: SyncedFolder,
    readonly owner: string,
  ) {
    super();
  }
  override async get(path: string) {
    this.world.beforeRead();
    return super.get(path);
  }
  override async list(path: string) {
    this.world.beforeRead();
    return super.list(path);
  }
  override async put(path: string, text: string) {
    await this.world.beforeWrite(path);
    this.world.wrote(path, text);
    await super.put(path, text);
    this.folder.spread(this.owner, path, text);
  }
  override async delete(path: string) {
    const gone = [...this.files.keys()].filter((k) => k === path || k.startsWith(`${path}/`));
    this.world.pruned += gone.filter(isEventFile).length;
    await super.delete(path);
    for (const key of gone) this.folder.spread(this.owner, key, undefined);
  }
  override async move(from: string, to: string) {
    const moved = [...this.files].filter(([k]) => k === from || k.startsWith(`${from}/`));
    await super.move(from, to);
    for (const [key, text] of moved) {
      this.folder.spread(this.owner, key, undefined);
      this.folder.spread(this.owner, to + key.slice(from.length), text);
    }
  }
}

/** A place all devices write into directly (WebDAV), which fails for a while now and then. */
export class SharedPlace extends MemoryStore {
  /** Down until this step. */
  downUntil = -1;
  /**
   * Refusing snapshots until this step: all of them (full) when it is even, else each whole
   * one as too large (413), so that they go in parts.
   */
  fullUntil = -1;
  constructor(private readonly world: World) {
    super();
  }
  get down(): boolean {
    return this.world.step < this.downUntil;
  }
  private check(): void {
    if (this.down) throw new Error('offline');
  }
  override async get(path: string) {
    this.world.beforeRead();
    this.check();
    return super.get(path);
  }
  override async list(path: string) {
    this.world.beforeRead();
    this.check();
    return super.list(path);
  }
  override async stat(path: string) {
    this.check();
    return super.stat(path);
  }
  override async put(path: string, text: string) {
    this.check();
    await this.world.beforeWrite(path);
    if (this.world.step < this.fullUntil && path.includes('/snapshots/')) {
      if (this.fullUntil % 2 === 0) throw new Error('507 Insufficient Storage');
      // A list of two parts fits, a whole snapshot does not.
      if (path.endsWith('.json') && text.length > 200) {
        throw Object.assign(new Error('PUT: 413'), { status: 413 });
      }
    }
    this.world.wrote(path, text);
    return super.put(path, text);
  }
  override async delete(path: string) {
    this.check();
    this.world.pruned += [...this.files.keys()].filter(
      (k) => (k === path || k.startsWith(`${path}/`)) && isEventFile(k),
    ).length;
    return super.delete(path);
  }
  override async makeFolders() {
    this.check();
  }
  override async move(from: string, to: string) {
    this.check();
    return super.move(from, to);
  }
}

// --- Mistakes, to test the harness itself -----------------------------------------------------

/**
 * The layer with a mistake in it: what users changed since a device's last round is taken back
 * before its next one, so that it never goes out. All devices agree, and no entry is missing.
 */
export function takingBack(layer: Layer, what: Followed): Layer {
  return {
    ...layer,
    async create(name, world) {
      const device = await layer.create(name, world);
      const last = new Map<NodeId, string>();
      const note = () => {
        last.clear();
        for (const node of listNodes(device.tree, layer.list)) {
          if (followedOf(node).includes(what)) last.set(node.id, followed(node, what));
        }
      };
      return {
        ...device,
        get tree() {
          return device.tree;
        },
        async round() {
          const { tree } = device;
          for (const [id, value] of last) {
            const node = tree.get(id);
            if (!node || followed(node, what) === value) continue;
            if (what !== 'parent') tree.update(id, { [what]: value || undefined } as never);
            else if (tree.get(value) && !tree.descendantsOf(id).some((d) => d.id === value)) {
              tree.move(id, value);
            }
          }
          await device.round();
          note();
        },
        async restore(saved) {
          await device.restore?.(saved);
          note();
        },
      };
    },
  };
}

/** The layer with another mistake: at the end every tab shows the title it was made with. */
export function showingFirstTitles(layer: Layer): Layer {
  return {
    ...layer,
    async create(name, world) {
      const device = await layer.create(name, world);
      return {
        ...device,
        get tree() {
          if (!world.settling) return device.tree;
          const nodes = [...device.tree.all()];
          return Tree.fromNodes(
            nodes.map((node) => (node.type === 'tab' ? { ...node, title: node.id } : node)),
          );
        },
      };
    },
  };
}

// --- The run ---------------------------------------------------------------------------------

/** What happened in a run, as the message of a failing check. */
export function report(outcome: Outcome): string {
  return outcome.trace.join('\n');
}

/**
 * Runs one seed on a layer: users, clocks, places and devices as described at the top, then
 * everything is delivered, time passes beyond what is held, every device syncs, and the
 * checks run.
 */
export async function runNothingLost(layer: Layer, options: RunOptions): Promise<Outcome> {
  const steps = options.steps ?? (LONG ? 160 : 50);
  const world = new World(options.seed, layer);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    await run(world, layer, steps);
  } catch (error) {
    world.problem(`the run threw: ${error instanceof Error ? error.stack : String(error)}`);
  } finally {
    vi.useRealTimers();
    await layer.dispose?.();
  }
  return { problems: world.problems, trace: world.trace, pruned: world.pruned };
}

async function run(world: World, layer: Layer, steps: number): Promise<void> {
  const rng = world.rng;
  const devices = new Map<string, Device>();
  for (const { name } of DEVICES) {
    world.at(name);
    world.bus.join(name);
    world.members.add(name);
    devices.set(name, await layer.create(name, world));
  }
  const live = () => [...devices.values()];
  // Everyone starts with something open.
  for (const device of live()) {
    world.edit(device);
    world.edit(device);
  }
  const removeAt = Math.floor(steps * 0.4);
  const saveAt = Math.floor(steps * 0.2);
  const backAt = Math.floor(steps * 0.65);
  let saved: unknown;
  let unsent: Awaited<ReturnType<World['unsent']>> = [];
  const settleOne = async (device: Device) => {
    // Its last round with every place there, so that what it made is out.
    const { downUntil, fullUntil } = world.dav;
    world.dav.downUntil = -1;
    world.dav.fullUntil = -1;
    world.interleave = false;
    await world.round(device);
    world.interleave = true;
    world.dav.downUntil = downUntil;
    world.dav.fullUntil = fullUntil;
  };

  for (world.step = 0; world.step < steps; world.step++) {
    world.wall += rng.int(40) * MINUTE;
    if (layer.places && !world.dav.down && rng.chance(0.05)) {
      world.dav.downUntil = world.step + 1 + rng.int(8);
      world.trace.push(`dav down until step ${world.dav.downUntil}`);
    }
    if (layer.places && world.step >= world.dav.fullUntil && rng.chance(0.05)) {
      world.dav.fullUntil = world.step + 1 + rng.int(8);
      const how = world.dav.fullUntil % 2 === 0 ? 'refuses snapshots' : 'takes snapshots in parts';
      world.trace.push(`dav ${how} until step ${world.dav.fullUntil}`);
    }
    const old = devices.get(COMES_BACK_OLD);
    if (world.step === saveAt && old?.save) {
      world.at(old.name);
      saved = await old.save();
      unsent = await world.unsent(old);
      world.trace.push(`${old.name} saved`);
    }
    if (world.step === backAt && old?.restore && saved !== undefined) {
      await settleOne(old);
      world.at(old.name);
      await old.restore(saved);
      // Its own list goes nowhere else: what was made in it since the copy is gone with it.
      for (const [id, made] of world.ledger.made) {
        if (made.by === old.name && made.list !== layer.list && !old.tree.get(id)) {
          world.ledger.deleted.add(id);
        }
      }
      for (const { what, id, value } of unsent) {
        world.ledger.changes.set(what, id, value, old.name);
      }
      world.trace.push(`${old.name} comes back old`);
    }
    const leaving = devices.get(REMOVED);
    if (world.step === removeAt && leaving) {
      await settleOne(leaving);
      devices.delete(REMOVED);
      world.members.delete(REMOVED);
      for (const device of live()) {
        world.at(device.name);
        await device.removed?.(REMOVED);
      }
      world.trace.push(`${REMOVED} removed`);
    }
    const device = rng.pick(live());
    for (let i = rng.int(3); i > 0; i--) world.edit(device);
    if (rng.chance(0.2)) world.edit(rng.pick(live()));
    world.trace.push(`${device.name}: round`);
    await world.round(device);
    world.folder.deliver();
  }

  // Every place is there and everything arrives: everyone syncs what is left; then the times
  // held come, and everyone syncs again.
  world.trace.push('settle');
  world.settling = true;
  world.interleave = false;
  world.dav.downUntil = -1;
  world.dav.fullUntil = -1;
  const all = async () => {
    for (const device of live()) {
      world.folder.deliver(true);
      await world.round(device);
    }
    world.wall += MINUTE;
  };
  await all();
  world.wall += 2 * MAX_AHEAD_MS;
  for (let i = 0; i < 3; i++) await all();
  // What those rounds stamped on a clock ahead has its time come too.
  world.wall += 2 * MAX_AHEAD_MS;
  for (let i = 0; i < 2; i++) await all();
  world.folder.deliver(true);
  // And a device new to the list reads it from what the places have now.
  world.at(LATE);
  world.bus.join(LATE);
  world.members.add(LATE);
  const late = await layer.create(LATE, world);
  for (let i = 0; i < 2; i++) {
    world.folder.deliver(true);
    await world.round(late);
  }
  check(world, [...live(), late]);
  await checkChanges(world, live()[0]!);
}

/**
 * No change of a user is lost, on the first device (they agree, `check`):
 * - what holds is not something a user had replaced;
 * - what was set last on a device went out, whether it won or not;
 * - of the titles and names that went out, the one with the newest time holds.
 */
async function checkChanges(world: World, device: Device): Promise<void> {
  const { changes, deleted } = world.ledger;
  const newest = new Map<string, { hlc: string; value: string }>();
  const out = new Set<string>();
  for (const { node, hlc, fields, place } of await world.sent()) {
    if (place) out.add(`parent ${node} ${place.parent}`);
    for (const what of ['title', 'name'] as const) {
      if (!fields || !Object.hasOwn(fields, what)) continue;
      const value = String(fields[what] ?? '');
      out.add(`${what} ${node} ${value}`);
      const key = `${what} ${node}`;
      if (hlc > (newest.get(key)?.hlc ?? '')) newest.set(key, { hlc, value });
    }
  }
  for (const node of listNodes(device.tree, world.layer.list)) {
    for (const what of followedOf(node)) {
      const value = followed(node, what);
      const by = changes.replaced(what, node.id, value);
      if (by !== undefined) {
        world.problem(`${what} of ${node.id}: ${value || 'none'} is back, replaced on ${by}`);
      }
      const last = newest.get(`${what} ${node.id}`)?.value;
      if (last !== undefined && last !== value) {
        world.problem(`${what} of ${node.id}: ${value || 'none'} holds, the newest is ${last}`);
      }
    }
  }
  for (const { what, id, value, by } of changes.standing()) {
    if (deleted.has(id) || out.has(`${what} ${id} ${value}`)) continue;
    world.problem(`${what} of ${id}: ${value || 'none'}, set on ${by}, never went out`);
  }
}

/** The checks of a run's end. */
function check(world: World, devices: Device[]): void {
  const list = world.layer.list;
  const [first, ...rest] = devices;
  const expected = shape(first!.tree, list);
  // A run that ends with (almost) nothing, or whose cursors were never checked, proves nothing.
  if (Object.keys(expected).length < 5) world.problem('the shared list is (almost) empty');
  if (world.layer.openPack && world.checked.size === 0) world.problem('no cursor was checked');
  for (const device of rest) {
    const got = shape(device.tree, list);
    const differ = [...new Set([...Object.keys(expected), ...Object.keys(got)])].filter(
      (id) => JSON.stringify(own(expected, id)) !== JSON.stringify(own(got, id)),
    );
    for (const id of differ.slice(0, 3)) {
      world.problem(
        `${device.name} and ${first!.name} do not agree on ${id}: ` +
          `${JSON.stringify(own(got, id))} / ${JSON.stringify(own(expected, id))}`,
      );
    }
  }
  for (const device of devices) {
    for (const [id, { list: madeIn, by }] of world.ledger.made) {
      if (world.ledger.deleted.has(id)) continue;
      // A list of its own is only on the device that has it.
      if (madeIn !== list && by !== device.name) continue;
      if (!device.tree.get(id)) world.problem(`${id} (by ${by}) lost on ${device.name}`);
    }
    for (const node of device.tree.all()) {
      const madeIn = world.ledger.made.get(node.id)?.list;
      if (madeIn === undefined || node.id === ROOT_ID) continue;
      const now = listOf(device.tree.map, node.id);
      if (now !== madeIn) world.problem(`${node.id} changed list on ${device.name}: ${now}`);
    }
  }
}
