/**
 * A window taken back from the archive, by hand or by dragging it out, and what dragging into the
 * archive may do: the rules, the tree, and a second device with the same list.
 */
import { describe, expect, it } from 'vitest';
import { archiveDrop, closedToWindows } from './archive-drop';
import { rowPlaces, takesDrop } from './drop-place';
import { dropTargetFor } from './drop-target';
import { canMove } from './rules';
import { TreeSync, type BrowserTab, type SyncOptions } from './sync';
import { foldedAway } from './navigation';
import { KEPT_FROM_ARCHIVE } from './ghost';
import { TestTree, listId } from './test-tree';
import { Tree } from './tree';
import { ROOT_ID, type ListId, type NodeId, type WindowNode } from './types';

function setup(options: SyncOptions = {}) {
  const clock = { now: 1000 };
  let ids = 0;
  const sync = new TreeSync(Tree.empty(), {
    newId: () => `g${++ids}`,
    now: () => clock.now,
    ...options,
  });
  return { sync, clock };
}

const tab = (id: number, windowId: number): BrowserTab => ({
  id,
  windowId,
  url: `https://example.com/${id}`,
  title: `Tab ${id}`,
  pinned: false,
  active: false,
});

/** A browser window with two tabs (ids `n` 1 and `n` 2), as an entry. */
function open(sync: TreeSync, n: number): NodeId {
  sync.syncWindow({ id: n, tabs: [tab(n * 10 + 1, n), tab(n * 10 + 2, n)] });
  return (sync.tree.childrenOf(ROOT_ID) as WindowNode[]).find((w) => w.chromeWindowId === n)!.id;
}

const windowOf = (sync: TreeSync, id: NodeId) => sync.tree.get(id) as WindowNode;

/** Closes a window in the browser and lets the grace period pass. */
function closeInBrowser(sync: TreeSync, n: number) {
  for (const id of [n * 10 + 1, n * 10 + 2]) sync.tabRemoved(id, { isWindowClosing: true });
  sync.windowRemoved(n);
  sync.finishPendingClosings();
}

/** Opens a saved or archived window in browser window `n`, with both its tabs. */
function openAgain(sync: TreeSync, id: NodeId, n: number) {
  const tabs = sync.tree.childrenOf(id).map((entry) => entry.id);
  sync.linkWindow(id, n);
  tabs.forEach((tabId, i) => sync.linkTab(tabId, { ...tab(n * 10 + 1 + i, n) }));
}

describe('dragging a window out of and into the archive', () => {
  it('out: it lands where it is dropped, and is in the list', () => {
    const { sync } = setup();
    const [a, b, c] = [open(sync, 1), open(sync, 2), open(sync, 3)];
    sync.moveToArchive([c]);
    expect(dropTargetFor(sync.tree.map, [c], a, 0.9)).toEqual({ id: a, position: 'after' });
    sync.move(c, a, 'after');
    expect(sync.tree.root.children).toEqual([a, c, b]);
    expect(windowOf(sync, c).archivedAt).toBeUndefined();
  });

  it('in: a place between its windows is none in the order of the list', () => {
    const { sync } = setup();
    const [a, b] = [open(sync, 1), open(sync, 2)];
    sync.moveToArchive([b]);
    for (const ratio of [0.1, 0.5, 0.9]) {
      expect(dropTargetFor(sync.tree.map, [a], b, ratio)).toBeUndefined();
    }
    expect(sync.move(a, b, 'after')).toBeUndefined();
    expect(sync.tree.root.children).toEqual([a, b]);
  });
});

