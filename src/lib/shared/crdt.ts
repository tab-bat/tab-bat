/**
 * The shared tree of a room: every change is an event, and every installation turns
 * the same events, in whatever order they arrive, into the same tree.
 *
 * - Time: a hybrid logical clock per event (`hlc`): wall time, a counter, the member; it
 *   orders all events the same way everywhere, also when clocks are off.
 * - Fields (title, name, note …): the newest value wins, field by field.
 * - Place: a node's parent and the sibling it comes after, also newest wins. Siblings are
 *   put in order from these "after" links (as in a replicated growable array): several
 *   entries after the same one come newest first; an entry whose anchor is in another parent
 *   goes last. What is sent as a place: `places.ts`.
 * - Deleting only marks: a node is there while its newest change is newer than its newest
 *   deletion. Nothing is ever removed from the state, and a deleted entry keeps its place in
 *   the order, so that what comes after it stays where it is.
 * - A node whose parents form a ring (two moves at once) or whose parent is gone is put on
 *   the top level, so that nothing gets lost.
 *
 * Everything here is pure: no browser, no storage.
 */
import { own, setOwn } from '../guards';
import { MAX_AHEAD_MS } from '../limits';
import { fieldFits } from '../tree/field-checks';
import { ROOT_ID, type NodeId, type TreeNode } from '../tree/types';
import { holdPlaces, inOrder, movedHere, newestFirst, type PlaceSince } from './places';

// --- Time ---------------------------------------------------------------------------------

/** `wwwwwwwwwwwww:cccc:member`, comparable as text. */
export type Hlc = string;

/**
 * The form of a time stamp: what `format` makes and what is taken in from elsewhere. The
 * device part is a device's id, so a stamp is short and never a path.
 */
export const HLC_FORM = /^\d{13}:\d{4}:[\w-]{1,64}$/;

/** Whether a time is further ahead of `now` than `MAX_AHEAD_MS`. */
export function aheadOf(hlc: Hlc, now: number): boolean {
  return parse(hlc)[0] > now + MAX_AHEAD_MS;
}

export class Clock {
  private last = 0;
  private counter = 0;

  constructor(
    private readonly member: string,
    private readonly now: () => number = Date.now,
  ) {}

  /** A new time, later than every time this clock made or saw. */
  tick(): Hlc {
    const wall = this.now();
    if (wall > this.last) {
      this.last = wall;
      this.counter = 0;
    } else {
      this.counter++;
      // Four digits, compared as text: at the end, a millisecond on, counting from 0.
      if (this.counter > MAX_COUNTER) {
        this.last++;
        this.counter = 0;
      }
    }
    return format(this.last, this.counter, this.member);
  }

  /**
   * A time after `hlc` and before every other one after it, whatever device made that: for a
   * place that only holds an entry where it is (`holdPlaces`). It wins over the place it
   * follows, and over nothing done since, so that a deletion this device does not know stays
   * one. Its place still counts as set by the device of `hlc` (`memberOf`); as a change of
   * the list it counts for this device, at its wall time (`lastChange`).
   */
  after(hlc: Hlc): Hlc {
    return this.behind(hlc, false);
  }

  /**
   * The same for an entry moved among its siblings, in the same parent: it wins over the place
   * it follows and over up to 648 holds of that place (`after`, which keeps an entry where it
   * was) made on another device without knowing this move, but not over a deletion or a move
   * into another parent this device does not know. After about 1300 moves of an entry in the
   * same parent the counts are used up, and a move goes out with a time of now.
   */
  moveAfter(hlc: Hlc): Hlc {
    return this.behind(hlc, true);
  }

