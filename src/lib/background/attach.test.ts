import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { Browser } from 'wxt/browser';
import type { DockMode } from '../settings';
import type { WindowBounds } from '../screen';

type Attach = typeof import('./attach');
type Window = Browser.windows.Window;

/** Two screens side by side; the taskbar takes 40 pixels at the bottom. */
const LEFT: WindowBounds = { left: 0, top: 0, width: 1920, height: 1040 };
const RIGHT: WindowBounds = { left: 1920, top: 0, width: 1920, height: 1040 };
const TREE = 1;

/** An event as the browser's: listeners, and the test fires it. */
function event<A extends unknown[]>() {
  const listeners = new Set<(...args: A) => void>();
  return {
    addListener: (listener: (...args: A) => void) => void listeners.add(listener),
    removeListener: (listener: (...args: A) => void) => void listeners.delete(listener),
    hasListener: (listener: (...args: A) => void) => listeners.has(listener),
    fire: (...args: A) => listeners.forEach((listener) => listener(...args)),
  };
}

/**
 * The browser's windows and screens, as far as docking uses them: windows can be read,
 * listed and moved; each move is noted.
 */
function fakeScreens(areas: WindowBounds[] = [LEFT, RIGHT]) {
  const windows = new Map<number, Window>();
  const moves: { id: number; change: Browser.windows.UpdateInfo }[] = [];
  const events = {
    onCreated: event<[Window]>(),
    onRemoved: event<[number]>(),
    onFocusChanged: event<[number]>(),
    onBoundsChanged: event<[Window]>(),
  };
  const display = {
    getInfo: () => Promise.resolve(areas.map((workArea) => ({ workArea }))),
    onDisplayChanged: event<[]>(),
  };
  const api = fakeBrowser.windows as unknown as Record<string, unknown>;
  const saved = { ...api };
  const savedSystem = fakeBrowser.system;
  Object.assign(api, events, {
    get: (id: number) => {
      const window = windows.get(id);
      return window ? Promise.resolve({ ...window }) : Promise.reject(new Error('No window'));
    },
    getAll: () => Promise.resolve([...windows.values()].filter((w) => w.type === 'normal')),
    getLastFocused: (filter?: { windowTypes?: string[] }) => {
      const found = [...windows.values()].find(
        (w) => w.focused && (!filter?.windowTypes || filter.windowTypes.includes(w.type!)),
      );
      return found ? Promise.resolve(found) : Promise.reject(new Error('none'));
    },
    update: (id: number, change: Browser.windows.UpdateInfo) => {
      const window = windows.get(id);
      if (!window) return Promise.reject(new Error('No window'));
      moves.push({ id, change });
      Object.assign(window, change);
      return Promise.resolve({ ...window });
    },
  });
  (fakeBrowser as { system: unknown }).system = { display };
  return {
    windows,
    moves,
    events,
    display,
    add(window: Partial<Window> & { id: number }) {
      const full = {
        type: 'normal',
        state: 'normal',
        focused: false,
        incognito: false,
        alwaysOnTop: false,
        ...window,
      } as Window;
      windows.set(window.id, full);
      return full;
    },
    restore() {
      Object.assign(api, saved);
      (fakeBrowser as { system: unknown }).system = savedSystem;
    },
  };
}

let screens: ReturnType<typeof fakeScreens>;

beforeEach(() => {
  fakeBrowser.reset();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  // The module keeps its mode and windows: a fresh one for each test.
  vi.resetModules();
  screens = fakeScreens();
});

afterEach(() => {
  screens.restore();
  vi.clearAllTimers();
  vi.useRealTimers();
});

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

async function setup(mode: DockMode, { tree = true } = {}): Promise<Attach> {
  await storage.setItem('local:dockMode', mode);
  if (tree) {
    screens.add({ id: TREE, type: 'popup', left: 300, top: 100, width: 500, height: 700 });
    await storage.setItem('session:treeWindowId', TREE);
  }
  const attach = await import('./attach');
  attach.startAttach();
  await settle();
  return attach;
}

const bounds = (id: number) => {
  const { left, top, width, height } = screens.windows.get(id)!;
  return { left, top, width, height } as WindowBounds;
};
/** The tree's width on a full HD screen the first time: a fifth of it. */
const TREE_WIDTH = 384;

