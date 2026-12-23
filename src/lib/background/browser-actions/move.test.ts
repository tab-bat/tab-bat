import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t as texts } from '../../i18n';
import { fakeStrip } from '../../test/fake-strip';
import { listOf } from '../../tree/lists';
import { TreeSync } from '../../tree/sync';
import { listId, TestTree } from '../../tree/test-tree';
import { isOpen, PRIVATE_LIST } from '../../tree/types';
import { Tree } from '../../tree/tree';
import { testBackground } from '../test-background';

const tabsApi = browser.tabs as unknown as Record<string, unknown>;

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  vi.spyOn(browser.system.display, 'getInfo').mockResolvedValue([] as never);
  vi.spyOn(browser.tabGroups, 'query').mockResolvedValue([] as never);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  delete tabsApi.createSplit;
});

async function withTree(
  build: (tree: TestTree) => void,
  options: Parameters<typeof testBackground>[0] = {},
) {
  const t = await testBackground(options);
  const tree = new TestTree();
  build(tree);
  t.state.sync = new TreeSync(Tree.fromNodes(tree.nodes.values()), t.lists.treeOptions());
  return t;
}

/** Window w (1): a (1), b (2), c (3), d (4); window v (2): x (5); saved window s: st. */
const sample = (tree: TestTree) => {
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 1 });
  tree.tab('b', 'w', { chromeTabId: 2 });
  tree.tab('c', 'w', { chromeTabId: 3 });
  tree.tab('d', 'w', { chromeTabId: 4 });
  tree.window('v', { chromeWindowId: 2 });
  tree.tab('x', 'v', { chromeTabId: 5 });
  tree.window('s', { state: 'maximized' });
  tree.tab('st', 's');
};

/** The browser makes windows with this id (or refuses with `refuse`). */
function makesWindows(id = 9, { refuse = false } = {}) {
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  return vi
    .spyOn(browser.windows, 'create')
    .mockImplementation(() =>
      refuse
        ? Promise.reject(new Error('refused'))
        : Promise.resolve({ id, incognito: false, tabs: [] } as unknown as Browser.windows.Window),
    );
}

