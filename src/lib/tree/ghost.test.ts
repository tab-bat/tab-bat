import { describe, expect, it } from 'vitest';
import { SHARED_FIELDS } from '../shared/crdt';
import { ghostClosing, ghostPrint, isGhost, KEPT_FROM_ARCHIVE } from './ghost';
import { listPrivacy } from './private-list';
import { TreeSync, type BrowserTab, type BrowserWindow, type SyncOptions } from './sync';
import { listId } from './test-tree';
import { Tree } from './tree';
import { DEVICE_FIELDS, ROOT_ID, type NodeId, type TabNode, type WindowNode } from './types';

let idCounter = 0;

function tab(id: number, windowId: number, url = `https://example.com/${id}`): BrowserTab {
  return { id, windowId, url, title: `Tab ${id}`, pinned: false, active: false };
}

function win(id: number, tabIds: number[]): BrowserWindow {
  return { id, tabs: tabIds.map((tabId) => tab(tabId, id)) };
}

function setup(options: SyncOptions = {}, tree = Tree.empty()) {
  const clock = { now: 1000 };
  const sync = new TreeSync(tree, {
    newId: () => `g${++idCounter}`,
    now: () => clock.now,
    ...options,
  });
  return { sync, clock };
}

const get = (sync: TreeSync) => (id: NodeId) => sync.tree.get(id);
const windowNode = (sync: TreeSync, id: NodeId) => sync.tree.require(id) as WindowNode;
const tabsOf = (sync: TreeSync, id: NodeId) =>
  sync.tree.descendantsOf(id).filter((n): n is TabNode => n.type === 'tab');

/**
 * A window with tabs 10, 11, 12 closed into the archive at time 1000, then (at 2000) its tab
 * 11 opened from there in browser window 5 as tab 50, as `restore` does.
 */
function ghost(options: SyncOptions = {}) {
  const { sync, clock } = setup(options);
  sync.syncWindow(win(1, [10, 11, 12]));
  const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
  sync.windowRemoved(1);
  sync.finishPendingClosings();
  expect(windowNode(sync, windowId).archivedAt).toBe(1000);
  clock.now = 2000;
  const entry = tabsOf(sync, windowId)[1]!;
  const plan = sync.restorePlan(entry.id);
  expect(plan).toMatchObject({ kind: 'window', windowNodeId: windowId });
  sync.linkWindow(windowId, 5, { fromArchive: true });
  sync.expectTab(entry.id);
  sync.syncWindow({ id: 5, tabs: [tab(50, 5, entry.url)] });
  return { sync, clock, windowId, entry };
}

/** The browser closes window 5 with its last tab, and the grace period passes. */
function closeWindow(sync: TreeSync, tabIds: number[] = [50], windowId = 5) {
  for (const id of tabIds) sync.tabRemoved(id, { isWindowClosing: true });
  sync.windowRemoved(windowId);
  sync.finishPendingClosings();
}

