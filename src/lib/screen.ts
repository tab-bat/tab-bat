import { browser } from 'wxt/browser';
import { own } from './guards';

export interface WindowBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** How much of a window must be on a screen to reuse its remembered position. */
const MIN_VISIBLE_PX = 100;

/** Whether at least 100 × 100 pixels of the window lie on one of the given work areas. */
export function isVisibleOn(bounds: WindowBounds, workAreas: WindowBounds[]): boolean {
  return workAreas.some((area) => {
    const width =
      Math.min(bounds.left + bounds.width, area.left + area.width) -
      Math.max(bounds.left, area.left);
    const height =
      Math.min(bounds.top + bounds.height, area.top + area.height) - Math.max(bounds.top, area.top);
    return width >= MIN_VISIBLE_PX && height >= MIN_VISIBLE_PX;
  });
}

/** The work area a rectangle overlaps most, if any. */
export function areaOf(bounds: WindowBounds, workAreas: WindowBounds[]): WindowBounds | undefined {
  let best: WindowBounds | undefined;
  let bestOverlap = 0;
  for (const area of workAreas) {
    const width =
      Math.min(bounds.left + bounds.width, area.left + area.width) -
      Math.max(bounds.left, area.left);
    const height =
      Math.min(bounds.top + bounds.height, area.top + area.height) - Math.max(bounds.top, area.top);
    const overlap = Math.max(0, width) * Math.max(0, height);
    if (overlap > bestOverlap) {
      best = area;
      bestOverlap = overlap;
    }
  }
  return best;
}

/**
 * Where to open a window again. A normal window goes back to its position if that is still
 * on a screen. A maximized window goes to the screen it was maximized on: if its normal
 * position is on another screen, the window is moved onto that screen first (keeping its
 * size where it fits), so that maximizing happens on the right screen. Returns undefined
 * if the browser should choose.
 */
export function placeForOpening(
  window: { bounds?: WindowBounds; maximizedBounds?: WindowBounds; state?: string },
  workAreas: WindowBounds[],
): WindowBounds | undefined {
  const normal = window.bounds && isVisibleOn(window.bounds, workAreas) ? window.bounds : undefined;
  const maximized = window.state === 'maximized' || window.state === 'fullscreen';
  const target =
    maximized && window.maximizedBounds ? areaOf(window.maximizedBounds, workAreas) : undefined;
  if (!target) return normal;
  if (normal && areaOf(normal, workAreas) === target) return normal;
  const width = Math.min(window.bounds?.width ?? Math.round(target.width * 0.8), target.width);
  const height = Math.min(window.bounds?.height ?? Math.round(target.height * 0.8), target.height);
  return {
    left: target.left + Math.round((target.width - width) / 2),
    top: target.top + Math.round((target.height - height) / 2),
    width,
    height,
  };
}

/** The work areas of the screens, or undefined where the browser does not tell. */
export async function workAreas(): Promise<WindowBounds[] | undefined> {
  const display = browser.system?.display;
  if (!display) return undefined;
  return (await display.getInfo()).map((d) => d.workArea);
}

/**
 * The given bounds if they are still mostly on one of the current screens, otherwise
 * undefined. A monitor may have been unplugged or rearranged since they were stored.
 */
export async function boundsIfVisible(
  bounds: WindowBounds | undefined | null,
): Promise<WindowBounds | undefined> {
  if (!bounds) return undefined;
  const display = browser.system?.display;
  if (!display) return bounds;
  const displays = await display.getInfo();
  return isVisibleOn(
    bounds,
    displays.map((d) => d.workArea),
  )
    ? bounds
    : undefined;
}

/** A screen's size as a key ("1920x1040"), for widths remembered per screen size. */
export const sizeKey = (area: WindowBounds) => `${area.width}x${area.height}`;

/**
 * The tree window's width on a screen: as the user last set it on a screen of that size;
 * on a new size the one of the closest size, scaled; at first about a fifth of the screen.
 */
export function dockWidth(area: WindowBounds, widths: Record<string, number>): number {
  const fitting = (width: number) => Math.round(Math.min(Math.max(width, 320), area.width * 0.6));
  const known = own(widths, sizeKey(area));
  if (known) return fitting(known);
  const closest = Object.entries(widths)
    .map(([key, width]) => ({ screen: Number(key.split('x')[0]), width }))
    .filter(({ screen }) => screen > 0)
    .sort((a, b) => Math.abs(a.screen - area.width) - Math.abs(b.screen - area.width))[0];
  if (closest) return fitting((closest.width * area.width) / closest.screen);
  return fitting(area.width * 0.2);
}

/** How far a new window is shifted from the last one on the same screen, as browsers do. */
const CASCADE_PX = 24;

/**
 * Where a window goes that Tab-Bat opens (or that opens while Tab-Bat is in front) without
 * a place of its own: on Tab-Bat's screen, not on the one of the last browser window.
 * At the size of the last browser window (fitted to the screen). If that window is on the
 * same screen, a little below and right of it; otherwise beside Tab-Bat where there is
 * room, else in the middle of the screen.
 */
export function placeForNew(
  last: WindowBounds | undefined,
  area: WindowBounds,
  tree: WindowBounds,
): WindowBounds {
  const width = Math.min(last?.width ?? Math.round(area.width * 0.7), area.width);
  const height = Math.min(last?.height ?? Math.round(area.height * 0.8), area.height);
  const right = area.left + area.width;
  const bottom = area.top + area.height;
  if (last && areaOf(last, [area])) {
    let left = last.left + CASCADE_PX;
    let top = last.top + CASCADE_PX;
    if (left + width > right) left = area.left;
    if (top + height > bottom) top = area.top;
    return { left: Math.max(left, area.left), top: Math.max(top, area.top), width, height };
  }
  const top = area.top + Math.round((area.height - height) / 2);
  const roomRight = right - (tree.left + tree.width);
  const roomLeft = tree.left - area.left;
  if (roomRight >= width && roomRight >= roomLeft) {
    const start = tree.left + tree.width;
    return { left: start + Math.round((roomRight - width) / 2), top, width, height };
  }
  if (roomLeft >= width) {
    return { left: area.left + Math.round((roomLeft - width) / 2), top, width, height };
  }
  return { left: area.left + Math.round((area.width - width) / 2), top, width, height };
}

/**
 * A window moved and, if need be, shrunk so that it lies wholly on a work area; undefined if
 * it does already.
 */
export function fitInto(bounds: WindowBounds, area: WindowBounds): WindowBounds | undefined {
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  const left = Math.min(Math.max(bounds.left, area.left), area.left + area.width - width);
  const top = Math.min(Math.max(bounds.top, area.top), area.top + area.height - height);
  const same =
    left === bounds.left &&
    top === bounds.top &&
    width === bounds.width &&
    height === bounds.height;
  return same ? undefined : { left, top, width, height };
}
