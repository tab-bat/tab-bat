/**
 * The sinks: a run of browser events from a private window, through the real
 * queue, lists, actions and event handlers, against a real database (fake-indexeddb) and
 * fakes for the diagnostic log, the page texts and the backups. Nothing of the private
 * window may reach any of them.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browser, type Browser } from 'wxt/browser';
import type { BackupData } from '../backup';
import type { ToViewMessage } from '../messages';
import type { ListStatus } from '../settings';
import { TreeStore } from '../storage/db';
import { listOf, type ListInfo } from '../tree/lists';
import { TreeSync, type BrowserWindow } from '../tree/sync';
import { Tree } from '../tree/tree';
import { MAIN_LIST, PRIVATE_LIST, type ListId } from '../tree/types';
import { createBrowserActions } from './browser-actions';
import { createBrowserEvents } from './browser-events';
import { Commit } from './commit';
import { newState, type Background } from './context';
import { ListsController, type ListSettings } from './lists-controller';
import { createPrivateWindowsController } from './private-windows-controller';

const SECRET = 'https://secret.example';
let run = 0;

type Tab = Browser.tabs.Tab;

/** The browser as the events describe it: windows with their tabs. */
class FakeWindows {
  readonly windows = new Map<number, BrowserWindow>();

  open(id: number, incognito: boolean): void {
    this.windows.set(id, { id, incognito, tabs: [] });
  }

  addTab(windowId: number, id: number, url: string): Tab {
    const window = this.windows.get(windowId)!;
    window.tabs.push({
      id,
      windowId,
      url,
      title: `Title of ${url}`,
      pinned: false,
      active: window.tabs.length === 0,
    });
    return this.tab(id)!;
  }

  removeTab(id: number): void {
    for (const window of this.windows.values()) {
      window.tabs = window.tabs.filter((tab) => tab.id !== id);
    }
  }

  /** A tab as the browser's events carry it. */
  tab(id: number): Tab | undefined {
    for (const window of this.windows.values()) {
      const index = window.tabs.findIndex((tab) => tab.id === id);
      if (index < 0) continue;
      const tab = window.tabs[index]!;
      return {
        id,
        windowId: window.id,
        index,
        url: tab.url,
        title: tab.title,
        pinned: false,
        active: tab.active,
        highlighted: false,
        incognito: window.incognito === true,
        discarded: false,
        autoDiscardable: true,
        frozen: false,
        groupId: -1,
        selected: false,
      } as Tab;
    }
    return undefined;
  }
}

