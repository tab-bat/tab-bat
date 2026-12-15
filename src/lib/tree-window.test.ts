import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  closeRestoredTreeWindows,
  getTreeWindowId,
  handleWindowRemoved,
  isLeftoverTreeWindow,
  markTreeWindowForUpdate,
  reuseLeftoverTreeWindow,
  showTreeWindow,
  startTreeWindow,
  takeReopenMark,
  type TreeWindowStartDeps,
} from './tree-window';

describe('showTreeWindow', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('opens only one tree window', async () => {
    const windowsBefore = (await fakeBrowser.windows.getAll()).length;

    const first = await showTreeWindow();
    const second = await showTreeWindow();

    expect(second).toBe(first);
    expect(await fakeBrowser.windows.getAll()).toHaveLength(windowsBefore + 1);
  });

  it('reuses a tree window that the browser restored', async () => {
    // The fake browser does not create tabs for windows.create({ url }), so add it by hand.
    const restored = (await fakeBrowser.windows.create({}))!;
    await fakeBrowser.tabs.create({
      windowId: restored.id,
      url: fakeBrowser.runtime.getURL('/tree.html'),
    });
    const windowsBefore = (await fakeBrowser.windows.getAll()).length;

    expect(await showTreeWindow()).toBe(restored.id);
    expect(await fakeBrowser.windows.getAll()).toHaveLength(windowsBefore);
  });

  it('asked twice at the same moment (the start and the toolbar button): one window', async () => {
    const windowsBefore = (await fakeBrowser.windows.getAll()).length;

    const [first, second] = await Promise.all([showTreeWindow(), showTreeWindow()]);

    expect(second).toBe(first);
    expect(await fakeBrowser.windows.getAll()).toHaveLength(windowsBefore + 1);
  });

  it('opens a new tree window after the old one was closed', async () => {
    const first = await showTreeWindow();
    await fakeBrowser.windows.remove(first);
    await handleWindowRemoved(first);

    const second = await showTreeWindow();

    expect(second).not.toBe(first);
  });
});

describe('closeRestoredTreeWindows', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  const treeUrl = () => fakeBrowser.runtime.getURL('/tree.html');
  const treeTabs = async () =>
    (await fakeBrowser.tabs.query({})).filter((tab) => tab.url === treeUrl());

  it('closes restored tree pages, also ones that appear a little later', async () => {
    await fakeBrowser.tabs.create({ url: treeUrl() });
    await fakeBrowser.tabs.create({ url: 'https://example.com/' });

    await closeRestoredTreeWindows(1000);
    await fakeBrowser.tabs.create({ url: treeUrl() });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(await treeTabs()).toEqual([]);
    expect(await fakeBrowser.tabs.query({ url: 'https://example.com/' })).toHaveLength(1);
  });

  it('stops once the tree window is asked for', async () => {
    await closeRestoredTreeWindows(1000);
    await showTreeWindow();
    await fakeBrowser.tabs.create({ url: treeUrl() });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(await treeTabs()).toHaveLength(1);
  });
});

