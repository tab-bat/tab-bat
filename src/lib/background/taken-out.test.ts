/**
 * Tabs taken out into a new window as Firefox reports it (`browser-events.ts`): the new window
 * is there with `onAttached` but gives no tabs until they are in it, right before `onActivated`.
 * Through the real queue and tree (see `test-background.ts`).
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import type { FromViewMessage } from '../messages';
import type { BrowserTab } from '../tree/sync';
import { listOf, type ListInfo } from '../tree/lists';
import { windowOf } from '../tree/rules';
import { listId } from '../tree/test-tree';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type NodeId,
  type TabNode,
  type WindowNode,
} from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const OLD = 1;
const NEW = 2;
const page = (id: number) => `https://example.com/${id}`;

afterEach(() => vi.restoreAllMocks());

/** A window open in the browser with these tabs, as its events bring it into the tree. */
async function openWindow(t: Background, windowId: number, tabIds: number[], incognito = false) {
  t.browserModel.open(windowId, incognito);
  t.events.windowCreated({ id: windowId, incognito });
  for (const id of tabIds) t.events.tabCreated(t.browserModel.addTab(windowId, id, page(id)));
  await t.settle();
  return windowNode(t, windowId)!.id;
}

function windowNode(t: Background, windowId: number): WindowNode | undefined {
  return t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n): n is WindowNode => n.type === 'window' && n.chromeWindowId === windowId);
}

/** The tabs on their way: gone from the old window, the new one open without tabs. */
async function takeOut(t: Background, tabIds: number[], { incognito = false } = {}) {
  const moving: BrowserTab[] = tabIds.map((id) => {
    const tab = [...t.browserModel.windows.values()]
      .flatMap((w) => w.tabs)
      .find((one) => one.id === id)!;
    return { ...tab, windowId: NEW, active: id === tabIds[0] };
  });
  for (const id of tabIds) t.browserModel.removeTab(id);
  t.browserModel.open(NEW, incognito);
  tabIds.forEach((id, newPosition) => {
    t.events.tabAttached(id, { newWindowId: NEW, newPosition });
    if (newPosition === 0) t.events.windowCreated({ id: NEW, incognito });
  });
  await t.settle();
  return {
    /** The browser shows them in the new window from now on. */
    arrive: (ids = tabIds) =>
      t.browserModel.windows.get(NEW)!.tabs.push(...moving.filter((tab) => ids.includes(tab.id))),
    activated: async () => {
      t.events.tabActivated({ tabId: tabIds[0]!, windowId: NEW });
      await t.settle();
    },
  };
}

/** The window opens its tabs one after the other, with one saved tab that waits. */
async function workTabByTab(t: Background, windowId: NodeId) {
  const next = { chromeTabId: null, url: page(12), title: 'next', pinned: false, active: false };
  t.commit.enqueue(() => {
    t.state.sync.tree.insert({ id: 'next', type: 'tab', ...next }, windowId);
    t.state.sync.tree.update<WindowNode>(windowId, { nextOnClose: 'order' });
  });
  await t.settle();
}

/** The open tabs of a browser window as the tree has them. */
const openIn = (t: Background, windowId: number) => {
  const node = windowNode(t, windowId);
  if (!node) return undefined;
  return t.state.sync.tree
    .descendantsOf(node.id)
    .flatMap((n) => (n.type === 'tab' && n.chromeTabId !== null ? [n.chromeTabId] : []));
};
const entriesOf = (t: Background, url: string) =>
  [...t.state.sync.tree.all()].filter((n): n is TabNode => n.type === 'tab' && n.url === url);

