/** "Move to the archive" by hand: what can go there, what finds room, and what stays with it. */
import { describe, expect, it } from 'vitest';
import { applyShared } from '../shared/apply';
import { applyEvents, Clock, diffEvents, emptyState, materialize } from '../shared/crdt';
import {
  archiveSurplus,
  canArchive,
  emptiedArchived,
  holdsKept,
  intoArchive,
  keptNoLonger,
} from './archive';
import { ghostPrint, isGhost } from './ghost';
import { windowsToOpenAtStart } from './start-windows';
import { TreeSync, type BrowserTab, type SyncOptions } from './sync';
import { listId, TestTree } from './test-tree';
import { Tree } from './tree';
import {
  DEVICE_FIELDS,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type TreeNode,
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

  it('never one that is open here or holds an open tab, whatever its mark says', () => {
    const tree = new TestTree();
    tree.window('open', { archivedAt: 1, chromeWindowId: 7 });
    tree.tab('open-1', 'open');
    tree.window('holds', { archivedAt: 2 });
    tree.group('group', 'holds');
    tree.tab('holds-1', 'group', { chromeTabId: 8 });
    // A group closed with its window can still have its old browser id: that opens nothing.
    tree.window('closed', { archivedAt: 3 });
    tree.group('stale', 'closed', { chromeGroupId: 9 });
    tree.tab('closed-1', 'stale');
    const surplus = archiveSurplus(
      tree.nodes.values(),
      (id) => tree.nodes.get(id),
      () => 0,
    );
    expect(surplus).toEqual(['closed']);
  });
});

describe('what keeps a window in the archive', () => {
  it('“Open at start” alone does not: another device would not know', () => {
    const tree = new TestTree();
    tree.window('start', { openAtStart: true });
    tree.window('b');
    for (const id of ['start', 'b']) tree.tab(`${id}-1`, id);
    const get = (id: NodeId) => tree.nodes.get(id);
    expect(holdsKept(get, 'start')).toBe(false);
    expect(intoArchive(get, ['start', 'b'], () => 1)).toEqual({ go: ['start'], full: ['b'] });
  });

  it('nothing that counts is of this device only: without those fields it is the same', () => {
    const marks: [string, Partial<WindowNode>, Partial<TabNode>][] = [
      ['name', { name: 'Trip' }, {}],
      ['favorite', { favoriteAt: 1 }, {}],
      ['one by one', { locked: true }, {}],
      ['start', { openAtStart: true }, {}],
      ['tab by tab', { nextOnClose: 'order' }, { startTab: true }],
      ['tab note', {}, { note: 'x' }],
      ['tab favorite', {}, { favoriteAt: 1 }],
      ['unloaded', {}, { discarded: true, muted: true }],
    ];
    for (const [mark, window, tab] of marks) {
      const tree = new TestTree();
      tree.window('w', { archivedAt: 1, ...window });
      tree.tab('w-1', 'w', tab);
      const here = holdsKept((id) => tree.nodes.get(id), 'w');
      const there = holdsKept((id) => {
        const node = { ...tree.nodes.get(id)! } as Record<string, unknown>;
        for (const field of DEVICE_FIELDS) delete node[field];
        return node as never;
      }, 'w');
      expect(there, mark).toBe(here);
    }
  });

  it('two devices: one marked “Open at start” here counts the same there', () => {
    const setUp = () => {
      const { sync } = setup({ archiveSize: 1 });
      sync.tree.insert(
        { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, archivedAt: 1 },
        ROOT_ID,
      );
      sync.tree.insert(
        {
          id: 't',
          type: 'tab',
          chromeTabId: null,
          url: 'https://example.com/t',
          title: 't',
          pinned: false,
          active: false,
        },
        'w',
      );
      return sync;
    };
    const here = setUp();
    here.tree.update<WindowNode>('w', { openAtStart: true });
    // What the room gets of it, taken over by a device that has nothing yet.
    const { sync: there } = setup({ archiveSize: 1 });
    const room = emptyState();
    applyEvents(room, diffEvents(here.tree.map, new Map(), new Clock('here'), room));
    applyShared(there.tree, materialize(room), new Map());
    expect(there.tree.get('w')).toMatchObject({ archivedAt: 1 });
    expect((there.tree.get('w') as WindowNode).openAtStart).toBeUndefined();
    // A newer one goes to the archive: both devices delete the same window.
    for (const sync of [here, there]) sync.moveToArchive([open(sync, 1)]);
    expect([here, there].map((sync) => sync.tree.get('w'))).toEqual([undefined, undefined]);
  });
});

