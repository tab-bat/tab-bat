import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t as texts } from '../../i18n';
import { fakeStrip, type FakeStrip } from '../../test/fake-strip';
import { TreeSync } from '../../tree/sync';
import { TestTree } from '../../tree/test-tree';
import { Tree } from '../../tree/tree';
import { PRIVATE_LIST, type TabNode, type WindowNode } from '../../tree/types';
import { testBackground } from '../test-background';

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  vi.spyOn(browser.system.display, 'getInfo').mockResolvedValue([] as never);
  vi.spyOn(browser.tabGroups, 'query').mockResolvedValue([] as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

async function withTree(build: (tree: TestTree) => void) {
  const t = await testBackground();
  const tree = new TestTree();
  build(tree);
  t.state.sync = new TreeSync(Tree.fromNodes(tree.nodes.values()), t.lists.treeOptions());
  return t;
}

/** Window w (1): a (1) open, b and c saved, a group g with the saved tab gt; window p private. */
const sample = (tree: TestTree) => {
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 1 });
  tree.tab('b', 'w');
  tree.tab('c', 'w');
  tree.group('g', 'w');
  tree.tab('gt', 'g');
  tree.window('s');
  tree.tab('st', 's');
  tree.window('p', { chromeWindowId: 3, listId: PRIVATE_LIST });
  tree.tab('pt', 'p', { chromeTabId: 30 });
  tree.tab('ps', 'p', { url: 'chrome://settings/' });
};

/**
 * The browser opens tabs into the strips (window 3 is private); `refuse` makes it refuse
 * addresses that match.
 */
function opensTabs(strip: FakeStrip, refuse: (url: string | undefined) => boolean = () => false) {
  vi.spyOn(browser.windows, 'get').mockImplementation((id: number) =>
    Promise.resolve({ id, incognito: id === 3 } as Browser.windows.Window),
  );
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  let next = 100;
  return vi.spyOn(browser.tabs, 'create').mockImplementation((properties) => {
    if (refuse(properties.url)) return Promise.reject(new Error('refused'));
    const id = next++;
    const tabs = strip.strips.get(properties.windowId!) ?? [];
    strip.strips.set(properties.windowId!, tabs);
    tabs.splice(properties.index ?? tabs.length, 0, id);
    strip.details(id, { url: properties.url });
    return browser.tabs.get(id);
  });
}

/** Where the window being opened is kept in the session (`opening.ts`). */
const OPENING_SESSION_KEY = 'openingWindow';

const restored = (t: { logged: { kind: string; data?: Record<string, unknown> }[] }) =>
  t.logged.filter((e) => e.kind === 'restore').map((e) => e.data?.node);

describe('a locked window', () => {
  it('does not open as a whole: it is shown with a note instead', async () => {
    const t = await withTree((tree) => {
      tree.window('lw', { locked: true, name: 'Notes' });
      tree.tab('lt', 'lw');
      tree.window('lo', { locked: true, chromeWindowId: 4 });
      tree.tab('lot', 'lo');
    });
    await t.actions.restore('lw');
    expect(await t.actions.openAllTabs('lo')).toBeUndefined();
    expect(t.views).toContainEqual({ type: 'reveal', nodeId: 'lw' });
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.lockedWindow('Notes'),
    });
    expect(t.logged.filter((e) => e.kind === 'locked')).toHaveLength(2);
  });
});

