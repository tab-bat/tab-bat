/**
 * Docking (optional, off by default): the tree window at the left edge of its screen,
 * full height, at the width the user gave it on a screen of that size (`tree`); with `all`
 * also browser windows next to it, filling the rest of that screen.
 *
 * Only the screen the tree window is on counts: windows on other screens are never
 * touched. And it happens only on certain occasions, never while the user moves or sizes a
 * browser window themselves:
 * - when the option is switched on,
 * - when the tree window opens, is moved or resized (it goes back to the edge of the
 *   screen it is now on, keeping a new width for screens of that size; in mode `all` the
 *   browser windows there follow),
 * - when the screens change (another resolution, a screen added or removed),
 * - mode `all` only: when a new browser window opens on that screen, and when Tab-Bat
 *   brings a browser window to the front or opens one (a click in the list, the quick
 *   list), if that window lands on that screen.
 *
 * Needs the screens' work areas, so Chrome only; under Wayland the window manager places
 * windows itself anyway.
 *
 * Also here (always on): new windows go to Tab-Bat's screen, both those Tab-Bat opens
 * without a place of their own and those that open while Tab-Bat is in front (Ctrl+N there
 * is the browser's own key).
 */
import { browser, type Browser } from 'wxt/browser';
import {
  areaOf,
  dockWidth,
  fitInto,
  placeForNew,
  sizeKey,
  workAreas,
  type WindowBounds,
} from '../screen';
import { dockModeSetting, dockWidthsSetting, type DockMode } from '../settings';
import { getTreeWindowId, watchTreeWindowId } from '../tree-window';
import { gone } from './browser-io';
import { own } from '../guards';

let mode: DockMode = 'off';
/** Windows being placed by us, so that their bounds events do not start it again. */
const placing = new Set<number>();

/** Whether docking can work here at all (Chrome tells the screens' work areas). */
export function canAttach(): boolean {
  return Boolean(browser.system?.display);
}

const center = (b: WindowBounds) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
const contains = (area: WindowBounds, point: { x: number; y: number }) =>
  point.x >= area.left &&
  point.x < area.left + area.width &&
  point.y >= area.top &&
  point.y < area.top + area.height;

function boundsOf(window: Browser.windows.Window): WindowBounds | undefined {
  const { left, top, width, height } = window;
  if (left === undefined || top === undefined || width === undefined || height === undefined) {
    return undefined;
  }
  return { left, top, width, height };
}

/** The tree window, its bounds and the work area of the screen it is on. */
async function treeArea(): Promise<
  { id: number; tree: WindowBounds; area: WindowBounds } | undefined
> {
  const id = await getTreeWindowId();
  if (id === null) return undefined;
  const window = await gone(browser.windows.get(id));
  const tree = window && boundsOf(window);
  // ignore: screens unknown (Firefox, or refused): nothing is placed.
  const areas = await workAreas().catch(() => undefined);
  if (!tree || !areas) return undefined;
  const area = areaOf(tree, areas);
  return area ? { id, tree, area } : undefined;
}

/** Puts a window at the given place in one step, unless it is there already. */
async function place(windowId: number, bounds: WindowBounds): Promise<void> {
  const window = await gone(browser.windows.get(windowId));
  if (!window || window.state === 'minimized' || window.state === 'fullscreen') return;
  const current = boundsOf(window);
  const same =
    window.state === 'normal' &&
    current?.left === bounds.left &&
    current.top === bounds.top &&
    current.width === bounds.width &&
    current.height === bounds.height;
  if (same) return;
  placing.add(windowId);
  try {
    // State and place together, so that nothing happens in between (a maximized window
    // would otherwise first jump to its old normal place, maybe on another screen).
    await browser.windows.update(windowId, { state: 'normal', ...bounds });
  } catch {
    // ignore: gone or refused: the window stays where it is.
  } finally {
    setTimeout(() => placing.delete(windowId), 800);
  }
}

/** Places a browser window next to the tree window, if it is on the tree window's screen. */
async function fit(windowId: number, found?: Awaited<ReturnType<typeof treeArea>>): Promise<void> {
  if (mode !== 'all') return;
  const where = found ?? (await treeArea());
  if (!where || windowId === where.id) return;
  const window = await gone(browser.windows.get(windowId));
  if (window?.type !== 'normal') return;
  const bounds = boundsOf(window);
  if (!bounds || !contains(where.area, center(bounds))) return;
  const { area, tree } = where;
  await place(windowId, {
    left: area.left + tree.width,
    top: area.top,
    width: area.width - tree.width,
    height: area.height,
  });
}

