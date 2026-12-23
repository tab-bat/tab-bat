import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t as texts } from '../../i18n';
import { fakeStrip } from '../../test/fake-strip';
import { TreeSync } from '../../tree/sync';
import { TestTree } from '../../tree/test-tree';
import { Tree } from '../../tree/tree';
import { testBackground } from '../test-background';

/** Chrome's split views, which the fake browser does not have. */
const tabsApi = browser.tabs as unknown as Record<string, unknown>;

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  // The browser has the group of the window `grouped` makes.
  vi.spyOn(browser.tabGroups, 'query').mockResolvedValue([{ id: 7 }] as never);
});

afterEach(() => {
  delete tabsApi.unsplit;
  delete tabsApi.createSplit;
  vi.useRealTimers();
});

async function withTree(build: (tree: TestTree) => void) {
  const t = await testBackground();
  const tree = new TestTree();
  build(tree);
  t.state.sync = new TreeSync(Tree.fromNodes(tree.nodes.values()), t.lists.treeOptions());
  return t;
}

/** Window w (browser window 1) with a group g (browser group 7): a (1), b (2); c (3) after. */
const grouped = (tree: TestTree) => {
  tree.window('w', { chromeWindowId: 1 });
  tree.group('g', 'w', { chromeGroupId: 7, title: 'Reading', color: 'red', collapsed: true });
  tree.tab('a', 'g', { chromeTabId: 1 });
  tree.tab('b', 'g', { chromeTabId: 2 });
  tree.tab('c', 'w', { chromeTabId: 3 });
  tree.window('saved');
};

const plan = (part: Partial<ReturnType<TreeSync['groupPlan']>>) => ({
  ungroup: [],
  join: [],
  create: [],
  ...part,
});

describe("bringing the browser's groups in line with the tree", () => {
  it('a group the browser took apart on the way to another window is made there anew', async () => {
    const t = await withTree(grouped);
    fakeStrip({ 1: [1, 2, 3] });
    vi.mocked(browser.tabGroups.query).mockResolvedValue([] as never);
    const group = vi.spyOn(browser.tabs, 'group').mockResolvedValue(8 as never);
    vi.spyOn(browser.tabGroups, 'update').mockResolvedValue({} as never);
    await t.actions.applyGroups('w');
    // Not into group 7, which is gone: that would be refused, and the group lost.
    expect(group).toHaveBeenCalledExactlyOnceWith({
      tabIds: [1, 2],
      createProperties: { windowId: 1 },
    });
  });

  it('takes tabs out, puts them into groups and makes new groups with their names', async () => {
    const t = await withTree(grouped);
    fakeStrip({ 1: [1, 2, 3] });
    vi.spyOn(t.state.sync, 'groupPlan').mockReturnValue(
      plan({
        ungroup: [3],
        join: [{ groupId: 7, tabIds: [2] }],
        create: [
          { groupNodeId: 'g', tabIds: [1], title: 'Reading', color: 'red', collapsed: true },
        ],
      }),
    );
    const ungroup = vi.spyOn(browser.tabs, 'ungroup').mockResolvedValue();
    const group = vi.spyOn(browser.tabs, 'group').mockResolvedValue(8 as never);
    const update = vi.spyOn(browser.tabGroups, 'update').mockResolvedValue({} as never);
    const link = vi.spyOn(t.state.sync, 'linkGroup');
    await t.actions.applyGroups('w');
    expect(ungroup).toHaveBeenCalledWith([3]);
    expect(group).toHaveBeenCalledWith({ groupId: 7, tabIds: [2] });
    expect(group).toHaveBeenCalledWith({ tabIds: [1], createProperties: { windowId: 1 } });
    expect(link).toHaveBeenCalledWith('g', 8);
    expect(update).toHaveBeenCalledWith(8, { title: 'Reading', color: 'red', collapsed: true });
    // The log holds no names.
    expect(JSON.stringify(t.logged)).not.toContain('Reading');
  });

  it('a refused grouping is said, and the tree follows the browser', async () => {
    const t = await withTree(grouped);
    fakeStrip({ 1: [1, 2, 3] });
    vi.spyOn(t.state.sync, 'groupPlan').mockReturnValue(
      plan({ join: [{ groupId: 7, tabIds: [3] }] }),
    );
    vi.spyOn(browser.tabs, 'group').mockRejectedValue(new Error('pinned'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    t.browserModel.open(1, false);
    const follow = vi.spyOn(t.state.sync, 'syncWindow');
    await t.actions.applyGroups('w');
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.groupingRefused });
    expect(follow).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });

  it('nothing to do: no calls; nothing for a saved window or without groups', async () => {
    const t = await withTree(grouped);
    fakeStrip({ 1: [1, 2, 3] });
    vi.spyOn(t.state.sync, 'groupPlan').mockReturnValue(plan({}));
    const group = vi.spyOn(browser.tabs, 'group');
    await t.actions.applyGroups('w');
    await t.actions.applyGroups('saved');
    await t.actions.applyGroups('gone');
    expect(group).not.toHaveBeenCalled();
    const groups = browser.tabGroups;
    Object.defineProperty(browser, 'tabGroups', { value: undefined, configurable: true });
    try {
      await t.actions.applyGroups('w');
      await t.actions.updateBrowserGroup('g');
    } finally {
      Object.defineProperty(browser, 'tabGroups', { value: groups, configurable: true });
    }
    expect(group).not.toHaveBeenCalled();
  });

  it('new groups: the tabs into a group in the tree, then in the browser', async () => {
    const t = await withTree(grouped);
    fakeStrip({ 1: [1, 2, 3] });
    const apply = vi.spyOn(t.state.sync, 'groupPlan').mockReturnValue(plan({}));
    expect(await t.actions.groupTabs(['c'], 'new')).toEqual({
      label: texts.background.grouped('c', 0),
      labelLists: expect.any(Array) as unknown,
    });
    expect(apply).toHaveBeenCalledWith('w', expect.any(Map));
    expect(t.state.sync.tree.get('new')?.type).toBe('group');
    // Nothing to group.
    expect(await t.actions.groupTabs([])).toBeUndefined();
  });

  it("a group's name, colour and state go to its browser group", async () => {
    const t = await withTree((tree) => {
      grouped(tree);
      tree.group('bare', 'w', { chromeGroupId: 9, color: 'blue' });
      tree.group('savedGroup', 'w');
    });
    const update = vi.spyOn(browser.tabGroups, 'update').mockResolvedValue({} as never);
    await t.actions.updateBrowserGroup('g');
    expect(update).toHaveBeenCalledWith(7, { title: 'Reading', color: 'red', collapsed: true });
    await t.actions.updateBrowserGroup('bare');
    expect(update).toHaveBeenLastCalledWith(9, { title: '', color: 'blue', collapsed: false });
    update.mockClear();
    await t.actions.updateBrowserGroup('savedGroup');
    await t.actions.updateBrowserGroup('a');
    expect(update).not.toHaveBeenCalled();
  });
});

