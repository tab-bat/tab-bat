/**
 * One list on this device as the sync sees it: the state of its events, what was last
 * agreed with it, how far each place was read, and packs not yet sent everywhere. A round
 * reads what is new, brings it into the tree (only this list), and writes what changed here.
 *
 * No browser in here: the tree, the places (`EventLog`) and sealing come from outside.
 */
import { errorKind } from '../diagnostics';
import { MAX_HELD_AHEAD, MAX_PACK_CHARS } from '../limits';
import { applyShared, type Applied } from '../shared/apply';
import {
  agreeWhereSame,
  applyEvents,
  Clock,
  completeKnown,
  diffEvents,
  materialize,
  project,
  projections,
  sameProjection,
  stateEvents,
  type Projection,
  type RoomEvent,
  type RoomState,
  type SharedNode,
} from '../shared/crdt';
import type { Tree } from '../tree/tree';
import { topLevelIn } from '../tree/lists';
import { isOpen, type ListId, type NodeId } from '../tree/types';
import { PackTaken, type EventLog, type LogCursor, type Pack } from './event-log';
import {
  keepTakenOut,
  leavingArchive,
  letBackIn,
  rememberAgain,
  rememberPruned,
  sayThereAgain,
  soundPruned,
  takeBackDeletions,
  type PrunedWindow,
} from './archive-return';
import { bringBack } from './bring-back';
import { goneWithList, type Restored } from './restored';
import { listTree, listView, mergeList, withoutForeign } from './list-tree';
import { SyncError } from '../sync/format';
import type { SyncTarget } from '../settings';
import { isDeviceId, isSnapshotFile, parseAs, type DeviceId } from '../guards';
import { isKnown, UNKNOWN, unknownOnError, type Unknown } from '../unknown';

export interface ListRecord {
  listId: ListId;
  /** This device, numbering its packs. */
  member: DeviceId;
  seq: number;
  state: RoomState;
  known: Map<NodeId, Projection>;
  /** Per place: how far it was read. */
  cursors: Record<PlaceId, LogCursor>;
  /** Packs written here, kept until every place has them. */
  packs: { seq: number; data: string }[];
  /** Per place: the highest of this device's packs it has. */
  sent: Record<PlaceId, number>;
  /** Not yet taken into the tree (new here). */
  fresh: boolean;
  /** Deleted there, open here: kept until the browser closed them (0.30.1). */
  pending: NodeId[];
  /** Whether it was active here at the last round (loaded into the tree). */
  active?: boolean;
  /** When this device last wrote its snapshot, and how many packs came since. */
  snapshotAt?: number;
  packsSince?: number;
  /** Places where writing the last snapshot failed: they get it in the next round. */
  snapshotOwed?: PlaceId[];
  /**
   * Places still to be emptied after a new key: a place not in the round of the
   * change is emptied when it is back, and until then neither read nor written.
   */
  clearPending?: PlaceId[];
  /**
   * The time the list's description had when it got the key it has here: made here, or entered
   * here. A sealed description from before that has a key of before. Not the list's own time,
   * which moves on with a new name as well. Missing in a record from before 1.6.1.
   */
  keyAt?: number;
  /**
   * Which one-time snapshot this record has had (1: after 0.42.1, for the gaps whole-state
   * packs of 0.41/0.42 left without one).
   */
  snapshotFix?: number;
  /**
   * Places that lost the packs this device wrote or read there, as a round found them
   * (`pullPlace`, `leftAlone`): `new` in the round that found it, when nothing is written to
   * the place, `waited` from the next one on, when what it lacks goes there again. Gone once
   * the place has this device's packs.
   */
  emptied?: Record<PlaceId, 'new' | 'waited'>;
  /**
   * The highest of this device's own numbers whose packs this record did not write itself (a
   * record made anew on a device that wrote to the list before, or numbers used before a
   * stop): their events reach the state only by reading them, like another device's. Cleared
   * once they are read; until then a snapshot does not claim them.
   */
  ownBefore?: number;
  /**
   * Packs of this device that this record did not know were read and changed the state: only
   * the place they were read in may have them. The whole state goes out once more.
   */
  wholeDue?: boolean;
  /** The first number of the newest pack(s) that hold the whole state. */
  wholeAt?: number;
  /**
   * Per place and device: since when its packs wait (a gap, one that does not open). After
   * `WAIT_AT_MOST_MS` the packs after it are taken in anyway, the cursor still waits.
   */
  waitingSince?: Record<PlaceId, Record<DeviceId, number>>;
  /**
   * Events read whose time is further ahead of this device's clock than `MAX_AHEAD_MS`: not
   * in the state yet, taken in once their time comes (at most `MAX_HELD_AHEAD`).
   */
  ahead?: RoomEvent[];
  /**
   * Entries of the shared state left out of the tree because it had them in another list: once
   * they are gone there (they moved, and that list had its turn), they are taken in.
   */
  leftOut?: NodeId[];
  /**
   * The number of the last agreement with the tree: one more with each `exchange` that changed
   * the record. The tree's database holds the same number, written with the tree the record
   * agreed to (`Commit.agree`) and before the record. The two go back on their own in a crash
   * of the computer: a smaller number there says that the tree is older than this record, and
   * what it lacks was not deleted. Missing: from before this number (the update from 1.5).
   */
  agreed?: number;
  /**
   * The windows this device deleted from the archive last: one taken out of it on another
   * device at the same time is there again, whole (see `archive-return.ts`).
   */
  pruned?: PrunedWindow[];
  /**
   * The list was imported here after its deletion (`before`: its time), the entries of the file
   * under these ids: what the storage locations hold of them from before goes (`goneWithList`),
   * at every exchange that takes state in, until `until` (checked by the round, in
   * `src/lib/background/list-sync.ts`, on this device's clock).
   */
  restored?: Restored;
}

export function newListRecord(listId: ListId, member: DeviceId): ListRecord {
  return {
    listId,
    member,
    seq: 0,
    state: new Map(),
    known: new Map(),
    cursors: {},
    packs: [],
    sent: {},
    fresh: true,
    pending: [],
  };
}

/**
 * The record of a list deleted here that arrives again, as it was kept elsewhere: nothing read
 * yet, as for any list that arrives. It goes on with this device's numbers, and still owes the
 * storage locations that are to be emptied after a new key. Made from the one before, not from
 * the storage locations, as one of them may be away: without a record, deleting the list again
 * would not go out.
 */
export function startedOver(before: ListRecord): ListRecord {
  const made = newListRecord(before.listId, before.member);
  made.seq = before.seq;
  if (made.seq > 0) made.ownBefore = made.seq;
  if (before.clearPending) made.clearPending = before.clearPending;
  if (before.keyAt !== undefined) made.keyAt = before.keyAt;
  return made;
}

/**
 * A record nothing was read into: made for a list not loaded here, or loaded and not read by
 * a round yet. It holds nothing of what the storage locations hold of the list.
 */
