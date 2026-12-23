/**
 * Undo and redo of reordering open tabs and of merging open windows, through the real queue,
 * lists and handlers against a fake browser: one step each, the tabs moved back as they are,
 * open, never closed and loaded again; also when something else happened to them meanwhile.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { t as texts } from '../i18n';
import { windowOf } from '../tree/rules';
import { MAIN_LIST, ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
import { testBackground, type TestBackground } from './test-background';
import { closesEmptied, fakeChrome, openWindow } from './test-chrome';

const childIds = (t: TestBackground, id: NodeId) =>
  t.state.sync.tree.childrenOf(id).map((n) => n.id);
const strip = (t: TestBackground, windowId: number) =>
  t.browserModel.windows.get(windowId)?.tabs.map((tab) => tab.id);
const tabIdOf = (t: TestBackground, id: NodeId) =>
  (t.state.sync.tree.get(id) as TabNode | undefined)?.chromeTabId;
const undoLabels = (t: TestBackground) => t.commit.undoState().undo.map((s) => s.label);

/** The browser closes a window its last tab left. */
async function browserCloses(t: TestBackground, windowId: number): Promise<void> {
  t.browserModel.windows.delete(windowId);
  t.events.windowRemoved(windowId);
  await t.settle();
}

/** A step to redo, from before: a rename taken back. */
async function somethingToRedo(t: TestBackground, id: NodeId): Promise<void> {
  await t.fromView({ type: 'rename', nodeId: id, name: 'x' });
  await t.fromView({ type: 'undo' });
  expect(t.commit.undoState().redo).toHaveLength(1);
}

afterEach(() => vi.restoreAllMocks());

