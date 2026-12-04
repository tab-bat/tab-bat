/** A menu's size and the point it opens at, in the window's coordinates. */
export interface MenuPlaceInput {
  /** Where the menu was asked for (the pointer, or a row's corner for the keyboard). */
  x: number;
  y: number;
  /** The menu's size as laid out. */
  width: number;
  height: number;
  /** The window's inner size. */
  viewWidth: number;
  viewHeight: number;
  /** Space kept free at the window's edges. */
  margin?: number;
}

/**
 * Where one side of the menu goes along one axis: the point taken into the window, then
 * after the point when it fits there,
 * else before it (ending at the point) when it fits there, else as close to the point as
 * the window allows, never past its start. The menu's size is kept below the window's by
 * its styles; when it is larger anyway, its start stays in view.
 */
function along(point: number, size: number, view: number, margin: number): number {
  const last = view - margin;
  const at = Math.max(margin, Math.min(point, last));
  if (at + size <= last) return at;
  if (at - size >= margin) return at - size;
  return Math.max(margin, Math.min(at, last - size));
}

/**
 * Where a context menu goes: towards the side with room, flipped to the left of or above
 * the point when it does not fit to the right of or below it, and kept inside the window
 * when it fits on neither side (a narrow side panel).
 */
export function placeMenu(input: MenuPlaceInput): { left: number; top: number } {
  const margin = input.margin ?? 4;
  return {
    left: along(input.x, input.width, input.viewWidth, margin),
    top: along(input.y, input.height, input.viewHeight, margin),
  };
}
