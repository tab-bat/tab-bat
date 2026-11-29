import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t as texts } from '../../i18n';
import { fakeStrip } from '../../test/fake-strip';
import { TreeSync } from '../../tree/sync';
import { TestTree } from '../../tree/test-tree';
import { Tree } from '../../tree/tree';
import { testBackground } from '../test-background';

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
});

/** A started background with this tree. */
async function withTree(build: (tree: TestTree) => void) {
  const t = await testBackground();
  const tree = new TestTree();
  build(tree);
  t.state.sync = new TreeSync(Tree.fromNodes(tree.nodes.values()), t.lists.treeOptions());
  return t;
}

/** Window w (browser window 1): a (tab 1) with b (2) and c (3) below it; d (4) after it. */
const sample = (tree: TestTree) => {
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 1, active: true });
  tree.tab('b', 'a', { chromeTabId: 2 });
  tree.tab('c', 'a', { chromeTabId: 3 });
  tree.tab('d', 'w', { chromeTabId: 4 });
};

const tabOf = (tab: Partial<Browser.tabs.Tab>) => tab as Browser.tabs.Tab;
const DRAGGING = 'Tabs cannot be edited right now (user may be dragging a tab).';

describe('names of entries', () => {
  it('each kind by its own name, with a word for what has none', async () => {
    const t = await withTree((tree) => {
      tree.window('w');
      tree.window('named', { name: 'Work' });
      tree.tab('tab', 'w', { title: 'Page' });
      tree.note('note', 'w', { text: 'First\nsecond' });
      tree.note('empty', 'w', { text: '' });
      tree.separator('line');
      tree.separator('heading', undefined, { text: 'Trips' });
      tree.group('g', 'w');
      tree.group('titled', 'w', { title: 'Reading' });
    });
    const titleOf = t.actions.titleOf;
    expect(titleOf('w')).toBe(texts.background.window);
    expect(titleOf('named')).toBe('Work');
    expect(titleOf('tab')).toBe('Page');
    expect(titleOf('note')).toBe('First');
    expect(titleOf('empty')).toBe(texts.background.note);
    expect(titleOf('line')).toBe(texts.background.separator);
    expect(titleOf('heading')).toBe('Trips');
    expect(titleOf('g')).toBe(texts.background.group);
    expect(titleOf('titled')).toBe('Reading');
    expect(titleOf('gone')).toBe('');
  });
});

describe('windows that took on a saved window', () => {
  it('are said, and make a step; none, no step', async () => {
    const t = await withTree((tree) => tree.window('w', { name: 'Work' }));
    expect(t.actions.adoptedStep()).toBeUndefined();
    vi.spyOn(t.state.sync, 'takeAdopted').mockReturnValue(['w']);
    const names = texts.background.quoted('Work');
    expect(t.actions.adoptedStep()).toEqual({ label: texts.background.windowsRecognized(names) });
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.windowAdopted(names),
    });
  });
});

