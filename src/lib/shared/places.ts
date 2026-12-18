/**
 * The order of siblings from their "after" links, and the places a device sends so that the
 * shared order becomes the one of its tree.
 *
 * A place says "after this neighbour", but a neighbour that goes says nothing about the entry
 * behind it: a place counts as a change of its entry, and one sent without need brings an entry
 * back that another device deleted meanwhile. So a deleted entry keeps its place in the order
 * (it is left out of the tree only, `materialize`), and a place goes out only
 *
 * - for an entry that is new or was moved here (`movedHere`), with the time of now, and
 * - for an entry that hangs after one that moved, and would go along with it: it stays where it
 *   is by a place only just newer than its last one (`Clock.after`), older than any deletion.
 *
 * Pure, like `crdt.ts`.
 */
import type { NodeId } from '../tree/types';
import type { Clock, Hlc, Place, RoomEvent } from './crdt';

/** A place and since when. */
export interface PlaceSince {
  value: Place;
  hlc: Hlc;
}

/**
 * Siblings from their "after" links: depth first, each followed by what comes after it, in the
 * order `first` gives for several after the same one. Those whose anchor is not among them, and
 * links in a ring, come last, in the opposite order.
 */
export function inOrder(
  ids: readonly NodeId[],
  anchorOf: (id: NodeId) => NodeId | null,
  first: (a: NodeId, b: NodeId) => number,
): NodeId[] {
  const inList = new Set(ids);
  const after = new Map<NodeId | null, NodeId[]>();
  for (const id of ids) {
    const anchor = anchorOf(id);
    if (anchor !== null && !inList.has(anchor)) continue;
    const list = after.get(anchor);
    if (list) list.push(id);
    else after.set(anchor, [id]);
  }
  for (const list of after.values()) if (list.length > 1) list.sort(first);
  const result: NodeId[] = [];
  const done = new Set<NodeId>();
  // With a stack of its own, not by calling itself: tabs added one after another form one
  // chain as long as the siblings.
  const visit = (start: NodeId | null) => {
    const stack = [{ ids: after.get(start) ?? [], next: 0 }];
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const id = top.ids[top.next++];
      if (id === undefined) {
        stack.pop();
        continue;
      }
      if (done.has(id)) continue;
      done.add(id);
      result.push(id);
      stack.push({ ids: after.get(id) ?? [], next: 0 });
    }
  };
  visit(null);
  if (done.size === ids.length) return result;
  for (const id of ids.filter((each) => !done.has(each)).sort((a, b) => -first(a, b))) {
    if (done.has(id)) continue;
    done.add(id);
    result.push(id);
    visit(id);
  }
  return result;
}

/** The newest place first; of one time by id, so that every device has the same order. */
export function newestFirst(
  placeOf: (id: NodeId) => PlaceSince | undefined,
): (a: NodeId, b: NodeId) => number {
  return (a, b) => {
    const [x, y] = [placeOf(a)?.hlc ?? '', placeOf(b)?.hlc ?? ''];
    if (x !== y) return x > y ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  };
}

/** The indexes of a longest run of rising numbers in a list, not next to each other. */
function longestRise(numbers: readonly number[]): Set<number> {
  /** Per length: the index of the smallest number a run of that length can end with. */
  const ends: number[] = [];
  const before: number[] = [];
  for (const [index, value] of numbers.entries()) {
    let [low, high] = [0, ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (numbers[ends[middle]!]! < value) low = middle + 1;
      else high = middle;
    }
    before.push(low > 0 ? ends[low - 1]! : -1);
    ends[low] = index;
  }
  const rise = new Set<number>();
  for (let at = ends.at(-1) ?? -1; at >= 0; at = before[at]!) rise.add(at);
  return rise;
}

/**
 * The entries moved among their siblings: the fewest whose move turns the order last agreed
 * into the one of now. `agreed`: the anchor last agreed of those that had this parent then.
 * Two neighbours that changed places are a move of either one.
 */
