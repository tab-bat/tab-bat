/**
 * What the background does with the browser's events (`browser-events.ts`), through the
 * real queue, tree and actions (see `test-background.ts`), against a fake browser.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import type { FromViewMessage } from '../messages';
import { nextShown, tabsInOrder, waitingTabs } from '../tree/next-tab';
import { PRIVATE_LIST, ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
import { frontsAtStart } from './front-tabs';
import { testBackground } from './test-background';
import { t as texts } from '../i18n';

type Background = Awaited<ReturnType<typeof testBackground>>;

/** The saved tabs that wait to be opened in a window worked tab by tab, the next one first. */
const waits = (t: Background, windowId: NodeId) =>
  waitingTabs(
    tabsInOrder(t.state.sync.tree.map, windowId),
    t.state.sync.tree.get(windowId) as WindowNode,
  ).map((tab) => tab.id);

afterEach(() => vi.restoreAllMocks());

/** The browser's windows and tabs as far as the actions use them; calls noted. */
function fakeChrome(t: Background) {
  const createdTabs: Browser.tabs.CreateProperties[] = [];
  const createdWindows: Browser.windows.CreateData[] = [];
  let nextTabId = 100;
  let nextWindowId = 50;
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(((data: Browser.windows.CreateData) => {
    createdWindows.push(data);
    const id = nextWindowId++;
    t.browserModel.open(id, false);
    const tab = t.browserModel.addTab(id, nextTabId++, 'chrome://newtab/');
    return Promise.resolve({ id, incognito: false, tabs: [tab] });
  }) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation(((id: number) =>
    t.browserModel.windows.has(id)
      ? Promise.resolve({ id, incognito: false })
      : Promise.reject(new Error('No window'))) as never);
  vi.spyOn(browser.windows, 'getAll').mockImplementation((() =>
    Promise.resolve([...t.browserModel.windows.values()])) as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation(((props: Browser.tabs.CreateProperties) => {
    createdTabs.push(props);
    // A window that closed takes no new tab.
    if (!t.browserModel.windows.has(props.windowId!)) {
      return Promise.reject(new Error(`No window with id: ${props.windowId}.`));
    }
    return Promise.resolve(t.browserModel.addTab(props.windowId!, nextTabId++, props.url!));
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'remove').mockResolvedValue(undefined as never);
  vi.spyOn(browser.tabs, 'move').mockResolvedValue([] as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation(((query: { windowId?: number }) =>
    Promise.resolve(
      (t.browserModel.windows.get(query.windowId!)?.tabs ?? []).map((tab) =>
        t.browserModel.tab(tab.id)!,
      ),
    )) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) => {
    const tab = t.browserModel.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  }) as never);
  return { createdTabs, createdWindows };
}

/** A window open in the browser with these tabs, as its events bring it into the tree. */
async function openWindow(
  t: Background,
  windowId: number,
  tabs: Record<number, string>,
  incognito = false,
): Promise<NodeId> {
  t.browserModel.open(windowId, incognito);
  t.events.windowCreated({ id: windowId, incognito });
  for (const [id, url] of Object.entries(tabs)) {
    t.events.tabCreated(t.browserModel.addTab(windowId, Number(id), url));
  }
  await t.settle();
  return windowNode(t, windowId)!.id;
}

function windowNode(t: Background, windowId: number): WindowNode | undefined {
  return t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n): n is WindowNode => n.type === 'window' && n.chromeWindowId === windowId);
}

/** A saved tab put at the end of a window, which works through its tabs one by one. */
async function nextOnClose(t: Background, windowId: NodeId, savedId: NodeId): Promise<void> {
  t.commit.enqueue(() => {
    t.state.sync.tree.insert(
      {
        id: savedId,
        type: 'tab',
        chromeTabId: null,
        url: `https://example.com/${savedId}`,
        title: savedId,
        pinned: false,
        active: false,
      },
      windowId,
    );
    t.state.sync.tree.update<WindowNode>(windowId, { nextOnClose: 'order' });
  });
  await t.settle();
}

/** The user closes a tab in the browser; `isWindowClosing` as the browser says. */
function closeTab(t: Background, windowId: number, tabId: number, isWindowClosing: boolean) {
  t.browserModel.removeTab(tabId);
  t.events.tabRemoved(tabId, { windowId, isWindowClosing });
}

describe('a window that works through its tabs', () => {
  it('a tab the page opened beside the only open one, closed: nothing opens; the last then brings the next', async () => {
    const t = await testBackground();
    const { createdTabs, createdWindows } = fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    // a is the window's only open tab.
    const w = await openWindow(t, 1, { 10: 'https://example.com/a' });
    await nextOnClose(t, w, 'next');
    // The page in a opens b on its own (a its opener), which goes through a few addresses;
    // a stays open.
    const opened = { ...t.browserModel.addTab(1, 11, 'https://example.com/r1'), openerTabId: 10 };
    t.events.tabCreated(opened);
    for (const url of ['https://example.com/r2', 'https://example.com/b']) {
      const tab = t.browserModel.tab(11)!;
      tab.url = url;
      t.events.tabUpdated(11, { url }, tab);
    }
    await t.settle();
    expect(t.state.sync.nodeOfTab(11)).toBeDefined();
    // b is closed: nothing opens.
    closeTab(t, 1, 11, false);
    await t.settle();
    expect(createdTabs).toEqual([]);
    expect(createdWindows).toEqual([]);
    expect(t.logged.some((entry) => entry.kind === 'next-tab')).toBe(false);
    expect((t.state.sync.tree.get('next') as TabNode).chromeTabId).toBeNull();
    // Now a is the last open tab: closing it takes the window along, which opens again with
    // the next.
    closeTab(t, 1, 10, false);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await vi.waitFor(async () => {
      await t.settle();
      expect(createdWindows).toHaveLength(1);
    });
    await t.settle();
    expect((t.state.sync.tree.get('next') as TabNode).chromeTabId).not.toBeNull();
  });

  it('its last open tab closed, the browser not saying the window goes too: it opens again with the next', async () => {
    const t = await testBackground();
    const { createdTabs, createdWindows } = fakeChrome(t);
    // Another window: the browser is not ending.
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/a' });
    await nextOnClose(t, w, 'next');
    const closed = t.state.sync.nodeOfTab(10)!.id;
    // Chrome reports the last tab as closing alone, then the window.
    closeTab(t, 1, 10, false);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await vi.waitFor(async () => {
      await t.settle();
      expect(createdWindows).toHaveLength(1);
    });
    await t.settle();
    // Not into the window that is gone.
    expect(createdTabs.filter((props) => props.windowId === 1)).toEqual([]);
    expect(t.logged.some((entry) => entry.kind === 'next-tab')).toBe(true);
    // The window is open again with the next tab; the closed tab left the list.
    expect(t.state.sync.tree.get(w)).toMatchObject({ type: 'window' });
    expect((t.state.sync.tree.get(w) as WindowNode).chromeWindowId).not.toBeNull();
    expect(t.state.sync.tree.get(closed)).toBeUndefined();
    // The views showed that it opens again with its next tab, from the closing on, and no
    // longer once it did.
    const opening = t.views.flatMap((m) => (m.type === 'next-opening' ? [m.windows] : []));
    expect(opening).toEqual([[{ windowId: w, tabId: 'next' }], []]);
    expect(t.state.nextOpening.size).toBe(0);
  });

  it('its last open tab closed and kept, "Leave" on its page only later: it stays, no next tab', async () => {
    const t = await testBackground();
    const { createdTabs, createdWindows } = fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/a' });
    await nextOnClose(t, w, 'next');
    const kept = t.state.sync.nodeOfTab(10)!.id;
    // The page asks: the browser closes nothing yet.
    vi.spyOn(browser.tabs, 'remove').mockResolvedValue(undefined as never);
    await t.fromView({ type: 'save-close', nodeId: kept });
    expect(t.state.sync.nodeOfTab(10)).toBeUndefined();
    // An event of the tab links it again.
    t.events.tabUpdated(10, { title: 'A' }, t.browserModel.tab(10)!);
    await t.settle();
    expect(t.state.sync.nodeOfTab(10)?.id).toBe(kept);
    closeTab(t, 1, 10, false);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await new Promise((resolve) => setTimeout(resolve, 600));
    await t.settle();
    expect(createdWindows).toEqual([]);
    expect(createdTabs).toEqual([]);
    expect(t.state.sync.tree.get(kept)).toMatchObject({ type: 'tab', chromeTabId: null });
  });

  it('a tab opened for a title keeps the window open a while: it opens again once it closed', async () => {
    const t = await testBackground();
    const { createdWindows } = fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/a' });
    await nextOnClose(t, w, 'next');
    // The tab of a title run sits at the end of the window, hidden from the tree.
    const titleTab = await t.titleTabs.open('next', { url: 'https://example.com/t', windowId: 1 });
    expect(titleTab).toBeDefined();
    expect(t.state.sync.nodeOfTab(titleTab!)).toBeUndefined();
    closeTab(t, 1, 10, false);
    // The browser closes the window only once that tab is gone too, later than before.
    await new Promise((resolve) => setTimeout(resolve, 400));
    closeTab(t, 1, titleTab!, true);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await vi.waitFor(async () => {
      await t.settle();
      expect(createdWindows).toHaveLength(1);
    });
    expect(t.logged.some((entry) => entry.kind === 'next-tab-skip')).toBe(false);
    expect(t.logged.some((entry) => entry.kind === 'next-tab')).toBe(true);
    expect((t.state.sync.tree.get('next') as TabNode).chromeTabId).not.toBeNull();
  });

  it('its last open tab closed with no saved tab left: the views are told of nothing opening', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/a' });
    t.commit.enqueue(() => {
      t.state.sync.tree.update<WindowNode>(w, { nextOnClose: 'order' });
    });
    await t.settle();
    closeTab(t, 1, 10, false);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await vi.waitFor(async () => {
      await t.settle();
      expect(t.views.some((m) => m.type === 'notice')).toBe(true);
    });
    expect(t.views.filter((m) => m.type === 'next-opening')).toEqual([]);
  });

  it('the browser ending as the last tab closes: the views stop showing that it opens again', async () => {
    const t = await testBackground();
    const { createdWindows } = fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/a' });
    await nextOnClose(t, w, 'next');
    closeTab(t, 1, 10, false);
    t.browserModel.windows.delete(1);
    t.browserModel.windows.delete(2);
    t.events.windowRemoved(1);
    t.events.windowRemoved(2);
    await vi.waitFor(async () => {
      await t.settle();
      expect(t.logged.some((entry) => entry.kind === 'next-tab-skip')).toBe(true);
    });
    await t.settle();
    expect(createdWindows).toEqual([]);
    const opening = t.views.flatMap((m) => (m.type === 'next-opening' ? [m.windows] : []));
    expect(opening).toEqual([[{ windowId: w, tabId: 'next' }], []]);
  });

  it('the window failing to open again: the views stop showing that it opens again', async () => {
    const failures: unknown[] = [];
    const t = await testBackground({ onError: (error) => failures.push(error) });
    fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/a' });
    await nextOnClose(t, w, 'next');
    // Something on the way fails.
    const finish = t.state.sync.finishClosingOf.bind(t.state.sync);
    vi.spyOn(t.state.sync, 'finishClosingOf').mockImplementation((id) => {
      if (id === w) throw new Error('Failed on the way');
      finish(id);
    });
    closeTab(t, 1, 10, false);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await vi.waitFor(async () => {
      await t.settle();
      const opening = t.views.flatMap((m) => (m.type === 'next-opening' ? [m.windows] : []));
      expect(opening).toEqual([[{ windowId: w, tabId: 'next' }], []]);
    });
    expect(t.state.nextOpening.size).toBe(0);
    expect(failures).toEqual([new Error('Failed on the way')]);
  });

  it('its last unpinned tab closed beside a pinned one: the next opens in the same window', async () => {
    const t = await testBackground();
    const { createdTabs, createdWindows } = fakeChrome(t);
    const w = await openWindow(t, 1, { 10: 'https://example.com/p', 11: 'https://example.com/a' });
    t.browserModel.tab(10)!.pinned = true;
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>(t.state.sync.nodeOfTab(10)!.id, { pinned: true });
    });
    await nextOnClose(t, w, 'next');
    closeTab(t, 1, 11, false);
    await t.settle();
    expect(createdTabs).toMatchObject([{ windowId: 1, url: 'https://example.com/next' }]);
    expect(createdWindows).toEqual([]);
    expect((t.state.sync.tree.get('next') as TabNode).chromeTabId).not.toBeNull();
    expect(t.state.nextOpening.size).toBe(0);
  });

  it('the tab in front closed beside two others: the first of them comes to the front', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const update = vi.mocked(browser.tabs.update);
    const w = await openWindow(t, 1, {
      10: 'https://example.com/a',
      11: 'https://example.com/b',
      12: 'https://example.com/c',
    });
    await nextOnClose(t, w, 'next');
    t.events.tabActivated({ tabId: 12, windowId: 1 });
    await t.settle();
    // As the browsers do: the tab closed first, then the one it brings to the front.
    closeTab(t, 1, 12, false);
    t.events.tabActivated({ tabId: 11, windowId: 1 });
    await t.settle();
    expect(update).toHaveBeenCalledWith(10, { active: true });
    expect(t.logged).toContainEqual({ kind: 'next-front', data: { window: 1 } });
    update.mockClear();
    // The user goes to another tab and closes the one just left: the tab chosen stays in front.
    t.browserModel.addTab(1, 13, 'https://example.com/d');
    t.events.tabCreated(t.browserModel.tab(13)!);
    await t.settle();
    t.events.tabActivated({ tabId: 13, windowId: 1 });
    closeTab(t, 1, 11, false);
    await t.settle();
    expect(update).not.toHaveBeenCalledWith(expect.anything(), { active: true });
  });

  it('the tab in front closed while the background slept: the rule holds as it was before', async () => {
    // Before it slept, c was in front of window 1; waking, nothing else is known yet.
    let read!: () => void;
    const ready = new Promise<void>((resolve) => (read = resolve));
    const t = await testBackground({
      stored: ready.then(() => ({ tabsInFront: [[1, 12]] })),
    });
    fakeChrome(t);
    const update = vi.mocked(browser.tabs.update);
    const w = await openWindow(t, 1, {
      10: 'https://example.com/a',
      11: 'https://example.com/b',
      12: 'https://example.com/c',
    });
    await nextOnClose(t, w, 'next');
    // The browser, asked at the start, answers before the close is handled: with b.
    t.state.inFront.set(1, 11);
    closeTab(t, 1, 12, false);
    t.events.tabActivated({ tabId: 11, windowId: 1 });
    read();
    await vi.waitFor(async () => {
      await t.settle();
      expect(update).toHaveBeenCalledWith(10, { active: true });
    });
  });

  it('a private window not yet known after a start: its tab in front is never kept', async () => {
    const t = await testBackground();
    // The extension started with a private window open: no event named it, the browser is
    // asked and has not answered.
    let answer!: (windows: Browser.windows.Window[]) => void;
    const pending = new Promise<Browser.windows.Window[]>((resolve) => (answer = resolve));
    vi.spyOn(browser.windows, 'getAll').mockImplementation(
      (() => pending) as unknown as typeof browser.windows.getAll,
    );
    const refreshed = t.privateWindows.refreshPrivate();
    t.state.inFront.set(5, 50);
    t.events.tabActivated({ tabId: 51, windowId: 5 });
    t.events.tabActivated({ tabId: 10, windowId: 1 });
    await t.settle();
    const fronts = () =>
      t.session.flatMap((items) => (items.tabsInFront ? [items.tabsInFront] : []));
    expect(fronts()).toEqual([]);
    answer([{ id: 5, incognito: true } as Browser.windows.Window]);
    await refreshed;
    await vi.waitFor(() => expect(fronts().length).toBeGreaterThan(0));
    expect(fronts().flat(2)).not.toContain(5);
    expect(fronts().flat(2)).not.toContain(50);
    expect(fronts().flat(2)).not.toContain(51);
    expect(fronts().at(-1)).toEqual([[1, 10]]);
  });

  it('a private window open at the start: a new tab goes below its tab in front, nothing kept', async () => {
    const t = await testBackground();
    t.state.newTabBelow = true;
    const arrange = vi.spyOn(t.actions, 'arrangeNewTab').mockResolvedValue(true);
    // The start's question to the browser: window 5 is private, no event named it yet.
    frontsAtStart(
      [
        { id: 50, windowId: 5, incognito: true },
        { id: 10, windowId: 1, incognito: false },
      ],
      t.state.inFront,
      t.privateWindows.tabSeen,
    );
    expect(t.privateWindows.isPrivate(5)).toBe(true);
    const blank = { id: 51, windowId: 5, index: 1, incognito: true, url: 'chrome://newtab/' };
    t.events.tabCreated(blank as Browser.tabs.Tab);
    await t.settle();
    expect(arrange).toHaveBeenCalledWith(expect.objectContaining({ id: 51 }), 50);
    t.events.tabActivated({ tabId: 51, windowId: 5 });
    await t.settle();
    await vi.waitFor(() =>
      expect(t.session.some((items) => items.tabsInFront !== undefined)).toBe(true),
    );
    const kept = t.session.flatMap((items) => (items.tabsInFront ? [items.tabsInFront] : []));
    expect(kept.flat(2)).not.toContain(5);
    expect(kept.flat(2)).not.toContain(50);
    expect(kept.flat(2)).not.toContain(51);
  });

  it('the window closed with both its open tabs: it stays closed, nothing opens', async () => {
    const t = await testBackground();
    const { createdTabs, createdWindows } = fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/a', 11: 'https://example.com/b' });
    await nextOnClose(t, w, 'next');
    closeTab(t, 1, 10, true);
    closeTab(t, 1, 11, true);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await t.settle();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await t.settle();
    expect(createdTabs).toEqual([]);
    expect(createdWindows).toEqual([]);
    expect(t.logged.some((entry) => entry.kind === 'next-tab')).toBe(false);
  });

  it('the browser closing the window with its tabs opens nothing in it', async () => {
    const t = await testBackground();
    const { createdTabs } = fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/a', 11: 'https://example.com/b' });
    await nextOnClose(t, w, 'next');
    closeTab(t, 1, 10, true);
    await t.settle();
    expect(createdTabs).toEqual([]);
  });
});