describe('a new tab below a tab', () => {
  it('opens right after it, in front, and its window comes to the front', async () => {
    const t = await withTree(sample);
    fakeStrip({ 1: [1, 2, 3, 4] });
    const create = vi
      .spyOn(browser.tabs, 'create')
      .mockResolvedValue(tabOf({ id: 9, windowId: 1, index: 1 }) as never);
    const focus = vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
    await t.actions.openTabBelow(1);
    expect(create).toHaveBeenCalledWith({ windowId: 1, index: 1, openerTabId: 1, active: true });
    expect(t.state.openingBelow).toBeUndefined();
    expect(focus).toHaveBeenCalledWith(1, { focused: true });
    await t.settle();
  });

  it('nothing for a tab that is gone', async () => {
    const t = await withTree(sample);
    fakeStrip({ 1: [1] });
    const create = vi.spyOn(browser.tabs, 'create');
    await t.actions.openTabBelow(99);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('the current tab', () => {
  it('of the window that had the focus, else of the one the browser used last', async () => {
    const t = await withTree(sample);
    const query = vi
      .spyOn(browser.tabs, 'query')
      .mockResolvedValue([tabOf({ id: 4, windowId: 1 })] as never);
    t.state.focusedWindowId = 1;
    expect((await t.actions.currentTab())?.id).toBe(4);
    expect(query).toHaveBeenCalledWith({ active: true, windowId: 1 });
    query.mockRejectedValue(new Error('No window with id: 1'));
    const last = vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({
      tabs: [tabOf({ id: 1, active: false }), tabOf({ id: 2, active: true })],
    } as never);
    expect((await t.actions.currentTab())?.id).toBe(2);
    t.state.focusedWindowId = undefined;
    last.mockRejectedValue(new Error('no window'));
    expect(await t.actions.currentTab()).toBeUndefined();
  });

  it("a new tab at its window's end, or below it", async () => {
    const t = await withTree(sample);
    const last = vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({
      tabs: [tabOf({ id: 1, windowId: 1, active: true })],
    } as never);
    const create = vi
      .spyOn(browser.tabs, 'create')
      .mockResolvedValue(tabOf({ id: 9, windowId: 1 }) as never);
    await t.actions.newTabAtEnd();
    expect(create).toHaveBeenLastCalledWith({ windowId: 1, active: true });
    expect(t.state.openingAtEnd).toBe(false);
    fakeStrip({ 1: [1, 2, 3, 4] });
    vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
    await t.actions.newTabBelowCurrent();
    expect(create).toHaveBeenLastCalledWith({
      windowId: 1,
      index: 1,
      openerTabId: 1,
      active: true,
    });
    // No window: nothing opens.
    last.mockResolvedValue({ tabs: [] } as never);
    create.mockClear();
    await t.actions.newTabAtEnd();
    await t.actions.newTabBelowCurrent();
    expect(create).not.toHaveBeenCalled();
    await t.settle();
  });
});

describe('a blank new tab next to the tab it came from', () => {
  const blank = (id: number, extra: Partial<Browser.tabs.Tab> = {}) =>
    tabOf({ id, windowId: 1, url: 'chrome://newtab/', ...extra });

  it('goes right after it, and below it in the tree', async () => {
    const t = await withTree(sample);
    t.state.newTabBelow = true;
    const strip = fakeStrip({ 1: [1, 2, 3, 4, 9] });
    expect(await t.actions.arrangeNewTab(blank(9), 1)).toBe(true);
    expect(strip.strips.get(1)).toEqual([1, 9, 2, 3, 4]);
    expect(t.state.following.has(9)).toBe(true);
  });

  it("stays where it is when it is there already; Firefox's about:blank counts", async () => {
    const t = await withTree(sample);
    t.state.newTabBelow = true;
    const strip = fakeStrip({ 1: [1, 9, 2] });
    expect(await t.actions.arrangeNewTab(blank(9, { url: 'about:blank' }), 1)).toBe(true);
    expect(strip.moves).toEqual([]);
    // A tab further left goes right after it, too.
    fakeStrip({ 1: [9, 1, 2] });
    expect(await t.actions.arrangeNewTab(blank(9), 1)).toBe(true);
  });

  it('a move the browser refuses leaves the tab as it is', async () => {
    const t = await withTree(sample);
    t.state.newTabBelow = true;
    const strip = fakeStrip({ 1: [1, 2, 9] });
    strip.refuseMove(9, 'refused');
    expect(await t.actions.arrangeNewTab(blank(9), 1)).toBe(true);
    expect(t.state.following.has(9)).toBe(false);
  });

  it('not when switched off, for a page, or another window, or tabs that are gone', async () => {
    const t = await withTree(sample);
    fakeStrip({ 1: [1, 9], 2: [5] });
    expect(await t.actions.arrangeNewTab(blank(9), 1)).toBe(false);
    t.state.newTabBelow = true;
    expect(await t.actions.arrangeNewTab(blank(9), undefined)).toBe(false);
    expect(await t.actions.arrangeNewTab(tabOf({ windowId: 1, url: 'chrome://newtab/' }), 1)).toBe(
      false,
    );
    expect(await t.actions.arrangeNewTab(blank(9, { url: 'https://example.com/' }), 1)).toBe(false);
    // about:blank a page opened is a page.
    expect(await t.actions.arrangeNewTab(blank(9, { url: 'about:blank', openerTabId: 1 }), 1)).toBe(
      false,
    );
    expect(await t.actions.arrangeNewTab(blank(9, { pendingUrl: 'chrome://newtab/' }), 5)).toBe(
      false,
    );
    expect(await t.actions.arrangeNewTab(blank(9), 77)).toBe(false);
    expect(await t.actions.arrangeNewTab(blank(8), 1)).toBe(false);
  });
});

describe('tabs pulled along behind a dragged tab', () => {
  it('come as one block right after it, in order, moved one by one', async () => {
    const t = await withTree(sample);
    // a was dragged behind d (to the right): several tabs moved at once would mix up.
    const strip = fakeStrip({ 1: [2, 3, 4, 1] });
    await t.actions.pullTabsAlong(1);
    expect(strip.strips.get(1)).toEqual([4, 1, 2, 3]);
    expect(strip.moves.every((move) => typeof move.ids === 'number')).toBe(true);
    expect(t.state.following.has(2)).toBe(true);
    expect(t.state.following.has(3)).toBe(true);
  });

  it('come along to the left as well', async () => {
    const t = await withTree(sample);
    // a was dragged to the front, before d, its tabs left behind d.
    const strip = fakeStrip({ 1: [1, 4, 2, 3] });
    await t.actions.pullTabsAlong(1);
    expect(strip.strips.get(1)).toEqual([1, 2, 3, 4]);
  });

  it('wait for the drop', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [2, 3, 4, 1] });
    strip.refuseMove(1, DRAGGING, 1);
    await t.actions.pullTabsAlong(1);
    expect(strip.strips.get(1)).toEqual([4, 1, 2, 3]);
  });

  it('stay when already behind it, or when it was dragged in among them', async () => {
    const t = await withTree(sample);
    const behind = fakeStrip({ 1: [1, 2, 3, 4] });
    await t.actions.pullTabsAlong(1);
    expect(behind.strips.get(1)).toEqual([1, 2, 3, 4]);
    const among = fakeStrip({ 1: [2, 1, 3, 4] });
    await t.actions.pullTabsAlong(1);
    expect(among.strips.get(1)).toEqual([2, 1, 3, 4]);
  });

  it('stay for a tab without tabs below, one that is gone, or a move refused otherwise', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [2, 3, 4, 1] });
    await t.actions.pullTabsAlong(4);
    await t.actions.pullTabsAlong(99);
    strip.refuseMove(1, 'Tab is pinned', 1);
    await t.actions.pullTabsAlong(1);
    expect(strip.strips.get(1)).toEqual([2, 3, 4, 1]);
    // The tab is gone once dropped: nothing to pull along.
    const get = vi.spyOn(browser.tabs, 'get');
    const real = get.getMockImplementation()!;
    let calls = 0;
    get.mockImplementation((id) =>
      ++calls > 1 ? Promise.reject(new Error('gone')) : real(id, undefined as never),
    );
    await t.actions.pullTabsAlong(1);
    expect(strip.strips.get(1)).toEqual([2, 3, 4, 1]);
  });

  it('stay when they are in another window, and a block the browser refuses is let go', async () => {
    const t = await withTree(sample);
    const apart = fakeStrip({ 1: [4, 1], 2: [2, 3] });
    await t.actions.pullTabsAlong(1);
    expect(apart.strips.get(1)).toEqual([4, 1]);
    const strip = fakeStrip({ 1: [2, 3, 4, 1] });
    strip.refuseMove(2, 'refused');
    await t.actions.pullTabsAlong(1);
    expect(t.state.following.has(2)).toBe(false);
    expect(t.state.following.has(3)).toBe(false);
  });
});

