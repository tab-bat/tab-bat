/**
 * The background for tests: the real queue, lists, actions, event handlers and view
 * handlers against a real database (fake-indexeddb, imported by the test), with fakes for
 * the browser's windows, the diagnostic log, the page texts, the backups and the views.
 * With `persisted` it starts again from what an earlier one stored (a restart), and with
 * `place` its lists sync there. Not used outside tests.
 */
import type { Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { BackupData } from '../backup';
import { FileLog, MemoryStore } from '../lists/event-log';
import { recordStore } from '../lists/record-store';
import type { FromViewMessage, ToViewMessage } from '../messages';
import type { ListStatus } from '../settings';
import { TreeStore } from '../storage/db';
import { keyStore } from '../sync/keystore';
import { topLevelIn, type ListInfo } from '../tree/lists';
import { TreeSync, type BrowserWindow } from '../tree/sync';
import { Tree } from '../tree/tree';
import { MAIN_LIST, type ListId, type TreeNode } from '../tree/types';
import { createBrowserActions } from './browser-actions';
import { createBrowserEvents } from './browser-events';
import { Commit, treeFromStore } from './commit';
import { newState, type Background } from './context';
import { diagnosticsFile } from './diagnostics-file';
import { createListSync, type Device, type ListPlace, type ListSync } from './list-sync';
import { ListsController, type ListSettings } from './lists-controller';
import { createPrivateWindowsController } from './private-windows-controller';
import { matchSession } from './session-start';
import { createViewMessages } from './view-messages';

type Tab = Browser.tabs.Tab;

let run = 0;

/**
 * Every write to a store that outlives the background: the databases (tree, lists' records,
 * keys), the browser's `storage.*`, the lists' settings and the storage locations. While
 * `counting`, each write is numbered; write `failAt` fails, and every write after
 * `stopAfter` fails too, as if the background had stopped right after that write.
 */
export const writes = { counting: false, count: 0, failAt: 0, stopAfter: 0 };

/** One write: numbered, and refused if it is the one to fail or comes after a stop. */
export function countWrite(): void {
  if (!writes.counting) return;
  writes.count++;
  if (writes.count === writes.failAt) {
    throw new DOMException(`write ${writes.count} fails`, 'QuotaExceededError');
  }
  if (writes.stopAfter > 0 && writes.count > writes.stopAfter) {
    throw new DOMException('the background stopped', 'AbortError');
  }
}

const counted = new WeakSet<object>();

/**
 * Counts the writes to IndexedDB (every read-write transaction) and to the fake browser's
 * storage. Safe to call again: each is wrapped once.
 */
export function countWrites(): void {
  const db = globalThis.IDBDatabase?.prototype;
  if (db && !counted.has(db)) {
    counted.add(db);
    const transaction = db.transaction;
    db.transaction = function (
      this: IDBDatabase,
      ...args: Parameters<IDBDatabase['transaction']>
    ): IDBTransaction {
      if (args[1] === 'readwrite') countWrite();
      return transaction.apply(this, args);
    };
  }
  for (const area of [fakeBrowser.storage.local, fakeBrowser.storage.session]) {
    if (counted.has(area)) continue;
    counted.add(area);
    const methods = area as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
    for (const name of ['set', 'remove', 'clear']) {
      const write = methods[name]!;
      methods[name] = async (...args: unknown[]) => {
        countWrite();
        return write.apply(area, args);
      };
    }
  }
}

/** A storage location in memory whose writes are counted. */
export class CountedStore extends MemoryStore {
  override async put(path: string, text: string) {
    countWrite();
    return super.put(path, text);
  }
  override async delete(path: string) {
    countWrite();
    return super.delete(path);
  }
  override async move(from: string, to: string) {
    countWrite();
    return super.move(from, to);
  }
}

/** A storage location for the lists' sync, in memory, its writes counted. */
export function countedPlace(): ListPlace & { store: CountedStore } {
  const store = new CountedStore();
  return { id: 'folder', store, log: new FileLog(store) };
}

/**
 * What a background keeps across a restart: the name of its databases (tree, records,
 * keys), the lists' settings, the session storage of its own parts and the browser's
 * windows. The browser's `storage.*` is the fake browser's.
 */
export interface Persisted {
  name: string;
  lists: ListInfo[];
  status: Record<ListId, ListStatus>;
  defaultList: ListId;
  rekeyed: ListId[];
  session: Record<string, unknown>;
  browserModel: FakeWindows;
  /** Started before: the next start loads the tree from the database. */
  started: boolean;
}

export function persisted(name: string, lists: ListInfo[]): Persisted {
  run++;
  return {
    name: `${name}-${run}`,
    lists,
    status: {},
    defaultList: MAIN_LIST,
    rekeyed: [],
    session: {},
    browserModel: new FakeWindows(),
    started: false,
  };
}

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
 * the test. With `persisted`, its databases, settings and session are those (a restart when
 * it was started before); with `place`, `round` runs a sync round there as `device`.
 */
export async function testBackground({
  onError,
  lists: listsAtStart = [{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }],
  stored = Promise.resolve({}),
  persisted: kept,
  place,
  device = { id: 'dev-test', name: 'Test', browser: 'Chrome', app: '' },
  backupIntervalMs = 0,
}: {
  onError?: (error: unknown) => void;
  lists?: ListInfo[];
  /** What the session storage holds at the start (it may come late, as after waking). */
  stored?: Promise<Record<string, unknown>>;
  persisted?: Persisted;
  place?: ListPlace;
  device?: Device;
  /** Every change makes a backup by default: every change is a chance to leak. */
  backupIntervalMs?: number;
} = {}) {
  run++;
  const store = await TreeStore.open(`test-background-${kept?.name ?? run}`);
  const browserModel = kept?.browserModel ?? new FakeWindows();
  const logged: { kind: string; data?: Record<string, unknown> }[] = [];
  const pageTexts: { tabId: number; url: string | undefined }[] = [];
  const downloads: BackupData[] = [];
  const session: Record<string, unknown>[] = [];
  const views: ToViewMessage[] = [];
  const state = newState({ moveIntoSaved: 'open-moved', openWarning: 0 });
  const values: Omit<Persisted, 'name' | 'session' | 'browserModel' | 'started'> = kept ?? {
    lists: listsAtStart,
    status: {},
    defaultList: MAIN_LIST,
    rekeyed: [],
  };
  /** A setting written: counted first, so that a failed write leaves it as it was. */
  const write = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) => {
    countWrite();
    values[key] = value;
    return Promise.resolve();
  };
  const settings: ListSettings = {
    lists: () => Promise.resolve(values.lists),
    editLists: (change) => write('lists', change(values.lists)),
    status: () => Promise.resolve(values.status),
    editStatus: (change) => write('status', change(values.status)),
    defaultList: () => Promise.resolve(values.defaultList),
    setDefaultList: (id) => write('defaultList', id),
    collapsed: () => Promise.resolve([]),
    setCollapsed: () => Promise.resolve(),
    rekeyed: () => Promise.resolve(values.rekeyed),
    setRekeyed: (ids) => write('rekeyed', ids),
    archiveSize: () => Promise.resolve(50),
  };
  const keepInSession = (items: Record<string, unknown>) => {
    countWrite();
    session.push(items);
    if (kept) Object.assign(kept.session, items);
    return Promise.resolve();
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
    backupIntervalMs: () => backupIntervalMs,
    keepInSession: (nodes) => keepInSession({ privateList: nodes }),
    onError:
      onError ??
      ((error) => {
        throw error;
      }),
  });
  let listSync: ListSync | undefined;
  const namespace = kept?.name;
  const listsCtl: ListsController = new ListsController({
    commit,
    sync: () => state.sync,
    store: () => state.store,
    settings,
    log,
    ...(namespace !== undefined
      ? {
          keys: keyStore(namespace),
          // The list sync keeps records in memory too: both forgotten, once it is there.
          records: { forget: (id) => (listSync ?? recordStore(namespace)).forget(id) },
        }
      : {}),
    joins: () => listSync,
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
  const fromSession = kept ? Promise.resolve(kept.session) : stored;
  const privateWindows = createPrivateWindowsController(bg, actions, {
    get: (key) => fromSession.then((all) => (key in all ? { [key]: all[key] } : {})),
    set: keepInSession,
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
  const settle = async () => {
    for (let i = 0; i < 10; i++) {
      // Not a timer: on Windows each one waits for the clock's tick of about 15 ms.
      await new Promise((resolve) => setImmediate(resolve));
      await commit.settled();
    }
  };
  // Started as the tracker starts: the store, the lists, the tree.
  state.store = store;
  await listsCtl.load();
  if (kept?.started) {
    // Woken again: the tree as stored, the private list from the session, the browser's
    // windows matched, a window it was opening finished, the lists as wanted.
    const { tree, privateNodes } = treeFromStore(
      await store.loadNodes(),
      kept.session.privateList as TreeNode[] | undefined,
    );
    state.sync = new TreeSync(tree, listsCtl.treeOptions());
    commit.holdPrivate(privateNodes);
    commit.enqueue(async () => {
      commit.lastBackupAt = await store.latestBackupTime();
      const { windows, linkedBefore } = await matchSession({
        commit,
        sync: state.sync,
        sessionSeen: { get: () => Promise.resolve(true), set: () => Promise.resolve() },
        allWindows: () => bg.read.allWindows(),
        log,
        backupFailed: () => undefined,
      });
      await actions.resumeOpening(windows.map((w) => w.id).filter((id) => !linkedBefore.has(id)));
      await listsCtl.applyListStatus();
    });
    await settle();
  } else {
    state.sync = new TreeSync(Tree.empty(), listsCtl.treeOptions());
    // Not due at once when backups are not wanted with every change.
    if (backupIntervalMs > 0) commit.lastBackupAt = Date.now();
  }
  if (kept) kept.started = true;
  if (place) {
    listSync = createListSync({
      inQueue: (step) => commit.inQueue(step),
      inQueueSaved: (step) => commit.inQueueSaved(step),
      follow: () => undefined,
      lists: () => listsCtl.lists,
      editLists: (change) => listsCtl.editLists(change),
      statusOf: (id) => listsCtl.statusOf(id),
      setStatus: (id, value) => listsCtl.setStatus(id, value),
      deleteHere: (id) => commit.inQueueAsync(() => listsCtl.deleteList(id, { replaceLast: true })),
      rekeyed: () => settings.rekeyed(),
      rekeyDone: (id) => listsCtl.rekeyDone(id),
      renameList: (from, to, name) =>
        commit.inQueueAsync(() => listsCtl.renameList(from, to, name)),
      log,
      hasOpen: (id) => topLevelIn(state.sync.tree.map, id).some((w) => state.sync.tree.hasOpen(w)),
      onDevices: () => undefined,
      onJoinRequest: () => undefined,
      onSharedId: () => undefined,
      namespace,
    });
  }
  /** A message from a view, through the queue as the tracker runs it. */
  const fromView = async (message: FromViewMessage) => {
    commit.enqueue(() =>
      viewMessages.askBeforeOpening(message, port)
        ? undefined
        : viewMessages.handleViewMessage(message, port),
    );
    await settle();
  };
  /** A sync round in the place, then what it queued. */
  const round = async () => {
    if (!listSync || !place) throw new Error('no place to sync with');
    await listSync.round([place], undefined, device, [place.id]);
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
    round,
    /** The databases' namespace of the lists' records and keys, with `persisted`. */
    namespace,
  };
}
