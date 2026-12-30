/**
 * The background for tests: the real queue, lists, actions, event handlers and view
 * handlers against a real database (fake-indexeddb, imported by the test), with fakes for
 * the browser's windows, the diagnostic log, the page texts, the backups and the views.
 * With `persisted` it starts again from what an earlier one stored (a restart), and with
 * `place` its lists sync there. Not used outside tests.
 */
import { expect } from 'vitest';
import type { Browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { BackupData } from '../backup';
import { describeMessage } from '../diagnostics';
import { FileLog, MemoryStore } from '../lists/event-log';
import { recordStore } from '../lists/record-store';
import type { FromViewMessage, ToViewMessage } from '../messages';
import type { ListStatus } from '../settings';
import { TreeStore } from '../storage/db';
import { fromBase64, gunzipText } from '../sync/format';
import { keyStore } from '../sync/keystore';
import { listOf, topLevelIn, type ListInfo } from '../tree/lists';
import type { TitleTabRecord } from '../tree/page-title';
import { TreeSync, type BrowserWindow } from '../tree/sync';
import { Tree } from '../tree/tree';
import { MAIN_LIST, type ListId, type NodeId, type TreeNode } from '../tree/types';
import { downloadBackupName } from './download-backup';
import { createBrowserActions } from './browser-actions';
import { gone, keepOneOpen } from './browser-io';
import { treeStartDeps } from './browser-start';
import { createBrowserEvents } from './browser-events';
import { createPageTexts } from './page-texts';
import { Commit, treeFromStore } from './commit';
import { bringBackAfterCrash } from './crash-recovery';
import type { Timer } from './time-limit';
import { newState, type Background } from './context';
import { diagnosticsFile, inPrivateList } from './diagnostics-file';
import { privateScrubbedLog, windowLinks } from './log-context';
import { createListSync, type Device, type ListPlace, type ListSync } from './list-sync';
import { ListsController, type ListSettings } from './lists-controller';
import { createPrivateWindowsController } from './private-windows-controller';
import { matchSession } from './session-start';
import { UNDO_SESSION_KEY } from './undo-session';
import type { NetworkPlace } from './test-places';
import { createUnseenNotices } from './unseen-notices';
import { createTitleRun } from './title-run';
import { createTitleTabs } from './title-tabs';
import { createViewMessages } from './view-messages';
import { createLinkMenu, type MenuItem } from './link-menu';
import { deviceId, placeId } from '../tree/test-tree';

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
    for (const name of ['set', 'remove', 'clear'] as const) {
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
  /** Does not answer: every read fails. */
  failing = false;
  override async list(path: string) {
    if (this.failing) throw new Error('503');
    return super.list(path);
  }
  override async get(path: string) {
    if (this.failing) throw new Error('503');
    return super.get(path);
  }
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
  return { id: placeId('folder'), store, log: new FileLog(store) };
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
  /** Lists that arrived later, for the quiet note; none at first. */
  arrived?: ListId[];
  /** The sync's state as stored: a device set up before has read the places (`lastFetch`). */
  syncStatus?: unknown;
  session: Record<string, unknown>;
  browserModel: FakeWindows;
  /** The tabs open to get titles, as the device keeps them (`title-tabs.ts`). */
  titleTabs: { now: TitleTabRecord[] };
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
    titleTabs: { now: [] },
    started: false,
  };
}

/** The browser as the events describe it: windows with their tabs. */
export class FakeWindows {
  readonly windows = new Map<number, BrowserWindow>();

  open(id: number, incognito: boolean): void {
    this.windows.set(id, { id, incognito, tabs: [] });
  }

  /** A tab at the end of a window; its title says its address, unless one is given. */
  addTab(
    windowId: number,
    id: number,
    url: string,
    details: { title?: string; favIconUrl?: string } = {},
  ): Tab {
    const window = this.windows.get(windowId)!;
    window.tabs.push({
      id,
      windowId,
      url,
      title: details.title ?? `Title of ${url}`,
      ...(details.favIconUrl !== undefined ? { favIconUrl: details.favIconUrl } : {}),
      pinned: false,
      active: window.tabs.length === 0,
    });
    return this.tab(id)!;
  }