  private behind(hlc: Hlc, move: boolean): Hlc {
    const held = HELD.exec(hlc);
    const base = held ? hlc.slice(0, held.index) : hlc;
    const was = held ? parseInt(held[1]!, 36) : -1;
    // Holds count on by one; a move goes to the middle of the next block, at least half a block
    // above the holds of the same place.
    const block = Math.floor(Math.max(was, 0) / MOVE_BLOCK) + 1;
    const at = move ? block * MOVE_BLOCK + MOVE_BLOCK / 2 : was + 1;
    const count = at.toString(36).padStart(4, '0');
    // Two devices may hold the same entry at once: their times differ by a part of their ids;
    // the same device after a crash that took its record back, by its wall time.
    const wall = this.now().toString(36).padStart(9, '0');
    const next = `${base}__${count}${wall}${this.member.slice(-12)}`;
    // No room left (a device id of more than 37 characters, or the counts used up): a
    // time of now, which wins over a deletion it did not know, as every place did before.
    return count.length === 4 && wall.length === 9 && HLC_FORM.test(next) ? next : this.tick();
  }

  /** Whether a time is too far ahead of this clock to be taken (`MAX_AHEAD_MS`). */
  ahead(hlc: Hlc): boolean {
    return aheadOf(hlc, this.now());
  }

  /**
   * Takes note of a time from elsewhere, so that the next tick comes after it. A time too far
   * ahead of this clock is not taken: one made-up stamp must not move it arbitrarily far.
   */
  see(hlc: Hlc): void {
    if (this.ahead(hlc)) return;
    const [wall, counter] = parse(hlc);
    if (wall > this.last || (wall === this.last && counter > this.counter)) {
      this.last = wall;
      this.counter = counter;
    }
  }
}

const MAX_COUNTER = 9999;

/**
 * What `Clock.after` and `Clock.moveAfter` put behind a time: how often, the wall time, and a
 * part of the id of who did.
 */
const HELD = /__([0-9a-z]{4})([0-9a-z]{9})([\w-]{1,12})$/;

/** Counts of `Clock.after` above one move among siblings (`Clock.moveAfter`). */
const MOVE_BLOCK = 36 * 36;

function format(wall: number, counter: number, member: string): Hlc {
  return `${String(wall).padStart(13, '0')}:${String(counter).padStart(4, '0')}:${member}`;
}

function parse(hlc: Hlc): [number, number] {
  const [wall = '0', counter = '0'] = hlc.split(':');
  return [Number(wall), Number(counter)];
}

/**
 * A field name every object already has (`__proto__`, `constructor`, `toString` …). Looked
 * up on a plain object it would find what the object inherits, not a field: such a name is
 * never a field.
 */
export function inheritedName(key: string): boolean {
  return key in Object.prototype;
}

// --- Events and state ---------------------------------------------------------------------

/** Where a node is: its parent and the sibling it comes after (null: first). */
export interface Place {
  parent: NodeId;
  after: NodeId | null;
}

/** One change of one node. */
export interface RoomEvent {
  node: NodeId;
  hlc: Hlc;
  /** Changed fields, with their new values (null: the field was cleared). */
  fields?: Record<string, unknown>;
  place?: Place;
  /** The node was deleted. */
  deleted?: true;
}

interface Stamped<T> {
  value: T;
  hlc: Hlc;
}

interface NodeState {
  fields: Record<string, Stamped<unknown>>;
  place?: Stamped<Place>;
  deleted?: Hlc;
  /** The newest change that is not a deletion. */
  changed?: Hlc;
}

/** Everything known about a room's tree. Grows only. */
export type RoomState = Map<NodeId, NodeState>;

export function emptyState(): RoomState {
  return new Map();
}

const newer = (a: Hlc, b: Hlc | undefined) => b === undefined || a > b;

/** A change of a list: when, and which device made it. */
export interface LastChange {
  at: number;
  member: string;
}

/**
 * The newest change in a room's state, from the times of its fields, places and deletions
 * (an `Hlc` carries the time and the device). With `member`, the newest of that device.
 */
