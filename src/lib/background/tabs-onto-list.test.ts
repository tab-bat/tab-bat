/**
 * Tabs put on a list's head (dropped there, or pasted after Ctrl+X: `move-to-list`), through
 * the real queue, lists and handlers against a fake browser: they go into one new saved window
 * at the end of that list, also of an empty one; open tabs open that window with them or close
 * and stay saved there, as the setting for moves into saved windows says; a copy is saved
 * entries; out of a private list only with the yes; one step that undo takes back.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { listOf, topLevelIn, type ListInfo } from '../tree/lists';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, ROOT_ID, type ListId, type NodeId, type TreeNode } from '../tree/types';
import { testBackground } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const WORK: ListId = listId('work');
const VAULT: ListId = listId('vault');
const SEALED: ListId = listId('sealed');
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: WORK, name: 'Work', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, openPrivately: true, archiveSize: 50 },
  { id: SEALED, name: 'Sealed', private: true, archiveSize: 50 },
];

/** The browser's windows and tabs as far as moving, closing and opening use them. */
function fakeChrome(t: Background) {
  const created: { id: number; incognito: boolean; tabId?: number }[] = [];
  let nextTabId = 100;
  let nextWindowId = 5;
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  vi.spyOn(browser.tabGroups, 'query').mockResolvedValue([] as never);
  vi.spyOn(browser.windows, 'create').mockImplementation(((data?: Browser.windows.CreateData) => {
    try {
      t.browserModel.checkNewWindow(data);
    } catch (error) {
      return Promise.reject(error as Error);
    }
    const id = nextWindowId++;
    const incognito = Boolean(data?.incognito);
    created.push({ id, incognito, ...(data?.tabId !== undefined ? { tabId: data.tabId } : {}) });
    t.browserModel.open(id, incognito);
    const tab =
      data?.tabId !== undefined
        ? t.browserModel.tab(data.tabId)!
        : t.browserModel.addTab(id, nextTabId++, 'chrome://newtab/');
    return Promise.resolve({ id, incognito, tabs: [tab] });
  }) as never);
  vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
    t.browserModel.windows.delete(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation(((id: number) => {
    const window = t.browserModel.windows.get(id);
    return window
      ? Promise.resolve({ id, incognito: Boolean(window.incognito) })
      : Promise.reject(new Error('No window'));
  }) as never);
  vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation(((props: Browser.tabs.CreateProperties) =>
    Promise.resolve(
      t.browserModel.addTab(props.windowId!, nextTabId++, props.url ?? 'chrome://newtab/'),
    )) as never);
  const removed: number[] = [];
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((ids: number | number[]) => {
    for (const id of [ids].flat()) {
      removed.push(id);
      t.browserModel.removeTab(id);
    }
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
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
  return { created, removed };
}

const savedTab = (
  id: string,
): Omit<Extract<TreeNode, { type: 'tab' }>, 'parentId' | 'children'> => ({
  id,
  type: 'tab',
  chromeTabId: null,
  url: `https://example.com/${id}`,
  title: id,
  pinned: false,
  active: false,
});

/** A saved window `id` with saved tabs `${id}-1` … in a list, straight into the tree. */
async function savedWindow(t: Background, id: string, list: ListId, tabs = 2): Promise<void> {
  t.commit.enqueue(() => {
    const tree = t.state.sync.tree;
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId: list }, ROOT_ID);
    for (let i = 1; i <= tabs; i++) tree.insert(savedTab(`${id}-${i}`), id);
  });
  await t.settle();
}

/** An open window with two tabs (ids windowId * 10 + 1, + 2), as the browser's events bring it. */
async function openWindow(
  t: Background,
  windowId: number,
  { incognito = false, list }: { incognito?: boolean; list?: ListId } = {},
): Promise<{ window: NodeId; tabs: NodeId[] }> {
  t.browserModel.open(windowId, incognito);
  t.events.windowCreated({ id: windowId, incognito });
  for (const n of [1, 2]) {
    const tabId = windowId * 10 + n;
    t.events.tabCreated(t.browserModel.addTab(windowId, tabId, `https://example.com/${tabId}`));
  }
  await t.settle();
  const window = t.state.sync.tree
    .childrenOf(ROOT_ID)
    .find((n) => n.type === 'window' && n.chromeWindowId === windowId)!.id;
  if (list !== undefined) {
    t.commit.enqueue(() => void t.state.sync.tree.update(window, { listId: list }));
    await t.settle();
  }
  const tabs = t.state.sync.tree.childrenOf(window).map((n) => n.id);
  return { window, tabs };
}

const tree = (t: Background) => t.state.sync.tree;
const urlsIn = (t: Background, id: NodeId) =>
  tree(t)
    .descendantsOf(id)
    .map((n) => (n.type === 'tab' ? n.url : n.type));

afterEach(() => vi.restoreAllMocks());

describe('tabs put on a list head go into a new saved window at its end', () => {
  it('into an empty list; the window keeps its other tabs; saved; one step undo takes back', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', MAIN_LIST, 3);
    fakeChrome(t);
    await t.fromView({ type: 'move-to-list', nodeIds: ['w-1', 'w-3'], listId: WORK });

    const [made] = topLevelIn(tree(t).map, WORK);
    expect(made).toBeDefined();
    expect(tree(t).get(made!)).toMatchObject({
      type: 'window',
      chromeWindowId: null,
      listId: WORK,
    });
    expect(
      tree(t)
        .childrenOf(made!)
        .map((n) => n.id),
    ).toEqual(['w-1', 'w-3']);
    expect(
      tree(t)
        .childrenOf('w')
        .map((n) => n.id),
    ).toEqual(['w-2']);
    const stored = await t.store.loadNodes();
    expect(stored.find((n) => n.id === made)).toMatchObject({ listId: WORK });
    expect(stored.find((n) => n.id === 'w-1')?.parentId).toBe(made);

    await t.fromView({ type: 'undo' });
    expect(topLevelIn(tree(t).map, WORK)).toEqual([]);
    expect(
      tree(t)
        .childrenOf('w')
        .map((n) => n.id),
    ).toEqual(['w-1', 'w-2', 'w-3']);
  });

  it('at the end, after what the list has and after windows moved along', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', MAIN_LIST);
    await savedWindow(t, 'v', MAIN_LIST);
    await savedWindow(t, 'x', WORK);
    fakeChrome(t);
    // The tab of a window that moves along goes with it, not into the new window.
    await t.fromView({ type: 'move-to-list', nodeIds: ['w-2', 'v', 'v-1'], listId: WORK });
    const [first, second, made, ...rest] = topLevelIn(tree(t).map, WORK);
    expect([first, second, rest]).toEqual(['x', 'v', []]);
    expect(
      tree(t)
        .childrenOf(made!)
        .map((n) => n.id),
    ).toEqual(['w-2']);
    expect(
      tree(t)
        .childrenOf('v')
        .map((n) => n.id),
    ).toEqual(['v-1', 'v-2']);
  });

  it('a tab with tabs below it takes them along', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', MAIN_LIST);
    t.commit.enqueue(() => void tree(t).insert(savedTab('w-1a'), 'w-1'));
    await t.settle();
    fakeChrome(t);
    await t.fromView({ type: 'move-to-list', nodeIds: ['w-1', 'w-1a'], listId: WORK });
    const [made] = topLevelIn(tree(t).map, WORK);
    expect(urlsIn(t, made!)).toEqual(['https://example.com/w-1', 'https://example.com/w-1a']);
    expect(tree(t).get('w-1a')?.parentId).toBe('w-1');
  });

  it('open tabs open that window with them; undo closes it and they go back open', async () => {
    const t = await testBackground({ lists: LISTS });
    const { window, tabs } = await openWindow(t, 1);
    const fake = fakeChrome(t);
    await t.fromView({ type: 'move-to-list', nodeIds: [tabs[0]!], listId: WORK });

    const [made] = topLevelIn(tree(t).map, WORK);
    expect(fake.created).toEqual([{ id: 5, incognito: false, tabId: 11 }]);
    expect(tree(t).get(made!)).toMatchObject({ chromeWindowId: 5 });
    expect(tree(t).get(tabs[0]!)).toMatchObject({ parentId: made, chromeTabId: 11 });
    expect(
      tree(t)
        .childrenOf(window)
        .map((n) => n.id),
    ).toEqual([tabs[1]]);

    await t.fromView({ type: 'undo' });
    expect(tree(t).get(made!)).toBeUndefined();
    expect(
      tree(t)
        .childrenOf(window)
        .map((n) => n.id),
    ).toContain(tabs[0]);
    expect(t.browserModel.windows.has(5)).toBe(false);
  });

  it('with "close the moved tabs" they close and stay saved there; undo opens them again', async () => {
    const t = await testBackground({ lists: LISTS });
    const { window, tabs } = await openWindow(t, 1);
    const fake = fakeChrome(t);
    t.state.moveIntoSaved = 'close';
    await t.fromView({ type: 'move-to-list', nodeIds: [tabs[0]!], listId: WORK });

    const [made] = topLevelIn(tree(t).map, WORK);
    expect(fake.created).toEqual([]);
    expect(fake.removed).toEqual([11]);
    expect(tree(t).get(made!)).toMatchObject({ chromeWindowId: null });
    expect(tree(t).get(tabs[0]!)).toMatchObject({ parentId: made, chromeTabId: null });

    await t.fromView({ type: 'undo' });
    expect(tree(t).get(made!)).toBeUndefined();
    const back = tree(t).get(tabs[0]!);
    expect(back?.parentId).toBe(window);
    expect(back).toMatchObject({ type: 'tab' });
    expect(back?.type === 'tab' && back.chromeTabId).not.toBe(null);
  });

  it('a copy is saved entries in a new window; the tabs stay where they are', async () => {
    const t = await testBackground({ lists: LISTS });
    const { window, tabs } = await openWindow(t, 1);
    await savedWindow(t, 'w', MAIN_LIST);
    const fake = fakeChrome(t);
    await t.fromView({
      type: 'move-to-list',
      nodeIds: [tabs[1]!, 'w-2'],
      listId: WORK,
      copy: true,
    });

    const [made] = topLevelIn(tree(t).map, WORK);
    expect(tree(t).get(made!)).toMatchObject({ chromeWindowId: null, listId: WORK });
    const copies = tree(t).childrenOf(made!);
    expect(copies.map((n) => n.type === 'tab' && [n.url, n.chromeTabId])).toEqual([
      ['https://example.com/12', null],
      ['https://example.com/w-2', null],
    ]);
    expect(copies.map((n) => n.id)).not.toContain(tabs[1]);
    expect(
      tree(t)
        .childrenOf(window)
        .map((n) => n.id),
    ).toEqual(tabs);
    expect(tree(t).childrenOf('w')).toHaveLength(2);
    expect(fake.created).toEqual([]);

    await t.fromView({ type: 'undo' });
    expect(topLevelIn(tree(t).map, WORK)).toEqual([]);
  });
});