describe('a closed one-by-one window', () => {
  /** Window lw, one by one: p pinned (with active from before), a, b; tab by tab if asked. */
  const oneByOne =
    (extra: Partial<WindowNode> = {}) =>
    (tree: TestTree) => {
      tree.window('lw', { locked: true, name: 'Reading', ...extra });
      tree.tab('p', 'lw', { pinned: true, active: true });
      tree.tab('a', 'lw');
      tree.tab('b', 'lw');
    };
  /** The tabs the new browser window was filled with, pinned or not, and the one in front. */
  function opensWindow() {
    const strip = fakeStrip({ 9: [99] });
    const create = opensTabs(strip);
    vi.spyOn(browser.windows, 'create').mockResolvedValue({
      id: 9,
      incognito: false,
      tabs: [{ id: 99 }],
    } as never);
    return create;
  }

  it('opens with its pinned tabs and its next tab, which comes to the front', async () => {
    const t = await withTree(oneByOne({ nextOnClose: 'order' }));
    const create = opensWindow();
    await t.actions.restore('lw');
    expect(create.mock.calls.map(([p]) => [p.url, p.pinned])).toEqual([
      ['https://example.com/p', true],
      ['https://example.com/a', false],
    ]);
    const front = t.state.sync.tree.get('a');
    expect(front).toMatchObject({ chromeTabId: expect.any(Number) });
    expect(browser.tabs.update).toHaveBeenCalledWith((front as TabNode).chromeTabId, {
      active: true,
    });
    expect(t.state.sync.tree.get('b')).toMatchObject({ chromeTabId: null });
    expect(t.logged).toContainEqual({
      kind: 'one-by-one-open',
      data: { node: 'lw', pinned: 1, source: 'order' },
    });
  });

  it('finished after a stop on the way: its next tab comes to the front, not the pinned one', async () => {
    // The background stopped after the browser window (9, with its empty tab 99) was made.
    const t = await withTree((tree) => {
      oneByOne({ nextOnClose: 'order' })(tree);
      tree.window('nw', { chromeWindowId: 9 });
      tree.tab('empty', 'nw', { chromeTabId: 99, url: 'chrome://newtab/' });
    });
    opensTabs(fakeStrip({ 9: [99] }));
    await browser.storage.session.set({
      [OPENING_SESSION_KEY]: {
        windowNodeId: 'lw',
        tabs: ['p', 'a'],
        windowId: 9,
        emptyTabId: 99,
        front: 'a',
      },
    });
    await t.actions.resumeOpening([]);
    const front = t.state.sync.tree.get('a') as TabNode;
    expect(front.chromeTabId).toEqual(expect.any(Number));
    expect(t.state.sync.tree.get('p')).toMatchObject({ chromeTabId: expect.any(Number) });
    expect(browser.tabs.update).toHaveBeenCalledWith(front.chromeTabId, { active: true });
    expect(browser.tabs.update).not.toHaveBeenCalledWith(
      (t.state.sync.tree.get('p') as TabNode).chromeTabId,
      { active: true },
    );
  });

  it('not tab by tab: only its pinned tabs', async () => {
    const t = await withTree(oneByOne());
    const create = opensWindow();
    await t.actions.restore('lw');
    expect(create.mock.calls.map(([p]) => p.url)).toEqual(['https://example.com/p']);
  });

  it('tab by tab with no saved tab left but the pinned: those, and it is said', async () => {
    const t = await withTree((tree) => {
      tree.window('lw', { locked: true, nextOnClose: 'random' });
      tree.tab('p', 'lw', { pinned: true });
    });
    const create = opensWindow();
    await t.actions.restore('lw');
    expect(create.mock.calls.map(([p]) => p.url)).toEqual(['https://example.com/p']);
    expect(t.views).toContainEqual(
      expect.objectContaining({ type: 'notice', message: texts.background.nextTabDone }),
    );
  });

  it('opened by the browser start with no saved tab left: its pinned tabs, nothing said', async () => {
    const t = await withTree((tree) => {
      tree.window('lw', { locked: true, nextOnClose: 'order', openAtStart: true });
      tree.tab('p', 'lw', { pinned: true });
    });
    const create = opensWindow();
    // As the tracker wires the start's steps.
    await t.startDeps.open('lw');
    expect(create.mock.calls.map(([p]) => p.url)).toEqual(['https://example.com/p']);
    expect(t.views).not.toContainEqual(
      expect.objectContaining({ type: 'notice', message: texts.background.nextTabDone }),
    );
  });

  it('with nothing to open at all: said, no window', async () => {
    const t = await withTree((tree) => tree.window('lw', { locked: true, nextOnClose: 'order' }));
    const created = vi.spyOn(browser.windows, 'create');
    await t.actions.restore('lw');
    expect(created).not.toHaveBeenCalled();
    expect(t.views).toContainEqual(
      expect.objectContaining({ type: 'notice', message: texts.background.nextTabDone }),
    );
  });

  it('counts only those tabs before asking about many', async () => {
    const t = await withTree(oneByOne({ nextOnClose: 'order' }));
    expect(t.state.sync.tabsToOpen('lw')).toBe(2);
  });
});

describe('saved tabs added to an open window', () => {
  it('open at their places; others are passed over', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1], 3: [30] });
    const create = opensTabs(strip);
    const opened = await t.actions.openAddedTabs(['b', 'a', 'st', 'w', 'gt', 'gone']);
    expect(opened).toEqual(['b', 'gt']);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('one the browser refuses stays saved', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1], 3: [30] });
    opensTabs(strip, () => true);
    expect(await t.actions.openAddedTabs(['b'])).toEqual([]);
  });
});

