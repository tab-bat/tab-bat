/**
 * Private windows (`private-windows-controller.ts`) through the real queue, tree and
 * actions (see `test-background.ts`): opening saved entries privately, what closing such a
 * window offers, also after the background slept, and that a view can close only private
 * windows and tabs.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { t as i18n } from '../i18n';
import { ROOT_ID, type NodeId, type TabNode, type WindowNode } from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

afterEach(() => vi.restoreAllMocks());

/** The browser as opening and closing use it; a new private window's id is `privateId`. */
function fakeChrome(t: Background, { privateId = 7 } = {}) {
  const removedWindows: number[] = [];
  const removedTabs: number[] = [];
  let nextTabId = 70;
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(((data: Browser.windows.CreateData) => {
    const id = privateId;
    t.browserModel.open(id, Boolean(data.incognito));
    const urls = Array.isArray(data.url) ? data.url : [data.url ?? 'about:blank'];
    const tabs = urls.map((url) => t.browserModel.addTab(id, nextTabId++, url));
    return Promise.resolve({ id, incognito: Boolean(data.incognito), tabs });
  }) as never);
  vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
    removedWindows.push(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) => {
    const tab = t.browserModel.tab(id);
    return tab ? Promise.resolve(tab) : Promise.reject(new Error('No tab'));
  }) as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((id: number) => {
    removedTabs.push(id);
    return Promise.resolve();
  }) as never);
  return { removedWindows, removedTabs };
}

/** A saved window with tabs, straight into the tree. */
async function savedWindow(
  t: Background,
  id: NodeId,
  urls: string[],
  extra: Partial<WindowNode> = {},
): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, ...extra }, ROOT_ID);
    urls.forEach((url, i) =>
      tree.insert(
        {
          id: `${id}-${i}`,
          type: 'tab',
          chromeTabId: null,
          url,
          title: `${id} ${i}`,
          pinned: false,
          active: false,
        },
        id,
      ),
    );
  });
  await t.settle();
}

/** The events of a private window the browser opened (or one already open). */
async function privateWindowSeen(t: Background, windowId: number): Promise<void> {
  if (!t.browserModel.windows.has(windowId)) {
    t.browserModel.open(windowId, true);
    t.browserModel.addTab(windowId, 90, 'https://example.com/private');
  }
  t.events.windowCreated({ id: windowId, incognito: true });
  for (const tab of t.browserModel.windows.get(windowId)!.tabs) {
    t.events.tabCreated(t.browserModel.tab(tab.id!)!);
  }
  await t.settle();
}

const closedOffers = (t: Background) => t.views.filter((m) => m.type === 'private-closed');
const notices = (t: Background) => t.views.flatMap((m) => (m.type === 'notice' ? [m.message] : []));