describe('taking windows back from the archive', () => {
  it('closed, with all in it, at its old place; only windows of the archive', () => {
    const { sync } = setup();
    const [a, b, c] = [open(sync, 1), open(sync, 2), open(sync, 3)];
    sync.moveToArchive([b]);
    expect(sync.takeFromArchive([b, b, a, 'gone'])).toEqual([b]);
    expect(sync.tree.root.children).toEqual([a, b, c]);
    expect(windowOf(sync, b)).toMatchObject({ chromeWindowId: null, keepInList: true });
    expect(windowOf(sync, b).archivedAt).toBeUndefined();
    expect(sync.tree.childrenOf(b)).toHaveLength(2);
    expect(windowOf(sync, a).keepInList).toBeUndefined();
  });

  it('opened and closed later, it stays, each time; never taken back, it goes there', () => {
    const { sync } = setup();
    const [back, plain] = [open(sync, 1), open(sync, 2)];
    sync.moveToArchive([back]);
    sync.takeFromArchive([back]);
    for (const n of [5, 6]) {
      openAgain(sync, back, n);
      closeInBrowser(sync, n);
      expect(windowOf(sync, back)).toMatchObject({ chromeWindowId: null });
      expect(windowOf(sync, back).archivedAt).toBeUndefined();
      expect(sync.tree.childrenOf(back)).toHaveLength(2);
    }
    closeInBrowser(sync, 2);
    expect(windowOf(sync, plain).archivedAt).toBe(1000);
  });

  it('in the archive again, the mark is gone: it counts and is deleted as any other', () => {
    const { sync, clock } = setup({ archiveSize: 1 });
    const [a, b] = [open(sync, 1), open(sync, 2)];
    sync.moveToArchive([a]);
    sync.takeFromArchive([a]);
    sync.moveToArchive([a]);
    expect(windowOf(sync, a).keepInList).toBeUndefined();
    clock.now += 1;
    sync.moveToArchive([b]);
    expect(sync.tree.get(a)).toBeUndefined();
  });

  it('a mark left in the archive by an older version does not outlive the opening from there', () => {
    const { sync } = setup();
    const id = open(sync, 1);
    sync.moveToArchive([id]);
    sync.tree.update<WindowNode>(id, { keepInList: true });
    openAgain(sync, id, 5);
    expect(windowOf(sync, id).keepInList).toBeUndefined();
    closeInBrowser(sync, 5);
    expect(windowOf(sync, id).archivedAt).toBe(1000);
  });

  it('emptied, it goes: the mark keeps a window with its tabs, not an empty one', () => {
    const { sync } = setup();
    const id = open(sync, 1);
    sync.moveToArchive([id]);
    sync.takeFromArchive([id]);
    openAgain(sync, id, 5);
    for (const entry of [...sync.tree.childrenOf(id)]) sync.tree.remove(entry.id);
    sync.windowRemoved(5);
    sync.finishPendingClosings();
    expect(sync.tree.get(id)).toBeUndefined();
  });

  it('a copy of it is kept too, beside it or in another list, as a copy keeps a name', () => {
    const { sync } = setup();
    const [id, other] = [open(sync, 1), open(sync, 2)];
    sync.moveToArchive([id]);
    sync.takeFromArchive([id]);
    for (const copy of [sync.copy(id, other, 'after'), sync.copyToList(id, listId('work'))]) {
      expect(sync.tree.childrenOf(copy!)).toHaveLength(2);
      expect(windowOf(sync, copy!).keepInList).toBe(true);
    }
    expect(windowOf(sync, id).keepInList).toBe(true);
  });

  it('merged, the window it goes into stays too, unless that one is in the archive', () => {
    const { sync } = setup();
    const [a, b, c] = [open(sync, 1), open(sync, 2), open(sync, 3)];
    sync.moveToArchive([a, b, c]);
    sync.takeFromArchive([a]);
    sync.merge(a, b);
    expect(windowOf(sync, b).keepInList).toBeUndefined();
    sync.takeFromArchive([b]);
    sync.tree.update<WindowNode>(c, { archivedAt: undefined });
    sync.merge(b, c);
    expect(windowOf(sync, c).keepInList).toBe(true);
  });
});

