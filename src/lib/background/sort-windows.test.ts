/**
 * "Sort windows ›" at a list's head and at a section heading, through the real queue, lists
 * and handlers: the order changes in one step and one save, however many windows; one undo
 * takes it back; the archive, the other lists and the private windows stay as they are.
 */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { listTree, mergeList } from '../lists/list-tree';
import { topLevelIn, type ListInfo } from '../tree/lists';
import type { SortOrder } from '../tree/sort-windows';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type WindowNode,
} from '../tree/types';
import { listId } from '../tree/test-tree';
import { countWrites, testBackground, writes, type TestBackground } from './test-background';

const WORK = listId('work');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: WORK, name: 'Work', archiveSize: 50 },
];

/** A saved window with a tab, named, at the end of the top level. */
function addWindow(t: TestBackground, id: string, name: string, list: ListId = MAIN_LIST): void {
  const tree = t.state.sync.tree;
  tree.insert(
    { id, type: 'window', chromeWindowId: null, createdAt: 0, name, listId: list },
    ROOT_ID,
  );
  tree.insert(
    {
      id: `${id}-tab`,
      type: 'tab',
      chromeTabId: null,
      url: `https://example.com/${id}`,
      title: id,
      pinned: false,
      active: false,
    },
    id,
  );
}

/**
 * Main: `count` windows named from the last to the first, a note below the first, a section
 * with two windows Z and A, an archived window; Work: two windows.
 */
async function fill(t: TestBackground, count: number): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    for (let i = count - 1; i >= 0; i--) {
      addWindow(t, `w${i}`, `Window ${i}`);
      if (i === count - 1) {
        tree.insert({ id: 'n', type: 'note', text: 'Note', listId: MAIN_LIST }, ROOT_ID);
      }
    }
    tree.insert({ id: 's', type: 'separator', text: 'Section', listId: MAIN_LIST }, ROOT_ID);
    addWindow(t, 'sz', 'Z');
    addWindow(t, 'sa', 'A');
    tree.insert(
      {
        id: 'old',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        archivedAt: 1,
        listId: MAIN_LIST,
      },
      ROOT_ID,
    );
    tree.insert(
      {
        id: 'old-tab',
        type: 'tab',
        chromeTabId: null,
        url: 'https://example.com/old',
        title: 'old',
        pinned: false,
        active: false,
      },
      'old',
    );
    addWindow(t, 'work-b', 'B', WORK);
    addWindow(t, 'work-a', 'A', WORK);
  });
  await t.settle();
}

/** The writes a step makes, all stores together. */
async function writesOf(step: () => Promise<void>): Promise<number> {
  countWrites();
  writes.count = 0;
  writes.counting = true;
  try {
    await step();
  } finally {
    writes.counting = false;
  }
  return writes.count;
}

const sortMain = (t: TestBackground, sectionId?: NodeId) =>
  t.fromView({
    type: 'sort-windows',
    listId: MAIN_LIST,
    by: 'name',
    ...(sectionId !== undefined ? { sectionId } : {}),
  });