describe("an open window's saved tabs", () => {
  it('all open, in tree order, as one step', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1], 3: [30] });
    opensTabs(strip);
    expect(await t.actions.openAllTabs('w')).toEqual({
      label: texts.background.tabsOpenedIn(texts.background.window, 3),
      labelLists: expect.any(Array) as unknown,
      close: ['b', 'c', 'gt'],
    });
    expect(strip.strips.get(1)?.slice(0, 3)).toEqual([1, 100, 101]);
  });

  it('none to open, or a saved window: no step', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1], 3: [30] });
    opensTabs(strip, () => true);
    expect(await t.actions.openAllTabs('w')).toBeUndefined();
    expect(await t.actions.openAllTabs('s')).toBeUndefined();
    // In a private window, a page that cannot open there stays saved, and that is said.
    expect(await t.actions.openAllTabs('p')).toBeUndefined();
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.notOpenedPrivately(['ps']),
    });
  });
});

describe('opening a saved tab', () => {
  it('at its place, in front, into its group', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1], 3: [30] });
    opensTabs(strip);
    await t.actions.restore('gt');
    expect(t.state.sync.tree.get('gt')).toMatchObject({ chromeTabId: 100 });
    expect(browser.tabs.update).toHaveBeenCalledWith(100, { active: true });
    expect(browser.windows.update).toHaveBeenCalledWith(1, { focused: true });
  });

  it('refused: said, or the private window keeps it saved', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1], 3: [30] });
    opensTabs(strip, () => true);
    await t.actions.restore('b');
    // The placeholder page was refused too.
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.tabNotOpened('b') });
    await t.actions.restore('ps');
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.notOpenedPrivately(['ps']),
    });
  });

  it('a group in an open window: its saved tabs, then the browser group', async () => {
    const t = await withTree((tree) => {
      sample(tree);
      tree.tab('gu', 'g', { chromeTabId: 2 });
      tree.note('gn', 'g');
    });
    const strip = fakeStrip({ 1: [1, 2], 3: [30] });
    opensTabs(strip);
    await t.actions.restore('g');
    expect(t.state.sync.tree.get('gt')).toMatchObject({ chromeTabId: 100 });
    expect(browser.windows.update).toHaveBeenCalledWith(1, { focused: true });
    // Nothing to open.
    await t.actions.restore('gone');
    expect(restored(t)).toEqual(['gone']);
  });
});

describe('the place of an opened tab', () => {
  it('before its next open neighbour, else after the previous one, else at the end', async () => {
    const t = await withTree(sample);
    fakeStrip({ 1: [1, 2, 3] });
    expect(await t.actions.tabIndexFor({ nextTabId: 2 })).toBe(1);
    expect(await t.actions.tabIndexFor({ previousTabId: 2 })).toBe(2);
    expect(await t.actions.tabIndexFor({})).toBeUndefined();
    expect(await t.actions.tabIndexFor({ nextTabId: 99 })).toBeUndefined();
  });
});

describe('opening a tab node', () => {
  it("a new tab page opens as the browser's own; an address that may not opens as the placeholder", async () => {
    const t = await withTree((tree) => {
      tree.window('w', { chromeWindowId: 1 });
      tree.tab('n', 'w', { url: 'chrome://newtab/' });
      tree.tab('js', 'w', { url: 'javascript:alert(1)' });
    });
    const strip = fakeStrip({ 1: [] });
    const create = opensTabs(strip);
    const node = (id: string) =>
      t.state.sync.tree.get(id) as Parameters<typeof t.actions.openTab>[0];
    expect(await t.actions.openTab(node('n'), 1)).toMatchObject({ placeholder: false });
    expect(create.mock.calls[0]![0].url).toBeUndefined();
    expect(await t.actions.openTab(node('js'), 1)).toMatchObject({ placeholder: true });
    expect(create.mock.calls[1]![0].url).toContain('placeholder');
    // The placeholder refused as well: it stays saved.
    create.mockRejectedValue(new Error('refused'));
    expect(await t.actions.openTab(node('js'), 1)).toBeUndefined();
  });

  it('a file the browser may not read opens as the placeholder that says so', async () => {
    const t = await withTree((tree) => {
      tree.window('w', { chromeWindowId: 1 });
      tree.tab('f', 'w', { url: 'file:///home/notes.txt' });
    });
    const strip = fakeStrip({ 1: [] });
    const create = opensTabs(strip, (url) => url?.startsWith('file:') ?? false);
    vi.spyOn(browser.extension, 'isAllowedFileSchemeAccess').mockResolvedValue(false as never);
    const node = t.state.sync.tree.get('f') as Parameters<typeof t.actions.openTab>[0];
    expect(await t.actions.openTab(node, 1)).toMatchObject({ placeholder: true });
    expect(create.mock.calls.at(-1)![0].url).toContain('file-access');
  });

  it('into a private window: refused stays saved; one that opened elsewhere closes again', async () => {
    const t = await withTree(sample);
    const strip = fakeStrip({ 1: [1], 3: [30] });
    const create = opensTabs(strip, () => true);
    const node = t.state.sync.tree.get('pt') as Parameters<typeof t.actions.openTab>[0];
    const staySaved: string[] = [];
    expect(await t.actions.openTab({ ...node, chromeTabId: null }, 3, undefined, staySaved)).toBe(
      undefined,
    );
    expect(staySaved).toEqual(['pt']);
    // The browser put it into window 1 instead.
    create.mockResolvedValue({ id: 50, windowId: 1, index: 0, url: node.url } as never);
    const remove = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    expect(await t.actions.openTab({ ...node, chromeTabId: null }, 3, undefined, staySaved)).toBe(
      undefined,
    );
    expect(remove).toHaveBeenCalledWith(50);
    expect(staySaved).toEqual(['pt', 'pt']);
    // The browser gives nothing back: stays saved.
    create.mockResolvedValue(undefined as never);
    expect(await t.actions.openTab({ ...node, chromeTabId: null }, 3)).toBeUndefined();
  });
});