describe('browser events', () => {
  it('a tab that now shows the tree view leaves the tree', async () => {
    const t = await testBackground();
    await openWindow(t, 1, { 10: 'https://example.com/a', 11: 'https://example.com/b' });
    const own = browser.runtime.getURL('/tree.html');
    const tab = { ...t.browserModel.tab(11)!, url: own };
    t.events.tabUpdated(11, { url: own }, tab);
    await t.settle();
    expect(t.state.sync.nodeOfTab(11)).toBeUndefined();
    expect(t.state.sync.nodeOfTab(10)).toBeDefined();
  });

  it('a tab back from the tree view to a page is in the tree again at once', async () => {
    const t = await testBackground();
    await openWindow(t, 1, { 10: 'https://example.com/a', 11: 'https://example.com/b' });
    const own = browser.runtime.getURL('/tree.html');
    t.events.tabUpdated(11, { url: own }, { ...t.browserModel.tab(11)!, url: own });
    await t.settle();
    expect(t.state.sync.nodeOfTab(11)).toBeUndefined();
    const back = 'https://example.com/c';
    t.browserModel.windows.get(1)!.tabs.find((tab) => tab.id === 11)!.url = back;
    t.events.tabUpdated(11, { url: back }, t.browserModel.tab(11)!);
    await t.settle();
    expect(t.state.sync.nodeOfTab(11)).toMatchObject({ url: back });
  });

  it('a tab replaced by the browser keeps its entry, and the log has only the ids', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await openWindow(t, 1, { 10: 'https://example.com/a' });
    const node = t.state.sync.nodeOfTab(10)!;
    t.browserModel.removeTab(10);
    t.browserModel.addTab(1, 30, 'https://example.com/a');
    t.events.tabReplaced(30, 10);
    await t.settle();
    expect(t.state.sync.nodeOfTab(30)?.id).toBe(node.id);
    expect(t.logged.filter((entry) => entry.kind === 'tab-replaced')).toEqual([
      { kind: 'tab-replaced', data: { addedTab: 30, removedTab: 10 } },
    ]);
  });

  it('a tab replaced, its update first: one entry, the one it had', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const windowId = await openWindow(t, 1, {
      10: 'https://example.com/a',
      11: 'https://example.com/b',
    });
    const node = t.state.sync.nodeOfTab(10)!;
    t.browserModel.removeTab(10);
    const added = t.browserModel.addTab(1, 30, 'https://example.com/a');
    // Chrome may tell of the new tab before it says that it replaced one.
    t.events.tabUpdated(30, { discarded: true }, added);
    t.events.tabReplaced(30, 10);
    await t.settle();
    expect(t.state.sync.nodeOfTab(30)?.id).toBe(node.id);
    const tabs = t.state.sync.tree.descendantsOf(windowId).filter((n) => n.type === 'tab');
    expect(tabs.map((n) => (n as TabNode).chromeTabId).sort()).toEqual([11, 30]);
  });

  it('a private tab replaced is not in the log, not even by its ids', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await openWindow(t, 1, { 10: 'https://example.com/a' }, true);
    t.browserModel.removeTab(10);
    t.browserModel.addTab(1, 30, 'https://example.com/a');
    t.events.tabReplaced(30, 10);
    await t.settle();
    expect(t.logged.filter((entry) => entry.kind === 'tab-replaced')).toEqual([]);
  });

  it('the tab in front goes to the window, when the room follows it', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const w = await openWindow(t, 1, { 10: 'https://example.com/a', 11: 'https://example.com/b' });
    t.state.mirrorActive = true;
    t.events.tabActivated({ tabId: 11, windowId: 1 });
    await t.settle();
    expect((t.state.sync.tree.get(w) as WindowNode).activeTab).toBe(t.state.sync.nodeOfTab(11)!.id);
  });

  it('without bounds events (Firefox), a window is read again when the focus leaves it', async () => {
    const t = await testBackground({ hasBoundsEvent: false });
    fakeChrome(t);
    await openWindow(t, 1, { 10: 'https://example.com/a' });
    await openWindow(t, 2, { 20: 'https://example.com/b' });
    t.events.focusChanged(1);
    await t.settle();
    // Changed in the browser without an event the tree heard of.
    t.browserModel.addTab(1, 12, 'https://example.com/unheard');
    t.events.focusChanged(2);
    await t.settle();
    expect(t.state.sync.nodeOfTab(12)).toBeDefined();
  });

  it('with bounds events, leaving a window does not read it again', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await openWindow(t, 1, { 10: 'https://example.com/a' });
    await openWindow(t, 2, { 20: 'https://example.com/b' });
    t.events.focusChanged(1);
    await t.settle();
    t.browserModel.addTab(1, 12, 'https://example.com/unheard');
    t.events.focusChanged(2);
    await t.settle();
    expect(t.state.sync.nodeOfTab(12)).toBeUndefined();
  });
});

