/**
 * Where tabs go in the browser's tab strip when they move in the tree (out of the browser
 * actions, so that the rule can be tested on plain indexes).
 */
import { movesToOrder, type TabMove } from '../../shared/mirror';

/** Where the moved tabs' neighbours stand now, as read from the browser. */
export interface MoveSpot {
  /** The index of the next open neighbour; undefined when there is none or it is gone. */
  next?: number;
  /** The index of the previous open neighbour, likewise. */
  previous?: number;
  /** Whether the tabs stay in their window. */
  sameWindow: boolean;
  /** The current indexes of the moving tabs (undefined for one that is gone). */
  moved: readonly (number | undefined)[];
}

/**
 * The index for `tabs.move`: before the next open neighbour, or after the previous one; -1
 * (the end) without either. Within one window, the moved tabs that stand before that spot
 * leave it when they go, which shifts it to the left; tabs from another window shift nothing.
 */
export function moveIndex({ next, previous, sameWindow, moved }: MoveSpot): number {
  const spot = next ?? (previous === undefined ? undefined : previous + 1);
  if (spot === undefined) return -1;
  if (!sameWindow) return spot;
  return spot - moved.filter((i) => i !== undefined && i < spot).length;
}

/**
 * The moves that bring the tabs `moving` of a window's strip to where the tree has them
 * (`order`: the window's open tabs in the tree's order): each right after the open tab before it
 * there, else before the one after it. The other tabs keep the order the browser has, also where
 * the tree does not know of it yet.
 */
export function movesLikeTree(
  strip: readonly number[],
  order: readonly number[],
  moving: ReadonlySet<number>,
): TabMove[] {
  const present = new Set(strip);
  const wanted = strip.filter((id) => !moving.has(id));
  for (const [i, id] of order.entries()) {
    if (!moving.has(id) || !present.has(id)) continue;
    const previous = order.slice(0, i).findLast((other) => wanted.includes(other));
    const next = order.slice(i + 1).find((other) => wanted.includes(other));
    const at =
      previous !== undefined
        ? wanted.indexOf(previous) + 1
        : next !== undefined
          ? wanted.indexOf(next)
          : wanted.length;
    wanted.splice(at, 0, id);
  }
  return movesToOrder(strip, wanted);
}

/**
 * The moves, one tab at a time, that put `tabIds` (in their order) at `index` of a window's
 * strip (-1: at the end). Chrome moves several tabs given at once one after another, each
 * to the index plus its place, which mixes them up when they go to the right; moved one by
 * one in this order, they land as wanted.
 */
export function movesWithin(
  strip: readonly number[],
  tabIds: readonly number[],
  index: number,
): TabMove[] {
  const moving = new Set(tabIds);
  const wanted = strip.filter((id) => !moving.has(id));
  wanted.splice(index < 0 ? wanted.length : index, 0, ...tabIds);
  return movesToOrder(strip, wanted);
}