describe('the tree window an update left behind', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  const treeUrl = () => fakeBrowser.runtime.getURL('/tree.html');
  const remembered = { windowId: 7, tabId: 70 };
  const leftover = {
    id: 7,
    type: 'popup',
    incognito: false,
    tabs: [{ id: 70, url: 'chrome://newtab/' }],
  };

  it('is the remembered popup with only its tab, on the new tab page', () => {
    expect(isLeftoverTreeWindow(leftover, remembered, false)).toBe(true);
    // Still loading: the address it goes to.
    const loading = { ...leftover, tabs: [{ id: 70, url: '', pendingUrl: 'chrome://newtab/' }] };
    expect(isLeftoverTreeWindow(loading, remembered, false)).toBe(true);
  });

  it('is nothing else: another window or tab, a normal window, more tabs, a page, a private window', () => {
    const not = (window: typeof leftover | undefined) =>
      expect(isLeftoverTreeWindow(window, remembered, false)).toBe(false);
    not(undefined);
    not({ ...leftover, id: 8 });
    not({ ...leftover, type: 'normal' });
    not({ ...leftover, tabs: [{ id: 71, url: 'chrome://newtab/' }] });
    not({ ...leftover, tabs: [] });
    not({ ...leftover, tabs: [...leftover.tabs, { id: 71, url: 'chrome://newtab/' }] });
    not({ ...leftover, tabs: [{ id: 70, url: 'https://example.com/' }] });
    not({ ...leftover, tabs: [{ id: 70, url: 'about:blank' }] });
    not({ ...leftover, tabs: [{ id: 70, url: treeUrl() }] });
    not({ ...leftover, incognito: true });
  });

  it('not at a browser start: the browser hands out the same small ids again', () => {
    expect(isLeftoverTreeWindow(leftover, remembered, true)).toBe(false);
  });

  it('nothing remembered, or what is stored is not two ids: no match', () => {
    for (const stored of [
      null,
      undefined,
      {},
      { windowId: 7 },
      { windowId: '7', tabId: 70 },
      { windowId: 7, tabId: -1 },
      { windowId: 7, tabId: 70.5 },
      [7, 70],
      'x',
    ]) {
      expect(isLeftoverTreeWindow(leftover, stored, false)).toBe(false);
    }
  });

  /** The tree window as Chrome leaves it after an update: a popup with a new tab page. */
  async function leftBehind() {
    const window = (await fakeBrowser.windows.create({ type: 'popup' }))!;
    const tab = (await fakeBrowser.tabs.create({ windowId: window.id, url: 'chrome://newtab/' }))!;
    await fakeBrowser.storage.local.set({
      lastTreeWindow: { windowId: window.id, tabId: tab.id },
    });
    return { windowId: window.id!, tabId: tab.id! };
  }

  it('is taken back: the tree in it again, known as the tree window, no second window', async () => {
    const { windowId, tabId } = await leftBehind();
    const windowsBefore = (await fakeBrowser.windows.getAll()).length;

    expect(await reuseLeftoverTreeWindow(() => false)).toBe(true);

    expect((await fakeBrowser.tabs.get(tabId)).url).toBe(treeUrl());
    expect(await getTreeWindowId()).toBe(windowId);
    expect(await showTreeWindow()).toBe(windowId);
    expect(await fakeBrowser.windows.getAll()).toHaveLength(windowsBefore);
  });

  it('at a browser start, or with a page in it: left as it is', async () => {
    const { tabId } = await leftBehind();
    expect(await reuseLeftoverTreeWindow(() => true)).toBe(false);
    await fakeBrowser.tabs.update(tabId, { url: 'https://example.com/' });
    expect(await reuseLeftoverTreeWindow(() => false)).toBe(false);
    expect((await fakeBrowser.tabs.get(tabId)).url).toBe('https://example.com/');
    expect(await getTreeWindowId()).toBeNull();
  });

  it('a closed tree window is forgotten, also its ids for after an update', async () => {
    const { windowId } = await leftBehind();
    await handleWindowRemoved(windowId);
    const { lastTreeWindow } = await fakeBrowser.storage.local.get('lastTreeWindow');
    expect(lastTreeWindow ?? null).toBeNull();
    expect(await reuseLeftoverTreeWindow(() => false)).toBe(false);
  });

  it('a tree window found open is remembered for after an update', async () => {
    const window = (await fakeBrowser.windows.create({ type: 'popup' }))!;
    const tab = (await fakeBrowser.tabs.create({ windowId: window.id, url: treeUrl() }))!;
    expect(await showTreeWindow()).toBe(window.id);
    expect(await fakeBrowser.storage.local.get('lastTreeWindow')).toEqual({
      lastTreeWindow: { windowId: window.id, tabId: tab.id },
    });
  });
});

describe('the mark before an update', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('the tree window open: it comes back once, then the mark is gone', async () => {
    await showTreeWindow();
    await markTreeWindowForUpdate();
    expect(await takeReopenMark()).toBe(true);
    expect(await takeReopenMark()).toBe(false);
  });

  it('the tree window not open: nothing comes back', async () => {
    await markTreeWindowForUpdate();
    expect(await takeReopenMark()).toBe(false);
  });
});

describe('the decision at the start', () => {
  /** Deps that note each step; the answers as given. */
  function deps(answers: { reopen?: boolean; leftover?: boolean; autostart?: boolean }) {
    const steps: string[] = [];
    const d: TreeWindowStartDeps = {
      takeReopenMark: async () => (steps.push('mark taken'), answers.reopen ?? false),
      reuseLeftover: async () => (steps.push('leftover'), answers.leftover ?? false),
      autostart: async () => answers.autostart ?? false,
      show: async () => steps.push('show'),
      closeRestored: async () => void steps.push('close restored'),
    };
    return { d, steps };
  }

  it('a window left behind is taken first: nothing opens, nothing is closed', async () => {
    const { d, steps } = deps({ leftover: true, reopen: true, autostart: true });
    expect(await startTreeWindow(d)).toBe('reused');
    expect(steps).toEqual(['mark taken', 'leftover']);
  });

  it('open before the update: it opens, also with "Open at start" off', async () => {
    const { d, steps } = deps({ reopen: true, autostart: false });
    expect(await startTreeWindow(d)).toBe('opened');
    expect(steps).toEqual(['mark taken', 'leftover', 'show']);
  });

  it('"Open at start" on: it opens', async () => {
    const { d, steps } = deps({ autostart: true });
    expect(await startTreeWindow(d)).toBe('opened');
    expect(steps).toEqual(['mark taken', 'leftover', 'show']);
  });

  it('neither: restored tree windows close, after looking for a window left behind', async () => {
    const { d, steps } = deps({});
    expect(await startTreeWindow(d)).toBe('closed');
    expect(steps).toEqual(['mark taken', 'leftover', 'close restored']);
  });
});
