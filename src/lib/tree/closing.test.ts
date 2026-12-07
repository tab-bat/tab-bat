import { describe, expect, it } from 'vitest';
import { closingOutcome, type ClosingOutcome } from './closing';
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
  { archiveSize = 5 }: { archiveSize?: number } = {},
): { predicted: ClosingOutcome | undefined; actual: ClosingOutcome } {
  const { sync, clock } = setup({ archiveSize });
  sync.syncWindow(win(1, [10, 11, 12]));
  const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
  prepare(sync, windowId);
  const tabsBefore = tabsOf(sync, windowId).length;
  for (const id of [10, 11, 12]) sync.tabRemoved(id, { isWindowClosing: true });
  sync.windowRemoved(1);
  expect((sync.tree.require(windowId) as WindowNode).closingSince).toBeDefined();
  const predicted = closingOutcome(sync.tree.map, windowId, archiveSize, false);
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
