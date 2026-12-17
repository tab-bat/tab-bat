/**
 * Deleted entries that come back: a randomized run of two or three devices that delete, move,
 * change and add entries of one list and sync in any order (seeded, so that a failing run can
 * be repeated). Each user's change is noted with the time it went out with, so that the end
 * says of every entry whether it should be there: deleted, and not changed by a user after
 * that, it is gone; else it is there. All devices end with the same entries in the same order,
 * and have nothing left to send.
 *
 * The functions of the sync come from outside (`Engine`), so that a device can run the ones of
 * another version.
 */
import type { exchange, newListRecord } from '../lists/replica';
import type { applyEvents, Clock, Hlc, RoomEvent } from '../shared/crdt';
import { deviceId, listId } from '../tree/test-tree';
import { Tree, type NewNode } from '../tree/tree';
import { ROOT_ID, type NodeId, type TabNode } from '../tree/types';
import { seeded, type Random } from './nothing-lost';

export interface Engine {
  exchange: typeof exchange;
  newListRecord: typeof newListRecord;
  applyEvents: typeof applyEvents;
  Clock: typeof Clock;
}

const LIST = listId('s');
const KINDS = ['window', 'group', 'tab'] as const;
type Kind = (typeof KINDS)[number];

export interface BackOutcome {
  /** Deleted, not changed after that, and there at the end: per kind. */
  back: Record<Kind, NodeId[]>;
  /** Not deleted, or changed after it, and gone at the end. */
  lost: NodeId[];
  /** Where the devices do not agree, or do not come to rest. */
  unsettled: string[];
  /** Events the devices sent, the first state aside. */
  sent: number;
  trace: string[];
}

class Device {
  readonly tree = Tree.empty();
  readonly record;
  readonly clock;
  inbox: RoomEvent[] = [];
  /** What its user changed and deleted since it last looked at its tree. */
  touched = new Set<NodeId>();
  deleted = new Set<NodeId>();

  constructor(
    readonly name: string,
    readonly engine: Engine,
    now: () => number,
  ) {
    this.record = engine.newListRecord(LIST, deviceId(name));
    this.clock = new engine.Clock(name, now);
  }

  /** Its changes as events, and with `read` what arrived into its tree. */
  look(read: boolean): RoomEvent[] {
    const arrived = read ? this.inbox.splice(0) : [];
    // What comes over the network has no objects in common with another device.
    const events = JSON.parse(JSON.stringify(arrived)) as RoomEvent[];
    for (const event of events) this.clock.see(event.hlc);
    this.engine.applyEvents(this.record.state, events);
    return this.engine.exchange(this.record, this.tree, this.clock, events.length > 0).events;
  }

  shape(id: NodeId = ROOT_ID): unknown[] {
    return this.tree
      .require(id)
      .children.map((child) =>
        this.tree.require(child).children.length > 0 ? [child, this.shape(child)] : child,
      );
  }
}

class Run {
  readonly rng: Random;
  readonly devices: Device[];
  readonly trace: string[] = [];
  private wall = Date.UTC(2026, 0, 1);
  private made = 0;
  private readonly kinds = new Map<NodeId, Kind>();
  private readonly deletedAt = new Map<NodeId, Hlc>();
  private readonly changedAt = new Map<NodeId, Hlc>();
  sent = 0;

  constructor(seed: number, engines: readonly Engine[]) {
    this.rng = seeded(seed);
    // One clock right, one ahead, one behind.
    const offsets = [0, 90_000, -240_000];
    this.devices = engines.map(
      (engine, i) => new Device('abc'[i]!, engine, () => this.wall + offsets[i]!),
    );
  }

  /** A device looks at its tree and sends what changed; with `read` it reads first. */
  sync(device: Device, read: boolean): number {
    this.wall += 1000;
    const events = device.look(read);
    for (const { node, hlc, deleted } of events) {
      const at = deleted ? this.deletedAt : this.changedAt;
      if (!(deleted ? device.deleted : device.touched).has(node)) continue;
      if (hlc > (at.get(node) ?? '')) at.set(node, hlc);
    }
    device.touched.clear();
    device.deleted.clear();
    for (const other of this.devices) if (other !== device) other.inbox.push(...events);
    this.sent += events.length;
    this.trace.push(
      `${device.name} ${read ? 'reads and sends' : 'sends'} ${JSON.stringify(events)}`,
    );
    return events.length;
  }

  add(device: Device, kind: Kind, parent: NodeId, index?: number): NodeId {
    const id = `${kind[0]}${this.made++}`;
    const fields = {
      window: { type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST },
      group: { type: 'group', chromeGroupId: null, title: id, color: 'grey' },
      tab: {
        type: 'tab',
        chromeTabId: null,
        url: `https://${id}`,
        title: id,
        pinned: false,
        active: false,
      },
    }[kind];
    device.tree.insert({ id, ...fields } as NewNode, parent, index);
    this.kinds.set(id, kind);
    device.touched.add(id);
    return id;
  }

