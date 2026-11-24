import { browser, type Browser } from 'wxt/browser';
import { parseBackup, type BackupData } from '../backup';
import {
  DIAGNOSTICS_FORMAT,
  DiagnosticLog,
  scrubPrivate,
  cleanOldEntries,
  describeMessage,
  describeTree,
  type DiagnosticEntry,
  type DiagnosticsFile,
} from '../diagnostics';
import { t } from '../i18n';
import {
  TREE_VIEW_PORT,
  type FromViewMessage,
  type SettingsSyncMessage,
  type ToViewMessage,
} from '../messages';
import {
  clearPageTexts,
  extractPageText,
  PAGE_TEXT_MAX,
  PAGE_TEXT_ORIGINS,
  prunePageTexts,
  readablePage,
  savePageText,
} from '../page-text';
import { neededOrigins, originsToDrop } from '../permissions';
import { openElsewhere, type RoomMember } from '../shared/presence';
import {
  listDeletionAsksSetting,
  arrangeTabStripSetting,
  backupIntervalSetting,
  backupsKeptSetting,
  defaultListSetting,
  defaultPrivateListSetting,
  downloadBackupErrorSetting,
  downloadBackupKeepSetting,
  downloadBackupLastSetting,
  downloadBackupSetting,
  followActiveTabSetting,
  listsRekeyedSetting,
  listsSetting,
  listStatusSetting,
  machineIdSetting,
  moveIntoSavedSetting,
  newTabBelowSetting,
  OPEN_WARNING_DEFAULT,
  openWarningSetting,
  parseBackupsKept,
  parseOpenWarning,
  privateCloseSetting,
  quickListPopupSetting,
  searchPageTextSetting,
  serverSetting,
  syncSetting,
  syncTargets,
} from '../settings';
import { openSidePanel, SIDE_PANEL_QUERY } from '../side-panel';
import { TreeStore } from '../storage/db';
import { listOf, settleLists, topLevelIn } from '../tree/lists';
import { DEFAULT_ARCHIVE_SIZE, TreeSync } from '../tree/sync';
import { MAIN_LIST, PRIVATE_LIST, ROOT_ID, type TreeNode } from '../tree/types';
import {
  COMMANDS,
  getTreeWindowId,
  isTreePageUrl,
  QUICK_LIST_COMMAND,
  QUICK_LIST_PAGE,
  showTreeWindow,
  watchTreeWindowId,
} from '../tree-window';
import { createBrowserActions } from './browser-actions';
import { createBrowserEvents } from './browser-events';
import { browserWindows, ignoreGone } from './browser-io';
import { Commit, notice, treeFromStore } from './commit';
import { newState, WINDOW_CLOSE_GRACE_MS, type Background } from './context';
import { startOmnibox } from './omnibox';
import { fromOwnPage } from './own-sender';
import { ownOrigin } from '../placeholder';
import { downloadBackupDue, writeDownloadBackup } from './download-backup';
import type { ListActivity } from '../lists/usage';
import { createListSync, type ListSync } from './list-sync';
import { answer, isListsMessage, ListsController } from './lists-controller';
import { createPrivateWindowsController } from './private-windows-controller';
import { startSyncEngine, type RemoteTree } from './sync-engine';
import { createViewMessages } from './view-messages';

const browserSessionSeen = storage.defineItem<boolean>('session:browserSessionSeen', {
  fallback: false,
});

/** The diagnostic log, kept across restarts of the service worker and the browser. */
const diagnosticsItem = storage.defineItem<DiagnosticEntry[]>('local:diagnostics', {
  fallback: [],
});
const DIAGNOSTICS_SAVE_DELAY_MS = 1000;

/** Where the private list waits in the session's memory. */
const PRIVATE_SESSION_KEY = 'privateList';

/**
 * Follows the browser's windows and tabs, keeps the tree in storage up to date and
 * pushes every change to open tree views.
 *
 * The service worker can be stopped at any time. Each start loads the tree from storage
 * and reconciles it with the browser before any event is handled, and every event is
 * written to storage before the next one runs.
 *
 * This only wires things together: the queue is `Commit`, the lists are the
 * `ListsController`, and what happens on the browser's events and the views' requests is
 * in `browser-events`, `view-messages`, `browser-actions` and the private windows' part.
 */
