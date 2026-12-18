import { describe, expect, it } from 'vitest';
import {
  canKeepInList,
  canOpenAtStart,
  countsAsNamed,
  isKeptUnnamed,
  emptyStartWindow,
  inMarkedSection,
  linkedToEmptyWindow,
  markedAtStart,
  staysWhenClosed,
  windowsToOpenAtStart,
  type WindowAtStart,
} from './start-windows';
import { TreeSync } from './sync';
import { listId, TestTree } from './test-tree';
import { Tree } from './tree';
import { PRIVATE_LIST, ROOT_ID, type TreeNode, type WindowNode } from './types';

/** A saved window with one tab. */
function saved(t: TestTree, id: string, extra: Parameters<TestTree['window']>[1] = {}) {
  const w = t.window(id, extra);
  t.tab(`${id}-tab`, id);
  return w;
}

describe('one-by-one windows at start', () => {
  it('open as opening them does: with a pinned tab or a next tab, else not', () => {
    const t = new TestTree();
    saved(t, 'pinned', { openAtStart: true, locked: true });
    t.tab('pinned-p', 'pinned', { pinned: true });
    saved(t, 'next', { openAtStart: true, locked: true, nextOnClose: 'order' });
    saved(t, 'none', { openAtStart: true, locked: true });
    const through = t.window('through', { openAtStart: true, locked: true, nextOnClose: 'random' });
    expect(through.children).toEqual([]);
    expect(windowsToOpenAtStart(t.nodes)).toEqual(['pinned', 'next']);
  });

  it('brought back by the browser (open): not opened again, still counted as marked', () => {
    const t = new TestTree();
    saved(t, 'back', { openAtStart: true, locked: true, chromeWindowId: 4 });
    t.tab('back-p', 'back', { pinned: true, chromeTabId: 40 });
    expect(markedAtStart(t.nodes).map((w) => w.id)).toEqual(['back']);
    expect(windowsToOpenAtStart(t.nodes)).toEqual([]);
  });
});

describe('which marked windows open at start', () => {
  it('opens marked saved windows in the order of the tree, and nothing unmarked', () => {
    const t = new TestTree();
    saved(t, 'b', { openAtStart: true });
    saved(t, 'plain');
    saved(t, 'a', { openAtStart: true });
    expect(windowsToOpenAtStart(t.nodes)).toEqual(['b', 'a']);
  });

  it('leaves a marked window the browser brought back (open after matching) as it is', () => {
    const t = new TestTree();
    saved(t, 'restored', { openAtStart: true, chromeWindowId: 7 });
    saved(t, 'closed', { openAtStart: true });
    expect(windowsToOpenAtStart(t.nodes)).toEqual(['closed']);
  });

  it('leaves out a window the browser is just closing', () => {
    const t = new TestTree();
    saved(t, 'closing', { openAtStart: true, closingSince: 5 });
    expect(windowsToOpenAtStart(t.nodes)).toEqual([]);
  });

  it('opens the saved windows of a marked section, up to the next section', () => {
    const t = new TestTree();
    saved(t, 'before');
    t.separator('s1', ROOT_ID, { openAtStart: true });
    saved(t, 'in1');
    saved(t, 'in2', { chromeWindowId: 3 });
    t.note('note', ROOT_ID);
    saved(t, 'in3');
    t.separator('s2');
    saved(t, 'after');
    expect(windowsToOpenAtStart(t.nodes)).toEqual(['in1', 'in3']);
  });

  it('does not reach from a marked section into the next list', () => {
    const t = new TestTree();
    t.separator('s1', ROOT_ID, { openAtStart: true });
    saved(t, 'main-in');
    saved(t, 'other', { listId: listId('work') });
    expect(windowsToOpenAtStart(t.nodes)).toEqual(['main-in']);
  });

  it('opens marked windows of other lists too', () => {
    const t = new TestTree();
    saved(t, 'work', { listId: listId('work'), openAtStart: true });
    expect(windowsToOpenAtStart(t.nodes)).toEqual(['work']);
  });

  it('never opens archived, one-by-one, private or empty windows', () => {
    const t = new TestTree();
    t.separator('s', ROOT_ID, { openAtStart: true });
    saved(t, 'archived', { archivedAt: 1 });
    saved(t, 'locked', { locked: true });
    saved(t, 'archived-marked', { archivedAt: 1, openAtStart: true });
    saved(t, 'locked-marked', { locked: true, openAtStart: true });
    t.window('empty', { openAtStart: true });
    t.note('only-note', 'empty');
    saved(t, 'private', { listId: PRIVATE_LIST, openAtStart: true });
    expect(windowsToOpenAtStart(t.nodes)).toEqual([]);
  });

  it('finds tabs below notes and tabs', () => {
    const t = new TestTree();
    t.window('w', { openAtStart: true });
    t.note('n', 'w');
    t.tab('deep', 'n');
    expect(windowsToOpenAtStart(t.nodes)).toEqual(['w']);
  });

  it('ignores a mark on a section of the private windows and on a nested separator', () => {
    const t = new TestTree();
    t.separator('ps', ROOT_ID, { openAtStart: true, listId: PRIVATE_LIST });
    saved(t, 'p', { listId: PRIVATE_LIST });
    const w = saved(t, 'w');
    t.separator('inner', w.id, { openAtStart: true });
    expect(windowsToOpenAtStart(t.nodes)).toEqual([]);
  });

  it('is empty for an empty tree', () => {
    expect(windowsToOpenAtStart(new TestTree().nodes)).toEqual([]);
    expect(windowsToOpenAtStart(new Map())).toEqual([]);
  });
});