describe('a saved window opened privately', () => {
  it('closing the private window offers to update the saved one', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await savedWindow(t, 'saved', ['https://example.com/a', 'https://example.com/b']);
    await t.fromView({ type: 'open-private', nodeIds: ['saved'] });
    await privateWindowSeen(t, 7);
    expect(t.privateWindows.isPrivate(7)).toBe(true);
    // What opened as which tab, by ids: no address in the session's memory.
    const kept = t.session.filter((items) => 'privateSources' in items).at(-1);
    expect(kept).toMatchObject({
      privateSources: [
        [
          7,
          'saved',
          [
            { id: 'saved-0', tabId: 70 },
            { id: 'saved-1', tabId: 71 },
          ],
        ],
      ],
    });
    expect(JSON.stringify(kept)).not.toContain('example.com');
    t.events.windowRemoved(7);
    await t.settle();
    expect(closedOffers(t)).toMatchObject([
      { type: 'private-closed', sourceId: 'saved', window: { id: 7 } },
    ]);
    // The saved window is as it was: only the offer may change it.
    expect(t.state.sync.tree.childrenOf('saved').map((n) => n.id)).toEqual(['saved-0', 'saved-1']);
  });

  it('the saved window opened meanwhile as a normal one: nothing is offered for it', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await savedWindow(t, 'saved', ['https://example.com/a']);
    await t.fromView({ type: 'open-private', nodeIds: ['saved'] });
    await privateWindowSeen(t, 7);
    t.commit.enqueue(() => {
      t.state.sync.tree.update<WindowNode>('saved', { chromeWindowId: 3 });
    });
    t.events.windowRemoved(7);
    await t.settle();
    expect(closedOffers(t)).toEqual([]);
  });

  it('also when the background slept in between', async () => {
    const t = await testBackground({
      stored: Promise.resolve({ privateWindowIds: [7], privateSources: [[7, 'saved']] }),
    });
    fakeChrome(t);
    await savedWindow(t, 'saved', ['https://example.com/a']);
    // Known again by its events after waking.
    await privateWindowSeen(t, 7);
    t.events.windowRemoved(7);
    await t.settle();
    expect(closedOffers(t)).toMatchObject([{ sourceId: 'saved' }]);
  });

  it('a private window not opened from a saved one offers nothing (unless asked to)', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await privateWindowSeen(t, 8);
    t.events.windowRemoved(8);
    await t.settle();
    expect(closedOffers(t)).toEqual([]);
    expect(t.privateWindows.isPrivate(8)).toBe(false);
    expect([...t.state.sync.tree.all()].some((n) => n.type === 'window')).toBe(false);
  });

  it('a one-by-one window with nothing to open with it is not opened privately', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await savedWindow(t, 'locked', ['https://example.com/a'], { locked: true, name: 'Kept' });
    await t.fromView({ type: 'open-private', nodeIds: ['locked'] });
    expect(browser.windows.create).not.toHaveBeenCalled();
    expect(notices(t)).toEqual([i18n.background.lockedWindow('Kept')]);
  });

  it('a one-by-one window opens privately with its pinned and next tabs; nothing changes', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const urls = ['https://example.com/p', 'https://example.com/a', 'https://example.com/b'];
    await savedWindow(t, 'locked', urls, { locked: true, nextOnClose: 'order' });
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>('locked-0', { pinned: true });
    });
    await t.settle();
    const before = structuredClone([...t.state.sync.tree.all()]);
    await t.fromView({ type: 'open-private', nodeIds: ['locked'] });
    expect(browser.windows.create).toHaveBeenCalledWith(
      expect.objectContaining({ incognito: true, url: urls.slice(0, 2) }),
    );
    // Its pinned tab pinned, its next tab in front, as when it opens here.
    expect(vi.mocked(browser.tabs.update).mock.calls).toEqual([
      [70, { pinned: true }],
      [71, { active: true }],
    ]);
    expect(notices(t)).toEqual([]);
    expect(
      [...t.state.sync.tree.all()].filter((n) => n.id === 'locked' || n.parentId === 'locked'),
    ).toEqual(before.filter((n) => n.id === 'locked' || n.parentId === 'locked'));
  });

  it('a one-by-one window at random opens privately with the tab it drew in front', async () => {
    const t = await testBackground();
    fakeChrome(t);
    const urls = ['https://example.com/p', 'https://example.com/a', 'https://example.com/b'];
    await savedWindow(t, 'locked', urls, { locked: true, nextOnClose: 'random' });
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>('locked-0', { pinned: true });
    });
    await t.settle();
    // Each draw differs: a second draw would name another tab than the one that opens.
    const draws = [0.9, 0.0, 0.0];
    vi.spyOn(Math, 'random').mockImplementation(() => draws.shift() ?? 0);
    await t.fromView({ type: 'open-private', nodeIds: ['locked'] });
    expect(browser.windows.create).toHaveBeenCalledWith(
      expect.objectContaining({ url: [urls[0], urls[2]] }),
    );
    expect(vi.mocked(browser.tabs.update).mock.calls).toEqual([
      [70, { pinned: true }],
      [71, { active: true }],
    ]);
  });

  it('nothing that can open privately: said, no window', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await savedWindow(t, 'own', ['chrome://settings/']);
    await t.fromView({ type: 'open-private', nodeIds: ['own'] });
    expect(browser.windows.create).not.toHaveBeenCalled();
    expect(notices(t)).toEqual([i18n.background.privateNothing]);
  });

  it('refused by the browser (no right to private windows): said, the entries stay', async () => {
    const t = await testBackground();
    fakeChrome(t);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(browser.windows, 'create').mockRejectedValue(new Error('Incognito not allowed'));
    await savedWindow(t, 'saved', ['https://example.com/a']);
    await t.fromView({ type: 'open-private', nodeIds: ['saved'] });
    expect(notices(t)).toEqual([i18n.background.privateNotAllowed]);
    expect(t.state.sync.tree.childrenOf('saved')).toHaveLength(1);
  });
});