describe('moving tabs in the tree moves them in the tab strip', () => {
  it('within their window, one by one, before the next neighbour', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1, 2, 3, 4], 2: [5] });
    await t.actions.move('a', 'c', 'after');
    expect(strip.strips.get(1)).toEqual([2, 3, 1, 4]);
    expect(strip.moves.every((move) => typeof move.ids === 'number')).toBe(true);
    expect(t.state.following.has(1)).toBe(true);
  });

  it('into another window, after its last tab', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1, 2, 3, 4], 2: [5] });
    // A step: undo moves it back, open.
    expect(await t.actions.move('a', 'x', 'after')).toEqual({
      label: texts.background.moved('a', 0),
      labelLists: expect.any(Array) as unknown,
      moveBack: ['a'],
    });
    expect(strip.moves).toEqual([{ ids: [1], index: 1, windowId: 2 }]);
    expect(strip.strips.get(2)).toEqual([5, 1]);
  });

  it('within its window a step, moved back open; between private windows none', async () => {
    const t = await withTree(sample);
    fakeStrip({ 1: [1, 2, 3, 4], 2: [5] });
    expect(await t.actions.move('a', 'c', 'after')).toEqual({
      label: texts.background.moved('a', 0),
      labelLists: expect.any(Array) as unknown,
      moveBack: ['a'],
    });

    const u = await withTree((tree) => {
      tree.window('p', { chromeWindowId: 1, listId: PRIVATE_LIST });
      tree.tab('pa', 'p', { chromeTabId: 1 });
      tree.tab('pb', 'p', { chromeTabId: 2 });
      tree.window('q', { chromeWindowId: 2, listId: PRIVATE_LIST });
      tree.tab('qa', 'q', { chromeTabId: 5 });
    });
    fakeStrip({ 1: [1, 2], 2: [5] });
    // Only a part of a step with others, none of its own.
    expect(await u.actions.move('pa', 'qa', 'after')).toMatchObject({ onlyInOthers: true });
    expect(u.state.sync.tree.get('pa')?.parentId).toBe('q');
  });

  it('a move the browser refuses is said, and the tree follows the browser', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1, 2, 3, 4], 2: [5] });
    strip.refuseMove(true, 'Tabs cannot be edited right now');
    t.browserModel.open(1, false);
    const follow = vi.spyOn(t.state.sync, 'syncWindow');
    await t.actions.move('a', 'x', 'after');
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.movingRefused });
    expect(follow).toHaveBeenCalled();
  });

  it('into a saved window: closed there, or the window opens with them', async () => {
    const t = await withTree(sample);
    fakeStrip({ 1: [1, 2, 3, 4], 2: [5] });
    const remove = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    t.state.moveIntoSaved = 'close';
    // A step: undo brings them back, saved, and opens them again where they were.
    expect(await t.actions.move('a', 'st', 'after')).toEqual({
      label: texts.background.moved('a', 0),
      labelLists: expect.any(Array) as unknown,
      reopen: ['a'],
    });
    expect(remove).toHaveBeenCalledWith([1]);

    const u = await withTree(sample);
    const strip = fakeStrip({ 1: [1, 2, 3, 4], 2: [5] });
    const create = makesWindows(9);
    strip.strips.set(9, []);
    // Its last open tab goes: the window it leaves closes as moved away.
    const step = await u.actions.move('x', 'st', 'after');
    expect(step).toEqual({
      label: texts.background.moved('x', 0),
      labelLists: expect.any(Array) as unknown,
      close: ['s'],
      reopen: ['x'],
    });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ tabId: 5, focused: true }));
    expect(u.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: 9 });
    expect(u.state.movedAway.get(2)).toBe('v');
    expect(browser.windows.update).toHaveBeenCalledWith(9, { state: 'maximized' });
  });

  it('into a saved window with "open all": its other tabs open too', async () => {
    const t = await withTree(sample);
    fakeStrip({ 1: [1, 2, 3, 4], 2: [5], 9: [] });
    makesWindows(9);
    t.state.moveIntoSaved = 'open-all';
    vi.spyOn(browser.windows, 'get').mockResolvedValue({
      id: 9,
      incognito: false,
    } as never);
    const create = vi.spyOn(browser.tabs, 'create').mockResolvedValue({
      id: 20,
      windowId: 9,
      index: 1,
      url: 'https://example.com/st',
    } as never);
    await t.actions.move('a', 'st', 'after');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://example.com/st' }));
  });

  it('a saved window that cannot open: said, and the tree follows the browser', async () => {
    const t = await withTree(sample);
    fakeStrip({ 1: [1, 2, 3, 4], 2: [5] });
    makesWindows(9, { refuse: true });
    await t.actions.move('a', 'st', 'after');
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.movingRefused });
  });

  it('within the tree only: one step; a window into another merges', async () => {
    const t = await withTree((tree) => {
      sample(tree);
      tree.window('s2');
      tree.tab('s2t', 's2');
    });
    expect(await t.actions.move('st', 's2t', 'after')).toEqual({
      label: texts.background.moved('st', 0),
      labelLists: expect.any(Array) as unknown,
    });
    expect(await t.actions.move('s2', 's', 'inside')).toEqual({
      label: texts.background.mergeWindows,
      labelLists: expect.any(Array) as unknown,
    });
    expect(await t.actions.move('gone', 's', 'inside')).toBeUndefined();
  });
});

describe('opening a saved window with tabs moved into it', () => {
  it('nothing without tabs or for what is no window', async () => {
    const t = await withTree(sample);
    const create = makesWindows();
    await t.actions.openWindowWith('s', []);
    await t.actions.openWindowWith('a', [1]);
    expect(create).not.toHaveBeenCalled();
  });

  it('the others follow the first into it', async () => {
    const t = await withTree((tree) => {
      sample(tree);
      (tree.nodes.get('s') as { state?: string }).state = 'normal';
    });
    const strip = fakeStrip({ 1: [1, 2, 3, 4], 2: [5], 9: [] });
    makesWindows(9);
    await t.actions.openWindowWith('s', [1, 2]);
    expect(strip.moves).toEqual([{ ids: [2], index: -1, windowId: 9 }]);
    expect(browser.windows.update).not.toHaveBeenCalledWith(9, { state: 'maximized' });
    expect(t.views).toContainEqual({ type: 'window-opened', windowId: 9 });
  });
});

