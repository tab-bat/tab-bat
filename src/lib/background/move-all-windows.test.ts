/**
 * "Move all windows to ›" and "Copy all windows to ›" of a list's head, through the real
 * queue, lists and handlers: the view sends the list's windows as a drop on the other list's
 * head (`move-to-list`). Hundreds of windows go in one step and one save, open windows stay
 * open, the archive stays, and undo takes it back as one step.
 */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { listOf, topLevelIn, wholeList, type ListInfo } from '../tree/lists';
import { MAIN_LIST, ROOT_ID, type NodeId } from '../tree/types';
import { listId } from '../tree/test-tree';
import { countWrites, testBackground, writes, type TestBackground } from './test-background';

const WORK = listId('work');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: WORK, name: 'Work', archiveSize: 50 },
];

/**
 * Main: a section, `count` saved windows with a tab each, an archived window and a note;
 * Work: one window. Straight into the tree, saved.
 */
async function fill(t: TestBackground, count: number): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert({ id: 's', type: 'separator', text: 'Section', listId: MAIN_LIST }, ROOT_ID);
    for (let i = 0; i < count; i++) {
      tree.insert(
        { id: `w${i}`, type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST },
        ROOT_ID,
      );
      tree.insert(
        {
          id: `w${i}-tab`,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${i}`,
          title: `${i}`,
          pinned: false,
          active: false,
        },
        `w${i}`,
      );
    }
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
    tree.insert({ id: 'n', type: 'note', text: 'Note', listId: MAIN_LIST }, ROOT_ID);
    tree.insert(
      { id: 'work', type: 'window', chromeWindowId: null, createdAt: 0, listId: WORK },
      ROOT_ID,
    );
  });
  await t.settle();
}

/** An open window with a tab, as the browser's events bring it, in the default list. */
async function openWindow(t: TestBackground, windowId: number): Promise<NodeId> {
  t.browserModel.open(windowId, false);
  t.events.windowCreated({ id: windowId, incognito: false });
  t.events.tabCreated(t.browserModel.addTab(windowId, windowId * 10, 'https://example.com/open'));
  await t.settle();
  return t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.chromeWindowId === windowId)!.id;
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

async function moveAll(t: TestBackground, copy = false): Promise<NodeId[]> {
  const ids = wholeList(t.state.sync.tree.map, MAIN_LIST);
  await t.fromView({ type: 'move-to-list', nodeIds: ids, listId: WORK, ...(copy ? { copy } : {}) });
  return ids;
}

describe('all windows of a list into another list', () => {
  it('moves the windows, section and note in their order; open stays open, the archive stays', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 3);
    const open = await openWindow(t, 7);
    const ids = await moveAll(t);
    // The open window came first in the list, as new windows do.
    expect(ids).toEqual([open, 's', 'w0', 'w1', 'w2', 'n']);
    const tree = t.state.sync.tree.map;
    // After what Work had, in the same order.
    expect(topLevelIn(tree, WORK)).toEqual(['work', ...ids]);
    expect(topLevelIn(tree, MAIN_LIST)).toEqual(['old']);
    // Nothing closed or opened: the window is still open in the browser, and linked.
    expect(t.state.sync.tree.get(open)).toMatchObject({ chromeWindowId: 7 });
    expect(t.browserModel.windows.has(7)).toBe(true);
    expect([...t.browserModel.windows.keys()]).toEqual([7]);
    // Saved so.
    const stored = await t.store.loadNodes();
    expect(stored.find((n) => n.id === 'w1')?.listId).toBe(WORK);
    expect(stored.find((n) => n.id === 'old')?.listId).toBe(MAIN_LIST);
    // One step to undo.
    await t.fromView({ type: 'undo' });
    expect(ids.map((id) => listOf(t.state.sync.tree.map, id))).toEqual(ids.map(() => MAIN_LIST));
  });

  it('copies them as saved entries; the list keeps its own', async () => {
    const t = await testBackground({ lists: LISTS });
    await fill(t, 2);
    const open = await openWindow(t, 7);
    const ids = await moveAll(t, true);
    const tree = t.state.sync.tree;
    expect(topLevelIn(tree.map, MAIN_LIST)).toEqual([open, 's', 'w0', 'w1', 'old', 'n']);
    const copies = topLevelIn(tree.map, WORK).slice(1);
    expect(copies).toHaveLength(ids.length);
    expect(copies.map((id) => tree.get(id)?.type)).toEqual([
      'window',
      'separator',
      'window',
      'window',
      'note',
    ]);
    // The copy of the open window is saved; the window itself stays open where it was.
    expect(tree.get(copies[0]!)).toMatchObject({ chromeWindowId: null });
    expect(tree.get(open)).toMatchObject({ chromeWindowId: 7, listId: MAIN_LIST });
  });

  it('the only entry of the tree copied into an empty list is there; undo removes it', async () => {
    const t = await testBackground({ lists: LISTS });
    t.commit.enqueue(() => {
      const tree = t.state.sync.tree;
      tree.insert(
        { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST },
        ROOT_ID,
      );
      tree.insert(
        {
          id: 'w-tab',
          type: 'tab',
          chromeTabId: null,
          url: 'https://example.com/only',
          title: 'only',
          pinned: false,
          active: false,
        },
        'w',
      );
    });
    await t.settle();
    await t.fromView({ type: 'move-to-list', nodeIds: ['w'], listId: WORK, copy: true });
    const tree = t.state.sync.tree;
    const [copy] = topLevelIn(tree.map, WORK);
    expect(copy).toBeDefined();
    expect(copy).not.toBe('w');
    expect(tree.childrenOf(copy!).map((n) => n.type === 'tab' && n.url)).toEqual([
      'https://example.com/only',
    ]);
    expect(topLevelIn(tree.map, MAIN_LIST)).toEqual(['w']);
    expect((await t.store.loadNodes()).find((n) => n.id === copy)?.listId).toBe(WORK);
    await t.fromView({ type: 'undo' });
    expect(topLevelIn(t.state.sync.tree.map, WORK)).toEqual([]);
    expect(t.state.sync.tree.get(copy!)).toBeUndefined();
  });

  it('hundreds of windows in as many writes as one', async () => {
    const one = await testBackground({ lists: LISTS });
    await fill(one, 1);
    const few = await writesOf(() => moveAll(one).then(() => undefined));
    const many = await testBackground({ lists: LISTS });
    await fill(many, 450);
    const all = await writesOf(() => moveAll(many).then(() => undefined));
    expect(topLevelIn(many.state.sync.tree.map, WORK)).toHaveLength(453);
    expect(few).toBeGreaterThan(0);
    expect(all).toBe(few);
  });
});