describe('tabs put on a list head between private and normal', () => {
  it('out of a private list only with the yes', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 's', SEALED);
    fakeChrome(t);
    await t.fromView({ type: 'move-to-list', nodeIds: ['s-1'], listId: WORK });
    expect(topLevelIn(tree(t).map, WORK)).toEqual([]);
    expect(listOf(tree(t).map, 's-1')).toBe(SEALED);

    await t.fromView({ type: 'move-to-list', nodeIds: ['s-1'], listId: WORK, leave: true });
    const [made] = topLevelIn(tree(t).map, WORK);
    expect(
      tree(t)
        .childrenOf(made!)
        .map((n) => n.id),
    ).toEqual(['s-1']);
    expect((await t.store.loadNodes()).find((n) => n.id === 's-1')?.parentId).toBe(made);
  });

  it('from private windows into a normal list: only with the yes to reopen, then open there', async () => {
    const t = await testBackground({ lists: LISTS });
    const { window, tabs } = await openWindow(t, 1, { incognito: true, list: VAULT });
    const fake = fakeChrome(t);
    await t.fromView({ type: 'move-to-list', nodeIds: [tabs[0]!], listId: WORK, leave: true });
    expect(topLevelIn(tree(t).map, WORK)).toEqual([]);
    expect(fake.removed).toEqual([]);

    await t.fromView({
      type: 'move-to-list',
      nodeIds: [tabs[0]!],
      listId: WORK,
      leave: true,
      reopen: true,
    });
    const [made] = topLevelIn(tree(t).map, WORK);
    // Closed in the private window (its other tab stays), opened again in a normal one.
    expect(fake.removed).toContain(11);
    expect(fake.removed).not.toContain(12);
    expect(fake.created.map((w) => w.incognito)).toEqual([false]);
    expect(tree(t).get(made!)).toMatchObject({ chromeWindowId: fake.created[0]!.id });
    expect(tree(t).get(tabs[0]!)?.parentId).toBe(made);
    expect(
      tree(t)
        .childrenOf(window)
        .map((n) => n.id),
    ).toEqual([tabs[1]]);
    expect(t.commit.latest('undo')?.label).toBeDefined();
  });

  it('saved tabs between a list that opens privately and a normal one: with both yes they move', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'v', VAULT);
    await savedWindow(t, 'w', WORK);
    const fake = fakeChrome(t);
    // Without the yes to reopen nothing changes and no window is made.
    await t.fromView({ type: 'move-to-list', nodeIds: ['v-1'], listId: WORK, leave: true });
    expect(topLevelIn(tree(t).map, WORK)).toEqual(['w']);
    expect(t.commit.latest('undo')).toBeUndefined();

    const yes = { leave: true, reopen: true };
    await t.fromView({ type: 'move-to-list', nodeIds: ['v-1'], listId: WORK, ...yes });
    const [, made] = topLevelIn(tree(t).map, WORK);
    expect(
      tree(t)
        .childrenOf(made!)
        .map((n) => n.id),
    ).toEqual(['v-1']);
    expect(listOf(tree(t).map, 'v-1')).toBe(WORK);
    expect((await t.store.loadNodes()).find((n) => n.id === 'v-1')?.parentId).toBe(made);

    // And the other way, into the list that opens privately.
    await t.fromView({ type: 'move-to-list', nodeIds: ['w-1'], listId: VAULT, ...yes });
    const [, intoVault] = topLevelIn(tree(t).map, VAULT);
    expect(
      tree(t)
        .childrenOf(intoVault!)
        .map((n) => n.id),
    ).toEqual(['w-1']);
    expect(listOf(tree(t).map, 'w-1')).toBe(VAULT);
    // Saved tabs stay saved: nothing opens or closes.
    expect(fake.created).toEqual([]);
    expect(fake.removed).toEqual([]);
  });
});