describe('tabs into a new window', () => {
  it('open ones open a browser window, the first in it and the others after', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1, 2, 3, 4], 2: [5], 9: [] });
    const create = makesWindows(9);
    await t.actions.newWindow(['a', 'b']);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ tabId: 1 }));
    expect(strip.moves).toEqual([{ ids: [2], index: -1, windowId: 9 }]);
  });

  /** The private window p (3) with p1 (31) and p2 (32), a saved one there, and w beside them. */
  async function privateTabs() {
    const t = await withTree((tree) => {
      sample(tree);
      tree.window('p', { chromeWindowId: 3, listId: PRIVATE_LIST });
      tree.tab('p1', 'p', { chromeTabId: 31 });
      tree.tab('p2', 'p', { chromeTabId: 32 });
      tree.window('ps', { listId: PRIVATE_LIST });
      tree.tab('pst', 'ps');
    });
    t.browserModel.open(1, false);
    t.browserModel.addTab(1, 1, 'https://example.com/a');
    t.browserModel.open(3, true);
    for (const id of [31, 32]) t.browserModel.addTab(3, id, `https://example.com/${id}`);
    fakeStrip({ 1: [1, 2, 3, 4], 2: [5], 3: [31, 32], 9: [] });
    vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) =>
      Promise.resolve(t.browserModel.tab(id))) as never);
    // As Chrome: the window's kind is what the call says, and a tab of the other is refused.
    const create = makesWindows(9).mockImplementation(((data: Browser.windows.CreateData) => {
      try {
        t.browserModel.checkNewWindow(data);
      } catch (error) {
        return Promise.reject(error as Error);
      }
      return Promise.resolve({ id: 9, incognito: Boolean(data.incognito), tabs: [] });
    }) as never);
    return { t, create };
  }

  it('one of a private window goes into a new private window, one of a normal one into a normal', async () => {
    const { t, create } = await privateTabs();
    await t.actions.newWindow(['p1']);
    expect(create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tabId: 31, incognito: true }),
    );
    const { tree } = t.state.sync;
    const made = tree.get(tree.get('p1')!.parentId!);
    expect(made).toMatchObject({ chromeWindowId: 9, listId: PRIVATE_LIST });
    expect(t.views.filter((view) => view.type === 'notice')).toEqual([]);

    const normal = await privateTabs();
    await normal.t.actions.newWindow(['a']);
    expect(normal.create).toHaveBeenLastCalledWith(expect.objectContaining({ tabId: 1 }));
    expect(normal.create).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ incognito: true }),
    );
  });

  it('as the tab is, not as its list opens by now; the list counts when the tab cannot be read', async () => {
    for (const read of [true, false]) {
      const { t, create } = await privateTabs();
      // Its list opens privately only since: the window is still a normal one.
      vi.spyOn(t.lists, 'privately').mockReturnValue(true);
      vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) =>
        read
          ? Promise.resolve(t.browserModel.tab(id))
          : Promise.reject(new Error('no answer'))) as never);
      await t.actions.newWindow([read ? 'a' : 'p1']);
      expect(create).toHaveBeenLastCalledWith(
        expect.objectContaining(read ? { tabId: 1 } : { tabId: 31, incognito: true }),
      );
      if (read) {
        expect(create).toHaveBeenLastCalledWith(expect.not.objectContaining({ incognito: true }));
      }
    }
  });

  it('into a saved window of the private windows: it opens privately with them', async () => {
    const { t, create } = await privateTabs();
    await t.actions.move('p1', 'pst', 'after');
    expect(create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tabId: 31, incognito: true }),
    );
    expect(t.state.sync.tree.get('ps')).toMatchObject({ chromeWindowId: 9 });
  });

  it('only the first one goes when it is alone; nothing when the window does not open', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1, 2, 3, 4], 2: [5], 9: [] });
    vi.spyOn(browser.windows, 'create').mockResolvedValue(undefined as never);
    expect(await t.actions.newWindow(['a'])).toBeUndefined();
    expect(strip.moves).toEqual([]);
    const u = await withTree(sample);
    fakeStrip({ 1: [1, 2, 3, 4], 2: [5], 9: [] });
    makesWindows(9);
    await u.actions.newWindow(['c']);
  });

  for (const [how, answer, message] of [
    ['refused', () => Promise.reject(new Error('refused')), texts.background.movingRefused],
    ['not handed back', () => Promise.resolve(undefined), texts.background.movingRefused],
    ['not made in time', () => new Promise(() => undefined), texts.background.newWindowSlow],
  ] as const) {
    it(`no window (${how}): the tree is as before, and it is said once`, async () => {
      const t = await withTree(
        (tree) => {
          sample(tree);
          tree.tab('below', 'a');
        },
        {
          timer: (run) => {
            setImmediate(run);
            return () => undefined;
          },
        },
      );
      t.browserModel.open(1, false);
      for (const [id, name] of [...'abcd'].entries()) {
        t.browserModel.addTab(1, id + 1, `https://example.com/${name}`, { title: name });
      }
      t.browserModel.open(2, false);
      t.browserModel.addTab(2, 5, 'https://example.com/x', { title: 'x' });
      const strip = fakeStrip({ 1: [1, 2, 3, 4], 2: [5] });
      vi.spyOn(browser.windows, 'create').mockImplementation(answer as never);
      const shape = () =>
        [...t.state.sync.tree.all()].map((n) => [
          n.id,
          n.parentId,
          n.children,
          'chromeTabId' in n && n.chromeTabId,
        ]);
      const before = shape();
      // A saved tab chosen along with the open ones goes back too.
      expect(await t.actions.newWindow(['b', 'a', 'st'])).toBeUndefined();
      expect(shape()).toEqual(before);
      expect(strip.moves).toEqual([]);
      expect(t.views.filter((view) => view.type === 'notice')).toEqual([
        { type: 'notice', message },
      ]);
    });
  }

  it('into another list, and no window opens: no empty window is left there', async () => {
    const t = await withTree(sample);
    await t.lists.editLists((lists) => [...lists, { id: listId('work'), name: 'Work' }]);
    t.browserModel.open(2, false);
    t.browserModel.addTab(2, 5, 'https://example.com/x', { title: 'x' });
    // The tree as the browser has it, so that only the move could be a step.
    await t.commit.inQueueAsync(() => t.actions.syncWindowById(2));
    vi.spyOn(browser.windows, 'create').mockRejectedValue(new Error('refused'));
    await t.fromView({ type: 'move-to-list', nodeIds: ['x'], listId: listId('work') });
    const { tree } = t.state.sync;
    expect(tree.get('x')).toMatchObject({ parentId: 'v', chromeTabId: 5 });
    expect(tree.childrenOf('root').filter((n) => n.children.length === 0)).toEqual([]);
    // Nothing changed: nothing to undo.
    expect(t.commit.undoState().undo).toEqual([]);
    // The window kept its tab: closed later, it is a window closed as any, with its step.
    expect(t.state.movedAway.size).toBe(0);
    // A saved entry chosen along with it stays too.
    await t.fromView({ type: 'move-to-list', nodeIds: ['x', 'st'], listId: listId('work') });
    expect(tree.get('x')?.parentId).toBe('v');
    expect(tree.get('st')?.parentId).toBe('s');
    expect(t.commit.undoState().undo).toEqual([]);
  });

  /** Window w (1): o, open, with a saved and an open tab below it, then z; saved window s. */
  async function nestedRefused() {
    const t = await withTree((tree) => {
      tree.window('w', { chromeWindowId: 1 });
      tree.tab('o', 'w', { chromeTabId: 1, active: true });
      tree.tab('kept', 'o');
      tree.tab('inner', 'o', { chromeTabId: 2 });
      tree.tab('z', 'w', { chromeTabId: 3 });
      tree.window('s', { name: 'Saved' });
      tree.tab('st', 's');
    });
    await t.lists.editLists((lists) => [...lists, { id: listId('work'), name: 'Work' }]);
    t.browserModel.open(1, false);
    for (const [at, name] of ['o', 'inner', 'z'].entries()) {
      t.browserModel.addTab(1, at + 1, `https://example.com/${name}`, { title: name });
    }
    vi.spyOn(browser.windows, 'create').mockRejectedValue(new Error('refused'));
    fakeStrip({ 1: [1, 2, 3] });
    const shape = () =>
      [...t.state.sync.tree.all()].map((n) => [n.id, n.parentId, n.children, isOpen(n)]);
    await t.commit.inQueueAsync(() => t.actions.syncWindowById(1));
    return { t, shape, before: shape() };
  }

  it('no window for a tab with saved tabs below it: they stay below it, in either kind of move', async () => {
    const { t, shape, before } = await nestedRefused();
    await t.fromView({ type: 'move-to-list', nodeIds: ['o'], listId: listId('work') });
    expect(shape()).toEqual(before);
    await t.fromView({ type: 'move-to-list', nodeIds: ['z', 'o'], listId: listId('work') });
    expect(shape()).toEqual(before);
    await t.fromView({ type: 'move', nodeId: 'o', targetId: 'st', position: 'after' });
    expect(shape()).toEqual(before);
    // A whole window merged into the saved one is itself again.
    await t.fromView({ type: 'move', nodeId: 'w', targetId: 's', position: 'inside' });
    expect(shape()).toEqual(before);
    expect(t.commit.undoState().undo).toEqual([]);
    expect(t.state.movedAway.size).toBe(0);
  });

  it('no window, but the browser has the first tab in one of its own already: the tree follows', async () => {
    const t = await withTree(sample);
    t.browserModel.open(1, false);
    for (const [id, name] of [
      [2, 'b'],
      [3, 'c'],
      [4, 'd'],
    ] as const) {
      t.browserModel.addTab(1, id, `https://example.com/${name}`);
    }
    t.browserModel.open(9, false);
    t.browserModel.addTab(9, 1, 'https://example.com/a');
    vi.spyOn(browser.windows, 'create').mockResolvedValue(undefined as never);
    await t.actions.newWindow(['a', 'b']);
    const { tree } = t.state.sync;
    expect(tree.get(tree.get('a')!.parentId!)).toMatchObject({ chromeWindowId: 9 });
    expect(tree.get('b')?.parentId).toBe('w');
    expect([...tree.all()].filter((n) => n.type === 'window' && n.children.length === 0)).toEqual(
      [],
    );
  });

  it('saved ones only in the tree; nothing to move, nothing', async () => {
    const t = await withTree(sample);
    expect(await t.actions.newWindow(['st'])).toEqual({
      label: texts.background.movedToNewWindow('st', 0),
      labelLists: expect.any(Array) as unknown,
    });
    expect(await t.actions.newWindow([])).toBeUndefined();
  });

  it("a selection across two lists: only the entries of the first one's list go", async () => {
    const t = await withTree((tree) => {
      sample(tree);
      tree.window('o', { listId: listId('other') });
      tree.tab('ot', 'o');
      tree.tab('ot2', 'o');
    });
    await t.actions.newWindow(['st', 'ot', 'ot2']);
    const map = t.state.sync.tree.map;
    // The entries of the other list stay where they are, in their list.
    expect(map.get('ot')?.parentId).toBe('o');
    expect(map.get('ot2')?.parentId).toBe('o');
    expect(listOf(map, 'ot')).toBe('other');
    // The first one went into a new window of its own list.
    const made = map.get('st')!.parentId!;
    expect(made).not.toBe('s');
    expect(map.get(made)?.children).toEqual(['st']);
    expect(listOf(map, 'st')).toBe(listOf(map, 's'));
  });
});

