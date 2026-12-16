/**
 * The order of a move between private and normal windows, through the real queue against a fake
 * browser: stored and open in the new kind of window before the old tabs close, so that the
 * browser never is without a window (it would quit) and a stop on the way loses no page.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import type { FromViewMessage } from '../messages';
import type { ListInfo } from '../tree/lists';
import { windowOf } from '../tree/rules';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, PRIVATE_LIST, ROOT_ID, type ListId, type NodeId } from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const DIARY: ListId = listId('diary');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: DIARY, name: 'Diary', private: true, openPrivately: true, archiveSize: 50 },
];
const AGREED = { reopen: true, leave: true } as const;

/**
 * A background with a fake browser that notes, at each close, how many other windows it has and
 * what the database holds then. `refuse`: it opens no window.
 */
async function setup({ refuse = false } = {}) {
  const treeWindow = vi.fn(async () => undefined);
  const t = await testBackground({ showTreeWindow: treeWindow, lists: LISTS });
  const model = t.browserModel;
  const closes: { left: number; stored: string[]; treeWindow: boolean }[] = [];
  let nextTab = 100;
  let nextWindow = 50;
  const closing = async (close: () => void) => {
    const stored = (await t.store.loadNodes()).map((node) => node.id);
    close();
    closes.push({ left: model.windows.size, stored, treeWindow: treeWindow.mock.calls.length > 0 });
  };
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
  vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) =>
    closing(() => model.windows.delete(id))) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation((async (id: number) => ({ id })) as never);
  const focus = vi.spyOn(browser.windows, 'update').mockImplementation(update as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation((async (
    props: Browser.tabs.CreateProperties,
  ) => model.addTab(props.windowId!, nextTab++, props.url ?? 'chrome://newtab/')) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((ids: number | number[]) =>
    closing(() => {
      for (const id of [ids].flat()) model.removeTab(id);
      for (const [id, window] of model.windows) {
        if (window.tabs.length === 0) model.windows.delete(id);
      }
    })) as never);
  const activate = vi.spyOn(browser.tabs, 'update').mockImplementation(update as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation((async (query: { windowId?: number }) =>
    (model.windows.get(query.windowId!)?.tabs ?? []).map((tab) => model.tab(tab.id)!)) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation((async (id: number) => model.tab(id)) as never);
  return { t, closes, treeWindow, focus, activate };
}

async function openWindow(t: Background, windowId: number, incognito: boolean, tabs = 1) {
  t.browserModel.open(windowId, incognito);
  t.events.windowCreated({ id: windowId, incognito });
  for (let n = 1; n <= tabs; n++) {
    const id = windowId * 10 + n;
    t.events.tabCreated(t.browserModel.addTab(windowId, id, `https://example.com/${id}`));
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

  it('into the private windows, refused: the page stays open where it is, also after undo', async () => {
    const { t, closes } = await setup({ refuse: true });
    const a = await openWindow(t, 1, false);
    await savedWindow(t, 'v', PRIVATE_LIST);
    await t.fromView(move(a.tabs[0]!, 'v'));
    expect(closes).toEqual([]);
    expect(urls(t)).toEqual(['https://example.com/11']);
    // Known to the tree again, and stored.
    const node = t.state.sync.nodeOfTab(11)?.id;
    expect((await t.store.loadNodes()).map((one) => one.id)).toContain(node);
    await t.fromView({ type: 'undo' });
    expect(urls(t)).toEqual(['https://example.com/11']);
  });

  it('a whole window into the private windows, refused: it stays open and followed', async () => {
    const { t, closes } = await setup({ refuse: true });
    const a = await openWindow(t, 1, false, 2);
    await t.fromView({
      type: 'move-to-list',
      nodeIds: [a.window],
      listId: PRIVATE_LIST,
      ...AGREED,
    });
    expect(closes).toEqual([]);
    expect(urls(t)).toHaveLength(2);
    const node = t.state.sync.nodeOfTab(11)!.id;
    expect(windowOf(t.state.sync.tree.map, node)).toMatchObject({ chromeWindowId: 1 });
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