describe('the ghost window', () => {
  it('opened from the archive, it is a ghost; closing its tab sends it back whole, on top', () => {
    const { sync, clock, windowId, entry } = ghost();
    expect(sync.tree.require(entry.id)).toMatchObject({ chromeTabId: 50 });
    expect(windowNode(sync, windowId).archivedAt).toBeUndefined();
    expect(sync.isGhost(windowId)).toBe(true);

    clock.now = 3000;
    closeWindow(sync);

    const back = windowNode(sync, windowId);
    expect(back.archivedAt).toBe(3000);
    expect(back.chromeWindowId).toBeNull();
    expect(back.fromArchive).toBeUndefined();
    // Every entry is still there, the one just closed too, as a saved entry.
    expect(tabsOf(sync, windowId).map((t) => [t.url, t.chromeTabId])).toEqual([
      ['https://example.com/10', null],
      ['https://example.com/11', null],
      ['https://example.com/12', null],
    ]);
    expect(sync.tree.childrenOf(ROOT_ID)).toHaveLength(1);
  });

  it('a tab of a ghost closed while others stay open is kept as a saved entry', () => {
    const { sync, windowId } = ghost();
    const other = tabsOf(sync, windowId)[2]!;
    sync.expectTab(other.id);
    sync.syncWindow({
      id: 5,
      tabs: [tab(50, 5, tabsOf(sync, windowId)[1]!.url), tab(51, 5, other.url)],
    });
    expect(sync.isGhost(windowId)).toBe(true);

    sync.tabRemoved(51);
    expect(sync.tree.require(other.id)).toMatchObject({ chromeTabId: null });
    expect(sync.isGhost(windowId)).toBe(true);

    closeWindow(sync);
    expect(windowNode(sync, windowId).archivedAt).toBeDefined();
    expect(tabsOf(sync, windowId)).toHaveLength(3);
  });

  it('“Close and keep” in Tab-Bat keeps it: a normal saved window, whole, not archived', () => {
    const { sync, windowId } = ghost();
    sync.saveWindow(windowId);
    const node = windowNode(sync, windowId);
    expect(node).toMatchObject({ archivedAt: undefined, chromeWindowId: null });
    expect(node.fromArchive).toBeUndefined();
    expect(tabsOf(sync, windowId).map((t) => t.chromeTabId)).toEqual([null, null, null]);
    // Nothing comes back into the archive later either (a start, waking).
    sync.reconcile([]);
    expect(windowNode(sync, windowId).archivedAt).toBeUndefined();
  });

  it('worked through tab by tab, it is no ghost: a closed tab is done and goes', () => {
    const { sync, windowId } = ghost();
    sync.tree.update<WindowNode>(windowId, { nextOnClose: 'random' });
    expect(sync.isGhost(windowId)).toBe(false);
    // Taken back (undo, or the mark switched off), it is one again.
    sync.tree.update<WindowNode>(windowId, { nextOnClose: undefined });
    expect(sync.isGhost(windowId)).toBe(true);

    sync.tree.update<WindowNode>(windowId, { nextOnClose: 'order' });
    const other = tabsOf(sync, windowId)[2]!;
    sync.expectTab(other.id);
    sync.syncWindow({
      id: 5,
      tabs: [tab(50, 5, tabsOf(sync, windowId)[1]!.url), tab(51, 5, other.url)],
    });
    sync.tabRemoved(51);
    // Gone, as in any window worked through tab by tab; never picked again.
    expect(sync.tree.get(other.id)).toBeUndefined();
    expect(tabsOf(sync, windowId)).toHaveLength(2);
    // Closed, the usual rules apply: the open tab goes to the archive as its own window, the
    // saved one stays in the window in the list. Nothing is lost.
    closeWindow(sync);
    expect(windowNode(sync, windowId).archivedAt).toBeUndefined();
    expect(tabsOf(sync, windowId).map((t) => t.url)).toEqual(['https://example.com/10']);
    const archived = sync.tree
      .childrenOf(ROOT_ID)
      .find((n) => n.type === 'window' && n.archivedAt !== undefined)!;
    expect(tabsOf(sync, archived.id).map((t) => t.url)).toEqual(['https://example.com/11']);
  });

  it('“Close and keep” on a tab of it keeps it whole when it closes next', () => {
    const { sync, windowId } = ghost();
    sync.saveTab(tabsOf(sync, windowId)[1]!.id);
    expect(sync.isGhost(windowId)).toBe(false);
    closeWindow(sync, []);
    expect(windowNode(sync, windowId).archivedAt).toBeUndefined();
    expect(tabsOf(sync, windowId)).toHaveLength(3);
    // For this closing only: then a saved window like any other.
    expect(windowNode(sync, windowId).keepInList).toBeUndefined();
    expect(windowNode(sync, windowId).fromArchive).toBeUndefined();
  });

  it('“Close and keep” on a group of it keeps it whole when it closes next', () => {
    const { sync, clock } = setup();
    const grouped = (id: number, windowId: number, url?: string) => ({
      ...tab(id, windowId, url),
      groupId: 7,
    });
    const blue = { id: 7, title: 'G', color: 'blue' as const, collapsed: false };
    sync.syncWindow({ id: 1, tabs: [grouped(10, 1), grouped(11, 1), tab(12, 1)], groups: [blue] });
    const windowId = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    clock.now = 2000;
    // Its group opened from the archive: the window holds just what it held there.
    const [first, second] = tabsOf(sync, windowId);
    sync.linkWindow(windowId, 5, { fromArchive: true });
    sync.expectTab(first!.id);
    sync.expectTab(second!.id);
    sync.syncWindow({
      id: 5,
      tabs: [grouped(50, 5, first!.url), grouped(51, 5, second!.url)],
      groups: [blue],
    });
    expect(sync.isGhost(windowId)).toBe(true);
    const groupId = sync.tree.childrenOf(windowId).find((n) => n.type === 'group')!.id;

    expect(sync.saveGroup(groupId)).toEqual([50, 51]);
    expect(sync.isGhost(windowId)).toBe(false);
    closeWindow(sync, []);
    expect(windowNode(sync, windowId).archivedAt).toBeUndefined();
    expect(tabsOf(sync, windowId)).toHaveLength(3);
  });

  it('“Close and keep” on a tab of a window that is no longer one from the archive marks nothing', () => {
    const { sync, windowId } = ghost();
    sync.syncWindow({
      id: 5,
      tabs: [tab(50, 5, 'https://example.com/11'), tab(52, 5, 'https://example.com/new')],
    });
    const print = windowNode(sync, windowId).fromArchive;
    sync.saveTab(tabsOf(sync, windowId)[1]!.id);
    expect(windowNode(sync, windowId).fromArchive).toBe(print);
  });

  it('“Keep in the list” holds for good: opened again and closed, it stays whole again', () => {
    const { sync, windowId } = ghost();
    sync.keepFromArchive([windowId]);
    expect(windowNode(sync, windowId)).toMatchObject({ keepInList: true, fromArchive: undefined });
    closeWindow(sync);
    for (const [windowNumber, tabId] of [
      [6, 60],
      [7, 70],
    ] as const) {
      const entry = tabsOf(sync, windowId)[0]!;
      sync.linkWindow(windowId, windowNumber, { fromArchive: true });
      sync.expectTab(entry.id);
      sync.syncWindow({ id: windowNumber, tabs: [tab(tabId, windowNumber, entry.url)] });
      expect(sync.isGhost(windowId)).toBe(false);
      closeWindow(sync, [tabId], windowNumber);
      expect(windowNode(sync, windowId)).toMatchObject({
        archivedAt: undefined,
        chromeWindowId: null,
      });
      expect(tabsOf(sync, windowId)).toHaveLength(3);
      expect(sync.tree.childrenOf(ROOT_ID)).toHaveLength(1);
    }
  });

  it('kept for good on another device while it is open from the archive here: stays in the list', () => {
    const { sync, windowId } = ghost();
    sync.tree.update<WindowNode>(windowId, { keepInList: true });
    expect(sync.isGhost(windowId)).toBe(false);
    closeWindow(sync);
    expect(windowNode(sync, windowId)).toMatchObject({ archivedAt: undefined, keepInList: true });
    expect(tabsOf(sync, windowId)).toHaveLength(3);
  });

  it('kept with “Keep in the list” of an older version: whole when it closes next, also after a move', () => {
    const { sync, windowId } = ghost();
    sync.tree.update<WindowNode>(windowId, { fromArchive: KEPT_FROM_ARCHIVE });
    expect(sync.isGhost(windowId)).toBe(false);
    sync.syncWindow(win(7, [70]));
    const other = sync.tree.childrenOf(ROOT_ID).find((n) => n.id !== windowId)!;
    sync.move(windowId, other.id, 'after');

    closeWindow(sync);

    const node = windowNode(sync, windowId);
    expect(node.archivedAt).toBeUndefined();
    expect(node.fromArchive).toBeUndefined();
    // Every tab stays in it, the one that was open too; nothing goes to the archive.
    expect(tabsOf(sync, windowId).map((t) => [t.url, t.chromeTabId])).toEqual([
      ['https://example.com/10', null],
      ['https://example.com/11', null],
      ['https://example.com/12', null],
    ]);
    expect(
      (sync.tree.childrenOf(ROOT_ID) as WindowNode[]).filter((n) => n.archivedAt !== undefined),
    ).toEqual([]);
  });

  it('kept, and not restored after a restart: stays whole as a saved window', () => {
    const { sync, windowId } = ghost();
    sync.keepFromArchive([windowId]);
    sync.tabRemoved(50, { isWindowClosing: true });
    sync.windowRemoved(5);
    const { sync: next } = setup({}, sync.tree);
    next.reconcile([win(9, [90])], { newSession: true });
    const node = windowNode(next, windowId);
    expect(node).toMatchObject({ archivedAt: undefined, chromeWindowId: null });
    expect(node.fromArchive).toBeUndefined();
    expect(tabsOf(next, windowId)).toHaveLength(3);
  });

  it('another tab makes it a normal window, and closing keeps the saved entries as before', () => {
    const { sync, windowId } = ghost();
    sync.syncWindow({
      id: 5,
      tabs: [tab(50, 5, 'https://example.com/11'), tab(52, 5, 'https://example.com/new')],
    });
    expect(sync.isGhost(windowId)).toBe(false);

    closeWindow(sync, [50, 52]);

    // The usual rules: the saved entries stay in a saved window, the open tabs go to the
    // archive as a window of their own.
    const node = windowNode(sync, windowId);
    expect(node.archivedAt).toBeUndefined();
    expect(node.fromArchive).toBeUndefined();
    expect(tabsOf(sync, windowId).map((t) => t.url)).toEqual([
      'https://example.com/10',
      'https://example.com/12',
    ]);
    const archived = sync.tree.childrenOf(ROOT_ID).filter((n) => n.id !== windowId) as WindowNode[];
    expect(archived).toHaveLength(1);
    expect(archived[0]!.archivedAt).toBeDefined();
  });

  it('what counts is how it is now: a tab opened and closed again leaves it a ghost', () => {
    const { sync, windowId } = ghost();
    sync.syncWindow({
      id: 5,
      tabs: [tab(50, 5, 'https://example.com/11'), tab(52, 5, 'https://example.com/new')],
    });
    expect(sync.isGhost(windowId)).toBe(false);
    sync.tabRemoved(52);
    expect(sync.isGhost(windowId)).toBe(true);
  });

  it('another page in its tab, or a tab moved within it, leaves it a ghost', () => {
    const { sync, windowId, entry } = ghost();
    sync.tabUpdated({ ...tab(50, 5, 'https://example.com/elsewhere') });
    expect(sync.tree.require(entry.id)).toMatchObject({ url: 'https://example.com/elsewhere' });
    expect(sync.isGhost(windowId)).toBe(true);
    const [first, , third] = tabsOf(sync, windowId);
    sync.move(third!.id, first!.id, 'before');
    expect(sync.isGhost(windowId)).toBe(true);
  });

  it.each([
    ['a name', (sync: TreeSync, id: NodeId) => sync.rename(id, 'Trip')],
    ['a star', (sync: TreeSync, id: NodeId) => sync.setFavorite([id], true)],
    ['one by one only', (sync: TreeSync, id: NodeId) => sync.setLocked([id], true)],
    [
      'a note on a tab',
      (sync: TreeSync, id: NodeId) => sync.rename(tabsOf(sync, id)[0]!.id, 'read this'),
    ],
    [
      'a star on a tab',
      (sync: TreeSync, id: NodeId) => sync.setFavorite([tabsOf(sync, id)[0]!.id], true),
    ],
    [
      'a note inside',
      (sync: TreeSync, id: NodeId) =>
        sync.insertNode({ id: 'note1', type: 'note', text: 'hm' }, id),
    ],
    ['Keep', (sync: TreeSync, id: NodeId) => sync.keepFromArchive([id])],
    [
      'a move in the list',
      (sync: TreeSync, id: NodeId) => {
        sync.syncWindow(win(7, [70]));
        const other = sync.tree.childrenOf(ROOT_ID).find((n) => n.id !== id)!;
        sync.move(id, other.id, 'after');
      },
    ],
  ])('%s makes it a normal window that stays when closed', (_, change) => {
    const { sync, windowId } = ghost();
    change(sync, windowId);
    expect(sync.isGhost(windowId)).toBe(false);

    closeWindow(sync);

    const node = windowNode(sync, windowId);
    expect(node.archivedAt).toBeUndefined();
    expect(node.fromArchive).toBeUndefined();
    expect(tabsOf(sync, windowId).map((t) => t.url)).toContain('https://example.com/10');
  });

  it('a move to another list makes it a normal window (its print holds the list)', () => {
    const { sync, windowId } = ghost();
    const before = ghostPrint(get(sync), windowId);
    sync.tree.update<WindowNode>(windowId, { listId: listId('work') });
    expect(ghostPrint(get(sync), windowId)).not.toBe(before);
    expect(sync.isGhost(windowId)).toBe(false);
  });

  it('a change that comes from another device counts like one made here', () => {
    // Sync applies the shared fields of a node; a name from there is a name here.
    const { sync, windowId } = ghost();
    sync.tree.update<WindowNode>(windowId, { name: 'From the laptop' });
    expect(sync.isGhost(windowId)).toBe(false);
  });

  it('is of this device only: never synced, backed up or imported', () => {
    expect(DEVICE_FIELDS).toContain('fromArchive');
    expect(SHARED_FIELDS.window).not.toContain('fromArchive');
  });

  it('undo of a change makes it a ghost again; undo of Keep too', () => {
    const { sync, windowId } = ghost();
    sync.tree.takeChanges();
    sync.rename(windowId, 'Trip');
    const renamed = sync.tree.takeChanges();
    expect(sync.isGhost(windowId)).toBe(false);
    sync.undo(renamed.previous);
    expect(sync.isGhost(windowId)).toBe(true);

    sync.tree.takeChanges();
    sync.keepFromArchive([windowId]);
    const kept = sync.tree.takeChanges();
    expect(sync.isGhost(windowId)).toBe(false);
    sync.undo(kept.previous);
    expect(sync.isGhost(windowId)).toBe(true);
    expect(windowNode(sync, windowId).keepInList).toBeUndefined();
  });

  it('undo of its going back to the archive brings it back as a saved window', () => {
    const { sync, windowId } = ghost();
    sync.tree.takeChanges();
    closeWindow(sync);
    const closed = sync.tree.takeChanges();
    sync.undo(closed.previous);
    const node = windowNode(sync, windowId);
    expect(node.archivedAt).toBeUndefined();
    expect(tabsOf(sync, windowId)).toHaveLength(3);
  });

  it('a restart in between: the restored window is still a ghost, and goes back when closed', () => {
    const { sync, windowId } = ghost();
    // The browser shuts down: the window is marked, the grace period never ends.
    sync.tabRemoved(50, { isWindowClosing: true });
    sync.windowRemoved(5);

    const { sync: next, clock } = setup({}, sync.tree);
    next.reconcile([{ id: 8, tabs: [tab(80, 8, 'https://example.com/11')] }], { newSession: true });
    expect(windowNode(next, windowId).chromeWindowId).toBe(8);
    expect(next.isGhost(windowId)).toBe(true);

    clock.now = 4000;
    closeWindow(next, [80], 8);
    expect(windowNode(next, windowId).archivedAt).toBe(4000);
  });

  it('a restart in between without the window restored: back to the archive at the start', () => {
    const { sync, windowId } = ghost();
    sync.tabRemoved(50, { isWindowClosing: true });
    sync.windowRemoved(5);

    const { sync: next, clock } = setup({}, sync.tree);
    clock.now = 5000;
    next.reconcile([win(9, [90])], { newSession: true });

    const node = windowNode(next, windowId);
    expect(node).toMatchObject({ archivedAt: 5000, chromeWindowId: null });
    expect(node.fromArchive).toBeUndefined();
    expect(tabsOf(next, windowId)).toHaveLength(3);
  });

  it('waking with its browser window gone: back to the archive', () => {
    const { sync, windowId } = ghost();
    sync.dropStaleLinks([]);
    expect(windowNode(sync, windowId).archivedAt).toBe(2000);
  });

  it('goes to the top of the archive; retention takes the oldest others, not it', () => {
    const { sync, clock, windowId } = ghost({ archiveSize: 2 });
    // While it is out, two other windows are closed into the archive.
    for (const [w, t, at] of [
      [2, 20, 2100],
      [3, 30, 2200],
    ] as const) {
      sync.syncWindow(win(w, [t]));
      clock.now = at;
      sync.windowRemoved(w);
      sync.finishPendingClosings();
    }
    clock.now = 3000;
    closeWindow(sync);

    const archived = sync.tree.childrenOf(ROOT_ID) as WindowNode[];
    expect(archived.map((n) => n.archivedAt).sort()).toEqual([2200, 3000]);
    expect(windowNode(sync, windowId).archivedAt).toBe(3000);
  });

  it('with the archive set to none meanwhile, it stays whole as a saved window', () => {
    const { sync, windowId } = ghost();
    sync.setArchiveSize(0);
    closeWindow(sync);
    const node = windowNode(sync, windowId);
    expect(node.archivedAt).toBeUndefined();
    expect(node.fromArchive).toBeUndefined();
    expect(tabsOf(sync, windowId).map((t) => t.chromeTabId)).toEqual([null, null, null]);
  });

  it('in a list kept private, it goes back into that list’s own archive', () => {
    const diary = listId('diary');
    const { sync, windowId } = ghost({
      privacy: listPrivacy(() => [{ id: diary, name: 'Diary', private: true }]),
      listForNewWindow: () => diary,
      activeLists: () => [diary],
    });
    expect(windowNode(sync, windowId).listId).toBe(diary);
    expect(sync.isGhost(windowId)).toBe(true);
    closeWindow(sync);
    expect(windowNode(sync, windowId)).toMatchObject({ listId: diary, archivedAt: 2000 });
  });

  it('a window opened from the list (not the archive), or matched at a restart, is no ghost', () => {
    const { sync } = setup();
    sync.syncWindow(win(1, [10]));
    const id = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    sync.rename(id, 'Saved');
    sync.windowRemoved(1);
    sync.finishPendingClosings();
    sync.rename(id, '');
    sync.linkWindow(id, 2, { fromArchive: true });
    expect(windowNode(sync, id).fromArchive).toBeUndefined();
    expect(sync.isGhost(id)).toBe(false);
  });
});

