/**
 * The order of a move between private and normal windows, through the real queue against a fake
 * browser: stored and open in the new kind of window before the old tabs close, so that the
 * browser never is without a window (it would quit) and a stop on the way loses no page.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import type { FromViewMessage } from '../messages';
import { listOf, type ListInfo } from '../tree/lists';
import { t as texts } from '../i18n';
import { windowOf } from '../tree/rules';
import { listId } from '../tree/test-tree';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
} from '../tree/types';
import { CLOSE_LOOK_MS } from '../tree/still-open';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const DIARY: ListId = listId('diary');
/** A private list whose windows are normal windows. */
const VAULT: ListId = listId('vault');
/** A page no browser opens in a private window. */
const SETTINGS = 'chrome://settings/';
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: DIARY, name: 'Diary', private: true, openPrivately: true, archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, archiveSize: 50 },
];
const AGREED = { reopen: true, leave: true } as const;

/**
 * A background with a fake browser that notes, at each close, how many other windows it has and
 * what the database holds then. `refuse`: it opens no window.
 */
async function setup({ refuse = false } = {}) {
  const errors: unknown[] = [];
  const treeWindow = vi.fn(async () => undefined);
  const t = await testBackground({
    showTreeWindow: treeWindow,
    lists: LISTS,
    onError: (error) => errors.push(error),
  });
  const model = t.browserModel;
  const closes: { left: number; stored: string[]; treeWindow: boolean }[] = [];
  let nextTab = 100;
  let nextWindow = 50;
  const closing = async (close: () => void) => {
    const stored = (await t.store.loadNodes()).map((node) => node.id);
    close();
    closes.push({ left: model.windows.size, stored, treeWindow: treeWindow.mock.calls.length > 0 });
  };
  /** Windows whose page asks before it is left: the browser closes none of their tabs yet. */
  const asking = new Set<number>();
  const update = vi.fn(async () => ({}));
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((async () => []) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.tabGroups, 'query').mockResolvedValue([] as never);
  vi.spyOn(browser.windows, 'create').mockImplementation((async (
    data?: Browser.windows.CreateData,
  ) => {
    if (refuse) throw new Error('refused');
    const id = nextWindow++;
    model.open(id, Boolean(data?.incognito));
    const url = typeof data?.url === 'string' ? data.url : 'chrome://newtab/';
    return { id, incognito: Boolean(data?.incognito), tabs: [model.addTab(id, nextTab++, url)] };
  }) as never);
  const closeWindow = (id: number) => {
    const tabs = model.windows.get(id)?.tabs ?? [];
    model.windows.delete(id);
    for (const tab of tabs) t.events.tabRemoved(tab.id, { windowId: id, isWindowClosing: true });
    t.events.windowRemoved(id);
  };
  vi.spyOn(browser.windows, 'remove').mockImplementation((async (id: number) =>
    asking.has(id) ? undefined : closing(() => closeWindow(id))) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation((async (id: number) => ({ id })) as never);
  const focus = vi.spyOn(browser.windows, 'update').mockImplementation(update as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation((async (
    props: Browser.tabs.CreateProperties,
  ) => model.addTab(props.windowId!, nextTab++, props.url ?? 'chrome://newtab/')) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((given: number | number[]) => {
    const ids = [given].flat().filter((id) => !asking.has(model.tab(id)?.windowId ?? 0));
    if (ids.length === 0) return Promise.resolve();
    return closing(() => {
      for (const id of ids) {
        const windowId = model.tab(id)!.windowId;
        model.removeTab(id);
        const last = model.windows.get(windowId)!.tabs.length === 0;
        t.events.tabRemoved(id, { windowId, isWindowClosing: last });
        if (!last) continue;
        model.windows.delete(windowId);
        t.events.windowRemoved(windowId);
      }
    });
  }) as never);
  const activate = vi.spyOn(browser.tabs, 'update').mockImplementation(update as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation((async (query: { windowId?: number }) =>
    (model.windows.get(query.windowId!)?.tabs ?? []).map((tab) => model.tab(tab.id)!)) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation((async (id: number) => model.tab(id)) as never);
  return { t, errors, closes, treeWindow, focus, activate, asking, closeWindow };
}

/** An open window; `urls`: the addresses of its first tabs instead of ordinary pages. */
async function openWindow(
  t: Background,
  windowId: number,
  incognito: boolean,
  tabs = 1,
  urls: readonly string[] = [],
) {
  t.browserModel.open(windowId, incognito);
  t.events.windowCreated({ id: windowId, incognito });
  for (let n = 1; n <= tabs; n++) {
    const id = windowId * 10 + n;
    t.events.tabCreated(
      t.browserModel.addTab(windowId, id, urls[n - 1] ?? `https://example.com/${id}`),
    );
  }
  await t.settle();
  const window = t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.chromeWindowId === windowId)!.id;
  return { window, tabs: t.state.sync.tree.descendantsOf(window).map((n) => n.id) };
}

async function savedWindow(t: Background, id: NodeId, listId: ListId): Promise<void> {
  t.commit.enqueue(() => {
    const { tree } = t.state.sync;
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId }, ROOT_ID);
    const url = `https://example.com/${id}`;
    const tab = { type: 'tab', chromeTabId: null, url, title: id, pinned: false } as const;
    tree.insert({ ...tab, id: `${id}-1`, active: false }, id);
  });
  await t.settle();
}

const move = (nodeId: NodeId, targetId: NodeId): FromViewMessage => ({
  type: 'move',
  nodeId,
  targetId,
  position: 'inside',
  ...AGREED,
});
const isOpen = (t: Background, id: NodeId) => {
  const node = t.state.sync.tree.get(id);
  return node?.type === 'tab' && node.chromeTabId !== null;
};
/** The tree without the browser's ids: where each entry is, its name and whether it is open. */
const shape = (t: Background) =>
  Object.fromEntries(
    t.state.sync.tree.descendantsOf(ROOT_ID).map((node) => [
      node.id,
      {
        parent: node.parentId,
        list: listOf(t.state.sync.tree.map, node.id),
        open: isOpenNode(node),
        children: node.children,
        ...('name' in node ? { name: node.name } : {}),
      },
    ]),
  );
const isOpenNode = (node: TreeNode) =>
  (node.type === 'tab' && node.chromeTabId !== null) ||
  (node.type === 'window' && node.chromeWindowId !== null);
const storedIds = async (t: Background) => (await t.store.loadNodes()).map((node) => node.id);
const notices = (t: Background) =>
  t.views.flatMap((message) => (message.type === 'notice' ? [message.message] : []));
const urls = (t: Background) =>
  [...t.browserModel.windows.values()].flatMap((window) => window.tabs.map((tab) => tab.url));

afterEach(() => vi.restoreAllMocks());

describe('the order of a move between private and normal windows', () => {
  it('the only tab of the only window: stored and open again before it closes', async () => {
    const { t, closes, treeWindow } = await setup();
    const p = await openWindow(t, 7, true);
    await savedWindow(t, 's', MAIN_LIST);
    await t.fromView(move(p.tabs[0]!, 's'));
    expect(closes).toHaveLength(1);
    expect(closes[0]!.left).toBe(1);
    expect(closes[0]!.stored).toContain(p.tabs[0]);
    expect(isOpen(t, p.tabs[0]!)).toBe(true);
    expect(treeWindow).not.toHaveBeenCalled();
    // Still one step, that takes the whole move back.
    expect(t.commit.undoState().undo).toHaveLength(1);
    expect(t.commit.latest('undo')).toMatchObject({ close: ['s'], reopen: [p.tabs[0]] });
  });

  it('a whole window merged: the same; one tab comes to the front, the window once', async () => {
    const { t, closes, focus, activate } = await setup();
    const p = await openWindow(t, 7, true, 3);
    const a = await openWindow(t, 1, false);
    await t.fromView(move(p.window, a.window));
    expect(closes).toHaveLength(1);
    expect(closes[0]!.stored).toEqual(expect.arrayContaining(p.tabs));
    expect(p.tabs.every((id) => isOpen(t, id))).toBe(true);
    expect(activate.mock.calls.filter(([, how]) => 'active' in (how as object))).toHaveLength(1);
    expect(focus.mock.calls.filter(([, how]) => how.focused)).toHaveLength(1);
  });

  it('onto a list, loose tabs and a whole window: stored and open before they close', async () => {
    const { t, closes } = await setup();
    const p = await openWindow(t, 7, true);
    const q = await openWindow(t, 8, true);
    const nodeIds = [p.tabs[0]!, q.window];
    await t.fromView({ type: 'move-to-list', nodeIds, listId: MAIN_LIST, ...AGREED });
    expect(closes).toHaveLength(2);
    expect(closes.every((close) => close.left > 0)).toBe(true);
    for (const id of [p.tabs[0]!, q.tabs[0]!]) {
      expect(closes.some((close) => close.stored.includes(id))).toBe(true);
      expect(isOpen(t, id)).toBe(true);
    }
  });

  it('"Close them, the window stays closed" with the last window: the Tab-Bat window opens first', async () => {
    const { t, closes } = await setup();
    const p = await openWindow(t, 7, true);
    await savedWindow(t, 's', MAIN_LIST);
    t.state.moveIntoSaved = 'close';
    await t.fromView(move(p.tabs[0]!, 's'));
    expect(closes).toEqual([
      { left: 0, stored: expect.arrayContaining([p.tabs[0]]), treeWindow: true },
    ]);
    expect(isOpen(t, p.tabs[0]!)).toBe(false);
  });

  it('a save that fails with nothing opened: the tab stays open', async () => {
    const { t, closes } = await setup();
    const p = await openWindow(t, 7, true);
    await savedWindow(t, 's', MAIN_LIST);
    t.state.moveIntoSaved = 'close';
    vi.spyOn(t.store, 'save').mockRejectedValue(new Error('full'));
    await t.fromView(move(p.tabs[0]!, 's'));
    expect(closes).toEqual([]);
    expect(urls(t)).toEqual(['https://example.com/71']);
  });

  it('into the private windows: open there before it closes, and never stored', async () => {
    const { t, closes } = await setup();
    const a = await openWindow(t, 1, false);
    await savedWindow(t, 'v', PRIVATE_LIST);
    await t.fromView(move(a.tabs[0]!, 'v'));
    expect(closes).toHaveLength(1);
    expect(closes[0]!.left).toBe(1);
    expect(isOpen(t, a.tabs[0]!)).toBe(true);
    const stored = (await t.store.loadNodes()).map((node) => node.id);
    expect(stored).not.toContain(a.tabs[0]);
  });

  it('into the private windows, refused: nothing has changed, and there is no step', async () => {
    const { t, closes } = await setup({ refuse: true });
    const a = await openWindow(t, 1, false);
    await savedWindow(t, 'v', PRIVATE_LIST);
    const before = shape(t);
    await t.fromView(move(a.tabs[0]!, 'v'));
    expect(closes).toEqual([]);
    expect(urls(t)).toEqual(['https://example.com/11']);
    expect(shape(t)).toEqual(before);
    expect(t.state.sync.nodeOfTab(11)?.id).toBe(a.tabs[0]);
    expect(await storedIds(t)).toContain(a.tabs[0]);
    expect(t.commit.latest('undo')).toBeUndefined();
  });

  it('a whole window into the private windows, refused: it keeps its name and its saved tabs', async () => {
    const { t, closes } = await setup({ refuse: true });
    const a = await openWindow(t, 1, false, 2);
    t.commit.enqueue(() => {
      t.state.sync.rename(a.window, 'Reading');
      const url = 'https://example.com/kept';
      const tab = { type: 'tab', chromeTabId: null, url, title: 'kept', pinned: false } as const;
      t.state.sync.tree.insert({ ...tab, id: 'kept', active: false }, a.window);
    });
    await t.settle();
    const before = shape(t);
    await t.fromView({
      type: 'move-to-list',
      nodeIds: [a.window],
      listId: PRIVATE_LIST,
      ...AGREED,
    });
    expect(closes).toEqual([]);
    expect(shape(t)).toEqual(before);
    expect(await storedIds(t)).toEqual(expect.arrayContaining([a.window, 'kept', ...a.tabs]));
    expect(t.commit.latest('undo')).toBeUndefined();
    // Followed again, and not taken for a window Tab-Bat is closing.
    t.events.tabCreated(t.browserModel.addTab(1, 19, 'https://example.com/19'));
    await t.settle();
    const added = t.state.sync.nodeOfTab(19)!.id;
    expect(windowOf(t.state.sync.tree.map, added)?.id).toBe(a.window);
  });

  it('a page that cannot open privately, alone: the window made for it closes, the page stays, and that is said', async () => {
    const { t } = await setup();
    const a = await openWindow(t, 1, false, 1, [SETTINGS]);
    await savedWindow(t, 'v', PRIVATE_LIST);
    const before = shape(t);
    await t.fromView(move(a.tabs[0]!, 'v'));
    expect(urls(t)).toEqual([SETTINGS]);
    expect(shape(t)).toEqual(before);
    const { notMovedPrivately, notOpenedPrivately } = texts.background;
    expect(notices(t)).toContain(notMovedPrivately([`Title of ${SETTINGS}`]));
    expect(notices(t)).not.toContain(notOpenedPrivately([`Title of ${SETTINGS}`]));
  });

  it('some pages of a window cannot open privately: only the others close; undo puts all together', async () => {
    const { t } = await setup();
    const a = await openWindow(t, 1, false, 3, ['https://example.com/one', SETTINGS]);
    const [one, settings, three] = a.tabs as [NodeId, NodeId, NodeId];
    await t.fromView({
      type: 'move-to-list',
      nodeIds: [a.window],
      listId: PRIVATE_LIST,
      ...AGREED,
    });
    const listNow = (id: NodeId) => listOf(t.state.sync.tree.map, id);
    expect(t.browserModel.windows.get(1)!.tabs.map((tab) => tab.url)).toEqual([SETTINGS]);
    expect(t.state.sync.nodeOfTab(12)?.id).toBe(settings);
    expect([one, settings, three].map(listNow)).toEqual([PRIVATE_LIST, MAIN_LIST, PRIVATE_LIST]);
    expect([one, three].every((id) => isOpen(t, id))).toBe(true);
    const stored = await storedIds(t);
    expect(stored).toContain(settings);
    expect(stored).not.toContain(one);
    expect(notices(t)).toContain(texts.background.notMovedPrivately([`Title of ${SETTINGS}`]));

    await t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
    for (const id of [one, settings, three]) {
      expect(windowOf(t.state.sync.tree.map, id)?.id).toBe(a.window);
      expect(isOpen(t, id)).toBe(true);
    }
    expect(urls(t).sort()).toEqual(
      ['https://example.com/one', SETTINGS, 'https://example.com/13'].sort(),
    );
    expect(await storedIds(t)).toEqual(expect.arrayContaining(a.tabs));
  });

  it('a tab with its sub-tabs, one refused: it stays in its window', async () => {
    const { t } = await setup();
    const a = await openWindow(t, 1, false, 3, ['https://example.com/one', SETTINGS]);
    await savedWindow(t, 'v', PRIVATE_LIST);
    t.commit.enqueue(() => {
      for (const id of a.tabs.slice(1)) t.state.sync.tree.move(id, a.tabs[0]!);
    });
    await t.settle();
    await t.fromView(move(a.tabs[0]!, 'v'));
    expect(t.browserModel.windows.get(1)!.tabs.map((tab) => tab.url)).toEqual([SETTINGS]);
    expect(windowOf(t.state.sync.tree.map, a.tabs[1]!)?.id).toBe(a.window);
    expect(windowOf(t.state.sync.tree.map, a.tabs[2]!)?.id).toBe('v');
  });

  it('a window of a private list whose windows are normal ones, partly refused: the rest stays in that list', async () => {
    const { t } = await setup();
    const a = await openWindow(t, 1, false, 2, ['https://example.com/one', SETTINGS]);
    t.commit.enqueue(() => {
      t.commit.allowCrossing('user-move');
      t.state.sync.tree.update(a.window, { listId: VAULT });
    });
    await t.settle();
    await t.fromView({
      type: 'move-to-list',
      nodeIds: [a.window],
      listId: PRIVATE_LIST,
      ...AGREED,
    });
    expect(t.state.sync.nodeOfTab(12)?.id).toBe(a.tabs[1]);
    expect(listOf(t.state.sync.tree.map, a.tabs[1]!)).toBe(VAULT);
  });

  it('a move that breaks off: nothing closes and the tree is as before', async () => {
    const { t, errors, closes } = await setup();
    const p = await openWindow(t, 7, true, 2);
    await savedWindow(t, 's', MAIN_LIST);
    const before = shape(t);
    vi.spyOn(t.state.sync, 'move').mockImplementationOnce(() => {
      throw new Error('broken');
    });
    await t.fromView(move(p.tabs[0]!, 's'));
    expect(errors).toHaveLength(1);
    expect(closes).toEqual([]);
    expect(shape(t)).toEqual(before);
    expect(await storedIds(t)).not.toContain(p.tabs[0]);
  });

  it('undo with only the moved tab open: the Tab-Bat window opens before it closes', async () => {
    const { t, closes } = await setup();
    const p = await openWindow(t, 7, true);
    await savedWindow(t, 's', MAIN_LIST);
    await t.fromView(move(p.tabs[0]!, 's'));
    closes.length = 0;
    await t.fromView({ type: 'undo' });
    expect(closes[0]).toMatchObject({ left: 0, treeWindow: true });
    expect(windowOf(t.state.sync.tree.map, p.tabs[0]!)?.id).toBe(p.window);
    expect(isOpen(t, p.tabs[0]!)).toBe(true);
  });

  it('redo opens the window with only the tabs the move opened it with', async () => {
    const { t } = await setup();
    const a = await openWindow(t, 1, false);
    await openWindow(t, 2, false);
    await savedWindow(t, 'd', DIARY);
    await t.fromView(move(a.tabs[0]!, 'd'));
    expect(isOpen(t, 'd-1')).toBe(false);
    await t.fromView({ type: 'undo', leave: [DIARY] });
    expect(isOpen(t, a.tabs[0]!)).toBe(true);
    expect(windowOf(t.state.sync.tree.map, a.tabs[0]!)?.id).toBe(a.window);
    await t.fromView({ type: 'redo' });
    expect(windowOf(t.state.sync.tree.map, a.tabs[0]!)).toMatchObject({ id: 'd' });
    expect(isOpen(t, a.tabs[0]!)).toBe(true);
    expect(isOpen(t, 'd-1')).toBe(false);
  });
});

describe('undo and redo of a move out of or into the private windows', () => {
  type Kind = 'one tab' | 'several tabs' | 'a whole window' | 'a window merged';
  const kinds: Kind[] = ['one tab', 'several tabs', 'a whole window', 'a window merged'];
  const ways = kinds.flatMap((kind) => [
    { kind, out: true, way: 'out of' },
    { kind, out: false, way: 'into' },
  ]);

  it.each(ways)('$way the private windows, $kind', async ({ kind, out }) => {
    const { t } = await setup();
    const target = out ? MAIN_LIST : PRIVATE_LIST;
    const other = await openWindow(t, 3, !out);
    const s = await openWindow(t, 7, out, 3);
    // An older step, to be undone after the move.
    await t.fromView({ type: 'rename', nodeId: other.window, name: 'Older step' });
    const older = t.state.sync.tree.get(other.window);
    const moving = kind === 'one tab' ? s.tabs.slice(0, 1) : s.tabs;
    const start = shape(t);

    if (kind === 'a whole window') {
      await t.fromView({ type: 'move-to-list', nodeIds: [s.window], listId: target, ...AGREED });
    } else if (kind === 'a window merged') await t.fromView(move(s.window, other.window));
    else {
      await t.fromView({
        type: 'move-to-target',
        nodeIds: moving,
        targetId: other.window,
        ...AGREED,
      });
    }
    const pages = urls(t).sort();
    // The window all tabs left is closed by the browser, after a while or at once.
    const settledShape = () => {
      const now = shape(t);
      if (now[s.window]?.children.length === 0) delete now[s.window];
      return now;
    };
    const moved = settledShape();

    /** All pages open once, in windows of the right kind, and nothing private stored. */
    const check = async (list: ListId) => {
      const { map } = t.state.sync.tree;
      expect(urls(t).sort()).toEqual(pages);
      const stored = await storedIds(t);
      for (const id of moving) {
        expect(listOf(map, id)).toBe(list);
        expect(isOpen(t, id)).toBe(true);
        const window = windowOf(map, id)!.chromeWindowId!;
        expect(Boolean(t.browserModel.windows.get(window)?.incognito)).toBe(list === PRIVATE_LIST);
        expect(stored.includes(id)).toBe(list !== PRIVATE_LIST);
      }
      const held = [...map.values()].filter(
        (node) => node.id !== ROOT_ID && listOf(map, node.id) === PRIVATE_LIST,
      );
      expect(held.filter((node) => stored.includes(node.id))).toEqual([]);
      expect(
        [...map.values()].some((n) => 'name' in n && n.name === texts.background.foundAgain),
      ).toBe(false);
    };
    const from = out ? PRIVATE_LIST : MAIN_LIST;
    await check(target);
    // Only with the yes, where it takes entries out of the private windows.
    const step = async (type: 'undo' | 'redo', list: ListId) => {
      const asks = list !== PRIVATE_LIST;
      if (asks) {
        const now = shape(t);
        await t.fromView({ type });
        expect(shape(t)).toEqual(now);
      }
      await t.fromView({ type, ...(asks ? { leave: [PRIVATE_LIST] } : {}) });
      await check(list);
    };
    await step('undo', from);
    expect(shape(t)).toEqual(start);
    await step('redo', target);
    expect(settledShape()).toEqual(moved);
    await step('undo', from);
    expect(shape(t)).toEqual(start);
    // The older step is next, in the history of its window.
    expect(older).toMatchObject({ name: 'Older step' });
    const isPrivate = listOf(t.state.sync.tree.map, other.window) === PRIVATE_LIST;
    await t.fromView({ type: 'undo', area: isPrivate ? 'private' : 'normal' });
    expect(t.state.sync.tree.get(other.window)).not.toMatchObject({ name: 'Older step' });
  });
});

describe('undo and redo of a move between private and normal windows whose page asks', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Time passes, in steps: what is stored meanwhile takes real turns, not the test's clock. */
  const passes = async (ms: number) => {
    for (let left = ms; left > 0; left -= 100) {
      await vi.advanceTimersByTimeAsync(Math.min(left, 100));
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    }
  };
  /** Sends a message and lets the time go on that handling it may wait for. */
  const send = async (t: Background, message: FromViewMessage) => {
    void t.fromView(message);
    await passes(4000);
  };
  const windowIdOf = (t: Background, id: NodeId) => {
    const window = windowOf(t.state.sync.tree.map, id);
    return window?.chromeWindowId ?? null;
  };
  const kindOf = (t: Background, id: NodeId) =>
    t.browserModel.windows.get(windowIdOf(t, id)!)?.incognito === true;
  /** No open window's entry is in a list of the other kind, and none says open that is not. */
  const allFit = (t: Background) => {
    for (const n of t.state.sync.tree.childrenOf(ROOT_ID)) {
      if (n.type !== 'window' || n.chromeWindowId === null) continue;
      const window = t.browserModel.windows.get(n.chromeWindowId);
      expect(window, 'open in the browser').toBeDefined();
      const opensPrivately = [PRIVATE_LIST, DIARY].includes(n.listId!);
      expect(opensPrivately, `list of window ${n.chromeWindowId}`).toBe(window!.incognito === true);
    }
  };
  /** A page opened in the browser window that stayed. */
  const openPage = async (t: Background, windowId: number, name: string) => {
    t.events.tabCreated(t.browserModel.addTab(windowId, 900, `https://example.com/${name}`));
    await passes(500);
  };
  const stored = async (t: Background) => JSON.stringify(await t.store.loadNodes());

  it.each([
    ['a window', 'private', PRIVATE_LIST],
    ['a window', 'normal', PRIVATE_LIST],
    ['a tab', 'private', PRIVATE_LIST],
    ['a tab', 'normal', PRIVATE_LIST],
    ['a window', 'private', DIARY],
    ['a window', 'normal', DIARY],
  ] as const)(
    '%s moved into a %s window (%s), undone, "Stay": back in its kind of window, what stays keeps to its own',
    async (what, into, privateList) => {
      const { t, asking, errors } = await setup();
      const out = into === 'normal';
      await openWindow(t, 2, false);
      const { window, tabs } = await openWindow(t, 1, out);
      if (out && privateList === DIARY) {
        t.commit.enqueue(() => void t.state.sync.tree.update(window, { listId: DIARY }));
        await passes(200);
      }
      const from = listOf(t.state.sync.tree.map, window);
      const id = what === 'a tab' ? tabs[0]! : window;
      const target = out ? MAIN_LIST : privateList;
      await send(t, { type: 'move-to-list', nodeIds: [id], listId: target, ...AGREED });
      const stays = windowIdOf(t, id)!;
      expect(stays).not.toBe(1);
      expect(kindOf(t, id)).toBe(!out);

      asking.add(stays);
      await send(t, { type: 'undo', leave: [privateList] });
      await passes(CLOSE_LOOK_MS + 1000);
      expect(t.browserModel.windows.has(stays), 'the user stays').toBe(true);
      expect(listOf(t.state.sync.tree.map, id)).toBe(from);
      expect(windowIdOf(t, id)).not.toBe(stays);
      expect(kindOf(t, id)).toBe(out);
      allFit(t);

      await openPage(t, stays, 'opened-after');
      allFit(t);
      const page = t.state.sync.nodeOfTab(900);
      if (!out) {
        // It stays a private window: among the private windows, and nowhere stored.
        expect(page && listOf(t.state.sync.tree.map, page.id)).toBe(PRIVATE_LIST);
        expect(await stored(t)).not.toContain('opened-after');
      } else if (page) {
        expect(listOf(t.state.sync.tree.map, page.id)).toBe(MAIN_LIST);
      }
      expect(errors).toEqual([]);

      // Redo, its page asking as well.
      const again = windowIdOf(t, id)!;
      asking.add(again);
      await send(t, { type: 'redo', leave: [privateList] });
      await passes(CLOSE_LOOK_MS + 1000);
      expect(listOf(t.state.sync.tree.map, id)).toBe(target);
      expect(windowIdOf(t, id)).not.toBe(again);
      expect(kindOf(t, id)).toBe(!out);
      allFit(t);
      expect(errors).toEqual([]);
    },
  );

  it.each(['private', 'normal'] as const)(
    'undone, the %s window slow to close without a question: nothing of it stays',
    async (into) => {
      const { t, asking, closeWindow, errors } = await setup();
      const out = into === 'normal';
      await openWindow(t, 2, false);
      const { window } = await openWindow(t, 1, out);
      const listId = out ? MAIN_LIST : PRIVATE_LIST;
      await send(t, { type: 'move-to-list', nodeIds: [window], listId, ...AGREED });
      const slow = windowIdOf(t, window)!;
      asking.add(slow);
      void t.fromView({ type: 'undo', leave: [PRIVATE_LIST] });
      // It is not waited for: the entry opens again in its kind of window right away.
      await passes(500);
      expect(windowIdOf(t, window)).not.toBeNull();
      expect(windowIdOf(t, window)).not.toBe(slow);
      await passes(1000);
      closeWindow(slow);
      await passes(6000);
      expect(kindOf(t, window)).toBe(out);
      expect(t.state.sync.tree.childrenOf(ROOT_ID).filter((n) => n.type === 'window')).toHaveLength(
        2,
      );
      allFit(t);
      expect(errors).toEqual([]);
    },
  );
});