describe('tabs taken out into a new window that shows them only later (Firefox)', () => {
  it.each([
    ['normal', false],
    ['private', true],
  ])('one tab of a %s window: with the event of the tab in front', async (_, incognito) => {
    const t = await testBackground();
    const old = await openWindow(t, OLD, [10, 11, 12], incognito);
    const entry = t.state.sync.nodeOfTab(11)!.id;
    const out = await takeOut(t, [11], { incognito });
    out.arrive();
    await out.activated();
    expect(openIn(t, OLD)).toEqual([10, 12]);
    expect(openIn(t, NEW)).toEqual([11]);
    expect(t.state.sync.nodeOfTab(11)!.id).toBe(entry);
    expect((t.state.sync.tree.get(entry) as TabNode).active).toBe(true);
    const list = incognito ? PRIVATE_LIST : MAIN_LIST;
    expect(listOf(t.state.sync.tree.map, entry)).toBe(list);
    expect(listOf(t.state.sync.tree.map, old)).toBe(list);
    const stored = (await t.store.loadNodes()).map((n) => n.id);
    expect(stored.includes(entry)).toBe(!incognito);
  });

  it('several tabs together: all of them, in their order', async () => {
    const t = await testBackground();
    await openWindow(t, OLD, [10, 11, 12, 13]);
    const out = await takeOut(t, [11, 12, 13]);
    out.arrive();
    await out.activated();
    expect(openIn(t, OLD)).toEqual([10]);
    expect(openIn(t, NEW)).toEqual([11, 12, 13]);
  });

  it('the event of the tab in front too early: the next event of the tab does', async () => {
    const t = await testBackground();
    await openWindow(t, OLD, [10, 11]);
    const out = await takeOut(t, [11]);
    await out.activated();
    expect(openIn(t, NEW)).toBeUndefined();
    out.arrive();
    t.events.tabUpdated(11, { status: 'complete' }, t.browserModel.tab(11)!);
    await t.settle();
    expect(openIn(t, OLD)).toEqual([10]);
    expect(openIn(t, NEW)).toEqual([11]);
  });

  it('name and notes stay with the old window, the favorite mark of the tab goes along', async () => {
    const t = await testBackground();
    const old = await openWindow(t, OLD, [10, 11]);
    const entry = t.state.sync.nodeOfTab(11)!.id;
    await t.fromView({ type: 'rename', nodeId: old, name: 'Trip' });
    t.commit.enqueue(() => {
      const note = (id: NodeId, text: string, parent: NodeId) =>
        t.state.sync.tree.insert({ id, type: 'note', text }, parent);
      note('note', 'about the window', old);
      t.state.sync.tree.update<TabNode>(entry, { favoriteAt: 1 });
    });
    await t.settle();
    const out = await takeOut(t, [11]);
    out.arrive();
    await out.activated();
    expect(windowNode(t, OLD)!.name).toBe('Trip');
    expect(windowNode(t, NEW)!.name).toBeUndefined();
    expect(windowOf(t.state.sync.tree.map, 'note')!.id).toBe(old);
    expect((t.state.sync.tree.get(entry) as TabNode).favoriteAt).toBe(1);
    // The new window has its own notes from then on.
    await t.fromView({ type: 'rename', nodeId: windowNode(t, NEW)!.id, name: 'Hotel' });
    expect([windowNode(t, OLD)!.name, windowNode(t, NEW)!.name]).toEqual(['Trip', 'Hotel']);
  });

  it('out of a window worked tab by tab: no next tab opens, its saved tabs stay there', async () => {
    const t = await testBackground();
    const old = await openWindow(t, OLD, [10, 11]);
    const create = vi.spyOn(browser.tabs, 'create');
    await workTabByTab(t, old);
    const out = await takeOut(t, [11]);
    out.arrive();
    await out.activated();
    expect(openIn(t, OLD)).toEqual([10]);
    expect(openIn(t, NEW)).toEqual([11]);
    expect(windowOf(t.state.sync.tree.map, 'next')!.id).toBe(old);
    expect(windowNode(t, NEW)!.nextOnClose).toBeUndefined();
    expect(create).not.toHaveBeenCalled();
  });

  it('the tree already right: the event of a tab in front reads no window', async () => {
    const t = await testBackground();
    await openWindow(t, OLD, [10, 11]);
    const out = await takeOut(t, [11]);
    out.arrive();
    await out.activated();
    // What the browser would show on a new read is not in the tree: it was not read.
    t.browserModel.addTab(NEW, 90, page(90));
    t.browserModel.addTab(OLD, 91, page(91));
    await out.activated();
    t.events.tabActivated({ tabId: 10, windowId: OLD });
    await t.settle();
    expect(openIn(t, NEW)).toEqual([11]);
    expect(openIn(t, OLD)).toEqual([10]);
  });

  it('a tab that gets no entry (the page of the Tab-Bat window) is not waited for', async () => {
    const t = await testBackground();
    await openWindow(t, OLD, [10]);
    // Tab-Bat's page came into the window: no read shows it.
    t.events.tabAttached(77, { newWindowId: OLD, newPosition: 1 });
    await t.settle();
    t.browserModel.addTab(OLD, 91, page(91));
    t.events.tabActivated({ tabId: 77, windowId: OLD });
    await t.settle();
    expect(openIn(t, OLD)).toEqual([10]);
  });

  it('tabs out of windows of two lists: the browser moved them, so they may cross', async () => {
    const vault = listId('vault');
    const t = await testBackground({
      lists: [
        { id: MAIN_LIST, name: 'My list' },
        { id: vault, name: 'Vault', private: true },
      ],
    });
    await openWindow(t, OLD, [10, 11]);
    await t.lists.handleMessage({ type: 'lists-take-open', listId: vault });
    await t.settle();
    const other = await openWindow(t, 3, [20, 21]);
    await t.fromView({ type: 'move-to-list', nodeIds: [other], listId: MAIN_LIST, leave: true });
    expect(listOf(t.state.sync.tree.map, other)).toBe(MAIN_LIST);
    const out = await takeOut(t, [11, 21]);
    out.arrive();
    await out.activated();
    expect(openIn(t, NEW)).toEqual([11, 21]);
    expect(t.logged.some((e) => e.kind === 'crossing-refused')).toBe(false);
  });

  it('only this move may cross between a private and a normal list', async () => {
    const vault = listId('vault');
    const lists: ListInfo[] = [
      { id: MAIN_LIST, name: 'My list' },
      { id: vault, name: 'Vault', private: true },
    ];
    const t = await testBackground({ lists });
    await openWindow(t, OLD, [10, 11]);
    await t.lists.handleMessage({ type: 'lists-take-open', listId: vault });
    await t.settle();
    const out = await takeOut(t, [11]);
    out.arrive();
    await out.activated();
    // The new window goes into the list its tab came from.
    expect(listOf(t.state.sync.tree.map, windowNode(t, NEW)!.id)).toBe(vault);
    // A step that comes with a later event of that window has no leave.
    const entry = t.state.sync.nodeOfTab(11)!.id;
    t.commit.enqueue(() => {
      t.state.sync.tree.update<WindowNode>(windowNode(t, NEW)!.id, { listId: MAIN_LIST });
    });
    await out.activated();
    expect(listOf(t.state.sync.tree.map, entry)).toBe(vault);
    expect(t.logged.some((e) => e.kind === 'crossing-refused')).toBe(true);
  });
});

