/**
 * The background for tests: the real queue, lists, actions, event handlers and view
 * handlers against a real database (fake-indexeddb, imported by the test), with fakes for
 * the browser's windows, the diagnostic log, the page texts, the backups and the views.
 * Not used outside tests.
 */
import type { Browser } from 'wxt/browser';
import type { BackupData } from '../backup';
import type { FromViewMessage, ToViewMessage } from '../messages';
import type { ListStatus } from '../settings';
import { TreeStore } from '../storage/db';
import type { ListInfo } from '../tree/lists';
import { TreeSync, type BrowserWindow } from '../tree/sync';
import { Tree } from '../tree/tree';
import { MAIN_LIST, type ListId } from '../tree/types';
import { createBrowserActions } from './browser-actions';
import { createBrowserEvents } from './browser-events';
import { Commit } from './commit';
import { newState, type Background } from './context';
import { diagnosticsFile } from './diagnostics-file';
import { ListsController, type ListSettings } from './lists-controller';
import { createPrivateWindowsController } from './private-windows-controller';
import { createViewMessages } from './view-messages';

type Tab = Browser.tabs.Tab;

let run = 0;

/** The browser as the events describe it: windows with their tabs. */
export class FakeWindows {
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

/**
 * A started background. `onError` gets what a task threw; without it, a failing task fails
 * the test.
 */
export async function testBackground({
  onError,
  lists: listsAtStart = [{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }],
  stored = Promise.resolve({}),
}: {
  onError?: (error: unknown) => void;
  lists?: ListInfo[];
  /** What the session storage holds at the start (it may come late, as after waking). */
  stored?: Promise<Record<string, unknown>>;
} = {}) {
  run++;
  const store = await TreeStore.open(`test-background-${run}`);
  const browserModel = new FakeWindows();
  const logged: { kind: string; data?: Record<string, unknown> }[] = [];
  const pageTexts: { tabId: number; url: string | undefined }[] = [];
  const downloads: BackupData[] = [];
  const session: Record<string, unknown>[] = [];
  const views: ToViewMessage[] = [];
  const state = newState({ moveIntoSaved: 'open-moved', openWarning: 0 });
  let lists = listsAtStart;
  let status: Record<ListId, ListStatus> = {};
  const settings: ListSettings = {
    lists: () => Promise.resolve(lists),
    editLists: (change) => {
      lists = change(lists);
      return Promise.resolve();
    },
    status: () => Promise.resolve(status),
    editStatus: (change) => {
      status = change(status);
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
    keptPrivate: () => listsCtl.keptPrivateIds(),
    // A backup with every change: every change is a chance to leak.
    backupIntervalMs: () => 0,
    keepInSession: (nodes) => {
      session.push({ privateList: nodes });
      return Promise.resolve();
    },
    onError:
      onError ??
      ((error) => {
        throw error;
      }),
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
    // The lists read only here (no sync in tests).
    allRemotes: () => listsCtl.passiveRemotes(),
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
  const viewMessages = createViewMessages(bg, {
    actions,
    privateWindows,
    diagnosticsFile: () =>
      diagnosticsFile(
        logged.map((entry, i) => ({ t: i, ...entry })),
        state.sync.tree.all(),
        commit,
        { version: '0.0.0', userAgent: 'test', now: 0 },
      ),
  });
  /** What a tree view's port got, as the tracker passes it to the handlers. */
  const port = {
    name: 'tree-view',
    postMessage: (message: ToViewMessage) => views.push(message),
  } as unknown as Browser.runtime.Port;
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
  /** A message from a view, through the queue as the tracker runs it. */
  const fromView = async (message: FromViewMessage) => {
    commit.enqueue(() =>
      viewMessages.askBeforeOpening(message, port)
        ? undefined
        : viewMessages.handleViewMessage(message, port),
    );
    await settle();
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
    lists: listsCtl,
    events,
    actions,
    privateWindows,
    viewMessages,
    fromView,
    settle,
  };
}