describe('updating the saved window from its private window', () => {
  const page = (name: string) => `https://example.com/${name}`;
  const LIST = ['p', 'a', 'b', 'c', 'd'].map(page);
  /** The addresses below the saved window, in order. */
  const urls = (t: Background) =>
    t.state.sync.tree.descendantsOf('saved').map((n) => (n as TabNode).url);

  /** A window one by one: p is pinned and opens, a is next; b to d do not open. */
  async function readingList(t: Background) {
    await savedWindow(t, 'saved', LIST, { locked: true, nextOnClose: 'order' });
    t.commit.enqueue(() => {
      const { tree } = t.state.sync;
      tree.update<TabNode>('saved-0', { pinned: true });
      tree.update<TabNode>('saved-1', { note: 'read this', favoriteAt: 3 });
      tree.update<TabNode>('saved-4', { note: 'last' });
    });
    await t.settle();
  }
  /** Opens the saved window privately, as private window 7 with the tabs 70, 71 and so on. */
  async function openPrivately(t: Background) {
    await t.fromView({ type: 'open-private', nodeIds: ['saved'] });
    await privateWindowSeen(t, 7);
  }
  /** Closes the private window, and says yes to the offer as the tree view does. */
  async function closeAndUpdate(t: Background) {
    t.events.windowRemoved(7);
    await t.settle();
    const [offer] = closedOffers(t);
    if (offer?.type !== 'private-closed') throw new Error('nothing offered');
    const { sourceId, window, opened } = offer;
    await t.fromView({ type: 'private-update', nodeId: sourceId!, window, opened });
    await t.settle();
  }
  async function closeTab(t: Background, tabId: number) {
    t.events.tabRemoved(tabId, { windowId: 7, isWindowClosing: false });
    await t.settle();
  }

  it('one by one: the tabs that did not open stay, the one closed there goes; undo', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await readingList(t);
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>('saved-1', { note: undefined, favoriteAt: undefined });
    });
    await t.settle();
    await openPrivately(t);
    await closeTab(t, 71);
    const before = structuredClone(t.state.sync.tree.descendantsOf('saved'));
    await closeAndUpdate(t);
    expect(urls(t)).toEqual(['p', 'b', 'c', 'd'].map(page));
    expect(t.state.sync.tree.get('saved-4')).toMatchObject({ note: 'last' });
    await t.fromView({ type: 'undo' });
    await t.settle();
    expect(t.state.sync.tree.descendantsOf('saved')).toEqual(before);
  });

  it.each<[string, Partial<TabNode>]>([
    ['a note', { note: 'read this' }],
    ['a favorite mark', { favoriteAt: 3 }],
    ['"Open with the window"', { startTab: true }],
  ])('a tab with %s stays saved when it was closed there, as everywhere', async (_, mark) => {
    const t = await testBackground();
    fakeChrome(t);
    await savedWindow(t, 'saved', LIST, { locked: true, nextOnClose: 'order' });
    t.commit.enqueue(() => {
      t.state.sync.tree.update<TabNode>('saved-0', { pinned: true });
      t.state.sync.tree.update<TabNode>('saved-1', mark);
    });
    await t.settle();
    await openPrivately(t);
    const tabId = [...t.browserModel.windows.get(7)!.tabs].find(
      (tab) => tab.url === page('a'),
    )!.id!;
    await closeTab(t, tabId);
    await closeAndUpdate(t);
    expect(urls(t)).toEqual(LIST);
    expect(t.state.sync.tree.get('saved-1')).toMatchObject(mark);
  });

  it.each([
    ['the source first', [7, 8]],
    ['the other one first', [8, 7]],
  ])('a tab dragged into another private window, both close, %s: it stays', async (_, order) => {
    const t = await testBackground();
    fakeChrome(t);
    await savedWindow(t, 'saved', [page('a'), page('b')]);
    await openPrivately(t);
    // As the browser reports it: the window, then the tab in it.
    t.browserModel.open(8, true);
    const from = t.browserModel.windows.get(7)!;
    const dragged = from.tabs.find((tab) => tab.id === 71)!;
    from.tabs = from.tabs.filter((tab) => tab !== dragged);
    t.browserModel.windows.get(8)!.tabs = [{ ...dragged, windowId: 8 }];
    t.events.windowCreated({ id: 8, incognito: true });
    t.events.tabAttached(71, { newWindowId: 8, newPosition: 0 });
    await t.settle();
    // Both at once, as "Close all" does: no time between the events.
    for (const id of order) {
      t.browserModel.windows.delete(id);
      t.events.windowRemoved(id);
    }
    await t.settle();
    const offer = closedOffers(t).find((m) => m.type === 'private-closed' && m.sourceId);
    if (offer?.type !== 'private-closed') throw new Error('nothing offered');
    const { sourceId, window, opened } = offer;
    expect(window.tabs.map((tab) => tab.id)).toEqual([70]);
    await t.fromView({ type: 'private-update', nodeId: sourceId!, window, opened });
    await t.settle();
    expect(urls(t)).toEqual([page('a'), page('b')]);
  });

  it('a tab gone on to another address keeps its entry, also after a swapped id', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await readingList(t);
    await openPrivately(t);
    // The browser unloads the tab: its id is another one from then on.
    t.browserModel.windows.get(7)!.tabs = t.browserModel.windows
      .get(7)!
      .tabs.map((tab) => (tab.id === 71 ? { ...tab, id: 99, url: page('login') } : tab));
    t.events.tabReplaced(99, 71);
    await t.settle();
    await closeAndUpdate(t);
    expect(urls(t)).toEqual(['p', 'login', 'b', 'c', 'd'].map(page));
    expect(t.state.sync.tree.get('saved-1')).toMatchObject({ note: 'read this', favoriteAt: 3 });
  });

  it('an address that opens in no private window stays', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await savedWindow(t, 'saved', ['chrome://settings/', page('a')]);
    await openPrivately(t);
    await closeAndUpdate(t);
    expect(urls(t)).toEqual(['chrome://settings/', page('a')]);
  });

  it('a tab the tree has in another window did not close: its entry stays', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await savedWindow(t, 'saved', [page('a'), page('b')]);
    await openPrivately(t);
    t.commit.enqueue(() => {
      const { tree } = t.state.sync;
      const moved = [...tree.all()].find((n) => n.type === 'tab' && n.chromeTabId === 71)!;
      const listId = (tree.get(moved.parentId!) as WindowNode).listId;
      tree.insert(
        { id: 'second', type: 'window', chromeWindowId: 8, createdAt: 0, listId },
        ROOT_ID,
      );
      tree.move(moved.id, 'second');
    });
    await closeAndUpdate(t);
    expect(urls(t)).toEqual([page('a'), page('b')]);
  });

  it('after the background slept, what opened is known still', async () => {
    const first = await testBackground();
    fakeChrome(first);
    await savedWindow(first, 'saved', [page('a'), 'chrome://settings/', page('b')]);
    await openPrivately(first);
    const { privateSources } = first.session.findLast((items) => 'privateSources' in items)!;

    const t = await testBackground({
      stored: Promise.resolve({ privateWindowIds: [7], privateSources }),
    });
    fakeChrome(t);
    await savedWindow(t, 'saved', [page('a'), 'chrome://settings/', page('b')]);
    t.browserModel.open(7, true);
    t.browserModel.addTab(7, 70, page('a'));
    await privateWindowSeen(t, 7);
    await closeAndUpdate(t);
    expect(urls(t)).toEqual([page('a'), 'chrome://settings/']);
  });

  it.each([
    ['of a version before, without what opened', [[7, 'saved']]],
    ['with what opened damaged', [null, [7, 'saved', [{ id: 'saved-1' }, 'saved-1', null]]]],
  ])('a source %s: nothing goes', async (_, privateSources) => {
    const t = await testBackground({
      stored: Promise.resolve({ privateWindowIds: [7], privateSources }),
    });
    fakeChrome(t);
    await savedWindow(t, 'saved', [page('a'), page('b')]);
    await privateWindowSeen(t, 7);
    await closeAndUpdate(t);
    expect(urls(t)).toEqual([page('private'), page('a'), page('b')]);
  });

  it('the browser does not say which tabs it opened: nothing goes', async () => {
    const t = await testBackground();
    fakeChrome(t);
    await savedWindow(t, 'saved', [page('a'), page('b')]);
    // The window as created, with only the first of its tabs named.
    const create = vi.mocked(browser.windows.create).getMockImplementation()!;
    vi.mocked(browser.windows.create).mockImplementation((async (
      data: Browser.windows.CreateData,
    ) => {
      const window = (await (create as (d: unknown) => unknown)(data)) as Browser.windows.Window;
      return { ...window, tabs: window.tabs?.slice(0, 1) };
    }) as never);
    await openPrivately(t);
    await closeTab(t, 71);
    await closeAndUpdate(t);
    expect(urls(t)).toEqual([page('a'), page('b')]);
  });
});