/**
 * The tree window to the left edge of its screen, at full height and its width there; with
 * `resized` the user has just changed it, so its width is kept for screens of that size.
 * In mode `all`, the browser windows on that screen follow.
 */
async function dockAll({ resized = false } = {}): Promise<void> {
  const where = await treeArea();
  if (!where) return;
  const { id, tree, area } = where;
  let widths = await dockWidthsSetting.getValue();
  if (resized && own(widths, sizeKey(area)) !== tree.width) {
    widths = { ...widths, [sizeKey(area)]: tree.width };
    await dockWidthsSetting.setValue(widths);
  }
  const width = dockWidth(area, widths);
  await place(id, { left: area.left, top: area.top, width, height: area.height });
  if (mode !== 'all') return;
  const docked = await treeArea();
  if (!docked) return;
  for (const window of await browser.windows.getAll({ windowTypes: ['normal'] })) {
    if (window.id !== undefined) await fit(window.id, docked);
  }
}

/** Normal browser windows, the one last in front first (for the size of a new one). */
const focusOrder: number[] = [];
/** The window in front now, and the one before it. */
let focused: number | undefined;
let focusedBefore: number | undefined;
/** Windows Tab-Bat is opening right now: placed by the caller, not by the creation hook. */
let opening = 0;

/**
 * Where a window goes that Tab-Bat opens without a place of its own: on Tab-Bat's
 * screen; with docking `all` next to Tab-Bat. Undefined where the screens are unknown
 * (Firefox) or Tab-Bat is not open: then the browser chooses.
 */
export async function placeForNewWindow(
  except?: number,
): Promise<(WindowBounds & { maximized: boolean }) | undefined> {
  if (!canAttach()) return undefined;
  // ignore: unknown where Tab-Bat is: the browser places the window.
  const where = await treeArea().catch(() => undefined);
  if (!where) return undefined;
  const { area, tree } = where;
  if (mode === 'all') {
    return {
      left: area.left + tree.width,
      top: area.top,
      width: area.width - tree.width,
      height: area.height,
      maximized: false,
    };
  }
  let last: Browser.windows.Window | undefined;
  for (const id of focusOrder) {
    if (id === except || id === where.id) continue;
    last = await gone(browser.windows.get(id));
    if (last) break;
  }
  const maximized = last?.state === 'maximized';
  const bounds = last && last.state === 'normal' ? boundsOf(last) : undefined;
  return { ...placeForNew(bounds, area, tree), maximized };
}

/** Runs a window creation of Tab-Bat's own, which places the window itself. */
export async function openingWindow<T>(create: () => Promise<T>): Promise<T> {
  opening++;
  try {
    return await create();
  } finally {
    // The creation event can come a little after the answer.
    setTimeout(() => opening--, 500);
  }
}

/** A window the browser opened while Tab-Bat was in front (Ctrl+N there): to its screen. */
async function placeOpenedFromTree(window: Browser.windows.Window): Promise<void> {
  if (window.id === undefined || window.type !== 'normal' || opening > 0) return;
  const treeId = await getTreeWindowId();
  // The new window may already have taken the focus when this comes.
  const fromTree = focused === treeId || (focused === window.id && focusedBefore === treeId);
  if (treeId === null || !fromTree) return;
  const place = await placeForNewWindow(window.id);
  if (!place) return;
  const { maximized, ...bounds } = place;
  // ignore: screens unknown: placed without fitting it into one.
  const areas = await workAreas().catch(() => undefined);
  const target = areas && areaOf(bounds, areas);
  const now = boundsOf(window);
  const already = target && now && areaOf(now, areas) === target;
  placing.add(window.id);
  try {
    if (already) {
      // On Tab-Bat's screen already (the browser chose it): only into the screen, if it
      // sticks out (the browser sometimes makes it larger than the screen).
      const fitted = window.state === 'normal' ? fitInto(now, target) : undefined;
      if (fitted) await browser.windows.update(window.id, fitted);
      return;
    }
    await browser.windows.update(window.id, { state: 'normal', ...bounds });
    // Screens with another scale can make it come out larger than asked for.
    const placed = await gone(browser.windows.get(window.id));
    const placedBounds = placed && boundsOf(placed);
    const fitted = target && placedBounds ? fitInto(placedBounds, target) : undefined;
    if (fitted) await browser.windows.update(window.id, fitted);
    if (maximized) await browser.windows.update(window.id, { state: 'maximized' });
  } catch {
    // ignore: gone or refused: the window stays where the browser put it.
  } finally {
    setTimeout(() => placing.delete(window.id!), 800);
  }
}