  removeTab(id: number): void {
    for (const window of this.windows.values()) {
      window.tabs = window.tabs.filter((tab) => tab.id !== id);
      // A tab group goes with its last tab.
      window.groups = window.groups?.filter((g) => window.tabs.some((tab) => tab.groupId === g.id));
    }
  }

  /**
   * Refuses a new window for a tab as Chrome does: by `incognito` alone, whatever window the
   * tab is in.
   */
  checkNewWindow({ tabId, incognito = false }: { tabId?: number; incognito?: boolean } = {}): void {
    if (tabId === undefined) return;
    const tab = this.tab(tabId);
    if (!tab) throw new Error(`No tab with id: ${tabId}.`);
    if (tab.incognito !== incognito) {
      throw new Error('Tabs can only be moved between windows in the same profile.');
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
        ...(tab.favIconUrl !== undefined ? { favIconUrl: tab.favIconUrl } : {}),
        pinned: tab.pinned,
        active: tab.active,
        highlighted: false,
        incognito: window.incognito === true,
        discarded: false,
        autoDiscardable: true,
        frozen: false,
        groupId: tab.groupId ?? -1,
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
  places = place ? [place] : [],
  device = { id: deviceId('dev-test'), name: 'Test', browser: 'Chrome', app: '' },
  backupIntervalMs = 0,
  hasBoundsEvent = true,
  unpinsBeforeClose = true,
  timer,
  flushLog,
  showTreeWindow = () => Promise.resolve(),
  newSession = false,
  marksFollowFront = false,
}: {
  /** Labs "the reading mark follows the tab in front"; off by default. */
  marksFollowFront?: boolean;
  /** With `persisted` started before: the browser started anew, not only the background. */
  newSession?: boolean;
  /** Writes the diagnostic log at once; none by default. */
  flushLog?: () => Promise<void>;
  /** Brings up the tree window; at once by default. */
  showTreeWindow?: () => Promise<unknown>;
  /** The timer for time limits on browser calls; without it, the real one. */
  timer?: Timer;
  onError?: (error: unknown) => void;
  lists?: ListInfo[];
  /** What the session storage holds at the start (it may come late, as after waking). */
  stored?: Promise<Record<string, unknown>>;
  persisted?: Persisted;
  place?: ListPlace;
  /** Several storage locations at once; `place` alone by default. */
  places?: ListPlace[];
  device?: Device;
  /** Every change makes a backup by default: every change is a chance to leak. */
  backupIntervalMs?: number;
  /** False as in Firefox: a window's place is read when the focus leaves it. */
  hasBoundsEvent?: boolean;
  /** False as in Firefox: no unpin before a pinned tab closes. */
  unpinsBeforeClose?: boolean;
} = {}) {
  run++;
  watchOutward();
  outward().length = 0;
  const store = await TreeStore.open(`test-background-${kept?.name ?? run}`);
  const browserModel = kept?.browserModel ?? new FakeWindows();
  const logged: { kind: string; data?: Record<string, unknown> }[] = [];
  const pageTexts: { tabId: number; url: string | undefined }[] = [];
  const downloads: BackupData[] = [];
  const session: Record<string, unknown>[] = [];
  const views: ToViewMessage[] = [];
  const state = newState({ moveIntoSaved: 'open-moved', openWarning: 0 });
  const values: Omit<Persisted, 'name' | 'session' | 'browserModel' | 'titleTabs' | 'started'> =
    kept ?? {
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
    editCollapsed: () => Promise.resolve(),
    rekeyed: () => Promise.resolve(values.rekeyed),
    editRekeyed: (change) => {
      const next = change(values.rekeyed);
      // As the storage: a value given back unchanged is not written.
      return next === values.rekeyed ? Promise.resolve() : write('rekeyed', next);
    },
    archiveSize: () => Promise.resolve(50),
    editArrived: (change) => {
      const now = values.arrived ?? [];
      const next = change(now);
      // As the storage: a value given back unchanged is not written.
      return next === now ? Promise.resolve() : write('arrived', next);
    },
    syncStatus: () => Promise.resolve(values.syncStatus),
  };
  const keepInSession = (items: Record<string, unknown>) => {
    countWrite();
    session.push(items);
    if (kept) Object.assign(kept.session, items);
    return Promise.resolve();
  };
  // As the tracker writes the log: private ids taken out.
  const privateWindowsRef: { current?: { isPrivate: (windowId: number) => boolean } } = {};
  const log = privateScrubbedLog(
    {
      tree: () => (state.sync as TreeSync | undefined)?.tree,
      held: (tree, id) => commit.privateFilter.isHeld(tree, id),
      privateWindows: () => privateWindowsRef.current,
    },
    (kind, data) => logged.push({ kind, data }),
  );
  const commit: Commit = new Commit({
    store: () => state.store,
    sync: () => state.sync,
    broadcast: (message) => views.push(message),
    acted: (area) => views.push({ type: 'acted', area }),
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
    beforeSave: () => listsCtl.leaveOtherKind(),
    backupIntervalMs: () => backupIntervalMs,
    keepInSession: (nodes) => keepInSession({ privateList: nodes }),
    keepUndo: (steps) => keepInSession({ [UNDO_SESSION_KEY]: steps }),
    onError:
      onError ??
      ((error) => {
        throw error;
      }),
  });
  let listSync: ListSync | undefined;
  /** What a round asked for at once does; none by default. */
  const syncNow: { run?: () => Promise<void> } = {};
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
          records: {
            forget: (id) => (listSync ?? recordStore(namespace)).forget(id),
            ids: () => recordStore(namespace).ids(),
            load: (id) => (listSync ?? recordStore(namespace)).load(id),
            agreed: (id) => recordStore(namespace).agreed(id),
          },
        }
      : {}),
    joins: () => listSync,
    syncNow: () => syncNow.run?.(),
    closeWindow: (windowId) => gone(browser.windows.remove(windowId)),
    beforeClosing: keepOneOpen,
    readWindow: (windowId) => bg.read.window(windowId),
    notify: (message) => bg.notify(message),
    isPrivateWindow: (windowId) => privateWindowsRef.current?.isPrivate(windowId) ?? false,
    // As in the tracker; `actions` are made below, from `bg`, and only called later.
    saveAndClose: (nodeId) => actions.saveAndClose(nodeId),
  });
  /** The windows "Save all and quit" saved. */
  const savedAtQuit: NodeId[] = [];
  /** Whether a view that shows notices is open, and what came up in the Tab-Bat window if not. */
  const noticeView = { open: true };
  const broughtUp: string[] = [];
  const waiting: string[] = [];
  const unseenNotices = createUnseenNotices({
    seen: () => noticeView.open,
    show: (unseen, failed) =>
      (failed ? broughtUp : waiting).push(...unseen.map((one) => one.message)),
  });
  /** The tabs opened to get titles, as kept on the device. */
  const titleRecords: { now: TitleTabRecord[] } = kept ? kept.titleTabs : { now: [] };
  const titleTabs = createTitleTabs(
    { state, log },
    {
      records: {
        get: () => Promise.resolve(titleRecords.now),
        set: (records) => {
          countWrite();
          titleRecords.now = records;
          return Promise.resolve();
        },
      },
      // Named further down; used only once the background runs.
      session: {
        get: (key) => sessionStore.get(key),
        set: (items) => sessionStore.set(items),
      },
      asUsual: {
        created: (tab, from) => events.tabCreated(tab, from),
        windowCreated: (window) => events.windowCreated(window),
        activated: (info) => events.tabActivated(info),
        read: (windowId) =>
          commit.enqueue(async () => {
            await actions.syncWindowById(windowId);
            return actions.adoptedStep();
          }),
      },
    },
  );
  const bg: Background = {
    state,
    commit,
    lists: listsCtl,
    endTitles: () => titles.end(),
    read: titleTabs.reader({
      window: (id) => Promise.resolve(structuredClone(browserModel.windows.get(id))),
      allWindows: () => Promise.resolve(structuredClone([...browserModel.windows.values()])),
    }),
    log,
    notify: (message, options) => {
      views.push({ type: 'notice', message });
      unseenNotices.said({ type: 'notice', message }, options?.outcome);
    },
    broadcast: (message) => views.push(message),
    toTreeWindow: (message) => views.push(message),
    toPanel: (_windowId, message) => views.push(message),
    showTreeWindow,
    // The lists read only here (no sync in tests).
    allRemotes: () => listsCtl.passiveRemotes(),
    windowLinks: () => windowLinks(state.sync.tree),
    ...(timer ? { timer } : {}),
    ...(flushLog ? { flushLog } : {}),
    dropPrivateTexts: () => pageReader.dropPrivate(),
    keepSavedAtQuit: (ids) => {
      savedAtQuit.splice(0, Infinity, ...ids);
      return Promise.resolve();
    },
  };
  const actions = createBrowserActions(bg);
  const holding = {
    marksFollowFront: () => marksFollowFront,
    onHeldBack: (windowId: number) => actions.lookAgainAt(windowId),
    onClosing: (windowId: number) => actions.lookWhetherClosed(windowId),
    onReopenedClosing: (nodeId: string, windowId: number) =>
      actions.finishBroughtBack(nodeId, windowId),
    onDecided: (windowId: number) => events.windowDecided(windowId),
    reopened: state.reopened,
  };
  const fromSession = kept ? Promise.resolve(kept.session) : stored;
  const sessionStore = {
    get: (key: string) =>
      fromSession.then((all) => (Object.hasOwn(all, key) ? { [key]: all[key] } : {})),
    set: keepInSession,
  };
  const privateWindows = createPrivateWindowsController(bg, actions, sessionStore, (id) =>
    titleTabs.hasWindow(id),
  );
  privateWindowsRef.current = privateWindows;
  // The page search as the tracker wires it, switched on; `pageTexts` notes every page
  // whose text would be asked of the browser. Nothing is stored: the browser gives none.
  const pageReader = createPageTexts({
    on: () => true,
    nodes: () => state.sync.tree.all(),
    tabNode: (tabId) => state.sync.nodeOfSettledTab(tabId),
    isPrivate: (node) => inPrivateList(state.sync.tree.map, (id) => listsCtl.keptPrivate(id))(node),
    extract: (tabId) => {
      pageTexts.push({ tabId, url: browserModel.tab(tabId)?.url });
      return Promise.resolve(undefined);
    },
  });
  const events = createBrowserEvents(bg, {
    titleTabs,
    actions,
    privateWindows,
    readPageText: (tabId, url) => pageReader.read(tabId, url),
    treeWindowId: () => Promise.resolve(null),
    hasBoundsEvent,
    unpinsBeforeClose,
    noWindow: -1,
    session: sessionStore,
    marksFollowFront: () => marksFollowFront,
  });
  /** The diagnostic file, as the tracker makes it: private lists left out too. */
  const diagnostics = () =>
    diagnosticsFile(
      logged.map((entry, i) => ({ t: i, ...entry })),
      state.sync.tree.all(),
      commit,
      {
        version: '0.0.0',
        userAgent: 'test',
        now: 0,
        leftOut: inPrivateList(state.sync.tree.map, (id) => listsCtl.keptPrivate(id)),
      },
    );
  /**
   * "Add link to" in the browser's menu, with the menu as a map of its entries, the targets
   * used last in memory, and the small windows it opened by their tokens.
   */
  const linkMenuItems = new Map<string, MenuItem>();
  const linkWindows: string[] = [];
  /** The small windows the background closed, and what a test looks at as one closes. */
  const linkWindowsClosed: string[] = [];
  const whenLinkWindowCloses = { run: (): void => undefined };
  let linkTargetsUsed: unknown = [];
  const links = createLinkMenu(bg, actions, {
    menus: {
      create: (item) => {
        if (linkMenuItems.has(item.id)) throw new Error(`menu entry ${item.id} twice`);
        linkMenuItems.set(item.id, item);
        return Promise.resolve();
      },
      remove: (id) => {
        const gone = [id];
        for (let i = 0; i < gone.length; i++) {
          for (const [other, item] of linkMenuItems) {
            if (item.parentId === gone[i]) gone.push(other);
          }
        }
        for (const other of gone) linkMenuItems.delete(other);
        return Promise.resolve();
      },
    },
    ampersands: false,
    on: () => Promise.resolve(true),
    recentCount: () => Promise.resolve(3),
    used: {
      getValue: () => Promise.resolve(linkTargetsUsed),
      setValue: (value) => {
        countWrite();
        linkTargetsUsed = value;
        return Promise.resolve();
      },
    },
    windowIncognito: (windowId) => {
      const window = browserModel.windows.get(windowId);
      return window
        ? Promise.resolve(window.incognito === true)
        : Promise.reject(new Error('gone'));
    },
    noWindow: -1,
    openWindow: (token) => {
      linkWindows.push(token);
      return Promise.resolve();
    },
    closeSmallWindow: (_port, token) => {
      linkWindowsClosed.push(token);
      whenLinkWindowCloses.run();
    },
    showingNotices: (work) => unseenNotices.during(work),
    delayMs: 0,
  });
  /** How the pages for titles open (Labs), and whether Tab-Bat may use private windows. */
  const titleWay = { parallel: false, privateWindow: false, privateAllowed: true };
  const titles = createTitleRun(bg, {
    actions,
    tabs: titleTabs,
    treeWindowId: () => Promise.resolve(null),
    way: () => titleWay,
    privateAllowed: () => Promise.resolve(titleWay.privateAllowed),
  });
  const viewMessages = createViewMessages(bg, {
    titles,
    actions,
    privateWindows,
    diagnosticsFile: diagnostics,
    links,
  });
  /** What a tree view's port got, as the tracker passes it to the handlers. */
  let viewGone = false;
  const port = {
    name: 'tree-view',
    postMessage: (message: ToViewMessage) => {
      // As the browser says it of a port whose page is gone.
      if (viewGone) throw new Error('Attempting to use a disconnected port object');
      views.push(message);
    },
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
  const storedNodes = await store.loadNodes();
  const { lost: listsLost } = await listsCtl.load(storedNodes);
  if (kept?.started) {
    // Woken again: the tree as stored, the private list from the session, the browser's
    // windows matched, a window it was opening finished, the lists as wanted.
    const { tree, privateNodes } = treeFromStore(
      storedNodes,
      kept.session.privateList as TreeNode[] | undefined,
    );
    state.sync = new TreeSync(tree, { ...listsCtl.treeOptions(), ...holding });
    commit.holdPrivate(privateNodes);
    commit.enqueue(async () => {
      commit.lastBackupAt = await store.latestBackupTime();
      await titleTabs.atStart(() => Promise.resolve(true));
      void privateWindows.forgetHidden();
      const { windows, linkedBefore } = await matchSession({
        commit,
        sync: state.sync,
        sessionSeen: { get: () => Promise.resolve(!newSession), set: () => Promise.resolve() },
        allWindows: () => bg.read.allWindows(),
        bringBack: () => bringBackAfterCrash({ commit, lists: listsCtl, sync: state.sync, log }),
        takeSavedAtQuit: () => Promise.resolve([]),
        log,
        backupFailed: () => undefined,
        matchFailed: () => undefined,
      });
      listsCtl.leaveOtherKind();
      commit.restoreSteps(kept.session[UNDO_SESSION_KEY], (id) => listsCtl.usableForUndo(id));
      await actions.resumeOpening(windows.map((w) => w.id).filter((id) => !linkedBefore.has(id)));
      await listsCtl.applyListStatus();
    });
    await settle();
  } else {
    state.sync = new TreeSync(Tree.empty(), { ...listsCtl.treeOptions(), ...holding });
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
      deletedHere: (id) => listsCtl.deletedHere(id),
      deletionDone: (id) => listsCtl.deletionDone(id),
      deletionAt: (id) => listsCtl.deletionAt(id),
      deletionGoesOut: (id, at) => listsCtl.deletionGoesOut(id, at),
      agreed: {
        of: (id) => commit.agreedOf(id),
        set: (id, count) => commit.agree(id, count),
      },
      copiesHere: (id) => commit.copiesHere(id),
      deleteHere: (id) => commit.inQueueAsync(() => listsCtl.deleteList(id, { replaceLast: true })),
      rekeyed: () => listsCtl.rekeyedForRound(),
      rekeyDone: (id) => listsCtl.rekeyDone(id),
      keyChanges: (id) => listsCtl.keyChangeCount(id),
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
    if (message.type !== 'ping') {
      log('view', describeMessage(message as unknown as Record<string, unknown>));
    }
    commit.enqueue(async () =>
      (await viewMessages.askBeforeOpening(message, port))
        ? undefined
        : viewMessages.handleViewMessage(message, port),
    );
    await settle();
  };
  /** A sync round in the place, then what it queued. */
  const round = async () => {
    if (!listSync || !place) throw new Error('no place to sync with');
    await listSync.round(
      places,
      undefined,
      device,
      places.map((p) => p.id),
    );
    await settle();
  };
  return {
    store,
    browserModel,
    logged,
    /** Writes to the diagnostic log, as the background's parts do. */
    log,
    pageTexts,
    downloads,
    savedAtQuit,
    session,
    views,
    state,
    commit,
    lists: listsCtl,
    /** What reads the browser's windows, to let a read fail. */
    read: bg.read,
    syncNow,
    get listSync() {
      return listSync;
    },
    events,
    actions,
    privateWindows,
    viewMessages,
    fromView,
    /** The view's port, as the background knows it. */
    port,
    /** The view that asks closes: posting to its port throws from now on. */
    viewGone: () => {
      viewGone = true;
    },
    /** The browser start's steps on the tree, wired as the tracker wires them. */
    startDeps: treeStartDeps(bg, actions),
    /** "Add link to": the handler, the menu's entries and the small windows it opened. */
    links,
    linkMenuItems,
    linkWindows,
    linkWindowsClosed,
    whenLinkWindowCloses,
    noticeView,
    broughtUp,
    /** A notice, as the parts of the background say it. */
    said: bg.notify,
    /** Notices kept for the next time the Tab-Bat window opens. */
    noticesWaiting: waiting,
    linkTargetsUsed: () => linkTargetsUsed,
    /** Getting titles: the run, its tabs, and what the device keeps of them. */
    titles,
    titleTabs,
    titleRecords,
    titleWay,
    settle,
    round,
    /** How many lists the start found by their entries only. */
    listsLost,
    /** The storage location its lists sync with, if any. */
    place,
    /** The diagnostic file as it would be saved now. */
    diagnostics,
    /** The databases' namespace of the lists' records and keys, with `persisted`. */
    namespace,
  };
}