describe('closing private windows from a view', () => {
  async function withBoth() {
    const t = await testBackground();
    const closed = fakeChrome(t);
    t.browserModel.open(1, false);
    t.events.windowCreated({ id: 1, incognito: false });
    t.events.tabCreated(t.browserModel.addTab(1, 10, 'https://example.com/normal'));
    await privateWindowSeen(t, 7);
    return { t, ...closed };
  }

  it('a normal window or tab named by a view is left alone', async () => {
    const { t, removedWindows, removedTabs } = await withBoth();
    await t.fromView({ type: 'private-close', windowId: 1 });
    await t.fromView({ type: 'private-close', tabId: 10 });
    expect(removedWindows).toEqual([]);
    expect(removedTabs).toEqual([]);
  });

  it('a private window or tab closes', async () => {
    const { t, removedWindows, removedTabs } = await withBoth();
    await t.fromView({ type: 'private-close', tabId: 90 });
    await t.fromView({ type: 'private-close', windowId: 7 });
    expect(removedTabs).toEqual([90]);
    expect(removedWindows).toEqual([7]);
  });

  it('without a window: all private windows close, no normal one', async () => {
    const { t, removedWindows } = await withBoth();
    await t.fromView({ type: 'private-close' });
    expect(removedWindows).toEqual([7]);
  });
});