describe('closed before the new window showed the tab', () => {
  const closeNew = async (t: Background) => {
    t.browserModel.windows.delete(NEW);
    t.events.tabRemoved(11, { windowId: NEW, isWindowClosing: true });
    t.events.windowRemoved(NEW);
    await t.settle();
  };

  it('its page stays as saved in the window it came from, not as open', async () => {
    const t = await testBackground();
    const old = await openWindow(t, OLD, [10, 11]);
    await takeOut(t, [11]);
    await closeNew(t);
    expect(openIn(t, OLD)).toEqual([10]);
    const [entry, ...more] = entriesOf(t, page(11));
    expect(more).toEqual([]);
    expect(entry!.chromeTabId).toBeNull();
    expect(windowOf(t.state.sync.tree.map, entry!.id)!.id).toBe(old);
  });

  it('a private one goes', async () => {
    const t = await testBackground();
    await openWindow(t, OLD, [10, 11], true);
    await takeOut(t, [11], { incognito: true });
    await closeNew(t);
    expect(openIn(t, OLD)).toEqual([10]);
    expect(entriesOf(t, page(11))).toEqual([]);
  });

  it('out of a window worked tab by tab, in front already: no other tab there comes to the front', async () => {
    const t = await testBackground();
    const old = await openWindow(t, OLD, [10, 11, 13]);
    await workTabByTab(t, old);
    const update = vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
    const out = await takeOut(t, [11]);
    await out.activated();
    t.events.tabRemoved(11, { windowId: NEW, isWindowClosing: false });
    await t.settle();
    expect(update).not.toHaveBeenCalled();
    expect(openIn(t, OLD)).toEqual([10, 13]);
  });

  it('out of a window worked tab by tab: no next tab opens there', async () => {
    const t = await testBackground();
    const old = await openWindow(t, OLD, [11]);
    const create = vi.spyOn(browser.tabs, 'create');
    await workTabByTab(t, old);
    await takeOut(t, [11]);
    t.browserModel.removeTab(11);
    t.events.tabRemoved(11, { windowId: NEW, isWindowClosing: false });
    await t.settle();
    expect(create).not.toHaveBeenCalled();
    expect(t.state.nextOpening.size).toBe(0);
    expect((t.state.sync.tree.get('next') as TabNode).chromeTabId).toBeNull();
  });
});