describe('moving between private and normal windows', () => {
  it('an open window closes saved, moves, and opens again', async () => {
    const t = await withTree(sample);
    const remove = vi.spyOn(browser.windows, 'remove').mockResolvedValue();
    fakeStrip({ 1: [1, 2, 3, 4], 2: [5], 9: [] });
    makesWindows(9);
    const moved = vi.fn();
    await t.actions.moveAcross('v', moved);
    expect(remove).toHaveBeenCalledWith(2);
    expect(moved).toHaveBeenCalled();
    expect(t.logged.filter((e) => e.kind === 'restore').map((e) => e.data?.node)).toEqual(['v']);
  });

  it('open tabs open where they went, then close; saved ones stay saved', async () => {
    const t = await withTree((tree) => {
      sample(tree);
      tree.tab('below', 'a', { chromeTabId: 6 });
    });
    const remove = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    fakeStrip({ 1: [1, 6, 2, 3, 4], 2: [5] });
    await t.actions.moveAcross('a', () => t.state.sync.move('a', 'x', 'after'));
    expect(remove).toHaveBeenCalledWith([1, 6]);
    expect(t.logged.filter((e) => e.kind === 'open-moved').map((e) => e.data)).toEqual([
      { node: 'v', tabCount: 2 },
    ]);
    // Into a saved window with "Close them, the window stays closed": they stay saved there.
    const s = await withTree(sample);
    s.state.moveIntoSaved = 'close';
    vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    fakeStrip({ 1: [1, 2, 3, 4], 2: [5] });
    const create = makesWindows(9);
    await s.actions.moveAcross('a', () => s.state.sync.move('a', 'st', 'after'));
    expect(s.state.sync.tree.get('a')).toMatchObject({ parentId: 's', chromeTabId: null });
    expect(s.logged.filter((e) => e.kind === 'open-moved')).toEqual([]);
    expect(create).not.toHaveBeenCalled();
    expect(s.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: null });
    const u = await withTree(sample);
    const nothing = vi.fn();
    await u.actions.moveAcross('st', nothing);
    await u.actions.moveAcross('gone', nothing);
    expect(nothing).toHaveBeenCalledTimes(1);
  });

  it('a tab moved into a window worked tab by tab opens there again without taking its reading mark', async () => {
    const t = await withTree((tree) => {
      tree.window('w', { chromeWindowId: 1 });
      tree.tab('a', 'w', { chromeTabId: 1 });
      tree.tab('b', 'w', { chromeTabId: 2 });
      tree.window('v', { chromeWindowId: 2, nextOnClose: 'order' });
      tree.tab('x', 'v', { chromeTabId: 5, pinned: true });
      tree.tab('y', 'v', { readingMark: true });
    });
    vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    fakeStrip({ 1: [1, 2], 2: [5] });
    vi.spyOn(browser.tabs, 'create').mockResolvedValue({
      id: 30,
      windowId: 2,
      index: 1,
      url: 'https://example.com/a',
    } as never);
    vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
    vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
    await t.actions.moveAcross('a', () => t.state.sync.move('a', 'x', 'after'));
    expect(t.state.sync.tree.get('a')).toMatchObject({ parentId: 'v' });
    expect(t.state.sync.tree.get('a')).not.toMatchObject({ chromeTabId: null });
    expect(t.state.sync.tree.get('a')).not.toMatchObject({ readingMark: true });
    expect(t.state.sync.tree.get('y')).toMatchObject({ readingMark: true });
  });
});

