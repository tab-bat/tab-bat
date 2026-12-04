import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { TestTree } from '../tree/test-tree';
import type { WindowAtStart } from '../tree/start-windows';
import type { NodeId, WindowNode } from '../tree/types';
import {
  atBrowserStart,
  noteUpdate,
  waitUntil,
  wasUpdated,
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
  const deps: BrowserStartDeps & { tree: TestTree; done: string[]; viewOpen: boolean } = {
    tree: t,
    done,
    viewOpen: true,
    settings: async () => settings,
    updated: async () => false,
    inQueue: async (step) => {
      done.push('queue');
      return step();
    },
    nodes: () => t.nodes,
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
    tellClosed: () => {
      done.push('tell');
      return deps.viewOpen;
    },
    hintShown: async () => {
      done.push('hint shown');
    },
    log: (kind) => done.push(`log ${kind}`),
  };
  return deps;
}

const actions = (done: string[]) => done.filter((d) => !d.startsWith('log') && d !== 'queue');

describe('the browser start', () => {
  it('opens the marked windows, then closes the start window and says so once', async () => {
    const w = world();
    w.tree.window('m', { openAtStart: true });
    w.tree.tab('mt', 'm');
    await atBrowserStart(w);
    expect(actions(w.done)).toEqual(['open m', 'close 1', 'forget 1', 'tell', 'hint shown']);
  });

  it('does nothing after an update of Tab-Bat', async () => {
    const w = world();
    w.updated = async () => true;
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
    expect(actions(opened.done)).toEqual(['open m', 'close 1', 'forget 1', 'tell', 'hint shown']);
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

  it('says the hint only once, and notes it only when a tree view heard it', async () => {
    const shown = world({ openMarked: false, closeEmpty: true, hintShown: true });
    await atBrowserStart(shown);
    expect(actions(shown.done)).toEqual(['close 1', 'forget 1']);

    const unheard = world({ openMarked: false, closeEmpty: true, hintShown: false });
    unheard.viewOpen = false;
    await atBrowserStart(unheard);
    expect(actions(unheard.done)).toEqual(['close 1', 'forget 1', 'tell']);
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

  it('notes an update for the session', async () => {
    expect(await wasUpdated()).toBe(false);
    await noteUpdate();
    expect(await wasUpdated()).toBe(true);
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