describe('reordering open tabs in their window', () => {
  it('one step; undo and redo move the open tabs, without loading them again', async () => {
    const t = await testBackground();
    const w = await openWindow(t, 1, { tabs: 4 });
    const [a, b, c, d] = w.tabs as [NodeId, NodeId, NodeId, NodeId];
    const fake = fakeChrome(t);
    await t.fromView({ type: 'move', nodeId: a, targetId: c, position: 'after' });
    expect(childIds(t, w.window)).toEqual([b, c, a, d]);
    expect(strip(t, 1)).toEqual([12, 13, 11, 14]);
    expect(undoLabels(t)).toEqual([texts.background.moved('Title of https://example.com/11', 0)]);

    await t.fromView({ type: 'undo' });
    expect(childIds(t, w.window)).toEqual([a, b, c, d]);
    expect(strip(t, 1)).toEqual([11, 12, 13, 14]);

    await t.fromView({ type: 'redo' });
    expect(childIds(t, w.window)).toEqual([b, c, a, d]);
    expect(strip(t, 1)).toEqual([12, 13, 11, 14]);
    expect(fake.removed).toEqual([]);
    expect(browser.tabs.create).not.toHaveBeenCalled();
  });

  it('several at once and one nested below another: one step, back in order and nested', async () => {
    const t = await testBackground();
    const w = await openWindow(t, 1, { tabs: 4 });
    const [a, b, c, d] = w.tabs as [NodeId, NodeId, NodeId, NodeId];
    fakeChrome(t);
    await t.fromView({
      type: 'batch',
      label: 'Moved',
      messages: [
        { type: 'move', nodeId: a, targetId: d, position: 'after' },
        { type: 'move', nodeId: b, targetId: a, position: 'inside' },
      ],
    });
    expect(childIds(t, a)).toEqual([b]);
    expect(strip(t, 1)).toEqual([13, 14, 11, 12]);
    expect(undoLabels(t)).toHaveLength(1);
    await t.fromView({ type: 'undo' });
    expect(childIds(t, w.window)).toEqual([a, b, c, d]);
    expect(childIds(t, a)).toEqual([]);
    expect(strip(t, 1)).toEqual([11, 12, 13, 14]);
  });

  it('dropped where it was: no step, and what can be redone stays', async () => {
    const t = await testBackground();
    const w = await openWindow(t, 1, { tabs: 3 });
    fakeChrome(t);
    await somethingToRedo(t, w.window);
    await t.fromView({
      type: 'move',
      nodeId: w.tabs[0]!,
      targetId: w.tabs[1]!,
      position: 'before',
    });
    expect(t.commit.undoState().undo).toHaveLength(0);
    expect(t.commit.undoState().redo).toHaveLength(1);
  });

  it('the browser keeps the tab where it was: no step either, the tree follows', async () => {
    const t = await testBackground();
    const w = await openWindow(t, 1, { tabs: 3 });
    fakeChrome(t);
    await somethingToRedo(t, w.window);
    // As a pinned tab dropped behind the others: the move is taken, the place is not.
    vi.mocked(browser.tabs.move).mockResolvedValue([] as never);
    await t.fromView({
      type: 'move',
      nodeId: w.tabs[0]!,
      targetId: w.tabs[2]!,
      position: 'after',
    });
    expect(childIds(t, w.window)).toEqual(w.tabs);
    expect(t.commit.undoState().undo).toHaveLength(0);
    expect(t.commit.undoState().redo).toHaveLength(1);
  });

  it('a tab closed meanwhile: undo orders the others and opens nothing', async () => {
    const t = await testBackground();
    const w = await openWindow(t, 1, { tabs: 4 });
    const [a, b, c, d] = w.tabs as [NodeId, NodeId, NodeId, NodeId];
    fakeChrome(t);
    await t.fromView({ type: 'move', nodeId: a, targetId: c, position: 'after' });
    t.browserModel.removeTab(12);
    t.events.tabRemoved(12, { windowId: 1, isWindowClosing: false });
    await t.settle();
    // The close is a step of its own; the move is taken back alone through the history.
    await t.fromView({ type: 'undo' });
    await t.fromView({ type: 'undo' });
    expect(childIds(t, w.window)).toEqual([a, b, c, d]);
    expect(strip(t, 1)!.filter((id) => [11, 13, 14].includes(id))).toEqual([11, 13, 14]);
    expect(tabIdOf(t, a)).toBe(11);
  });

  it('the browser refuses the way back: the tabs stay open, and the tree follows', async () => {
    const t = await testBackground();
    const w = await openWindow(t, 1, { tabs: 3 });
    const [a, b, c] = w.tabs as [NodeId, NodeId, NodeId];
    const fake = fakeChrome(t);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await t.fromView({ type: 'move', nodeId: a, targetId: c, position: 'after' });
    vi.mocked(browser.tabs.move).mockRejectedValue(new Error('Tabs cannot be edited right now'));
    await t.fromView({ type: 'undo' });
    expect(strip(t, 1)).toEqual([12, 13, 11]);
    expect(childIds(t, w.window)).toEqual([b, c, a]);
    expect(fake.removed).toEqual([]);
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.movingRefused });
  });
});

