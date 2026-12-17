/**
 * A window taken out of the archive on one device while another deletes it from its archive
 * (a full archive deletes by itself): taking it out wins, and it stays whole. The deletion is
 * one event per entry, the taking out one for the window only, so by time alone the window
 * would stay without its tabs, or go with them.
 *
 * Three changes elsewhere win over the deletion, each not known to the device that deletes:
 *
 * - the mark `archivedAt` is another one: cleared, or newer (opened and closed into the
 *   archive again);
 * - the window holds something kept now (`holdsKept`: a star, a note), which the archive never
 *   deletes;
 * - an entry was moved out of the window: that entry stays, with what is in it.
 *
 * And three places to see it:
 *
 * - the device that made the change meets the deletion before its change went out
 *   (`keepTakenOut`);
 * - the device that deleted it meets the change before its deletion went out (`letBackIn`);
 * - both went out before either was read (two storage locations, two rounds at once): the
 *   device that deleted it remembers what it deleted from the archive (`PrunedWindow`), and
 *   takes that deletion back when the change arrives (`takeBackDeletions`).
 *
 * All of it goes out as ordinary changes of the entries, newer than the deletion, so a device
 * of an older version takes it like any other. Pure.
 */
import { own } from '../guards';
import {
  applyEvents,
  fieldsIn,
  isAlive,
  memberOf,
  type Clock,
  type Hlc,
  type Projection,
  type RoomEvent,
  type RoomState,
} from '../shared/crdt';
import { holdsKept } from '../tree/archive';
import { ROOT_ID, type NodeId, type TreeNode } from '../tree/types';

/** A window this device deleted from the archive, as far as needed to take that back. */
export interface PrunedWindow {
  id: NodeId;
  /** Its mark when it was deleted: another one now says that it was taken out elsewhere. */
  archivedAt: number;
  /** Whether it held something kept when it was deleted (by hand: the archive skips those). */
  kept?: true;
  /** What was deleted with it and is not there again yet, itself included. */
  ids: NodeId[];
  /** The first and the last deletion of that exchange. */
  from: Hlc;
  to: Hlc;
}

/**
 * How many deleted entries a list's record remembers, of the newest exchanges. One exchange is
 * never cut: an archive of any size can be cleared at once.
 */
export const MAX_PRUNED_ENTRIES = 10_000;

type Known = ReadonlyMap<NodeId, Projection>;
type Nodes = ReadonlyMap<NodeId, TreeNode>;
type Lookup = (id: NodeId) => TreeNode | undefined;

/** The archive mark of an entry as last agreed; undefined: no window in the archive. */
function markOf(projection: Projection | undefined): number | undefined {
  if (!projection || own(projection.fields, 'type') !== 'window') return undefined;
  const mark = own(projection.fields, 'archivedAt');
  return typeof mark === 'number' ? mark : undefined;
}

/** The archive mark of an entry in the shared state, deleted or not. */
const markIn = (state: RoomState, id: NodeId): unknown =>
  own(state.get(id)?.fields ?? {}, 'archivedAt')?.value ?? undefined;

/** The ids by the parent that `parentOf` gives them. */
function childrenBy(ids: Iterable<NodeId>, parentOf: (id: NodeId) => NodeId | undefined) {
  const below = new Map<NodeId, NodeId[]>();
  for (const id of ids) {
    const parent = parentOf(id);
    if (parent === undefined) continue;
    const children = below.get(parent);
    if (children) children.push(id);
    else below.set(parent, [id]);
  }
  return below;
}

/** A window known as in the archive, as last agreed. */
interface KnownWindow {
  id: NodeId;
  archivedAt: number;
  /** Everything known in it, itself first. */
  ids: NodeId[];
  kept: () => boolean;
}