describe('undo of a step that closed a window from the archive', () => {
  /** A ghost, and two older windows in an archive that holds two. */
  function full() {
    const g = ghost({ archiveSize: 2 });
    for (const [w, t, at] of [
      [2, 20, 2100],
      [3, 30, 2200],
    ] as const) {
      g.sync.syncWindow(win(w, [t]));
      g.clock.now = at;
      g.sync.windowRemoved(w);
      g.sync.finishPendingClosings();
    }
    g.clock.now = 3000;
    const older = (g.sync.tree.childrenOf(ROOT_ID) as WindowNode[])
      .filter((n) => n.archivedAt !== undefined)
      .map((n) => n.id);
    expect(older).toHaveLength(2);
    g.sync.tree.takeChanges();
    return { ...g, older };
  }

  it.each([
    ['“Close and keep”', (sync: TreeSync, id: NodeId) => sync.saveWindow(id)],
    [
      'the close of a move between private and normal windows',
      (sync: TreeSync, id: NodeId) => {
        sync.saveWindow(id);
        sync.tree.update<WindowNode>(id, { listId: listId('vault') });
      },
    ],
    ['deleting it while open', (sync: TreeSync, id: NodeId) => sync.deleteNode(id)],
  ])('%s: the window comes back saved, nothing in the archive is deleted', (_, step) => {
    const { sync, windowId, older } = full();
    step(sync, windowId);
    const { previous, lists } = sync.tree.takeChanges();
    // The browser window is gone by now; undo and the reconcile after it, as `takeBack` does
    // (with the lists, so that the move goes back to its list).
    sync.undo(previous, lists);
    sync.reconcile([]);

    for (const id of older)
      expect(sync.tree.get(id)).toMatchObject({ archivedAt: expect.any(Number) });
    const node = windowNode(sync, windowId);
    expect(node.archivedAt).toBeUndefined();
    expect(node.fromArchive).toBeUndefined();
    expect(tabsOf(sync, windowId)).toHaveLength(3);
  });
});

describe('ghostClosing', () => {
  it('only for a ghost with entries: back to the archive, or kept with an archive of none', () => {
    const { sync, windowId } = ghost();
    expect(ghostClosing(get(sync), windowId, 20)).toBe('archive');
    expect(ghostClosing(get(sync), windowId, -1)).toBe('archive');
    expect(ghostClosing(get(sync), windowId, 0)).toBe('keep');
    sync.tree.update<WindowNode>(windowId, { fromArchive: KEPT_FROM_ARCHIVE });
    expect(ghostClosing(get(sync), windowId, 20)).toBe('keep');
    sync.tree.update<WindowNode>(windowId, { fromArchive: undefined });
    expect(ghostClosing(get(sync), windowId, 20)).toBeUndefined();
    expect(ghostClosing(get(sync), 'missing', 20)).toBeUndefined();
    expect(isGhost(get(sync), 'missing')).toBe(false);
  });
});