describe('sorting the windows of a list once', () => {
  it('sorts each part of the list, saves it, and one undo takes it all back', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 3);
    const before = [...t.state.sync.tree.root.children];
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toEqual([
      'w2',
      'n',
      'w1',
      'w0',
      's',
      'sz',
      'sa',
      'old',
    ]);
    const steps = t.commit.undoState().undo.length;
    await sortMain(t);
    const sorted = ['w0', 'w1', 'w2', 'n', 's', 'sa', 'sz', 'old'];
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toEqual(sorted);
    // The other list as it was.
    expect(topLevelIn(t.state.sync.tree.map, WORK)).toEqual(['work-b', 'work-a']);
    // Saved so.
    const stored = await t.store.loadNodes();
    const root = stored.find((node) => node.id === ROOT_ID);
    expect(root?.children.filter((id) => sorted.includes(id))).toEqual(sorted);
    // One step, named.
    const undo = t.commit.undoState().undo;
    expect(undo).toHaveLength(steps + 1);
    expect(undo.at(-1)?.label).toBe('Windows sorted by name (A to Z)');
    // Said to the view, for screen readers too: the rows moving say nothing to them.
    expect(t.views).toContainEqual({
      type: 'notice',
      message: 'Windows sorted by name (A to Z).',
      transient: true,
    });
    await t.fromView({ type: 'undo' });
    expect(t.state.sync.tree.root.children).toEqual(before);
  });

  it('from a section heading: only that section', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 3);
    await sortMain(t, 's');
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toEqual([
      'w2',
      'n',
      'w1',
      'w0',
      's',
      'sa',
      'sz',
      'old',
    ]);
  });

  it('the other way round: Z to A, its own step and notice; only a real true turns it', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 3);
    const before = topLevelIn(t.state.sync.tree.map, MAIN_LIST);
    // Something that is not `true` sorts A to Z.
    await t.fromView({
      type: 'sort-windows',
      listId: MAIN_LIST,
      by: 'name',
      reversed: 'yes' as unknown as boolean,
    });
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toEqual([
      'w0',
      'w1',
      'w2',
      'n',
      's',
      'sa',
      'sz',
      'old',
    ]);
    const steps = t.commit.undoState().undo.length;
    t.views.length = 0;
    await t.fromView({ type: 'sort-windows', listId: MAIN_LIST, by: 'name', reversed: true });
    // Z to A, the note still below its window: here the order the windows were made in.
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toEqual(before);
    expect(t.commit.undoState().undo).toHaveLength(steps + 1);
    expect(t.views.filter((message) => message.type === 'notice')).toEqual([
      { type: 'notice', message: 'Windows sorted by name (Z to A).', transient: true },
    ]);
    await t.fromView({ type: 'undo' });
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST).slice(0, 3)).toEqual(['w0', 'w1', 'w2']);
  });

  it('favorites first: in groups, one step whose name and notice say so', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 3);
    t.commit.enqueue(() => {
      t.state.sync.tree.update<WindowNode>('w1', { favoriteAt: 1 });
    });
    await t.settle();
    const before = topLevelIn(t.state.sync.tree.map, MAIN_LIST);
    const sort = (by: SortOrder, favoritesFirst: unknown) =>
      t.fromView({
        type: 'sort-windows',
        listId: MAIN_LIST,
        by,
        favoritesFirst: favoritesFirst as boolean,
      });
    // Without groups there is no order to keep: nothing happens.
    await sort('kept', undefined);
    await sort('kept', 'yes');
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toEqual(before);
    expect(t.views.filter((message) => message.type === 'notice')).toEqual([]);

    await sort('name', true);
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST).slice(0, 4)).toEqual([
      'w1',
      'w0',
      'w2',
      'n',
    ]);
    expect(t.commit.undoState().undo.at(-1)?.label).toBe(
      'Windows sorted by name (A to Z), favorites first',
    );
    expect(t.views).toContainEqual({
      type: 'notice',
      message: 'Windows sorted by name (A to Z), favorites first.',
      transient: true,
    });
    await t.fromView({ type: 'undo' });
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toEqual(before);

    await sort('kept', true);
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST).slice(0, 4)).toEqual([
      'w1',
      'w2',
      'n',
      'w0',
    ]);
    expect(t.commit.undoState().undo.at(-1)?.label).toBe(
      'Favorites and named windows moved to the top',
    );
  });

  it('a view gone meanwhile hears nothing, but the sort has its undo step', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 1);
    const before = topLevelIn(t.state.sync.tree.map, MAIN_LIST);
    t.viewGone();
    await sortMain(t);
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).not.toEqual(before);
    await t.fromView({ type: 'undo' });
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toEqual(before);
  });

  it('already in order: no step, and a notice says so', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 1);
    await sortMain(t);
    const steps = t.commit.undoState().undo.length;
    t.views.length = 0;
    await sortMain(t);
    expect(t.commit.undoState().undo).toHaveLength(steps);
    expect(t.views.filter((message) => message.type === 'notice')).toEqual([
      { type: 'notice', message: 'The windows are already in this order.', transient: true },
    ]);
  });

  it('refuses what is not for it: the private windows, a section of another list, unknown orders', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 3);
    // Two private windows, the second with more tabs, so that sorting them by tabs would move it.
    for (const [windowId, tabs] of [
      [7, 1],
      [8, 2],
    ] as const) {
      t.browserModel.open(windowId, true);
      t.events.windowCreated({ id: windowId, incognito: true });
      for (let i = 0; i < tabs; i++) {
        const tabId = windowId * 10 + i;
        t.events.tabCreated(t.browserModel.addTab(windowId, tabId, `https://p${tabId}.example/`));
      }
      await t.settle();
    }
    expect(topLevelIn(t.state.sync.tree.map, PRIVATE_LIST)).toHaveLength(2);
    // The last window of the list was used last: an order that falls back to "used" would move it.
    t.commit.enqueue(() => {
      t.state.sync.tree.update<WindowNode>('w0', { lastFocusedAt: 5 });
    });
    await t.settle();
    const before = [...t.state.sync.tree.root.children];
    await t.fromView({ type: 'sort-windows', listId: PRIVATE_LIST, by: 'tabs' });
    await t.fromView({ type: 'sort-windows', listId: WORK, sectionId: 's', by: 'name' });
    await t.fromView({ type: 'sort-windows', listId: MAIN_LIST, by: 'toString' as 'name' });
    await t.fromView({
      type: 'sort-windows',
      listId: MAIN_LIST,
      sectionId: { id: 's' } as unknown as NodeId,
      by: 'name',
    });
    expect(t.state.sync.tree.root.children).toEqual(before);
    // Refused without a word: no notice claims an order.
    expect(t.views.filter((message) => message.type === 'notice')).toEqual([]);
  });

  it('hundreds of windows in as many writes as a few', async () => {
    const few = await testBackground({ lists: LISTS });
    await fill(few, 3);
    const some = await writesOf(() => sortMain(few));
    const many = await testBackground({ lists: LISTS });
    await fill(many, 450);
    const all = await writesOf(() => sortMain(many));
    const top = topLevelIn(many.state.sync.tree.map, MAIN_LIST);
    expect(top.slice(0, 3)).toEqual(['w0', 'w1', 'w2']);
    expect(top).toHaveLength(450 + 5);
    expect(some).toBeGreaterThan(0);
    expect(all).toBe(some);
  });
});

