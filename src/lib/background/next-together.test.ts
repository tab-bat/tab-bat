/**
 * A window worked tab by tab whose tabs go shortly after one another: deleted together in
 * Tab-Bat, or closed quickly in the browser. Exactly one next tab opens for what went together,
 * and one for each tab closed on its own, however soon. Through the real queue, tree and
 * actions, against a fake browser.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import type { FromViewMessage } from '../messages';
import { ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
import { NEXT_IN_A_ROW } from './browser-actions/next-plan';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

afterEach(() => vi.restoreAllMocks());

/** The browser as far as the actions use it: tabs and windows open and close, with events. */
function fakeBrowserOf(t: Background) {
  const model = t.browserModel;
  const urls: string[] = [];
  let nextTabId = 100;
  let nextWindowId = 50;
  /** Closes a tab as the browser does; the last one takes the window along. */
  const close = (tabId: number) => {
    const windowId = model.tab(tabId)?.windowId;
    if (windowId === undefined) return;
    model.removeTab(tabId);
    t.events.tabRemoved(tabId, { windowId, isWindowClosing: false });
    if (model.windows.get(windowId)!.tabs.length > 0) return;
    model.windows.delete(windowId);
    t.events.windowRemoved(windowId);
  };
  /** Closes a window by its button: the browser says so of each tab. */
  const closeWindow = (windowId: number) => {
    const { tabs } = model.windows.get(windowId)!;
    model.windows.delete(windowId);
    for (const tab of tabs) t.events.tabRemoved(tab.id, { windowId, isWindowClosing: true });
    t.events.windowRemoved(windowId);
  };
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(((data: Browser.windows.CreateData) => {
    const id = nextWindowId++;
    model.open(id, false);
    const url = Array.isArray(data.url) ? data.url[0] : data.url;
    if (url !== undefined) urls.push(url);
    const tab = model.addTab(id, nextTabId++, url ?? 'chrome://newtab/');
    return Promise.resolve({ id, incognito: false, tabs: [tab] });
  }) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation(((id: number) =>
    model.windows.has(id)
      ? Promise.resolve({ id, incognito: false })
      : Promise.reject(new Error('No window'))) as never);
  vi.spyOn(browser.windows, 'getAll').mockImplementation((() =>
    Promise.resolve([...model.windows.values()])) as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
    if (model.windows.has(id)) closeWindow(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation(((props: Browser.tabs.CreateProperties) => {
    if (!model.windows.has(props.windowId!)) return Promise.reject(new Error('No window'));
    urls.push(props.url!);
    return Promise.resolve(model.addTab(props.windowId!, nextTabId++, props.url!));
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockImplementation(((id: number, props: { url?: string }) => {
    if (props.url !== undefined) urls.push(props.url);
    return Promise.resolve(model.tab(id));
  }) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((ids: number | number[]) => {
    for (const id of [ids].flat()) close(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'move').mockResolvedValue([] as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation(((query: { windowId?: number }) =>
    Promise.resolve(
      (model.windows.get(query.windowId!)?.tabs ?? []).map((tab) => model.tab(tab.id)!),
    )) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) => {
    const tab = model.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  }) as never);
  return { urls, close, closeWindow };
}

const address = (id: string) => `https://example.com/${id}`;

/**
 * A window worked in order with its open tabs (`open`, ids from 10; `pinned` ones first, ids
 * from 20) and its saved ones. The entries of the open tabs, by name.
 */
async function working(
  t: Background,
  { open, pinned = [], saved }: { open: string[]; pinned?: string[]; saved: string[] },
  windowId = 1,
) {
  t.browserModel.open(windowId, false);
  t.events.windowCreated({ id: windowId, incognito: false });
  const ids: Record<string, { node: NodeId; tab: number }> = {};
  const all = [...pinned, ...open];
  all.forEach((name, i) => {
    const tab = windowId * 1000 + i;
    t.events.tabCreated(t.browserModel.addTab(windowId, tab, address(name)));
    ids[name] = { node: '', tab };
  });
  await t.settle();
  const window = t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n): n is WindowNode => n.type === 'window' && n.chromeWindowId === windowId)!;
  for (const entry of Object.values(ids)) entry.node = t.state.sync.nodeOfTab(entry.tab)!.id;
  t.commit.enqueue(() => {
    const { tree } = t.state.sync;
    for (const name of pinned) tree.update<TabNode>(ids[name]!.node, { pinned: true });
    for (const id of saved) {
      tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url: address(id),
          title: id,
          pinned: false,
          active: false,
        },
        window.id,
      );
    }
    tree.update<WindowNode>(window.id, { nextOnClose: 'order' });
  });
  await t.settle();
  return { w: window.id, ids };
}

const tabOf = (t: Background, id: NodeId) =>
  (t.state.sync.tree.get(id) as TabNode | undefined)?.chromeTabId;
const windowOpen = (t: Background, id: NodeId) =>
  (t.state.sync.tree.get(id) as WindowNode).chromeWindowId;
const batch = (messages: FromViewMessage[]): FromViewMessage => ({
  type: 'batch',
  label: 'Delete',
  messages,
});
const remove = (nodeId: NodeId, more: object = {}): FromViewMessage => ({
  type: 'delete',
  nodeId,
  ...more,
});

describe('several deleted together in a window worked tab by tab', () => {
  it('the open one and saved ones: only the first that stays opens, before they go', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    const { w, ids } = await working(t, { open: ['a'], saved: ['b', 'c', 'd'] });
    await t.fromView(batch([remove(ids.a!.node), remove('b')]));
    expect(chrome.urls).toEqual([address('c')]);
    expect(tabOf(t, 'c')).not.toBeNull();
    expect(windowOpen(t, w)).toBe(1);
    expect(t.state.sync.tree.get('b')).toBeUndefined();
    // One step takes all of it back.
    await t.fromView({ type: 'undo' });
    expect(t.state.sync.tree.get('b')).toBeDefined();
    expect(t.state.sync.tree.get(ids.a!.node)).toBeDefined();
  });

  it('in whatever order they come, with two open ones among them', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    const { ids } = await working(t, { open: ['a', 'x'], saved: ['b', 'c'] });
    await t.fromView(batch([remove('b'), remove(ids.x!.node), remove(ids.a!.node)]));
    expect(chrome.urls).toEqual([address('c')]);
  });

  it('a saved tab below the one deleted with its child tabs is not the next', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    const { ids } = await working(t, { open: ['a'], saved: ['b', 'c'] });
    t.commit.enqueue(() => void t.state.sync.tree.move('b', ids.a!.node));
    await t.settle();
    await t.fromView(remove(ids.a!.node, { withChildren: true }));
    expect(chrome.urls).toEqual([address('c')]);
    expect(t.state.sync.tree.get('b')).toBeUndefined();
  });

  it('one next tab for each window; none for a window deleted as well', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    const one = await working(t, { open: ['a'], saved: ['b', 'c'] }, 1);
    const two = await working(t, { open: ['e'], saved: ['f', 'g'] }, 2);
    const three = await working(t, { open: ['i'], saved: ['j'] }, 3);
    await t.fromView(
      batch([
        remove(one.ids.a!.node),
        remove('b'),
        remove(two.ids.e!.node),
        remove('f'),
        remove(three.ids.i!.node),
        remove(three.w, { withChildren: true }),
      ]),
    );
    expect(chrome.urls).toEqual([address('c'), address('g')]);
    expect(t.state.sync.tree.get('j')).toBeUndefined();
  });

  it('all of them: said, and nothing opens; without the next asked for, nothing opens either', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    const { ids } = await working(t, { open: ['a'], saved: ['b'] });
    await t.fromView(batch([remove(ids.a!.node), remove('b')]));
    expect(chrome.urls).toEqual([]);
    expect(t.views.filter((view) => view.type === 'notice')).toHaveLength(1);
    const other = await working(t, { open: ['e'], saved: ['f', 'g'] }, 2);
    await t.fromView(
      batch([remove(other.ids.e!.node, { skipNext: true }), remove('f', { skipNext: true })]),
    );
    expect(chrome.urls).toEqual([]);
  });

  it('the tabs of a window that is not just those any more go with one next tab, too', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    const { w, ids } = await working(t, { open: ['a'], saved: ['b', 'c'] });
    await t.fromView(remove(w, { withChildren: true, onlyIfJust: [ids.a!.node, 'b'] }));
    expect(chrome.urls).toEqual([address('c')]);
    expect(windowOpen(t, w)).toBe(1);
  });

  it('one after the other as steps of their own: each brings its next', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    const { ids } = await working(t, { open: ['a'], saved: ['b', 'c'] });
    await t.fromView(remove(ids.a!.node));
    await t.fromView(remove('b'));
    expect(chrome.urls).toEqual([address('b'), address('c')]);
    expect(tabOf(t, 'c')).not.toBeNull();
  });
});