/** The windows known as in the archive for which `wanted` holds. */
function knownWindows(known: Known, wanted: (id: NodeId) => boolean): KnownWindow[] {
  const found = [...known].flatMap(([id, projection]) => {
    const archivedAt = markOf(projection);
    return archivedAt !== undefined && wanted(id) ? [{ id, archivedAt }] : [];
  });
  if (found.length === 0) return [];
  const below = childrenBy(known.keys(), (id) => known.get(id)!.place.parent);
  const get: Lookup = (id) => {
    const projection = known.get(id);
    if (!projection) return undefined;
    // As a node has them: a field that is not set is missing there, not null.
    const fields = Object.entries(projection.fields).filter(([, value]) => value !== null);
    return { ...Object.fromEntries(fields), id, children: below.get(id) ?? [] } as never;
  };
  return found.map((window) => {
    const ids = [window.id];
    const seen = new Set(ids);
    // `ids` grows while it is walked: parents before what is in them.
    for (const id of ids) {
      for (const child of below.get(id) ?? []) {
        if (seen.has(child)) continue;
        seen.add(child);
        ids.push(child);
      }
    }
    return { ...window, ids, kept: () => holdsKept(get, window.id) };
  });
}

/**
 * The entries of the state as nodes by the places last set, those only for which `there`
 * holds. The children are looked up once, when the first is asked for.
 */
function nodesIn(
  state: RoomState,
): (
  there: (id: NodeId) => boolean,
  counts?: (id: NodeId, field: string, hlc: Hlc) => boolean,
) => Lookup {
  let below: Map<NodeId, NodeId[]> | undefined;
  return (there, counts) => (id) => {
    const entry = state.get(id);
    if (!entry || !there(id)) return undefined;
    below ??= childrenBy(state.keys(), (each) => state.get(each)?.place?.value.parent);
    const fields = counts
      ? Object.entries(entry.fields).filter(([field, { hlc }]) => counts(id, field, hlc))
      : undefined;
    const seen = fields ? { ...entry, fields: Object.fromEntries(fields) } : entry;
    return { ...fieldsIn(seen), id, children: below.get(id) ?? [] } as never;
  };
}

/**
 * Whether an entry of the state is outside a window by the places last set, in something that
 * is there (`there`) all the way up to the top level.
 */
function movedOut(
  state: RoomState,
  entry: NodeId,
  window: NodeId,
  there: (id: NodeId) => boolean,
): boolean {
  const seen = new Set<NodeId>();
  let at: NodeId | undefined = entry;
  while (at !== undefined && at !== ROOT_ID) {
    if (at === window || seen.has(at) || !there(at)) return false;
    seen.add(at);
    at = state.get(at)?.place?.value.parent;
  }
  return at === ROOT_ID;
}

/**
 * The place that takes an entry out of what was deleted together (`ids`): its own, or that of
 * what it is in, whichever is the first to lead to something else.
 */
function placeLeading(state: RoomState, entry: NodeId, ids: ReadonlySet<NodeId>): Hlc | undefined {
  const seen = new Set<NodeId>();
  let at = entry;
  for (;;) {
    const place = state.get(at)?.place;
    if (!place || !ids.has(place.value.parent) || seen.has(at)) return place?.hlc;
    seen.add(at);
    at = place.value.parent;
  }
}

/** A change of an entry that changes nothing but that it is there again. */
const thereAgain = (id: NodeId, type: unknown, clock: Clock): RoomEvent => ({
  node: id,
  hlc: clock.tick(),
  fields: { type },
});

/** The entry on the top level that an entry of the list is in, or is itself. */
function topOf(nodes: Nodes, id: NodeId): NodeId {
  let at = id;
  for (let up = nodes.get(at)?.parentId; up && up !== ROOT_ID; up = nodes.get(at)?.parentId) {
    at = up;
  }
  return at;
}

/**
 * On the device that took a window out, put something kept into it or moved something out of
 * it: what the shared state has as deleted along with the window is there again, before that
 * deletion is taken into the tree.
 */