describe('windows of a marked section when they close', () => {
  /** Every window of the tree that `markedAtStart` takes for its section's mark alone. */
  const bySection = (nodes: ReadonlyMap<string, TreeNode>) =>
    markedAtStart(nodes)
      .filter((w) => !w.openAtStart)
      .map((w) => w.id);
  const sectionMembers = (nodes: ReadonlyMap<string, TreeNode>) =>
    [...nodes.values()]
      .filter((n) => n.type === 'window' && inMarkedSection(nodes, n.id))
      .map((n) => n.id);

  it('counts the same windows as the start does', () => {
    const t = new TestTree();
    saved(t, 'before');
    t.separator('s1', ROOT_ID, { openAtStart: true });
    saved(t, 'in1');
    saved(t, 'in2', { chromeWindowId: 3 });
    t.note('note', ROOT_ID);
    saved(t, 'archived', { archivedAt: 1 });
    saved(t, 'locked', { locked: true });
    t.tab('locked-pinned', 'locked', { pinned: true });
    t.separator('s2');
    saved(t, 'after');
    t.separator('w1', ROOT_ID, { openAtStart: true, listId: listId('work') });
    saved(t, 'work-in', { listId: listId('work') });
    t.separator('ps', ROOT_ID, { openAtStart: true, listId: PRIVATE_LIST });
    saved(t, 'p', { listId: PRIVATE_LIST, chromeWindowId: 9 });
    expect(sectionMembers(t.nodes)).toEqual(['in1', 'in2', 'locked', 'work-in']);
    expect(sectionMembers(t.nodes)).toEqual(bySection(t.nodes));
    expect(inMarkedSection(t.nodes, 'note')).toBe(false);
    expect(inMarkedSection(t.nodes, 'missing')).toBe(false);
  });

  it('stay in the list, never a private window', () => {
    const t = new TestTree();
    t.separator('s', ROOT_ID, { openAtStart: true });
    const open = saved(t, 'open', { chromeWindowId: 1 });
    t.separator('ps', ROOT_ID, { openAtStart: true, listId: PRIVATE_LIST });
    const priv = saved(t, 'private', { listId: PRIVATE_LIST, chromeWindowId: 2 });
    t.separator('plain');
    const other = saved(t, 'other', { chromeWindowId: 3 });
    expect(staysWhenClosed(t.nodes, open)).toBe(true);
    expect(staysWhenClosed(t.nodes, priv)).toBe(false);
    expect(staysWhenClosed(t.nodes, other)).toBe(false);
    expect(staysWhenClosed(t.nodes, { ...other, name: 'Named' })).toBe(true);
  });

  it('an unnamed window in a marked section, closed, still opens at the next start', () => {
    let id = 0;
    const sync = new TreeSync(Tree.empty(), { newId: () => `n${++id}`, now: () => 0 });
    sync.tree.insert({ id: 'morning', type: 'separator', openAtStart: true }, ROOT_ID);
    sync.reconcile([
      {
        id: 1,
        tabs: [
          {
            id: 10,
            windowId: 1,
            url: 'https://a.example/',
            title: 'A',
            pinned: false,
            active: true,
          },
        ],
      },
      {
        id: 2,
        tabs: [
          {
            id: 20,
            windowId: 2,
            url: 'https://b.example/',
            title: 'B',
            pinned: false,
            active: true,
          },
        ],
      },
    ]);
    // New windows land before the first section: the user moves them into it.
    const windows = sync.tree.childrenOf(ROOT_ID).filter((n) => n.type === 'window');
    for (const w of windows) sync.tree.move(w.id, ROOT_ID);
    expect(markedAtStart(sync.tree.map).map((w) => w.id)).toEqual(windows.map((w) => w.id));

    sync.windowRemoved(1);
    sync.finishPendingClosings();
    const closed = sync.tree.require(windows[0]!.id) as WindowNode;
    expect(closed.archivedAt).toBeUndefined();
    expect(closed.chromeWindowId).toBeNull();
    expect(sync.tree.childrenOf(closed.id)).toHaveLength(1);
    expect(windowsToOpenAtStart(sync.tree.map)).toEqual([closed.id]);
  });
});