describe('split views across moves', () => {
  /** a (1) and b (2) side by side in split view 5; c (3) alone. */
  const split = (tree: TestTree) => {
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1, splitViewId: 5 });
    tree.tab('b', 'w', { chromeTabId: 2, splitViewId: 5 });
    tree.tab('c', 'w', { chromeTabId: 3 });
    tree.tab('lone', 'w', { chromeTabId: 4, splitViewId: 6 });
  };

  it('are ended for the move and put together again next to each other', async () => {
    const t = await withTree(split);
    const unsplit = vi.fn(() => Promise.resolve());
    const createSplit = vi.fn(() => Promise.resolve());
    tabsApi.unsplit = unsplit;
    tabsApi.createSplit = createSplit;
    await t.actions.keepSplits(['a', 'b', 'c', 'lone', 'gone']);
    // One split view, ended once; a tab without its partner is none.
    expect(unsplit).toHaveBeenCalledTimes(1);
    expect(unsplit).toHaveBeenCalledWith(5);
    const strip = fakeStrip({ 1: [3, 2, 1] });
    await t.actions.resplit();
    expect(createSplit).toHaveBeenCalledWith([2, 1]);
    // Remembered once: done.
    createSplit.mockClear();
    await t.actions.resplit();
    expect(createSplit).not.toHaveBeenCalled();
    // Moved apart, or still split: not again.
    await t.actions.keepSplits(['a']);
    strip.strips.set(1, [2, 3, 1]);
    await t.actions.resplit();
    await t.actions.keepSplits(['a']);
    strip.strips.set(1, [2, 1]);
    strip.details(1, { splitViewId: 5 });
    strip.details(2, { splitViewId: 5 });
    await t.actions.resplit();
    expect(createSplit).not.toHaveBeenCalled();
  });

  it('end when a tab went to another window or closed', async () => {
    const t = await withTree(split);
    tabsApi.unsplit = vi.fn(() => Promise.reject(new Error('gone')));
    const createSplit = vi.fn(() => Promise.resolve());
    tabsApi.createSplit = createSplit;
    await t.actions.keepSplits(['a']);
    fakeStrip({ 1: [1], 2: [2] });
    await t.actions.resplit();
    await t.actions.keepSplits(['a']);
    fakeStrip({ 1: [1] });
    await t.actions.resplit();
    // A partner no longer open in the tree.
    await t.actions.keepSplits(['a']);
    t.state.sync.tree.get('b')!.children.length = 0;
    (t.state.sync.tree.get('b') as { chromeTabId: number | null }).chromeTabId = null;
    await t.actions.resplit();
    expect(createSplit).not.toHaveBeenCalled();
  });

  it('without split views in the browser, nothing is ended', async () => {
    const t = await withTree(split);
    await expect(t.actions.keepSplits(['a'])).resolves.toBeUndefined();
    fakeStrip({ 1: [1, 2] });
    await expect(t.actions.resplit()).resolves.toBeUndefined();
  });

  it('are put together a moment after the last move, in the queue', async () => {
    const t = await withTree(split);
    vi.useFakeTimers();
    const resplit = vi.spyOn(t.commit, 'enqueue');
    t.actions.resplitSoon();
    t.actions.resplitSoon();
    vi.advanceTimersByTime(600);
    expect(resplit).toHaveBeenCalledTimes(1);
  });
});