describe('the switch "Keep in the list"', () => {
  it('on: an unnamed window, open or saved, stays whole when it closes', () => {
    const { sync } = setup();
    const [a, b] = [open(sync, 1), open(sync, 2)];
    closeInBrowser(sync, 2);
    sync.takeFromArchive([b]);
    sync.setKeptInList([b], false);
    expect(sync.setKeptInList([a, b, b, 'gone'], true)).toEqual([a, b]);
    expect(sync.setKeptInList([a], true)).toEqual([]);
    closeInBrowser(sync, 1);
    expect(windowOf(sync, a)).toMatchObject({ chromeWindowId: null, keepInList: true });
    expect(windowOf(sync, a).archivedAt).toBeUndefined();
    expect(sync.tree.childrenOf(a)).toHaveLength(2);
  });

  it('off: it goes to the archive again when it closes', () => {
    const { sync } = setup();
    const id = open(sync, 1);
    sync.setKeptInList([id], true);
    expect(sync.setKeptInList([id], false)).toEqual([id]);
    expect(windowOf(sync, id).keepInList).toBeUndefined();
    expect(sync.setKeptInList([id], false)).toEqual([]);
    closeInBrowser(sync, 1);
    expect(windowOf(sync, id).archivedAt).toBe(1000);
  });

  it('emptied, a kept window goes when it closes; an empty named one stays', () => {
    const { sync } = setup();
    const [kept, named] = [open(sync, 1), open(sync, 2)];
    sync.setKeptInList([kept], true);
    sync.tree.update<WindowNode>(named, { name: 'Todo' });
    for (const id of [kept, named]) {
      for (const entry of [...sync.tree.childrenOf(id)]) sync.tree.remove(entry.id);
    }
    for (const n of [1, 2]) sync.windowRemoved(n);
    sync.finishPendingClosings();
    expect(sync.tree.get(kept)).toBeUndefined();
    expect(windowOf(sync, named)).toMatchObject({ name: 'Todo', chromeWindowId: null });
    expect(windowOf(sync, named).archivedAt).toBeUndefined();
  });

  it('leaves named windows and the archive alone', () => {
    const { sync } = setup();
    const [named, there] = [open(sync, 1), open(sync, 2)];
    sync.tree.update<WindowNode>(named, { name: 'Trip', keepInList: true });
    sync.moveToArchive([there]);
    expect(sync.setKeptInList([named, there], true)).toEqual([]);
    expect(sync.setKeptInList([named, there], false)).toEqual([]);
    expect(windowOf(sync, named).keepInList).toBe(true);
    expect(windowOf(sync, there).keepInList).toBeUndefined();
  });

  it('takes on only where the menu offers it: no named window that is no ghost any more', () => {
    const { sync } = setup();
    const id = open(sync, 1);
    sync.tree.update<WindowNode>(id, { name: 'Trip', fromArchive: KEPT_FROM_ARCHIVE });
    expect(sync.isGhost(id)).toBe(false);
    expect(sync.setKeptInList([id], true)).toEqual([]);
    expect(sync.keepFromArchive([id])).toBe(0);
    expect(windowOf(sync, id).keepInList).toBeUndefined();
  });

  it('on keeps a window opened from the archive, also a named one; off never makes one', () => {
    const { sync } = setup();
    const [ghost, named] = [open(sync, 1), open(sync, 2)];
    sync.tree.update<WindowNode>(named, { name: 'Trip' });
    sync.moveToArchive([ghost, named]);
    closeInBrowser(sync, 1);
    closeInBrowser(sync, 2);
    for (const [id, n] of [
      [ghost, 5],
      [named, 6],
    ] as const) {
      const tabs = sync.tree.childrenOf(id).map((entry) => entry.id);
      sync.linkWindow(id, n, { fromArchive: true });
      tabs.forEach((tabId, i) => sync.linkTab(tabId, { ...tab(n * 10 + 1 + i, n) }));
    }
    expect(sync.isGhost(ghost)).toBe(true);
    expect(sync.isGhost(named)).toBe(true);
    expect(sync.setKeptInList([named], true)).toEqual([named]);
    expect(windowOf(sync, named)).toMatchObject({ name: 'Trip', keepInList: true });
    // Off is for kept windows only: the one from the archive stays one.
    expect(sync.setKeptInList([ghost], false)).toEqual([]);
    expect(sync.isGhost(ghost)).toBe(true);
    expect(sync.setKeptInList([ghost], true)).toEqual([ghost]);
    expect(windowOf(sync, ghost)).toMatchObject({ keepInList: true });
    expect(windowOf(sync, ghost).fromArchive).toBeUndefined();
    // Kept on another device while it was out here: off makes it a normal window.
    sync.tree.update<WindowNode>(ghost, { fromArchive: 'print' });
    expect(sync.setKeptInList([ghost], false)).toEqual([ghost]);
    expect(windowOf(sync, ghost).fromArchive).toBeUndefined();
  });
});

