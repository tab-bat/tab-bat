import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t as texts } from '../../i18n';
import { fakeStrip } from '../../test/fake-strip';
import { TreeSync } from '../../tree/sync';
import { listId, TestTree } from '../../tree/test-tree';
import { Tree } from '../../tree/tree';
import { MAIN_LIST, PRIVATE_LIST } from '../../tree/types';
import { WINDOW_CLOSE_GRACE_MS } from '../context';
import type { Timer } from '../time-limit';
import { QUIT_LOG_FLUSH_MS } from './closing';
import { expectNoSink, testBackground } from '../test-background';

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
});

afterEach(() => vi.useRealTimers());

async function withTree(
  build: (tree: TestTree) => void,
  options: Parameters<typeof testBackground>[0] = {},
) {
  const t = await testBackground(options);
  const tree = new TestTree();
  build(tree);
  t.state.sync = new TreeSync(Tree.fromNodes(tree.nodes.values()), t.lists.treeOptions());
  return t;
}

/** An open window w (1) that works through its tabs: a (tab 1) open, b and c saved. */
const working = (tree: TestTree) => {
  tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
  tree.tab('a', 'w', { chromeTabId: 1 });
  tree.tab('b', 'w');
  tree.tab('c', 'w');
};

/** The browser opens tabs in window 1 (a normal one). */
function opensTabs() {
  fakeStrip({ 1: [1] });
  vi.spyOn(browser.windows, 'get').mockResolvedValue({
    id: 1,
    incognito: false,
  } as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.system.display, 'getInfo').mockResolvedValue([] as never);
  vi.spyOn(browser.windows, 'create').mockResolvedValue({
    id: 1,
    incognito: false,
    tabs: [],
  } as never);
  let next = 10;
  return vi.spyOn(browser.tabs, 'create').mockImplementation((properties) =>
    Promise.resolve({
      id: next++,
      windowId: properties.windowId,
      index: 1,
      url: properties.url,
      title: '',
      pinned: false,
      active: false,
    } as Browser.tabs.Tab),
  );
}

const restored = (t: { logged: { kind: string; data?: Record<string, unknown> }[] }) =>
  t.logged.filter((entry) => entry.kind === 'restore').map((entry) => entry.data?.node);

describe('open tabs of an entry', () => {
  it('with what is below it or alone', async () => {
    const t = await withTree((tree) => {
      working(tree);
      tree.tab('below', 'a', { chromeTabId: 2 });
    });
    expect(t.actions.openTabIdsOf('w')).toEqual(['a', 'below']);
    expect(t.actions.openTabIdsOf('a', false)).toEqual(['a']);
    expect(t.actions.openTabIdsOf('gone')).toEqual([]);
  });
});

describe('the next tab when tabs are deleted in Tab-Bat', () => {
  it('opens before they go', async () => {
    const t = await withTree(working);
    opensTabs();
    await t.actions.openNextFirst([{ id: 'a' }]);
    expect(restored(t)).toEqual(['b']);
    expect(t.logged).toContainEqual({
      kind: 'next-tab',
      data: { node: 'w', mode: 'order', source: 'order' },
    });
  });

  it('the tab being read deleted: the tab that opens takes the mark, as after a close in the browser', async () => {
    const t = await withTree((tree) => {
      tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
      tree.tab('a', 'w', { chromeTabId: 1, readingMark: true });
      tree.tab('b', 'w');
      tree.tab('c', 'w');
    });
    opensTabs();
    await t.actions.openNextFirst([{ id: 'a' }]);
    t.state.sync.deleteNode('a');
    t.state.sync.settleReadingMarks();
    const sync = t.state.sync;
    expect(sync.tree.require('b')).toMatchObject({ readingMark: true });
    expect(sync.tree.require('b')).not.toMatchObject({ chromeTabId: null });
    expect(sync.tree.require('c')).not.toHaveProperty('readingMark', true);
  });

  it('none while the window keeps another tab open', async () => {
    const t = await withTree((tree) => {
      working(tree);
      tree.tab('beside', 'w', { chromeTabId: 2 });
    });
    opensTabs();
    await t.actions.openNextFirst([{ id: 'beside' }]);
    expect(restored(t)).toEqual([]);
    // No saved tab after the last of them: the first from the top, said as such.
    await t.actions.openNextFirst([{ id: 'a' }, { id: 'beside' }]);
    expect(restored(t)).toEqual(['b']);
    expect(t.logged).toContainEqual({
      kind: 'next-tab',
      data: { node: 'w', mode: 'order', source: 'order', wrapped: true },
    });
    expect(t.views).toContainEqual(
      expect.objectContaining({ type: 'notice', message: 'Back to the top of the window' }),
    );
  });

  it('none left: said; none for a plain window', async () => {
    const t = await withTree((tree) => {
      tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
      tree.tab('a', 'w', { chromeTabId: 1 });
      tree.window('plain', { chromeWindowId: 2 });
      tree.tab('p', 'plain', { chromeTabId: 2 });
    });
    await t.actions.openNextFirst([{ id: 'p' }]);
    expect(t.views).toEqual([]);
    await t.actions.openNextFirst([{ id: 'a' }]);
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.nextTabDone,
    });
  });
});

