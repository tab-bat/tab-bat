/**
 * A private window is never followed as a window of a list that does not open privately
 * (decision 0002), through the real queue, lists and actions (see `test-background.ts`): on
 * waking, after every change of the lists, and where the browser makes every window private.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import { t as i18n } from '../i18n';
import { listOf, type ListInfo } from '../tree/lists';
import { listId } from '../tree/test-tree';
import { MAIN_LIST, PRIVATE_LIST, ROOT_ID, type ListId, type WindowNode } from '../tree/types';
import { persisted, testBackground, type Persisted } from './test-background';

type Background = Awaited<ReturnType<typeof testBackground>>;

const VAULT: ListId = listId('vault');
const SECRET = 'https://secret.example/later';
const LISTS: ListInfo[] = [
  { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
  { id: VAULT, name: 'Vault', private: true, openPrivately: true, archiveSize: 50 },
];
const closedOf = (lists: ListInfo[]) => lists.map((l) => ({ ...l, openPrivately: undefined }));
const CHANGES: [string, (lists: ListInfo[]) => ListInfo[]][] = [
  ['no longer opens privately', closedOf],
  ['is public', (lists) => closedOf(lists).map((l) => ({ ...l, private: undefined }))],
  // Locked, or known by its entries only: how it opens is not known here.
  ['is lost here', (lists) => closedOf(lists).map((l) => (l.private ? { ...l, lost: true } : l))],
];

afterEach(() => vi.restoreAllMocks());

/** The browser as far as this needs it; `forced`: it makes every window private. */
function fakeBrowser(t: Background, { forced = false } = {}) {
  const model = t.browserModel;
  let nextId = 100;
  vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
    Promise.resolve([])) as never);
  vi.spyOn(browser.runtime, 'getPlatformInfo').mockResolvedValue({ os: 'linux' } as never);
  const create = vi.spyOn(browser.windows, 'create').mockImplementation(((
    data?: Browser.windows.CreateData,
  ) => {
    const id = nextId++;
    const incognito = forced || Boolean(data?.incognito);
    model.open(id, incognito);
    const tab = model.addTab(id, nextId++, (data?.url as string) ?? 'chrome://newtab/');
    return Promise.resolve({ id, incognito, tabs: [tab] });
  }) as never);
  vi.spyOn(browser.windows, 'get').mockImplementation(((id: number) => {
    const window = model.windows.get(id);
    return window ? Promise.resolve({ id, incognito: Boolean(window.incognito) }) : gone();
  }) as never);
  const removed = vi.spyOn(browser.windows, 'remove').mockImplementation(((id: number) => {
    model.windows.delete(id);
    t.events.windowRemoved(id);
    return Promise.resolve();
  }) as never);
  const update = vi.spyOn(browser.windows, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.windows, 'getAll').mockImplementation((() =>
    Promise.resolve(
      [...model.windows.values()].map(({ id, incognito }) => ({ id, incognito })),
    )) as never);
  vi.spyOn(browser.tabs, 'create').mockImplementation(((p: Browser.tabs.CreateProperties) =>
    Promise.resolve(model.addTab(p.windowId!, nextId++, p.url ?? 'chrome://newtab/'))) as never);
  vi.spyOn(browser.tabs, 'update').mockResolvedValue({} as never);
  vi.spyOn(browser.tabs, 'remove').mockImplementation(((id: number) => {
    model.removeTab(id);
    return Promise.resolve();
  }) as never);
  vi.spyOn(browser.tabs, 'query').mockImplementation((({ windowId }: { windowId?: number }) =>
    Promise.resolve(
      [...model.windows.values()]
        .filter((w) => windowId === undefined || w.id === windowId)
        .flatMap((w) => w.tabs.map((tab) => model.tab(tab.id)!)),
    )) as never);
  vi.spyOn(browser.tabs, 'get').mockImplementation(((id: number) => {
    const tab = model.tab(id);
    return tab ? Promise.resolve(tab) : gone();
  }) as never);
  return { create, removed, update };
}
const gone = () => Promise.reject(new Error('gone'));

const windowsOf = (t: Background) =>
  t.state.sync.tree.childrenOf(ROOT_ID).filter((n): n is WindowNode => n.type === 'window');
