import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  closeRestoredTreeWindows,
  getTreeWindowId,
  handleWindowRemoved,
  holdsOnlyTreePage,
  isLeftoverTreeWindow,
  markTreeWindowForUpdate,
  reuseLeftoverTreeWindow,
  showTreeWindow,
  smallWindowTab,
  startTreeWindow,
  takeReopenMark,
  treeShownInTab,
  treeWindowAskedFor,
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
    const restored = (await fakeBrowser.windows.create({ type: 'popup' }))!;
    await fakeBrowser.tabs.create({
      windowId: restored.id,
      url: fakeBrowser.runtime.getURL('/tree.html'),
    });
    const windowsBefore = (await fakeBrowser.windows.getAll()).length;

    expect(await showTreeWindow()).toBe(restored.id);
    expect(await fakeBrowser.windows.getAll()).toHaveLength(windowsBefore);
  });

  /** A window with these tabs that Tab-Bat did not open. */
  async function otherWindow(
    data: { type?: 'normal' | 'popup'; incognito?: boolean },
    urls: string[],
  ): Promise<number> {
    const window = (await fakeBrowser.windows.create(data))!;
    for (const url of urls) await fakeBrowser.tabs.create({ windowId: window.id, url });
    return window.id!;
  }
  const treePage = () => fakeBrowser.runtime.getURL('/tree.html');

  it.each([
    [
      'a tab of a normal window',
      { type: 'normal' },
      ['https://example.com/', 'tree', 'https://example.org/'],
    ],
    ['the only tab of a normal window', { type: 'normal' }, ['tree']],
    ['a tab beside others in a popup window', { type: 'popup' }, ['tree', 'https://example.com/']],
    ['in a private popup window', { type: 'popup', incognito: true }, ['tree']],
  ] as const)(
    'Tab-Bat’s page as %s: not the tree window, a new one opens',
    async (_, data, tabs) => {
      const other = await otherWindow(
        data,
        tabs.map((url) => (url === 'tree' ? treePage() : url)),
      );

      const opened = await showTreeWindow();

      expect(opened).not.toBe(other);
      expect(await getTreeWindowId()).toBe(opened);
      // And that one is brought to the front from then on.
      expect(await showTreeWindow()).toBe(opened);
    },
  );

  it('beside a page in a normal window, the restored tree window is found all the same', async () => {
    await otherWindow({ type: 'normal' }, [treePage(), 'https://example.com/']);
    const restored = await otherWindow({ type: 'popup' }, [treePage()]);
    expect(await showTreeWindow()).toBe(restored);
  });

  it('only the page of Tab-Bat, or none yet, makes a window its own', async () => {
    const mixed = await otherWindow({ type: 'normal' }, [treePage(), 'https://example.com/']);
    const own = await otherWindow({ type: 'popup' }, [treePage()]);
    // Firefox shows a blank tab first.
    const blank = await otherWindow({ type: 'popup' }, ['about:blank']);
    expect(await holdsOnlyTreePage(mixed)).toBe(false);
    expect(await holdsOnlyTreePage(own)).toBe(true);
    expect(await holdsOnlyTreePage(blank)).toBe(true);
    // Not readable: nothing is concluded.
    expect(await holdsOnlyTreePage(987)).toBe(false);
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

describe('smallWindowTab', () => {
  const at = (path: string) => ({ url: fakeBrowser.runtime.getURL(path as '/'), tab: { id: 5 } });

  it('is the tab of the small window for that token only', () => {
    expect(smallWindowTab(at('/quicklist.html?link=one&move=1'), 'one')).toBe(5);
    expect(smallWindowTab(at('/quicklist.html?link=two'), 'one')).toBeUndefined();
  });

  it('is no view that asked the question instead, nor the quick list at the toolbar', () => {
    expect(smallWindowTab(at('/tree.html?link=one'), 'one')).toBeUndefined();
    expect(smallWindowTab(at('/quicklist.html'), 'one')).toBeUndefined();
    expect(smallWindowTab({ tab: { id: 5 } }, 'one')).toBeUndefined();
    expect(smallWindowTab(undefined, 'one')).toBeUndefined();
  });
});

describe('closeRestoredTreeWindows', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  const treeUrl = () => fakeBrowser.runtime.getURL('/tree.html');
  const treeTabs = async () =>
    (await fakeBrowser.tabs.query({})).filter((tab) => tab.url === treeUrl());

  /** A restored window showing the tree. */
  const restored = async (type: 'normal' | 'popup') => {
    const window = (await fakeBrowser.windows.create({ type }))!;
    return (await fakeBrowser.tabs.create({ windowId: window.id, url: treeUrl() }))!.id;
  };

  it('closes restored tree windows, also ones that appear a little later', async () => {
    await restored('popup');
    await closeRestoredTreeWindows(1000);
    await restored('popup');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(await treeTabs()).toEqual([]);
  });

  it('leaves the page as a tab of a normal window, also one that comes later', async () => {
    const kept = [await restored('normal')];
    await closeRestoredTreeWindows(1000);
    kept.push(await restored('normal'));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect((await treeTabs()).map((tab) => tab.id)).toEqual(kept);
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

  it('at a browser start: left as it is, and the ids of the last session are forgotten', async () => {
    const { tabId } = await leftBehind();
    expect(await reuseLeftoverTreeWindow(() => true)).toBe(false);
    expect((await fakeBrowser.tabs.get(tabId)).url).toBe('chrome://newtab/');
    const { lastTreeWindow } = await fakeBrowser.storage.local.get('lastTreeWindow');
    expect(lastTreeWindow ?? null).toBeNull();
  });

  it('with a page in it: left as it is', async () => {
    const { tabId } = await leftBehind();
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
  interface Answers {
    reopen?: boolean;
    leftover?: boolean | Error;
    autostart?: boolean;
    started?: boolean;
    asked?: boolean;
    inTab?: boolean;
  }
  /** Deps that note each step; the answers as given. */
  function deps(answers: Answers) {
    const steps: string[] = [];
    const d: TreeWindowStartDeps = {
      takeReopenMark: async () => (steps.push('mark taken'), answers.reopen ?? false),
      reuseLeftover: async () => {
        steps.push('leftover');
        if (answers.leftover instanceof Error) throw answers.leftover;
        return answers.leftover ?? false;
      },
      autostart: async () => answers.autostart ?? false,
      shownInTab: async () => answers.inTab ?? false,
      show: async () => steps.push('show'),
      closeRestored: async () => void steps.push('close restored'),
      browserStarted: () => answers.started ?? false,
      askedFor: () => answers.asked ?? false,
    };
    return { d, steps };
  }

  it('a window left behind is taken first: nothing opens, nothing is closed', async () => {
    const { d, steps } = deps({ leftover: true, reopen: true, autostart: true });
    expect(await startTreeWindow(d)).toBe('reused');
    expect(steps).toEqual(['leftover', 'mark taken']);
  });

  it('the taking back is asked for before anything waits, so that a click comes after it', async () => {
    const { d, steps } = deps({});
    const done = startTreeWindow(d);
    expect(steps[0]).toBe('leftover');
    await done;
  });

  it('open before the update: it opens, also with "Open at start" off', async () => {
    const { d, steps } = deps({ reopen: true, autostart: false });
    expect(await startTreeWindow(d)).toBe('opened');
    expect(steps).toEqual(['leftover', 'mark taken', 'show']);
  });

  it('a mark from before a browser start (the browser closed before the reload): not opened', async () => {
    const { d, steps } = deps({ reopen: true, autostart: false, started: true });
    expect(await startTreeWindow(d)).toBe('closed');
    expect(steps).toEqual(['leftover', 'mark taken', 'close restored']);
  });

  it('"Open at start" on: it opens', async () => {
    const { d, steps } = deps({ autostart: true });
    expect(await startTreeWindow(d)).toBe('opened');
    expect(steps).toEqual(['leftover', 'mark taken', 'show']);
  });

  it('"Open at start" on, a tab shows the tree already: no window of its own opens', async () => {
    const { d, steps } = deps({ autostart: true, inTab: true });
    expect(await startTreeWindow(d)).toBe('in a tab');
    expect(steps).toEqual(['leftover', 'mark taken']);
  });

  it.each([
    ['normal', false, true],
    ['popup', false, false],
    ['normal', true, false],
  ] as const)(
    'a tab in a %s window (private: %s) counts as shown: %s',
    async (type, incognito, shown) => {
      fakeBrowser.reset();
      const window = (await fakeBrowser.windows.create({ type, incognito }))!;
      const url = fakeBrowser.runtime.getURL('/tree.html');
      await fakeBrowser.tabs.create({ windowId: window.id, url });
      expect(await treeShownInTab()).toBe(shown);
    },
  );

  it('neither: restored tree windows close, after looking for a window left behind', async () => {
    const { d, steps } = deps({});
    expect(await startTreeWindow(d)).toBe('closed');
    expect(steps).toEqual(['leftover', 'mark taken', 'close restored']);
  });

  it('asked for meanwhile (a click right at the start): nothing is closed', async () => {
    const { d, steps } = deps({ asked: true });
    expect(await startTreeWindow(d)).toBe('asked');
    expect(steps).not.toContain('close restored');
  });

  it('taking back fails: the start goes on as without a window left behind', async () => {
    const { d, steps } = deps({ leftover: new Error('refused'), reopen: true });
    expect(await startTreeWindow(d)).toBe('opened');
    expect(steps).toEqual(['leftover', 'mark taken', 'show']);
  });
});

describe('a click right at the start', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('counts as asked for: the start closes no tree window then', async () => {
    await showTreeWindow();
    expect(treeWindowAskedFor()).toBe(true);
  });

  it('a click after an update, before the window left behind is taken back: one tree window', async () => {
    const window = (await fakeBrowser.windows.create({ type: 'popup' }))!;
    const tab = (await fakeBrowser.tabs.create({ windowId: window.id, url: 'chrome://newtab/' }))!;
    await fakeBrowser.storage.local.set({
      lastTreeWindow: { windowId: window.id, tabId: tab.id },
    });
    const clicked = showTreeWindow();
    expect(await reuseLeftoverTreeWindow(() => false)).toBe(false);
    expect(await getTreeWindowId()).toBe(await clicked);
    expect((await fakeBrowser.tabs.get(tab.id!)).url).toBe('chrome://newtab/');
  });

  it('restored tree pages are not closed once the tree window was asked for, also ones read before', async () => {
    await fakeBrowser.tabs.create({ url: fakeBrowser.runtime.getURL('/tree.html') });
    const closing = closeRestoredTreeWindows(1000);
    // The click comes while the closing reads the tabs.
    void showTreeWindow();
    await closing;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const trees = (await fakeBrowser.tabs.query({})).filter(
      (t) => t.url === fakeBrowser.runtime.getURL('/tree.html'),
    );
    expect(trees).toHaveLength(1);
  });
});