describe('merging open windows', () => {
  async function merged({ locked = false } = {}) {
    const t = await testBackground();
    const a = await openWindow(t, 1);
    const b = await openWindow(t, 2);
    await t.fromView({ type: 'rename', nodeId: a.window, name: 'Work' });
    if (locked) await t.fromView({ type: 'set-locked', nodeIds: [a.window], locked: true });
    const before = structuredClone(t.state.sync.tree.get(a.window)) as WindowNode;
    const fake = fakeChrome(t);
    await t.fromView({ type: 'move', nodeId: a.window, targetId: b.window, position: 'inside' });
    expect(strip(t, 2)).toEqual([21, 22, 11, 12]);
    await browserCloses(t, 1);
    return { t, a, b, before, fake };
  }

  it('one step; undo brings the window back with its open tabs, its name and marks', async () => {
    const { t, a, b, before, fake } = await merged({ locked: true });
    // Nothing of it stays behind as an empty window.
    expect(t.state.sync.tree.get(a.window)).toBeUndefined();
    expect(undoLabels(t)[0]).toBe(texts.background.mergeWindows);
    const steps = undoLabels(t).length;

    await t.fromView({ type: 'undo' });
    expect(childIds(t, a.window)).toEqual(a.tabs);
    expect(childIds(t, b.window)).toEqual(b.tabs);
    expect(t.state.sync.tree.get(a.window)).toMatchObject({
      name: 'Work',
      locked: before.locked,
      listId: MAIN_LIST,
    });
    expect((t.state.sync.tree.get(b.window) as WindowNode).name).toBeUndefined();
    expect(a.tabs.map((id) => tabIdOf(t, id))).toEqual([11, 12]);
    expect(strip(t, 2)).toEqual([21, 22]);
    expect(fake.removed).toEqual([]);
    expect(undoLabels(t)).toHaveLength(steps - 1);

    // Redo merges them again; the window it empties goes, without a step.
    await t.fromView({ type: 'redo' });
    // The window undo opened for it.
    await browserCloses(t, 50);
    expect(t.state.sync.tree.get(a.window)).toBeUndefined();
    expect(childIds(t, b.window)).toEqual([...b.tabs, ...a.tabs]);
    expect(undoLabels(t)).toHaveLength(steps);
    await t.fromView({ type: 'undo' });
    expect(childIds(t, a.window)).toEqual(a.tabs);
    expect(a.tabs.map((id) => tabIdOf(t, id))).toEqual([11, 12]);
    expect(fake.removed).toEqual([]);
  });

  it('a saved tab moved into a window it then opens, undone: the open window keeps its entry', async () => {
    const t = await testBackground();
    await openWindow(t, 1);
    fakeChrome(t);
    t.commit.enqueue(() => {
      const { tree } = t.state.sync;
      const tab = { type: 'tab', chromeTabId: null, pinned: false, active: false } as const;
      for (const id of ['work', 'other']) {
        tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, name: id }, ROOT_ID);
        const page = `${id}-tab`;
        tree.insert({ ...tab, id: page, url: `https://example.com/${page}`, title: page }, id);
      }
    });
    await t.settle();
    const move = {
      type: 'move',
      nodeId: 'other-tab',
      targetId: 'work',
      position: 'inside',
    } as const;
    await t.fromView(move);
    await t.fromView({ type: 'restore', nodeId: 'other-tab' });
    await t.settle();
    const windowId = (t.state.sync.tree.get('work') as WindowNode).chromeWindowId;
    expect(strip(t, windowId!)).toEqual([tabIdOf(t, 'other-tab')]);
    await t.fromView({ type: 'undo' });
    expect(t.state.sync.tree.get('work')).toMatchObject({ name: 'work', chromeWindowId: windowId });
    expect(t.state.sync.tree.childrenOf(ROOT_ID)).toHaveLength(3);
  });

  it.each([
    ['the entry still blank (Firefox)', 'about:blank', 'https://example.com/12'],
    ['the tab blank again', 'https://example.com/12', 'about:blank'],
  ])(
    'undone while a page loads, %s: its note stays with the open tab',
    async (_, inTree, shown) => {
      const t = await testBackground();
      const a = await openWindow(t, 1);
      const b = await openWindow(t, 2);
      fakeChrome(t);
      const show = (url: string) => {
        const window = [...t.browserModel.windows.values()].find((w) =>
          w.tabs.some((tab) => tab.id === 12),
        )!;
        window.tabs.find((tab) => tab.id === 12)!.url = url;
      };
      show(inTree);
      t.events.tabUpdated(12, { url: inTree }, t.browserModel.tab(12)!);
      await t.settle();
      const entry = a.tabs[1]!;
      await t.fromView({ type: 'rename', nodeId: a.window, name: 'Work' });
      await t.fromView({ type: 'rename', nodeId: entry, name: 'My note' });
      await t.fromView({ type: 'move', nodeId: a.window, targetId: b.window, position: 'inside' });
      await browserCloses(t, 1);
      expect((t.state.sync.tree.get(entry) as TabNode).url).toBe(inTree);

      // The browser tells of the page only after the undo.
      show(shown);
      await t.fromView({ type: 'undo' });
      expect(childIds(t, a.window)).toEqual(a.tabs);
      expect(tabIdOf(t, entry)).toBe(12);
      expect(t.state.sync.tree.get(entry)).toMatchObject({ note: 'My note' });
      expect(t.state.sync.tree.get(a.window)).toMatchObject({ name: 'Work' });
    },
  );

  it('a pinned tab moves along without its pin, and undo pins it again', async () => {
    const t = await testBackground();
    const a = await openWindow(t, 1);
    const b = await openWindow(t, 2);
    fakeChrome(t);
    t.browserModel.windows.get(1)!.tabs[0]!.pinned = true;
    t.events.tabUpdated(11, { pinned: true }, t.browserModel.tab(11)!);
    await t.settle();
    const pinned = () => t.browserModel.tab(11)!.pinned;
    const inTree = () => (t.state.sync.tree.get(a.tabs[0]!) as TabNode).pinned;
    expect(inTree()).toBe(true);
    // Unpinned before it moves: Firefox would leave a pinned one where it is, without an error.
    const move = vi.mocked(browser.tabs.move).getMockImplementation()!;
    vi.mocked(browser.tabs.move).mockImplementation(((ids: number[], to: { index: number }) => {
      if ([ids].flat().some((id) => t.browserModel.tab(id)!.pinned)) return Promise.resolve([]);
      return move(ids, to, undefined as never);
    }) as never);
    await t.fromView({ type: 'move', nodeId: a.window, targetId: b.window, position: 'inside' });
    expect(strip(t, 2)).toEqual([21, 22, 11, 12]);
    expect([pinned(), inTree()]).toEqual([false, false]);
    await browserCloses(t, 1);
    await t.fromView({ type: 'undo' });
    expect(childIds(t, a.window)).toEqual(a.tabs);
    expect([pinned(), inTree()]).toEqual([true, true]);
  });

  it('undone after one of its tabs closed: the other goes back open, none is lost', async () => {
    const { t, a } = await merged();
    t.browserModel.removeTab(12);
    t.events.tabRemoved(12, { windowId: 2, isWindowClosing: false });
    await t.settle();
    await t.fromView({ type: 'undo' });
    await t.fromView({ type: 'undo' });
    expect(childIds(t, a.window)).toEqual(a.tabs);
    expect(tabIdOf(t, a.tabs[0]!)).toBe(11);
    expect(windowOf(t.state.sync.tree.map, a.tabs[1]!)?.id).toBe(a.window);
  });

  it('refused by the browser: both windows stay as they were, no step', async () => {
    const t = await testBackground();
    const a = await openWindow(t, 1);
    const b = await openWindow(t, 2);
    await t.fromView({ type: 'rename', nodeId: a.window, name: 'Work' });
    fakeChrome(t);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(browser.tabs.move).mockRejectedValue(new Error('Tabs cannot be edited right now'));
    await t.fromView({ type: 'move', nodeId: a.window, targetId: b.window, position: 'inside' });
    expect(t.state.sync.tree.get(a.window)).toMatchObject({ name: 'Work', chromeWindowId: 1 });
    expect(childIds(t, a.window)).toEqual(a.tabs);
    expect(childIds(t, b.window)).toEqual(b.tabs);
    expect((t.state.sync.tree.get(b.window) as WindowNode).name).toBeUndefined();
    expect(t.commit.undoState().undo).toHaveLength(1);
  });

  it('into a closed window that keeps them saved: undo opens the merged window again', async () => {
    const t = await testBackground();
    const a = await openWindow(t, 1);
    t.commit.enqueue(() => {
      t.state.sync.tree.insert(
        { id: 's', type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST },
        'root',
      );
    });
    await t.settle();
    fakeChrome(t);
    t.state.moveIntoSaved = 'close';
    await t.fromView({ type: 'move', nodeId: a.window, targetId: 's', position: 'inside' });
    await browserCloses(t, 1);
    expect(childIds(t, 's')).toEqual(a.tabs);
    expect(undoLabels(t)).toEqual([texts.background.mergeWindows]);
    await t.fromView({ type: 'undo' });
    expect(childIds(t, a.window)).toEqual(a.tabs);
    expect(childIds(t, 's')).toEqual([]);
    expect(t.state.sync.tree.hasOpen(a.window)).toBe(true);
  });
});