describe('a window the user closed', () => {
  // The grace for a window that may come back counts from when the closing is marked: on
  // waking, the event comes before the start, which can hold the queue for a while.
  it('goes to the archive although the queue was busy when it closed', async () => {
    // Before the background: its clock is the faked one.
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    // In steps: saving waits for the database, which fake timers do not move.
    const run = async (ms: number) => {
      for (let passed = 0; passed < ms; passed += 100) {
        await vi.advanceTimersByTimeAsync(100);
        for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
      }
    };
    try {
      const t = await testBackground();
      for (const [windowId, tabs] of [
        [2, [20]],
        [1, [10, 11]],
      ] as const) {
        t.browserModel.open(windowId, false);
        t.events.windowCreated({ id: windowId, incognito: false });
        for (const id of tabs) {
          t.events.tabCreated(t.browserModel.addTab(windowId, id, `https://example.com/${id}`));
        }
      }
      await run(500);
      const w = windowNode(t, 1)!.id;
      // A slow start of the woken background, still running when the event comes.
      t.commit.enqueue(() => new Promise<void>((resolve) => setTimeout(resolve, 500)));
      t.browserModel.windows.delete(1);
      t.events.tabRemoved(10, { windowId: 1, isWindowClosing: true });
      t.events.tabRemoved(11, { windowId: 1, isWindowClosing: true });
      t.events.windowRemoved(1);
      await run(10000);
      const win = t.state.sync.tree.get(w) as WindowNode | undefined;
      expect(win?.chromeWindowId).toBeNull();
      expect(win?.closingSince).toBeUndefined();
      expect(win?.archivedAt).toBeDefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the tree window becomes known', () => {
  /** An open window with these pages in the browser and in the tree; its entry. */
  async function openWindow(t: Background, urls: string[]) {
    t.browserModel.open(1, false);
    t.events.windowCreated({ id: 1, incognito: false });
    urls.forEach((url, i) => t.events.tabCreated(t.browserModel.addTab(1, 10 + i, url)));
    await t.settle();
    vi.spyOn(browser.windows, 'get').mockImplementation(((id: number) =>
      Promise.resolve({ id, tabs: t.browserModel.windows.get(id)?.tabs })) as never);
    return t.state.sync.tree.childrenOf(ROOT_ID)[0]?.id;
  }

  it('its blank first tab in Firefox leaves no entry', async () => {
    const t = await testBackground();
    expect(await openWindow(t, ['about:blank'])).toBeDefined();
    t.events.treeWindowKnown(1);
    await t.settle();
    expect(t.state.sync.tree.childrenOf(ROOT_ID)).toEqual([]);
  });

  it('a window with other pages never loses its entry for it', async () => {
    const t = await testBackground();
    const id = await openWindow(t, ['https://example.com/a', 'https://example.com/b']);
    const before = new Map(t.state.sync.tree.map);
    t.events.treeWindowKnown(1);
    await t.settle();
    expect(t.state.sync.tree.get(id!)).toMatchObject({ chromeWindowId: 1 });
    expect(new Map(t.state.sync.tree.map)).toEqual(before);
  });
});

describe("Tab-Bat's small window (Firefox: a blank tab first)", () => {
  // Opened in a queue task (the browser's menu); the browser's events about it come meanwhile,
  // the answer of `windows.create` before they are handled (`early`) or after (late).
  for (const early of [true, false]) {
    it(`is no window of the tree, and its close no step to undo (${early ? 'id known first' : 'id late'})`, async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
      const run = async (ms: number) => {
        for (let passed = 0; passed < ms; passed += 100) {
          await vi.advanceTimersByTimeAsync(100);
          for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
        }
      };
      try {
        const t = await testBackground();
        await openWindow(t, 1, { 10: 'https://example.com/a' });
        await run(500);
        const before = t.commit.latest('undo');
        const page = browser.runtime.getURL('/quicklist.html?link=token');
        t.commit.enqueue(() => {
          t.browserModel.open(5, false);
          t.events.windowCreated({ id: 5, incognito: false });
          t.events.tabCreated(t.browserModel.addTab(5, 50, 'about:blank'));
          if (early) t.state.sync.ownWindow(5);
        });
        await run(200);
        if (!early) t.commit.enqueue(() => t.state.sync.ownWindow(5));
        t.browserModel.windows.get(5)!.tabs.find((tab) => tab.id === 50)!.url = page;
        t.events.tabUpdated(50, { url: page }, t.browserModel.tab(50)!);
        await run(200);
        expect(windowNode(t, 5)).toBeUndefined();
        t.browserModel.windows.delete(5);
        t.events.tabRemoved(50, { windowId: 5, isWindowClosing: true });
        t.events.windowRemoved(5);
        await run(10000);
        expect(windowNode(t, 5)).toBeUndefined();
        expect(t.commit.latest('undo')).toBe(before);
        expect(t.logged.some((entry) => entry.kind === 'windows-closed')).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });
  }
});

describe('the reading mark of a window worked through tab by tab', () => {
  /** The tabs of a window that carry the reading mark. */
  const marked = (t: Background, windowId: NodeId) =>
    t.state.sync.tree
      .descendantsOf(windowId)
      .filter((n) => n.type === 'tab' && n.readingMark === true)
      .map((n) => n.id);

  /** Saved tabs put at the end of a window. */
  async function savedTabs(t: Background, windowId: NodeId, ids: string[]): Promise<void> {
    t.commit.enqueue(() => {
      for (const id of ids) {
        t.state.sync.tree.insert(
          {
            id,
            type: 'tab',
            chromeTabId: null,
            url: `https://example.com/${id}`,
            title: id,
            pinned: false,
            active: false,
          },
          windowId,
        );
      }
    });
    await t.settle();
  }

  /** A window open with tab e (10) beside a pinned one (9), saved f, g, h, worked in order. */
  async function reading(t: Background) {
    const w = await openWindow(t, 1, { 9: 'https://example.com/p', 10: 'https://example.com/e' });
    t.browserModel.tab(9)!.pinned = true;
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>(t.state.sync.nodeOfTab(9)!.id, { pinned: true });
    });
    t.events.tabActivated({ tabId: 10, windowId: 1 });
    await savedTabs(t, w, ['f', 'g', 'h']);
    // Switched on in the open window: the mark on the tab in front.
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: 'order' });
    await t.settle();
    return { w, e: t.state.sync.nodeOfTab(10)!.id };
  }

  it('switched on in an open window: on the tab in front; it moves on with each step', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await reading(t);
    expect(marked(t, w)).toEqual([e]);
    // e done: f opens beside the pinned tab and takes the mark; e is gone.
    closeTab(t, 1, 10, false);
    await t.settle();
    expect(marked(t, w)).toEqual(['f']);
    expect((t.state.sync.tree.get('f') as TabNode).chromeTabId).not.toBeNull();
    expect(t.state.sync.tree.get(e)).toBeUndefined();
    expect(t.logged).toContainEqual({
      kind: 'next-tab',
      data: { node: w, mode: 'order', source: 'order' },
    });
    // f done: g.
    const f = (t.state.sync.tree.get('f') as TabNode).chromeTabId!;
    closeTab(t, 1, f, false);
    await t.settle();
    expect(marked(t, w)).toEqual(['g']);
  });

  it('"Open this tab next": it waits behind the tab being read, one undo step', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await reading(t);
    await t.fromView({ type: 'queue', nodeIds: ['h'], move: 'next' });
    expect(marked(t, w)).toEqual([e]);
    expect(waits(t, w)).toEqual(['h']);
    expect(t.commit.latest('undo')?.label).toContain(texts.contextMenu.openNext);
    expect(t.logged).toContainEqual({
      kind: 'queue',
      data: { node: 'h', count: 1, move: 'next' },
    });
    // There already: nothing changes, no step.
    const before = t.commit.latest('undo');
    await t.fromView({ type: 'queue', nodeIds: ['h'], move: 'next' });
    expect(t.commit.latest('undo')).toBe(before);
    // e closes: h opens, not f.
    closeTab(t, 1, 10, false);
    await t.settle();
    expect((t.state.sync.tree.get('h') as TabNode).chromeTabId).not.toBeNull();
    expect((t.state.sync.tree.get('f') as TabNode).chromeTabId).toBeNull();
    expect(marked(t, w)).toEqual(['h']);
    expect(waits(t, w)).toEqual([]);
    expect(t.state.sync.tree.get(e)).toBeUndefined();
    expect(t.logged).toContainEqual({
      kind: 'next-tab',
      data: { node: w, mode: 'order', source: 'queue' },
    });
  });

  it('undo of "Open this tab next" takes the tab out of the queue again', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await reading(t);
    await t.fromView({ type: 'queue', nodeIds: ['g'], move: 'next' });
    expect(waits(t, w)).toEqual(['g']);
    await t.fromView({ type: 'undo' });
    await t.settle();
    expect(waits(t, w)).toEqual([]);
    expect(marked(t, w)).toEqual([e]);
  });

  it('the marked saved tab deleted: the mark jumps to the following one, in the same undo step', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await reading(t);
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>(e, { readingMark: undefined });
      t.state.sync.tree.update<TabNode>('g', { readingMark: true });
    });
    await t.settle();
    await t.fromView({ type: 'delete', nodeId: 'g' });
    await t.settle();
    expect(marked(t, w)).toEqual(['h']);
    await t.fromView({ type: 'undo' });
    await t.settle();
    expect(marked(t, w)).toEqual(['g']);
  });

  it.each([
    ['deleted', { type: 'delete', nodeId: 'g' }],
    ['pinned', { type: 'set-pinned', nodeId: 'g', pinned: true }],
    ['moved to a new window', { type: 'new-window', nodeIds: ['g'] }],
    ['marked "Open with the window"', { type: 'set-start-tab', nodeIds: ['g'], on: true }],
  ] as const)(
    'a queued tab %s: the rest moves up, and one undo brings it back to its place',
    async (_, message) => {
      const t = await testBackground();
      fakeChrome(t);
      const { w, e } = await reading(t);
      await t.fromView({ type: 'queue', nodeIds: ['h'], move: 'next' });
      await t.fromView({ type: 'queue', nodeIds: ['g'], move: 'next' });
      expect(waits(t, w)).toEqual(['g', 'h']);
      await t.fromView(message as unknown as FromViewMessage);
      await t.settle();
      expect(waits(t, w)).toEqual(['h']);
      expect((t.state.sync.tree.get('g') as TabNode | undefined)?.queueOrder).toBeUndefined();
      await t.fromView({ type: 'undo' });
      await t.settle();
      expect(waits(t, w)).toEqual(['g', 'h']);
      expect(marked(t, w)).toEqual([e]);
    },
  );

  it('a tab opened by hand beside the one being read does not take the mark', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await reading(t);
    await t.fromView({ type: 'restore', nodeId: 'h' });
    await t.settle();
    expect((t.state.sync.tree.get('h') as TabNode).chromeTabId).not.toBeNull();
    expect(marked(t, w)).toEqual([e]);
    // e closes beside h: done, nothing opens; the mark goes on to f, which opens next.
    closeTab(t, 1, 10, false);
    await t.settle();
    expect(marked(t, w)).toEqual(['f']);
    expect((t.state.sync.tree.get('f') as TabNode).chromeTabId).toBeNull();
  });

  it('the marked tab kept by a star, closed beside another: done, the mark goes on', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await reading(t);
    await t.fromView({ type: 'restore', nodeId: 'h' });
    await t.fromView({ type: 'set-favorite', nodeIds: [e], favorite: true });
    await t.settle();
    closeTab(t, 1, 10, false);
    await t.settle();
    // Kept as saved, without the mark.
    expect((t.state.sync.tree.get(e) as TabNode).chromeTabId).toBeNull();
    expect(marked(t, w)).toEqual(['f']);
  });

  it('a queued tab opened by hand beside the read one, closed: it leaves the queue, also kept by a star', async () => {
    for (const favorite of [false, true]) {
      const t = await testBackground();
      fakeChrome(t);
      const { w, e } = await reading(t);
      await t.fromView({ type: 'set-favorite', nodeIds: ['g'], favorite });
      await t.fromView({ type: 'queue', nodeIds: ['g', 'h'], move: 'next' });
      await t.fromView({ type: 'restore', nodeId: 'g' });
      await t.settle();
      // Open: no place shown, the rest moved up; e is still the one being read.
      expect(waits(t, w)).toEqual(['h']);
      closeTab(t, 1, (t.state.sync.tree.get('g') as TabNode).chromeTabId!, false);
      await t.settle();
      expect(t.state.sync.tree.get('g') !== undefined).toBe(favorite);
      expect(waits(t, w)).toEqual(['h']);
      expect(marked(t, w)).toEqual([e]);
    }
  });

  it('the queue to its end, then the order goes on after the last tab read; stars do not queue again', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await reading(t);
    await t.fromView({ type: 'set-favorite', nodeIds: ['g'], favorite: true });
    await t.fromView({ type: 'queue', nodeIds: ['g'], move: 'end' });
    await t.fromView({ type: 'queue', nodeIds: ['f'], move: 'end' });
    // Each read for a while: tabs closed within a moment belong together.
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const read = async () => {
      now += 60_000;
      const [id] = marked(t, w);
      closeTab(t, 1, (t.state.sync.tree.get(id!) as TabNode).chromeTabId!, false);
      await t.settle();
      return marked(t, w);
    };
    expect(marked(t, w)).toEqual([e]);
    expect(await read()).toEqual(['g']);
    expect(waits(t, w)).toEqual(['f']);
    expect(await read()).toEqual(['f']);
    expect((t.state.sync.tree.get('g') as TabNode).chromeTabId).toBeNull();
    expect(waits(t, w)).toEqual([]);
    // After f in the window: g, kept by its star, is saved there and comes by the order.
    expect(await read()).toEqual(['g']);
    expect(await read()).toEqual(['h']);
  });

  it.each([false, true])(
    'a queued tab opened by hand that stays alone, then closed as the last and kept: it waits no more (the browser says that the window closes: %s)',
    async (windowCloses) => {
      const t = await testBackground();
      const { createdWindows } = fakeChrome(t);
      await openWindow(t, 2, { 20: 'https://example.com/other' });
      const w = await openWindow(t, 1, { 10: 'https://example.com/e' });
      t.events.tabActivated({ tabId: 10, windowId: 1 });
      await savedTabs(t, w, ['f', 'g', 'h']);
      await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: 'order' });
      await t.fromView({ type: 'set-favorite', nodeIds: ['g'], favorite: true });
      await t.fromView({ type: 'queue', nodeIds: ['g', 'h'], move: 'end' });
      await t.fromView({ type: 'restore', nodeId: 'g' });
      await t.settle();
      let now = Date.now();
      vi.spyOn(Date, 'now').mockImplementation(() => now);
      now += 60_000;
      closeTab(t, 1, 10, false);
      await t.settle();
      now += 60_000;
      closeTab(t, 1, (t.state.sync.tree.get('g') as TabNode).chromeTabId!, windowCloses);
      t.browserModel.windows.delete(1);
      t.events.windowRemoved(1);
      await vi.waitFor(async () => {
        await t.settle();
        expect(createdWindows).toHaveLength(1);
      });
      await t.settle();
      expect(marked(t, w)).toEqual(['h']);
      expect((t.state.sync.tree.get('h') as TabNode).chromeTabId).not.toBeNull();
      expect((t.state.sync.tree.get('g') as TabNode).chromeTabId).toBeNull();
      expect(waits(t, w)).toEqual([]);
    },
  );

  it('moved along with the tab above it, or in a merged window: it waits there no more; undo brings it back', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w } = await reading(t);
    const v = await openWindow(t, 2, { 20: 'https://example.com/other' });
    await savedTabs(t, v, ['y']);
    await t.fromView({ type: 'set-next-on-close', nodeId: v, mode: 'order' });
    await t.fromView({ type: 'move', nodeId: 'h', targetId: 'g', position: 'inside' });
    await t.fromView({ type: 'queue', nodeIds: ['h'], move: 'end' });
    expect(waits(t, w)).toEqual(['h']);
    await t.fromView({ type: 'move', nodeId: 'g', targetId: 'y', position: 'after' });
    await t.settle();
    expect((t.state.sync.tree.get('h') as TabNode).parentId).toBe('g');
    expect([waits(t, w), waits(t, v)]).toEqual([[], []]);
    await t.fromView({ type: 'undo' });
    await t.settle();
    expect([waits(t, w), waits(t, v)]).toEqual([['h'], []]);
    await t.fromView({ type: 'move', nodeId: w, targetId: v, position: 'inside' });
    await t.settle();
    expect(t.state.sync.tree.get('h')).toBeDefined();
    expect(waits(t, v)).toEqual([]);
  });

  it('"Clear queue": one step, undone as one; no tab of a private window in the log', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await reading(t);
    await t.fromView({ type: 'queue', nodeIds: ['f', 'h'], move: 'end' });
    await t.fromView({ type: 'clear-queue', nodeId: w });
    expect(waits(t, w)).toEqual([]);
    expect(marked(t, w)).toEqual([e]);
    expect(t.commit.latest('undo')?.label).toContain(texts.contextMenu.clearQueue);
    await t.fromView({ type: 'undo' });
    await t.settle();
    expect(waits(t, w)).toEqual(['f', 'h']);
    expect(t.logged.filter((entry) => entry.kind === 'queue')).toHaveLength(2);
    const p = await openWindow(t, 5, { 50: 'https://example.com/secret' }, true);
    expect((t.state.sync.tree.get(p) as WindowNode).listId).toBe(PRIVATE_LIST);
    t.events.tabActivated({ tabId: 50, windowId: 5 });
    await savedTabs(t, p, ['s1', 's2']);
    await t.fromView({ type: 'set-next-on-close', nodeId: p, mode: 'order' });
    await t.fromView({ type: 'queue', nodeIds: ['s2'], move: 'next' });
    expect(waits(t, p)).toEqual(['s2']);
    await t.fromView({ type: 'clear-queue', nodeId: p });
    expect(waits(t, p)).toEqual([]);
    expect(t.logged.filter((entry) => entry.kind === 'queue')).toHaveLength(2);
  });

  it('a tab Tab-Bat puts back (undo) is no new reading: the mark stays', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/e' });
    await savedTabs(t, w, ['f', 'g']);
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: 'order' });
    const e = t.state.sync.nodeOfTab(10)!.id;
    await t.fromView({ type: 'queue', nodeIds: ['g'], move: 'next' });
    await t.fromView({ type: 'delete', nodeId: e });
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await t.settle();
    // The window opened again with g, the next.
    expect((t.state.sync.tree.get('g') as TabNode).chromeTabId).not.toBeNull();
    await t.fromView({ type: 'undo' });
    await t.settle();
    // e open again on its own, being read as before; g, saved again, waits in the queue again.
    expect((t.state.sync.tree.get(e) as TabNode).chromeTabId).not.toBeNull();
    expect((t.state.sync.tree.get('g') as TabNode).chromeTabId).toBeNull();
    expect(marked(t, w)).toEqual([e]);
    expect(waits(t, w)).toEqual(['g']);
  });

  it('a tab Tab-Bat puts back (undo) is no new reading: a mark on a saved tab stays', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/e' });
    await savedTabs(t, w, ['f', 'g']);
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: 'order' });
    const e = t.state.sync.nodeOfTab(10)!.id;
    // On the saved g while e is open, as a device on a version without the queue sets it.
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>(e, { readingMark: undefined });
      t.state.sync.tree.update<TabNode>('g', { readingMark: true });
    });
    await t.settle();
    await t.fromView({ type: 'delete', nodeId: e });
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await t.settle();
    // The window opened again with g, the next.
    expect((t.state.sync.tree.get('g') as TabNode).chromeTabId).not.toBeNull();
    await t.fromView({ type: 'undo' });
    await t.settle();
    // e open again on its own; g, saved again, keeps the mark.
    expect((t.state.sync.tree.get(e) as TabNode).chromeTabId).not.toBeNull();
    expect((t.state.sync.tree.get('g') as TabNode).chromeTabId).toBeNull();
    expect(marked(t, w)).toEqual(['g']);
  });

  /**
   * A window worked in order, not one by one: e (10, in front, marked) and b (11) open, f, g
   * and h saved; another window keeps the browser running.
   */
  async function readingTwoOpen(t: Background) {
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, {
      10: 'https://example.com/e',
      11: 'https://example.com/b',
    });
    t.events.tabActivated({ tabId: 10, windowId: 1 });
    await savedTabs(t, w, ['f', 'g', 'h']);
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: 'order' });
    await t.settle();
    return { w, e: t.state.sync.nodeOfTab(10)!.id, b: t.state.sync.nodeOfTab(11)!.id };
  }

  /** The user closes window 1 with its close button: its tabs, then the window. */
  async function closeWindowOne(t: Background, w: NodeId, tabs: number[]) {
    for (const id of tabs) closeTab(t, 1, id, true);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await t.settle();
    // The grace is over.
    t.commit.enqueue(() => t.state.sync.finishClosingOf(w));
    await t.settle();
  }

  it('the close button with several open tabs: the tab being read stays saved with its mark', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e, b } = await readingTwoOpen(t);
    expect(marked(t, w)).toEqual([e]);
    await closeWindowOne(t, w, [10, 11]);
    const window = t.state.sync.tree.get(w) as WindowNode;
    expect(window.chromeWindowId).toBeNull();
    expect(window.archivedAt).toBeUndefined();
    expect(t.state.sync.tree.get(e)).toMatchObject({ parentId: w, chromeTabId: null });
    expect(marked(t, w)).toEqual([e]);
    // b went to the archive, in a window of its own.
    const archived = t.state.sync.tree.get(t.state.sync.tree.get(b)!.parentId!) as WindowNode;
    expect(archived.id).not.toBe(w);
    expect(archived.archivedAt).toBeDefined();
  });

  it('the close button with open tabs only: the tab being read stays, the others go to the archive', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, {
      10: 'https://example.com/e',
      11: 'https://example.com/b',
    });
    t.events.tabActivated({ tabId: 10, windowId: 1 });
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: 'order' });
    await t.settle();
    const e = t.state.sync.nodeOfTab(10)!.id;
    expect(marked(t, w)).toEqual([e]);
    await closeWindowOne(t, w, [10, 11]);
    expect((t.state.sync.tree.get(w) as WindowNode).archivedAt).toBeUndefined();
    expect(t.state.sync.tree.get(e)).toMatchObject({ parentId: w, chromeTabId: null });
    expect(marked(t, w)).toEqual([e]);
  });

  it('the close button on its only open tab: done, the next opens and takes the mark', async () => {
    const t = await testBackground();
    const { createdWindows } = fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/e' });
    await savedTabs(t, w, ['f', 'g']);
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: 'order' });
    const e = t.state.sync.nodeOfTab(10)!.id;
    expect(marked(t, w)).toEqual([e]);
    // Chrome reports the last tab as closing alone, then the window.
    closeTab(t, 1, 10, false);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await vi.waitFor(async () => {
      await t.settle();
      expect(createdWindows).toHaveLength(1);
    });
    await t.settle();
    expect((t.state.sync.tree.get('f') as TabNode).chromeTabId).not.toBeNull();
    expect(marked(t, w)).toEqual(['f']);
    expect(t.state.sync.tree.get(e)).toBeUndefined();
  });

  /** `readingTwoOpen` closed with "Close and keep", then h chosen to open next. */
  async function closedWithMarkOnH(t: Background) {
    const opened = await readingTwoOpen(t);
    await t.fromView({ type: 'save-close', nodeId: opened.w });
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await t.settle();
    expect(marked(t, opened.w)).toEqual([opened.e]);
    await t.fromView({ type: 'queue', nodeIds: ['h'], move: 'next' });
    expect(marked(t, opened.w)).toEqual(['h']);
    return opened;
  }

  it('opening the whole window leaves the mark where it is', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await closedWithMarkOnH(t);
    await t.fromView({ type: 'restore', nodeId: w });
    await t.settle();
    expect((t.state.sync.tree.get(e) as TabNode).chromeTabId).not.toBeNull();
    expect((t.state.sync.tree.get('h') as TabNode).chromeTabId).not.toBeNull();
    expect(marked(t, w)).toEqual(['h']);
    // h was chosen for the queue: being read, it waits no more.
    expect((t.state.sync.tree.get('h') as TabNode).queueOrder).toBeUndefined();
  });

  it('several of its tabs opened at once (the tabs open last) leave the mark where it is', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e, b } = await closedWithMarkOnH(t);
    // e opens first, alone in its window.
    await t.fromView({
      type: 'batch',
      label: 'open',
      messages: [
        { type: 'restore', nodeId: e, together: true },
        { type: 'restore', nodeId: b, together: true },
      ],
      step: 'opened',
    });
    await t.settle();
    expect((t.state.sync.tree.get(e) as TabNode).chromeTabId).not.toBeNull();
    expect(marked(t, w)).toEqual(['h']);
  });

  it('one saved tab opened by hand in the closed window takes the mark', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w } = await closedWithMarkOnH(t);
    await t.fromView({ type: 'restore', nodeId: 'g' });
    await t.settle();
    expect((t.state.sync.tree.get('g') as TabNode).chromeTabId).not.toBeNull();
    expect(marked(t, w)).toEqual(['g']);
  });

  it('switched off: the mark stays stored and does nothing; switching between modes keeps it', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await reading(t);
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: 'random' });
    expect(marked(t, w)).toEqual([e]);
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: null });
    expect(marked(t, w)).toEqual([e]);
    await t.fromView({ type: 'queue', nodeIds: ['g'], move: 'next' });
    expect(marked(t, w)).toEqual([e]);
  });
});