export function neverRead(record: ListRecord): boolean {
  return record.state.size === 0 && Object.keys(record.cursors).length === 0;
}

/**
 * Whether a key change made here can go out for a list: its old events leave every storage
 * location and the list goes out anew from its record, so the record must hold what they
 * hold. A record nothing was read into holds nothing (a list not loaded here, or loaded and
 * not read yet). Without a record, only a list that never went out (`newHere`: active here,
 * its entries in the tree, no storage location describes it) is complete.
 */
export function rekeyCanGo(record: ListRecord | undefined, newHere: boolean): boolean {
  return record ? !neverRead(record) : newHere;
}

/**
 * Whether a sealed description from `at`, found in a place, is from before the list got the key
 * it has here. In a record that does not say when that was (`keyAt`), only in a place still to
 * be emptied after a new key made here, and older than the list (`updatedAt`).
 */
export function fromBeforeKey(
  record: ListRecord | undefined,
  place: PlaceId,
  at: number,
  updatedAt: number,
): boolean {
  if (record?.keyAt !== undefined) return at < record.keyAt;
  return at < updatedAt && Boolean(record?.clearPending?.includes(place));
}

/**
 * How often a record's `state` or `known` changed in place, per record. These two hold every
 * entry of the list (megabytes for a large one): telling whether a record must be stored
 * again by comparing them would cost as much as storing it. Every change of them in place
 * goes through `changedInPlace`; one that replaces them gives a new `Map`, seen by itself.
 */
const inPlace = new WeakMap<ListRecord, number>();

/** Notes that the record's `state` or `known` changed in place. */
export function changedInPlace(record: ListRecord): void {
  inPlace.set(record, (inPlace.get(record) ?? 0) + 1);
}

/** How often the record's `state` or `known` changed in place (see `changedInPlace`). */
export function changesInPlace(record: ListRecord): number {
  return inPlace.get(record) ?? 0;
}

/**
 * A place's id: the storage location it is (`local`, `webdav`) or the server. It keys a
 * record's cursors and what was sent; made only by `placeIdOf`, from the places set up here.
 */
export type PlaceId = string & { readonly __brand: 'PlaceId' };

export const placeIdOf = (target: SyncTarget | 'server'): PlaceId => target as PlaceId;

export interface Place {
  id: PlaceId;
  log: EventLog;
}

export interface Seal {
  /** `context`: what it is (a pack, a snapshot), bound to it. */
  seal(events: RoomEvent[], context?: string): Promise<string>;
  /**
   * Throws if the pack cannot be opened (another key, or made for something else), and with
   * `EventsLeftOut` if it opened but some of its events do not fit.
   */
  open(data: string, context?: string): Promise<RoomEvent[]>;
}

/**
 * A pack or snapshot that opened, but with events this version does not take (a newer
 * version's, or damaged): `events` are those that fit. They are taken in, but the pack is
 * not counted as read: the cursor stays before it, so that no snapshot of this device claims
 * what it left out, and tidying up keeps it for a version that can read it.
 */
export class EventsLeftOut extends Error {
  constructor(
    readonly events: RoomEvent[],
    readonly dropped: number,
  ) {
    super('events-left-out');
  }
}

/** Opens a pack or snapshot; `whole` is false when events were left out. Throws otherwise. */
async function openSome(
  seal: Seal,
  data: string,
  context: string,
): Promise<{ events: RoomEvent[]; whole: boolean }> {
  try {
    return { events: await seal.open(data, context), whole: true };
  } catch (error) {
    if (error instanceof EventsLeftOut) return { events: error.events, whole: false };
    throw error;
  }
}

/**
 * Takes events read from a place into the state. One stamped further ahead than this
 * device's clock allows is held, not applied and not seen by the clock: else a single
 * made-up stamp would win against every change made here after it, for good. Gives whether
 * the state changed.
 */
function takeIn(record: ListRecord, events: RoomEvent[], clock: Clock): boolean {
  const fit: RoomEvent[] = [];
  for (const event of events) {
    if (clock.ahead(event.hlc)) hold(record, event);
    else fit.push(event);
  }
  for (const event of fit) clock.see(event.hlc);
  const changed = applyEvents(record.state, fit);
  if (changed) changedInPlace(record);
  return changed;
}

function hold(record: ListRecord, event: RoomEvent): void {
  const held = record.ahead ?? [];
  const same = (other: RoomEvent) =>
    other.node === event.node &&
    other.hlc === event.hlc &&
    Boolean(other.deleted) === Boolean(event.deleted);
  if (held.some(same) || held.length >= MAX_HELD_AHEAD) return;
  record.ahead = [...held, event];
}

/** Held events whose time has come go into the state. Gives whether the state changed. */
function release(record: ListRecord, clock: Clock): boolean {
  if (!record.ahead) return false;
  const due = record.ahead.filter((event) => !clock.ahead(event.hlc));
  if (due.length === 0) return false;
  const rest = record.ahead.filter((event) => clock.ahead(event.hlc));
  if (rest.length > 0) record.ahead = rest;
  else delete record.ahead;
  for (const event of due) clock.see(event.hlc);
  if (applyEvents(record.state, due)) changedInPlace(record);
  return true;
}

/** Everything this record has: the state's events and those held until their time. */
function everything(record: ListRecord): RoomEvent[] {
  return [...stateEvents(record.state), ...(record.ahead ?? [])];
}

/** A clock that comes after every time in the state. */
export function clockFor(record: ListRecord): Clock {
  const clock = new Clock(record.member);
  for (const node of record.state.values()) {
    if (node.changed) clock.see(node.changed);
    if (node.deleted) clock.see(node.deleted);
  }
  return clock;
}

/**
 * How long a device's packs wait at a gap or at one that does not open before the packs after
 * it are taken in anyway. The device that wrote them covers a hole with a snapshot within a
 * day if it is still in use; one away for longer would otherwise hold back everything it
 * wrote after the hole. Taking events in out of order loses nothing (any order gives the same
 * state); the cursor still waits at the hole, so the missing pack is read once it shows up
 * and no snapshot claims it.
 */
export const WAIT_AT_MOST_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * Reads what is new in every place. Packs that cannot be opened are counted, not applied;
 * the caller decides what that means (another key). Gives whether anything came in.
 */
export async function pull(
  record: ListRecord,
  places: readonly Place[],
  seal: Seal,
  clock: Clock,
  /** A device's packs wait here (a gap, or one that cannot be opened), with why. */
  onBlocked: (place: string, why: Blocked) => void = () => undefined,
  /** A place failed: left out for this round, the others go on. */
  onPlaceError: (place: string, error: unknown) => void = (_place, error) => {
    throw error;
  },
  /**
   * Devices removed here: they write nothing more, so nothing of theirs is waited for. At a
   * gap a snapshot is still tried; what comes after a gap or a pack that does not open is
   * taken in at once, but the cursor stays there (as after `WAIT_AT_MOST_MS`): a pack that
   * arrives late is still read, and no snapshot claims what was not read.
   */
  gone: ReadonlySet<string> = new Set(),
  now: number = Date.now(),
): Promise<boolean> {
  let pulled = release(record, clock);
  for (const place of places) {
    try {
      if (await pullPlace(record, place, seal, clock, onBlocked, gone, now)) pulled = true;
    } catch (error) {
      onPlaceError(place.id, error);
    }
  }
  // Read, but not yet in the tree: taken in by the next `exchange`, also if this round
  // stops before it.
  if (pulled) record.fresh = true;
  return pulled;
}