const linkedTo = (t: Background, id: number) => windowsOf(t).find((w) => w.chromeWindowId === id);
const notices = (t: Background) =>
  t.views.flatMap((view) => (view.type === 'notice' ? [view.message] : []));
const stored = async (t: Background) => JSON.stringify(await t.store.loadNodes());

/** A saved window with tabs. */
async function savedWindow(t: Background, id: string, list: ListId, urls: string[]) {
  t.commit.enqueue(() => {
    const { tree } = t.state.sync;
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId: list }, ROOT_ID);
    for (const [i, url] of urls.entries()) {
      const tab = {
        id: `${id}-${i}`,
        type: 'tab',
        chromeTabId: null,
        url,
        title: `T${i}`,
      } as const;
      tree.insert({ ...tab, pinned: false, active: false }, id);
    }
  });
  await t.settle();
}

/** A window of the vault, open as the private window it opens in. Gives its number. */
async function openVault(t: Background): Promise<number> {
  await savedWindow(t, 'v', VAULT, ['https://a.example/', 'https://b.example/']);
  await t.fromView({ type: 'restore', nodeId: 'v' });
  const id = (t.state.sync.tree.get('v') as WindowNode).chromeWindowId!;
  expect(t.browserModel.windows.get(id)?.incognito).toBe(true);
  return id;
}

/** A page opens in a window, as the browser says it. */
async function pageIn(t: Background, windowId: number, url = SECRET) {
  if (!t.browserModel.windows.has(windowId)) return;
  t.events.tabCreated(t.browserModel.addTab(windowId, 900, url));
  await t.settle();
}

/** The background ends and wakes; `lists`: as another run stored them before. */
async function wake(kept: Persisted, t: Background, lists: ListInfo[]) {
  await t.store.saveLists(lists);
  kept.lists = lists;
  const next = await testBackground({ persisted: kept, onError: () => undefined });
  return next;
}

describe.each(CHANGES)('a list with open private windows that %s', (_, change) => {
  it('on waking, its windows are saved in it and closed, once stored', async () => {
    const kept = persisted('window-kind', LISTS);
    const t = await testBackground({ persisted: kept });
    const { removed } = fakeBrowser(t);
    const id = await openVault(t);
    const woken = await wake(kept, t, change(LISTS));
    await woken.settle();
    expect(removed).toHaveBeenCalledWith(id);
    expect(woken.state.sync.tree.get('v')).toMatchObject({ chromeWindowId: null, listId: VAULT });
    expect(await stored(woken)).toContain('https://b.example/');
    expect(notices(woken)).toContain(i18n.background.privateWindowsClosed('Vault'));
  });

  it('a page opened in one from then on is not stored', async () => {
    const kept = persisted('window-kind-page', LISTS);
    const t = await testBackground({ persisted: kept });
    const { removed } = fakeBrowser(t);
    const id = await openVault(t);
    // The browser does not close it: a page asks before it is left.
    removed.mockResolvedValue(undefined as never);
    const woken = await wake(kept, t, change(LISTS));
    await woken.settle();
    await pageIn(woken, id);
    expect(await stored(woken)).not.toContain('secret.example');
    expect(linkedTo(woken, id)?.listId ?? PRIVATE_LIST).toBe(PRIVATE_LIST);
  });

  it('one that shows a page its entry does not have stays open with the private windows', async () => {
    const kept = persisted('window-kind-stays', LISTS);
    const t = await testBackground({ persisted: kept });
    const { removed } = fakeBrowser(t);
    const id = await openVault(t);
    t.browserModel.windows.get(id)!.tabs[0]!.url = SECRET;
    const woken = await wake(kept, t, change(LISTS));
    await woken.settle();
    expect(removed).not.toHaveBeenCalled();
    expect(linkedTo(woken, id)).toMatchObject({ listId: PRIVATE_LIST });
    expect(woken.state.sync.tree.get('v')).toMatchObject({ chromeWindowId: null });
    const now = await stored(woken);
    expect(now).toContain('https://a.example/');
    expect(now).not.toContain('secret.example');
    expect(notices(woken)).toContain(i18n.background.privateWindowsLeft('Vault'));
  });

  it('a failed write of the lists closes them all the same', async () => {
    const kept = persisted('window-kind-write', LISTS);
    const t = await testBackground({ persisted: kept, onError: () => undefined });
    const { removed } = fakeBrowser(t);
    const id = await openVault(t);
    Object.defineProperty(kept, 'lists', {
      get: () => LISTS,
      set: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    });
    await t.lists.editLists(change).catch(() => undefined);
    await t.settle();
    await pageIn(t, id);
    expect(removed).toHaveBeenCalledWith(id);
    expect(await stored(t)).not.toContain('secret.example');
  });

  it('nothing closes before its entries are in the database', async () => {
    const t = await testBackground({ lists: LISTS, onError: () => undefined });
    const { removed } = fakeBrowser(t);
    const id = await openVault(t);
    const save = vi.spyOn(t.store, 'save').mockRejectedValue(new Error('disk full'));
    await t.lists.editLists(change);
    await t.settle();
    expect(save).toHaveBeenCalled();
    expect(removed).not.toHaveBeenCalled();
    save.mockRestore();
    t.commit.enqueue(() => undefined);
    await t.settle();
    expect(removed).toHaveBeenCalledWith(id);
    expect(t.state.sync.tree.get('v')).toMatchObject({ chromeWindowId: null });
  });
});