describe('the last open tab of a window worked tab by tab, kept when it closes', () => {
  it.each([
    ['marked "Open with the window"', { startTab: true }, false],
    ['marked so, the browser saying that the window closes', { startTab: true }, true],
    ['a favorite', { favoriteAt: 1 }, false],
    ['with a note', { note: 'later' }, false],
    ['with a note, the window closing', { note: 'later' }, true],
  ] as const)(
    '%s: it stays saved, the window opens again with the next only, and undo opens it again',
    async (_, kept, isWindowClosing) => {
      const t = await testBackground();
      const { createdTabs, createdWindows } = fakeChrome(t);
      await openWindow(t, 2, { 20: 'https://example.com/other' });
      const w = await openWindow(t, 1, { 10: 'https://example.com/a' });
      await nextOnClose(t, w, 'next');
      const id = t.state.sync.nodeOfTab(10)!.id;
      t.commit.enqueue(() => void t.state.sync.tree.update<TabNode>(id, kept));
      await t.settle();
      // A step before it, which undo must not take back in its place.
      await t.fromView({ type: 'set-favorite', nodeIds: [w], favorite: true });
      const before = t.commit.latest('undo');
      closeTab(t, 1, 10, isWindowClosing);
      t.browserModel.windows.delete(1);
      t.events.windowRemoved(1);
      await vi.waitFor(async () => {
        await t.settle();
        expect((t.state.sync.tree.get('next') as TabNode).chromeTabId).not.toBeNull();
      });
      await t.settle();
      expect(createdWindows).toHaveLength(1);
      expect(createdTabs.length).toBeLessThanOrEqual(1);
      expect(t.state.sync.tree.get(id)).toMatchObject({ chromeTabId: null, ...kept });
      expect((t.state.sync.tree.get(w) as WindowNode).children).toEqual([id, 'next']);
      expect(t.commit.latest('undo')).toMatchObject({ reopen: [id] });
      await t.fromView({ type: 'undo' });
      await t.settle();
      expect((t.state.sync.tree.get(id) as TabNode).chromeTabId).not.toBeNull();
      expect((t.state.sync.tree.get('next') as TabNode).chromeTabId).not.toBeNull();
      // One step for the close: the one before it is next.
      expect(t.commit.latest('undo')).toEqual(before);
    },
  );
});