/** How far this device's own packs are read without a gap in the place that has the most. */
function ownReadElsewhere(record: ListRecord, here: PlaceId): number {
  let most = 0;
  for (const [place, cursor] of Object.entries(record.cursors)) {
    if (place !== here) most = Math.max(most, cursor[record.member] ?? 0);
  }
  return most;
}

/**
 * Whether a snapshot in the place claims a device's pack. `UNKNOWN`: none does, but not all of
 * them could be read now (one cut off, or of a newer format, too).
 */
async function snapshotCovers(
  record: ListRecord,
  place: Place,
  member: DeviceId,
  seq: number,
): Promise<boolean | Unknown> {
  const files = await unknownOnError(place.log.readSnapshots(record.listId, true));
  if (!isKnown(files)) return UNKNOWN;
  const parsed = files.map(({ data }) => parseSnapshot(data));
  if (parsed.some((file) => file && (file.cursor[member] ?? 0) >= seq)) return true;
  return parsed.includes(undefined) ? UNKNOWN : false;
}

/** Whether a round found that the place lost this device's packs, and in which step it is. */
const emptiedIn = (record: ListRecord, place: PlaceId): 'new' | 'waited' | undefined =>
  record.emptied && Object.hasOwn(record.emptied, place) ? record.emptied[place] : undefined;

/** The place has this device's packs (again), or none are expected there. */
function notEmptied(record: ListRecord, place: PlaceId): void {
  if (!emptiedIn(record, place)) return;
  const rest = { ...record.emptied };
  delete rest[place];
  if (Object.keys(rest).length > 0) record.emptied = rest;
  else delete record.emptied;
}

/** Whether the newest pack read in a place of another device is not there any more. */
async function lacksWhatWasRead(record: ListRecord, place: Place): Promise<boolean> {
  const [read] = Object.entries(record.cursors[place.id] ?? {})
    .filter(([member, seq]) => isDeviceId(member) && member !== record.member && seq > 0)
    .sort(([, a], [, b]) => b - a);
  return (
    read !== undefined && (await place.log.lastSeq(record.listId, read[0] as DeviceId)) < read[1]
  );
}

/**
 * Whether nothing goes into a place in this round because it was found emptied (`pullPlace`).
 * A device that never wrote there has no packs of its own to miss: before its first one, the
 * place must still have the newest pack read there of another device (tidying up keeps it).
 */
async function leftAlone(record: ListRecord, place: Place): Promise<boolean> {
  const state = emptiedIn(record, place.id);
  if (state !== undefined) return state === 'new';
  if ((record.sent[place.id] ?? 0) > 0) return false;
  if (!(await lacksWhatWasRead(record, place))) return false;
  record.emptied = { ...record.emptied, [place.id]: 'new' };
  return true;
}

