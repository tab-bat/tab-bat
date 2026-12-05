import { describe, expect, it } from 'vitest';
import {
  canOpenAtStart,
  emptyStartWindow,
  linkedToEmptyWindow,
  markedAtStart,
  windowsToOpenAtStart,
  type WindowAtStart,
} from './start-windows';
import { listId, TestTree } from './test-tree';
import { PRIVATE_LIST, ROOT_ID } from './types';

/** A saved window with one tab. */
function saved(t: TestTree, id: string, extra: Parameters<TestTree['window']>[1] = {}) {
  const w = t.window(id, extra);
  t.tab(`${id}-tab`, id);
  return w;
}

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

  it('refuses archived and one-by-one windows and the private windows', () => {
    const t = new TestTree();
    saved(t, 'a', { archivedAt: 1 });
    saved(t, 'l', { locked: true });
    saved(t, 'p', { listId: PRIVATE_LIST });
    t.separator('ps', ROOT_ID, { listId: PRIVATE_LIST });
    for (const id of ['a', 'l', 'p', 'ps']) expect(canOpenAtStart(t.nodes, id)).toBe(false);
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