describe('windows that come back out of sight', () => {
  it('says how many are in a collapsed section or list, and which if it is one', () => {
    const WORK = listId('work');
    const t = new TestTree();
    t.window('top', { archivedAt: 1 });
    t.separator('s', undefined, { text: 'Reading', collapsed: true });
    t.window('in1', { archivedAt: 1 });
    t.window('in2', { archivedAt: 1 });
    t.window('w', { listId: WORK, archivedAt: 1 });
    const folded = (ids: NodeId[], hidden?: ReadonlySet<ListId>) =>
      foldedAway(t.nodes, ids, hidden, () => 'Work');
    expect(folded(['top', 'w'])).toBeUndefined();
    expect(folded(['top', 'in1', 'in2'])).toEqual({ count: 2, name: 'Reading' });
    expect(folded(['w'], new Set([WORK]))).toEqual({ count: 1, name: 'Work' });
    expect(folded(['in1', 'w'], new Set([WORK]))).toEqual({ count: 2 });
  });
});

describe('what the archive does with dragged entries', () => {
  const WORK = listId('work');
  const sizes = (listOfIt: ListId) => (listOfIt === WORK ? 0 : 20);
  function tree() {
    const t = new TestTree();
    t.window('a');
    t.tab('a1', 'a');
    t.window('b');
    t.tab('b1', 'b');
    t.separator('s');
    t.window('off', { listId: WORK });
    t.tab('off1', 'off');
    t.window('old', { archivedAt: 5 });
    t.tab('old1', 'old');
    return t.nodes;
  }

  it('takes the windows that can go, whatever comes with them', () => {
    const nodes = tree();
    expect(archiveDrop(nodes, ['a', 'b'], sizes)).toEqual(['a', 'b']);
    expect(archiveDrop(nodes, ['a', 's', 'b1', 'off', 'old'], sizes)).toEqual(['a']);
    for (const none of ['off', 'old']) expect(archiveDrop(nodes, [none], sizes)).toEqual([]);
    expect(archiveDrop(nodes, ['a'], sizes, { copy: true })).toEqual([]);
    // No more than find room there.
    expect(archiveDrop(nodes, ['a', 'b'], () => 1)).toEqual(['a']);
  });

  it('leaves everything but windows to the rows', () => {
    const nodes = tree();
    for (const id of ['b1', 's']) expect(archiveDrop(nodes, [id], sizes)).toBeUndefined();
    expect(closedToWindows(nodes, ['b1'], 'old')).toBe(false);
    expect(dropTargetFor(nodes, ['b1'], 'old', 0.5)).toEqual({ id: 'old', position: 'inside' });
    expect(canMove(nodes, 'old1', 'a', 'inside')).toBe(true);
  });

  it('no row there is a place for a window, nor is one beside it for a section', () => {
    const nodes = tree();
    for (const row of ['old', 'old1']) {
      expect(closedToWindows(nodes, ['a'], row)).toBe(true);
      expect(takesDrop(nodes, ['a'], row)).toBe(false);
      expect(rowPlaces(nodes, ['a'], row)).toEqual(rowPlaces(nodes, [], row));
    }
    for (const position of ['before', 'after'] as const) {
      for (const id of ['a', 's']) expect(canMove(nodes, id, 'old', position)).toBe(false);
    }
    // "Merge" in the menu still goes into it.
    expect(canMove(nodes, 'a', 'old', 'inside')).toBe(true);
  });
});