async function pullPlace(
  record: ListRecord,
  place: Place,
  seal: Seal,
  clock: Clock,
  onBlocked: (place: string, why: Blocked) => void,
  gone: ReadonlySet<string>,
  now: number,
): Promise<boolean> {
  let pulled = false;
  // New to the list here: from the newest snapshot, then only what came after.
  if (await startFromSnapshot(record, place, seal, clock)) pulled = true;
  // The place lost what this device wrote there (emptied, a new server): it reads the
  // place from the start, and the whole state goes there again as one pack.
  const sent = record.sent[place.id] ?? 0;
  const there = await place.log.lastSeq(record.listId, record.member);
  // A number this device already used there (it stopped before noting it): the next pack
  // takes a new one, so that nothing is written over or dropped. What that pack holds is not
  // in the state here: it is read like another device's.
  if (there > record.seq) {
    record.ownBefore = Math.max(record.ownBefore ?? 0, there);
    record.seq = there;
  }
  const lost = sent > 0 && there < sent;
  // It may have been emptied for a new key of the list, with the description that says so not
  // here yet (a folder moved by a sync program brings its files in any order): the whole state
  // sealed with the key of before would lie there for everyone who holds that one. So this
  // round leaves the place alone, and the next one, which reads the description again, sends it.
  if (lost && !emptiedIn(record, place.id)) {
    record.emptied = { ...record.emptied, [place.id]: 'new' };
    return pulled;
  }
  // Found so by `leftAlone` in a round before, with nothing of this device's there yet: until
  // the others filled the place again. Emptied after that, it is found anew.
  const found =
    sent === 0 &&
    emptiedIn(record, place.id) !== undefined &&
    (await lacksWhatWasRead(record, place));
  if (lost || found) record.emptied = { ...record.emptied, [place.id]: 'waited' };
  else notEmptied(record, place.id);
  // Not while the whole state waits to be sent there already: else each round would add another
  // one, as long as the place can be read but not written.
  if (lost && !wholeWaits(record, place.id)) await sendWholeAgain(record, place, there, seal);
  const { packs, cursor } = await place.log.read(record.listId, record.cursors[place.id] ?? {});
  // How far each device's packs are read without a gap: a number further on only once all
  // before it are in, also for a device read here for the first time (its first packs may
  // arrive after later ones). A gap (not there yet, or tidied away) or a pack that does not
  // open waits for the next round, or for a snapshot that covers it.
  const done: LogCursor = { ...(record.cursors[place.id] ?? {}) };
  const blocked = new Map<DeviceId, number>();
  /** Per device that waits: the pack it waits at and those after it, not taken in order. */
  const held = new Map<DeviceId, Pack[]>();
  const waitedSince = record.waitingSince?.[place.id] ?? {};
  /**
   * Waited too long, or removed (not waited for at all): what comes after the hole is taken
   * in, the cursor stays.
   */
  const pastBound = (member: DeviceId) =>
    gone.has(member) ||
    (waitedSince[member] !== undefined && now - waitedSince[member] >= WAIT_AT_MOST_MS);
  const open = (pack: Pack) =>
    openSome(seal, pack.data, packContext(record, pack.member, pack.seq));
  const takeAnyway = async (pack: Pack) => {
    if (!pastBound(pack.member)) return;
    try {
      if (takeIn(record, (await open(pack)).events, clock)) pulled = true;
    } catch {
      // ignore: does not open (yet): it stays held like the one waited at.
    }
  };
  const block = (pack: Pack, at: number, why: Blocked['why'], reason?: string) => {
    blocked.set(pack.member, at);
    held.set(pack.member, [pack]);
    // A removed device is not waited for: not said as waiting.
    if (gone.has(pack.member)) return;
    onBlocked(place.id, {
      why,
      member: pack.member,
      at,
      found: pack.seq,
      ...(reason ? { reason } : {}),
    });
  };
  const take = async (pack: Pack) => {
    const own = pack.member === record.member;
    if (blocked.has(pack.member)) {
      held.get(pack.member)!.push(pack);
      await takeAnyway(pack);
      return;
    }
    let expected = (done[pack.member] ?? 0) + 1;
    if (pack.seq < expected) return;
    // Its own numbers missing here, but read in another place: the record went back to before
    // them (a crash of the computer) when only that place had them, and they never come here.
    // Unless a snapshot here covers them: then they were here and tidied away, and may have
    // held something else than under the same numbers in the other place.
    if (own && pack.seq > expected && ownReadElsewhere(record, place.id) >= pack.seq - 1) {
      const covered = await snapshotCovers(record, place, pack.member, expected);
      // One that stays unreadable is waited for as long as any pack is; tried a last time.
      const waitedEnough = covered !== false && pastBound(pack.member);
      if (waitedEnough) {
        const gap = new Map([[pack.member, expected]]);
        const changes = changesInPlace(record);
        if (await fillFromSnapshot(record, place, seal, clock, done, gap)) pulled = true;
        if (changesInPlace(record) !== changes) record.wholeDue = true;
      }
      if (covered === false || waitedEnough) {
        done[pack.member] = Math.max(done[pack.member] ?? 0, pack.seq - 1);
        expected = done[pack.member]! + 1;
        if (pack.seq < expected) return;
      }
    }
    // Its own pack, written by this record: already in the state. Only once its own numbers
    // from before this record are read; those it has to read like any other device's.
    if (own && expected > (record.ownBefore ?? 0) && pack.seq <= record.seq) {
      done[pack.member] = pack.seq;
      return;
    }
    if (pack.seq > expected) {
      block(pack, expected, 'gap');
      await takeAnyway(pack);
      return;
    }
    try {
      const { events, whole } = await open(pack);
      // Its own pack read again changes nothing: then nothing came in.
      const changed = takeIn(record, events, clock);
      if (changed && own) record.wholeDue = true;
      if (changed || !own) {
        pulled = true;
        record.packsSince = (record.packsSince ?? 0) + 1;
      }
      // Its own pack it had not noted: its number counts as used.
      if (own) record.seq = Math.max(record.seq, pack.seq);
      // What fits is in; the rest is not, so the pack is not counted as read: it waits like
      // one that does not open, until a version that reads it, or past the bound.
      if (!whole) {
        block(pack, pack.seq, 'unreadable', 'left-out');
        return;
      }
    } catch (error) {
      // Why, for the diagnostic log: another key, a newer format, or damaged.
      const reason = error instanceof SyncError ? error.reason : errorKind(error);
      block(pack, pack.seq, 'unreadable', reason);
      return;
    }
    done[pack.member] = pack.seq;
  };
  for (const pack of packs) await take(pack);
  // A snapshot that reaches past where a device waits fills the gap. The packs held after it
  // are taken then (the server hands them out only once); a gap further on waits again, and
  // another snapshot may reach past that one.
  while (blocked.size > 0) {
    const before = new Set(blocked.keys());
    const changes = changesInPlace(record);
    if (await fillFromSnapshot(record, place, seal, clock, done, blocked)) pulled = true;
    const filled = [...before].filter((member) => !blocked.has(member));
    if (filled.includes(record.member) && changesInPlace(record) !== changes) {
      record.wholeDue = true;
    }
    if (filled.length === 0) break;
    for (const member of filled) {
      const again = held.get(member) ?? [];
      held.delete(member);
      for (const pack of again) await take(pack);
    }
  }
  const next: LogCursor = { ...done };
  if (cursor['@pos'] !== undefined) {
    // The server reads by its own count: from the first pack that still waits, if one does.
    // Not for a removed device: what it still has comes later in the server's count.
    const waits = [...blocked.keys()]
      .filter((member) => !gone.has(member))
      .flatMap((member) => held.get(member) ?? []);
    const first = Math.min(...waits.map((pack) => pack.pos ?? Infinity));
    next['@pos'] = Number.isFinite(first) ? Math.min(cursor['@pos'], first - 1) : cursor['@pos'];
  }
  if (cursor['@db'] !== undefined) next['@db'] = cursor['@db'];
  record.cursors[place.id] = next;
  // Own numbers from before this record, read now in every place read so far: its state has
  // them. Every place, as one may hold under a number another pack than the others (a pack
  // number found taken there, `push`): until that place is read again, they are read there.
  const ownBefore = record.ownBefore ?? 0;
  if (
    ownBefore > 0 &&
    Object.values(record.cursors).every((read) => (read[record.member] ?? 0) >= ownBefore)
  ) {
    delete record.ownBefore;
    // Snapshots written meanwhile did not claim them: a reader at a gap in them waits for
    // this one.
    wholeStateWritten(record);
  }
  // Since when each device waits here, for the bound; a device no longer waiting is dropped.
  const since: Record<string, number> = {};
  for (const member of blocked.keys()) {
    if (!gone.has(member)) since[member] = waitedSince[member] ?? now;
  }
  const waiting = { ...record.waitingSince };
  if (Object.keys(since).length > 0) waiting[place.id] = since;
  else delete waiting[place.id];
  if (Object.keys(waiting).length > 0) record.waitingSince = waiting;
  else delete record.waitingSince;
  return pulled;
}

/**
 * Where a device's packs wait (a gap, one that does not open): a snapshot in the place that
 * reaches past it covers them. Its state goes in (taking events twice changes nothing), and
 * the device is read on from where the snapshot reaches.
 */
async function fillFromSnapshot(
  record: ListRecord,
  place: Place,
  seal: Seal,
  clock: Clock,
  done: LogCursor,
  blocked: Map<DeviceId, number>,
): Promise<boolean> {
  // ignore: not read: nothing filled; the device keeps waiting at its gap.
  const files = (await place.log.readSnapshots(record.listId).catch(() => []))
    .map(({ data }) => parseSnapshot(data))
    .filter((file): file is SnapshotFile => file !== undefined)
    .sort((a, b) => b.at - a.at);
  let filled = false;
  for (const file of files) {
    const covers = [...blocked].filter(([member, at]) => (file.cursor[member] ?? 0) >= at);
    if (covers.length === 0) continue;
    let opened: { events: RoomEvent[]; whole: boolean };
    try {
      opened = await openSome(seal, file.data, snapshotContext(record.listId, file));
    } catch {
      // ignore: another key or damaged: the next snapshot, or the device keeps waiting.
      continue;
    }
    takeIn(record, opened.events, clock);
    // Events left out: what fits is in, but it covers no gap (it would claim the rest).
    if (!opened.whole) continue;
    filled = true;
    for (const [member] of covers) {
      done[member] = Math.max(done[member] ?? 0, file.cursor[member] ?? 0);
      blocked.delete(member);
    }
    if (blocked.size === 0) break;
  }
  return filled;
}