export function lastChange(
  state: RoomState,
  member?: string,
  /** Devices to name a change by when only a part of their id is in its time. */
  devices: readonly string[] = [],
): LastChange | undefined {
  let best: { at: number; hlc: Hlc; member: string } | undefined;
  const consider = (hlc: Hlc | undefined) => {
    if (hlc === undefined) return;
    const by = changeBy(hlc);
    if (member !== undefined && !madeBy(by.member, member)) return;
    if (best === undefined || by.at > best.at || (by.at === best.at && hlc > best.hlc)) {
      best = { ...by, hlc };
    }
  };
  for (const node of state.values()) {
    if (member === undefined) {
      consider(node.changed);
      // A held place or a move among siblings counts for its device at its wall time, which
      // `changed` (the newest time) does not tell.
      if (node.place && HELD.test(node.place.hlc)) consider(node.place.hlc);
    } else {
      for (const stamped of Object.values(node.fields)) consider(stamped.hlc);
      consider(node.place?.hlc);
    }
    consider(node.deleted);
  }
  if (best === undefined) return undefined;
  const { at, member: by, hlc } = best as { at: number; hlc: Hlc; member: string };
  if (member !== undefined) return { at, member };
  if (!HELD.test(hlc)) return { at, member: by };
  // A part of an id: the device it belongs to, among those that made a time here.
  const known = new Set(devices);
  for (const node of state.values()) {
    for (const hlc of [node.changed, node.deleted, node.place?.hlc]) {
      if (hlc !== undefined) known.add(memberOf(hlc));
    }
  }
  const full = [...known].find((device) => madeBy(by, device));
  return { at, member: full ?? by };
}

/**
 * The device and wall time of a change: for a held place or a move among siblings
 * (`Clock.after`), the device that sent it, by the part of its id it carries.
 */
function changeBy(hlc: Hlc): { at: number; member: string } {
  const held = HELD.exec(hlc);
  if (held) return { at: parseInt(held[2]!, 36), member: held[3]! };
  const [wall = '0'] = hlc.split(':');
  return { at: Number(wall), member: memberOf(hlc) };
}

/** Whether `by`, all or the end of a device's id, names `device`. */
const madeBy = (by: string, device: string) =>
  by === device || (by.length === Math.min(12, device.length) && device.endsWith(by));

/**
 * The whole state as events with their own times, deletions included: taken into an
 * empty state they give exactly this one, and taken in anywhere they win only where they
 * are newer. For snapshots and for sending everything again.
 */
export function stateEvents(state: RoomState): RoomEvent[] {
  const events: RoomEvent[] = [];
  for (const [node, entry] of state) {
    const byTime = new Map<Hlc, RoomEvent>();
    const at = (hlc: Hlc) => {
      let event = byTime.get(hlc);
      if (!event) {
        event = { node, hlc };
        byTime.set(hlc, event);
      }
      return event;
    };
    for (const [key, stamped] of Object.entries(entry.fields)) {
      const event = at(stamped.hlc);
      event.fields = { ...event.fields, [key]: stamped.value };
    }
    if (entry.place) at(entry.place.hlc).place = entry.place.value;
    // A change newer than every field (keeps `changed` as it was).
    if (entry.changed && !byTime.has(entry.changed)) at(entry.changed);
    events.push(...byTime.values());
    if (entry.deleted) events.push({ node, hlc: entry.deleted, deleted: true });
  }
  return events;
}

/**
 * Takes events in; any order, any number of times, gives the same state. Gives whether the
 * state changed (events taken in before change nothing).
 */
export function applyEvents(state: RoomState, events: Iterable<RoomEvent>): boolean {
  let changed = false;
  for (const event of events) {
    let node = state.get(event.node);
    if (!node) {
      node = { fields: {} };
      state.set(event.node, node);
      changed = true;
    }
    if (event.deleted) {
      if (newer(event.hlc, node.deleted)) {
        node.deleted = event.hlc;
        changed = true;
      }
      continue;
    }
    if (newer(event.hlc, node.changed)) {
      node.changed = event.hlc;
      changed = true;
    }
    for (const [key, value] of Object.entries(event.fields ?? {})) {
      if (inheritedName(key)) continue;
      if (newer(event.hlc, own(node.fields, key)?.hlc)) {
        setOwn(node.fields, key, { value, hlc: event.hlc });
        changed = true;
      }
    }
    if (event.place && newer(event.hlc, node.place?.hlc)) {
      node.place = { value: event.place, hlc: event.hlc };
      changed = true;
    }
  }
  return changed;
}