  /** The list all devices start with: four windows, two of them with a group. */
  start(): void {
    const [first] = this.devices;
    for (let w = 0; w < 4; w++) {
      const window = this.add(first!, 'window', ROOT_ID);
      for (let t = 0; t < 5; t++) this.add(first!, 'tab', window);
      if (w % 2 > 0) continue;
      const group = this.add(first!, 'group', window, 2);
      for (let t = 0; t < 3; t++) this.add(first!, 'tab', group);
    }
    for (const device of this.devices) this.sync(device, true);
    this.sent = 0;
    this.trace.length = 0;
  }

  /** One thing a user does. */
  edit(device: Device): void {
    const { tree } = device;
    const { rng } = this;
    const of = (...kinds: Kind[]) =>
      [...tree.map.values()].filter((n) => kinds.includes(n.type as Kind)).map((n) => n.id);
    const [windows, groups, tabs] = [of('window'), of('group'), of('tab')];
    const say = (what: string) => this.trace.push(`${device.name}: ${what}`);
    const remove = (ids: NodeId[]) => {
      if (ids.length === 0) return;
      const id = rng.pick(ids);
      for (const gone of [id, ...tree.descendantsOf(id).map((node) => node.id)]) {
        device.deleted.add(gone);
      }
      tree.remove(id);
      say(`deletes ${id}`);
    };
    // Within its parent an entry goes over two others at least, with nothing else changed at
    // the same time: an exchange of two neighbours may as well be the move of the other one.
    const within = (id: NodeId) => {
      const { parentId } = tree.require(id);
      const siblings = tree.require(parentId!).children;
      const from = siblings.indexOf(id);
      const to = siblings.map((_, i) => i).filter((i) => Math.abs(i - from) > 1);
      if (to.length === 0) return;
      this.sync(device, false);
      const index = rng.pick(to);
      tree.move(id, parentId!, index);
      device.touched.add(id);
      say(`moves ${id} in ${parentId} from ${from} to ${index}`);
      this.sync(device, false);
    };
    const r = rng.next();
    if (r < 0.34) remove(tabs);
    else if (r < 0.46) remove(windows);
    else if (r < 0.52) remove(groups);
    else if (r < 0.64 && tabs.length > 0 && windows.length > 0) {
      const id = rng.pick(tabs);
      const to = rng.pick([...windows, ...groups]);
      if (to === tree.require(id).parentId) return;
      const index = rng.int(tree.require(to).children.length + 1);
      tree.move(id, to, index);
      device.touched.add(id);
      say(`moves ${id} to ${to} at ${index}`);
    } else if (r < 0.74 && tabs.length > 0) within(rng.pick(tabs));
    else if (r < 0.82 && windows.length > 0) within(rng.pick(windows));
    else if (r < 0.9 && tabs.length > 0) {
      const id = rng.pick(tabs);
      tree.update<TabNode>(id, { title: `${id}@${this.made++}` });
      device.touched.add(id);
      say(`changes ${id}`);
    } else if (windows.length > 0) {
      const into = rng.pick([...windows, ...groups]);
      const id = this.add(device, 'tab', into, rng.int(tree.require(into).children.length + 1));
      say(`adds ${id} to ${into}`);
    }
  }

  end(): BackOutcome {
    const unsettled: string[] = [];
    let rounds = 0;
    // Until nobody has anything to say.
    for (let quiet = 0; quiet < this.devices.length; rounds++) {
      const device = this.devices[rounds % this.devices.length]!;
      const had = device.inbox.length;
      quiet = this.sync(device, true) + had === 0 ? quiet + 1 : 0;
      if (rounds > 40) {
        unsettled.push('still sending');
        break;
      }
    }
    const [first, ...others] = this.devices;
    const shape = JSON.stringify(first!.shape());
    for (const other of others) {
      const theirs = JSON.stringify(other.shape());
      if (theirs !== shape) unsettled.push(`${first!.name} ${shape}\n${other.name} ${theirs}`);
    }
    const back: BackOutcome['back'] = { window: [], group: [], tab: [] };
    const lost: NodeId[] = [];
    for (const [id, kind] of this.kinds) {
      const changed = this.changedAt.get(id);
      // Never sent: added and deleted before its device looked at its tree.
      const gone = changed === undefined || (this.deletedAt.get(id) ?? '') > changed;
      if (gone && this.devices.some(({ tree }) => tree.get(id))) back[kind].push(id);
      if (!gone && this.devices.some(({ tree }) => !tree.get(id))) lost.push(id);
    }
    return { back, lost, unsettled, sent: this.sent, trace: this.trace };
  }
}

/** One run: a device for each engine. */
export function runDeletedBack(seed: number, engines: readonly Engine[], steps = 12): BackOutcome {
  const run = new Run(seed, engines);
  run.start();
  for (let step = 0; step < steps; step++) {
    run.edit(run.rng.pick(run.devices));
    if (run.rng.chance(0.4)) run.sync(run.rng.pick(run.devices), run.rng.chance(0.6));
  }
  return run.end();
}
