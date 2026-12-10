/**
 * "Sort windows ›" at a list's head and at a section heading, through the real queue, lists
 * and handlers: the order changes in one step and one save, however many windows; one undo
 * takes it back; the archive, the other lists and the private windows stay as they are.
 */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { topLevelIn, type ListInfo } from '../tree/lists';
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
    expect(undo.at(-1)?.label).toBe('Sort windows');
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

  it('already in order: no step', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 1);
    await sortMain(t);
    const steps = t.commit.undoState().undo.length;
    await sortMain(t);
    expect(t.commit.undoState().undo).toHaveLength(steps);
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