/** Where a device's packs wait in a place, and why, for the log. */
export interface Blocked {
  why: 'gap' | 'unreadable';
  member: DeviceId;
  /** The number it waits at, and the one found there instead (a gap) or that does not open. */
  at: number;
  found: number;
  reason?: string;
}

/** What `exchange` found to do in the browser. */
export interface Exchanged {
  applied?: Applied;
  events: RoomEvent[];
  /** Nodes of the shared state left out because the tree has them in another list. */
  foreign?: number;
}

/**
 * Brings the shared state into the tree (when something came in) and takes what is
 * different here as events into the state; they still have to be `push`ed.
 *
 * `loadedNow`: the list was switched on here since the last round. If the tree then has
 * nothing of it while the record knows entries, the list is not in the tree yet (a record
 * from before it left this device): it is taken in whole, not sent as emptied here.
 */
export function exchange(
  record: ListRecord,
  tree: Tree,
  clock: Clock,
  pulled: boolean,
  loadedNow = false,
  /** The agreement the tree has (`ListRecord.agreed`); not given: the one of the record. */
  treeAgreed: number = record.agreed ?? 0,
  /** Whether the tree holds what a restore of the list brought back; not given: not known. */
  copiesHere = false,
): Exchanged {
  let applied: Applied | undefined;
  let foreign = 0;
  const isHere = (id: NodeId) => tree.get(id) !== undefined;
  const agreed = record.agreed ?? 0;
  const before = { known: record.known, inPlace: changesInPlace(record) };
  // Agreed by an older version: what it did not know may be in the state by now, from a device
  // with this version, and is taken into the tree below.
  const updated = completeKnown(record.known);
  if (updated) changedInPlace(record);
  if (loadedNow && record.known.size > 0 && topLevelIn(tree.map, record.listId).length === 0) {
    record.known = new Map();
    record.pending = [];
    record.fresh = true;
  }
  // Moved here from another list, whose turn came after this one's: it is out of that now.
  if (record.leftOut?.some((id) => !tree.get(id))) record.fresh = true;
  if (record.pruned !== undefined) {
    const sound = soundPruned(record.pruned);
    if (sound.length > 0) record.pruned = sound;
    else delete record.pruned;
  }
  if (treeAgreed < agreed) {
    // The tree went back to before this record (the start did not bring it back: the record
    // was not readable then, the list not loaded): what it lacks was lost, not deleted.
    bringBack(tree, record);
  } else if (treeAgreed > agreed && record.known.size > 0) {
    // The record went back to before the tree: what the tree took in since is in the state
    // again by now (read from the places) and is no change made here.
    const pruned = rememberAgain(record, isHere);
    if (pruned.length > 0) record.pruned = pruned;
    const shared = materialize(record.state);
    if (agreeWhereSame(listView(tree, record.listId), shared, record.known)) changedInPlace(record);
  }
  // A record that never met the tree knows nothing yet: what the tree has is no change of it.
  const met = record.known.size > 0;
  const events: RoomEvent[] = [];
  /** A window deleted here is back, as it was taken out of the archive elsewhere. */
  let back = false;
  if (met) {
    const letIn = letBackIn(record.state, record.known, isHere);
    back = letIn.length > 0;
    if (treeAgreed > agreed) events.push(...sayThereAgain(record.state, letIn, clock));
    const view = () => listView(tree, record.listId);
    events.push(...keepTakenOut(record.state, record.known, view, record.pending, clock));
  }
  if (record.pruned) {
    const taken = takeBackDeletions(record.state, record.pruned, clock);
    if (taken.events.length > 0) back = true;
    // Here all the same, from a tree that went back to before the deletion: it is as old as
    // that, and takes what was changed elsewhere instead of going out as new.
    for (const { node: id } of taken.events) {
      const node = tree.get(id);
      if (!node || record.known.has(id)) continue;
      const siblings = node.parentId === null ? [] : (tree.get(node.parentId)?.children ?? []);
      record.known.set(id, project(node, siblings));
    }
    events.push(...taken.events);
    if (taken.pruned.length > 0) record.pruned = taken.pruned;
    else delete record.pruned;
  }
  if (back || events.length > 0) changedInPlace(record);
  /** What is different here, as events with times of now, into the state. */
  const ownChanges = (): RoomEvent[] => {
    const view = listView(tree, record.listId);
    // Waiting to be closed: taken as agreed, so that they are not sent back.
    for (const id of record.pending) {
      const node = view.get(id);
      const parent = node?.parentId ? view.get(node.parentId) : undefined;
      if (!node) continue;
      const projected = project(node, parent?.children ?? []);
      // Most rounds find it as it was: then the record has nothing new to store.
      if (!sameProjection(record.known.get(id), projected)) changedInPlace(record);
      record.known.set(id, projected);
    }
    const leaving = leavingArchive(record.known, isHere);
    const events = diffEvents(view, record.known, clock, record.state);
    if (leaving.length > 0) record.pruned = rememberPruned(record.pruned ?? [], leaving, events);
    if (events.length > 0) {
      applyEvents(record.state, events);
      changedInPlace(record);
    }
    return events;
  };
  // What changed here since the last exchange goes into the state first, so that a field
  // changed here and changed elsewhere is decided by time, field by field, like any other:
  // a change made here, newer than one from elsewhere, is not lost to it. Not for a record
  // that never met the tree (it knows nothing yet): there the tree is not a change made here.
  if (met) events.push(...ownChanges());
  // A restore undone or redone since the last look: what the list held before comes back or goes.
  const turned = record.restored !== undefined && record.restored.copiesHere !== copiesHere;
  if (pulled || record.fresh || updated || back || turned) {
    if (record.restored !== undefined) {
      // Redone: what came back into the tree for the undo goes from it, but nothing opened since.
      const redone = turned && record.restored.copiesHere === false;
      if (turned) {
        record.restored = { ...record.restored, copiesHere };
        changedInPlace(record);
      }
      let view: ReadonlyMap<NodeId, unknown> | undefined;
      const isHere = (id: NodeId) => {
        if (!redone) return (view ??= listView(tree, record.listId)).has(id);
        const node = tree.get(id);
        return node !== undefined && isOpen(node);
      };
      const done = goneWithList(record.state, record.restored, isHere, clock, record.member);
      if (done.length > 0) {
        applyEvents(record.state, done);
        changedInPlace(record);
      }
      events.push(...done);
    }
    const shared: Map<NodeId, SharedNode> = materialize(record.state);
    // Only this list's entries: what the tree has in another list stays there.
    const out = withoutForeign(shared, tree, record.listId);
    foreign = out.size;
    if (foreign > 0) record.leftOut = [...out].filter((id) => tree.get(id));
    else delete record.leftOut;
    const sub = listTree(tree, record.listId);
    applied = applyShared(sub, shared, record.known);
    mergeList(tree, record.listId, sub);
    record.known = projections(shared);
    record.fresh = false;
    record.pending = [...new Set([...record.pending, ...applied.pending])];
  }
  // Deleted there and closed here by now: gone here too. Only from this list: one moved into
  // another list here meanwhile is no longer this list's to remove.
  const mine = listView(tree, record.listId);
  const waiting = new Set(record.pending);
  let living: Map<NodeId, SharedNode> | undefined;
  /** Whether the shared state has it now: brought back elsewhere by a later change. */
  const alive = (id: NodeId) => (living ??= materialize(record.state)).has(id);
  record.pending = record.pending.filter((id) => {
    if (!mine.has(id)) return false;
    const node = tree.get(id);
    if (!node) return false;
    if (isOpen(node)) return true;
    // Brought back elsewhere while it waited: it stays, as the shared state has it.
    if (alive(id)) return false;
    // Something put below it here while it waited (new, or moved in) is not removed with it:
    // the entry stays, and goes out again as new here (it was taken as agreed while it waited).
    if (tree.descendantsOf(id).some((below) => !waiting.has(below.id))) {
      record.known.delete(id);
      changedInPlace(record);
      return false;
    }
    // Gone here too, as elsewhere. Nothing goes out for it: a deletion stamped now would win
    // over a change made elsewhere after the deletion it follows.
    for (const gone of [node, ...tree.descendantsOf(id)]) record.known.delete(gone.id);
    changedInPlace(record);
    tree.remove(id);
    return false;
  });
  // What is still different here: kept because open here, lifted out of what went, new here
  // in a record that knew nothing before.
  events.push(...ownChanges());
  if (
    record.agreed === undefined ||
    treeAgreed !== agreed ||
    record.known !== before.known ||
    changesInPlace(record) !== before.inPlace
  ) {
    record.agreed = Math.max(treeAgreed, agreed) + 1;
  }
  return { applied, events, ...(foreign > 0 ? { foreign } : {}) };
}