describe('tabs closed quickly in the browser in a window worked tab by tab', () => {
  /** Lets the time by the clock pass, `ms` at each look: closes that far apart. */
  function clock() {
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    return (ms: number) => (now += ms);
  }

  it('beside a start tab, the next one closed 300 ms after the first: the one after it opens', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    const { w, ids } = await working(t, { pinned: ['p'], open: ['a'], saved: ['b', 'c'] });
    const pass = clock();
    chrome.close(ids.a!.tab);
    await t.settle();
    pass(300);
    chrome.close(tabOf(t, 'b')!);
    await t.settle();
    expect(chrome.urls).toEqual([address('b'), address('c')]);
    expect(tabOf(t, 'c')).not.toBeNull();
    expect(windowOpen(t, w)).toBe(1);
  });

  it('as the only one: the window opens again each time', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    await working(t, { open: ['other'], saved: ['s'] }, 9);
    const { w, ids } = await working(t, { open: ['a'], saved: ['b', 'c'] });
    chrome.close(ids.a!.tab);
    await vi.waitFor(async () => {
      await t.settle();
      expect(tabOf(t, 'b')).not.toBeNull();
    });
    // Right away, long before a moment is over.
    chrome.close(tabOf(t, 'b')!);
    await vi.waitFor(async () => {
      await t.settle();
      expect(tabOf(t, 'c')).not.toBeNull();
    });
    expect(chrome.urls.filter((url) => url.startsWith('https:'))).toEqual([
      address('b'),
      address('c'),
    ]);
    expect(windowOpen(t, w)).not.toBeNull();
    expect(t.state.nextOpening.size).toBe(0);
  });

  it('the last tab and the start tab beside it closed together: one next tab opens', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    await working(t, { open: ['other'], saved: ['s'] }, 9);
    const { w, ids } = await working(t, { pinned: ['p'], open: ['a'], saved: ['b', 'c'] });
    chrome.close(ids.a!.tab);
    chrome.close(ids.p!.tab);
    await vi.waitFor(async () => {
      await t.settle();
      expect(windowOpen(t, w)).not.toBe(1);
      expect(windowOpen(t, w)).not.toBeNull();
    });
    expect(chrome.urls.filter((url) => url.startsWith('https:'))).toEqual([address('b')]);
  });

  it('the window closed right after its last tab beside a start tab: nothing opens', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    await working(t, { open: ['other'], saved: ['s'] }, 9);
    const { w, ids } = await working(t, { pinned: ['p'], open: ['a'], saved: ['b'] });
    chrome.close(ids.a!.tab);
    chrome.closeWindow(1);
    await t.settle();
    // Longer than a window takes to open again.
    await new Promise((resolve) => setTimeout(resolve, 400));
    await t.settle();
    expect(chrome.urls).toEqual([]);
    expect(browser.tabs.create).not.toHaveBeenCalled();
    expect(t.state.sync.tree.get('b')).toBeDefined();
    expect(t.state.sync.tree.get(w)).toBeDefined();
  });

  it('pages that close themselves at once (downloads) do not take the whole window along', async () => {
    const t = await testBackground();
    const chrome = fakeBrowserOf(t);
    const saved = Array.from({ length: NEXT_IN_A_ROW + 5 }, (_, i) => `s${i}`);
    const { ids } = await working(t, { pinned: ['p'], open: ['a'], saved });
    const pass = clock();
    chrome.close(ids.a!.tab);
    await t.settle();
    const closeOpened = async () => {
      const open = saved.find((id) => typeof tabOf(t, id) === 'number');
      if (open === undefined) return false;
      chrome.close(tabOf(t, open)!);
      await t.settle();
      return true;
    };
    for (let i = 0; i < saved.length; i++) {
      pass(100);
      if (!(await closeOpened())) break;
    }
    expect(chrome.urls).toHaveLength(NEXT_IN_A_ROW);
    expect(saved.filter((id) => t.state.sync.tree.get(id))).toHaveLength(5);
    expect(t.logged).toContainEqual({ kind: 'next-tab-skip', data: { reason: 'too-many' } });
    // Opened by the user and read for a while: it goes on.
    pass(10_000);
    await t.fromView({ type: 'restore', nodeId: `s${NEXT_IN_A_ROW}` });
    pass(10_000);
    await closeOpened();
    expect(tabOf(t, `s${NEXT_IN_A_ROW + 1}`)).not.toBeNull();
  });
});