/** Whether the shared tree has an entry: known, and not deleted since its newest change. */
export function isAlive(state: RoomState, id: NodeId): boolean {
  const node = state.get(id);
  return node !== undefined && alive(node);
}

function alive(node: NodeState): boolean {
  return (
    node.changed !== undefined &&
    node.fields.type !== undefined &&
    (node.deleted === undefined || node.changed > node.deleted)
  );
}

// --- The tree -----------------------------------------------------------------------------

/** A node of the shared tree: its shared fields, with parent and children. */
export type SharedNode = Record<string, unknown> & {
  id: NodeId;
  type: TreeNode['type'];
  parentId: NodeId | null;
  children: NodeId[];
};

/** The fields of an entry of the state that are set, deleted or not. */
export function fieldsIn(node: NodeState): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  const type = node.fields.type?.value;
  for (const [key, stamped] of Object.entries(node.fields)) {
    if (inheritedName(key)) continue;
    if (stamped.value === undefined || stamped.value === null) continue;
    // A value of the wrong type (another device's bug, made up) counts as not set.
    if (fieldFits(type, key, stamped.value)) setOwn(fields, key, stamped.value);
  }
  return fields;
}

/** The tree the state stands for: the same for every installation with the same events. */
export function materialize(state: RoomState): Map<NodeId, SharedNode> {
  return arranged(state).nodes;
}

/**
 * The tree the state stands for, and the siblings below each parent that has some, in order
 * and with those deleted there: what an entry is placed among.
 */
function arranged(state: RoomState): {
  nodes: Map<NodeId, SharedNode>;
  siblings: Map<NodeId, NodeId[]>;
} {
  const nodes = new Map<NodeId, SharedNode>();
  nodes.set(ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: [] });
  const living = [...state.entries()].filter(([id, node]) => id !== ROOT_ID && alive(node));
  for (const [id, node] of living) {
    const fields = fieldsIn(node);
    nodes.set(id, {
      ...fields,
      id,
      type: fields.type as TreeNode['type'],
      parentId: node.place?.value.parent ?? ROOT_ID,
      children: [],
    });
  }
  // A parent that is gone: the node goes to the top level.
  for (const node of nodes.values()) {
    if (node.id !== ROOT_ID && !nodes.has(node.parentId!)) node.parentId = ROOT_ID;
  }
  breakRings(nodes, state);
  // Siblings in order.
  const byParent = new Map<NodeId, NodeId[]>();
  for (const node of nodes.values()) {
    if (node.parentId === null) continue;
    const list = byParent.get(node.parentId) ?? [];
    list.push(node.id);
    byParent.set(node.parentId, list);
  }
  // Deleted ones as well, where they were: others may come after them.
  for (const [id, { place }] of state) {
    if (place && !nodes.has(id)) byParent.get(place.value.parent)?.push(id);
  }
  const placeOf = (id: NodeId) => state.get(id)?.place;
  const anchorOf = (id: NodeId) => placeOf(id)?.value.after ?? null;
  const first = newestFirst(placeOf);
  for (const [parent, ids] of byParent) {
    const siblings = inOrder(ids, anchorOf, first);
    byParent.set(parent, siblings);
    nodes.get(parent)!.children = siblings.filter((id) => nodes.has(id));
  }
  return { nodes, siblings: byParent };
}