describe('the reading mark when the window ends', () => {
  const marked = (t: Background, windowId: NodeId) =>
    t.state.sync.tree
      .descendantsOf(windowId)
      .filter((n) => n.type === 'tab' && n.readingMark === true)
      .map((n) => n.id);

  /** A window set to one by one, worked in order: e (10, marked) and b (11) open, f saved. */
  async function lockedReading(t: Background) {
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/e' });
    t.events.tabActivated({ tabId: 10, windowId: 1 });
    await nextOnClose(t, w, 'f');
    t.commit.enqueue(() => {
      t.state.sync.tree.update<WindowNode>(w, { locked: true });
    });
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: null });
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: 'order' });
    const e = t.state.sync.nodeOfTab(10)!.id;
    // b opens beside e and comes to the front; e keeps the mark.
    t.events.tabCreated(t.browserModel.addTab(1, 11, 'https://example.com/b'));
    t.events.tabActivated({ tabId: 11, windowId: 1 });
    await t.settle();
    return { w, e };
  }

  it('"Close and keep": the marked tab stays saved with its mark and opens next time', async () => {
    const t = await testBackground();
    const { createdWindows } = fakeChrome(t);
    const { w, e } = await lockedReading(t);
    expect(marked(t, w)).toEqual([e]);
    await t.fromView({ type: 'save-close', nodeId: w });
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await t.settle();
    expect((t.state.sync.tree.get(e) as TabNode).chromeTabId).toBeNull();
    expect(marked(t, w)).toEqual([e]);
    await t.fromView({ type: 'restore', nodeId: w });
    await t.settle();
    expect(createdWindows).toMatchObject([{ url: 'https://example.com/e' }]);
    expect((t.state.sync.tree.get(e) as TabNode).chromeTabId).not.toBeNull();
    expect(marked(t, w)).toEqual([e]);
  });

  it('undo of the close puts the tabs back without moving the mark', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const { w, e } = await lockedReading(t);
    await t.fromView({ type: 'save-close', nodeId: w });
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await t.settle();
    await t.fromView({ type: 'undo' });
    await t.settle();
    // b, in front before, opened first and alone: still no new reading.
    expect((t.state.sync.tree.get(e) as TabNode).chromeTabId).not.toBeNull();
    expect(marked(t, w)).toEqual([e]);
  });
});