describe('the next tab when a tab is closed in the browser', () => {
  it('is worked out at once for the last open tab; a later plan takes the place of the first', async () => {
    const t = await withTree(working);
    opensTabs();
    const first = t.actions.nextFor('a')!;
    expect(first).toEqual({ windowId: 'w', next: 'b', source: 'order' });
    const second = t.actions.nextFor('a')!;
    await t.actions.openNext(first);
    expect(restored(t)).toEqual([]);
    await t.actions.openNext(second);
    expect(restored(t)).toEqual(['b']);
  });

  it('a window about to open again, another tab of it closed: only the later plan counts and shows', async () => {
    const t = await withTree(working);
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([{ id: 3 }] as never);
    const first = t.actions.nextFor('a')!;
    t.actions.awaitReopen(first);
    expect(t.state.nextOpening.size).toBe(1);
    const second = t.actions.nextFor('a')!;
    expect(t.state.nextOpening.size).toBe(0);
    t.actions.awaitReopen(second);
    await t.actions.reopenWithNext(first, 'a');
    expect(t.state.nextOpening.size).toBe(1);
    expect(t.logged.filter((entry) => entry.kind.startsWith('next-tab'))).toEqual([]);
    await t.actions.reopenWithNext(second, 'a');
    expect(t.state.nextOpening.size).toBe(0);
  });

  it('the window closed meanwhile: the next tab does not open in it', async () => {
    const t = await withTree((tree) => {
      working(tree);
      tree.tab('p', 'w', { chromeTabId: 2, pinned: true });
    });
    opensTabs();
    const plan = t.actions.nextFor('a')!;
    t.state.sync.windowRemoved(1);
    await t.actions.openNext(plan);
    expect(restored(t)).toEqual([]);
  });

  it('with only pinned tabs left: the next opens in the window, which stays', async () => {
    const t = await withTree((tree) => {
      tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
      tree.tab('p', 'w', { chromeTabId: 2, pinned: true });
      tree.tab('a', 'w', { chromeTabId: 1 });
      tree.tab('b', 'w');
    });
    opensTabs();
    const plan = t.actions.nextFor('a');
    expect(plan).toEqual({ windowId: 'w', next: 'b', source: 'order', stays: true });
    await t.actions.openNext(plan!);
    expect(restored(t)).toEqual(['b']);
    expect(t.logged).toContainEqual({
      kind: 'next-tab',
      data: { node: 'w', mode: 'order', source: 'order' },
    });
  });

  it('opens nothing for a window that stopped working through or closed, a tab open by now, or none left', async () => {
    const t = await withTree((tree) => {
      working(tree);
      tree.window('plain', { chromeWindowId: 2 });
      tree.window('closed', { chromeWindowId: null, nextOnClose: 'order' });
      tree.tab('s', 'closed');
    });
    await t.actions.openNext({ windowId: 'plain', next: 'b' });
    await t.actions.openNext({ windowId: 'gone', next: 'b' });
    await t.actions.openNext({ windowId: 'closed', next: 's' });
    await t.actions.openNext({ windowId: 'w', next: 'a' });
    await t.actions.openNext({ windowId: 'w', next: 'gone' });
    expect(restored(t)).toEqual([]);
    await t.actions.openNext({ windowId: 'w' });
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.nextTabDone,
    });
  });

  it('the tab in front closed beside several: the first open one comes to the front', async () => {
    const t = await withTree((tree) => {
      working(tree);
      tree.tab('x', 'w', { chromeTabId: 2 });
      tree.tab('y', 'w', { chromeTabId: 3 });
    });
    const update = vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
    const front = t.actions.frontFor('y');
    expect(front).toBe('a');
    await t.actions.bringToFront(front!);
    expect(update).toHaveBeenCalledWith(1, { active: true });
    // Saved or gone by now: nothing.
    await t.actions.bringToFront('b');
    await t.actions.bringToFront('gone');
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('none while another tab of the window is open', async () => {
    const t = await withTree((tree) => {
      working(tree);
      tree.tab('beside', 'w', { chromeTabId: 2 });
    });
    expect(t.actions.nextFor('beside')).toBeUndefined();
    expect(t.actions.nextFor('a')).toBeUndefined();
  });
});