export function keepTakenOut(
  state: RoomState,
  known: Known,
  view: () => Nodes,
  pending: readonly NodeId[],
  clock: Clock,
): RoomEvent[] {
  const deleted = knownWindows(known, (id) => state.has(id) && !isAlive(state, id));
  if (deleted.length === 0) return [];
  const nodes = view();
  const closing = new Set(pending);
  const events: RoomEvent[] = [];
  for (const window of deleted) {
    const here = nodes.get(window.id);
    const stays =
      here?.type === 'window' &&
      (here.archivedAt !== window.archivedAt ||
        (holdsKept((id) => nodes.get(id), window.id) && !window.kept()));
    for (const id of window.ids) {
      const node = nodes.get(id);
      if (!node || closing.has(id) || isAlive(state, id)) continue;
      if (stays || topOf(nodes, id) !== window.id) events.push(thereAgain(id, node.type, clock));
    }
  }
  applyEvents(state, events);
  return events;
}

/**
 * On the device that deleted a window from its archive: what stays, as it was changed elsewhere
 * meanwhile, is no longer known here, so that it is not sent as deleted and comes in as new.
 * `isHere`: in the tree, in whatever list. Gives the entries that come in.
 */
export function letBackIn(
  state: RoomState,
  known: Map<NodeId, Projection>,
  isHere: (id: NodeId) => boolean,
): NodeId[] {
  const there = (id: NodeId) => isAlive(state, id);
  const get = nodesIn(state)(there);
  const back: NodeId[] = [];
  for (const window of knownWindows(known, (id) => !isHere(id))) {
    const stays =
      there(window.id) &&
      (markIn(state, window.id) !== window.archivedAt ||
        (holdsKept(get, window.id) && !window.kept()));
    for (const id of window.ids) {
      if (isHere(id)) continue;
      // What a third device deleted with the window goes too, not only what is there: sent as
      // deleted once more, it would be newer than the deletion that device takes back.
      if (!stays && !(there(id) && movedOut(state, id, window.id, there))) continue;
      known.delete(id);
      if (there(id)) back.push(id);
    }
  }
  return back;
}

/**
 * Says of entries that they are there again: for a device whose record went back to before it
 * sent their deletion, which it may still have to read in another storage location.
 */
export function sayThereAgain(state: RoomState, ids: NodeId[], clock: Clock): RoomEvent[] {
  const events = ids.map((id) => thereAgain(id, state.get(id)?.fields.type?.value, clock));
  applyEvents(state, events);
  return events;
}

/**
 * What a stored record remembers, without what does not have the form expected here (written by
 * another version, damaged): the list must go on syncing with it.
 */
export function soundPruned(stored: unknown): PrunedWindow[] {
  if (!Array.isArray(stored)) return [];
  const text = (value: unknown) => typeof value === 'string';
  return stored.filter((each: Partial<Record<keyof PrunedWindow, unknown>> | null) => {
    if (typeof each !== 'object' || each === null) return false;
    const { id, archivedAt, ids, from, to } = each;
    if (!text(id) || !text(from) || !text(to) || typeof archivedAt !== 'number') return false;
    return Array.isArray(ids) && ids.every(text);
  });
}

/** The windows about to be sent as deleted from the archive: known there, and nowhere here. */
export function leavingArchive(
  known: Known,
  isHere: (id: NodeId) => boolean,
): Omit<PrunedWindow, 'from' | 'to'>[] {
  return knownWindows(known, (id) => !isHere(id)).map(({ id, archivedAt, ids, kept }) => ({
    id,
    archivedAt,
    ...(kept() ? { kept: true as const } : {}),
    ids: ids.filter((each) => !isHere(each)),
  }));
}

/** Remembers windows deleted from the archive with the events that say so. */
export function rememberPruned(
  pruned: readonly PrunedWindow[],
  windows: readonly Omit<PrunedWindow, 'from' | 'to'>[],
  events: readonly RoomEvent[],
): PrunedWindow[] {
  const times = events.filter((event) => event.deleted).map((event) => event.hlc);
  const [from, to] = [times[0], times.at(-1)];
  if (from === undefined || to === undefined) return [...pruned];
  const all = [...pruned, ...windows.map((window) => ({ ...window, from, to }))];
  let first = all.length;
  let count = 0;
  while (first > 0) {
    const window = all[first - 1]!;
    count += window.ids.length;
    if (count > MAX_PRUNED_ENTRIES && window.from !== from) break;
    first--;
  }
  return all.slice(first);
}