export function movedHere(
  siblings: readonly NodeId[],
  agreed: ReadonlyMap<NodeId, NodeId | null>,
): NodeId[] {
  const now = new Map(siblings.map((id, index) => [id, index]));
  // Two after the same one: one of them waits to be closed, and is known where it is now.
  const asNow = (a: NodeId, b: NodeId) => (now.get(a) ?? -1) - (now.get(b) ?? -1);
  const was = new Map(
    inOrder([...agreed.keys()], (id) => agreed.get(id)!, asNow).map((id, index) => [id, index]),
  );
  const stayed = siblings.filter((id) => was.has(id));
  const rise = longestRise(stayed.map((id) => was.get(id)!));
  return stayed.filter((_, index) => !rise.has(index));
}

/**
 * The places that keep the siblings below `parent` where they are while others move: in the
 * shared order (`before`, deleted ones included) the entries of `placed` left their place, and
 * have the ones given now; those of `gone` left it without another. Every other entry that hung
 * after one that left, or would now be sorted elsewhere, gets its neighbour as anchor, with a
 * time only just newer than its place's.
 */
export function holdPlaces(
  parent: NodeId,
  before: readonly NodeId[],
  placeOf: (id: NodeId) => PlaceSince | undefined,
  placed: ReadonlyMap<NodeId, PlaceSince>,
  gone: ReadonlySet<NodeId>,
  clock: Clock,
): RoomEvent[] {
  const wanted = withPlaced(
    parent,
    before.filter((id) => !placed.has(id) && !gone.has(id)),
    placed,
  );
  const there = new Set(before);
  const held = new Map<NodeId, PlaceSince>();
  const current = (id: NodeId) => held.get(id) ?? placed.get(id) ?? placeOf(id);
  const first = newestFirst(current);
  const events: RoomEvent[] = [];
  // The entries the next one can come after: the last one, its anchor, the anchor of that …
  // up to the start of the list (null). `inOrder` gives the order wanted exactly when each
  // entry's anchor is among them, and is followed by what is newer than the entry.
  let path: (NodeId | null)[] = [null];
  let depth = new Map<NodeId | null, number>([[null, 0]]);
  for (const id of wanted) {
    const place = current(id);
    const anchor = place?.value.after ?? null;
    const at = depth.get(anchor);
    const sibling = at === undefined ? undefined : path[at + 1];
    const fits = at !== undefined && (sibling == null || first(sibling, id) < 0);
    if (!fits) {
      // Here only as its parent is gone, its anchor in that parent: held here, on the top level.
      const lifted = place?.value.parent !== parent;
      const left = anchor === null || there.has(anchor) || placed.has(anchor) || lifted;
      if (!place || (at === undefined && !left)) {
        // Its anchor went before: not touched, it comes last, with what is after it.
        path = [id];
        depth = new Map([[id, 0]]);
        continue;
      }
      const value = { parent, after: path.at(-1) ?? null };
      const hlc = clock.after(place.hlc);
      held.set(id, { value, hlc });
      events.push({ node: id, hlc, place: value });
    }
    const keep = fits ? at + 1 : path.length;
    for (const passed of path.splice(keep)) depth.delete(passed);
    depth.set(id, path.length);
    path.push(id);
  }
  return events;
}

/** The siblings that stayed, with those placed among them. */
function withPlaced(
  parent: NodeId,
  stayed: readonly NodeId[],
  placed: ReadonlyMap<NodeId, PlaceSince>,
): NodeId[] {
  const next = new Map<NodeId | null, NodeId>();
  for (const [id, { value }] of placed) if (value.parent === parent) next.set(value.after, id);
  const result: NodeId[] = [];
  const follow = (id: NodeId | null) => {
    for (let at = next.get(id); at !== undefined; at = next.get(at)) result.push(at);
  };
  follow(null);
  for (const id of stayed) {
    result.push(id);
    follow(id);
  }
  return result;
}
