/** The browser following another device: the tab strip's order, addresses, the tab in front. */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { fakeStrip } from '../../test/fake-strip';
import { TreeSync } from '../../tree/sync';
import { TestTree } from '../../tree/test-tree';
import { Tree } from '../../tree/tree';
import { testBackground } from '../test-background';

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
});

async function withTree(build: (tree: TestTree) => void) {
  const t = await testBackground();
  const tree = new TestTree();
  build(tree);
  t.state.sync = new TreeSync(Tree.fromNodes(tree.nodes.values()), t.lists.treeOptions());
  return t;
}

const nothing = { added: [], navigated: [], activated: [] };

describe('the tab strip follows the order from elsewhere', () => {
  it('tabs move one by one into the tree order', async () => {
    const t = await withTree((tree) => {
      tree.window('w', { chromeWindowId: 1 });
      tree.tab('a', 'w', { chromeTabId: 1 });
      tree.tab('b', 'w', { chromeTabId: 2 });
      tree.tab('c', 'w', { chromeTabId: 3 });
      tree.window('saved');
    });
    const strip = fakeStrip({ 1: [3, 1, 2] });
    await t.actions.followRoom(nothing);
    expect(strip.strips.get(1)).toEqual([1, 2, 3]);
    expect(t.state.following.has(3)).toBe(true);
    expect(t.logged).toContainEqual({
      kind: 'rooms-followed',
      data: { opened: 0, navigated: 0, moved: 1 },
    });
  });

  it('not in a window with tab groups, and a tab that went meanwhile is passed over', async () => {
    const t = await withTree((tree) => {
      tree.window('w', { chromeWindowId: 1 });
      tree.group('g', 'w', { chromeGroupId: 4 });
      tree.tab('a', 'g', { chromeTabId: 1 });
      tree.tab('b', 'w', { chromeTabId: 2 });
      tree.window('v', { chromeWindowId: 2 });
      tree.tab('c', 'v', { chromeTabId: 3 });
      tree.tab('d', 'v', { chromeTabId: 4 });
    });
    const strip = fakeStrip({ 1: [2, 1], 2: [4, 3] });
    strip.refuseMove(true, 'No tab with id');
    await t.actions.followRoom(nothing);
    expect(strip.strips.get(1)).toEqual([2, 1]);
    expect(strip.moves.map((move) => move.ids)).toEqual([4]);
    expect(t.logged.some((entry) => entry.kind === 'rooms-followed')).toBe(true);
  });
});

describe('the tab in front follows, if wished', () => {
  const sample = (tree: TestTree) => {
    tree.window('w', { chromeWindowId: 1, activeTab: 'b' });
    tree.tab('a', 'w', { chromeTabId: 1, active: true });
    tree.tab('b', 'w', { chromeTabId: 2 });
    tree.window('front', { chromeWindowId: 2, activeTab: 'c' });
    tree.tab('c', 'front', { chromeTabId: 3, active: true });
    tree.window('none', { chromeWindowId: 3 });
    tree.window('saved', { activeTab: 's' });
    tree.tab('s', 'saved');
  };

  it('the tab in front there comes to the front here', async () => {
    const t = await withTree(sample);
    fakeStrip({ 1: [1, 2], 2: [3], 3: [] });
    const update = vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
    t.state.mirrorActive = true;
    await t.actions.followRoom({ ...nothing, activated: ['w', 'front', 'none', 'saved', 'a'] });
    expect(update.mock.calls).toEqual([[2, { active: true }]]);
  });

  it('not unless wished; a tab that is gone is no failure', async () => {
    const t = await withTree(sample);
    fakeStrip({ 1: [1, 2], 2: [3], 3: [] });
    const update = vi.spyOn(browser.tabs, 'update').mockRejectedValue(new Error('gone'));
    await t.actions.followRoom({ ...nothing, activated: ['w'] });
    expect(update).not.toHaveBeenCalled();
    t.state.mirrorActive = true;
    await t.actions.followRoom({ ...nothing, activated: ['w'] });
    expect(update).toHaveBeenCalled();
  });
});

describe('addresses follow', () => {
  const sample = (tree: TestTree) => {
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('a', 'w', { chromeTabId: 1, url: 'https://example.com/new' });
    tree.tab('same', 'w', { chromeTabId: 2, url: 'https://example.com/same' });
    tree.tab('blank', 'w', { chromeTabId: 3, url: 'about:newtab' });
    tree.tab('code', 'w', { chromeTabId: 4, url: 'javascript:alert(1)' });
    tree.tab('saved', 'w');
  };

  it('once, only to web pages, and not for the blank new tab of another browser', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1, 2, 3, 4] });
    strip.details(1, { url: 'https://example.com/old' });
    strip.details(2, { url: 'https://example.com/same' });
    strip.details(3, { url: 'chrome://newtab/' });
    strip.details(4, { url: 'https://example.com/before' });
    const update = vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
    t.state.openWarning = 10;
    const navigated = ['a', 'same', 'blank', 'code', 'saved', 'gone', 'w'];
    await t.actions.followRoom({ ...nothing, navigated });
    expect(update.mock.calls).toEqual([[1, { url: 'https://example.com/new' }]]);
    // Not again right away: no redirects back and forth.
    await t.actions.followRoom({ ...nothing, navigated: ['a'] });
    expect(update).toHaveBeenCalledTimes(1);
    // A tab that is gone is passed over.
    const u = await withTree(sample);
    fakeStrip({ 1: [2] });
    await u.actions.followRoom({ ...nothing, navigated: ['a'] });
  });
});

describe('deleted elsewhere', () => {
  it('nothing to close: nothing happens', async () => {
    const t = await withTree(() => undefined);
    const enqueue = vi.spyOn(t.commit, 'enqueue');
    t.actions.closeDeletedElsewhere({ windows: [], tabs: [] });
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('only tabs: closed quietly after a backup, no window', async () => {
    const t = await withTree((tree) => {
      tree.window('w', { chromeWindowId: 1 });
      tree.tab('a', 'w', { chromeTabId: 1 });
      tree.tab('b', 'w');
    });
    t.state.openWarning = 10;
    const removeTabs = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    const removeWindow = vi.spyOn(browser.windows, 'remove');
    t.actions.closeDeletedElsewhere({ windows: [], tabs: [1] });
    await t.settle();
    expect(removeTabs).toHaveBeenCalledWith([1]);
    expect(removeWindow).not.toHaveBeenCalled();
    expect(t.state.quietTabs.has(1)).toBe(true);
  });
});