/** Parent links that run in a ring: the node moved last goes to the top level. */
function breakRings(nodes: Map<NodeId, SharedNode>, state: RoomState): void {
  // Nodes known to reach the root: a walk stops there, so that a deep tree is not walked
  // once per node. Lifting a node to the top level never cuts such a path.
  const reachesRoot = new Set<NodeId>([ROOT_ID]);
  const reaches = (id: NodeId): boolean => {
    const path: NodeId[] = [];
    const seen = new Set<NodeId>();
    for (let at: NodeId | null = id; at !== null; at = nodes.get(at)?.parentId ?? null) {
      if (reachesRoot.has(at)) {
        for (const below of path) reachesRoot.add(below);
        return true;
      }
      if (seen.has(at)) return false;
      seen.add(at);
      path.push(at);
    }
    return false;
  };
  for (const id of [...nodes.keys()].sort()) {
    if (reaches(id)) continue;
    // The ring through this node: lift the one moved last.
    const ring: NodeId[] = [];
    const inRing = new Set<NodeId>();
    for (let at: NodeId | null = id; at !== null && !inRing.has(at);) {
      ring.push(at);
      inRing.add(at);
      at = nodes.get(at)?.parentId ?? null;
    }
    const placeOf = (n: NodeId) => state.get(n)?.place?.hlc ?? '';
    const lifted = ring.reduce((a, b) => (placeOf(b) > placeOf(a) ? b : a));
    nodes.get(lifted)!.parentId = ROOT_ID;
  }
}

// --- From the local tree ------------------------------------------------------------------

/**
 * The fields that are shared, per kind of node. Everything else belongs to one computer:
 * whether it is open there, window places, collapsed or not, the active tab, last use.
 */
export const SHARED_FIELDS: Record<TreeNode['type'], readonly string[]> = {
  root: [],
  window: [
    'type',
    'name',
    'favoriteAt',
    'locked',
    'nextOnClose',
    'createdAt',
    'archivedAt',
    'keepInList',
    'activeTab',
  ],
  tab: [
    'type',
    'url',
    'title',
    'favIconUrl',
    'pinned',
    'note',
    'favoriteAt',
    'keptAt',
    'readingMark',
    'queueOrder',
    'startTab',
  ],
  group: ['type', 'title', 'color', 'favoriteAt'],
  note: ['type', 'text'],
  separator: ['type', 'text', 'color', 'favoriteAt'],
};

/** What of a node is shared: its fields and its place. */
export interface Projection {
  fields: Record<string, unknown>;
  place: Place;
}

/** The shared fields of a node, without its place. */
export function sharedFields(node: TreeNode): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  // Null for a field that is not set, so that clearing it travels too (JSON drops undefined).
  for (const key of SHARED_FIELDS[node.type]) {
    setOwn(fields, key, own(node as unknown as Record<string, unknown>, key) ?? null);
  }
  return fields;
}

/**
 * The shared part of a node of the local tree. `index` is its place among `siblings`; pass it
 * from `siblingIndex` when projecting many nodes, as searching for it is linear.
 */
export function project(
  node: TreeNode,
  siblings: readonly NodeId[],
  index = siblings.indexOf(node.id),
): Projection {
  return {
    fields: sharedFields(node),
    place: { parent: node.parentId ?? ROOT_ID, after: index > 0 ? siblings[index - 1]! : null },
  };
}

/**
 * The place of a node among its siblings, like `indexOf`, but each list of siblings is read
 * once: projecting every node of a parent with thousands of children is linear, not
 * quadratic. Only for lists that do not change while it is used.
 */
export function siblingIndex(): (siblings: readonly NodeId[], id: NodeId) => number {
  const indexed = new Map<readonly NodeId[], Map<NodeId, number>>();
  return (siblings, id) => {
    let places = indexed.get(siblings);
    if (!places) {
      places = new Map();
      // The first place of an id, as `indexOf` gives it.
      for (const [index, sibling] of siblings.entries()) {
        if (!places.has(sibling)) places.set(sibling, index);
      }
      indexed.set(siblings, places);
    }
    return places.get(id) ?? -1;
  };
}

/**
 * What was last agreed, as this version projects it: what an older version stored lacks the
 * fields it did not know. Such a field counts as not set, not as unknown: compared as it is,
 * every entry would look changed here after the update, and the empty field would go out as
 * newer than the one another device set. Returns whether any was missing; `known` gets new
 * projections for those, the stored ones stay as they are.
 */