describe('a window that went with its last tab', () => {
  const closing = (tree: TestTree) => {
    working(tree);
    (tree.nodes.get('w') as { closingSince?: number }).closingSince = 1000;
  };

  it('opens again with the next tab, and the closed tab goes as one step', async () => {
    const t = await withTree(closing);
    opensTabs();
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([{ id: 3 }] as never);
    const save = vi.spyOn(t.state.sync, 'saveTab');
    await t.commit.inQueueAsync(() => t.actions.reopenWithNext({ windowId: 'w', next: 'b' }, 'a'));
    await t.settle();
    expect(save).toHaveBeenCalledWith('a');
    expect(restored(t)).toEqual(['b']);
    expect(t.state.sync.tree.get('a')).toBeUndefined();
    expect(t.commit.undoState().undo[0]).toMatchObject({ label: texts.background.tabClosed('a') });
  });

  it('not when other windows close with it, nor when it is not closing, nor without windows', async () => {
    const t = await withTree((tree) => {
      closing(tree);
      tree.window('x', { closingSince: 1200 });
      tree.window('open', { chromeWindowId: 2, nextOnClose: 'order' });
    });
    await t.actions.reopenWithNext({ windowId: 'w', next: 'b' }, 'a');
    await t.actions.reopenWithNext({ windowId: 'open', next: 'b' }, 'a');
    const skipped = t.logged.filter((e) => e.kind === 'next-tab-skip').map((e) => e.data?.reason);
    expect(skipped).toEqual(['closing-together', 'not-closing']);
    const alone = await withTree(closing);
    vi.spyOn(browser.windows, 'getAll').mockRejectedValue(new Error('unknown'));
    await alone.actions.reopenWithNext({ windowId: 'w', next: 'b' }, 'a');
    expect(alone.logged).toContainEqual({ kind: 'next-tab-skip', data: { reason: 'no-window' } });
    expect(restored(alone)).toEqual([]);
  });

  it('none left: said, and everything stays', async () => {
    const t = await withTree(closing);
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([{ id: 3 }] as never);
    await t.actions.reopenWithNext({ windowId: 'w' }, 'gone');
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.nextTabDone,
    });
    expect(t.state.sync.tree.get('a')).toBeDefined();
  });

  it('a closed tab that came back meanwhile stays', async () => {
    const t = await withTree(closing);
    opensTabs();
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([{ id: 3 }] as never);
    // Still open when the step runs: the browser brought it back.
    vi.spyOn(t.state.sync, 'saveTab').mockReturnValue(undefined as never);
    vi.spyOn(t.state.sync, 'finishClosingOf').mockReturnValue(undefined as never);
    await t.commit.inQueueAsync(() => t.actions.reopenWithNext({ windowId: 'w', next: 'b' }, 'a'));
    await t.settle();
    expect(t.state.sync.tree.get('a')).toBeDefined();
  });
});

