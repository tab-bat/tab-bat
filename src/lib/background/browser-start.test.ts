import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { TestTree } from '../tree/test-tree';
import type { WindowAtStart } from '../tree/start-windows';
import type { NodeId, WindowNode } from '../tree/types';
import {
  atBrowserStart,
  settledWindows,
  SETTLE_MAX_MS,
  updatedSinceLastStart,
  waitUntil,
  windowAtStart,
  type BrowserStartDeps,
} from './browser-start';

const TREE = 100;
const treeWindow: WindowAtStart = { id: TREE, type: 'popup', incognito: false, tabs: ['x'] };
const startWindow: WindowAtStart = {
  id: 1,
  type: 'normal',
  incognito: false,
  tabs: ['chrome://newtab/'],
};

/** A browser and a tree for the start, with what was done to them. */
function world(
  settings = { openMarked: true, closeEmpty: true, hintShown: false },
  windows: WindowAtStart[] = [treeWindow, startWindow],
) {
  const t = new TestTree();
  const done: string[] = [];
  let nextId = 50;
  const browserWindows = [...windows];
  const deps: BrowserStartDeps & {
    tree: TestTree;
    done: string[];
    browserWindows: WindowAtStart[];
  } = {
    tree: t,
    done,
    browserWindows,
    settings: async () => settings,
    updated: false,
    inQueue: async (step) => {
      done.push('queue');
      return step();
    },
    nodes: () => t.nodes,
    adopt: (ids) => done.push(`adopt ${ids.join(' ')}`),
    detach: async (windowId) => {
      for (const node of t.nodes.values())
        if (node.type === 'window' && node.chromeWindowId === windowId)
          t.nodes.set(node.id, { ...node, chromeWindowId: null });
      done.push(`detach ${windowId}`);
    },
    open: async (id: NodeId) => {
      const node = t.nodes.get(id) as WindowNode;
      if (node.name === 'fails') throw new Error('refused');
      const windowId = nextId++;
      t.nodes.set(id, { ...node, chromeWindowId: windowId });
      browserWindows.push({ id: windowId, type: 'normal', incognito: false, tabs: ['https://a/'] });
      done.push(`open ${id}`);
    },
    treeWindow: async () => (browserWindows.some((w) => w.id === TREE) ? TREE : null),
    windows: async () => browserWindows,
    closeWindow: async (id) => {
      done.push(`close ${id}`);
    },
    forgetWindow: (id) => done.push(`forget ${id}`),
    tellClosed: () => done.push('tell'),
    sleep: async () => undefined,
    log: (kind) => done.push(`log ${kind}`),
  };
  return deps;
}

const actions = (done: string[]) =>
  done.filter((d) => !d.startsWith('log') && d !== 'queue' && !d.startsWith('adopt'));

describe('the browser start', () => {
  it('opens the marked windows, then closes the start window and says so once', async () => {
    const w = world();
    w.tree.window('m', { openAtStart: true });
    w.tree.tab('mt', 'm');
    await atBrowserStart(w);
    expect(actions(w.done)).toEqual(['open m', 'close 1', 'forget 1', 'tell']);
  });

  it('does nothing after an update of Tab-Bat', async () => {
    const w = world();
    w.updated = true;
    w.tree.window('m', { openAtStart: true });
    w.tree.tab('mt', 'm');
    await atBrowserStart(w);
    expect(w.done).toEqual([]);
  });

  it('does nothing with both settings off', async () => {
    const w = world({ openMarked: false, closeEmpty: false, hintShown: false });
    w.tree.window('m', { openAtStart: true });
    w.tree.tab('mt', 'm');
    await atBrowserStart(w);
    expect(w.done).toEqual([]);
  });

  it('closes a start window matched only by its new tab: that match tells nothing', async () => {
    const w = world({ openMarked: false, closeEmpty: true, hintShown: true });
    // The start paired it with a window of the last session that held a new tab and a page.
    w.tree.window('r', { chromeWindowId: 1 });
    w.tree.tab('open', 'r', { chromeTabId: 11, url: 'chrome://newtab/' });
    w.tree.tab('saved', 'r');
    await atBrowserStart(w);
    expect(actions(w.done)).toEqual(['close 1', 'forget 1']);
  });

  it('closes nothing without a tree window, unless a window opened at start keeps the browser', async () => {
    const alone = world({ openMarked: true, closeEmpty: true, hintShown: false }, [startWindow]);
    await atBrowserStart(alone);
    expect(actions(alone.done)).toEqual([]);

    const opened = world({ openMarked: true, closeEmpty: true, hintShown: false }, [startWindow]);
    opened.tree.window('m', { openAtStart: true });
    opened.tree.tab('mt', 'm');
    await atBrowserStart(opened);
    expect(actions(opened.done)).toEqual(['open m', 'close 1', 'forget 1', 'tell']);
  });

  it('a window that fails to open does not stop the next, and is not counted', async () => {
    const w = world({ openMarked: true, closeEmpty: true, hintShown: true });
    w.tree.window('a', { openAtStart: true, name: 'fails' });
    w.tree.tab('at', 'a');
    w.tree.window('b', { openAtStart: true });
    w.tree.tab('bt', 'b');
    await atBrowserStart(w);
    expect(actions(w.done)).toEqual(['open b', 'close 1', 'forget 1']);
    expect(w.done).toContain('log start-open-error');
  });

  it('tells the tree only while the hint was not shown: the tree notes it once shown', async () => {
    const shown = world({ openMarked: false, closeEmpty: true, hintShown: true });
    await atBrowserStart(shown);
    expect(actions(shown.done)).toEqual(['close 1', 'forget 1']);
  });

  it('a marked window the start linked to the empty start window opens as its own; that one closes', async () => {
    const w = world();
    // Its saved new tab matched the start window's lone new tab: no proof of a restore.
    w.tree.window('m', { openAtStart: true, chromeWindowId: 1 });
    w.tree.tab('mt', 'm', { chromeTabId: 11, url: 'chrome://newtab/' });
    w.tree.tab('page', 'm');
    await atBrowserStart(w);
    expect(actions(w.done)).toEqual(['detach 1', 'open m', 'close 1', 'forget 1', 'tell']);
  });

  it('a marked window the browser brought back with its pages stays as it is', async () => {
    const restored: WindowAtStart = {
      id: 7,
      type: 'normal',
      incognito: false,
      tabs: ['https://a/'],
    };
    const w = world(undefined, [treeWindow, restored]);
    w.tree.window('m', { openAtStart: true, chromeWindowId: 7 });
    w.tree.tab('mt', 'm', { chromeTabId: 71, url: 'https://a/' });
    await atBrowserStart(w);
    expect(actions(w.done)).toEqual([]);
  });

  it('lets saved marked windows take over windows the browser brought back late', async () => {
    const w = world();
    w.tree.window('m', { openAtStart: true });
    w.tree.tab('mt', 'm');
    w.tree.window('n');
    w.tree.tab('nt', 'n');
    await atBrowserStart(w);
    expect(w.done).toContain('adopt m');
    expect(w.done.filter((d) => d.startsWith('adopt'))).toEqual(['adopt m']);
  });

  it('a window that does not close is left as it is: no forgetting, no hint', async () => {
    const w = world();
    w.closeWindow = async () => {
      throw new Error('No window with id: 1');
    };
    await atBrowserStart(w);
    expect(actions(w.done)).toEqual([]);
    expect(w.done).toContain('log start-window-error');
  });
});