export function completeKnown(known: Map<NodeId, Projection>): boolean {
  let missing = false;
  for (const [id, { fields, place }] of known) {
    const type = own(fields, 'type');
    if (typeof type !== 'string' || !knownType(type)) continue;
    const keys = SHARED_FIELDS[type as TreeNode['type']];
    if (keys.every((key) => Object.hasOwn(fields, key))) continue;
    missing = true;
    // In the order `sharedFields` gives them, as the two are compared as text.
    const complete: Record<string, unknown> = {};
    for (const key of keys) setOwn(complete, key, own(fields, key) ?? null);
    known.set(id, { fields: complete, place });
  }
  return missing;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The device that made a time; of one that only holds a place, the device that set that. */
export const memberOf = (hlc: Hlc): string => hlc.slice(hlc.indexOf(':', 14) + 1).replace(HELD, '');

/**
 * What was last agreed (`known`), as the shared tree it stands for: every entry with its
 * fields and its place, all of one time. What a tree has to hold that agreed to it.
 */
export function sharedOf(known: ReadonlyMap<NodeId, Projection>): Map<NodeId, SharedNode> {
  const hlc = format(0, 0, 'known');
  const state: RoomState = new Map();
  for (const [id, { fields, place }] of known) {
    const stamped: NodeState['fields'] = {};
    for (const [key, value] of Object.entries(fields)) setOwn(stamped, key, { value, hlc });
    state.set(id, { fields: stamped, place: { value: place, hlc }, changed: hlc });
  }
  return materialize(state);
}

/**
 * Notes as agreed what the tree (`nodes`) and the shared tree have alike, field by field, and
 * what both lack: a record older than the tree would take it all for changes made here, and
 * send it with times of now. Gives whether `known` changed.
 */
export function agreeWhereSame(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  shared: ReadonlyMap<NodeId, SharedNode>,
  known: Map<NodeId, Projection>,
): boolean {
  let changed = false;
  const there = projections(shared);
  const here = projections(nodes as unknown as ReadonlyMap<NodeId, SharedNode>);
  for (const [id, mine] of here) {
    const theirs = there.get(id);
    if (!theirs) continue;
    const before = known.get(id) ?? theirs;
    const fields = { ...before.fields };
    for (const [key, value] of Object.entries(mine.fields)) {
      if (same(value, own(theirs.fields, key) ?? null)) setOwn(fields, key, value);
    }
    const place = same(mine.place, theirs.place) ? mine.place : before.place;
    const agreed: Projection = { fields, place };
    if (sameProjection(known.get(id), agreed)) continue;
    known.set(id, agreed);
    changed = true;
  }
  for (const id of [...known.keys()]) {
    if (here.has(id) || shared.has(id)) continue;
    known.delete(id);
    changed = true;
  }
  return changed;
}

/** Whether two projections of a node say the same (fields and place). */
export function sameProjection(a: Projection | undefined, b: Projection): boolean {
  return a !== undefined && same(a.fields, b.fields) && same(a.place, b.place);
}

/**
 * The events that bring the shared tree from `known` (what was last agreed) to the local
 * tree `nodes`: changed fields, places of what moved here, new nodes, deleted ones. `known` is
 * updated. `state` is what the list's events say so far: which entries hang after one that
 * moved, and have to be held where they are.
 */
export function diffEvents(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  known: Map<NodeId, Projection>,
  clock: Clock,
  state: RoomState,
): RoomEvent[] {
  const events: RoomEvent[] = [];
  const indexOf = siblingIndex();
  const none: NodeId[] = [];
  const siblingsOf = (node: TreeNode) =>
    (node.parentId === null ? undefined : nodes.get(node.parentId))?.children ?? none;
  const changed: { node: TreeNode; current: Projection; fields: Record<string, unknown> }[] = [];
  /** Those that get a place: new here, in another parent, or moved among their siblings. */
  const moved = new Set<NodeId>();
  /** The parents where an entry has another neighbour than last agreed. */
  const reordered = new Set<NodeId>();
  for (const node of nodes.values()) {
    if (node.id === ROOT_ID) continue;
    const siblings = siblingsOf(node);
    const current = project(node, siblings, indexOf(siblings, node.id));
    const before = known.get(node.id);
    const fields: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(current.fields)) {
      if (!before || !same(own(before.fields, key), value)) setOwn(fields, key, value);
    }
    const samePlace = before !== undefined && same(before.place, current.place);
    if (before?.place.parent !== current.place.parent) moved.add(node.id);
    else if (!samePlace) reordered.add(current.place.parent);
    if (Object.keys(fields).length > 0 || !samePlace) changed.push({ node, current, fields });
  }
  const listed = new Set(changed.map(({ node }) => node.id));
  /** Moved among their siblings, in the same parent. */
  const moving = new Set(movedAmong(nodes, known, reordered));
  for (const id of moving) {
    // Moved into another parent by another device meanwhile (read, not yet in the tree): a move
    // among the siblings it had here would undo that later move.
    const there = shownParent(state, id);
    if (there !== undefined && there !== known.get(id)?.place.parent) {
      moving.delete(id);
      continue;
    }
    moved.add(id);
    // Moved with the one before it: its neighbour is the same, its place not.
    const node = nodes.get(id);
    if (!node || listed.has(id)) continue;
    const siblings = siblingsOf(node);
    changed.push({ node, current: project(node, siblings, indexOf(siblings, id)), fields: {} });
  }
  const placed = new Map<NodeId, PlaceSince>();
  const placeNow = placesFor(state, moved);
  for (const { node, current, fields } of changed) {
    known.set(node.id, current);
    const moves = moved.has(node.id);
    if (Object.keys(fields).length === 0 && !moves) continue;
    const hasFields = Object.keys(fields).length > 0;
    const hlc = clock.tick();
    if (hasFields) events.push({ node: node.id, hlc, fields });
    if (!moves) continue;
    const place = placeNow.of(node, siblingsOf(node), indexOf(siblingsOf(node), node.id));
    // Among its siblings, where the state has it too: a time just after its place there, so
    // that it brings back nothing another device deleted meanwhile. Else a time of now.
    const there = state.get(node.id)?.place;
    const among = moving.has(node.id) && there !== undefined;
    const at = among ? clock.moveAfter(there.hlc) : hlc;
    if (hasFields && !among) events[events.length - 1]!.place = place;
    else events.push({ node: node.id, hlc: at, place });
    placed.set(node.id, { value: place, hlc: at });
  }
  const gone = new Set([...known.keys()].filter((id) => !nodes.has(id)));
  events.push(...placeNow.held(placed, gone, clock));
  for (const id of gone) {
    events.push({ node: id, hlc: clock.tick(), deleted: true });
    known.delete(id);
  }
  return events;
}

