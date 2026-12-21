import { describe, expect, it } from 'vitest';
import {
  blankOnly,
  closingOutcome,
  closingTitleOf,
  goingTabs,
  onlyNewTabs,
  type ClosingOutcome,
} from './closing';
import { ghostPrint } from './ghost';
import { TreeSync, type BrowserTab, type BrowserWindow, type SyncOptions } from './sync';
import { TestTree } from './test-tree';
import { Tree } from './tree';
import { ROOT_ID, type NodeId, type TabNode, type WindowNode } from './types';

let idCounter = 0;

function tab(id: number, windowId: number, url = `https://example.com/${id}`): BrowserTab {
  return { id, windowId, url, title: `Tab ${id}`, pinned: false, active: false };
}

function win(id: number, tabIds: number[]): BrowserWindow {
  return { id, tabs: tabIds.map((tabId) => tab(tabId, id)) };
}

function setup(options: SyncOptions = {}) {
  const clock = { now: 1000 };
  const sync = new TreeSync(Tree.empty(), {
    newId: () => `c${++idCounter}`,
    now: () => clock.now,
    ...options,
  });
  return { sync, clock };
}

const tabsOf = (sync: TreeSync, id: NodeId) =>
  sync.tree.descendantsOf(id).filter((n): n is TabNode => n.type === 'tab');

/**
 * Closes browser window 1 (tabs 10, 11, 12) after `prepare`, and gives what `closingOutcome`
 * said during the grace period beside what closing then did.
 */
function predictAndClose(
  prepare: (sync: TreeSync, windowId: NodeId) => void,
  {
    archiveSize = 5,
    urls,
    follows = false,
  }: { archiveSize?: number; urls?: string[]; follows?: boolean } = {},
): { predicted: ClosingOutcome | undefined; actual: ClosingOutcome } {
  const { sync, clock } = setup({ archiveSize, marksFollowFront: () => follows });
  sync.syncWindow(
    urls === undefined
      ? win(1, [10, 11, 12])
      : { id: 1, tabs: [10, 11, 12].map((id, i) => tab(id, 1, urls[i % urls.length])) },
  );
  const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
  prepare(sync, windowId);
  const tabsBefore = tabsOf(sync, windowId).length;
  for (const id of [10, 11, 12]) sync.tabRemoved(id, { isWindowClosing: true });
  sync.windowRemoved(1);
  expect((sync.tree.require(windowId) as WindowNode).closingSince).toBeDefined();
  const predicted = closingOutcome(sync.tree.map, windowId, archiveSize, false, follows);
  clock.now = 5000;
  sync.finishPendingClosings();

  const node = sync.tree.get(windowId) as WindowNode | undefined;
  const others = sync.tree
    .childrenOf(ROOT_ID)
    .filter((n) => n.type === 'window' && n.id !== windowId);
  let actual: ClosingOutcome;
  if (!node) actual = 'remove';
  else if (node.archivedAt !== undefined) actual = 'archive';
  else if (others.length > 0) actual = 'split';
  else actual = tabsOf(sync, windowId).length < tabsBefore ? 'trim' : 'keep';
  return { predicted, actual };
}

/** Puts a section heading above the window, marked "Open at start" or not. */
function section(sync: TreeSync, _windowId: NodeId, openAtStart: boolean) {
  sync.tree.insert({ id: 'section', type: 'separator', openAtStart }, ROOT_ID, 0);
}

