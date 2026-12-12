/**
 * What the background does with the browser's events (`browser-events.ts`), through the
 * real queue, tree and actions (see `test-background.ts`), against a fake browser.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
import { frontsAtStart } from './front-tabs';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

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

  it('one by one: a pinned tab closed beside only pinned tabs brings no next tab', async () => {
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