describe('the parts the tracker wires', () => {
  beforeEach(() => fakeBrowser.reset());

  it('tells an update by the version of the last start, read before it is noted', async () => {
    // The first start of all: no update, the settings are new.
    expect(await updatedSinceLastStart('1.2.0')).toBe(false);
    expect(await updatedSinceLastStart('1.2.0')).toBe(false);
    expect(await updatedSinceLastStart('1.2.1')).toBe(true);
    // Once: the next start of the same version is a browser start again.
    expect(await updatedSinceLastStart('1.2.1')).toBe(false);
  });

  it('takes a version it cannot read as an update', async () => {
    const get = fakeBrowser.storage.local.get;
    fakeBrowser.storage.local.get = (() => Promise.reject(new Error('broken'))) as never;
    try {
      expect(await updatedSinceLastStart('1.2.0')).toBe(true);
    } finally {
      fakeBrowser.storage.local.get = get;
    }
  });

  it('waits until the windows stop changing, or gives up after the time', async () => {
    const one: WindowAtStart = { id: 1, type: 'normal', incognito: false, tabs: ['a'] };
    const grown: WindowAtStart = { ...one, tabs: ['a', 'b'] };
    const two: WindowAtStart = { ...one, id: 2 };
    const readings = [[one], [one, two], [grown, two], [two, grown]];
    let reads = 0;
    const settled = await settledWindows(
      async () => readings[Math.min(reads++, readings.length - 1)]!,
      async () => undefined,
    );
    expect(settled).toEqual([two, grown]);
    expect(reads).toBe(4);

    let n = 0;
    const slept: number[] = [];
    const restless = await settledWindows(
      async () => [{ ...one, id: ++n }],
      async (ms) => void slept.push(ms),
    );
    expect(restless).toEqual([{ ...one, id: n }]);
    expect(slept.reduce((a, b) => a + b, 0)).toBe(SETTLE_MAX_MS);
  });

  it('reads a browser window with its tabs, the loading address where there is no other', () => {
    expect(
      windowAtStart({
        id: 3,
        type: 'normal',
        incognito: false,
        tabs: [{ url: 'chrome://newtab/' }, { pendingUrl: 'https://a/' }, {}],
      }),
    ).toEqual({
      id: 3,
      type: 'normal',
      incognito: false,
      tabs: ['chrome://newtab/', 'https://a/', ''],
    });
    expect(windowAtStart({ incognito: false })).toBeUndefined();
    expect(windowAtStart({ id: 4, incognito: true })).toEqual({
      id: 4,
      type: undefined,
      incognito: true,
      tabs: [],
    });
  });

  it('waits until a value comes, or gives up after the time', async () => {
    let calls = 0;
    const sleep = async () => undefined;
    const soon = await waitUntil(
      async () => (++calls >= 3 ? 7 : null),
      {
        timeoutMs: 1000,
        everyMs: 100,
      },
      sleep,
    );
    expect([soon, calls]).toEqual([7, 3]);
    calls = 0;
    const never = await waitUntil(
      async () => (++calls, null),
      { timeoutMs: 300, everyMs: 100 },
      sleep,
    );
    expect([never, calls]).toEqual([null, 4]);
  });
});