describe('closingOutcome', () => {
  const firstTab = (sync: TreeSync, id: NodeId) => tabsOf(sync, id)[0]!.id;
  const cases: [string, (sync: TreeSync, id: NodeId) => void, number, ClosingOutcome][] = [
    ['a window of open tabs only', () => {}, 5, 'archive'],
    ['a window of open tabs only, no archive', () => {}, 0, 'remove'],
    ['a named window', (sync, id) => sync.rename(id, 'Trip'), 5, 'keep'],
    ['a favorite window', (sync, id) => sync.setFavorite([id], true), 5, 'keep'],
    ['a named window, no archive', (sync, id) => sync.rename(id, 'Trip'), 0, 'keep'],
    ['a window with a saved tab', (sync, id) => sync.saveTab(firstTab(sync, id)), 5, 'split'],
    ['a saved tab, no archive', (sync, id) => sync.saveTab(firstTab(sync, id)), 0, 'trim'],
    [
      'an unnamed window in a section marked "Open at start"',
      (sync, id) => section(sync, id, true),
      5,
      'keep',
    ],
    [
      'an unnamed window in a section not marked',
      (sync, id) => section(sync, id, false),
      5,
      'archive',
    ],
    [
      'a window whose open tabs all have a favorite mark',
      (sync, id) =>
        sync.setFavorite(
          tabsOf(sync, id).map((t) => t.id),
          true,
        ),
      5,
      'keep',
    ],
  ];

  it.each(cases)('%s: says what closing then does', (_, prepare, archiveSize, expected) => {
    const { predicted, actual } = predictAndClose(prepare, { archiveSize });
    expect(actual).toBe(expected);
    expect(predicted).toBe(expected);
  });

  it('a window of a list kept in memory only goes', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('t', 'w', { chromeTabId: 10 });
    expect(closingOutcome(tree.nodes, 'w', 5, true)).toBe('remove');
    expect(closingOutcome(tree.nodes, 'w', 5, false)).toBe('archive');
  });

  it('is undefined for anything but a window', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.tab('t', 'w');
    expect(closingOutcome(tree.nodes, 't', 5, false)).toBeUndefined();
    expect(closingOutcome(tree.nodes, 'x', 5, false)).toBeUndefined();
  });
});

describe('closingOutcome of a window emptied before it closed', () => {
  /**
   * Window 1 in a section marked "Open at start" or not; its tabs move into window 2 (as
   * when the user drags them out), then window 1 closes.
   */
  function emptyAndClose(marked: boolean) {
    const { sync, clock } = setup();
    sync.syncWindow(win(1, [10, 11]));
    const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    section(sync, windowId, marked);
    sync.syncWindow(win(2, [10, 11]));
    expect(sync.tree.require(windowId).children).toEqual([]);
    sync.windowRemoved(1);
    const predicted = closingOutcome(sync.tree.map, windowId, 5, false);
    clock.now = 5000;
    sync.finishPendingClosings();
    return { predicted, left: sync.tree.get(windowId) };
  }

  it('goes in a section marked "Open at start": the mark keeps no window without entries', () => {
    const { predicted, left } = emptyAndClose(true);
    expect(predicted).toBe('remove');
    expect(left).toBeUndefined();
  });

  it('goes in a section not marked', () => {
    const { predicted, left } = emptyAndClose(false);
    expect(predicted).toBe('remove');
    expect(left).toBeUndefined();
  });

  it('a named window without entries stays: its name is something to keep', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, name: 'Trip' });
    expect(closingOutcome(tree.nodes, 'w', 5, false)).toBe('keep');
  });
});

