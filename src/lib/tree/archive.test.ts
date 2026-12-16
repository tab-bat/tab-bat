/** "Move to the archive" by hand: what can go there, what finds room, and what stays with it. */
import { describe, expect, it } from 'vitest';
import { archiveSurplus, canArchive, intoArchive } from './archive';
import { TreeSync, type BrowserTab, type SyncOptions } from './sync';
import { listId, TestTree } from './test-tree';
import { Tree } from './tree';
import {
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type WindowNode,
} from './types';

const WORK = listId('work');

describe('canArchive', () => {
  const tree = new TestTree();
  const window = (id: string, extra: Partial<WindowNode> = {}) => {
    tree.window(id, extra);
    tree.tab(`${id}-1`, id);
  };
  window('saved');
  window('open', { chromeWindowId: 1 });
  window('named', { name: 'Trip', favoriteAt: 1, locked: true });
  window('there', { archivedAt: 1 });
  window('private', { chromeWindowId: 2, listId: PRIVATE_LIST });
  window('none', { listId: WORK });
  tree.window('empty', { name: 'Later' });
  tree.separator('section');
  const can = (id: NodeId) =>
    canArchive(
      (n) => tree.nodes.get(n),
      id,
      (list) => (list === WORK ? 0 : 20),
    );

  it.each(['saved', 'open', 'named'])('a %s window can go there', (id) => {
    expect(can(id)).toBe(true);
  });

  it.each([
    ['a window that is there', 'there'],
    ['a private window', 'private'],
    ['a window of a list without an archive, which would delete it', 'none'],
    ['an empty window, which would not stay there', 'empty'],
    ['a section', 'section'],
    ['a tab', 'saved-1'],
    ['an entry that is gone', 'gone'],
  ])('not %s', (_, id) => {
    expect(can(id)).toBe(false);
  });
});

describe('intoArchive', () => {
  function windows(lists: Record<string, ListId | undefined>, named: string[] = []) {
    const tree = new TestTree();
    for (const [id, list] of Object.entries(lists)) {
      tree.window(id, {
        ...(list === undefined ? {} : { listId: list }),
        ...(named.includes(id) ? { name: id } : {}),
      });
      tree.tab(`${id}-1`, id);
    }
    return (id: NodeId) => tree.nodes.get(id);
  }

  it('more windows than the archive keeps: the last ones stay, per list; named ones do not count', () => {
    const get = windows({ a: undefined, n: undefined, b: undefined, c: undefined, w: WORK }, ['n']);
    const size = (list: ListId) => (list === WORK ? 1 : 2);
    expect(intoArchive(get, ['a', 'n', 'b', 'c', 'w'], size)).toEqual({
      go: ['a', 'n', 'b', 'w'],
      full: ['c'],
    });
    // Every closed window kept: all go. Named twice counts once.
    expect(intoArchive(get, ['a', 'a', 'b', 'c'], () => -1)).toEqual({
      go: ['a', 'b', 'c'],
      full: [],
    });
    expect(intoArchive(get, ['a', 'a', 'b'], () => 2).go).toEqual(['a', 'b']);
  });
});

describe('archiveSurplus', () => {
  it('a window just moved there never goes, also when others there are from the future', () => {
    const tree = new TestTree();
    for (const [id, archivedAt] of [
      ['here', 10],
      ['ahead', 99],
      ['further', 100],
    ] as const) {
      tree.window(id, { archivedAt });
      tree.tab(`${id}-1`, id);
    }
    const surplus = (first?: ReadonlySet<NodeId>) =>
      archiveSurplus(
        tree.nodes.values(),
        (id) => tree.nodes.get(id),
        () => 2,
        undefined,
        first,
      );
    expect(surplus()).toEqual(['here']);
    expect(surplus(new Set(['here']))).toEqual(['ahead']);
  });
});

// --- In the tree -----------------------------------------------------------------------------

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

const tab = (id: number, windowId: number, extra: Partial<BrowserTab> = {}): BrowserTab => ({
  id,
  windowId,
  url: `https://example.com/${id}`,
  title: `Tab ${id}`,
  pinned: false,
  active: false,
  ...extra,
});

