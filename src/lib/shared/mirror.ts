/**
 * Mirroring open windows of a room: what came in from the room for a window that is
 * open here is done in the browser, too: new tabs open, addresses follow, the order of the
 * tab strip follows the tree, and (if wished) the tab in front.
 *
 * Everything here is pure: no browser.
 */
import { longestIncreasing } from '../tree/fit-order';
import type { NodeId } from '../tree/types';

/** What changed there for windows open here, as `applyShared` found it. */
export interface RoomMirror {
  /** Nodes new from the room (tabs among them may be in a window open here). */
  added: NodeId[];
  /** Tabs open here whose address changed there. */
  navigated: NodeId[];
  /** Windows whose tab in front changed there. */
  activated: NodeId[];
}

export interface TabMove {
  id: number;
  /** The index in the tab strip, as `tabs.move` takes it. */
  index: number;
}

/**
 * The moves that bring the tabs of a strip into a wanted order, one after another. Tabs that
 * keep their order among each other stay; each of the others goes right after the tab before
 * it in the wanted order. Tabs not in `wanted` (Tab-Bat's own page) are not moved.
 */
export function movesToOrder(strip: readonly number[], wanted: readonly number[]): TabMove[] {
  const present = new Set(strip);
  const order = wanted.filter((id) => present.has(id));
  const position = new Map(order.map((id, i) => [id, i]));
  const staying = new Set(
    longestIncreasing(
      strip.filter((id) => position.has(id)),
      (id) => position.get(id)!,
    ),
  );
  const now = [...strip];
  const moves: TabMove[] = [];
  for (const [k, id] of order.entries()) {
    if (staying.has(id)) continue;
    now.splice(now.indexOf(id), 1);
    let index: number;
    if (k > 0) {
      index = now.indexOf(order[k - 1]!) + 1;
    } else {
      // First: before the first of the others.
      const first = now.findIndex((other) => position.has(other));
      index = first < 0 ? now.length : first;
    }
    now.splice(index, 0, id);
    moves.push({ id, index });
  }
  return moves;
}