describe('redo of tabs put on a list head', () => {
  it('brings the tabs into the new window again; undo takes them back again', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', MAIN_LIST);
    fakeChrome(t);
    await t.fromView({ type: 'move-to-list', nodeIds: ['w-1'], listId: WORK });
    const [made] = topLevelIn(tree(t).map, WORK);
    await t.fromView({ type: 'undo' });
    expect(topLevelIn(tree(t).map, WORK)).toEqual([]);

    await t.fromView({ type: 'redo' });
    expect(topLevelIn(tree(t).map, WORK)).toEqual([made]);
    expect(tree(t).get('w-1')?.parentId).toBe(made);
    expect(
      tree(t)
        .childrenOf('w')
        .map((n) => n.id),
    ).toEqual(['w-2']);
    expect((await t.store.loadNodes()).find((n) => n.id === 'w-1')?.parentId).toBe(made);

    await t.fromView({ type: 'undo' });
    expect(topLevelIn(tree(t).map, WORK)).toEqual([]);
    expect(
      tree(t)
        .childrenOf('w')
        .map((n) => n.id),
    ).toEqual(['w-1', 'w-2']);
  });

  it('out of a private list only with the yes, and the history names the list', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 's', SEALED);
    fakeChrome(t);
    await t.fromView({ type: 'move-to-list', nodeIds: ['s-1'], listId: WORK, leave: true });
    const [made] = topLevelIn(tree(t).map, WORK);
    await t.fromView({ type: 'undo' });
    expect(listOf(tree(t).map, 's-1')).toBe(SEALED);

    // The redo takes the tab out of the private list again: it asks.
    expect(t.commit.leavesOf('redo')).toEqual([SEALED]);
    await t.fromView({ type: 'redo' });
    expect(listOf(tree(t).map, 's-1')).toBe(SEALED);
    expect(tree(t).get('s-1')?.parentId).toBe('s');

    await t.fromView({ type: 'redo', leave: [SEALED] });
    expect(tree(t).get('s-1')?.parentId).toBe(made);
    expect(listOf(tree(t).map, 's-1')).toBe(WORK);
  });
});