async function setup({
  stored = Promise.resolve({}),
}: { stored?: Promise<Record<string, unknown>> } = {}) {
  run++;
  const store = await TreeStore.open(`private-sink-${run}`);
  const browserModel = new FakeWindows();
  const logged: { kind: string; data?: Record<string, unknown> }[] = [];
  const pageTexts: { tabId: number; url: string | undefined }[] = [];
  const downloads: BackupData[] = [];
  const session: Record<string, unknown>[] = [];
  const views: ToViewMessage[] = [];
  const state = newState({ moveIntoSaved: 'open-moved', openWarning: 0 });
  let lists: ListInfo[] = [{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }];
  let status: Record<ListId, ListStatus> = {};
  const settings: ListSettings = {
    lists: () => Promise.resolve(lists),
    setLists: (next) => {
      lists = next;
      return Promise.resolve();
    },
    status: () => Promise.resolve(status),
    setStatus: (next) => {
      status = next;
      return Promise.resolve();
    },
    defaultList: () => Promise.resolve(MAIN_LIST),
    setDefaultList: () => Promise.resolve(),
    collapsed: () => Promise.resolve([]),
    setCollapsed: () => Promise.resolve(),
    rekeyed: () => Promise.resolve([]),
    setRekeyed: () => Promise.resolve(),
    archiveSize: () => Promise.resolve(50),
  };
  const log = (kind: string, data?: Record<string, unknown>) => logged.push({ kind, data });
  const commit: Commit = new Commit({
    store: () => state.store,
    sync: () => state.sync,
    broadcast: (message) => views.push(message),
    now: Date.now,
    log,
    backupData: () => listsCtl.backupData(),
    // The download folder, and whatever else a backup goes to.
    afterBackup: (data) => {
      downloads.push(data);
      return Promise.resolve();
    },
    backupsKept: () => 20,
    // A backup with every change: every change is a chance to leak.
    backupIntervalMs: () => 0,
    keepInSession: (nodes) => {
      session.push({ privateList: nodes });
      return Promise.resolve();
    },
    onError: (error) => {
      throw error;
    },
  });
  const listsCtl: ListsController = new ListsController({
    commit,
    sync: () => state.sync,
    store: () => state.store,
    settings,
    log,
  });
  const bg: Background = {
    state,
    commit,
    lists: listsCtl,
    read: {
      window: (id) => Promise.resolve(structuredClone(browserModel.windows.get(id))),
      allWindows: () => Promise.resolve(structuredClone([...browserModel.windows.values()])),
    },
    log,
    notify: (message) => views.push({ type: 'notice', message }),
    broadcast: (message) => views.push(message),
    toTreeWindow: (message) => views.push(message),
    showTreeWindow: () => Promise.resolve(),
    allRemotes: () => [],
    windowLinks: () => ({}),
  };
  const actions = createBrowserActions(bg);
  const privateWindows = createPrivateWindowsController(bg, actions, {
    get: (key) => stored.then((all) => (key in all ? { [key]: all[key] } : {})),
    set: (items) => {
      session.push(items);
      return Promise.resolve();
    },
  });
  const events = createBrowserEvents(bg, {
    actions,
    privateWindows,
    readPageText: (tabId, url) => {
      pageTexts.push({ tabId, url });
      return Promise.resolve();
    },
    treeWindowId: () => Promise.resolve(null),
    hasBoundsEvent: true,
    noWindow: -1,
  });
  // Started as the tracker starts: the store, the lists, the tree.
  state.store = store;
  await listsCtl.load();
  state.sync = new TreeSync(Tree.empty(), listsCtl.treeOptions());
  const settle = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await commit.settled();
    }
  };
  return {
    store,
    browserModel,
    logged,
    pageTexts,
    downloads,
    session,
    views,
    state,
    commit,
    events,
    actions,
    privateWindows,
    settle,
  };
}

