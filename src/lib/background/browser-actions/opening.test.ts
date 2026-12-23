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
import { WINDOW_CREATE_MS, type Timer } from '../time-limit';

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
  vi.spyOn(browser.system.display, 'getInfo').mockResolvedValue([] as never);
  vi.spyOn(browser.tabGroups, 'query').mockResolvedValue([] as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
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
  /**
   * The new browser window (9): created with the tab that comes to the front (99); the others
   * open into it. Returns the addresses it opened with, the window's own first.
   */
  function opensWindow() {
    const strip = fakeStrip({ 9: [99] });
    const create = opensTabs(strip);
    vi.mocked(browser.tabs.update).mockImplementation((id, properties) =>
      Promise.resolve({ id, ...properties } as never),
    );
    const createWindow = vi.spyOn(browser.windows, 'create').mockImplementation((data) =>
      Promise.resolve({
        id: 9,
        incognito: false,
        tabs: [{ id: 99, windowId: 9, url: data?.url, pinned: false }],
      } as never),
    );
    return {
      urls: () => [
        ...createWindow.mock.calls.map(([data]) => data?.url),
        ...create.mock.calls.map(([p]) => p.url),
      ],
    };
  }

  it('shown with its note also when the tree window does not come in time', async () => {
    const waiting: (() => void)[] = [];
    const t = await withTree(
      (tree) => {
        tree.window('lw', { locked: true });
        tree.tab('a', 'lw');
      },
      {
        timer: (run) => {
          waiting.push(run);
          return () => undefined;
        },
        showTreeWindow: () => new Promise(() => undefined),
      },
    );
    const refusing = t.actions.restore('lw');
    await vi.waitFor(() => expect(waiting).toHaveLength(1));
    waiting[0]!();
    await refusing;
    expect(t.views).toContainEqual({ type: 'reveal', nodeId: 'lw' });
  });

  it('opens with its pinned tabs and its next tab, which comes to the front', async () => {
    const t = await withTree(oneByOne({ nextOnClose: 'order' }));
    const opened = opensWindow();
    await t.actions.restore('lw');
    // The window is created with the next tab, which comes to the front; the pinned tab
    // opens to its left, pinned.
    expect(opened.urls()).toEqual(['https://example.com/a', 'https://example.com/p']);
    expect(browser.windows.create).toHaveBeenCalledTimes(1);
    expect(vi.mocked(browser.tabs.create).mock.calls[0]![0]).toMatchObject({
      index: 0,
      pinned: true,
    });
    expect(t.state.sync.tree.get('p')).toMatchObject({ chromeTabId: 100 });
    const front = t.state.sync.tree.get('a');
    expect(front).toMatchObject({ chromeTabId: 99 });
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
    const opened = opensWindow();
    await t.actions.restore('lw');
    expect(opened.urls()).toEqual(['https://example.com/p']);
  });

  it('tab by tab with no saved tab left but the pinned: those, and it is said', async () => {
    const t = await withTree((tree) => {
      tree.window('lw', { locked: true, nextOnClose: 'random' });
      tree.tab('p', 'lw', { pinned: true });
    });
    const opened = opensWindow();
    await t.actions.restore('lw');
    expect(opened.urls()).toEqual(['https://example.com/p']);
    expect(t.views).toContainEqual(
      expect.objectContaining({ type: 'notice', message: texts.background.nextTabDone }),
    );
  });

  it('opened by the browser start with no saved tab left: its pinned tabs, nothing said', async () => {
    const t = await withTree((tree) => {
      tree.window('lw', { locked: true, nextOnClose: 'order', openAtStart: true });
      tree.tab('p', 'lw', { pinned: true });
    });
    const opened = opensWindow();
    // As the tracker wires the start's steps.
    await t.startDeps.open('lw');
    expect(opened.urls()).toEqual(['https://example.com/p']);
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
      label: texts.background.tabsOpened(3),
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

describe('a saved window opens with the tab that comes to the front', () => {
  /** Saved window s: f, m (active when it closed), l; addresses as given. */
  const savedWindow =
    (urls: { f?: string; m?: string } = {}, extra: Partial<WindowNode> = {}) =>
    (tree: TestTree) => {
      tree.window('s', extra);
      tree.tab('f', 's', urls.f !== undefined ? { url: urls.f } : {});
      tree.tab('m', 's', { active: true, ...(urls.m !== undefined ? { url: urls.m } : {}) });
      tree.tab('l', 's');
    };

  /**
   * The browser: a window (9) comes with the tab it is created with (99), the address asked
   * for or a new tab page; `refuse` makes it refuse addresses, for windows and tabs alike.
   */
  function browserWith(refuse: (url: string | undefined) => boolean = () => false) {
    const strip = fakeStrip({});
    const create = opensTabs(strip, refuse);
    const createWindow = vi.spyOn(browser.windows, 'create').mockImplementation((data) => {
      const url = typeof data?.url === 'string' ? data.url : undefined;
      if (url !== undefined && refuse(url)) return Promise.reject(new Error('refused'));
      strip.strips.set(9, [99]);
      strip.details(99, { url: url ?? 'chrome://newtab/' });
      return Promise.resolve({
        id: 9,
        incognito: false,
        tabs: [{ id: 99, windowId: 9, url: url ?? 'chrome://newtab/', pinned: false }],
      } as never);
    });
    const remove = vi.spyOn(browser.tabs, 'remove').mockResolvedValue(undefined);
    const session = vi.spyOn(browser.storage.session, 'set');
    return { strip, create, createWindow, remove, session };
  }
  const urls = (create: ReturnType<typeof browserWith>['create']) =>
    create.mock.calls.map(([p]) => [p.url, p.index]);

  it('created with it, the tabs before it to its left, the others after: none created and removed', async () => {
    const t = await withTree(savedWindow());
    const { strip, create, createWindow, remove, session } = browserWith();
    await t.actions.restore('s');
    expect(createWindow).toHaveBeenCalledTimes(1);
    expect(createWindow.mock.calls[0]![0]).toMatchObject({ url: 'https://example.com/m' });
    expect(urls(create)).toEqual([
      ['https://example.com/f', 0],
      ['https://example.com/l', undefined],
    ]);
    expect(remove).not.toHaveBeenCalled();
    expect(strip.strips.get(9)).toEqual([100, 99, 101]);
    // Each entry has its own tab, in its order; the one in front stays in front.
    expect(t.state.sync.tree.get('f')).toMatchObject({ chromeTabId: 100 });
    expect(t.state.sync.tree.get('m')).toMatchObject({ chromeTabId: 99 });
    expect(t.state.sync.tree.get('l')).toMatchObject({ chromeTabId: 101 });
    expect(t.state.sync.tree.childrenOf('s').map((n) => n.id)).toEqual(['f', 'm', 'l']);
    expect(browser.tabs.update).toHaveBeenCalledWith(99, { active: true });
    // Remembered without an empty tab, with the tab it came with, for a stop on the way.
    const records = session.mock.calls.map(
      ([items]) => (items as Record<string, { emptyTabId?: number | null }>)[OPENING_SESSION_KEY],
    );
    expect(records.at(-1)).toMatchObject({ windowId: 9, emptyTabId: null, firstTabId: 99 });
    expect(t.logged).toContainEqual(
      expect.objectContaining({
        kind: 'window-placed',
        data: expect.objectContaining({ withFirstTab: true }),
      }),
    );
  });

  it("a new tab page in front: the window comes with the browser's own, which is that entry", async () => {
    const t = await withTree(savedWindow({ m: 'chrome://newtab/' }));
    const { createWindow, remove } = browserWith();
    await t.actions.restore('s');
    expect(createWindow.mock.calls[0]![0]).not.toHaveProperty('url');
    expect(remove).not.toHaveBeenCalled();
    expect(t.state.sync.tree.get('m')).toMatchObject({ chromeTabId: 99 });
  });

  it('its address refused: created empty as before, the tab as the placeholder page, the empty tab closed', async () => {
    const t = await withTree(savedWindow());
    const { create, createWindow, remove } = browserWith((url) => url === 'https://example.com/m');
    const warn = vi.mocked(console.warn);
    await t.actions.restore('s');
    // Asked with the address once (not again elsewhere: the place is not what was refused),
    // then empty.
    expect(createWindow.mock.calls.map(([data]) => data?.url)).toEqual([
      'https://example.com/m',
      undefined,
    ]);
    expect(warn.mock.calls.map(([text]) => text)).not.toContain(
      'Tab-Bat: window position rejected',
    );
    expect(urls(create).map(([url]) => url)).toEqual([
      'https://example.com/f',
      'https://example.com/m',
      expect.stringContaining('placeholder.html'),
      'https://example.com/l',
    ]);
    expect(remove).toHaveBeenCalledWith(99);
    expect(t.state.sync.tree.get('m')).toMatchObject({ chromeTabId: 101 });
  });

  it('the one in front opens as the placeholder page: created with the first tab instead', async () => {
    const t = await withTree(savedWindow({ m: 'javascript:alert(1)' }));
    const { create, createWindow, remove } = browserWith();
    await t.actions.restore('s');
    expect(createWindow).toHaveBeenCalledTimes(1);
    expect(createWindow.mock.calls[0]![0]).toMatchObject({ url: 'https://example.com/f' });
    expect(create.mock.calls[0]![0].url).toContain('placeholder.html');
    expect(remove).not.toHaveBeenCalled();
    expect(t.state.sync.tree.get('f')).toMatchObject({ chromeTabId: 99 });
    // The placeholder page of m comes to the front.
    expect(browser.tabs.update).toHaveBeenCalledWith(100, { active: true });
  });

  it('neither it nor the first can open with the window: created empty as before', async () => {
    const t = await withTree(savedWindow({ f: 'javascript:alert(1)', m: 'javascript:alert(2)' }));
    const { createWindow, remove } = browserWith();
    await t.actions.restore('s');
    expect(createWindow).toHaveBeenCalledTimes(1);
    expect(createWindow.mock.calls[0]![0]).not.toHaveProperty('url');
    expect(remove).toHaveBeenCalledWith(99);
  });

  it('a private window the browser makes without handing it back: said, no second window', async () => {
    const t = await withTree(savedWindow({}, { listId: PRIVATE_LIST }));
    const { create, createWindow } = browserWith();
    createWindow.mockResolvedValue(undefined as never);
    await t.actions.restore('s');
    expect(createWindow).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
    expect(t.views).toContainEqual(
      expect.objectContaining({ message: texts.background.privateNotAllowed }),
    );
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: null });
    expect(t.state.sync.tree.get('m')).toMatchObject({ chromeTabId: null });
  });

  it('a pinned tab the browser does not pin: its entry keeps the pin', async () => {
    const t = await withTree((tree) => {
      tree.window('s');
      tree.tab('m', 's', { active: true, pinned: true });
    });
    browserWith();
    vi.mocked(browser.tabs.update).mockImplementation((_, properties) =>
      properties?.pinned ? Promise.reject(new Error('refused')) : Promise.resolve({} as never),
    );
    await t.actions.restore('s');
    expect(t.state.sync.tree.get('m')).toMatchObject({ chromeTabId: 99, pinned: true });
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

describe('a window the browser does not create in time', () => {
  /** A timer run by hand: `fire` runs what still waits. */
  function handTimer() {
    const waiting: { run: () => void; ms: number; stopped: boolean }[] = [];
    const timer: Timer = (run, ms) => {
      const entry = { run, ms, stopped: false };
      waiting.push(entry);
      return () => {
        entry.stopped = true;
      };
    };
    const fire = () => {
      for (const entry of waiting.splice(0)) if (!entry.stopped) entry.run();
    };
    return { timer, waiting, fire };
  }

  /**
   * Saved window s: f, m (in front), l. The browser makes its window (9, with m as 99) but
   * answers only when the test says so (Firefox, for a window closed while it starts: never).
   */
  async function slowBrowser(build: (tree: TestTree) => void = defaultWindow) {
    const { timer, waiting, fire } = handTimer();
    const t = await withTree(build, { timer });
    const strip = fakeStrip({});
    const create = opensTabs(strip);
    let answer!: (window: Browser.windows.Window | undefined) => void;
    const createWindow = vi.spyOn(browser.windows, 'create').mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve as typeof answer;
        }) as never,
    );
    vi.spyOn(browser.tabs, 'remove').mockResolvedValue(undefined);
    /** Opens s (or another one) and gives up on the browser's answer. */
    const openGivenUp = async (id = 's') => {
      createWindow.mockClear();
      const restoring = t.actions.restore(id);
      await vi.waitFor(() => expect(createWindow).toHaveBeenCalled());
      expect(waiting).toContainEqual(expect.objectContaining({ ms: WINDOW_CREATE_MS }));
      fire();
      await restoring;
    };
    /** The browser made the window after all (`open`: still open) and answers now. */
    const answerLate = async (open: boolean) => {
      if (open) {
        strip.strips.set(9, [99]);
        strip.details(99, { url: 'https://example.com/m' });
        t.browserModel.open(9, false);
        t.browserModel.addTab(9, 99, 'https://example.com/m');
      }
      answer({
        id: 9,
        incognito: false,
        tabs: [{ id: 99, windowId: 9, url: 'https://example.com/m', pinned: false }],
      } as Browser.windows.Window);
      await t.settle();
    };
    /** The browser answers now that it made no window. */
    const answerNothing = async () => {
      answer(undefined);
      await t.settle();
    };
    return { t, create, createWindow, openGivenUp, answerLate, answerNothing };
  }
  const defaultWindow = (tree: TestTree) => {
    tree.window('s', { name: 'Saved' });
    tree.tab('f', 's');
    tree.tab('m', 's', { active: true });
    tree.tab('l', 's');
  };
  const tabsOf = (t: { state: { sync: TreeSync } }, url: string) =>
    [...t.state.sync.tree.all()].filter((n) => n.type === 'tab' && n.url === url);

  it('counts as not opened: said, its entries stay saved, no second window is made', async () => {
    const { t, create, createWindow, openGivenUp } = await slowBrowser();
    await openGivenUp();
    expect(createWindow).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
    expect(t.views).toContainEqual(
      expect.objectContaining({ message: texts.background.windowSlow }),
    );
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: null });
    for (const id of ['f', 'm', 'l']) {
      expect(t.state.sync.tree.get(id)).toMatchObject({ chromeTabId: null });
    }
    expect(t.logged).toContainEqual({
      kind: 'window-create-timeout',
      data: { ms: WINDOW_CREATE_MS },
    });
  });

  it('in a private list: said as taking long, not as private windows not allowed', async () => {
    const { t, openGivenUp } = await slowBrowser((tree) => {
      tree.window('s', { listId: PRIVATE_LIST });
      tree.tab('m', 's', { active: true });
    });
    await openGivenUp();
    expect(t.views).toContainEqual(
      expect.objectContaining({ message: texts.background.windowSlow }),
    );
    expect(t.views).not.toContainEqual(
      expect.objectContaining({ message: texts.background.privateNotAllowed }),
    );
  });

  it('answered late: the window it made is taken over, its other tabs open, nothing twice', async () => {
    const { t, create, openGivenUp, answerLate } = await slowBrowser();
    await openGivenUp();
    await answerLate(true);
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: 9 });
    expect(t.state.sync.tree.get('m')).toMatchObject({ chromeTabId: 99 });
    expect(create.mock.calls.map(([p]) => p.url)).toEqual([
      'https://example.com/f',
      'https://example.com/l',
    ]);
    for (const url of ['f', 'm', 'l'].map((n) => `https://example.com/${n}`)) {
      expect(tabsOf(t, url)).toHaveLength(1);
    }
    expect([...t.state.sync.tree.all()].filter((n) => n.type === 'window')).toHaveLength(1);
    // Its record is forgotten once that is saved.
    expect(
      (await browser.storage.session.get(OPENING_SESSION_KEY))[OPENING_SESSION_KEY],
    ).toBeUndefined();
  });

  /** The background stopped and started again: it finds this browser window, new to it. */
  const startedWith = async (t: Awaited<ReturnType<typeof withTree>>, url: string) => {
    await t.settle();
    t.browserModel.open(9, false);
    t.browserModel.addTab(9, 99, url);
    await t.commit.inQueueAsync(async () => {
      await t.actions.syncWindowById(9);
      await t.actions.resumeOpening([9]);
    });
    await t.settle();
  };
  const GIVEN_UP_SESSION_KEY = 'openingsGivenUp';
  const givenUp = async () =>
    ((await browser.storage.session.get(GIVEN_UP_SESSION_KEY))[GIVEN_UP_SESSION_KEY] ?? []) as {
      windowNodeId: string;
      givenUpAt: number;
    }[];

  it('made after the background stopped, never answered: the next start takes it over', async () => {
    const { t, create, openGivenUp } = await slowBrowser();
    await openGivenUp();
    await startedWith(t, 'https://example.com/m');
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: 9 });
    expect(t.state.sync.tree.get('m')).toMatchObject({ chromeTabId: 99 });
    expect(create).toHaveBeenCalledTimes(2);
    expect([...t.state.sync.tree.all()].filter((n) => n.type === 'window')).toHaveLength(1);
    expect(await givenUp()).toEqual([]);
  });

  it('given up, and the user opened an empty window by the next start: it stays theirs', async () => {
    const { t, create, openGivenUp } = await slowBrowser();
    await openGivenUp();
    await startedWith(t, 'chrome://newtab/');
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: null });
    expect(create).not.toHaveBeenCalled();
    // One start only: the window is no longer waited for.
    expect(await givenUp()).toEqual([]);
  });

  it('another window opened after one given up on: both are found after a stop', async () => {
    const { t, createWindow, openGivenUp } = await slowBrowser((tree) => {
      defaultWindow(tree);
      tree.window('o', { name: 'Other' });
      tree.tab('ot', 'o');
    });
    await openGivenUp();
    await t.settle();
    createWindow.mockResolvedValueOnce({
      id: 7,
      incognito: false,
      tabs: [{ id: 70, windowId: 7, url: 'https://example.com/ot', pinned: false }],
    } as never);
    await t.actions.restore('o');
    await t.settle();
    expect(t.state.sync.tree.get('o')).toMatchObject({ chromeWindowId: 7 });
    expect((await givenUp()).map((kept) => kept.windowNodeId)).toEqual(['s']);
    await startedWith(t, 'https://example.com/m');
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: 9 });
    expect(await givenUp()).toEqual([]);
  });

  it('two given up on, one after the other: the first is still found after a stop', async () => {
    const { t, openGivenUp } = await slowBrowser((tree) => {
      defaultWindow(tree);
      tree.window('o', { name: 'Other' });
      tree.tab('ot', 'o');
    });
    await openGivenUp();
    await openGivenUp('o');
    await startedWith(t, 'https://example.com/m');
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: 9 });
    expect(t.state.sync.tree.get('o')).toMatchObject({ chromeWindowId: null });
  });

  it('given up long before the next start: a window with a page of it is the user’s', async () => {
    const { t, create, openGivenUp } = await slowBrowser();
    await openGivenUp();
    await t.settle();
    const [kept] = await givenUp();
    await browser.storage.session.set({
      [GIVEN_UP_SESSION_KEY]: [{ ...kept, givenUpAt: kept!.givenUpAt - 10 * 60_000 }],
    });
    await startedWith(t, 'https://example.com/m');
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: null });
    expect(create).not.toHaveBeenCalled();
    expect(await givenUp()).toEqual([]);
  });

  it('answered late without a window: no longer waited for', async () => {
    const { t, openGivenUp, answerNothing } = await slowBrowser();
    await openGivenUp();
    await t.settle();
    expect(await givenUp()).toHaveLength(1);
    await answerNothing();
    expect(await givenUp()).toEqual([]);
  });

  it('answered late for a window closed meanwhile: the entries stay as they are', async () => {
    const { t, create, openGivenUp, answerLate } = await slowBrowser();
    await openGivenUp();
    await answerLate(false);
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: null });
    expect(create).not.toHaveBeenCalled();
    for (const url of ['f', 'm', 'l'].map((n) => `https://example.com/${n}`)) {
      expect(tabsOf(t, url)).toHaveLength(1);
    }
  });

  it('answered late, but the saved window was opened again meanwhile: not taken over', async () => {
    const { t, openGivenUp, answerLate } = await slowBrowser();
    await openGivenUp();
    await t.commit.inQueue(() => t.state.sync.linkWindow('s', 5));
    await answerLate(true);
    expect(t.state.sync.tree.get('s')).toMatchObject({ chromeWindowId: 5 });
  });
});