describe('undone before the browser said that the emptied window closed', () => {
  /** Every window in the tree, with whether it is open and the tabs open in it. */
  const windows = (t: TestBackground) =>
    t.state.sync.tree.childrenOf(ROOT_ID).map((n) => ({
      id: n.id,
      open: n.type === 'window' && n.chromeWindowId !== null,
      tabs: childIds(t, n.id).map((id) => tabIdOf(t, id)),
    }));

  it('a merge: the window is open again with its entries, no second one', async () => {
    const t = await testBackground();
    const a = await openWindow(t, 1);
    const b = await openWindow(t, 2);
    await t.fromView({ type: 'rename', nodeId: a.window, name: 'Work' });
    const before = windows(t);
    const fake = fakeChrome(t);
    closesEmptied(t);
    await Promise.all([
      t.fromView({ type: 'move', nodeId: a.window, targetId: b.window, position: 'inside' }),
      t.fromView({ type: 'undo' }),
    ]);
    await t.settle();
    expect(windows(t)).toEqual(before);
    expect(childIds(t, a.window)).toEqual(a.tabs);
    expect(t.state.sync.tree.get(a.window)).toMatchObject({ name: 'Work' });
    expect(fake.removed).toEqual([]);

    // The same with the window undo opened: again and back, all queued at once.
    await Promise.all((['redo', 'undo'] as const).map((type) => t.fromView({ type })));
    await t.settle();
    expect(windows(t)).toEqual(before);
    expect(childIds(t, a.window)).toEqual(a.tabs);
  });

  it('the last tab moved out of a window: the same', async () => {
    const t = await testBackground();
    const a = await openWindow(t, 1, { tabs: 1 });
    const b = await openWindow(t, 2);
    const before = windows(t);
    const fake = fakeChrome(t);
    closesEmptied(t);
    await Promise.all([
      t.fromView({ type: 'move', nodeId: a.tabs[0]!, targetId: b.window, position: 'inside' }),
      t.fromView({ type: 'undo' }),
    ]);
    await t.settle();
    expect(windows(t)).toEqual(before);
    expect(childIds(t, a.window)).toEqual(a.tabs);
    expect(fake.removed).toEqual([]);
    // Closed later, it is a window closed as any: the old window's event took nothing of it.
    await t.fromView({ type: 'redo' });
    await t.settle();
    expect(windows(t).map((w) => w.id)).toEqual([b.window]);
  });
});

describe('a move to another window the browser refuses', () => {
  it('leaves a pinned tab pinned: it was unpinned for the move', async () => {
    const t = await testBackground();
    const a = await openWindow(t, 1);
    const b = await openWindow(t, 2);
    fakeChrome(t);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    t.browserModel.windows.get(1)!.tabs[0]!.pinned = true;
    t.events.tabUpdated(11, { pinned: true }, t.browserModel.tab(11)!);
    await t.settle();
    vi.mocked(browser.tabs.move).mockRejectedValue(new Error('Tabs cannot be edited right now'));
    await t.fromView({ type: 'move', nodeId: a.tabs[0]!, targetId: b.window, position: 'inside' });
    expect(t.browserModel.tab(11)!.pinned).toBe(true);
    expect((t.state.sync.tree.get(a.tabs[0]!) as TabNode).pinned).toBe(true);
    expect(childIds(t, a.window)).toEqual(a.tabs);
  });
});