export type TestBackground = Awaited<ReturnType<typeof testBackground>>;

const OUTWARD = Symbol.for('tab-bat.test-background.outward');
const WATCHED = Symbol.for('tab-bat.test-background.watched');

/**
 * What left the background on its own since the last background started: every line on the
 * console and every network request (favicons among them). Kept on the global object, so
 * that a module loaded again for another test file writes into the same list.
 */
function outward(): string[] {
  const holder = globalThis as { [OUTWARD]?: string[] };
  return (holder[OUTWARD] ??= []);
}

function asText(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}\n${value.stack ?? ''}`;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    // ignore: not serializable (a cycle): its own text is what a console would show.
    return String(value);
  }
}

/** Notes the console and `fetch` in `outward`, passing everything on. Once per process. */
function watchOutward(): void {
  const holder = globalThis as { [WATCHED]?: boolean };
  if (holder[WATCHED]) return;
  holder[WATCHED] = true;
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    const original = console[name].bind(console);
    console[name] = (...args: unknown[]) => {
      outward().push(`console.${name}: ${args.map(asText).join(' ')}`);
      original(...args);
    };
  }
  const fetch = globalThis.fetch?.bind(globalThis);
  if (fetch) {
    globalThis.fetch = (input, init) => {
      outward().push(`fetch: ${input instanceof Request ? input.url : String(input)}`);
      return fetch(input, init);
    };
  }
}

/**
 * A file of a storage location as anyone with access reads it: one in a box that is not
 * sealed (no key in use) unpacked, as far as it goes; a sealed one as it is.
 */
async function unpacked(text: string): Promise<string> {
  let box: unknown;
  try {
    box = JSON.parse(text);
  } catch {
    // ignore: not JSON: read as it is.
    return text;
  }
  if (!box || typeof box !== 'object') return text;
  const { d, iv } = box as { d?: unknown; iv?: unknown };
  if (typeof d !== 'string' || iv !== undefined) return text;
  const inner = await gunzipText(fromBase64(d));
  return `${text}\n${await unpacked(inner)}`;
}

function numbersIn(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (value === null || typeof value !== 'object') return [];
  return Object.values(value).flatMap(numbersIn);
}

/** Every key of the objects in a value, at any depth. */
function keysIn(value: unknown): string[] {
  if (value === null || typeof value !== 'object') return [];
  const inner = Object.values(value).flatMap(keysIn);
  return Array.isArray(value) ? inner : [...Object.keys(value), ...inner];
}

/** What else identifies private entries: their node ids, and their windows' and tabs' ids. */
export interface PrivateIds {
  nodes?: readonly NodeId[];
  numbers?: readonly number[];
}

/**
 * Every sink, checked for a private secret (put it into addresses), for the private entries'
 * ids and for `title`, a second secret put into titles: a notice may name an entry by its
 * title (decision 0002), so that one is looked for everywhere but in notices. Sync rounds run
 * first if the background has a storage location. `keptIn`: the stored private list the secret belongs
 * to; it may be in this device's own stores of that list in the clear (its database rows,
 * parked entries and page texts, decision 0011), and nowhere else either.
 *
 * Sinks: the database and the parked lists, the stored backups, the download folder
 * (contents and file names), the export, the diagnostic log and file, the page texts, the
 * session storage beyond the private list's own key, `storage.*`, the storage location (for
 * one over the network, see `test-places.ts`, every request as sent and the server's events
 * too), notices, the console and network requests.
 */
export async function expectNoSink(
  t: TestBackground,
  secret: string,
  { keptIn, ids = {}, title }: { keptIn?: ListId; ids?: PrivateIds; title?: string } = {},
): Promise<void> {
  // Two rounds: a device's first one may only give its first list an id of its own.
  if (t.place) {
    await t.round();
    await t.round();
  }
  const reached: string[] = [];
  const nodeIds = [...(ids.nodes ?? [])];
  const numbers = new Set(ids.numbers ?? []);
  /** Where in a value the secret or an id is, with a little around it; empty if nowhere. */
  const inTitles = title === undefined ? [] : [title];
  const hit = (value: unknown, titles = inTitles) => {
    const text = typeof value === 'string' ? value : asText(value);
    const at = [secret, ...titles, ...nodeIds.map((id) => `"${id}"`)]
      .map((needle) => text.indexOf(needle))
      .find((index) => index >= 0);
    return at === undefined ? '' : text.slice(Math.max(0, at - 40), at + 60);
  };
  const holds = (value: unknown) => hit(value) !== '';
  const check = (where: string, value: unknown, titles = inTitles) => {
    const found = hit(value, titles);
    if (found) reached.push(`${where} (…${found}…)`);
  };
  const mayKeep = (listId: ListId) => keptIn !== undefined && listId === keptIn;

  // This device's own stores: only the rows of the list the secret belongs to.
  const stored = await t.store.loadNodes();
  const map = new Map(stored.map((node) => [node.id, node]));
  for (const node of stored) {
    if (node.type === 'root') {
      if (keptIn === undefined && node.children.some((id) => nodeIds.includes(id))) {
        reached.push('database: root');
      }
    } else if (holds(node) && !mayKeep(listOf(map, node.id))) {
      reached.push(`database: ${node.id}`);
    }
  }
  for (const list of await t.store.loadParked()) {
    if (!mayKeep(list.listId)) check(`parked list ${list.listId}`, list);
  }
  for (const page of t.pageTexts) {
    check(`page text of tab ${page.tabId}`, page.url ?? '');
  }

  // What leaves this device's own stores, or outlives its lists.
  for (const info of await t.store.listBackups()) {
    check(`backup ${info.id}`, await t.store.getBackup(info.id));
  }
  for (const data of t.downloads) {
    check('download folder', data);
    check('download file name', downloadBackupName(data.createdAt));
  }
  check('export', await t.lists.backupData());
  check('diagnostic file', t.diagnostics());
  for (const view of t.views) {
    if (view.type === 'diagnostics') check('diagnostic file sent', view.data);
    if (view.type === 'notice') check(`notice "${view.message}"`, view.message, []);
  }
  for (const entry of t.logged) {
    check(`log ${entry.kind}`, entry);
    if (numbersIn(entry.data).some((n) => numbers.has(n))) reached.push(`log ${entry.kind}: id`);
    // An id goes into the log as a value, where `scrubPrivate` sees it, never as a key.
    const keyed = keysIn(entry.data).filter(
      (key) => nodeIds.includes(key) || t.state.sync.tree.get(key) !== undefined,
    );
    if (keyed.length > 0) reached.push(`log ${entry.kind}: id as key`);
  }
  // The session's memory may name private windows and entries by id, for when the background
  // wakes; their content only in the private list's own key.
  const session = [...t.session, await fakeBrowser.storage.session.get()];
  for (const items of session) {
    for (const [key, value] of Object.entries(items)) {
      if (key === 'privateList') continue;
      const text = asText(value);
      if ([secret, ...inTitles].some((s) => text.includes(s))) reached.push(`session ${key}`);
    }
  }
  for (const [name, area] of Object.entries({
    local: fakeBrowser.storage.local,
    sync: fakeBrowser.storage.sync,
  })) {
    for (const [key, value] of Object.entries(await area.get())) {
      check(`storage.${name} ${key}`, value);
    }
  }
  if (t.place?.store instanceof MemoryStore) {
    for (const [path, text] of t.place.store.files) {
      check(`place ${path}`, `${path} ${await unpacked(text)}`);
    }
  }
  // A place over the network: every request as it left, and what the place keeps.
  const network = t.place as Partial<NetworkPlace> | undefined;
  for (const request of network?.sent ?? []) {
    const { method, url, headers, body } = request;
    check(
      `sent ${method} ${new URL(url).pathname}`,
      `${method} ${url} ${JSON.stringify(headers)} ${await unpacked(body)}`,
    );
  }
  for (const [path, text] of network?.files?.files ?? []) {
    check(`place ${path}`, `${path} ${await unpacked(text)}`);
  }
  for (const event of network?.events ?? []) {
    check(`event of room ${event.room}`, await unpacked(event.data));
  }
  for (const line of outward()) check(line.slice(0, line.indexOf(':')), line);
  // The browser's own menu on links, as the tree is now, and the targets used last there.
  await t.links.build();
  for (const item of t.linkMenuItems.values()) check(`link menu ${item.id}`, item);
  check('link targets used', t.linkTargetsUsed());
  check('tabs open to get titles', t.titleRecords.now);
  expect(reached, `the secret reached ${reached.join(', ')}`).toEqual([]);
}