describe('an entry linked to a private window by any other way', () => {
  it('is saved and let go of before the next save, and nothing of the window is stored', async () => {
    const t = await testBackground({ lists: LISTS });
    const { removed } = fakeBrowser(t);
    await savedWindow(t, 'w', MAIN_LIST, ['https://a.example/']);
    t.state.sync.windowSeen(50, true);
    t.commit.enqueue(() => t.state.sync.linkWindow('w', 50));
    await t.settle();
    expect(t.state.sync.tree.get('w')).toMatchObject({ chromeWindowId: null });
    expect(await stored(t)).not.toContain('"chromeWindowId":50');
    expect(removed).toHaveBeenCalledWith(50);
  });
});

describe('a window whose kind the read did not say', () => {
  it('is let go of with the first event of a tab, before its page is taken in', async () => {
    const t = await testBackground({ lists: LISTS });
    fakeBrowser(t);
    t.browserModel.open(1, false);
    const tab = t.browserModel.addTab(1, 10, 'https://normal.example/');
    t.events.tabCreated(tab);
    await t.settle();
    const node = linkedTo(t, 1)!;
    const now = { ...tab, incognito: true, url: SECRET };
    t.events.tabUpdated(10, { url: SECRET }, now);
    await t.settle();
    expect(t.state.sync.tree.get(node.id)).toMatchObject({ chromeWindowId: null });
    expect(await stored(t)).not.toContain('secret.example');
  });
});