/**
 * Whether the tree holds changes of this list made here since the last exchange, not yet in
 * the record: what `exchange` would send. Changes the state, the record and the tree nowhere.
 */
export function changedHere(record: ListRecord, tree: Tree): boolean {
  // Not taken into the tree yet: whatever the tree has of it is not a change made here.
  if (record.fresh) return false;
  return differsFromKnown(record, tree);
}

/**
 * Whether the entries of a list parked here hold changes made here that its record does not
 * (made between its last exchange and the moment it was parked): they go out only once it is
 * loaded. What the record read since does not count; it is not in the parked entries.
 */
export function parkedChangedHere(record: ListRecord, parked: Tree): boolean {
  return differsFromKnown(record, parked);
}

function differsFromKnown(record: ListRecord, tree: Tree): boolean {
  const view = listView(tree, record.listId);
  const known = new Map(record.known);
  completeKnown(known);
  // Waiting to be closed: taken as agreed, as `exchange` does.
  for (const id of record.pending) {
    const node = view.get(id);
    const parent = node?.parentId ? view.get(node.parentId) : undefined;
    if (node) known.set(id, project(node, parent?.children ?? []));
  }
  return diffEvents(view, known, new Clock(record.member), record.state).length > 0;
}

/**
 * Seals the events `exchange` took into the state as this device's next packs, kept in the
 * record until every place has them. Called before the record is stored: a record that knows
 * the change (its `known`) holds the pack that carries it, so a stop before it went out
 * leaves it to be sent, not lost (`diffEvents` no longer finds it).
 */
export async function sealOwn(record: ListRecord, events: RoomEvent[], seal: Seal): Promise<void> {
  if (events.length === 0) return;
  record.packsSince = (record.packsSince ?? 0) + (await sealPacks(record, events, seal));
}

/**
 * Events made here that are no change of the tree (a request beside the list's entries, see
 * `src/lib/lists/backup-cleanups.ts`): into the state, so that snapshots carry them on, and
 * sealed into the record's packs like the tree's changes.
 */
export async function addOwn(record: ListRecord, events: RoomEvent[], seal: Seal): Promise<void> {
  if (applyEvents(record.state, events)) changedInPlace(record);
  await sealOwn(record, events, seal);
}

/**
 * Seals new events as a pack (`sealOwn`; none when they were sealed already) and sends every
 * place what it does not have yet. A pack is kept until every place set up (`configured`,
 * also those not in this round) has it. A place behind a gap (packs it lacks are gone here)
 * gets the whole state.
 */
export async function push(
  record: ListRecord,
  places: readonly Place[],
  seal: Seal,
  events: RoomEvent[],
  configured: readonly PlaceId[] = places.map((place) => place.id),
  /** A place failed: left out, its packs kept for the next round. */
  onPlaceError: (place: string, error: unknown) => void = (_place, error) => {
    throw error;
  },
  /**
   * Asked right before something is written to a place: whether it may be. If not, the place is
   * left as it is, and what it lacks stays in the record for the next round.
   */
  mayWrite: (place: PlaceId) => Promise<boolean> = () => Promise.resolve(true),
): Promise<void> {
  await sealOwn(record, events, seal);
  const behindGap = places.some((place) => {
    const sent = record.sent[place.id] ?? 0;
    const first = record.packs[0]?.seq ?? record.seq + 1;
    return sent < record.seq && first > sent + 1 && !wholeWaits(record, place.id);
  });
  // With one place only, what was read there is where it belongs.
  const more = record.wholeDue && new Set([...configured, ...places.map((p) => p.id)]).size > 1;
  delete record.wholeDue;
  if (behindGap || more) {
    const all = everything(record);
    if (all.length > 0) {
      await sealWhole(record, all, seal);
    }
  }
  for (const place of places) {
    try {
      try {
        await sendMissing(record, place, mayWrite);
      } catch (error) {
        if (!(error instanceof PackTaken)) throw error;
        // A number of this device holds another pack there: nothing is written over or
        // dropped. That pack is read there like another device's, and everything here goes
        // there again under numbers after the last one there.
        const there = Math.max(await place.log.lastSeq(record.listId, record.member), error.seq);
        record.ownBefore = Math.max(record.ownBefore ?? 0, there);
        // Past every number used before, so that a pack still kept for another place under
        // one of them is not sent here.
        await sendWholeAgain(record, place, record.ownBefore, seal);
        await sendMissing(record, place, mayWrite);
      }
    } catch (error) {
      onPlaceError(place.id, error);
    }
  }
  // Every place set up has them: they need not be kept.
  const ids = new Set([...configured, ...places.map((place) => place.id)]);
  if (ids.size === 0) return;
  const everywhere = Math.min(...[...ids].map((id) => record.sent[id] ?? 0));
  record.packs = record.packs.filter((pack) => pack.seq > everywhere);
}