describe('other windows the browser does not open in time', () => {
  /** A timer run by hand, and a browser whose `windows.create` answers only when told. */
  async function slow(
    build: (tree: TestTree) => void = () => undefined,
    showTree?: () => Promise<unknown>,
  ) {
    const waiting: (() => void)[] = [];
    const t = await withTree(build, {
      timer: (run) => {
        waiting.push(run);
        return () => undefined;
      },
      ...(showTree ? { showTreeWindow: showTree } : {}),
    });
    vi.spyOn(browser.system.display, 'getInfo').mockResolvedValue([] as never);
    let answer!: (window: Browser.windows.Window) => void;
    const createWindow = vi.spyOn(browser.windows, 'create').mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve as typeof answer;
        }) as never,
    );
    /** Runs `work` and gives up on the browser's answer. */
    const givenUp = async (work: () => Promise<unknown>) => {
      const running = work();
      await vi.waitFor(() => expect(waiting.length).toBeGreaterThan(0));
      for (const run of waiting.splice(0)) run();
      await running;
    };
    return { t, createWindow, givenUp, answer: (window: Browser.windows.Window) => answer(window) };
  }

  it('a new window: said that it takes long, nothing else', async () => {
    const { t, givenUp } = await slow();
    await givenUp(() => t.actions.createWindowAt(undefined));
    expect(t.views).toContainEqual(
      expect.objectContaining({ message: texts.background.newWindowSlow }),
    );
  });

  it('a new window in a private list: said that it takes long, not that private windows are not allowed', async () => {
    const { t, givenUp } = await slow((tree) => {
      tree.window('p', { listId: PRIVATE_LIST, chromeWindowId: 3 });
      tree.tab('pt', 'p', { chromeTabId: 30 });
    });
    await givenUp(() => t.fromView({ type: 'new-window-after', afterId: 'p' }));
    expect(t.views).toContainEqual(
      expect.objectContaining({ message: texts.background.newWindowSlow }),
    );
    expect(t.views).not.toContainEqual(
      expect.objectContaining({ message: texts.background.privateNotAllowed }),
    );
  });

  it('show in the tree: the entry is shown also when the tree window does not come in time', async () => {
    const { t, givenUp } = await slow(
      (tree) => {
        tree.window('s');
        tree.tab('st', 's');
      },
      () => new Promise(() => undefined),
    );
    await givenUp(() => t.fromView({ type: 'show-in-tree', nodeId: 'st' }));
    expect(t.views).toContainEqual({ type: 'reveal', nodeId: 'st' });
  });

  it('tabs of another computer as a window: said; made late, its tabs are pinned and in front as asked', async () => {
    const { t, givenUp, answer } = await slow();
    const update = vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
    const tabs = [
      { url: 'https://example.com/p', title: 'P', pinned: true },
      { url: 'https://example.com/a', title: 'A' },
    ];
    await givenUp(() => t.actions.openFromRemote('other', tabs, true, 1));
    expect(t.views).toContainEqual(
      expect.objectContaining({ message: texts.background.newWindowSlow }),
    );
    expect(update).not.toHaveBeenCalled();
    answer({ id: 9, tabs: [{ id: 30 }, { id: 31 }] } as Browser.windows.Window);
    await vi.waitFor(() =>
      expect(update.mock.calls).toEqual([
        [30, { pinned: true }],
        [31, { active: true }],
      ]),
    );
  });
});