describe('opening a saved window', () => {
  function makesWindow(id: number) {
    return vi
      .spyOn(browser.windows, 'create')
      .mockResolvedValue({ id, incognito: false, tabs: [{ id: 99 }] } as never);
  }

  it('open on another device too: said; full screen comes back as such only on a Mac', async () => {
    const t = await withTree((tree) => {
      tree.window('s', { state: 'fullscreen' });
      tree.tab('st', 's');
    });
    const strip = fakeStrip({ 9: [99] });
    opensTabs(strip);
    makesWindow(9);
    t.state.openOnOthers.set('s', ['Laptop']);
    const platform = vi
      .spyOn(browser.runtime, 'getPlatformInfo')
      .mockResolvedValue({ os: 'mac' } as never);
    await t.actions.restore('s');
    expect(t.views).toContainEqual({
      type: 'notice',
      message: texts.background.windowMirrored('Laptop'),
    });
    expect(browser.windows.update).toHaveBeenCalledWith(9, { state: 'fullscreen' });
    // Elsewhere, or unknown: maximized.
    const u = await withTree((tree) => {
      tree.window('s', { state: 'fullscreen' });
      tree.tab('st', 's');
    });
    fakeStrip({ 9: [99] });
    makesWindow(9);
    platform.mockRejectedValue(new Error('unknown'));
    await u.actions.restore('s');
    expect(browser.windows.update).toHaveBeenCalledWith(9, { state: 'maximized' });
  });

  it('a window the browser refuses stays saved, and that is said', async () => {
    const t = await withTree((tree) => {
      tree.window('s');
      tree.tab('st', 's');
    });
    vi.spyOn(browser.windows, 'create').mockRejectedValue(new Error('refused'));
    await t.actions.restore('s');
    expect(t.views).toContainEqual({ type: 'notice', message: texts.background.windowNotOpened });
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: null });
  });

  it('its record is forgotten once saved, but not the record of a window opened after it', async () => {
    const kept = async () =>
      (await browser.storage.session.get(OPENING_SESSION_KEY))[OPENING_SESSION_KEY];
    const build = (tree: TestTree) => {
      tree.window('s');
      tree.tab('st', 's');
    };
    const t = await withTree(build);
    opensTabs(fakeStrip({ 9: [99] }));
    makesWindow(9);
    await t.actions.restore('s');
    await t.settle();
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: 9 });
    expect(await kept()).toBeUndefined();

    // A second window is being opened before the first one's record is forgotten: the
    // record is the second one's now, and a stop on its way still needs it.
    const u = await withTree(build);
    opensTabs(fakeStrip({ 9: [99] }));
    const second = { windowNodeId: 'other', tabs: ['ot'] };
    makesWindow(9);
    // While the first one's tabs open (the browser is asked about its window by then).
    const asked = vi.spyOn(browser.windows, 'get').mockImplementation(async (id: number) => {
      await browser.storage.session.set({ [OPENING_SESSION_KEY]: second });
      return { id, incognito: false } as Browser.windows.Window;
    });
    await u.actions.restore('s');
    await u.settle();
    expect(asked).toHaveBeenCalled();
    expect(u.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: 9 });
    expect(await kept()).toEqual(second);
  });

  it('only the tabs that open take the empty tab’s place; it stays while none did', async () => {
    const t = await withTree((tree) => {
      tree.window('s');
      tree.tab('st', 's');
    });
    const strip = fakeStrip({ 9: [99] });
    opensTabs(strip, () => true);
    makesWindow(9);
    const remove = vi.spyOn(browser.tabs, 'remove').mockResolvedValue();
    await t.actions.restore('s');
    expect(remove).not.toHaveBeenCalled();
  });
});