/** Sends a place this device's packs it does not have yet, and notes how far it has them. */
async function sendMissing(
  record: ListRecord,
  place: Place,
  mayWrite: (place: PlaceId) => Promise<boolean>,
): Promise<void> {
  const sent = record.sent[place.id] ?? 0;
  const missing = record.packs.filter((pack) => pack.seq > sent);
  if (missing.length === 0) return;
  // Found emptied in this round: a single pack now would also hide that it lacks the rest.
  if (await leftAlone(record, place)) return;
  // A number used before by a pack this record does not know (gone back after a crash): it may
  // have been tidied away there, and look free. Other devices read past it already, and the
  // gap it left is what says that something is to be read.
  const first = missing[0]!.seq;
  if (first <= (record.ownBefore ?? 0)) throw new PackTaken(first);
  if (!(await mayWrite(place.id))) return;
  await place.log.append(record.listId, record.member, missing);
  record.sent[place.id] = missing.at(-1)!.seq;
}

/**
 * A place does not have this device's packs as sent: it lost them (emptied, a new server;
 * `there` below what was sent), or one of its numbers holds another pack (`PackTaken`). It is
 * read again from the start, and the whole state goes there again under numbers after
 * `there`, its last one there; packs cannot be renumbered as they are (the number is sealed
 * into them). With their own times: nothing deleted comes back, nothing newer is overwritten.
 */
async function sendWholeAgain(
  record: ListRecord,
  place: Place,
  there: number,
  seal: Seal,
): Promise<void> {
  record.cursors[place.id] = {};
  record.sent[place.id] = there;
  record.seq = Math.max(record.seq, there);
  const events = everything(record);
  if (events.length > 0) {
    await sealWhole(record, events, seal);
  }
}

/**
 * The list's key changed: the places were emptied of its events, and what went out
 * with the old key is forgotten here. The whole state goes out again as one pack, sealed
 * with the new key; the places are read from the start.
 */
export async function restart(record: ListRecord, seal: Seal): Promise<void> {
  record.cursors = {};
  record.sent = {};
  record.packs = [];
  // Its packs from before went out with the old key and are gone: nothing to wait for.
  delete record.ownBefore;
  delete record.waitingSince;
  // Nothing of it is expected there any more.
  delete record.emptied;
  const events = everything(record);
  if (events.length > 0) {
    await sealWhole(record, events, seal);
  }
}

/**
 * The record without what it knows of places this device forgot (#172): how far it read
 * there, what it sent there, what waits there, the snapshot it owes them. Connected again
 * later, such a place is read from the start and gets what it lacks, as a new one does; the
 * packs, the state and the numbers stay. The clearing it is owed after a key change
 * (`clearPending`) stays: it is a duty, not a cursor, and the same storage location connected
 * again is emptied for the list before anything is read there, as if it had only been away
 * (#180). Gives the record itself when it knows nothing of them.
 */
export function withoutPlaceState(record: ListRecord, places: readonly PlaceId[]): ListRecord {
  const has = (object: Record<string, unknown> | undefined) =>
    object !== undefined && places.some((place) => Object.hasOwn(object, place));
  const listed = (ids: PlaceId[] | undefined) =>
    ids !== undefined && ids.some((id) => places.includes(id));
  if (
    !has(record.cursors) &&
    !has(record.sent) &&
    !has(record.waitingSince) &&
    !has(record.emptied) &&
    !listed(record.snapshotOwed)
  ) {
    return record;
  }
  const without = <T>(object: Record<PlaceId, T>): Record<PlaceId, T> =>
    Object.fromEntries(
      Object.entries(object).filter(([place]) => !places.includes(place as PlaceId)),
    ) as Record<PlaceId, T>;
  const next: ListRecord = {
    ...record,
    cursors: without(record.cursors),
    sent: without(record.sent),
  };
  if (record.waitingSince) next.waitingSince = without(record.waitingSince);
  if (record.emptied) next.emptied = without(record.emptied);
  if (record.snapshotOwed)
    next.snapshotOwed = record.snapshotOwed.filter((id) => !places.includes(id));
  return next;
}

/** Seals the whole state as the next pack(s); a snapshot follows (`wholeStateWritten`). */
async function sealWhole(record: ListRecord, all: RoomEvent[], seal: Seal): Promise<void> {
  const at = record.seq + 1;
  await sealPacks(record, all, seal);
  record.wholeAt = at;
  wholeStateWritten(record);
}

/**
 * Whether the whole state is among the packs kept for a place and not sent there yet (it
 * refuses writes): it needs no other one.
 */
function wholeWaits(record: ListRecord, place: PlaceId): boolean {
  const { wholeAt } = record;
  if (wholeAt === undefined || (record.sent[place] ?? 0) >= wholeAt) return false;
  return record.packs.some((pack) => pack.seq === wholeAt);
}

/**
 * A pack with the whole state jumps over numbers a place never got: a device that read this
 * one there before sees a gap and waits for a snapshot that covers it. So one comes
 * in the same round, right after the pack went out.
 */
function wholeStateWritten(record: ListRecord): void {
  record.packsSince = Math.max(record.packsSince ?? 0, SNAPSHOT_AFTER_PACKS);
}

/**
 * Seals events as this device's next packs, kept in the record until every place has them:
 * one pack, or, sealed larger than `MAX_PACK_CHARS` (the whole state of a big list, a large
 * import), several with numbers in a row, each small enough for every place. A single event
 * larger than that is a pack of its own. Gives how many packs it made.
 */
async function sealPacks(record: ListRecord, events: RoomEvent[], seal: Seal): Promise<number> {
  const parts: RoomEvent[][] = [events];
  let made = 0;
  while (parts.length > 0) {
    const part = parts.shift()!;
    const seq = record.seq + 1;
    const data = await seal.seal(part, packContext(record, record.member, seq));
    if (data.length > MAX_PACK_CHARS && part.length > 1) {
      const half = Math.ceil(part.length / 2);
      parts.unshift(part.slice(0, half), part.slice(half));
      continue;
    }
    record.seq = seq;
    record.packs.push({ seq, data });
    made++;
  }
  return made;
}

/** What a pack is: of this list, of this device, with this number. */
function packContext(record: ListRecord, member: DeviceId, seq: number): string {
  return `pack|${record.listId}|${member}|${seq}`;
}

/**
 * What a snapshot is: of this list, of this device, of this time and reach. Its cursor is
 * bound to it, so that a place cannot change how far it claims to reach.
 */
function snapshotContext(listId: ListId, file: SnapshotFile): string {
  const cursor = Object.entries(file.cursor)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([member, seq]) => `${member}=${seq}`)
    .join(',');
  return `snapshot|${listId}|${file.member ?? ''}|${file.at}|${cursor}`;
}

// --- Snapshots --------------------------------------------------------------------
//
// Now and then each device puts its whole state of a list into each place, with how far it
// read there (per device the last number). A device new to the list starts from the newest
// one and reads only what came after. Events that the snapshots of all devices cover can
// go then; a device's newest event always stays, as by it a device sees what a place still
// has of it.