/**
 * The parent an entry of the state is shown below: the one of its place, or the top level when
 * that is gone. A ring of parents is not looked for: the entry then counts as in its parent.
 */
function shownParent(state: RoomState, id: NodeId): NodeId | undefined {
  const parent = state.get(id)?.place?.value.parent;
  if (parent === undefined || parent === ROOT_ID) return parent;
  return isAlive(state, parent) ? parent : ROOT_ID;
}

/** The entries moved among the siblings below each of the parents, compared to `known`. */
function movedAmong(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  known: ReadonlyMap<NodeId, Projection>,
  parents: ReadonlySet<NodeId>,
): NodeId[] {
  if (parents.size === 0) return [];
  const agreed = new Map<NodeId, Map<NodeId, NodeId | null>>();
  for (const [id, { place }] of known) {
    if (!parents.has(place.parent)) continue;
    const below = agreed.get(place.parent);
    if (below) below.set(id, place.after);
    else agreed.set(place.parent, new Map([[id, place.after]]));
  }
  return [...agreed].flatMap(([parent, anchors]) =>
    movedHere(nodes.get(parent)?.children ?? [], anchors),
  );
}

/** The places of the entries in `moved`, and of those that would go along with them. */
function placesFor(state: RoomState, moved: ReadonlySet<NodeId>) {
  // Only when asked for: most rounds move nothing.
  let all: Map<NodeId, NodeId[]> | undefined;
  const siblings = () => (all ??= arranged(state).siblings);
  const sets = new Map<NodeId, Set<NodeId>>();
  const placeOf = (id: NodeId) => state.get(id)?.place;
  /** Whether the state has an entry below a parent: one another device moved away is not. */
  const isBelow = (id: NodeId, parent: NodeId): boolean => {
    if (placeOf(id)?.value.parent === parent) return true;
    let set = sets.get(parent);
    if (!set) sets.set(parent, (set = new Set(siblings().get(parent))));
    return set.has(id);
  };
  return {
    /** After the nearest sibling before it that others have there too. */
    of(node: TreeNode, among: readonly NodeId[], index: number): Place {
      const parent = node.parentId ?? ROOT_ID;
      for (let at = index - 1; at >= 0; at--) {
        const id = among[at]!;
        if (moved.has(id) || isBelow(id, parent)) return { parent, after: id };
      }
      return { parent, after: null };
    },
    /** What stays where it is, in the parents something left or came into. */
    held(
      placed: ReadonlyMap<NodeId, PlaceSince>,
      deleted: ReadonlySet<NodeId>,
      clock: Clock,
    ): RoomEvent[] {
      const changed = new Set<NodeId>();
      for (const [id, { value }] of placed) {
        const place = placeOf(id);
        // New to the state: nothing hangs after it.
        if (!place) continue;
        changed.add(isAlive(state, place.value.parent) ? place.value.parent : ROOT_ID);
        changed.add(value.parent);
      }
      // A deleted entry keeps its place, but not one on the top level only as its parent is gone.
      const gone = new Set(
        [...deleted].filter((id) => {
          const parent = placeOf(id)?.value.parent ?? ROOT_ID;
          return parent !== ROOT_ID && !isAlive(state, parent);
        }),
      );
      if (gone.size > 0) changed.add(ROOT_ID);
      return [...changed].flatMap((parent) =>
        holdPlaces(parent, siblings().get(parent) ?? [], placeOf, placed, gone, clock),
      );
    },
  };
}