/** After Tab-Bat brought a window to the front or opened it. */
export function fitAfterAction(windowId: number): void {
  if (mode === 'all') void fit(windowId);
}

/**
 * The last known state of each browser window. A window that comes back from the taskbar
 * or is maximized on Tab-Bat's screen counts as brought to the front (mode `all`): it
 * would otherwise cover Tab-Bat or stay where it was before it was minimized.
 */
const states = new Map<number, string | undefined>();

function stateChanged(window: Browser.windows.Window): void {
  if (window.id === undefined || window.type !== 'normal') return;
  const known = states.has(window.id);
  const before = states.get(window.id);
  states.set(window.id, window.state);
  if (mode !== 'all' || placing.has(window.id) || !known) return;
  const restored = before === 'minimized' && window.state !== 'minimized';
  const maximized = window.state === 'maximized' && before !== 'maximized';
  if (restored || maximized) void fit(window.id);
}

export function startAttach(): void {
  if (!canAttach()) return;
  void browser.windows.getAll({ windowTypes: ['normal'] }).then((windows) => {
    for (const window of windows) if (window.id !== undefined) states.set(window.id, window.state);
  });
  browser.windows.onRemoved.addListener((id) => {
    states.delete(id);
    const at = focusOrder.indexOf(id);
    if (at >= 0) focusOrder.splice(at, 1);
  });
  void browser.windows
    .getLastFocused()
    .then((window) => (focused = window.id))
    // ignore: no window in front: the next focus event says which one is.
    .catch(() => undefined);
  void browser.windows
    .getLastFocused({ windowTypes: ['normal'] })
    .then((window) => {
      if (window.id !== undefined && !focusOrder.includes(window.id)) focusOrder.push(window.id);
    })
    // ignore: no normal window: the next focus event adds one.
    .catch(() => undefined);
  // Minimizing sends no event of its own: the focus moving on is the moment to look at all
  // windows again (quietly), and at the one now in front (which may come back from the
  // taskbar).
  browser.windows.onFocusChanged.addListener((id) => {
    if (id !== browser.windows.WINDOW_ID_NONE && id !== focused) {
      focusedBefore = focused;
      focused = id;
    }
    void browser.windows.getAll({ windowTypes: ['normal'] }).then((windows) => {
      for (const window of windows) {
        if (window.id === id) {
          stateChanged(window);
          const at = focusOrder.indexOf(id);
          if (at >= 0) focusOrder.splice(at, 1);
          focusOrder.unshift(id);
        } else if (window.id !== undefined) states.set(window.id, window.state);
      }
    });
  });
  const apply = (value: DockMode) => {
    mode = value;
    if (mode !== 'off') void dockAll();
  };
  void dockModeSetting.getValue().then(apply);
  dockModeSetting.watch(apply);
  watchTreeWindowId((id) => {
    if (mode !== 'off' && id !== null) setTimeout(() => void dockAll(), 300);
  });
  browser.windows.onCreated.addListener((window) => {
    void placeOpenedFromTree(window);
    if (mode === 'all' && window.id !== undefined && window.type === 'normal') {
      setTimeout(() => void fit(window.id!), 300);
    }
  });
  // Moving or sizing the tree window sends many of these; it docks once that has stopped.
  let settle: ReturnType<typeof setTimeout> | undefined;
  browser.windows.onBoundsChanged?.addListener((window) => {
    if (mode === 'off' || window.id === undefined || placing.has(window.id)) return;
    stateChanged(window);
    void getTreeWindowId().then((id) => {
      if (id !== window.id) return;
      clearTimeout(settle);
      settle = setTimeout(() => void dockAll({ resized: true }), 600);
    });
  });
  browser.system?.display?.onDisplayChanged?.addListener(() => {
    if (mode !== 'off') setTimeout(() => void dockAll(), 500);
  });
}