describe('a text pasted with a list head focused', () => {
  const tab = (url: string) => ({ kind: 'tab' as const, url, text: url, children: [] });

  it('goes to the end of that list: tabs in a new saved window, notes on the top level', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', MAIN_LIST);
    await savedWindow(t, 'x', WORK);
    fakeChrome(t);
    await t.fromView({
      type: 'paste',
      items: [tab('https://a.example/'), tab('https://b.example/')],
      listId: WORK,
    });
    await t.fromView({
      type: 'paste',
      items: [{ kind: 'note', text: 'Later', children: [] }],
      listId: WORK,
    });
    const [first, made, note, ...rest] = topLevelIn(tree(t).map, WORK);
    expect([first, rest]).toEqual(['x', []]);
    expect(tree(t).get(made!)).toMatchObject({ type: 'window', chromeWindowId: null });
    expect(urlsIn(t, made!)).toEqual(['https://a.example/', 'https://b.example/']);
    expect(tree(t).get(note!)).toMatchObject({ type: 'note', text: 'Later' });
    expect(topLevelIn(tree(t).map, MAIN_LIST)).toEqual(['w']);
    await t.fromView({ type: 'undo' });
    expect(topLevelIn(tree(t).map, WORK)).toEqual(['x', made]);
  });

  it('into an empty list too; a window pasted there stays a window of it', async () => {
    const t = await testBackground({ lists: LISTS });
    await savedWindow(t, 'w', MAIN_LIST);
    fakeChrome(t);
    await t.fromView({
      type: 'paste',
      items: [{ kind: 'window', text: 'Pasted', children: [tab('https://a.example/')] }],
      listId: WORK,
    });
    const [made] = topLevelIn(tree(t).map, WORK);
    expect(tree(t).get(made!)).toMatchObject({ type: 'window', name: 'Pasted', listId: WORK });
    expect((await t.store.loadNodes()).find((n) => n.id === made)?.listId).toBe(WORK);
  });
});