describe('private windows reach no sink', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a private window opened, used and closed leaves nothing in the database, log, page texts or backups', async () => {
    const t = await setup();
    // A normal window, so that the tree is not empty and backups are made.
    t.browserModel.open(1, false);
    const normal = t.browserModel.addTab(1, 10, 'https://example.com/normal');
    t.events.windowCreated({ id: 1, incognito: false });
    t.events.tabCreated(normal);
    t.events.tabUpdated(10, { status: 'complete' }, normal);
    await t.settle();

    // The private window and everything one does in it.
    t.browserModel.open(2, true);
    t.events.windowCreated({ id: 2, incognito: true });
    const first = t.browserModel.addTab(2, 20, `${SECRET}/first`);
    t.events.tabCreated(first);
    t.events.tabUpdated(20, { status: 'loading', url: `${SECRET}/first` }, first);
    t.events.tabUpdated(20, { status: 'complete' }, first);
    t.events.tabActivated({ tabId: 20, windowId: 2 });
    t.events.focusChanged(2);
    const second = t.browserModel.addTab(2, 21, `${SECRET}/second`);
    t.events.tabCreated(second);
    t.events.tabUpdated(21, { status: 'complete', pinned: true }, second);
    t.events.tabMoved(21, { windowId: 2, fromIndex: 1, toIndex: 0 });
    t.events.tabAttached(21, { newWindowId: 2, newPosition: 0 });
    t.events.groupChanged('group-created')({ id: 7, windowId: 2 });
    vi.spyOn(browser.tabs, 'get').mockImplementation((id: number) =>
      Promise.resolve(t.browserModel.tab(id)!),
    );
    t.browserModel.removeTab(21);
    const replacement = t.browserModel.addTab(2, 22, `${SECRET}/third`);
    t.events.tabReplaced(22, 21);
    t.events.tabUpdated(22, { status: 'complete' }, replacement);
    await t.settle();
    // In the tree (the private list), so that the views show it.
    expect(JSON.stringify([...t.state.sync.tree.all()])).toContain(SECRET);
    // A backup while it is open.
    await t.commit.backup();
    t.browserModel.removeTab(20);
    t.events.tabRemoved(20, { windowId: 2, isWindowClosing: false });
    t.browserModel.windows.delete(2);
    t.events.tabRemoved(22, { windowId: 2, isWindowClosing: true });
    t.events.windowRemoved(2);
    t.events.focusChanged(1);
    await t.settle();

    // The database.
    const stored = JSON.stringify(await t.store.loadNodes());
    expect(stored).toContain('example.com/normal');
    expect(stored).not.toContain('secret');
    // The backups, in the database and in the download folder.
    expect(t.downloads.length).toBeGreaterThan(0);
    for (const info of await t.store.listBackups()) {
      expect(JSON.stringify(await t.store.getBackup(info.id))).not.toContain('secret');
    }
    for (const data of t.downloads) expect(JSON.stringify(data)).not.toContain('secret');
    // The page texts: only the normal tab was read.
    expect(t.pageTexts).toEqual([{ tabId: 10, url: 'https://example.com/normal' }]);
    // The diagnostic log: nothing of the private window, not even its ids.
    const log = JSON.stringify(t.logged);
    expect(log).not.toContain('secret');
    for (const entry of t.logged) {
      const data = entry.data ?? {};
      expect([data.window, data.tab, data.added, data.removed]).not.toContain(2);
      for (const id of [20, 21, 22]) {
        expect([data.tab, data.added, data.removed]).not.toContain(id);
      }
    }
    expect(t.logged.some((entry) => entry.kind === 'tab-created')).toBe(true);
  });

  it('a navigation is logged without anything derived from the address, also in normal windows', async () => {
    const t = await setup();
    t.browserModel.open(1, false);
    const tab = t.browserModel.addTab(1, 10, 'https://example.com/a');
    t.events.windowCreated({ id: 1, incognito: false });
    t.events.tabCreated(tab);
    t.events.tabUpdated(10, { status: 'loading', url: 'https://example.com/a' }, tab);
    t.events.tabUpdated(10, { status: 'loading', url: 'https://example.com/b' }, tab);
    await t.settle();
    const updates = t.logged.filter((entry) => entry.kind === 'tab-updated');
    expect(updates).toHaveLength(2);
    // Two addresses, the same entry: whoever gets the log cannot test it for an address.
    expect(updates[0]).toEqual(updates[1]);
    expect(updates[0]!.data).toEqual({ tab: 10, window: 1, urlChanged: true });
  });

  it('a private window closing while the background sleeps is still private in the log', async () => {
    // What the session kept from before the background slept, read only a moment later.
    let wake!: () => void;
    const stored = new Promise<Record<string, unknown>>((resolve) => {
      wake = () => resolve({ privateWindowIds: [2] });
    });
    const t = await setup({ stored });
    // The events that woke it come first.
    t.events.tabMoved(20, { windowId: 2, fromIndex: 1, toIndex: 0 });
    t.events.tabAttached(21, { newWindowId: 2, newPosition: 0 });
    t.events.groupChanged('group-removed')({ id: 7, windowId: 2 });
    t.events.tabRemoved(20, { windowId: 2, isWindowClosing: true });
    t.events.windowRemoved(2);
    // A normal window's event in between is still noted, in its order.
    t.events.tabRemoved(10, { windowId: 1, isWindowClosing: false });
    wake();
    await t.settle();
    expect(t.logged.map((entry) => entry.kind)).toEqual(['tab-removed']);
    expect(t.logged[0]!.data).toMatchObject({ tab: 10, window: 1 });
    // Closed: it is no longer noted as private.
    expect(t.privateWindows.isPrivate(2)).toBe(false);
    expect(t.session.filter((items) => 'privateWindowIds' in items).at(-1)).toEqual({
      privateWindowIds: [],
    });
  });

  it('the ids of private windows are kept in the session, for when it wakes', async () => {
    const t = await setup();
    t.events.windowCreated({ id: 2, incognito: true });
    t.events.windowCreated({ id: 3, incognito: false });
    expect(t.session.at(-1)).toEqual({ privateWindowIds: [2] });
  });

  it('undo after the private window closed keeps its nested tabs out of every stored list', async () => {
    const t = await setup();
    t.browserModel.open(1, false);
    const normal = t.browserModel.addTab(1, 10, 'https://example.com/normal');
    t.events.windowCreated({ id: 1, incognito: false });
    t.events.tabCreated(normal);
    await t.settle();

    // A private window with a tab opened from another one: it hangs below it.
    t.browserModel.open(2, true);
    t.events.windowCreated({ id: 2, incognito: true });
    const parent = t.browserModel.addTab(2, 20, `${SECRET}/parent`);
    t.events.tabCreated(parent);
    const child = { ...t.browserModel.addTab(2, 21, `${SECRET}/child`), openerTabId: 20 };
    t.browserModel.windows.get(2)!.tabs[1]!.openerTabId = 20;
    t.events.tabCreated(child);
    await t.settle();
    const childNode = [...t.state.sync.tree.all()].find(
      (node) => node.type === 'tab' && node.url === `${SECRET}/child`,
    )!;
    const parentNode = t.state.sync.tree.get(childNode.parentId!)!;
    expect(parentNode.type === 'tab' && parentNode.url).toBe(`${SECRET}/parent`);

    // The child tab closed (a step that can be undone), then the private window.
    t.browserModel.removeTab(21);
    t.events.tabRemoved(21, { windowId: 2, isWindowClosing: false });
    await t.settle();
    t.browserModel.windows.delete(2);
    t.events.tabRemoved(20, { windowId: 2, isWindowClosing: true });
    t.events.windowRemoved(2);
    t.events.focusChanged(1);
    await t.settle();
    expect(JSON.stringify([...t.state.sync.tree.all()])).not.toContain('secret');

    // Undo: the tabs come back, but only into the private windows.
    // Reopening is not what this is about: the browser declines.
    // The typings pick the callback form of `getInfo`; the code awaits the promise form.
    vi.spyOn(browser.system.display, 'getInfo').mockImplementation((() =>
      Promise.resolve([])) as never);
    vi.spyOn(browser.windows, 'create').mockImplementation(() => Promise.reject(new Error('no')));
    t.commit.enqueue(() => t.actions.takeBack('undo'));
    await t.settle();
    const back = [...t.state.sync.tree.all()].filter(
      (node) => node.type === 'tab' && node.url.startsWith(SECRET),
    );
    expect(back.map((node) => node.id)).toContain(childNode.id);
    for (const node of t.state.sync.tree.all()) {
      if (node.type === 'tab' && node.url.startsWith(SECRET)) {
        expect(listOf(t.state.sync.tree.map, node.id)).toBe(PRIVATE_LIST);
      }
    }
    await t.commit.backup();
    const stored = JSON.stringify(await t.store.loadNodes());
    expect(stored).toContain('example.com/normal');
    expect(stored).not.toContain('secret');
    for (const info of await t.store.listBackups()) {
      expect(JSON.stringify(await t.store.getBackup(info.id))).not.toContain('secret');
    }
    for (const data of t.downloads) expect(JSON.stringify(data)).not.toContain('secret');
  });
});