/** A browser window with two tabs (ids `n` 1 and `n` 2), as an entry. */
function open(sync: TreeSync, n: number): NodeId {
  sync.syncWindow({ id: n, tabs: [tab(n * 10 + 1, n), tab(n * 10 + 2, n)] });
  return (sync.tree.childrenOf(ROOT_ID) as WindowNode[]).find((w) => w.chromeWindowId === n)!.id;
}

const windowOf = (sync: TreeSync, id: NodeId) => sync.tree.get(id) as WindowNode;
const tabsOf = (sync: TreeSync, id: NodeId) => sync.tree.childrenOf(id) as TabNode[];

/** Closes a window in the browser and lets the grace period pass. */
function closeInBrowser(sync: TreeSync, n: number, tabIds: number[]) {
  for (const id of tabIds) sync.tabRemoved(id, { isWindowClosing: true });
  sync.windowRemoved(n);
  sync.finishPendingClosings();
}

describe('moving windows to the archive', () => {
  it('an open window goes whole, its tabs saved with their fields, marks and all', () => {
    const { sync } = setup();
    const red = { id: 7, title: 'G', color: 'red' as const, collapsed: false };
    sync.syncWindow({
      id: 1,
      tabs: [tab(11, 1, { pinned: true }), tab(12, 1, { groupId: 7 }), tab(13, 1)],
      groups: [red],
    });
    const id = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    sync.rename(id, 'Trip');
    sync.setFavorite([id], true);
    sync.tree.update<WindowNode>(id, { nextOnClose: 'order' });
    const entry = (n: number) => sync.nodeOfTab(n)!.id;
    const [pinned, grouped, queued] = [entry(11), entry(12), entry(13)];
    sync.tree.update<TabNode>(grouped, { startTab: true });
    sync.tree.update<TabNode>(queued, { queueOrder: 1.5, readingMark: true });

    const moved = sync.moveToArchive([id]);

    expect(moved).toEqual({ archived: [id], full: [], windowIds: [1], reopen: [id], dropped: 0 });
    expect(windowOf(sync, id)).toMatchObject({
      archivedAt: 1000,
      chromeWindowId: null,
      name: 'Trip',
      favoriteAt: 1000,
      nextOnClose: 'order',
    });
    const node = (n: NodeId) => sync.tree.get(n);
    expect(node(pinned)).toMatchObject({ pinned: true, chromeTabId: null, openAtClose: true });
    expect(node(grouped)).toMatchObject({ startTab: true, chromeTabId: null });
    expect(node(node(grouped)!.parentId!)).toMatchObject({ type: 'group', title: 'G' });
    expect(node(queued)).toMatchObject({ queueOrder: 1.5, readingMark: true, chromeTabId: null });

    // What the browser still says of the window it closes changes nothing.
    sync.syncWindow({ id: 1, tabs: [tab(13, 1)] });
    closeInBrowser(sync, 1, [11, 12, 13]);
    expect(sync.tree.childrenOf(ROOT_ID).map((n) => n.id)).toEqual([id]);
    expect(windowOf(sync, id).archivedAt).toBe(1000);
  });

  it('a full archive drops its oldest windows, never a named one nor one just moved', () => {
    const { sync, clock } = setup({ archiveSize: 2 });
    const all = [1, 2, 3, 4, 5].map((n) => open(sync, n));
    const [named, old, newer, b, c] = all as [NodeId, NodeId, NodeId, NodeId, NodeId];
    sync.rename(named, 'Trip');
    for (const id of [named, old, newer]) {
      clock.now += 1;
      expect(sync.moveToArchive([id]).dropped).toBe(0);
    }
    const moved = sync.moveToArchive([b]);
    expect(moved.dropped).toBe(1);
    expect(all.map((id) => sync.tree.get(id) !== undefined)).toEqual([
      true,
      false,
      true,
      true,
      true,
    ]);
    expect(windowOf(sync, c).chromeWindowId).toBe(5);
    expect(windowOf(sync, c).archivedAt).toBeUndefined();
  });

  it('without room for all, the rest stay open as they are', () => {
    const { sync } = setup({ archiveSize: 1 });
    const [a, b] = [open(sync, 1), open(sync, 2)];
    expect(sync.moveToArchive([a, b])).toMatchObject({ archived: [a], full: [b], windowIds: [1] });
    expect(windowOf(sync, b).chromeWindowId).toBe(2);
  });

  it('a list without an archive deletes nothing: the window stays', () => {
    const { sync } = setup({ archiveSize: 0 });
    const id = open(sync, 1);
    expect(sync.moveToArchive([id]).archived).toEqual([]);
    expect(windowOf(sync, id).chromeWindowId).toBe(1);
    expect(windowOf(sync, id).archivedAt).toBeUndefined();
  });

  it('opened from there, a named window is one from the archive and goes back with its name', () => {
    const { sync, clock } = setup();
    const id = open(sync, 1);
    sync.rename(id, 'Trip');
    sync.rename(tabsOf(sync, id)[0]!.id, 'a note');
    sync.moveToArchive([id]);

    clock.now = 2000;
    const entry = tabsOf(sync, id)[1]!;
    sync.linkWindow(id, 5, { fromArchive: true });
    sync.expectTab(entry.id);
    sync.syncWindow({ id: 5, tabs: [tab(50, 5, { url: entry.url })] });
    expect(sync.isGhost(id)).toBe(true);
    // Another name is no new choice to keep it.
    sync.rename(id, 'Trip 2');
    expect(sync.isGhost(id)).toBe(true);

    closeInBrowser(sync, 5, [50]);
    expect(windowOf(sync, id)).toMatchObject({ archivedAt: 2000, name: 'Trip 2' });
    expect(tabsOf(sync, id)).toHaveLength(2);
  });

  it('opened from there and kept in the list, it stays there with its name', () => {
    const { sync } = setup();
    const id = open(sync, 1);
    sync.rename(id, 'Trip');
    sync.moveToArchive([id]);
    sync.linkWindow(id, 5, { fromArchive: true });
    expect(sync.keepFromArchive([id])).toBe(1);
    closeInBrowser(sync, 5, []);
    expect(windowOf(sync, id)).toMatchObject({ archivedAt: undefined, name: 'Trip' });
  });

  it('a mark it did not have when opened makes it a normal window', () => {
    const { sync } = setup();
    const id = open(sync, 1);
    sync.rename(id, 'Trip');
    sync.moveToArchive([id]);
    sync.linkWindow(id, 5, { fromArchive: true });
    sync.setFavorite([tabsOf(sync, id)[0]!.id], true);
    expect(sync.isGhost(id)).toBe(false);
    sync.setFavorite([tabsOf(sync, id)[0]!.id], false);
    expect(sync.isGhost(id)).toBe(true);
    sync.setLocked([id], true);
    expect(sync.isGhost(id)).toBe(false);
  });

  it('in the archive, another name leaves it there; a new mark takes it out', () => {
    const { sync } = setup();
    const id = open(sync, 1);
    sync.rename(id, 'Trip');
    sync.moveToArchive([id]);
    sync.rename(id, 'Trip 2025');
    expect(windowOf(sync, id).archivedAt).toBe(1000);
    sync.setFavorite([id], true);
    expect(windowOf(sync, id).archivedAt).toBeUndefined();
  });

  it('a named window whose last tab is taken out stays in the archive; an unnamed one goes', () => {
    const { sync } = setup();
    const [named, plain, other] = [open(sync, 1), open(sync, 2), open(sync, 3)];
    sync.rename(named, 'Trip');
    sync.moveToArchive([named, plain]);
    for (const id of [named, plain]) {
      for (const entry of tabsOf(sync, id)) sync.move(entry.id, other, 'inside');
    }
    sync.normalizeLists();
    expect(windowOf(sync, named)).toMatchObject({ archivedAt: 1000, name: 'Trip' });
    expect(sync.tree.get(plain)).toBeUndefined();
  });

  it('an import beyond the size takes out windows that count, not a named one', () => {
    const { sync, clock } = setup();
    const ids = [1, 2, 3].map((n) => open(sync, n));
    sync.rename(ids[0]!, 'Trip');
    for (const id of ids) {
      clock.now += 1;
      sync.moveToArchive([id]);
    }
    (sync as unknown as { archiveSize: number }).archiveSize = 1;
    expect(sync.keepArchiveSurplus(ids)).toBe(1);
    expect(ids.map((id) => windowOf(sync, id).archivedAt !== undefined)).toEqual([
      true,
      false,
      true,
    ]);
  });
});