describe('docking the tree window', () => {
  it('off: nothing is moved', async () => {
    screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    await setup('off');
    expect(screens.moves).toEqual([]);
  });

  it('tree: the tree window goes to the left edge of its screen, full height', async () => {
    screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    await setup('tree');
    expect(bounds(TREE)).toEqual({ left: 0, top: 0, width: TREE_WIDTH, height: 1040 });
    expect(screens.windows.get(TREE)!.state).toBe('normal');
    // Browser windows stay where they are.
    expect(bounds(2)).toEqual({ left: 900, top: 50, width: 800, height: 600 });
  });

  it('a tree window that is in place already is not moved', async () => {
    screens.add({ id: TREE, type: 'popup', left: 0, top: 0, width: TREE_WIDTH, height: 1040 });
    await storage.setItem('session:treeWindowId', TREE);
    await setup('tree', { tree: false });
    expect(screens.moves).toEqual([]);
  });

  it('all: the browser windows on its screen fill the rest; other screens are not touched', async () => {
    screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    screens.add({ id: 3, left: 2000, top: 50, width: 800, height: 600 });
    screens.add({ id: 4, left: 100, top: 50, width: 800, height: 600, state: 'minimized' });
    screens.add({ id: 5, left: 0, top: 0, width: 1920, height: 1080, state: 'fullscreen' });
    await setup('all');
    expect(bounds(TREE)).toEqual({ left: 0, top: 0, width: TREE_WIDTH, height: 1040 });
    expect(bounds(2)).toEqual({ left: TREE_WIDTH, top: 0, width: 1920 - TREE_WIDTH, height: 1040 });
    expect(screens.moves.map((m) => m.id).sort()).toEqual([TREE, 2]);
  });

  it('without the screens (Firefox) nothing happens at all', async () => {
    (fakeBrowser as { system: unknown }).system = undefined;
    screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    const attach = await setup('all');
    expect(attach.canAttach()).toBe(false);
    expect(screens.moves).toEqual([]);
    expect(await attach.placeForNewWindow()).toBeUndefined();
  });

  it('switched on later: docks then', async () => {
    await setup('off');
    expect(screens.moves).toEqual([]);
    await storage.setItem('local:dockMode', 'tree');
    await settle();
    expect(bounds(TREE)).toEqual({ left: 0, top: 0, width: TREE_WIDTH, height: 1040 });
  });

  it('the tree window resized by the user: its width is kept for screens of that size', async () => {
    await setup('all');
    screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    // Its own placing just now sent bounds events too: those are not the user's.
    screens.events.onBoundsChanged.fire({ ...screens.windows.get(TREE)!, width: 450 });
    await settle(1000);
    expect(await storage.getItem('local:dockWidths')).toBeNull();
    screens.moves.length = 0;
    // Moving and sizing sends many events; it docks once they stopped.
    for (const width of [450, 480, 500]) {
      Object.assign(screens.windows.get(TREE)!, { left: 20, width });
      screens.events.onBoundsChanged.fire({ ...screens.windows.get(TREE)! });
      await settle(100);
    }
    expect(screens.moves).toEqual([]);
    await settle(600);
    expect(await storage.getItem('local:dockWidths')).toEqual({ '1920x1040': 500 });
    expect(bounds(TREE)).toEqual({ left: 0, top: 0, width: 500, height: 1040 });
    expect(bounds(2)).toEqual({ left: 500, top: 0, width: 1420, height: 1040 });
  });

  it('a browser window moved by the user stays where the user put it', async () => {
    await setup('all');
    const window = screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    screens.moves.length = 0;
    screens.events.onBoundsChanged.fire({ ...window });
    await settle(2000);
    expect(screens.moves).toEqual([]);
  });

  it('the screens changed: docks again shortly after', async () => {
    await setup('tree');
    Object.assign(screens.windows.get(TREE)!, { left: 1950, top: 30, width: 600 });
    screens.display.onDisplayChanged.fire();
    await settle(400);
    expect(bounds(TREE).left).toBe(1950);
    await settle(100);
    // A width the user did not set is not remembered.
    expect(bounds(TREE)).toEqual({ left: 1920, top: 0, width: TREE_WIDTH, height: 1040 });
  });

  it('a new tree window is docked when it opens', async () => {
    await setup('tree', { tree: false });
    screens.add({ id: 7, type: 'popup', left: 2500, top: 300, width: 400, height: 500 });
    await storage.setItem('session:treeWindowId', 7);
    await settle(300);
    expect(bounds(7)).toEqual({ left: 1920, top: 0, width: TREE_WIDTH, height: 1040 });
  });
});