describe('the active tab', () => {
  it('of the window used last, as the views are told', async () => {
    const t = await withTree(sample);
    const last = vi.spyOn(browser.windows, 'getLastFocused').mockResolvedValue({ id: 1 } as never);
    expect(await t.actions.activeTab()).toEqual({ nodeId: 'a' });
    await t.actions.reportActiveTab();
    expect(t.views).toContainEqual({ type: 'active-tab', nodeId: 'a' });
    t.views.length = 0;
    // Told once; again only when asked to show it.
    await t.actions.reportActiveTab();
    expect(t.views).toEqual([]);
    await t.actions.reportActiveTab({ reveal: true });
    expect(t.views).toEqual([{ type: 'active-tab', nodeId: 'a', reveal: true }]);
    last.mockResolvedValue({ id: 7 } as never);
    expect(await t.actions.activeTab()).toEqual({});
    last.mockRejectedValue(new Error('no window'));
    expect(await t.actions.activeTab()).toEqual({});
  });
});

describe('bringing an entry to the front', () => {
  it('its window, or its tab and then its window; nothing for a saved one', async () => {
    const t = await withTree((tree) => {
      sample(tree);
      tree.tab('saved', 'w');
    });
    const focus = vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
    const show = vi
      .spyOn(browser.tabs, 'update')
      .mockResolvedValue(tabOf({ id: 4, windowId: 1 }) as never);
    await t.actions.activate('w');
    expect(focus).toHaveBeenLastCalledWith(1, { focused: true });
    focus.mockClear();
    await t.actions.activate('d');
    expect(show).toHaveBeenCalledWith(4, { active: true });
    expect(focus).toHaveBeenCalledWith(1, { focused: true });
    focus.mockClear();
    show.mockResolvedValue(undefined as never);
    await t.actions.activate('d');
    await t.actions.activate('saved');
    expect(focus).not.toHaveBeenCalled();
  });
});

describe('reading a window again', () => {
  it('the tree follows the browser window; nothing for one that is gone', async () => {
    const t = await withTree((tree) => tree.window('w', { chromeWindowId: 1 }));
    t.browserModel.open(1, false);
    t.browserModel.addTab(1, 5, 'https://example.com/new');
    await t.actions.syncWindowById(1);
    expect(t.state.sync.nodeOfTab(5)).toBeDefined();
    await t.actions.syncWindowById(2);
  });
});