describe('which windows are private', () => {
  it('those the browser has open are noted; when it cannot say, those known stay', async () => {
    const t = await testBackground();
    t.events.windowCreated({ id: 3, incognito: true });
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([
      { id: 4, incognito: true },
      { id: 5, incognito: false },
    ] as never);
    await t.privateWindows.refreshPrivate();
    expect([3, 4, 5].map((id) => t.privateWindows.isPrivate(id))).toEqual([true, true, false]);
    vi.spyOn(browser.windows, 'getAll').mockRejectedValue(new Error('gone'));
    await t.privateWindows.refreshPrivate();
    expect([3, 4].map((id) => t.privateWindows.isPrivate(id))).toEqual([true, true]);
  });

  it('a private window opened for titles is none of the user’s, also when noted before', async () => {
    const t = await testBackground();
    await t.settle();
    vi.spyOn(browser.windows, 'getAll').mockResolvedValue([{ id: 9, incognito: true }] as never);
    // Asked before the start knew that the window is Tab-Bat's.
    await t.privateWindows.refreshPrivate();
    expect(t.privateWindows.isPrivate(9)).toBe(true);
    const hidden = vi.spyOn(t.titleTabs, 'hasWindow').mockImplementation((id) => id === 9);
    await t.privateWindows.forgetHidden();
    expect(t.privateWindows.isPrivate(9)).toBe(false);
    // Asked again, it is left out at once.
    await t.privateWindows.refreshPrivate();
    expect(t.privateWindows.isPrivate(9)).toBe(false);
    hidden.mockRestore();
  });

  it('only whole numbers from the session count as private windows', async () => {
    const t = await testBackground({
      stored: Promise.resolve({ privateWindowIds: [2, '3', 4.5, null] }),
    });
    await t.settle();
    expect([2, 3, 4.5].map((id) => t.privateWindows.isPrivate(id))).toEqual([true, false, false]);
  });
});