describe('a saved window opened where the browser makes every window private', () => {
  const URLS = ['https://a.example/', 'https://b.example/', 'https://c.example/'];

  async function opened(message: { nodeId: string } = { nodeId: 'w' }) {
    const t = await testBackground({ lists: LISTS });
    const fake = fakeBrowser(t, { forced: true });
    await savedWindow(t, 'w', MAIN_LIST, URLS);
    await t.fromView({ type: 'restore', ...message });
    const [id] = [...t.browserModel.windows.keys()];
    return { t, id: id!, ...fake };
  }

  it('opens as one of the private windows, and the entry stays saved', async () => {
    const { t, id } = await opened();
    await pageIn(t, id);
    expect(t.state.sync.tree.get('w')).toMatchObject({ chromeWindowId: null });
    expect(linkedTo(t, id)?.listId).toBe(PRIVATE_LIST);
    const shown = t.browserModel.windows.get(id)!.tabs.map((tab) => tab.url);
    expect(shown).toEqual([...URLS, SECRET]);
    expect(await stored(t)).not.toContain('secret.example');
    expect(notices(t)).toContain(i18n.background.openedInsteadPrivately);
  });

  it('a second time, that private window comes to the front, and no other opens', async () => {
    const { t, id, create, update } = await opened();
    await t.fromView({ type: 'restore', nodeId: 'w' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(id, { focused: true });
    expect(t.browserModel.windows.get(id)!.tabs).toHaveLength(3);
    expect(notices(t)).toContain(i18n.background.openPrivatelyAlready);
  });

  it('a tab of it that is not open there yet opens in the same window', async () => {
    const { t, id, create } = await opened({ nodeId: 'w-0' });
    const before = t.browserModel.windows.get(id)!.tabs.map((tab) => tab.url);
    expect(before).toEqual([URLS[0]]);
    await t.fromView({ type: 'restore', nodeId: 'w-2' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(t.browserModel.windows.get(id)!.tabs.map((tab) => tab.url)).toEqual([URLS[0], URLS[2]]);
    expect(await stored(t)).not.toContain(`"chromeWindowId":${id}`);
  });

  it('once that window is closed, it opens again, and closing it offers to update the entry', async () => {
    const { t, id, create } = await opened();
    t.browserModel.windows.delete(id);
    t.events.windowRemoved(id);
    await t.settle();
    expect(t.views).toContainEqual(
      expect.objectContaining({ type: 'private-closed', sourceId: 'w' }),
    );
    await t.fromView({ type: 'restore', nodeId: 'w' });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['new-window-in-list', { type: 'new-window-in-list', listId: MAIN_LIST }],
    ['new-window-after', { type: 'new-window-after', afterId: 'w' }],
  ] as const)('a new window (%s) stays with the private windows', async (_, message) => {
    const t = await testBackground({ lists: LISTS });
    fakeBrowser(t, { forced: true });
    await savedWindow(t, 'w', MAIN_LIST, URLS);
    await t.fromView(message);
    const [id] = [...t.browserModel.windows.keys()];
    const node = linkedTo(t, id!)!;
    expect(listOf(t.state.sync.tree.map, node.id)).toBe(PRIVATE_LIST);
    await pageIn(t, id!);
    expect(await stored(t)).not.toContain('secret.example');
    expect(notices(t)).toContain(i18n.background.newWindowPrivate);
  });

  it('after the background slept, a second time still finds that private window', async () => {
    const kept = persisted('window-kind-instead', LISTS);
    const t = await testBackground({ persisted: kept });
    const { create } = fakeBrowser(t, { forced: true });
    await savedWindow(t, 'w', MAIN_LIST, URLS);
    await t.fromView({ type: 'restore', nodeId: 'w' });
    const woken = await wake(kept, t, LISTS);
    await woken.settle();
    await woken.fromView({ type: 'restore', nodeId: 'w' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(woken.state.sync.tree.get('w')).toMatchObject({ chromeWindowId: null });
    expect(await stored(woken)).not.toContain('"chromeWindowId":100');
  });

  it('a tab taken out of that window into a new one stays with the private windows', async () => {
    const { t, id } = await opened();
    const [tab] = t.browserModel.windows.get(id)!.tabs;
    t.browserModel.removeTab(tab!.id);
    t.browserModel.open(700, true);
    t.events.windowCreated({ id: 700, incognito: true });
    t.events.tabAttached(tab!.id, { newWindowId: 700, newPosition: 0 });
    t.browserModel.addTab(700, tab!.id, SECRET);
    await t.settle();
    await t.events.tabUpdated(tab!.id, { url: SECRET }, t.browserModel.tab(tab!.id)!);
    await t.settle();
    expect(linkedTo(t, 700)?.listId).toBe(PRIVATE_LIST);
    expect(await stored(t)).not.toContain('secret.example');
  });

  it('pages that open in no private window stay saved, and that is said', async () => {
    const t = await testBackground({ lists: LISTS });
    fakeBrowser(t, { forced: true });
    await savedWindow(t, 'w', MAIN_LIST, ['https://a.example/', 'view-source:https://b.example/']);
    await t.fromView({ type: 'restore', nodeId: 'w' });
    const [window] = [...t.browserModel.windows.values()];
    expect(window!.tabs.map((tab) => tab.url)).toEqual(['https://a.example/']);
    expect(notices(t)).toContain(i18n.background.notOpenedPrivately(['T1']));
  });

  it('a list that opens privately is linked to its window as before', async () => {
    const t = await testBackground({ lists: LISTS });
    fakeBrowser(t, { forced: true });
    const id = await openVault(t);
    expect(linkedTo(t, id)?.id).toBe('v');
    expect(notices(t)).not.toContain(i18n.background.openedInsteadPrivately);
  });
});