describe('closing saved', () => {
  it('a tab or a window: saved, then closed in the browser', async () => {
    const t = await withTree((tree) => {
      working(tree);
      tree.window('v', { chromeWindowId: 2 });
      tree.tab('x', 'v', { chromeTabId: 5 });
    });
    const removeTab = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    const removeWindow = vi.spyOn(browser.windows, 'remove').mockResolvedValue();
    await t.actions.saveAndClose('a');
    expect(removeTab).toHaveBeenCalledWith(1);
    expect(t.state.sync.tree.get('a')).toMatchObject({ chromeTabId: null });
    await t.actions.saveAndClose('v');
    expect(removeWindow).toHaveBeenCalledWith(2);
    expect(t.state.sync.tree.get('v')).toMatchObject({ chromeWindowId: null });
    // Saved already, or gone: nothing.
    await t.actions.saveAndClose('b');
    await t.actions.saveAndClose('gone');
    expect(removeTab).toHaveBeenCalledTimes(1);
    expect(removeWindow).toHaveBeenCalledTimes(1);
  });

  it('a private window or tab only closes', async () => {
    const t = await withTree((tree) => {
      tree.window('p', { chromeWindowId: 3, listId: PRIVATE_LIST });
      tree.tab('pt', 'p', { chromeTabId: 7 });
      tree.tab('ps', 'p');
    });
    const removeTab = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    const removeWindow = vi.spyOn(browser.windows, 'remove').mockResolvedValue();
    await t.actions.saveAndClose('pt');
    await t.actions.saveAndClose('ps');
    await t.actions.saveAndClose('p');
    expect(removeTab).toHaveBeenCalledWith(7);
    expect(removeWindow).toHaveBeenCalledWith(3);
    expect(t.state.sync.tree.get('p')).toMatchObject({ chromeWindowId: 3 });
  });

  it('the current tab or window of the browser window used last', async () => {
    const t = await withTree((tree) => {
      working(tree);
      tree.tab('d', 'w', { chromeTabId: 4 });
    });
    vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    vi.spyOn(browser.windows, 'remove').mockResolvedValue();
    const last = vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({
      id: 1,
      incognito: false,
      tabs: [{ id: 4, active: true }],
    } as never);
    expect(await t.actions.saveCloseCurrent('tab')).toEqual({
      label: texts.background.closedNamed('d', 0),
      labelLists: expect.any(Array) as unknown,
      reopen: ['d'],
    });
    expect(await t.actions.saveCloseCurrent('window')).toEqual({
      label: texts.background.closeStep,
      labelLists: expect.any(Array) as unknown,
      reopen: ['w'],
    });
    // A window not in the tree, none at all: nothing.
    last.mockResolvedValue({
      id: 9,
      incognito: false,
      tabs: [],
    } as never);
    expect(await t.actions.saveCloseCurrent('window')).toBeUndefined();
    expect(await t.actions.saveCloseCurrent('tab')).toBeUndefined();
    last.mockRejectedValue(new Error('no window'));
    expect(await t.actions.saveCloseCurrent('tab')).toBeUndefined();
  });

  describe('close the other tabs and keep them', () => {
    /** w (window 1): a (tab 1), b (tab 2, pinned, in front), c (saved), group g with d (tab 4). */
    const others = (tree: TestTree) => {
      tree.window('w', { chromeWindowId: 1 });
      tree.tab('a', 'w', { chromeTabId: 1 });
      tree.tab('b', 'w', { chromeTabId: 2, pinned: true, active: true });
      tree.tab('c', 'w');
      tree.group('g', 'w', { chromeGroupId: 7 });
      tree.tab('d', 'g', { chromeTabId: 4 });
    };

    it('the others close one by one and stay saved in their places, as one step', async () => {
      const t = await withTree(others);
      const calls: string[] = [];
      vi.spyOn(browser.tabs, 'update').mockImplementation((id) => {
        calls.push(`front ${String(id)}`);
        return Promise.resolve({} as never);
      });
      vi.spyOn(browser.tabs, 'remove').mockImplementation((id) => {
        calls.push(`close ${String(id)}`);
        return Promise.resolve();
      });
      const before = t.state.sync.tree.childrenOf('w').map((n) => n.id);
      expect(await t.actions.saveCloseOthers(['a'])).toEqual({
        label: texts.background.closedNamed('b', 1),
        labelLists: expect.any(Array) as unknown,
        reopen: ['b', 'd'],
      });
      // The kept tab comes to the front before the one in front closes.
      expect(calls).toEqual(['front 1', 'close 2', 'close 4']);
      expect(t.state.sync.tree.get('a')).toMatchObject({ chromeTabId: 1 });
      // Pinned stays pinned, so that it opens pinned again; the group stays with its tab.
      expect(t.state.sync.tree.get('b')).toMatchObject({ chromeTabId: null, pinned: true });
      expect(t.state.sync.tree.get('d')).toMatchObject({ chromeTabId: null, parentId: 'g' });
      expect(t.state.sync.tree.get('g')).toBeDefined();
      expect(t.state.sync.tree.childrenOf('w').map((n) => n.id)).toEqual(before);
    });

    it('a tab that closed meanwhile, or nothing to close: nothing more happens', async () => {
      const t = await withTree(others);
      const remove = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
      // The tab in front is kept: nothing comes to the front.
      const update = vi.spyOn(browser.tabs, 'update').mockImplementation(() => {
        // Closed by the user while the kept tab came forward.
        t.state.sync.saveTab('d');
        return Promise.resolve({} as never);
      });
      expect(await t.actions.saveCloseOthers(['a', 'd'])).toEqual({
        label: texts.background.closedNamed('b', 0),
        labelLists: expect.any(Array) as unknown,
        reopen: ['b'],
      });
      expect(update).toHaveBeenCalledWith(1, { active: true });
      expect(remove).toHaveBeenCalledTimes(1);
      expect(await t.actions.saveCloseOthers(['a'])).toBeUndefined();
      expect(await t.actions.saveCloseOthers(['c', 'w'])).toBeUndefined();
    });

    it('all of them closed meanwhile: no step', async () => {
      const t = await withTree(others);
      vi.spyOn(browser.tabs, 'update').mockImplementation(() => {
        t.state.sync.saveTab('b');
        t.state.sync.saveTab('d');
        return Promise.resolve({} as never);
      });
      const remove = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
      expect(await t.actions.saveCloseOthers(['a'])).toBeUndefined();
      expect(remove).not.toHaveBeenCalled();
    });

    it('from a view: one step to undo', async () => {
      const t = await withTree(others);
      vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
      vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
      await t.fromView({ type: 'save-close-others', nodeIds: ['a'] });
      expect(t.commit.undoState().undo[0]).toMatchObject({
        label: texts.background.closedNamed('b', 1),
      });
      expect(t.commit.latest('undo')?.reopen).toEqual(['b', 'd']);
    });

    it('the shortcut: the selected tabs of the window used last stay, or the one in front', async () => {
      const t = await withTree(others);
      vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
      const remove = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
      const last = vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({
        id: 1,
        incognito: false,
        tabs: [
          { id: 1, active: false, highlighted: true },
          { id: 2, active: true, highlighted: true },
          { id: 4, active: false, highlighted: false },
          { id: 99, active: false, highlighted: true },
        ],
      } as never);
      expect(await t.actions.saveCloseOthersCurrent()).toEqual({
        label: texts.background.closedNamed('d', 0),
        labelLists: expect.any(Array) as unknown,
        reopen: ['d'],
      });
      expect(remove).toHaveBeenCalledWith(4);
      // Not in the tree, no window, a private one: nothing.
      last.mockResolvedValue({ id: 9, incognito: false, tabs: [{ active: true }] } as never);
      expect(await t.actions.saveCloseOthersCurrent()).toBeUndefined();
      last.mockResolvedValue({ id: 9, incognito: false } as never);
      expect(await t.actions.saveCloseOthersCurrent()).toBeUndefined();
      last.mockResolvedValue({ id: 3, incognito: true, tabs: [{ id: 1, active: true }] } as never);
      expect(await t.actions.saveCloseOthersCurrent()).toBeUndefined();
      last.mockRejectedValue(new Error('no window'));
      expect(await t.actions.saveCloseOthersCurrent()).toBeUndefined();
      expect(remove).toHaveBeenCalledTimes(1);
    });
  });

  it('the shortcuts do nothing in a private window: it is neither saved nor closed', async () => {
    const t = await withTree((tree) => {
      working(tree);
      tree.window('p', { chromeWindowId: 3, listId: PRIVATE_LIST });
      tree.tab('pt', 'p', { chromeTabId: 30 });
    });
    const removeTab = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    const removeWindow = vi.spyOn(browser.windows, 'remove').mockResolvedValue();
    vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({
      id: 3,
      incognito: true,
      tabs: [{ id: 30, active: true }],
    } as never);
    // The tab first: closing the window first would leave no tab for the second line to guard.
    expect(await t.actions.saveCloseCurrent('tab')).toBeUndefined();
    expect(await t.actions.saveCloseCurrent('window')).toBeUndefined();
    expect(removeTab).not.toHaveBeenCalled();
    expect(removeWindow).not.toHaveBeenCalled();
    expect(t.state.sync.tree.get('p')).toMatchObject({ chromeWindowId: 3 });
    expect(t.state.sync.tree.get('pt')).toMatchObject({ chromeTabId: 30 });
  });

  it.each(['save-close-all', 'save-close-quit'] as const)(
    '%s: a private window closes and nothing of it is stored; one of a private list is kept',
    async (type) => {
      const VAULT = listId('vault');
      const t = await withTree(
        (tree) => {
          working(tree);
          tree.window('p', { chromeWindowId: 3, listId: PRIVATE_LIST });
          tree.tab('pt', 'p', { chromeTabId: 30, url: 'https://secret.example/' });
          tree.window('v', { chromeWindowId: 4, listId: VAULT, name: 'Vault' });
          tree.tab('vt', 'v', { chromeTabId: 40, url: 'https://vault.example/' });
        },
        {
          lists: [
            { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
            { id: VAULT, name: 'Vault', private: true, openPrivately: true, archiveSize: 50 },
          ],
        },
      );
      const remove = vi.spyOn(browser.windows, 'remove').mockResolvedValue();
      vi.spyOn(browser.windows, 'getAll').mockResolvedValue([] as never);
      await t.fromView({ type });
      expect(remove.mock.calls.map(([id]) => id).sort()).toEqual([1, 3, 4]);
      expect(t.commit.latest('undo')?.reopen).toEqual(['w', 'v']);
      const stored = new Map((await t.store.loadNodes()).map((node) => [node.id, node]));
      expect(stored.get('v')).toMatchObject({ chromeWindowId: null, listId: VAULT });
      expect(stored.get('vt')).toMatchObject({ chromeTabId: null, url: 'https://vault.example/' });
      expect(stored.has('p') || stored.has('pt')).toBe(false);
      await expectNoSink(t, 'secret.example', { ids: { nodes: ['p', 'pt'] } });
    },
  );

  it('everything, then the browser quits once the step is saved', async () => {
    const t = await withTree((tree) => {
      working(tree);
      tree.window('p', { chromeWindowId: 3, listId: PRIVATE_LIST });
    });
    const removeWindow = vi.spyOn(browser.windows, 'remove').mockResolvedValue();
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([{ id: 9 }] as never);
    await t.commit.inQueueAsync(async () => {
      expect(await t.actions.saveCloseQuit()).toEqual({
        label: texts.background.allWindowsClosed,
        reopen: ['w'],
      });
    });
    await t.settle();
    expect(removeWindow.mock.calls.map(([id]) => id).sort()).toEqual([1, 3, 9]);
    // Windows unknown: none closed.
    vi.spyOn(browser.windows, 'getAll').mockRejectedValue(new Error('unknown'));
    await t.commit.inQueueAsync(() => t.actions.saveCloseQuit());
    await t.settle();
  });

  it('quitting writes the log at once: before closing, and again before the last windows', async () => {
    const order: string[] = [];
    const flushLog = vi.fn(() => {
      order.push('flush');
      return Promise.resolve();
    });
    const t = await withTree(working, { flushLog });
    vi.spyOn(browser.windows, 'remove').mockImplementation((id) => {
      order.push(`close ${id}`);
      return Promise.resolve();
    });
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([{ id: 9 }] as never);
    await t.commit.inQueueAsync(() => t.actions.saveCloseQuit());
    await t.settle();
    expect(order).toEqual(['flush', 'close 1', 'flush', 'close 9']);
    expect(t.logged.map((e) => e.kind)).toEqual(
      expect.arrayContaining(['save-close-quit', 'save-close-quit-closed']),
    );
  });

  it('a log that is never written holds up the quit only for a moment', async () => {
    const timers: { run: () => void; ms: number }[] = [];
    const timer: Timer = (run, ms) => {
      timers.push({ run, ms });
      return () => undefined;
    };
    const t = await withTree(working, {
      timer,
      flushLog: () => new Promise<void>(() => undefined),
    });
    const removeWindow = vi.spyOn(browser.windows, 'remove').mockResolvedValue();
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([{ id: 9 }] as never);
    const quit = t.commit.inQueueAsync(() => t.actions.saveCloseQuit());
    await vi.waitFor(() => expect(timers).toHaveLength(1));
    expect(timers[0]!.ms).toBe(QUIT_LOG_FLUSH_MS);
    expect(removeWindow).not.toHaveBeenCalled();
    timers[0]!.run();
    await quit;
    await vi.waitFor(() => expect(timers).toHaveLength(2));
    timers[1]!.run();
    await t.settle();
    expect(removeWindow.mock.calls.map(([id]) => id).sort()).toEqual([1, 9]);
  });

  it('windows the user closed count as closed after the grace period', async () => {
    const t = await withTree(working);
    vi.useFakeTimers();
    const finish = vi.spyOn(t.state.sync, 'finishPendingClosings').mockReturnValue(['w']);
    const enqueue = vi.spyOn(t.commit, 'enqueue');
    t.actions.finishClosingLater();
    vi.advanceTimersByTime(WINDOW_CLOSE_GRACE_MS + 100);
    const task = enqueue.mock.calls[0]![0];
    expect(task()).toEqual({
      label: texts.background.windowClosed,
      labelLists: expect.any(Array) as unknown,
      reopen: ['w'],
    });
    finish.mockReturnValue([]);
    expect(task()).toBeUndefined();
  });
});