export function startTracker(): void {
  const state = newState({
    moveIntoSaved: moveIntoSavedSetting.fallback,
    openWarning: OPEN_WARNING_DEFAULT,
  });
  // Registered in the worker's first run: an alarm may be what woke it. Until the
  // sync engine is there, its alarms wait.
  const earlyAlarms = new Set<string>();
  browser.alarms?.onAlarm.addListener((alarm) => {
    if (state.syncEngine) state.syncEngine.alarm(alarm.name);
    else earlyAlarms.add(alarm.name);
  });
  const views = new Set<Browser.runtime.Port>();
  // How often to back up and how many backups to keep, from the settings.
  let backupIntervalMs = 60 * 60 * 1000;
  let backupsKept = 20;
  // A value that is no number (from an older version) keeps the hour.
  const applyInterval = (minutes: number) =>
    (backupIntervalMs = (Number.isFinite(minutes) ? Math.max(1, minutes) : 60) * 60 * 1000);
  const applyKept = (count: number) => (backupsKept = parseBackupsKept(count) ?? 20);
  void backupIntervalSetting.getValue().then(applyInterval);
  void backupsKeptSetting.getValue().then(applyKept);
  backupIntervalSetting.watch(applyInterval);
  backupsKeptSetting.watch(applyKept);
  // From how many tabs opening at once the view asks first.
  const applyOpenWarning = (count: number) =>
    (state.openWarning = parseOpenWarning(count) ?? OPEN_WARNING_DEFAULT);
  void openWarningSetting.getValue().then(applyOpenWarning);
  openWarningSetting.watch(applyOpenWarning);
  const diagnostics = new DiagnosticLog();
  let diagnosticsTimer: ReturnType<typeof setTimeout> | undefined;
  const diagnosticsLoaded = diagnosticsItem
    .getValue()
    .then((entries) => diagnostics.load(cleanOldEntries(entries)))
    // Not readable: the next save starts it anew, and says so in it.
    .catch(() => diagnostics.add('diagnostics-unreadable'));

  /** Notes an event or action in the diagnostic log, saved a moment later. */
  function log(kind: string, data?: Record<string, unknown>): void {
    diagnostics.add(kind, scrubPrivate(data, isPrivateId));
    clearTimeout(diagnosticsTimer);
    diagnosticsTimer = setTimeout(() => {
      void diagnosticsLoaded.then(() => diagnosticsItem.setValue(diagnostics.all()));
    }, DIAGNOSTICS_SAVE_DELAY_MS);
  }

  /**
   * Whether a value in a log entry is the id of something private: a node of the
   * private list (or a never-stored one), or a browser window or tab of a private window.
   * Asked before the tree and the parts exist: nothing is private then.
   */
  function isPrivateId(value: string | number): boolean {
    const tree = state.sync?.tree;
    if (typeof value === 'string') {
      return (
        tree !== undefined &&
        tree.get(value) !== undefined &&
        commit.privateFilter.isHeld(tree, value)
      );
    }
    if (privateWindowsRef.current?.isPrivate(value)) return true;
    if (!tree) return false;
    for (const node of tree.all()) {
      if (node.type === 'tab' && node.chromeTabId === value)
        return commit.privateFilter.isHeld(tree, node.id);
      if (node.type === 'window' && node.chromeWindowId === value) {
        return commit.privateFilter.isHeld(tree, node.id);
      }
    }
    return false;
  }
  /** Set once the private windows' part exists; the log may be written before. */
  const privateWindowsRef: { current?: { isPrivate: (windowId: number) => boolean } } = {};

  /** Which browser window each open window node is linked to, for the log. */
  function windowLinks(): Record<string, number> {
    return Object.fromEntries(
      state.sync.tree
        .childrenOf(ROOT_ID)
        .flatMap((n) =>
          n.type === 'window' && n.chromeWindowId !== null && n.listId !== PRIVATE_LIST
            ? [[n.id, n.chromeWindowId]]
            : [],
        ),
    );
  }

  const commit = new Commit({
    store: () => state.store,
    sync: () => state.sync,
    broadcast,
    now: Date.now,
    log,
    backupData: sealedBackup,
    afterBackup,
    backupsKept: () => backupsKept,
    backupIntervalMs: () => backupIntervalMs,
    saved: () => state.syncEngine?.changed(),
    keepInSession: async (nodes) => {
      await browser.storage.session?.set({ [PRIVATE_SESSION_KEY]: nodes }).catch(() => undefined);
    },
  });
  const enqueue = commit.enqueue.bind(commit);

  /** Everything as a backup, private lists sealed with their keys. */
  function sealedBackup(): Promise<BackupData> {
    return listsCtl.backupData();
  }

  /** After each backup: into the download folder, and old page texts go. */
  async function afterBackup(data: BackupData): Promise<void> {
    await downloadBackup(data).catch(async (error: unknown) => {
      // Said, and tried again with the next backup.
      const message = error instanceof Error ? error.message : String(error);
      log('download-backup-error', { message });
      await downloadBackupErrorSetting.setValue(message);
      notify(t.background.downloadBackupFailed(message));
    });
    // Now and then, the text of pages no longer in the tree goes.
    if (pageTextOn) {
      const urls = new Set(
        [...state.sync.tree.all()].flatMap((node) => (node.type === 'tab' ? [node.url] : [])),
      );
      await prunePageTexts(urls).catch(() => 0);
    }
  }

  /** Into the download folder too, when switched on and due. */
  async function downloadBackup(data: BackupData): Promise<void> {
    const interval = await downloadBackupSetting.getValue();
    const last = (await downloadBackupLastSetting.getValue()) ?? undefined;
    if (!downloadBackupDue(interval, last, data.createdAt)) return;
    const allowed = await browser.permissions
      .contains({ permissions: ['downloads'] })
      .catch(() => false);
    if (!allowed || !browser.downloads) return;
    await writeDownloadBackup(data, await downloadBackupKeepSetting.getValue());
    await downloadBackupLastSetting.setValue(data.createdAt);
    await downloadBackupErrorSetting.setValue(null);
    log('download-backup', {});
  }

  function broadcast(message: ToViewMessage): void {
    for (const port of views) {
      try {
        port.postMessage(message);
      } catch {
        // A view closing right now: it gets everything anew when it connects again, and
        // the other views must still be told.
      }
    }
  }

  function notify(message: string, options?: { transient?: boolean }): void {
    broadcast(notice(message, options));
  }

  /**
   * Messages only the tree window acts on (not the quick list in the popup). If the tree
   * window is still opening, they wait until its page connects.
   */
  let forTreeWindow: ToViewMessage[] = [];

  /** The tree window's view; not the list in a side panel. */
  function isTreeView(port: Browser.runtime.Port): boolean {
    return isTreePageUrl(port.sender?.url) && !port.sender?.url?.includes(SIDE_PANEL_QUERY);
  }

  function toTreeWindow(message: ToViewMessage): void {
    const ports = [...views].filter(isTreeView);
    if (ports.length === 0) forTreeWindow.push(message);
    for (const port of ports) port.postMessage(message);
  }

  /** The devices using the places, once the sync runs. */
  let devicesOf: () => RoomMember[] = () => [];
  /** When each list was changed last, once the sync runs. */
  let listActivity: () => Promise<ListActivity[]> = async () => [];
  /** Joining private lists, once the sync runs. */
  let listJoins: ListSync | undefined;
  let removeDevice: (id: string) => Promise<void> = async () => undefined;

  /** The other computers (sync), the other rooms and the passive lists, read only. */
  function allRemotes(): RemoteTree[] {
    // Read-only lists from the places first; parked ones only where they are not there.
    const synced = state.syncEngine?.remotes() ?? [];
    const ids = new Set(synced.map((remote) => remote.machine.id));
    return [
      ...synced,
      ...listsCtl.passiveRemotes().filter((remote) => !ids.has(remote.machine.id)),
    ];
  }

  // --- Lists -----------------------------------------------------------------------

  const listsCtl = new ListsController({
    commit,
    sync: () => state.sync,
    store: () => state.store,
    log,
    changed: () => state.syncEngine?.changed(),
    remotesChanged: () => broadcast({ type: 'remotes', remotes: allRemotes() }),
    closeWindow: (windowId) => ignoreGone(browser.windows.remove(windowId)),
    saveAndClose: (nodeId) => actions.saveAndClose(nodeId),
    joins: () => listJoins,
    syncNow: () => void state.syncEngine?.now(),
  });
  void defaultPrivateListSetting.getValue().then((id) => (listsCtl.defaultPrivateList = id));
  defaultPrivateListSetting.watch((id) => (listsCtl.defaultPrivateList = id));
  listsSetting.watch((value) => listsCtl.listsChanged(value));
  listStatusSetting.watch((value) => listsCtl.statusChanged(value));
  defaultListSetting.watch((value) => (listsCtl.defaultList = value));

  // --- The parts --------------------------------------------------------------------------

  const bg: Background = {
    state,
    commit,
    lists: listsCtl,
    read: browserWindows,
    log,
    notify,
    broadcast,
    toTreeWindow,
    showTreeWindow,
    allRemotes,
    windowLinks,
  };
  const actions = createBrowserActions(bg);
  const privateWindows = createPrivateWindowsController(bg, actions);
  privateWindowsRef.current = privateWindows;
  const viewMessages = createViewMessages(bg, { actions, privateWindows, diagnosticsFile });
  // The search from the address bar.
  startOmnibox(bg, actions);
  const events = createBrowserEvents(bg, {
    actions,
    privateWindows,
    readPageText,
    treeWindowId: getTreeWindowId,
    hasBoundsEvent: Boolean(browser.windows.onBoundsChanged),
    noWindow: browser.windows.WINDOW_ID_NONE,
  });

  // --- The quick list and the shortcuts ---------------------------------------------------

  /**
   * The shortcut: shows the quick list, in the popup if so set and possible, else in the
   * tree window. An open quick list closes again: the popup always, the list in the tree
   * window only if that window is in front (else it only comes to the front).
   */
  function openQuickList(): void {
    const popups = [...views].filter((port) => port.sender?.url?.includes(QUICK_LIST_PAGE));
    if (popups.length > 0) {
      for (const port of popups)
        port.postMessage({ type: 'close-quick-list' } satisfies ToViewMessage);
      return;
    }
    const inTree = async () => {
      const treeId = await getTreeWindowId();
      const inFront =
        treeId !== null &&
        (await browser.windows.get(treeId).catch(() => undefined))?.focused === true;
      await showTreeWindow();
      toTreeWindow({ type: 'quick-list', toggle: inFront });
    };
    // Firefox opens the popup only right within the handler of the shortcut.
    if (quickListPopup) browser.action.openPopup().catch(() => void inTree());
    else void inTree();
  }

  let quickListPopup = false;
  const applyQuickListPopup = (popup: boolean) => {
    quickListPopup = popup;
    // With a popup, a click on the toolbar button opens it instead of the tree window.
    void browser.action.setPopup({ popup: popup ? QUICK_LIST_PAGE : '' });
  };
  void quickListPopupSetting.getValue().then(applyQuickListPopup);
  quickListPopupSetting.watch(applyQuickListPopup);
  browser.commands?.onCommand.addListener((command, tab) => {
    // The side panel may only open right on the key press, so before anything else.
    if (command === COMMANDS.sidePanel) {
      openSidePanel(tab?.windowId);
      return;
    }
    log('command', { command });
    if (command === QUICK_LIST_COMMAND) openQuickList();
    else if (command === COMMANDS.openTree) void showTreeWindow();
    else if (command === COMMANDS.saveCloseAll) {
      enqueue(async () => {
        // The tree window keeps the browser running once all other windows are closed.
        await showTreeWindow();
        return { label: t.background.allWindowsClosed, reopen: await actions.saveAndCloseAll() };
      });
    } else if (command === COMMANDS.saveCloseQuit) enqueue(() => actions.saveCloseQuit());
    else if (command === COMMANDS.saveCloseWindow) {
      enqueue(() => actions.saveCloseCurrent('window'));
    } else if (command === COMMANDS.saveCloseTab) enqueue(() => actions.saveCloseCurrent('tab'));
    else if (command === COMMANDS.closePrivate) void privateWindows.closePrivate();
    else if (command === COMMANDS.adoptPrivate) {
      enqueue(() => privateWindows.adoptPrivate(privateWindows.privateWindowsNow()));
    } else if (command === COMMANDS.newTabOther) {
      void (state.newTabBelow ? actions.newTabAtEnd() : actions.newTabBelowCurrent());
    }
  });

  // --- Settings the parts read ------------------------------------------------------------

  // Tab-Bat arranges the tab strip after the tree, if wished.
  void moveIntoSavedSetting.getValue().then((mode) => (state.moveIntoSaved = mode));
  moveIntoSavedSetting.watch((mode) => (state.moveIntoSaved = mode));
  void arrangeTabStripSetting.getValue().then((on) => (state.arrangeTabStrip = on));
  arrangeTabStripSetting.watch((on) => (state.arrangeTabStrip = on));
  void newTabBelowSetting.getValue().then((on) => (state.newTabBelow = on));
  newTabBelowSetting.watch((on) => (state.newTabBelow = on));
  /** A notice from the start, for the first view that opens. */
  let startNotice: string | undefined;

  // Open windows of a room follow what was done elsewhere.
  void followActiveTabSetting.getValue().then((on) => (state.mirrorActive = on));
  followActiveTabSetting.watch((on) => (state.mirrorActive = on));

  void browser.tabs.query({ active: true }).then((tabs) => {
    for (const tab of tabs) if (tab.id !== undefined) state.inFront.set(tab.windowId, tab.id);
  });

  firefoxTabMenu();
  /** Firefox lets extensions into the menu of the tab strip; Chrome does not. */
  function firefoxTabMenu() {
    const menus = (browser as unknown as { menus?: typeof browser.contextMenus }).menus;
    if (!menus) return;
    menus.remove('new-tab-below').catch(() => undefined);
    menus.create({ id: 'new-tab-below', title: t.contextMenu.newTabBelow, contexts: ['tab'] });
    menus.onClicked.addListener((info, tab) => {
      if (info.menuItemId === 'new-tab-below' && tab?.id !== undefined) {
        void actions.openTabBelow(tab.id);
      }
    });
  }

  // --- Page texts for the search ---------------------------------------------------

  // Only while switched on and allowed; never of private tabs.
  let pageTextOn = false;
  async function readPageText(tabId: number, url: string | undefined): Promise<void> {
    if (!pageTextOn || !readablePage(url)) return;
    const allowed = await browser.permissions
      .contains({ origins: PAGE_TEXT_ORIGINS })
      .catch(() => false);
    if (!allowed) return;
    const [result] = await browser.scripting
      .executeScript({ target: { tabId }, func: extractPageText, args: [PAGE_TEXT_MAX] })
      .catch(() => []);
    const text = result?.result;
    if (typeof text === 'string' && text) await savePageText(url!, text).catch(() => undefined);
  }
  async function readAllPageTexts(): Promise<void> {
    for (const tab of await browser.tabs.query({})) {
      if (!tab.incognito && tab.id !== undefined) await readPageText(tab.id, tab.url);
    }
  }
  void searchPageTextSetting.getValue().then((on) => {
    pageTextOn = on;
  });
  searchPageTextSetting.watch((on) => {
    pageTextOn = on;
    // Switched on: the open pages right away; switched off: what was read goes.
    void (on ? readAllPageTexts() : clearPageTexts().catch(() => undefined));
  });

  // --- Access ----------------------------------------------------------------------

  // Access nothing needs any more goes back: at the start everything granted that
  // is not needed; on a change only what was needed before and is not now (a sweep then
  // could take back the access a connection in the settings just got, before its address
  // is saved).
  async function neededNow(): Promise<string[]> {
    const sync = await syncSetting.getValue();
    const rooms = await serverSetting.getValue();
    return neededOrigins(
      syncTargets(sync).includes('webdav') ? sync.url : undefined,
      rooms.server && rooms.server.enabled !== false ? rooms.server.url : undefined,
      await searchPageTextSetting.getValue(),
    );
  }
  let neededBefore: string[] = [];
  async function dropUnneededAccess(sweep: boolean): Promise<void> {
    const needed = await neededNow();
    const granted = sweep
      ? ((await browser.permissions.getAll().catch(() => ({ origins: [] }))).origins ?? [])
      : neededBefore;
    neededBefore = needed;
    const fixed = browser.runtime.getManifest().host_permissions ?? [];
    for (const origin of originsToDrop(granted, needed, fixed)) {
      await browser.permissions.remove({ origins: [origin] }).catch(() => false);
    }
  }
  void dropUnneededAccess(true);
  syncSetting.watch(() => void dropUnneededAccess(false));
  serverSetting.watch(() => void dropUnneededAccess(false));
  searchPageTextSetting.watch(() => void dropUnneededAccess(false));

  // --- Private windows -------------------------------------------------------

  void privateCloseSetting.getValue().then((mode) => (state.privateClose = mode));
  privateCloseSetting.watch((mode) => (state.privateClose = mode));
  browser.windows.onCreated.addListener(events.windowCreated);
  void privateWindows.refreshPrivate();

  // --- The start --------------------------------------------------------------------------

  enqueue(async () => {
    let store: TreeStore;
    try {
      store = await TreeStore.open();
    } catch (error) {
      // Data of a newer Tab-Bat, or a database that does not open: said, and nothing else
      // runs on it.
      log('db-error', { message: error instanceof Error ? error.name : 'error' });
      startNotice = TreeStore.isNewer(error) ? t.background.dbNewer : t.background.dbFailed;
      throw error;
    }
    state.store = store;
    // The browser keeps the list even when space runs short (with unlimitedStorage).
    void navigator.storage?.persist?.().catch(() => false);
    await listsCtl.load();
    // The private list from the session's memory, after the background slept.
    const kept = ((await browser.storage.session
      ?.get(PRIVATE_SESSION_KEY)
      .catch(() => undefined)) ?? {})[PRIVATE_SESSION_KEY] as TreeNode[] | undefined;
    const { tree: loaded, privateNodes, healed } = treeFromStore(await store.loadNodes(), kept);
    if (healed > 0) {
      log('tree-healed', { nodes: healed });
      startNotice = t.background.treeHealed(healed);
    }
    const sync = new TreeSync(loaded, {
      archiveSize: DEFAULT_ARCHIVE_SIZE,
      ...listsCtl.treeOptions(),
    });
    state.sync = sync;
    commit.holdPrivate(privateNodes);
    // Older lists without list ids: everything is in the first list.
    if (settleLists(sync.tree, MAIN_LIST) > 0) log('lists-settled', {});
    // Session storage is empty after a browser start (and after an extension update).
    const newSession = !(await browserSessionSeen.getValue());
    commit.lastBackupAt = await store.latestBackupTime();
    // A browser start is when the most can go wrong, so keep the state from before it. A
    // failed backup is said, and does not stop the start.
    if (newSession) {
      await commit.backup().catch((error: unknown) => {
        log('backup-error', { message: error instanceof Error ? error.name : 'error' });
        startNotice = t.background.backupFailed(
          error instanceof Error ? error.message || error.name : String(error),
        );
      });
    }
    const windows = await browserWindows.allWindows();
    const linkedBefore = new Set(
      sync.tree
        .childrenOf(ROOT_ID)
        .flatMap((n) =>
          n.type === 'window' && n.chromeWindowId !== null ? [n.chromeWindowId] : [],
        ),
    );
    // Woken in the same session: the events that woke it come next and are taken as they
    // are; links they do not settle go a moment later.
    sync.reconcile(windows, { newSession, waking: !newSession });
    if (!newSession) {
      // A saved window it was opening when it stopped.
      await actions.resumeOpening(windows.map((w) => w.id).filter((id) => !linkedBefore.has(id)));
      setTimeout(
        () =>
          enqueue(async () => {
            sync.dropStaleLinks(await browserWindows.allWindows());
          }),
        WINDOW_CLOSE_GRACE_MS * 2,
      );
    }
    // This session counts as seen only once the matching is saved: the next task runs after
    // this one's changes are written. Until then a restart matches anew, by address.
    // A failed save keeps it unseen until a later save works.
    if (newSession) enqueue(() => commit.whenSaved(() => browserSessionSeen.setValue(true)));
    log('start', {
      newSession,
      browserWindows: windows
        .filter((w) => !w.incognito)
        .map((w) => ({ id: w.id, tabs: w.tabs.map((t) => t.id) })),
      links: windowLinks(),
    });
    // Lists loaded or not as this computer wants them.
    await listsCtl.applyListStatus();
    // The lists in the places; rooms are gone, the server is one of the places.
    const listSync = createListSync({
      inQueue: (step) => commit.inQueue(step),
      follow: (applied) => {
        actions.mirrorRoom(applied.mirror);
        // Deleted elsewhere: closed here as well.
        for (const id of applied.close.windows) {
          void browser.windows.remove(id).catch(() => undefined);
        }
        if (applied.close.tabs.length > 0) {
          for (const id of applied.close.tabs) state.quietTabs.add(id);
          void browser.tabs.remove(applied.close.tabs).catch(() => undefined);
        }
      },
      lists: () => listsCtl.lists,
      setLists: (value) => listsCtl.setLists(value),
      statusOf: (id) => listsCtl.statusOf(id),
      setStatus: (id, value) => listsCtl.setStatus(id, value),
      deleteHere: (id) => commit.inQueueAsync(() => listsCtl.deleteList(id, { replaceLast: true })),
      rekeyed: () => listsRekeyedSetting.getValue(),
      rekeyDone: (id) => listsCtl.rekeyDone(id),
      renameList: (from, to, name) =>
        commit.inQueueAsync(() => listsCtl.renameList(from, to, name)),
      log,
      // Windows open on other devices: "open on …" and the hint when opening.
      onJoinRequest: (name, listId) =>
        notify(t.background.listJoinRequest(name, listsCtl.listName(listId))),
      // Deleting safely: a list with open windows here is in use.
      hasOpen: (id) => topLevelIn(state.sync.tree.map, id).some((w) => state.sync.tree.hasOpen(w)),
      onDeletionAsks: (asks) => {
        void listDeletionAsksSetting.getValue().then(async (before) => {
          if (JSON.stringify(before) === JSON.stringify(asks)) return;
          await listDeletionAsksSetting.setValue(asks);
          for (const ask of asks) {
            if (before.some((b) => b.listId === ask.listId)) continue;
            log('list-deletion-asked', { list: ask.listId });
            notify(t.background.listDeletionAsk(listsCtl.listName(ask.listId), ask.deletedBy));
          }
        });
      },
      onDeletedElsewhere: (name, by) => notify(t.background.listDeletedElsewhere(name, by)),
      onSharedId: () => {
        void machineIdSetting.setValue(crypto.randomUUID());
        log('sync-new-id', {});
        notify(t.background.syncSharedId);
      },
      onDevices: (devices) => {
        state.openOnOthers = openElsewhere(devices, Date.now());
        broadcast({ type: 'presence', open: Object.fromEntries(state.openOnOthers) });
      },
    });
    devicesOf = () => listSync.devices();
    listActivity = () => listSync.activity();
    listJoins = listSync;
    removeDevice = (id) => listSync.removeDevice(id);
    const syncEngine = startSyncEngine({
      backup: sealedBackup,
      lists: listSync,
      onRemotes: () => broadcast({ type: 'remotes', remotes: allRemotes() }),
      onNotice: (text) => notify(text),
      log,
    });
    state.syncEngine = syncEngine;
    for (const name of earlyAlarms) syncEngine.alarm(name);
    earlyAlarms.clear();
  });

  // --- The browser's events ---------------------------------------------------------------

  browser.tabs.onCreated.addListener(events.tabCreated);
  browser.tabs.onUpdated.addListener(events.tabUpdated);
  browser.tabs.onRemoved.addListener(events.tabRemoved);
  browser.tabs.onMoved.addListener(events.tabMoved);
  browser.tabs.onAttached.addListener(events.tabAttached);
  browser.tabs.onActivated.addListener(events.tabActivated);
  browser.windows.onFocusChanged.addListener(events.focusChanged);
  browser.tabs.onReplaced.addListener(events.tabReplaced);
  watchTreeWindowId(events.treeWindowKnown);
  browser.windows.onBoundsChanged?.addListener(events.boundsChanged);
  browser.tabGroups?.onCreated.addListener(events.groupChanged('group-created'));
  browser.tabGroups?.onUpdated.addListener(events.groupChanged('group-updated'));
  browser.tabGroups?.onMoved.addListener(events.groupChanged('group-moved'));
  browser.tabGroups?.onRemoved.addListener(events.groupChanged('group-removed'));
  browser.windows.onRemoved.addListener(events.windowRemoved);

  // --- The settings page and the views ----------------------------------------------------

  const ownPage = (sender: Browser.runtime.MessageSender | undefined) =>
    fromOwnPage(sender, browser.runtime.id, ownOrigin());

  // The settings page sends single requests instead of keeping a connection.
  browser.runtime.onMessage.addListener((message: FromViewMessage, sender) => {
    if (message?.type !== 'clear-all' || !ownPage(sender)) return;
    log('settings', { type: message.type });
    return new Promise<void>((resolve) => {
      enqueue(async () => {
        try {
          return await actions.clearAllStep();
        } finally {
          resolve();
        }
      });
    });
  });

  // The settings page asks for a sync round right now, and manages the other
  // computers in the target: it gets an answer to each request.
  browser.runtime.onMessage.addListener((message: SettingsSyncMessage, sender) => {
    if (!ownPage(sender)) return;
    // Needs the tree only, not the sync: after the start, in the queue.
    if (message?.type === 'export-all') {
      return answer(() => commit.inQueueAsync(() => sealedBackup()));
    }
    if (message?.type === 'import-unseal') {
      return answer(() =>
        actions.unsealForImport(parseBackup(JSON.stringify(message.data)), message.keys),
      );
    }
    if (!state.syncEngine) return;
    const engine = state.syncEngine;
    if (isListsMessage(message)) return listsCtl.handleMessage(message);
    switch (message?.type) {
      case 'devices':
        return answer(async () => devicesOf());
      case 'list-activity':
        return answer(() => listActivity());
      case 'devices-remove':
        return answer(() => removeDevice(message.id));
      case 'sync-now':
        void engine.now();
        return;
    }
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== TREE_VIEW_PORT || !ownPage(port.sender)) return;
    views.add(port);
    port.onDisconnect.addListener(() => views.delete(port));
    port.onMessage.addListener((message: FromViewMessage) => {
      // Receiving the message is all a ping is for.
      if (message.type === 'ping') return;
      log('view', describeMessage(message as unknown as Record<string, unknown>));
      enqueue(() =>
        viewMessages.askBeforeOpening(message, port)
          ? undefined
          : viewMessages.handleViewMessage(message, port),
      );
    });
    enqueue(async () => {
      // Not started (the database did not open): only what went wrong.
      if (!(state.sync as TreeSync | undefined)) {
        if (startNotice)
          port.postMessage({ type: 'notice', message: startNotice } satisfies ToViewMessage);
        return;
      }
      const snapshot: ToViewMessage = { type: 'snapshot', nodes: [...state.sync.tree.all()] };
      port.postMessage(snapshot);
      // Something to say from the start (a healed tree): to the first view.
      if (startNotice) {
        port.postMessage({ type: 'notice', message: startNotice } satisfies ToViewMessage);
        startNotice = undefined;
      }
      // A view that opens wants the others' trees fresh.
      state.syncEngine?.refresh();
      if (allRemotes().length > 0) {
        port.postMessage({ type: 'remotes', remotes: allRemotes() } satisfies ToViewMessage);
      }
      if (state.openOnOthers.size > 0) {
        port.postMessage({
          type: 'presence',
          open: Object.fromEntries(state.openOnOthers),
        } satisfies ToViewMessage);
      }
      port.postMessage(commit.undoState());
      const active = await actions.activeTab();
      state.reportedActiveTab = active.nodeId;
      port.postMessage({ type: 'active-tab', ...active } satisfies ToViewMessage);
      if (isTreeView(port)) {
        for (const waiting of forTreeWindow) port.postMessage(waiting);
        forTreeWindow = [];
      }
    });
  });

  /** The diagnostic log with the tree as it is now, ready to be saved as a file. */
  function diagnosticsFile(): DiagnosticsFile {
    return {
      format: DIAGNOSTICS_FORMAT,
      createdAt: Date.now(),
      version: browser.runtime.getManifest().version,
      userAgent: navigator.userAgent,
      entries: diagnostics.all(),
      // Nothing of private windows, not even their shape; private lists are left out too,
      // since a bug report goes to people who do not have their key.
      tree: describeTree(commit.storableNodes(state.sync.tree.all()), (node) =>
        listsCtl.keptPrivate(listOf(state.sync.tree.map, node.id)),
      ),
    };
  }
}