describe('a window of new tab pages only', () => {
  const CHROME = ['chrome://newtab/'];
  const firstTab = (sync: TreeSync, id: NodeId) => tabsOf(sync, id)[0]!.id;
  const update = (sync: TreeSync, id: NodeId, fields: Partial<WindowNode>) =>
    sync.tree.update<WindowNode>(id, fields);

  it.each<[string, string[]]>([
    ['Chrome', ['chrome://newtab/', 'chrome://new-tab-page/']],
    ['Firefox', ['about:newtab', 'about:home', 'chrome://browser/content/blanktab.html']],
    ['a Firefox private window', ['about:privatebrowsing']],
    ['blank pages', ['about:blank', '']],
    ['new tabs beside blank pages', ['chrome://newtab/', 'about:blank']],
  ])('%s: goes, nothing of it stays', (_, urls) => {
    const { predicted, actual } = predictAndClose(() => {}, { urls });
    expect(predicted).toBe('remove');
    expect(actual).toBe('remove');
  });

  it('with a page beside them: to the archive as today', () => {
    const { predicted, actual } = predictAndClose(() => {}, {
      urls: ['chrome://newtab/', 'https://example.com/'],
    });
    expect(predicted).toBe('archive');
    expect(actual).toBe('archive');
  });

  it('other browser pages are no new tab: to the archive', () => {
    for (const url of ['chrome://extensions/', 'about:config', 'about:privatebrowsingx']) {
      expect(predictAndClose(() => {}, { urls: [url] }).actual, url).toBe('archive');
    }
  });

  const kept: [string, (sync: TreeSync, id: NodeId) => void, ClosingOutcome][] = [
    ['a named window', (sync, id) => sync.rename(id, 'Trip'), 'keep'],
    ['a favorite window', (sync, id) => sync.setFavorite([id], true), 'keep'],
    ['a window set to one by one only', (sync, id) => sync.setLocked([id], true), 'keep'],
    [
      'a window marked "Open at start"',
      (sync, id) => update(sync, id, { openAtStart: true }),
      'keep',
    ],
    ['a window of a section marked "Open at start"', (sync, id) => section(sync, id, true), 'keep'],
    ['a saved tab', (sync, id) => sync.saveTab(firstTab(sync, id)), 'trim'],
    [
      'a tab with a favorite mark',
      (sync, id) => sync.setFavorite([firstTab(sync, id)], true),
      'trim',
    ],
    [
      'a tab with a note',
      (sync, id) => sync.tree.update<TabNode>(firstTab(sync, id), { note: 'later' }),
      'trim',
    ],
    [
      'a note',
      (sync, id) => sync.tree.insert({ id: 'n', type: 'note', text: 'Remember' } as never, id),
      'trim',
    ],
    [
      'a favorite tab group',
      (sync, id) => {
        sync.tree.insert(
          { id: 'g', type: 'group', chromeGroupId: null, favoriteAt: 1 } as never,
          id,
        );
      },
      'keep',
    ],
    [
      'a window worked tab by tab',
      (sync, id) => update(sync, id, { nextOnClose: 'order' }),
      'archive',
    ],
  ];
  it.each(kept)('%s: stays as before (its open new tabs go)', (_, prepare, expected) => {
    const { predicted, actual } = predictAndClose(prepare, { urls: CHROME });
    expect(actual).toBe(expected);
    expect(predicted).toBe(expected);
  });

  it('a saved tab beside a new tab and a page: both open tabs to the archive', () => {
    const { predicted, actual } = predictAndClose(
      (sync, id) => sync.saveTab(tabsOf(sync, id)[0]!.id),
      {
        urls: ['https://example.com/saved', 'chrome://newtab/', 'https://example.com/open'],
      },
    );
    expect(predicted).toBe('split');
    expect(actual).toBe('split');
  });

  it('the tooltip of a trim says why: no archive, or new tab pages only', () => {
    expect(closingTitleOf('trim', 0)).toBe('trim');
    expect(closingTitleOf('trim', 5)).toBe('trimNewTabs');
    expect(closingTitleOf('trim', -1)).toBe('trimNewTabs');
    expect(closingTitleOf('remove', 5)).toBe('remove');
  });

  it('the open tabs that leave: new tab pages only, and at least one', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('n', 'w', { chromeTabId: 10, url: 'chrome://newtab/' });
    tree.tab('p', 'w', { chromeTabId: 11, url: 'https://example.com/' });
    tree.tab('s', 'w', { url: 'https://example.com/saved' });
    tree.tab('f', 'w', { chromeTabId: 12, url: 'https://example.com/f', favoriteAt: 1 });
    const all = ['n', 'p', 's', 'f'].map((id) => tree.nodes.get(id)!);
    expect(goingTabs(all).map((n) => n.id)).toEqual(['n', 'p']);
    expect(blankOnly(goingTabs(all))).toBe(false);
    expect(blankOnly(goingTabs([all[0]!, all[2]!]))).toBe(true);
    expect(blankOnly([])).toBe(false);
  });

  it('tab by tab: the tab being read stays in the window with its mark, the others leave', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('e', 'w', { chromeTabId: 10, readingMark: true });
    tree.tab('b', 'w', { chromeTabId: 11 });
    tree.tab('f', 'w');
    const window = tree.nodes.get('w') as WindowNode;
    const all = ['e', 'b', 'f'].map((id) => tree.nodes.get(id)!);
    expect(goingTabs(all, window).map((n) => n.id)).toEqual(['b']);
    // Pinned, or not tab by tab: it leaves like any open tab.
    expect(goingTabs(all).map((n) => n.id)).toEqual(['e', 'b']);
    const pinned = { ...(tree.nodes.get('e') as TabNode), pinned: true };
    expect(goingTabs([pinned, tree.nodes.get('b')!], window)).toHaveLength(2);
  });

  it('tab by tab: closing the window keeps the tab being read saved with its mark', () => {
    const { predicted, actual } = predictAndClose((sync, windowId) => {
      sync.tree.update<WindowNode>(windowId, { nextOnClose: 'order' });
      const [first] = tabsOf(sync, windowId);
      sync.tree.update<TabNode>(first!.id, { readingMark: true });
      sync.tree.insert(
        {
          id: 's',
          type: 'tab',
          chromeTabId: null,
          url: 'https://s',
          title: 's',
          pinned: false,
          active: false,
        },
        windowId,
      );
    });
    expect(predicted).toBe('split');
    expect(actual).toBe('split');
  });

  it('tab by tab: a window of open tabs only keeps the tab being read, the others go to the archive', () => {
    const { predicted, actual } = predictAndClose((sync, windowId) => {
      sync.tree.update<WindowNode>(windowId, { nextOnClose: 'order' });
      const [, second] = tabsOf(sync, windowId);
      sync.tree.update<TabNode>(second!.id, { readingMark: true });
    });
    expect(predicted).toBe('split');
    expect(actual).toBe('split');
  });

  it('tab by tab: an open tab with a place in the queue stays saved too, so the queue stays', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('e', 'w', { chromeTabId: 10, readingMark: true });
    tree.tab('b', 'w', { chromeTabId: 11, queueOrder: 1 });
    tree.tab('c', 'w', { chromeTabId: 12 });
    const window = tree.nodes.get('w') as WindowNode;
    const all = ['e', 'b', 'c'].map((id) => tree.nodes.get(id)!);
    expect(goingTabs(all, window).map((n) => n.id)).toEqual(['c']);
    // Pinned, or while tab by tab is off, the place counts for nothing.
    const pinned = { ...(tree.nodes.get('b') as TabNode), pinned: true };
    expect(goingTabs([pinned], window)).toHaveLength(1);
    expect(goingTabs(all, { ...window, nextOnClose: undefined })).toHaveLength(3);
  });

  it('tab by tab: a window whose only open tab is the one being read stays as it is', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('e', 'w', { chromeTabId: 10, readingMark: true });
    expect(closingOutcome(tree.nodes, 'w', 5, false)).toBe('keep');
    // Not tab by tab, or the mark on a pinned tab: to the archive as before.
    (tree.nodes.get('w') as WindowNode).nextOnClose = undefined;
    expect(closingOutcome(tree.nodes, 'w', 5, false)).toBe('archive');
    (tree.nodes.get('w') as WindowNode).nextOnClose = 'order';
    (tree.nodes.get('e') as TabNode).pinned = true;
    expect(closingOutcome(tree.nodes, 'w', 5, false)).toBe('archive');
  });

  it('Labs, the mark follows the front: closing an unnamed window worked tab by tab keeps all its open tabs', () => {
    // The example: E marked, A, F, G open beside it, B, C, D waiting; a new tab page open too.
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('a', 'w', { chromeTabId: 10 });
    tree.tab('e', 'w', { chromeTabId: 12, readingMark: true });
    tree.tab('f', 'w', { chromeTabId: 13 });
    tree.tab('g', 'w', { chromeTabId: 14 });
    for (const [id, queueOrder] of [
      ['b', 1],
      ['c', 2],
      ['d', 3],
    ] as const) {
      tree.tab(id, 'w', { queueOrder });
    }
    const window = tree.nodes.get('w') as WindowNode;
    const all = ['a', 'e', 'f', 'g', 'b', 'c', 'd'].map((id) => tree.nodes.get(id)!);
    expect(goingTabs(all, window, true)).toEqual([]);
    for (const size of [5, 0])
      expect(closingOutcome(tree.nodes, 'w', size, false, true)).toBe('keep');
    // Off: A, F, G go, to the archive or, without one, away.
    expect(goingTabs(all, window).map((n) => n.id)).toEqual(['a', 'f', 'g']);
    expect(closingOutcome(tree.nodes, 'w', 5, false)).toBe('split');
    expect(closingOutcome(tree.nodes, 'w', 0, false)).toBe('trim');
    // An empty new tab page holds nothing to read: it goes; a start tab stays as before.
    tree.tab('n', 'w', { chromeTabId: 15, url: 'chrome://newtab/' });
    const blank = tree.nodes.get('n')!;
    expect(goingTabs([...all, blank], window, true).map((n) => n.id)).toEqual(['n']);
    expect(closingOutcome(tree.nodes, 'w', 5, false, true)).toBe('trim');
    // Not tab by tab: as without Labs.
    window.nextOnClose = undefined;
    expect(goingTabs(all, window, true).map((n) => n.id)).toEqual(['a', 'e', 'f', 'g']);
  });

  it('Labs: closing drops only the empty new tab page, the other open tabs stay saved', () => {
    for (const archiveSize of [5, 0]) {
      const { sync, clock } = setup({ archiveSize, marksFollowFront: () => true });
      sync.syncWindow({
        id: 1,
        tabs: [tab(10, 1), tab(11, 1), tab(12, 1, 'chrome://newtab/')],
      });
      const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
      sync.tree.update<WindowNode>(windowId, { nextOnClose: 'order' });
      for (const id of [10, 11, 12]) sync.tabRemoved(id, { isWindowClosing: true });
      sync.windowRemoved(1);
      expect(closingOutcome(sync.tree.map, windowId, archiveSize, false, true)).toBe('trim');
      clock.now = 5000;
      sync.finishPendingClosings();
      expect(tabsOf(sync, windowId).map((n) => [n.url, n.chromeTabId])).toEqual([
        ['https://example.com/10', null],
        ['https://example.com/11', null],
      ]);
      expect(sync.tree.childrenOf(ROOT_ID)).toHaveLength(1);
    }
  });

  it('Labs: the closing a window shows beforehand is what it then does', () => {
    const { predicted, actual } = predictAndClose(
      (sync, windowId) => sync.tree.update<WindowNode>(windowId, { nextOnClose: 'order' }),
      { follows: true },
    );
    expect(predicted).toBe('keep');
    expect(actual).toBe('keep');
  });

  it('a tab marked "Open with the window" stays saved when its window goes to the archive', () => {
    const mark = (mode: Partial<WindowNode>) =>
      predictAndClose((sync, windowId) => {
        sync.tree.update<WindowNode>(windowId, mode);
        sync.tree.update<TabNode>(tabsOf(sync, windowId)[1]!.id, { startTab: true });
      });
    expect(mark({ nextOnClose: 'order' })).toEqual({ predicted: 'split', actual: 'split' });
    // One by one the window stays whole anyway; in any other the mark does nothing.
    expect(mark({ locked: true })).toEqual({ predicted: 'keep', actual: 'keep' });
    expect(mark({})).toEqual({ predicted: 'archive', actual: 'archive' });
  });

  it('a tab marked so closed alone stays saved in its place where the mark counts, else it goes', () => {
    for (const [mode, kept] of [
      [{ nextOnClose: 'order' }, true],
      [{ locked: true }, true],
      [{}, false],
    ] as const) {
      const { sync } = setup();
      sync.syncWindow(win(1, [10, 11, 12]));
      const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
      const before = tabsOf(sync, windowId).map((n) => n.id);
      sync.tree.update<WindowNode>(windowId, mode);
      sync.tree.update<TabNode>(before[1]!, { startTab: true });
      sync.tabRemoved(11);
      expect(tabsOf(sync, windowId).map((n) => n.id)).toEqual(
        kept ? before : [before[0], before[2]],
      );
      if (kept) expect(sync.tree.get(before[1]!)).toMatchObject({ chromeTabId: null });
    }
  });

  it('a window opened from the archive goes back to it whole', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('t', 'w', { chromeTabId: 10, url: 'chrome://newtab/' });
    const print = ghostPrint((id) => tree.nodes.get(id), 'w')!;
    (tree.nodes.get('w') as WindowNode).fromArchive = print;
    expect(closingOutcome(tree.nodes, 'w', 5, false)).toBe('archive');
  });

  it('a private window of a stored private list: the same', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('t', 'w', { chromeTabId: 10, url: 'about:privatebrowsing' });
    expect(closingOutcome(tree.nodes, 'w', 5, false)).toBe('remove');
    expect(closingOutcome(tree.nodes, 'w', -1, false)).toBe('remove');
  });

  it('a tab group, or no tab at all: not taken for new tabs only', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('t', 'w', { chromeTabId: 10, url: 'chrome://newtab/' });
    const window = tree.nodes.get('w') as WindowNode;
    expect(onlyNewTabs(window, [tree.nodes.get('t')!])).toBe(true);
    expect(onlyNewTabs(window, [])).toBe(false);
    expect(
      onlyNewTabs(window, [
        tree.nodes.get('t')!,
        { ...tree.nodes.get('t')!, type: 'group' } as never,
      ]),
    ).toBe(false);
  });

  it('on its own: a window or tab the user chose to keep is never taken for new tabs only', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('t', 'w', { chromeTabId: 10, url: 'chrome://newtab/' });
    const window = tree.nodes.get('w') as WindowNode;
    const newTab = tree.nodes.get('t') as TabNode;
    for (const fields of [
      { name: 'Trip' },
      { favoriteAt: 1 },
      { locked: true },
      { openAtStart: true },
      { nextOnClose: 'random' as const },
    ]) {
      expect(onlyNewTabs({ ...window, ...fields }, [newTab]), JSON.stringify(fields)).toBe(false);
    }
    expect(onlyNewTabs(window, [{ ...newTab, favoriteAt: 1 }])).toBe(false);
    expect(onlyNewTabs(window, [{ ...newTab, note: 'later' }])).toBe(false);
    expect(onlyNewTabs(window, [{ ...newTab, url: 'https://example.com/' }])).toBe(false);
  });

  it('undo brings it back, and nothing already in the archive goes', () => {
    const { sync, clock } = setup({ archiveSize: 5 });
    sync.syncWindow({ id: 2, tabs: [tab(20, 2, 'chrome://newtab/')] });
    const archived = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    sync.tree.update<WindowNode>(archived, { archivedAt: 500, chromeWindowId: null });
    sync.syncWindow({ id: 1, tabs: [tab(10, 1, 'chrome://newtab/')] });
    const windowId = sync.tree.childrenOf(ROOT_ID).find((n) => n.id !== archived)!.id;
    sync.tree.takeChanges();
    sync.tabRemoved(10, { isWindowClosing: true });
    sync.windowRemoved(1);
    clock.now = 5000;
    sync.finishPendingClosings();
    expect(sync.tree.get(windowId)).toBeUndefined();
    expect((sync.tree.get(archived) as WindowNode).archivedAt).toBe(500);
    const step = sync.tree.takeChanges();
    sync.undo(step.previous, step.lists);
    expect(sync.tree.get(windowId)?.type).toBe('window');
    expect(tabsOf(sync, windowId).map((t) => t.url)).toEqual(['chrome://newtab/']);
  });
});