describe('browser windows in mode all', () => {
  it('a new window on the tree’s screen is placed next to it', async () => {
    await setup('all');
    const window = screens.add({ id: 8, left: 600, top: 100, width: 900, height: 700 });
    screens.events.onCreated.fire({ ...window });
    await settle(300);
    expect(bounds(8)).toEqual({ left: TREE_WIDTH, top: 0, width: 1920 - TREE_WIDTH, height: 1040 });
  });

  it('brought to the front by Tab-Bat: placed only in mode all', async () => {
    let attach = await setup('all');
    screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    attach.fitAfterAction(2);
    await settle();
    expect(bounds(2)).toEqual({ left: TREE_WIDTH, top: 0, width: 1920 - TREE_WIDTH, height: 1040 });

    vi.resetModules();
    screens.restore();
    screens = fakeScreens();
    attach = await setup('tree');
    screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    screens.moves.length = 0;
    attach.fitAfterAction(2);
    await settle();
    expect(screens.moves).toEqual([]);
  });

  it('a window back from the taskbar, or maximized, is placed next to the tree', async () => {
    const window = screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    await setup('all');
    screens.moves.length = 0;
    // Minimized: no event of its own; the focus moving on is when it is seen.
    window.state = 'minimized';
    screens.events.onFocusChanged.fire(TREE);
    await settle();
    expect(screens.moves).toEqual([]);
    // Back from the taskbar, a little later (after the placing above).
    await settle(1000);
    Object.assign(window, { state: 'normal', left: 700, width: 900 });
    screens.events.onFocusChanged.fire(2);
    await settle();
    expect(bounds(2)).toEqual({ left: TREE_WIDTH, top: 0, width: 1920 - TREE_WIDTH, height: 1040 });
    expect(window.state).toBe('normal');
    // Maximized by the user.
    await settle(1000);
    screens.moves.length = 0;
    Object.assign(window, { state: 'maximized', left: 0, width: 1920 });
    screens.events.onBoundsChanged.fire({ ...window });
    await settle();
    expect(screens.moves).toEqual([
      {
        id: 2,
        change: {
          state: 'normal',
          left: TREE_WIDTH,
          top: 0,
          width: 1920 - TREE_WIDTH,
          height: 1040,
        },
      },
    ]);
  });
});

describe('new windows go to the tree’s screen', () => {
  it('mode all: next to the tree, not maximized', async () => {
    const attach = await setup('all');
    expect(await attach.placeForNewWindow()).toEqual({
      left: TREE_WIDTH,
      top: 0,
      width: 1920 - TREE_WIDTH,
      height: 1040,
      maximized: false,
    });
  });

  it('otherwise: at the size of the last browser window, a little below it', async () => {
    screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600, focused: true });
    const attach = await setup('off');
    expect(await attach.placeForNewWindow()).toEqual({
      left: 924,
      top: 74,
      width: 800,
      height: 600,
      maximized: false,
    });
  });

  it('the last browser window maximized: the new one opens maximized too', async () => {
    screens.add({
      id: 2,
      left: 1920,
      top: 0,
      width: 1920,
      height: 1040,
      state: 'maximized',
      focused: true,
    });
    const attach = await setup('off');
    // On the tree's screen, not on the one of the last window; maximized there afterwards.
    expect(await attach.placeForNewWindow()).toEqual({
      left: 288,
      top: 104,
      width: 1344,
      height: 832,
      maximized: true,
    });
  });

  it('no tree window: the browser chooses', async () => {
    const attach = await setup('all', { tree: false });
    expect(await attach.placeForNewWindow()).toBeUndefined();
  });

  it('opened from the tree window (Ctrl+N there), on another screen: moved to its screen', async () => {
    screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    await setup('off');
    screens.events.onFocusChanged.fire(TREE);
    await settle();
    const window = screens.add({ id: 9, left: 2000, top: 100, width: 800, height: 600 });
    screens.events.onCreated.fire({ ...window });
    await settle();
    // No browser window in front before: in the middle of the tree's screen, at a size of
    // its own (beside the tree there is not room enough).
    expect(bounds(9)).toEqual({ left: 288, top: 104, width: 1344, height: 832 });
  });

  it('opened from the tree window on its screen already: only fitted into the screen', async () => {
    await setup('off');
    screens.events.onFocusChanged.fire(TREE);
    await settle();
    const window = screens.add({ id: 9, left: 1500, top: 100, width: 800, height: 600 });
    screens.events.onCreated.fire({ ...window });
    await settle();
    expect(bounds(9)).toEqual({ left: 1120, top: 100, width: 800, height: 600 });
  });

  it('opened while a browser window was in front: left where the browser put it', async () => {
    screens.add({ id: 2, left: 900, top: 50, width: 800, height: 600 });
    await setup('off');
    screens.events.onFocusChanged.fire(2);
    await settle();
    const window = screens.add({ id: 9, left: 2000, top: 100, width: 800, height: 600 });
    screens.events.onCreated.fire({ ...window });
    await settle();
    expect(bounds(9)).toEqual({ left: 2000, top: 100, width: 800, height: 600 });
  });

  it('opened by Tab-Bat itself: Tab-Bat places it, the creation hook does not', async () => {
    const attach = await setup('off');
    screens.events.onFocusChanged.fire(TREE);
    await settle();
    const created = await attach.openingWindow(() => {
      const window = screens.add({ id: 9, left: 2000, top: 100, width: 800, height: 600 });
      screens.events.onCreated.fire({ ...window });
      return Promise.resolve(9);
    });
    expect(created).toBe(9);
    await settle();
    expect(bounds(9)).toEqual({ left: 2000, top: 100, width: 800, height: 600 });
    // Half a second later, a window opened from the tree is placed again.
    await settle(500);
    const later = screens.add({ id: 10, left: 2000, top: 100, width: 800, height: 600 });
    screens.events.onCreated.fire({ ...later });
    await settle();
    expect(bounds(10)).toEqual({ left: 288, top: 104, width: 1344, height: 832 });
  });
});
