/**
 * A window taken out of the archive on one device while another deletes it from its archive
 * (a full archive deletes by itself): taking it out wins, and it stays whole. The deletion is
 * one event per entry, the taking out one for the window only, so by time alone the window
 * would stay without its tabs, or go with them.
 *
 * Taken out means that the mark `archivedAt` is another one than the device that deletes it
 * knew: cleared, or newer (opened and closed into the archive again). Three places to see it:
 *
 * - the device that took it out meets the deletion before its change went out (`keepTakenOut`);
 * - the device that deleted it meets the change before its deletion went out (`letBackIn`);
 * - both went out before either was read (two storage locations, two rounds at once): the
 *   device that deleted it remembers what it deleted from the archive (`PrunedWindow`), and
 *   takes that deletion back when the change arrives (`takeBackDeletions`).
 *
 * All of it goes out as ordinary changes of the entries, newer than the deletion, so a device
 * of an older version takes it like any other. Pure.
 */
import { own, type DeviceId } from '../guards';
import {
  applyEvents,
  isAlive,
  memberOf,
  type Clock,
  type Hlc,
  type Projection,
  type RoomEvent,
  type RoomState,
} from '../shared/crdt';
import { ROOT_ID, type NodeId, type TreeNode } from '../tree/types';

/** A window this device deleted from the archive, as far as needed to take that back. */
export interface PrunedWindow {
  id: NodeId;
  /** Its mark when it was deleted: another one now says that it was taken out elsewhere. */
  archivedAt: number;
  /** The first and the last deletion of that exchange: what went with the window. */
  from: Hlc;
  to: Hlc;
}

/** How many such windows a list's record remembers, the newest. */
export const MAX_PRUNED = 200;

type Known = ReadonlyMap<NodeId, Projection>;
type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** The archive mark of an entry as last agreed; undefined: no window in the archive. */
function markOf(projection: Projection | undefined): number | undefined {
  if (!projection || own(projection.fields, 'type') !== 'window') return undefined;
  const mark = own(projection.fields, 'archivedAt');
  return typeof mark === 'number' ? mark : undefined;
}

/** The archive mark of an entry in the shared state, deleted or not. */
const markIn = (state: RoomState, id: NodeId): unknown =>
  own(state.get(id)?.fields ?? {}, 'archivedAt')?.value ?? undefined;

/** The windows known as archived for which `wanted` holds, each with everything known in it. */
function knownWindows(known: Known, wanted: (id: NodeId, mark: number) => boolean) {
  const found = new Map<NodeId, NodeId[]>();
  for (const [id, projection] of known) {
    const mark = markOf(projection);
    if (mark !== undefined && wanted(id, mark)) found.set(id, [id]);
  }
  if (found.size === 0) return found;
  const below = new Map<NodeId, NodeId[]>();
  for (const [id, { place }] of known) {
    const children = below.get(place.parent);
    if (children) children.push(id);
    else below.set(place.parent, [id]);
  }
  for (const ids of found.values()) {
    const seen = new Set(ids);
    // `ids` grows while it is walked: parents before what is in them.
    for (const id of ids) {
      for (const child of below.get(id) ?? []) {
        if (seen.has(child)) continue;
        seen.add(child);
        ids.push(child);
      }
    }
  }
  return found;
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
 * On the device that took a window out, or something out of it: what the shared state has as
 * deleted along with the window is there again, before that deletion is taken into the tree.
 */
export function keepTakenOut(
  state: RoomState,
  known: Known,
  view: () => Nodes,
  pending: readonly NodeId[],
  clock: Clock,
): RoomEvent[] {
  const deleted = knownWindows(known, (id) => state.has(id) && !isAlive(state, id));
  if (deleted.size === 0) return [];
  const nodes = view();
  const closing = new Set(pending);
  const events: RoomEvent[] = [];
  for (const [window, ids] of deleted) {
    const here = nodes.get(window);
    const takenOut = here?.type === 'window' && here.archivedAt !== markOf(known.get(window));
    for (const id of ids) {
      const node = nodes.get(id);
      if (!node || closing.has(id) || isAlive(state, id)) continue;
      if (takenOut || topOf(nodes, id) !== window) events.push(thereAgain(id, node.type, clock));
    }
  }
  applyEvents(state, events);
  return events;
}

/**
 * On the device that deleted a window from its archive: taken out elsewhere meanwhile, it and
 * what was in it is no longer known here, so that it is not sent as deleted and comes in as
 * new. `isHere`: in the tree, in whatever list. Gives whether there was one.
 */
export function letBackIn(
  state: RoomState,
  known: Map<NodeId, Projection>,
  isHere: (id: NodeId) => boolean,
): boolean {
  const back = knownWindows(
    known,
    (id, mark) => !isHere(id) && isAlive(state, id) && markIn(state, id) !== mark,
  );
  for (const ids of back.values()) for (const id of ids) if (!isHere(id)) known.delete(id);
  return back.size > 0;
}

/** The windows about to be sent as deleted from the archive: known there, and nowhere here. */
export function leavingArchive(known: Known, isHere: (id: NodeId) => boolean) {
  return [...known].flatMap(([id, projection]) => {
    const archivedAt = markOf(projection);
    return archivedAt !== undefined && !isHere(id) ? [{ id, archivedAt }] : [];
  });
}

/** Remembers windows deleted from the archive with the events that say so. */
export function rememberPruned(
  pruned: readonly PrunedWindow[],
  windows: readonly { id: NodeId; archivedAt: number }[],
  events: readonly RoomEvent[],
): PrunedWindow[] {
  const times = events.filter((event) => event.deleted).map((event) => event.hlc);
  const [from, to] = [times[0], times.at(-1)];
  if (from === undefined || to === undefined) return [...pruned];
  const added = windows.map((window) => ({ ...window, from, to }));
  return [...pruned, ...added].slice(-MAX_PRUNED);
}

/**
 * On the device that deleted windows from its archive and sent that: one whose mark is another
 * one now was taken out elsewhere. What went with it here is there again, except what another
 * device deleted later. Gives the events and what is still to be remembered.
 */
export function takeBackDeletions(
  state: RoomState,
  pruned: readonly PrunedWindow[],
  isHere: (id: NodeId) => boolean,
  clock: Clock,
): { events: RoomEvent[]; pruned: PrunedWindow[] } {
  const events: RoomEvent[] = [];
  const left = pruned.filter(({ id, archivedAt, from, to }) => {
    // Here again some other way (an undo, a tree from before the deletion).
    if (isHere(id)) return false;
    if (markIn(state, id) === archivedAt) return true;
    const member: DeviceId | string = memberOf(from);
    const deletedWithIt = (entry: NodeId): boolean => {
      const at = state.get(entry)?.deleted;
      return at !== undefined && at >= from && at <= to && memberOf(at) === member;
    };
    // Deleted by another device after it was taken out: that deletion counts.
    if (!isAlive(state, id) && !deletedWithIt(id)) return true;
    for (const [entry, { fields }] of state) {
      if (isAlive(state, entry) || !deletedWithIt(entry)) continue;
      if (isIn(state, entry, id)) events.push(thereAgain(entry, fields.type?.value, clock));
    }
    return false;
  });
  applyEvents(state, events);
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