/** A snapshot after this many packs, written or read; else once a day if anything came. */
export const SNAPSHOT_AFTER_PACKS = 50;
export const SNAPSHOT_EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * A snapshot as this device writes and reads it (format 1). One too large for a place is
 * stored in parts and read back whole by the log (`event-log.ts`, format 2); here it is
 * always the whole.
 */
export interface SnapshotFile {
  v: 1;
  at: number;
  /** Whose it is (written by newer versions, bound to it). */
  member?: DeviceId;
  /** How far it reaches in this place: per device the last number (and `@pos`, server). */
  cursor: LogCursor;
  /** The events of the whole state, sealed like packs. */
  data: string;
}

/** A snapshot file, its shape checked; undefined for anything else. */
const parseSnapshot = (text: string) => parseAs(text, isSnapshotFile);

export function snapshotDue(record: ListRecord, now: number): boolean {
  const since = record.packsSince ?? 0;
  if (since >= SNAPSHOT_AFTER_PACKS) return true;
  return since > 0 && now - (record.snapshotAt ?? 0) >= SNAPSHOT_EVERY_MS;
}

/**
 * The places that get this device's snapshot this round: every one when it is due, else
 * those where writing it failed before (`snapshotOwed`), so that the readers waiting at a
 * gap there do not wait a day for the next one.
 */
export function snapshotPlaces<P extends Place>(
  record: ListRecord,
  places: readonly P[],
  now: number,
): P[] {
  if (snapshotDue(record, now)) return [...places];
  const owed = new Set(record.snapshotOwed ?? []);
  return places.filter((place) => owed.has(place.id));
}

/**
 * Writes this device's snapshot into the places given. A place that fails is left out (said
 * through `onPlaceError`, and noted in `snapshotOwed` for the next round); the others still
 * get theirs. Gives the places it went into: only there may tidying up follow.
 */
export async function writeSnapshots<P extends Place>(
  record: ListRecord,
  places: readonly P[],
  seal: Seal,
  now: number,
  onPlaceError: (place: PlaceId, error: unknown) => void = (_place, error) => {
    throw error;
  },
  /** As for `push`: a place not to be written to now is owed the snapshot. */
  mayWrite: (place: PlaceId) => Promise<boolean> = () => Promise.resolve(true),
): Promise<P[]> {
  const due = snapshotDue(record, now);
  const events = everything(record);
  const written: P[] = [];
  const owed = new Set(record.snapshotOwed ?? []);
  for (const place of places) {
    try {
      const read = record.cursors[place.id] ?? {};
      const sent = record.sent[place.id] ?? 0;
      const cursor: LogCursor = {
        ...read,
        // Its own packs are in the state up to what it sent, unless some from before this
        // record are not read yet: then only as far as it read them without a gap.
        [record.member]: record.ownBefore ? Math.min(sent, read[record.member] ?? 0) : sent,
      };
      // Which database of the server this device read stays here: older versions take only
      // device ids and the position in a snapshot's cursor.
      delete cursor['@db'];
      const head = { v: 1 as const, at: now, member: record.member, cursor };
      const data = await seal.seal(events, snapshotContext(record.listId, { ...head, data: '' }));
      const file: SnapshotFile = { ...head, data };
      if ((await leftAlone(record, place)) || !(await mayWrite(place.id))) {
        owed.add(place.id);
        continue;
      }
      await place.log.writeSnapshot(record.listId, record.member, JSON.stringify(file));
      written.push(place);
      owed.delete(place.id);
    } catch (error) {
      owed.add(place.id);
      onPlaceError(place.id, error);
    }
  }
  if (owed.size > 0) record.snapshotOwed = [...owed];
  else delete record.snapshotOwed;
  // Only a snapshot that was due starts the count again: one written only where it was
  // owed leaves the other places' snapshots as old as they are.
  if (due) {
    record.snapshotAt = now;
    record.packsSince = 0;
  }
  return written;
}

/**
 * Removes the events the snapshots of all `devices` cover, in each place where every one
 * of them has a snapshot. A device without one (an older Tab-Bat) keeps everything.
 */
export async function pruneCovered(
  listId: ListId,
  places: readonly Place[],
  devices: readonly DeviceId[],
  seal?: Seal,
): Promise<void> {
  if (devices.length === 0) return;
  for (const place of places) {
    const snapshots = new Map<DeviceId, SnapshotFile>();
    // ignore: not read: nothing is tidied away in this place.
    for (const { member, data } of await place.log.readSnapshots(listId).catch(() => [])) {
      const file = parseSnapshot(data);
      if (!file) continue;
      // Only a snapshot that names its device and opens as what it claims counts: a place
      // cannot make tidying up delete events by changing a cursor. One of the old form (no
      // device) has a cursor nothing binds: it counts for nothing (no version writes it now).
      if (file.member !== member) continue;
      if (seal) {
        const opens = await openSome(seal, file.data, snapshotContext(listId, file))
          .then(() => true)
          // ignore: does not open as what it claims: not counted, so nothing is tidied by it.
          .catch(() => false);
        if (!opens) continue;
      }
      snapshots.set(member, file);
    }
    if (devices.some((device) => !snapshots.has(device))) continue;
    const cursors = devices.map((device) => snapshots.get(device)!.cursor);
    // The devices the cursors name (`@pos`, the server's position, is none).
    const members = new Set(cursors.flatMap((cursor) => Object.keys(cursor).filter(isDeviceId)));
    const upTo: Record<DeviceId, number> = {};
    for (const member of members) {
      const covered = Math.min(...cursors.map((cursor) => cursor[member] ?? 0));
      if (covered > 0) upTo[member] = covered;
    }
    // ignore: not pruned now: tried again after the next snapshot.
    if (Object.keys(upTo).length > 0) await place.log.prune(listId, upTo).catch(() => undefined);
  }
}

/** A device new to a list in a place starts from the newest snapshot there. */
async function startFromSnapshot(
  record: ListRecord,
  place: Place,
  seal: Seal,
  clock: Clock,
): Promise<boolean> {
  if (record.cursors[place.id] !== undefined || record.state.size > 0) return false;
  // ignore: not read: the device reads all events instead.
  const files = (await place.log.readSnapshots(record.listId).catch(() => []))
    .map(({ data }) => parseSnapshot(data))
    .filter((file): file is SnapshotFile => file !== undefined)
    .sort((a, b) => b.at - a.at);
  for (const file of files) {
    let opened: { events: RoomEvent[]; whole: boolean };
    try {
      opened = await openSome(seal, file.data, snapshotContext(record.listId, file));
    } catch {
      // ignore: another key: the next one, or all events after all.
      continue;
    }
    // Events left out: not a start (its cursor would claim them); all events instead.
    if (!opened.whole) continue;
    takeIn(record, opened.events, clock);
    record.cursors[place.id] = { ...file.cursor };
    return true;
  }
  return false;
}