describe('Chrome unpins a pinned tab just before it closes it', () => {
  /** Pins a tab in the fake browser and reports it, as the browser does. */
  function setPinned(t: Background, tabId: number, pinned: boolean) {
    for (const window of t.browserModel.windows.values()) {
      const tab = window.tabs.find((tab) => tab.id === tabId);
      if (tab) tab.pinned = pinned;
    }
    t.events.tabUpdated(tabId, { pinned }, t.browserModel.tab(tabId)!);
  }
  const pinnedOf = (t: Background, nodeId: NodeId) =>
    (t.state.sync.tree.get(nodeId) as TabNode | undefined)?.pinned;
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function pinnedWindow(t: Background) {
    fakeChrome(t);
    await openWindow(t, 1, { 10: 'https://example.com/p', 11: 'https://example.com/b' });
    setPinned(t, 10, true);
    await t.settle();
    const node = t.state.sync.nodeOfTab(10)!;
    expect(node.pinned).toBe(true);
    return node.id;
  }

  it('its window closing: the saved entry keeps its pin', async () => {
    const t = await testBackground();
    const id = await pinnedWindow(t);
    setPinned(t, 10, false);
    t.browserModel.windows.delete(1);
    t.events.tabRemoved(10, { windowId: 1, isWindowClosing: true });
    t.events.tabRemoved(11, { windowId: 1, isWindowClosing: true });
    t.events.windowRemoved(1);
    await t.settle();
    await wait(200);
    await t.settle();
    expect(pinnedOf(t, id)).toBe(true);
  });

  it('the tab alone closing, its entry kept for its note: the entry keeps its pin', async () => {
    const t = await testBackground();
    const id = await pinnedWindow(t);
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>(id, { note: 'kept' });
    });
    setPinned(t, 10, false);
    closeTab(t, 1, 10, false);
    await t.settle();
    await wait(200);
    await t.settle();
    expect(t.state.sync.tree.get(id)).toMatchObject({ chromeTabId: null, pinned: true });
  });

  it('replaced by a tab with a new id meanwhile: the held unpin does not count', async () => {
    const t = await testBackground();
    const id = await pinnedWindow(t);
    setPinned(t, 10, false);
    t.browserModel.removeTab(10);
    t.browserModel.addTab(1, 30, 'https://example.com/p');
    t.browserModel.windows.get(1)!.tabs.find((tab) => tab.id === 30)!.pinned = true;
    t.events.tabReplaced(30, 10);
    await t.settle();
    await wait(200);
    await t.settle();
    expect(t.state.sync.nodeOfTab(30)?.id).toBe(id);
    expect(pinnedOf(t, id)).toBe(true);
  });

  it('unpinned by hand: the entry follows after a moment', async () => {
    const t = await testBackground();
    const id = await pinnedWindow(t);
    setPinned(t, 10, false);
    await t.settle();
    expect(pinnedOf(t, id)).toBe(true);
    await wait(200);
    await t.settle();
    expect(pinnedOf(t, id)).toBe(false);
  });

  it('tab by tab: a pinned tab closed beside only pinned tabs brings no next tab', async () => {
    const t = await testBackground();
    const { createdTabs, createdWindows } = fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/p', 11: 'https://example.com/q' });
    setPinned(t, 10, true);
    setPinned(t, 11, true);
    await t.settle();
    await nextOnClose(t, w, 'next');
    // Chrome unpins it just before it closes it: it still counts as pinned.
    setPinned(t, 10, false);
    closeTab(t, 1, 10, false);
    await t.settle();
    await wait(200);
    await t.settle();
    expect(createdTabs).toEqual([]);
    expect(createdWindows).toEqual([]);
    expect(t.state.sync.tree.get('next')).toMatchObject({ chromeTabId: null });
  });

  it('Firefox: an unpin counts at once', async () => {
    const t = await testBackground({ unpinsBeforeClose: false });
    const id = await pinnedWindow(t);
    setPinned(t, 10, false);
    await t.settle();
    expect(pinnedOf(t, id)).toBe(false);
  });
});

