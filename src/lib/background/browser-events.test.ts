/**
 * What the background does with the browser's events (`browser-events.ts`), through the
 * real queue, tree and actions (see `test-background.ts`), against a fake browser.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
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
  it('a tab closed: the next one opens in the same window', async () => {
    const t = await testBackground();
    const { createdTabs, createdWindows } = fakeChrome(t);
    const w = await openWindow(t, 1, { 10: 'https://example.com/a', 11: 'https://example.com/b' });
    await nextOnClose(t, w, 'next');
    closeTab(t, 1, 10, false);
    await t.settle();
    expect(createdTabs).toMatchObject([{ windowId: 1, url: 'https://example.com/next' }]);
    expect(createdWindows).toEqual([]);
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
      { kind: 'tab-replaced', data: { added: 30, removed: 10 } },
    ]);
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
