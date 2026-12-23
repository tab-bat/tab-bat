/**
 * Undo and redo of what puts a window into the archive or takes it out, while it was opened in
 * between: opening is no step of its own. Through the real queue, lists and handlers against a
 * fake browser. An open window is never in the archive: it would delete the entry of a window
 * the browser still shows.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FromViewMessage } from '../messages';
import { isArchivedWindow, MAIN_LIST, ROOT_ID, type NodeId, type WindowNode } from '../tree/types';
import { testBackground, type TestBackground } from './test-background';
import { closesEmptied, fakeChrome, openWindow } from './test-chrome';

afterEach(() => vi.restoreAllMocks());

const windowOf = (t: TestBackground, id: NodeId) =>
  t.state.sync.tree.get(id) as WindowNode | undefined;
const inArchive = (t: TestBackground, id: NodeId) => isArchivedWindow(windowOf(t, id));

/** The user closes a window in the browser, and its close is finished. */
async function closes(t: TestBackground, windowId: number): Promise<void> {
  t.browserModel.windows.delete(windowId);
  t.events.windowRemoved(windowId);
  await t.settle();
  t.commit.enqueue(() => {
    t.state.sync.finishPendingClosings();
    return { label: 'Window closed' };
  });
  await t.settle();
}

/** A list with room for two windows in its archive, a window that stays open, and window 1. */
async function start() {
  const t = await testBackground({ lists: [{ id: MAIN_LIST, name: 'Main', archiveSize: 2 }] });
  const other = await openWindow(t, 9, { tabs: 1 });
  const { window, tabs } = await openWindow(t, 1, { tabs: 2 });
  fakeChrome(t);
  closesEmptied(t);
  const send = (message: FromViewMessage) => t.fromView(message);
  return { t, other, window, tabs, send };
}

const open = (nodeId: NodeId) => ({ type: 'restore', nodeId, confirmed: true }) as const;
const toArchive = (nodeId: NodeId): FromViewMessage => ({
  type: 'move-to-archive',
  nodeIds: [nodeId],
});

/** Two other windows close and fill the archive. */
async function fillArchive(t: TestBackground): Promise<void> {
  for (const id of [2, 3]) {
    await openWindow(t, id, { tabs: 1 });
    await closes(t, id);
  }
}

describe('a window taken out of the archive, opened, and that undone', () => {
  it.each([
    ['“Move back to the list”', (id: NodeId) => ({ type: 'take-from-archive', nodeIds: [id] })],
    ['a name', (id: NodeId) => ({ type: 'rename', nodeId: id, name: 'Work' })],
    [
      'dragged out',
      (id: NodeId, other: NodeId) => ({
        type: 'move',
        nodeId: id,
        targetId: other,
        position: 'before',
      }),
    ],
  ] as const)('%s: open, it is not in the archive, which leaves it alone', async (_, message) => {
    const { t, other, window, tabs, send } = await start();
    await closes(t, 1);
    expect(inArchive(t, window)).toBe(true);
    await send(message(window, other.window) as FromViewMessage);
    expect(inArchive(t, window)).toBe(false);
    await send(open(window));
    const windowId = windowOf(t, window)!.chromeWindowId!;
    await send({ type: 'undo' });
    expect(windowOf(t, window)).toMatchObject({ chromeWindowId: windowId });
    expect(inArchive(t, window)).toBe(false);

    await fillArchive(t);
    expect(t.state.sync.tree.descendantsOf(window).map(({ id }) => id)).toEqual(tabs);
    expect((await t.state.store.loadNodes()).map(({ id }) => id)).toContain(window);
    // Closed, it goes back where the undo wanted it.
    await closes(t, windowId);
    expect(inArchive(t, window)).toBe(true);
  });
});