describe('marked windows linked to an empty window', () => {
  const win = (id: number, tabs: string[], extra: Partial<WindowAtStart> = {}) => ({
    id,
    type: 'normal',
    incognito: false,
    tabs,
    ...extra,
  });

  it('counts every marked window, open or saved, directly or by its section', () => {
    const t = new TestTree();
    saved(t, 'open', { openAtStart: true, chromeWindowId: 7 });
    t.separator('s', ROOT_ID, { openAtStart: true });
    saved(t, 'inSection');
    expect(markedAtStart(t.nodes).map((n) => n.id)).toEqual(['open', 'inSection']);
  });

  it('finds the browser windows with only a new tab that the start linked to a marked one', () => {
    const t = new TestTree();
    saved(t, 'empty', { openAtStart: true, chromeWindowId: 1 });
    saved(t, 'page', { openAtStart: true, chromeWindowId: 2 });
    saved(t, 'unmarked', { chromeWindowId: 3 });
    saved(t, 'private', { openAtStart: true, chromeWindowId: 4 });
    const windows = [
      win(1, ['chrome://newtab/']),
      win(2, ['https://a/']),
      win(3, ['chrome://newtab/']),
      win(4, ['chrome://newtab/'], { incognito: true }),
    ];
    expect(linkedToEmptyWindow(t.nodes, windows)).toEqual([1]);
  });
});

describe('what can carry the mark', () => {
  it('takes windows and section headings, not tabs, notes or nested separators', () => {
    const t = new TestTree();
    saved(t, 'w');
    t.separator('s');
    t.separator('inner', 'w');
    t.note('n', ROOT_ID);
    expect(canOpenAtStart(t.nodes, 'w')).toBe(true);
    expect(canOpenAtStart(t.nodes, 's')).toBe(true);
    expect(canOpenAtStart(t.nodes, 'w-tab')).toBe(false);
    expect(canOpenAtStart(t.nodes, 'inner')).toBe(false);
    expect(canOpenAtStart(t.nodes, 'n')).toBe(false);
    expect(canOpenAtStart(t.nodes, 'missing')).toBe(false);
  });

  it('refuses archived windows and the private windows; a one-by-one window can carry it', () => {
    const t = new TestTree();
    saved(t, 'a', { archivedAt: 1 });
    saved(t, 'l', { locked: true });
    saved(t, 'p', { listId: PRIVATE_LIST });
    t.separator('ps', ROOT_ID, { listId: PRIVATE_LIST });
    for (const id of ['a', 'p', 'ps']) expect(canOpenAtStart(t.nodes, id)).toBe(false);
    expect(canOpenAtStart(t.nodes, 'l')).toBe(true);
  });
});

describe('what can be kept in the list', () => {
  it('takes unnamed windows, open or saved; not named, archived or private ones', () => {
    const t = new TestTree();
    saved(t, 'w');
    saved(t, 'o', { chromeWindowId: 1 });
    saved(t, 'k', { keepInList: true });
    saved(t, 'n', { name: 'Trip' });
    saved(t, 'a', { archivedAt: 1 });
    saved(t, 'p', { listId: PRIVATE_LIST });
    t.separator('s');
    for (const id of ['w', 'o', 'k']) expect(canKeepInList(t.nodes, id)).toBe(true);
    for (const id of ['n', 'a', 'p', 's', 'w-tab', 'missing']) {
      expect(canKeepInList(t.nodes, id)).toBe(false);
    }
  });
});

