/**
 * A menu that opens below its button with its right edge at the button's (`right: 0`), kept
 * inside the page: where it would leave the window on the left (a narrow window, large
 * text, a button left of the middle), it moves right until it is inside, by the margin. At
 * most as wide as the page without its scrollbar (which `100vw` counts as room), so that the
 * page never scrolls sideways for it. Used as `use:keepInView={{ min: '11rem' }}`.
 */
export interface KeepInViewOptions {
  /** The width the menu has at least, where the page has room for it. */
  min: string;
  /** The width the menu has at most, where the page has room for it. */
  max?: string;
}

/** Space kept free at the window's edges, in pixels. */
export const VIEW_MARGIN = 8;

/**
 * How far the menu's right edge moves past its button's (a value for `right`), so that its
 * left edge is at least the margin inside the window; undefined when it is inside already.
 */
export function rightShift(left: number, margin = VIEW_MARGIN): number | undefined {
  return left < margin ? left - margin : undefined;
}

export function keepInView(panel: HTMLElement, options: KeepInViewOptions): void {
  const room = document.documentElement.clientWidth - 2 * VIEW_MARGIN;
  if (options.max !== undefined) panel.style.maxWidth = `min(${options.max}, ${room}px)`;
  else panel.style.maxWidth = `${room}px`;
  panel.style.minWidth = `min(${options.min}, ${room}px)`;
  const shift = rightShift(panel.getBoundingClientRect().left);
  if (shift !== undefined) panel.style.right = `${shift}px`;
}