describe('reported as closed with the new window, but still in the old one (Firefox)', () => {
  it.each([
    ['normal', false],
    ['private', true],
  ])('a tab of a %s window stays open, with its one entry', async (_, incognito) => {
    const t = await testBackground();
    await openWindow(t, OLD, [10, 11], incognito);
    const entry = t.state.sync.nodeOfTab(11)!.id;
    await takeOut(t, [11], { incognito });
    t.browserModel.addTab(OLD, 11, page(11));
    t.browserModel.windows.delete(NEW);
    t.events.tabRemoved(11, { windowId: NEW, isWindowClosing: true });
    t.events.windowRemoved(NEW);
    await t.settle();
    t.events.boundsChanged({ id: OLD });
    await t.settle();
    expect(openIn(t, OLD)).toEqual([10, 11]);
    expect(entriesOf(t, page(11)).map((n) => n.id)).toEqual([entry]);
  });
});

describe('the old window closed or deleted in Tab-Bat before the new one showed the tab', () => {
  it.each<[string, (nodeId: NodeId) => FromViewMessage]>([
    ['closed and kept', (nodeId) => ({ type: 'save-close', nodeId })],
    ['deleted', (nodeId) => ({ type: 'delete', nodeId })],
  ])('%s: the tab taken out stays open and is in the tree', async (_, message) => {
    const t = await testBackground();
    const old = await openWindow(t, OLD, [10, 11]);
    const closedWindows: number[] = [];
    vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
      closedWindows.push(id);
      return Promise.resolve();
    }) as never);
    const closedTabs = vi.spyOn(browser.tabs, 'remove').mockResolvedValue(undefined as never);
    const out = await takeOut(t, [11]);
    await t.fromView(message(old));
    expect(closedWindows).toEqual([OLD]);
    expect(closedTabs).not.toHaveBeenCalled();
    t.browserModel.windows.delete(OLD);
    t.events.tabRemoved(10, { windowId: OLD, isWindowClosing: true });
    t.events.windowRemoved(OLD);
    out.arrive();
    await out.activated();
    expect(openIn(t, NEW)).toEqual([11]);
  });

  it('several tabs that come one by one: each is in the tree once a read shows it', async () => {
    const t = await testBackground();
    const old = await openWindow(t, OLD, [10, 11, 12]);
    vi.spyOn(browser.windows, 'remove').mockResolvedValue(undefined as never);
    const out = await takeOut(t, [11, 12]);
    await t.fromView({ type: 'delete', nodeId: old });
    out.arrive([11]);
    await out.activated();
    expect(openIn(t, NEW)).toEqual([11]);
    out.arrive([12]);
    await out.activated();
    expect(openIn(t, NEW)).toEqual([11, 12]);
  });

  it('deleted before the tab is reported in the new window: it comes there all the same', async () => {
    const t = await testBackground();
    const old = await openWindow(t, OLD, [10, 11]);
    vi.spyOn(browser.windows, 'remove').mockResolvedValue(undefined as never);
    await t.fromView({ type: 'delete', nodeId: old });
    const out = await takeOut(t, [11]);
    out.arrive();
    await out.activated();
    expect(openIn(t, NEW)).toEqual([11]);
  });

  it('a saved window with that page takes the new one, and Tab-Bat says so', async () => {
    const t = await testBackground();
    const old = await openWindow(t, OLD, [10, 11]);
    vi.spyOn(browser.windows, 'remove').mockResolvedValue(undefined as never);
    t.commit.enqueue(() => {
      const { tree } = t.state.sync;
      const window = { chromeWindowId: null, createdAt: 1, listId: MAIN_LIST, name: 'Saved' };
      const tab = { chromeTabId: null, url: page(11), title: 'x', pinned: false, active: false };
      tree.insert({ id: 'saved', type: 'window', ...window }, ROOT_ID);
      tree.insert({ id: 'saved-tab', type: 'tab', ...tab }, 'saved');
    });
    await t.settle();
    const out = await takeOut(t, [11]);
    await t.fromView({ type: 'delete', nodeId: old });
    out.arrive();
    await out.activated();
    expect(windowNode(t, NEW)!.id).toBe('saved');
    expect(t.logged.filter((e) => e.kind === 'adopted')).toHaveLength(1);
  });
});