describe('the empty start window', () => {
  const tree = 100;
  const win = (id: number, tabs: string[], extra: Partial<WindowAtStart> = {}) => ({
    id,
    type: 'normal',
    incognito: false,
    tabs,
    ...extra,
  });
  const treeWindow = win(tree, ['chrome-extension://x/tree.html'], { type: 'popup' });
  /** The same windows at the start and now. */
  const settled = (windows: WindowAtStart[], ours: Set<number>) =>
    emptyStartWindow(windows, windows, ours);

  it('is the one normal window with only the new tab, once the tree window is open', () => {
    expect(settled([treeWindow, win(1, ['chrome://newtab/'])], new Set([tree]))).toBe(1);
    // The tree window opened after the start's reading.
    expect(
      emptyStartWindow(
        [win(1, ['chrome://newtab/'])],
        [win(1, ['chrome://newtab/']), treeWindow],
        new Set([tree]),
      ),
    ).toBe(1);
  });

  it("takes Firefox's new tab and home page", () => {
    for (const url of ['about:newtab', 'about:home']) {
      expect(settled([treeWindow, win(1, [url])], new Set([tree]))).toBe(1);
    }
  });

  it('closes nothing while no window of Tab-Bat is open: it would be the last window', () => {
    expect(settled([win(1, ['chrome://newtab/'])], new Set())).toBeUndefined();
    expect(settled([win(1, ['chrome://newtab/'])], new Set([tree]))).toBeUndefined();
  });

  it('counts the windows Tab-Bat opened at start as its own', () => {
    const atStart = [win(1, ['chrome://newtab/'])];
    const now = [win(1, ['chrome://newtab/']), win(5, ['https://a.example/'])];
    expect(emptyStartWindow(atStart, now, new Set([5]))).toBe(1);
  });

  it('closes as soon as one window of its own is open, while others still open', () => {
    // 5 is open, 6 is still opening (its id not known yet), the tree window not there yet.
    const atStart = [win(1, ['chrome://newtab/'])];
    const now = [win(1, ['chrome://newtab/']), win(5, ['https://a/']), win(6, [''])];
    expect(emptyStartWindow(atStart, now, new Set([5]))).toBe(1);
  });

  it('closes nothing when there was another window at the start, as with "continue where you left off"', () => {
    const windows = [treeWindow, win(1, ['chrome://newtab/']), win(2, ['https://a.example/'])];
    expect(settled(windows, new Set([tree]))).toBeUndefined();
    const two = [treeWindow, win(1, ['chrome://newtab/']), win(2, ['chrome://newtab/'])];
    expect(settled(two, new Set([tree]))).toBeUndefined();
  });

  it('closes no window that is gone or no longer empty: the user may have started typing', () => {
    const atStart = [treeWindow, win(1, ['chrome://newtab/'])];
    expect(emptyStartWindow(atStart, [treeWindow], new Set([tree]))).toBeUndefined();
    expect(
      emptyStartWindow(atStart, [treeWindow, win(1, ['https://typed.example/'])], new Set([tree])),
    ).toBeUndefined();
  });

  it('closes no window with more than the new tab, or with another page', () => {
    const cases = [
      ['chrome://newtab/', 'https://a.example/'],
      ['chrome://newtab/', 'chrome://newtab/'],
      ['https://a.example/'],
      ['about:blank'],
      [''],
      [],
    ];
    for (const tabs of cases) {
      expect(settled([treeWindow, win(1, tabs)], new Set([tree]))).toBeUndefined();
    }
  });

  it('closes no private window and no popup', () => {
    for (const extra of [{ incognito: true }, { type: 'popup' }, { type: undefined }]) {
      expect(
        settled([treeWindow, win(1, ['chrome://newtab/'], extra)], new Set([tree])),
      ).toBeUndefined();
    }
  });
});

describe('windows kept in the list', () => {
  const window = (extra: Partial<WindowNode> = {}): WindowNode => ({
    id: 'w',
    type: 'window',
    parentId: ROOT_ID,
    children: [],
    chromeWindowId: null,
    createdAt: 0,
    ...extra,
  });

  it('count as named; the mark only on unnamed ones outside the archive', () => {
    expect(countsAsNamed(window())).toBe(false);
    expect(countsAsNamed(window({ name: 'Trip' }))).toBe(true);
    expect(countsAsNamed(window({ keepInList: true }))).toBe(true);
    expect(countsAsNamed(window({ keepInList: true, archivedAt: 1 }))).toBe(false);
    expect(isKeptUnnamed(window({ keepInList: true }))).toBe(true);
    expect(isKeptUnnamed(window({ keepInList: true, name: 'Trip' }))).toBe(false);
    expect(isKeptUnnamed(window({ keepInList: true, archivedAt: 1 }))).toBe(false);
    expect(isKeptUnnamed(window())).toBe(false);
    expect(isKeptUnnamed(window({ keepInList: true, listId: PRIVATE_LIST }))).toBe(false);
  });
});