/**
 * Undo of a sort (or of a moved window) on the top level as it is now: only the step's own
 * moves go back. A window that came since keeps its place, and an order changed since in
 * another list (a sync round) stays, also in what the next round sends.
 */
describe('undo of sorting, with changes since', () => {
  const UNSORTED = ['w2', 'n', 'w1', 'w0', 's', 'sz', 'sa', 'old'];

  /** A window opened in the browser, as its events bring it into the tree. */
  async function openWindow(t: TestBackground, windowId: number): Promise<NodeId> {
    t.browserModel.open(windowId, false);
    t.events.windowCreated({ id: windowId, incognito: false });
    t.events.tabCreated(t.browserModel.addTab(windowId, windowId * 10, 'https://new.example/'));
    await t.settle();
    const node = t.state.sync.tree
      .childrenOf(ROOT_ID)
      .find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    return node!.id;
  }

  it('a window opened since stays where it came, not in the last section', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 3);
    await sortMain(t);
    const added = await openWindow(t, 4);
    const sorted = topLevelIn(t.state.sync.tree.map, MAIN_LIST);
    // New windows go before the first section.
    expect(sorted.indexOf(added)).toBeLessThan(sorted.indexOf('s'));
    await t.fromView({ type: 'undo' });
    const back = topLevelIn(t.state.sync.tree.map, MAIN_LIST);
    expect(back.filter((id) => id !== added)).toEqual(UNSORTED);
    expect(back.indexOf(added)).toBeLessThan(back.indexOf('s'));
  });

  it("another list's order changed by a sync round since stays, also in the next round", async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 3);
    await sortMain(t);
    // A round brings the other list's order from another device: no step of its own.
    t.commit.enqueue(() => {
      const tree = t.state.sync.tree;
      const sub = listTree(tree, WORK);
      sub.reorderChildren(ROOT_ID, ['work-a', 'work-b']);
      mergeList(tree, WORK, sub);
    });
    await t.settle();
    expect(topLevelIn(t.state.sync.tree.map, WORK)).toEqual(['work-a', 'work-b']);
    await t.fromView({ type: 'undo' });
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toEqual(UNSORTED);
    expect(topLevelIn(t.state.sync.tree.map, WORK)).toEqual(['work-a', 'work-b']);
    // What the next round sends of the other list: the order from the other device.
    expect(listTree(t.state.sync.tree, WORK).root.children).toEqual(['work-a', 'work-b']);
    // Sorted again by redo, still without touching the other list.
    await t.fromView({ type: 'redo' });
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toEqual([
      'w0',
      'w1',
      'w2',
      'n',
      's',
      'sa',
      'sz',
      'old',
    ]);
    expect(topLevelIn(t.state.sync.tree.map, WORK)).toEqual(['work-a', 'work-b']);
  });

  it('undo of a window moved on the top level: a window opened since keeps its place', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 3);
    await t.fromView({ type: 'move', nodeId: 'w0', targetId: 'w2', position: 'before' });
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST).slice(0, 2)).toEqual(['w0', 'w2']);
    const added = await openWindow(t, 4);
    await t.fromView({ type: 'undo' });
    const back = topLevelIn(t.state.sync.tree.map, MAIN_LIST);
    expect(back.filter((id) => id !== added)).toEqual(UNSORTED);
    expect(back.indexOf(added)).toBeLessThan(back.indexOf('s'));
  });
});
