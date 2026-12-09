/**
 * Where a row lands when the list scrolls to it. Windows grow downwards, so a window
 * goes near the top, with a little of what is above it still in view; a tab goes there
 * together with its window if it is still in view then, else into the middle.
 *
 * All values are page coordinates as now on screen (getBoundingClientRect). Returns how far
 * to scroll down (negative: up).
 */
export interface ScrollGeometry {
  /** The top of the free part of the list, below the toolbar and search. */
  viewTop: number;
  /** The bottom of the page. */
  viewBottom: number;
  /** The row to show. */
  row: { top: number; bottom: number };
  /** The row of the window it is in (the row itself for a window), if any. */
  windowRow?: { top: number };
  /** The height of the head that shows above a window whose row is out of view. */
  stickyHeight?: number;
}

/** The height of the head that names the window while its row is out of view. */
export const WINDOW_HEAD_HEIGHT = 28;

/** How much of what is above a window stays in view: part of the page, at most this. */
const CONTEXT_SHARE = 0.15;
const CONTEXT_MAX = 80;

export function scrollDelta({
  viewTop,
  viewBottom,
  row,
  windowRow,
  stickyHeight = 0,
}: ScrollGeometry): number {
  const height = viewBottom - viewTop;
  if (windowRow) {
    const context = Math.min(height * CONTEXT_SHARE, CONTEXT_MAX);
    const delta = windowRow.top - (viewTop + context);
    // The row itself must be fully in view, with a row's room below it.
    const room = row.bottom - row.top;
    if (row.bottom - delta <= viewBottom - room) return delta;
  }
  // Into the middle of the part below the window head.
  const top = viewTop + (windowRow && windowRow.top !== row.top ? stickyHeight : 0);
  return (row.top + row.bottom) / 2 - (top + viewBottom) / 2;
}

/**
 * How far to scroll down so that an element ends above what covers the bottom of the page
 * (a notice floating there), with a small gap: 0 when it is clear already or nothing covers
 * it (`coveredFrom` undefined). An element too tall for the room in between keeps its top in
 * view: it never goes up under the top (`viewTop`).
 */
export function clearOfBottom(
  element: { top: number; bottom: number },
  coveredFrom: number | undefined,
  viewTop: number,
  gap = 4,
): number {
  if (coveredFrom === undefined) return 0;
  const delta = Math.min(element.bottom + gap - coveredFrom, element.top - viewTop);
  return Math.max(0, delta);
}