describe('keptNoLonger', () => {
  const archive = (window: Partial<WindowNode>, tab: Partial<TabNode> = {}) => {
    const tree = new TestTree();
    tree.window('w', { archivedAt: 1, ...window });
    tree.tab('t', 'w', tab);
    return tree.nodes;
  };
  const step = (before: ReturnType<typeof archive>, after: ReturnType<typeof archive>) =>
    keptNoLonger(before, after);

  it('a window in the archive that lost the last thing that kept it', () => {
    expect(step(archive({ name: 'Trip' }), archive({}))).toEqual(['w']);
    expect(step(archive({}, { note: 'x' }), archive({}))).toEqual(['w']);
  });

  it('not one still kept, never kept, or just put there or taken out', () => {
    expect(step(archive({ name: 'Trip', favoriteAt: 1 }), archive({ name: 'Trip' }))).toEqual([]);
    expect(step(archive({}), archive({}))).toEqual([]);
    expect(
      step(archive({ name: 'Trip', archivedAt: undefined }), archive({ archivedAt: 9 })),
    ).toEqual([]);
    expect(step(archive({ name: 'Trip' }), archive({ archivedAt: undefined }))).toEqual([]);
  });
});

describe('emptiedArchived', () => {
  /** Window w in the archive, empty now; `t` was its tab before the step where given. */
  const emptied = (window: Partial<WindowNode>, step: Map<string, TreeNode | null>) => {
    const tree = new TestTree();
    tree.window('w', { archivedAt: 1, ...window });
    tree.window('open');
    tree.tab('t', 'open');
    return emptiedArchived(step, tree.nodes);
  };
  const tabIn = (parentId: string) => ({ ...new TestTree().tab('t', ROOT_ID), parentId });

  it('one that the step took the last entry out of, or put there empty', () => {
    expect(emptied({}, new Map([['t', tabIn('w')]]))).toEqual(['w']);
    expect(emptied({}, new Map([['w', null]]))).toEqual(['w']);
  });

  const before = (window: Partial<WindowNode>) =>
    new Map([['w', new TestTree().window('w', { archivedAt: 1, ...window })]]);

  it('one that lost its name, or came into the archive, in the step', () => {
    expect(emptied({}, before({ name: 'Trip' }))).toEqual(['w']);
    expect(emptied({}, before({ archivedAt: undefined }))).toEqual(['w']);
  });

  // Empty in the archive before: it can be waiting for its entries from another device.
  it('not one empty there before that the step only folded or moved', () => {
    expect(emptied({ collapsed: true }, before({}))).toEqual([]);
  });

  it('not one the step did not touch, one kept by itself, or one not in the archive', () => {
    expect(emptied({}, new Map([['t', tabIn('open')]]))).toEqual([]);
    expect(emptied({}, new Map())).toEqual([]);
    expect(emptied({ name: 'Trip' }, new Map([['t', tabIn('w')]]))).toEqual([]);
    expect(emptied({ archivedAt: undefined }, new Map([['t', tabIn('w')]]))).toEqual([]);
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

/** The hash of the prints (FNV-1a, 32 bits), worked out anew. */
function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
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

    expect(moved).toEqual({
      archived: [id],
      full: [],
      others: 0,
      windowIds: [1],
      reopen: [id],
      dropped: 0,
    });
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

  it('deletes only in the archive it moved to, not in another list over its size', () => {
    // The other list's smaller size waits for its backup; a move elsewhere does not go past it.
    const { sync } = setup({ archiveSizeOf: (list) => (list === WORK ? 1 : 5) });
    const older = ['w1', 'w2', 'w3'];
    for (const [at, id] of older.entries()) {
      sync.tree.insert(
        { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: WORK, archivedAt: at },
        ROOT_ID,
      );
      sync.tree.insert(
        {
          id: `${id}-1`,
          type: 'tab',
          chromeTabId: null,
          url: 'https://example.com/',
          title: id,
          pinned: false,
          active: false,
        },
        id,
      );
    }
    const id = open(sync, 1);
    expect(sync.moveToArchive([id])).toMatchObject({ archived: [id], dropped: 0 });
    expect(older.map((w) => sync.tree.get(w) !== undefined)).toEqual([true, true, true]);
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

  /** A window with a mark of each kind, moved to the archive and all its tabs open again. */
  function fromThere(mark: (sync: TreeSync, id: NodeId, tab: NodeId) => void) {
    const { sync } = setup();
    const red = { id: 7, title: 'G', color: 'red' as const, collapsed: false };
    sync.syncWindow({ id: 1, tabs: [tab(11, 1), tab(12, 1, { groupId: 7 })], groups: [red] });
    const id = sync.tree.childrenOf(ROOT_ID)[0]!.id;
    const tabs = [sync.nodeOfTab(11)!.id, sync.nodeOfTab(12)!.id] as const;
    mark(sync, id, tabs[0]);
    sync.moveToArchive([id]);
    sync.linkWindow(id, 5, { fromArchive: true });
    return { sync, id, tabs };
  }
  const group = (sync: TreeSync, id: NodeId) =>
    sync.tree.descendantsOf(id).find((n) => n.type === 'group')!.id;

  type Change = (sync: TreeSync, id: NodeId, tab: NodeId) => void;
  it.each<[string, Change, Change]>([
    ['its name', (s, id) => s.rename(id, 'Trip'), (s, id) => s.rename(id, '')],
    [
      'its favorite mark',
      (s, id) => s.setFavorite([id], true),
      (s, id) => s.setFavorite([id], false),
    ],
    [
      '“one by one only”, and with it what its start tab was kept by',
      (s, id, t) => {
        s.setLocked([id], true);
        s.tree.update<TabNode>(t, { startTab: true });
      },
      (s, id) => s.setLocked([id], false),
    ],
    [
      'the note of a tab',
      (s, _, t) => s.tree.update<TabNode>(t, { note: 'x' }),
      (s, _, t) => s.tree.update<TabNode>(t, { note: undefined }),
    ],
    [
      'the favorite mark of a tab',
      (s, _, t) => s.setFavorite([t], true),
      (s, _, t) => s.setFavorite([t], false),
    ],
    [
      'the favorite mark of a group',
      (s, id) => s.setFavorite([group(s, id)], true),
      (s, id) => s.setFavorite([group(s, id)], false),
    ],
  ])('one from the archive that loses %s still goes back whole', (_, mark, unmark) => {
    const { sync, id, tabs } = fromThere(mark);
    expect(sync.isGhost(id)).toBe(true);
    unmark(sync, id, tabs[0]);
    expect(sync.isGhost(id)).toBe(true);
    sync.syncWindow({ id: 5, tabs: [] });
    closeInBrowser(sync, 5, []);
    expect(sync.tree.childrenOf(ROOT_ID).map((n) => n.id)).toEqual([id]);
    expect(windowOf(sync, id).archivedAt).toBe(1000);
    expect(sync.tree.descendantsOf(id).filter((n) => n.type === 'tab')).toHaveLength(2);
  });

  it('prints of earlier builds still count: a hash alone, or one over the marks too', () => {
    // As 1.5 stored it: list and entries of a window nothing kept.
    const { sync, id } = fromThere(() => undefined);
    expect(windowOf(sync, id).fromArchive).toMatch(/^[0-9a-f]{8}$/);
    sync.rename(id, 'Trip');
    expect(sync.isGhost(id)).toBe(false);
    sync.rename(id, '');
    expect(sync.isGhost(id)).toBe(true);
    // A build in between hashed list, entries and marks in one, joined by line breaks.
    const tree = new TestTree();
    tree.window('w', { name: 'Trip' });
    tree.tab('a', 'w', { note: 'x' });
    const named = fnv('main\na\nname\nkept a');
    tree.nodes.set('w', { ...(tree.nodes.get('w') as WindowNode), fromArchive: named });
    const get = (n: NodeId) => tree.nodes.get(n);
    expect(isGhost(get, 'w')).toBe(true);
    expect(ghostPrint(get, 'w')).toBe(`${fnv('main\na')}\nname\nkept a`);
  });

  it('marked “Open at start”, it is no longer one from the archive: the next start opens it', () => {
    const { sync, id } = fromThere(() => undefined);
    sync.tree.update<WindowNode>(id, { openAtStart: true });
    expect(sync.isGhost(id)).toBe(false);
    // The browser starts without it.
    sync.reconcile([], { newSession: true });
    expect(windowOf(sync, id).archivedAt).toBeUndefined();
    expect(windowsToOpenAtStart(sync.tree.map)).toEqual([id]);
  });

  it('moved to the archive with “Open at start” and opened from there: in the list again', () => {
    const { sync, id } = fromThere((s, w) => s.tree.update<WindowNode>(w, { openAtStart: true }));
    expect(sync.isGhost(id)).toBe(false);
    closeInBrowser(sync, 5, []);
    expect(windowOf(sync, id)).toMatchObject({ openAtStart: true, chromeWindowId: null });
    expect(windowOf(sync, id).archivedAt).toBeUndefined();
    expect(tabsOf(sync, id)).toHaveLength(2);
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
    sync.dropEmptiedArchived();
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