describe('two tabs side by side', () => {
  const split = (tree: TestTree) => {
    sample(tree);
    tree.tab('child', 'c', { chromeTabId: 7 });
  };

  it('next to each other already: the split view at once', async () => {
    const t = await withTree(split);
    fakeStrip({ 1: [1, 2, 3, 7, 4], 2: [5] });
    const createSplit = vi.fn(() => Promise.resolve());
    tabsApi.createSplit = createSplit;
    await t.actions.splitTabs(['a', 'b']);
    expect(createSplit).toHaveBeenCalledWith([1, 2]);
  });

  it('apart: the second comes right after the first, or before its first child', async () => {
    const t = await withTree(split);
    const strip = fakeStrip({ 1: [1, 2, 3, 7, 4], 2: [5] });
    tabsApi.createSplit = vi.fn(() => Promise.resolve());
    await t.actions.splitTabs(['a', 'd']);
    expect(strip.strips.get(1)).toEqual([1, 4, 2, 3, 7]);
    await t.actions.splitTabs(['c', 'd']);
    expect(t.state.sync.tree.get('c')?.children).toEqual(['d', 'child']);
    // Its first child is the second: nothing moves.
    const moves = strip.moves.length;
    await t.actions.splitTabs(['c', 'd']);
    expect(strip.moves.length).toBe(moves);
  });

  it('a split view the browser refuses is said', async () => {
    const t = await withTree(split);
    fakeStrip({ 1: [1, 2, 3, 7, 4], 2: [5] });
    tabsApi.createSplit = vi.fn(() => Promise.reject(new Error('refused')));
    await t.actions.splitTabs(['a', 'b']);
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.splitRefused });
  });

  it('a saved tab opens first; one that stays saved, or no tab, splits nothing', async () => {
    const t = await withTree((tree) => {
      split(tree);
      tree.tab('saved', 'w');
    });
    fakeStrip({ 1: [1, 2, 3, 7, 4], 2: [5] });
    const createSplit = vi.fn(() => Promise.resolve());
    expect(await t.actions.splitTabs(['a', 'b'])).toBeUndefined();
    tabsApi.createSplit = createSplit;
    await t.actions.splitTabs(['a', 'saved']);
    await t.actions.splitTabs(['w', 'a']);
    expect(createSplit).not.toHaveBeenCalled();
    expect(t.logged.filter((e) => e.kind === 'restore').map((e) => e.data?.node)).toEqual([
      'saved',
    ]);
  });
});