describe('Labs: the reading mark follows the tab in front', () => {
  const marked = (t: Background, windowId: NodeId) =>
    t.state.sync.tree
      .descendantsOf(windowId)
      .filter((n) => n.type === 'tab' && n.readingMark === true)
      .map((n) => n.id);

  /** Lets the fake time pass, the queue going on meanwhile. */
  const run = async (ms: number) => {
    for (let passed = 0; passed < ms; passed += 100) {
      await vi.advanceTimersByTimeAsync(100);
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    }
  };

  /** The browser brings a tab of window 1 to the front. */
  function activate(t: Background, tabId: number) {
    for (const tab of t.browserModel.windows.get(1)!.tabs) tab.active = tab.id === tabId;
    t.events.tabActivated({ tabId, windowId: 1 });
  }

  /**
   * The example of the experiment: window 1 worked in order with A (10) open, in front and
   * marked, the queue B, C, D (saved); E (12), F (13) and G (14) opened from A in the
   * background. Another window keeps the browser running.
   */
  async function example(marksFollowFront: boolean) {
    const t = await testBackground({ marksFollowFront });
    fakeChrome(t);
    await openWindow(t, 2, { 20: 'https://example.com/other' });
    const w = await openWindow(t, 1, { 10: 'https://example.com/a' });
    activate(t, 10);
    t.commit.enqueue(() => {
      for (const id of ['B', 'C', 'D']) {
        t.state.sync.tree.insert(
          {
            id,
            type: 'tab',
            chromeTabId: null,
            url: `https://example.com/${id}`,
            title: id,
            pinned: false,
            active: false,
          },
          w,
        );
      }
    });
    await t.fromView({ type: 'set-next-on-close', nodeId: w, mode: 'order' });
    await t.fromView({ type: 'queue', nodeIds: ['B', 'C', 'D'], move: 'end' });
    await run(2000);
    const a = t.state.sync.nodeOfTab(10)!.id;
    for (const [id, url] of [
      [12, 'https://example.com/e'],
      [13, 'https://example.com/f'],
      [14, 'https://example.com/g'],
    ] as const) {
      t.events.tabCreated(t.browserModel.addTab(1, id, url), 10);
    }
    await run(2000);
    expect(marked(t, w)).toEqual([a]);
    expect(waits(t, w)).toEqual(['B', 'C', 'D']);
    return { t, w, a, e: () => t.state.sync.nodeOfTab(12)!.id };
  }

  /** The user closes window 1 with its close button: its tabs, then the window. */
  async function closeWindowOne(t: Background, w: NodeId) {
    for (const id of [10, 12, 13, 14]) closeTab(t, 1, id, true);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await run(500);
    t.commit.enqueue(() => t.state.sync.finishClosingOf(w));
    await run(500);
  }

  it('the example: E in front, the window closed; next time E, then B, C, D', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const { t, w, a, e } = await example(true);
      const eId = e();
      activate(t, 12);
      // Quick switches write nothing yet; the mark goes once the front rests.
      await run(500);
      expect(marked(t, w)).toEqual([a]);
      await run(2000);
      expect(marked(t, w)).toEqual([eId]);
      expect(waits(t, w)).toEqual(['B', 'C', 'D']);
      await closeWindowOne(t, w);
      expect(t.state.sync.tree.get(eId)).toMatchObject({ parentId: w, chromeTabId: null });
      expect(marked(t, w)).toEqual([eId]);
      expect(nextShown(t.state.sync.tree.map, w)).toBe(eId);
      expect(waits(t, w)).toEqual([eId, 'B', 'C', 'D']);
      // An unnamed window: A, F and G stay saved in it too, outside the queue, also without
      // an archive (`closingOutcome` keeps them all).
      for (const url of ['a', 'f', 'g']) {
        const kept = t.state.sync.tree
          .descendantsOf(w)
          .find((n) => n.type === 'tab' && n.url === `https://example.com/${url}`) as TabNode;
        expect(kept).toMatchObject({ chromeTabId: null });
        expect(kept.queueOrder).toBeUndefined();
        expect(kept.readingMark).toBeUndefined();
      }
      expect((t.state.sync.tree.get(w) as WindowNode).archivedAt).toBeUndefined();
      expect(t.state.sync.tree.childrenOf(ROOT_ID).filter((n) => n.type === 'window')).toHaveLength(
        2,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('the window closed right after a switch: the mark is on the tab in front all the same', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const { t, w, e } = await example(true);
      const eId = e();
      activate(t, 13);
      activate(t, 12);
      await closeWindowOne(t, w);
      expect(marked(t, w)).toEqual([eId]);
      expect(waits(t, w)).toEqual([eId, 'B', 'C', 'D']);
      // The timer of the switch does not come back later.
      await run(3000);
      expect(marked(t, w)).toEqual([eId]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('"Close and keep" right after a switch: the tab in front keeps the mark', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const { t, w, e } = await example(true);
      const eId = e();
      activate(t, 12);
      await t.fromView({ type: 'save-close', nodeId: w });
      t.browserModel.windows.delete(1);
      t.events.windowRemoved(1);
      await run(3000);
      expect(marked(t, w)).toEqual([eId]);
      expect(nextShown(t.state.sync.tree.map, w)).toBe(eId);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a new tab page in front leaves the mark; it takes it once it shows a page', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const { t, w, a } = await example(true);
      t.events.tabCreated(t.browserModel.addTab(1, 15, 'chrome://newtab/'), 10);
      activate(t, 15);
      await run(3000);
      expect(marked(t, w)).toEqual([a]);
      const tab = t.browserModel.windows.get(1)!.tabs.find((one) => one.id === 15)!;
      tab.url = 'https://example.com/typed';
      t.events.tabUpdated(15, { url: tab.url }, t.browserModel.tab(15)!);
      await run(3000);
      expect(marked(t, w)).toEqual([t.state.sync.nodeOfTab(15)!.id]);
    } finally {
      vi.useRealTimers();
    }
  });

  /** The example down to E alone: F, G and then the marked A closed beside it. */
  async function onlyE(t: Background, w: NodeId) {
    for (const id of [13, 14, 10]) closeTab(t, 1, id, false);
    await run(500);
    expect(marked(t, w)).toEqual(['B']);
    expect(waits(t, w)).toEqual(['B', 'C', 'D']);
  }

  /** The close button of window 1 with only E open: Chrome closes the tab alone, then the window. */
  async function closeLastTab(t: Background) {
    closeTab(t, 1, 12, false);
    t.browserModel.windows.delete(1);
    t.events.windowRemoved(1);
    await run(3000);
  }

  for (const rested of [true, false]) {
    it(`the close button with only one tab open is still "done, next" (${rested ? 'marked' : 'right after the switch'})`, async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
      try {
        const { t, w, e } = await example(true);
        const eId = e();
        await onlyE(t, w);
        activate(t, 12);
        if (rested) {
          await run(2000);
          expect(marked(t, w)).toEqual([eId]);
          expect(waits(t, w)).toEqual(['B', 'C', 'D']);
        }
        await closeLastTab(t);
        // E is done and gone; B, the first of the queue, opens and is being read.
        expect(t.state.sync.tree.get(eId)).toBeUndefined();
        expect((t.state.sync.tree.get('B') as TabNode).chromeTabId).not.toBeNull();
        expect(marked(t, w)).toEqual(['B']);
        expect(waits(t, w)).toEqual(['C', 'D']);
      } finally {
        vi.useRealTimers();
      }
    });
  }

  it('the marked tab closed beside others: nothing opens, the new front takes the mark, the queue stays', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const { t, w, a, e } = await example(true);
      const eId = e();
      activate(t, 12);
      await run(2000);
      expect(marked(t, w)).toEqual([eId]);
      closeTab(t, 1, 12, false);
      await run(300);
      // Done: the first of the queue carries the mark for a moment, with its place kept.
      expect(t.state.sync.tree.get(eId)).toBeUndefined();
      expect(waits(t, w)).toEqual(['B', 'C', 'D']);
      activate(t, 10);
      await run(2000);
      expect(marked(t, w)).toEqual([a]);
      expect(waits(t, w)).toEqual(['B', 'C', 'D']);
      expect(
        ['B', 'C', 'D'].map((id) => (t.state.sync.tree.get(id) as TabNode).chromeTabId),
      ).toEqual([null, null, null]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a queued tab that took the mark and lost it again waits at its place after the close', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const { t, w, a } = await example(true);
      await t.fromView({ type: 'restore', nodeId: 'C' });
      await run(500);
      const c = (t.state.sync.tree.get('C') as TabNode).chromeTabId!;
      activate(t, c);
      await run(2000);
      expect(marked(t, w)).toEqual(['C']);
      activate(t, 10);
      await run(2000);
      expect(marked(t, w)).toEqual([a]);
      await closeWindowOne(t, w);
      expect(t.state.sync.tree.get('C')).toMatchObject({ chromeTabId: null });
      expect((t.state.sync.tree.get('C') as TabNode).readingMark).toBeUndefined();
      expect(waits(t, w)).toEqual([a, 'B', 'C', 'D']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('off: the mark stays on A, as without Labs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const { t, w, a } = await example(false);
      activate(t, 12);
      await run(3000);
      expect(marked(t, w)).toEqual([a]);
      await closeWindowOne(t, w);
      expect(marked(t, w)).toEqual([a]);
    } finally {
      vi.useRealTimers();
    }
  });
});