describe('a window moved to the archive', () => {
  it('undone, opened, and redone: open, it is not in the archive, and goes there closed', async () => {
    const { t, window, send } = await start();
    await send({ type: 'rename', nodeId: window, name: 'Work' });
    await closes(t, 1);
    await send(toArchive(window));
    await send({ type: 'undo' });
    await send(open(window));
    await send({ type: 'redo' });
    const { chromeWindowId } = windowOf(t, window)!;
    expect(chromeWindowId).not.toBeNull();
    expect(inArchive(t, window)).toBe(false);
    expect(t.state.sync.isGhost(window)).toBe(true);
    await closes(t, chromeWindowId!);
    expect(inArchive(t, window)).toBe(true);
    expect(windowOf(t, window)).toMatchObject({ name: 'Work' });
  });

  it('unnamed, opened from there with one tab, and undone: closed, it goes back whole', async () => {
    const { t, window, tabs, send } = await start();
    await send(toArchive(window));
    await send(open(tabs[1]!));
    await send({ type: 'undo' });
    expect(inArchive(t, window)).toBe(false);
    const before = t.state.sync.tree.childrenOf(ROOT_ID).length;
    await closes(t, windowOf(t, window)!.chromeWindowId!);
    expect(inArchive(t, window)).toBe(true);
    expect(windowOf(t, window)!.children).toEqual(tabs);
    expect(t.state.sync.tree.childrenOf(ROOT_ID)).toHaveLength(before);
  });

  it('unnamed, opened from there with one tab, undone and redone: in the archive again, whole', async () => {
    const { t, window, tabs, send } = await start();
    // The archive is full: the move takes the oldest out, and so does its redo.
    await fillArchive(t);
    await send(toArchive(window));
    const archive = () =>
      t.state.sync.tree.childrenOf(ROOT_ID).filter((node) => isArchivedWindow(node)).length;
    expect(archive()).toBe(2);
    await send(open(tabs[0]!));
    for (let round = 0; round < 2; round++) {
      await send({ type: 'undo' });
      expect(windowOf(t, window)!.chromeWindowId).not.toBeNull();
      expect(inArchive(t, window)).toBe(false);
      await send({ type: 'redo' });
      expect(windowOf(t, window)!.chromeWindowId).toBeNull();
      expect(inArchive(t, window)).toBe(true);
      expect(windowOf(t, window)!.children).toEqual(tabs);
      expect(archive()).toBe(2);
    }
  });

  it('kept in the list by another device between undo and redo: the redo leaves it there', async () => {
    const { t, window, tabs, send } = await start();
    await send(toArchive(window));
    await send(open(tabs[0]!));
    await send({ type: 'undo' });
    await t.commit.inQueueSaved((tree) => tree.update<WindowNode>(window, { keepInList: true }));
    await send({ type: 'redo' });
    expect(windowOf(t, window)!.chromeWindowId).toBeNull();
    expect(inArchive(t, window)).toBe(false);
    expect(windowOf(t, window)!.children).toEqual(tabs);
  });

  it.each([
    ['a favorite mark', { favoriteAt: 1 }],
    ['“Keep in the list”', { keepInList: true }],
  ])('with %s, opened from there and undone: it stays in the list', async (_, mark) => {
    const { t, window, send } = await start();
    t.commit.enqueue(() => {
      t.state.sync.tree.update<WindowNode>(window, mark);
    });
    await t.settle();
    await send(toArchive(window));
    await send(open(window));
    await send({ type: 'undo' });
    expect(windowOf(t, window)!.fromArchive).toBeUndefined();
    await closes(t, windowOf(t, window)!.chromeWindowId!);
    expect(windowOf(t, window)).toMatchObject({ ...mark, chromeWindowId: null });
    expect(inArchive(t, window)).toBe(false);
  });

  it('opened from there and undone: none from the archive any more, it stays in the list', async () => {
    const { t, window, send } = await start();
    await send({ type: 'rename', nodeId: window, name: 'Work' });
    await send(toArchive(window));
    await send(open(window));
    expect(t.state.sync.isGhost(window)).toBe(true);
    await send({ type: 'undo' });
    expect(windowOf(t, window)!.fromArchive).toBeUndefined();
    // Redo closes it into the archive, as the move did, and undo opens it again.
    await send({ type: 'redo' });
    expect(windowOf(t, window)!.chromeWindowId).toBeNull();
    expect(inArchive(t, window)).toBe(true);
    await send({ type: 'undo' });
    expect(windowOf(t, window)!.fromArchive).toBeUndefined();
    await closes(t, windowOf(t, window)!.chromeWindowId!);
    expect(windowOf(t, window)).toMatchObject({ name: 'Work', chromeWindowId: null });
    expect(inArchive(t, window)).toBe(false);
  });
});

it('a saved window moved to the archive and opened from there: undo and redo say what it is', async () => {
  const { t, window, send } = await start();
  await send({ type: 'rename', nodeId: window, name: 'Work' });
  await closes(t, 1);
  await send(toArchive(window));
  await send(open(window));
  expect(t.state.sync.isGhost(window)).toBe(true);
  await send({ type: 'undo' });
  expect(t.state.sync.isGhost(window)).toBe(false);
  await send({ type: 'redo' });
  expect(t.state.sync.isGhost(window)).toBe(true);
  expect(inArchive(t, window)).toBe(false);
});

it('the last tab dragged out of the archive and opened, undone: no empty window stays there', async () => {
  const { t, other, send } = await start();
  const { window, tabs } = await openWindow(t, 4, { tabs: 1 });
  await closes(t, 4);
  expect(inArchive(t, window)).toBe(true);
  const tab = tabs[0]!;
  await send({ type: 'move', nodeId: tab, targetId: other.tabs[0]!, position: 'after' });
  expect(windowOf(t, window)).toBeUndefined();
  await send(open(tab));
  await send({ type: 'undo' });
  const { tree } = t.state.sync;
  expect(tree.get(tab)).toMatchObject({ parentId: other.window });
  expect(
    tree.childrenOf(ROOT_ID).filter((n) => n.type === 'window' && n.children.length === 0),
  ).toEqual([]);
});