/** What `diffEvents` compares against, as the shared tree has it. */
/** Whether this version knows a kind of node (a newer one may have more). */
export function knownType(type: string): boolean {
  return Object.hasOwn(SHARED_FIELDS, type);
}

/**
 * Nodes of a kind this version does not know, and everything below them: they stay in the
 * state and travel on, but this version leaves them alone.
 */
export function ofNewerVersion(shared: ReadonlyMap<NodeId, SharedNode>): Set<NodeId> {
  const hidden = new Set<NodeId>();
  // A stack of its own, not a call per level: a tree from elsewhere may be any depth.
  const stack: [NodeId, boolean][] = [[ROOT_ID, false]];
  while (stack.length > 0) {
    const [id, inside] = stack.pop()!;
    const node = shared.get(id);
    if (!node) continue;
    const hide = inside || !knownType(node.type);
    if (hide) hidden.add(id);
    for (const child of node.children) stack.push([child, hide]);
  }
  for (const node of shared.values()) if (!knownType(node.type)) hidden.add(node.id);
  return hidden;
}

export function projections(shared: ReadonlyMap<NodeId, SharedNode>): Map<NodeId, Projection> {
  const result = new Map<NodeId, Projection>();
  const newer = ofNewerVersion(shared);
  const indexOf = siblingIndex();
  const none: NodeId[] = [];
  for (const node of shared.values()) {
    if (node.id === ROOT_ID || newer.has(node.id)) continue;
    const parent = node.parentId === null ? undefined : shared.get(node.parentId);
    const siblings = parent?.children ?? none;
    result.set(node.id, project(node as unknown as TreeNode, siblings, indexOf(siblings, node.id)));
  }
  return result;
}