/**
 * The same for a record that went back to before the deletion (a crash of the computer): known
 * in it, nowhere in the tree, and deleted in the state by this device, as its own packs say.
 */
export function rememberAgain(
  record: {
    state: RoomState;
    known: Known;
    member: string;
    pruned?: PrunedWindow[];
  },
  isHere: (id: NodeId) => boolean,
): PrunedWindow[] {
  return leavingArchive(record.known, isHere).reduce((pruned, window) => {
    const events = window.ids.flatMap((node): RoomEvent[] => {
      const hlc = record.state.get(node)?.deleted;
      return hlc !== undefined && memberOf(hlc) === record.member
        ? [{ node, hlc, deleted: true }]
        : [];
    });
    events.sort((a, b) => (a.hlc < b.hlc ? -1 : 1));
    return rememberPruned(pruned, [window], events);
  }, record.pruned ?? []);
}

/**
 * On the device that deleted windows from its archive and sent that: what stays, as it was
 * changed elsewhere meanwhile, is there again, except what was deleted once more since. A change
 * this device made itself before that deletion does not count: it knew of it, also when its
 * record went back to before both (a crash). Gives the events and what is still to be
 * remembered.
 */
export function takeBackDeletions(
  state: RoomState,
  pruned: readonly PrunedWindow[],
  clock: Clock,
): { events: RoomEvent[]; pruned: PrunedWindow[] } {
  const events: RoomEvent[] = [];
  const nodes = nodesIn(state);
  const left = pruned.flatMap((window) => {
    const { id, archivedAt, from, to } = window;
    // Deleted by that exchange, and nothing since: times of this device's own, so no other
    // deletion lies between them but one it did not know.
    const member = memberOf(from);
    const gone = new Set(
      window.ids.filter((each) => {
        const at = state.get(each)?.deleted;
        if (at === undefined || isAlive(state, each)) return false;
        return at >= from && at <= to && memberOf(at) === member;
      }),
    );
    if (gone.size === 0) return [];
    const there = (each: NodeId) => isAlive(state, each) || gone.has(each);
    const elsewhere = (hlc: Hlc | undefined) =>
      hlc === undefined || hlc > to || memberOf(hlc) !== member;
    const ids = new Set(window.ids);
    const counts = (each: NodeId, field: string, hlc: Hlc) =>
      field === 'type' || !ids.has(each) || elsewhere(hlc);
    const marked = own(state.get(id)?.fields ?? {}, 'archivedAt')?.hlc;
    // Also while the window is here again without what was in it: a change of its place brings
    // back the window alone. Deleted by another device since, it waits: that deletion counts.
    const stays =
      there(id) &&
      ((markIn(state, id) !== archivedAt && elsewhere(marked)) ||
        (!window.kept && holdsKept(nodes(there, counts), id)));
    const back = [...gone].filter(
      (each) =>
        (movedOut(state, each, id, there) && elsewhere(placeLeading(state, each, ids))) ||
        (stays && isIn(state, each, id)),
    );
    if (back.length === 0) return [window];
    events.push(...sayThereAgain(state, back, clock));
    for (const each of back) gone.delete(each);
    return gone.size > 0 ? [{ ...window, ids: [...gone] }] : [];
  });
  return { events, pruned: left };
}

/** Whether an entry of the state is a window, or in it, by the places last set. */
function isIn(state: RoomState, entry: NodeId, window: NodeId): boolean {
  const seen = new Set<NodeId>();
  for (let at: NodeId | undefined = entry; at !== undefined && !seen.has(at);) {
    if (at === window) return true;
    seen.add(at);
    at = state.get(at)?.place?.value.parent;
  }
  return false;
}
