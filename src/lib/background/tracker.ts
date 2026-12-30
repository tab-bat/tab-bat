import { browser, type Browser } from 'wxt/browser';
import { parseBackup, type BackupData } from '../backup';
import {
  DiagnosticLog,
  cleanOldEntries,
  describeMessage,
  describeStartWindows,
  errorForLog,
  type DiagnosticEntry,
  type DiagnosticsFile,
} from '../diagnostics';
import { t } from '../i18n';
import {
  answeredWithDone,
  TREE_VIEW_PORT,
  type DevMenuMessage,
  type FromViewMessage,
  type SentByView,
  type SettingsSyncMessage,
  type ToViewMessage,
} from '../messages';
import { clearPageTexts, extractPageText, PAGE_TEXT_MAX, readOpenPages } from '../page-text';
import {
  accessKeeper,
  grantedAccess,
  neededAccess,
  pageTextAccess,
  removalOf,
} from '../permissions';
import { isFirefox } from '../platform';
import { openElsewhere, type RoomMember } from '../shared/presence';
import {
  arrangeTabStripSetting,
  autostartSetting,
  backupIntervalSetting,
  closeStartWindowSetting,
  backupsKeptSetting,
  defaultListSetting,
  defaultPrivateListSetting,
  devTestListSetting,
  downloadBackupErrorSetting,
  downloadBackupKeepSetting,
  downloadBackupLastSetting,
  downloadBackupSetting,
  followActiveTabSetting,
  labsSetting,
  languageSetting,
  linkMenuRecentSetting,
  linkMenuSetting,
  linkTargetsUsedSetting,
  listsSetting,
  listStatusSetting,
  machineIdSetting,
  moveIntoSavedSetting,
  sayAlreadyThereSetting,
  newTabBelowSetting,
  OPEN_WARNING_DEFAULT,
  openWarningSetting,
  parseBackupsKept,
  parseOpenWarning,
  privateCloseSetting,
  quickListPopupSetting,
  searchPageTextSetting,
  serverSetting,
  startWindowHintShownSetting,
  syncSetting,
  syncTargets,
} from '../settings';
import { labsOf } from '../labs';
import { PanelWaiting, PanelWindows, SIDE_PANEL_QUERY, toggleSidePanel } from '../side-panel';
import { TreeStore } from '../storage/db';
import { settleLists, topLevelIn } from '../tree/lists';
import type { TitleTabRecord } from '../tree/page-title';
import { DEFAULT_ARCHIVE_SIZE, TreeSync } from '../tree/sync';
import { MAIN_LIST, type NodeId, type TreeNode } from '../tree/types';
import { isKnown, UNKNOWN, unknownOnError } from '../unknown';
import {
  COMMANDS,
  getTreeWindowId,
  isTreePageUrl,
  markTreeWindowForUpdate,
  QUICK_LIST_COMMAND,
  QUICK_LIST_PAGE,
  showTreeWindow,
  smallWindowTab,
  watchTreeWindowId,
} from '../tree-window';
import { createBrowserActions } from './browser-actions';
import { createBrowserEvents } from './browser-events';
import { createPageTexts } from './page-texts';
import {
  bringBack,
  browserWindows,
  closeTabs,
  closeWindows,
  gone,
  keepOneOpen,
  tellView,
} from './browser-io';
import { Commit, errorText, notice, treeFromStore } from './commit';
import { bringBackAfterCrash } from './crash-recovery';
import { realTimer } from './time-limit';
import { newState, WINDOW_CLOSE_GRACE_MS, type Background, type NoticeOptions } from './context';
import { diagnosticsFile as diagnosticsFileOf, inPrivateList } from './diagnostics-file';
import { privateScrubbedLog, windowLinks as windowLinksOf } from './log-context';
import { toggleQuickList } from './quick-list';
import { allRemotes as allRemotesOf } from './remotes';
import { startOmnibox } from './omnibox';
import {
  createLinkMenu,
  linkMenusOf,
  questionView,
  type BrowserMenusApi,
  type LinkSourceTab,
} from './link-menu';
import { DEFAULT_LINK_RECENT, LINK_TITLE_MAX, parseLinkRecent } from '../tree/link-targets';
import { chooseLinkLabel, LINK_LABEL_WAIT_MS, linkLabelsInPage } from '../link-label';
import { fromOwnPage, ownMessagesOnly, ownPortsOnly } from './own-sender';
import { ownOrigin } from '../placeholder';
import { downloadBackupDue, writeDownloadBackup } from './download-backup';
import type { ListActivity } from '../lists/usage';
import { recordStore } from '../lists/record-store';
import { createListSync, type ListSync } from './list-sync';
import { answer, isListsMessage, ListsController } from './lists-controller';
import { keepOwnSettings, takeWaitingSettings } from './settings-sync';
import { picksOf } from '../settings-waiting';
import { openBackupEnvelope, pickedParts } from '../sync/backup-envelope';
import { partsByDigest } from '../sync/split';
import { clearSyncFolder, clearSyncKey, loadSyncFolder, loadSyncKey } from '../sync/keystore';
import { forgetPlaces, forgetRequestOf } from './forget-places';
import { frontsAtStart } from './front-tabs';
import { browserSession, createPrivateWindowsController } from './private-windows-controller';
import { saveMark } from './save-mark';
import { createToolbarBadge, followBadgeSettings } from './toolbar-badge';
import { openTabCount } from '../toolbar-badge';
import { createToolbarIcon, followToolbarIcon, iconMarkedItem } from './toolbar-icon';
import { decodePixels, ICON_SIZES, iconPath } from '../icon-mark';
import { matchSession } from './session-start';
import {
  atBrowserStart,
  browserStarted,
  START_WINDOW_CLOSE_MS,
  treeStartDeps,
  waitUntil,
  windowAtStart,
  type BrowserStartDeps,
} from './browser-start';
import {
  locationsSetUp,
  openBackupHere,
  openLocations,
  startSyncEngine,
  type RemoteTree,
} from './sync-engine';
import { NOTHING_COUNTED, storedCleanups } from './backup-cleanup';
import { listLocationBackups } from '../sync/location-backups';
import { UNDO_SESSION_KEY } from './undo-session';
import {
  backupBeforeUpdate,
  backupUpgradeCopies,
  beforeUpdate,
  upgradeCopiesOf,
} from './update-backup';
import { onWindowsChange, ownWorkOf, RecentTabs, updateHold } from './update-wait';
import { createUnseenNotices } from './unseen-notices';
import { createTitleRun, type TitleWay } from './title-run';
import { createTitleTabs } from './title-tabs';
import { createViewMessages } from './view-messages';
import { goingOnNow, noTreeMessage } from './view-greeting';
import { createDevMenu } from './dev-menu';
import { isDevMenuMessage } from '../dev-menu';
import { isDeviceId, newDeviceId, type DeviceId } from '../guards';
import { appVersion } from '../version';

const browserSessionSeen = storage.defineItem<boolean>('session:browserSessionSeen', {
  fallback: false,
});

/** When saving started failing, while it fails: found by the next start if it stopped so. */
const saveFailedItem = storage.defineItem<number | null>('local:saveFailedAt', {
  fallback: null,
});

/**
 * The ids of the windows "Save all and quit" saved, until the next start: those the browser
 * may bring back itself (`TreeSync.reconcile`). Only ids, of this device.
 */
const savedAtQuitItem = storage.defineItem<NodeId[]>('local:savedAtQuit', { fallback: [] });

/**
 * The tabs open right now to get a title, with their addresses: found again by the next start
 * after a stop of the background or the browser (`title-tabs.ts`). Never one of a list kept
 * private, as no title of those is fetched.
 */
const titleTabsItem = storage.defineItem<TitleTabRecord[]>('local:titleTabs', { fallback: [] });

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
export function startTracker(): { beforeUpdate: (version: unknown) => Promise<void> } {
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
  // Online again: the live connection, not tried while offline, at once.
  globalThis.addEventListener?.('online', () => state.syncEngine?.online());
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
  /** Set once the private windows' part exists; the log may be written before. */
  const privateWindowsRef: { current?: { isPrivate: (windowId: number) => boolean } } = {};
  const diagnostics = new DiagnosticLog();
  let diagnosticsTimer: ReturnType<typeof setTimeout> | undefined;
  const diagnosticsLoaded = diagnosticsItem
    .getValue()
    .then((entries) => diagnostics.load(cleanOldEntries(entries)))
    // Not readable: the next save starts it anew, and says so in it.
    .catch(() => diagnostics.add('diagnostics-unreadable'));

  /**
   * Notes an event or action in the diagnostic log, saved a moment later. Ids of private
   * things are taken out: nodes of the private list (or never-stored ones), and browser
   * windows, tabs and tab groups of private windows. Before the tree and the parts exist nothing is
   * private.
   */
  const log = privateScrubbedLog(
    {
      tree: () => (state.sync as TreeSync | undefined)?.tree,
      held: (tree, id) => commit.privateFilter.isHeld(tree, id),
      privateWindows: () => privateWindowsRef.current,
    },
    (kind, data) => {
      diagnostics.add(kind, data);
      clearTimeout(diagnosticsTimer);
      diagnosticsTimer = setTimeout(() => {
        void diagnosticsLoaded.then(() => diagnosticsItem.setValue(diagnostics.all()));
      }, DIAGNOSTICS_SAVE_DELAY_MS);
    },
  );

  /** Writes the diagnostic log at once, without waiting for its timer. */
  async function flushLog(): Promise<void> {
    clearTimeout(diagnosticsTimer);
    await diagnosticsLoaded;
    await diagnosticsItem.setValue(diagnostics.all());
  }

  /** Which browser window each open window node is linked to, for the log. */
  const windowLinks = () => windowLinksOf(state.sync.tree);

  /**
   * The toolbar icon's badge: a failed save, the sync needing attention, the open tabs. The
   * tree's open tabs only: those of private windows when Tab-Bat shows them, never stored.
   */
  const toolbarBadge = createToolbarBadge({
    apply: async ({ text, color }) => {
      if (color) await browser.action.setBadgeBackgroundColor({ color });
      await browser.action.setBadgeText({ text });
    },
    applyTitle: (title) =>
      browser.action.setTitle({ title: title ?? browser.i18n.getMessage('actionTitle') }),
    openTabs: () => {
      const sync = state.sync as TreeSync | undefined;
      return sync ? openTabCount(sync.tree.all()) : undefined;
    },
    later: (run, ms) => void setTimeout(run, ms),
    now: Date.now,
    log,
  });
  followBadgeSettings(toolbarBadge);

  /**
   * The toolbar icon with this profile's letter in its color, when that is shown: as a page
   * drew it. Nothing is drawn here (no canvas, no text measured): that could hang the worker
   * at a browser start. Followed only after the start's work (below).
   */
  const toolbarIcon = createToolbarIcon({
    setMarked: (icon) =>
      browser.action.setIcon({
        imageData: Object.fromEntries(
          ICON_SIZES.map((size) => [size, new ImageData(decodePixels(icon.pixels[size]), size)]),
        ),
      }),
    setPlain: () =>
      browser.action.setIcon({
        path: Object.fromEntries(ICON_SIZES.map((size) => [size, iconPath(size)])),
      }),
    marked: { read: () => iconMarkedItem.getValue(), write: (on) => iconMarkedItem.setValue(on) },
    log,
  });

  /** A failed save, marked where it outlasts the background, and on the toolbar button. */
  const saveMarker = saveMark({
    read: () => saveFailedItem.getValue(),
    write: (at) => saveFailedItem.setValue(at),
    badge: (on) => toolbarBadge.saveFailing(on),
    now: Date.now,
    log,
  });

  const commit: Commit = new Commit({
    store: () => state.store,
    sync: () => state.sync,
    broadcast,
    now: Date.now,
    log,
    backupData: sealedBackup,
    afterBackup,
    backupsKept: () => backupsKept,
    backupIntervalMs: () => backupIntervalMs,
    saved: () => {
      state.syncEngine?.changed();
      // The browser's menu on links follows the tree.
      linkMenu.changed();
    },
    keptPrivate: () => listsCtl.keptPrivateIds(),
    beforeSave: () => listsCtl.leaveOtherKind(),
    retryLater: (retry, ms) => void setTimeout(retry, ms),
    timer: realTimer,
    saveFailing: (reason) => saveMarker.failing(reason),
    // A failure is said and tried again by the queue.
    keepInSession: async (nodes) => {
      await browser.storage.session?.set({ [PRIVATE_SESSION_KEY]: nodes });
    },
    readSession: readPrivateSession,
    // To the view that did it, else (in the browser, the popup) to all: each view has a selection
    // of its own, and what another one did does not change what its Ctrl+Z means.
    acted: (area, by) => {
      const port = by as Browser.runtime.Port | undefined;
      const message: ToViewMessage = { type: 'acted', area };
      if (port && isTreePageUrl(port.sender?.url)) tellView(port, message);
      else broadcast(message);
    },
    keepUndo: async (steps) => {
      await browser.storage.session?.set({ [UNDO_SESSION_KEY]: steps });
    },
  });
  const enqueue = commit.enqueue.bind(commit);
  /**
   * A window Tab-Bat opened for itself (the small window): Firefox shows its page as a blank
   * tab first, which would make it a window of the tree, stored and synced, and its close a
   * step to undo (`TreeSync.ownWindow`).
   */
  const ownWindow = (window: { id?: number } | undefined) => {
    if (window?.id !== undefined) state.sync.ownWindow(window.id);
  };

  /** The private list as the session's memory keeps it; throws if it cannot be read. */
  async function readPrivateSession(): Promise<TreeNode[] | undefined> {
    const all = await browser.storage.session?.get(PRIVATE_SESSION_KEY);
    return all?.[PRIVATE_SESSION_KEY] as TreeNode[] | undefined;
  }

  /** Everything as a backup, private lists sealed with their keys. */
  function sealedBackup(): Promise<BackupData> {
    return listsCtl.backupData();
  }

  /** After each backup: into the download folder, and old page texts go. */
  async function afterBackup(data: BackupData): Promise<void> {
    await downloadBackup(data).catch(async (error: unknown) => {
      // Said, and tried again with the next backup.
      const message = error instanceof Error ? error.message : String(error);
      log('download-backup-error', { message: errorForLog(error) });
      await downloadBackupErrorSetting.setValue(message);
      notify(t.background.downloadBackupFailed(message));
    });
    // Now and then, the text of pages no longer in the tree (or only in a private list) goes.
    await pageTexts.prune();
  }

  /** Into the download folder too, when switched on and due. */
  async function downloadBackup(data: BackupData): Promise<void> {
    const interval = await downloadBackupSetting.getValue();
    const last = (await downloadBackupLastSetting.getValue()) ?? undefined;
    if (!downloadBackupDue(interval, last, data.createdAt)) return;
    const allowed = await browser.permissions
      .contains({ permissions: ['downloads'] })
      // ignore: unknown counts as not allowed: no download this time, tried with the next backup.
      .catch(() => false);
    if (!allowed || !browser.downloads) return;
    await writeDownloadBackup(data, await downloadBackupKeepSetting.getValue());
    await downloadBackupLastSetting.setValue(data.createdAt);
    await downloadBackupErrorSetting.setValue(null);
    log('download-backup', {});
  }

  function broadcast(message: ToViewMessage): void {
    // Every change of the tree goes to the views as a patch.
    if (message.type === 'patch') toolbarBadge.treeChanged();
    for (const port of views) {
      try {
        port.postMessage(message);
      } catch {
        // ignore: A view closing right now: it gets everything anew when it connects again, and
        // the other views must still be told.
      }
    }
  }

  function notify(message: string, options?: NoticeOptions): void {
    const said = notice(message, options);
    broadcast(said);
    unseenNotices.said(said, options?.outcome);
  }

  /** What a move says after its small window closed, with no view open that shows notices. */
  const unseenNotices = createUnseenNotices({
    seen: () => [...views].some((port) => isTreePageUrl(port.sender?.url)),
    show: (notices, failed) => {
      for (const unseen of notices) toTreeWindow(unseen);
      if (!failed) return;
      showTreeWindow().catch((error: unknown) => {
        // The notices wait for the next time the window opens.
        log('tree-window-error', { message: errorForLog(error) });
      });
    },
  });

  /**
   * Messages only the tree window acts on (not the quick list in the popup). If the tree
   * window is still opening, they wait until its page connects.
   */
  let forTreeWindow: ToViewMessage[] = [];

  /** The browser window of each open side panel, by its view. */
  const panelWindows = new PanelWindows<Browser.runtime.Port>();

  /** What a side panel that is only opening shows first, by its browser window. */
  const forPanel = new PanelWaiting<ToViewMessage>();

  function toPanel(windowId: number, message: ToViewMessage): void {
    const ports = panelWindows.portsIn(windowId);
    if (ports.length === 0) forPanel.keep(windowId, message, Date.now());
    for (const port of ports) tellView(port, message);
  }

  /** The tree window's view; not the list in a side panel. */
  function isTreeView(port: Browser.runtime.Port): boolean {
    return isTreePageUrl(port.sender?.url) && !port.sender?.url?.includes(SIDE_PANEL_QUERY);
  }

  function toTreeWindow(message: ToViewMessage): void {
    const ports = [...views].filter(isTreeView);
    if (ports.length === 0) forTreeWindow.push(message);
    for (const port of ports) tellView(port, message);
  }

  /** The devices using the places, once the sync runs. */
  let devicesOf: () => RoomMember[] = () => [];
  /** When each list was changed last, once the sync runs. */
  let listActivity: () => Promise<ListActivity[]> = async () => [];
  /** Joining private lists, once the sync runs. */
  let listJoins: ListSync | undefined;
  let removeDevice: (id: DeviceId) => Promise<void> = async () => undefined;

  /** The other computers (sync), the other rooms and the passive lists, read only. */
  function allRemotes(): RemoteTree[] {
    return allRemotesOf(state.syncEngine?.remotes() ?? [], listsCtl.passiveRemotes());
  }

  // --- Lists -----------------------------------------------------------------------

  /** Lists to be taken out of older backups, on this device and on the others. */
  const backupCleanups = storedCleanups({
    places: locationsSetUp,
    lists: () => listsCtl.lists,
  });
  const listsCtl = new ListsController({
    commit,
    sync: () => state.sync,
    store: () => state.store,
    log,
    changed: () => state.syncEngine?.changed(),
    remotesChanged: () => broadcast({ type: 'remotes', remotes: allRemotes() }),
    closeWindow: (windowId) => closeWindows([windowId]),
    beforeClosing: keepOneOpen,
    readWindow: (windowId) => bg.read.window(windowId),
    isPrivateWindow: (windowId) => privateWindowsRef.current?.isPrivate(windowId) ?? false,
    saveAndClose: (nodeId) => actions.saveAndClose(nodeId),
    notify: (message) => notify(message),
    joins: () => listJoins,
    // The list sync keeps records in memory too: both forgotten, once it is there.
    records: {
      forget: (id) => (listJoins ?? recordStore()).forget(id),
      ids: () => recordStore().ids(),
      load: (id) => (listJoins ?? recordStore()).load(id),
      agreed: (id) => recordStore().agreed(id),
    },
    syncNow: () => state.syncEngine?.now(),
    cleanups: backupCleanups,
    runCleanups: (listId) => state.syncEngine?.cleanBackups(listId) ?? Promise.resolve(new Map()),
    cleaned: (listId) => state.syncEngine?.cleaned(listId) ?? NOTHING_COUNTED,
  });
  void defaultPrivateListSetting.getValue().then((id) => (listsCtl.defaultPrivateList = id));
  defaultPrivateListSetting.watch((id) => (listsCtl.defaultPrivateList = id));
  listsSetting.watch((value) => {
    listsCtl.listsChanged(value);
    // A list made private: its steps leave the session's memory with the next save, now,
    // and what the page search kept for its pages goes.
    enqueue(() => undefined);
    void pageTexts.dropPrivate();
  });
  listStatusSetting.watch((value) => listsCtl.statusChanged(value));
  defaultListSetting.watch((value) => (listsCtl.defaultList = value));

  // --- The parts --------------------------------------------------------------------------

  // The tabs opened for a moment to get a title: no read of the windows shows them.
  const titleTabs = createTitleTabs(
    { state, log },
    {
      records: {
        get: () => titleTabsItem.getValue(),
        set: (records) => titleTabsItem.setValue(records),
      },
      session: browserSession,
      asUsual: {
        created: (tab, from) => events.tabCreated(tab, from),
        windowCreated: (window) => events.windowCreated(window),
        activated: (info) => events.tabActivated(info),
        read: (windowId) =>
          enqueue(async () => {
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
    read: titleTabs.reader(browserWindows),
    endTitles: () => titles.end(),
    log,
    notify,
    broadcast,
    toTreeWindow,
    toPanel,
    showTreeWindow,
    allRemotes,
    windowLinks,
    flushLog,
    dropPrivateTexts: () => pageTexts.dropPrivate(),
    keepSavedAtQuit: (nodeIds) => savedAtQuitItem.setValue([...nodeIds]),
  };
  const actions = createBrowserActions(bg);
  const privateWindows = createPrivateWindowsController(bg, actions, undefined, (id) =>
    titleTabs.hasWindow(id),
  );
  privateWindowsRef.current = privateWindows;
  // --- "Tab-Bat: Add link to ›" on links, and the current tab in the popup --------------------

  const menus = browserMenus();
  const linkMenu = createLinkMenu(bg, actions, {
    menus:
      menus &&
      linkMenusOf(menus as unknown as BrowserMenusApi, {
        firefox: isFirefox,
        lastError: () => browser.runtime.lastError,
      }),
    ampersands: isFirefox,
    // Chrome keeps the menu while the background sleeps; Firefox's is built at each start.
    ...(isFirefox || !browserSession ? {} : { session: browserSession }),
    on: () => linkMenuSetting.getValue(),
    recentCount: async () =>
      parseLinkRecent(await linkMenuRecentSetting.getValue()) ?? DEFAULT_LINK_RECENT,
    used: linkTargetsUsedSetting,
    windowIncognito: async (windowId) => (await browser.windows.get(windowId)).incognito,
    // Chrome: the link's label from the page (activeTab, granted by the click, and scripting);
    // a page that refuses scripts or takes too long leaves the address as the title.
    ...(isFirefox ? {} : { linkLabel: readLinkLabel }),
    noWindow: browser.windows.WINDOW_ID_NONE,
    // Tab-Bat's small window, to find a target or to ask first; it is no window of the tree.
    openWindow: async (token) => {
      // Opened in a queue task: not waited for forever (see `windowInTime`). Taking long, it
      // is said; the link waits for the small window, which may still come.
      const made = await actions.windowInTime(
        browser.windows.create({
          url: browser.runtime.getURL(`${QUICK_LIST_PAGE}?link=${encodeURIComponent(token)}`),
          type: 'popup',
          width: 420,
          height: 560,
          focused: true,
        }),
        // Come late after all: no window of the tree either.
        (late) => enqueue(() => ownWindow(late)),
      );
      if (made.done) ownWindow(made.value);
      else notify(t.background.newWindowSlow);
    },
    closeSmallWindow: (port, token) => {
      const tabId = smallWindowTab((port as Browser.runtime.Port).sender, token);
      if (tabId !== undefined) void closeTabs(tabId);
    },
    showingNotices: (work) => unseenNotices.during(work),
    toFront: (windowId) => void bringBack(windowId),
    // The question in the open Tab-Bat window instead (`questionView`).
    askInView: async (token) => {
      const treeWindowId = await getTreeWindowId();
      const open = [...views].map((port) => ({
        port,
        treePage: isTreeView(port),
        ...(port.sender?.tab?.windowId !== undefined ? { windowId: port.sender.tab.windowId } : {}),
      }));
      const port = questionView(open, treeWindowId);
      if (!port || treeWindowId === null) return undefined;
      port.postMessage({ type: 'link-question', token } satisfies ToViewMessage);
      // The Tab-Bat window to the front, with the keyboard.
      await browser.windows.update(treeWindowId, { focused: true }).catch((error: unknown) => {
        // Asked all the same: the window is there, only behind.
        log('link-view-error', { message: errorForLog(error) });
      });
      return port;
    },
  });
  // At once, also in a woken background: a click may be what woke it.
  menus?.onClicked.addListener((info, tab) =>
    linkMenu.clicked(info, tab as LinkSourceTab | undefined),
  );
  // Firefox says on which tab the menu opens: a private page marks the targets (Chrome cannot).
  menus?.onShown?.addListener((info, tab) => {
    if (info.contexts.includes('link')) {
      linkMenu.shown(tab as LinkSourceTab | undefined);
    }
  });
  // The window in front: a right-click brings its window there, so Chrome's menu, built ahead,
  // gets its ⚠ marks for a private window then.
  browser.windows.onFocusChanged.addListener((windowId) => linkMenu.focused(windowId));
  // The menu outlasts the background in Chrome; a new one builds it for the window in front.
  void browser.windows
    .getLastFocused()
    .then((window) => window.id !== undefined && linkMenu.focused(window.id, true))
    // ignore: no window: the next focus says which one is in front.
    .catch(() => undefined);
  for (const setting of [linkMenuSetting, linkMenuRecentSetting, languageSetting, listsSetting]) {
    (setting as { watch(callback: () => void): unknown }).watch(() => linkMenu.changed());
  }

  // The experiments chosen in Labs on this device: how the pages for titles open, and whether
  // the reading mark follows the tab in front. Read before the tree is in use (`treeAtStart`).
  let labs = labsOf(undefined);
  let labsKnown = false;
  const applyLabs = (value: unknown) => {
    labs = labsOf(value);
    labsKnown = true;
  };
  // ignore: not readable: the defaults (one tab in the user's windows; the mark as without Labs).
  const labsRead = labsSetting.getValue().then(applyLabs, () => {
    labsKnown = true;
  });
  labsSetting.watch(applyLabs);
  const titleWay = (): TitleWay => ({
    parallel: labs.titlesParallel,
    privateWindow: labs.titlesPrivate,
  });
  const titles = createTitleRun(bg, {
    actions,
    tabs: titleTabs,
    treeWindowId: getTreeWindowId,
    way: titleWay,
  });
  // The private window of a run would keep the browser going after the user's last window.
  browser.windows.onRemoved.addListener(() => void titles.windowGone());
  // A private window of the user's shares its logins with that one: the run ends.
  browser.windows.onCreated.addListener((window) => void titles.windowOpened(window));
  const viewMessages = createViewMessages(bg, {
    titles,
    actions,
    privateWindows,
    diagnosticsFile,
    links: linkMenu,
  });
  // The search from the address bar.
  startOmnibox(bg, actions);
  const events = createBrowserEvents(bg, {
    titleTabs,
    actions,
    privateWindows,
    readPageText,
    treeWindowId: getTreeWindowId,
    hasBoundsEvent: Boolean(browser.windows.onBoundsChanged),
    noWindow: browser.windows.WINDOW_ID_NONE,
    // Not known yet (the background woke): asked all the same, the tree decides then.
    marksFollowFront: () => !labsKnown || labs.markFollowsFront,
  });

  // --- The quick list and the shortcuts ---------------------------------------------------

  /**
   * The shortcut: shows the quick list, in the popup if so set and possible, else in the
   * tree window. An open quick list closes again: the popup always, the list in the tree
   * window only if that window is in front (else it only comes to the front).
   */
  function openQuickList(): void {
    toggleQuickList({
      popups: () => [...views].filter((port) => port.sender?.url?.includes(QUICK_LIST_PAGE)),
      inPopup: quickListPopup,
      openPopup: () => browser.action.openPopup(),
      treeInFront: async () => {
        const treeId = await getTreeWindowId();
        return treeId !== null && (await gone(browser.windows.get(treeId)))?.focused === true;
      },
      showTreeWindow,
      toTreeWindow,
    });
  }

  let quickListPopup = quickListPopupSetting.fallback;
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
      const askPage = (windowId: number) => {
        for (const port of panelWindows.portsIn(windowId))
          port.postMessage({ type: 'close-panel' });
      };
      if (!toggleSidePanel(tab?.windowId, panelWindows.windows(), askPage)) {
        // A browser without a side panel for extensions: say so in the tree window.
        void showTreeWindow();
        toTreeWindow(notice(t.background.sidePanelUnavailable));
      }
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
    else if (command === COMMANDS.saveCloseOthers) enqueue(() => actions.saveCloseOthersCurrent());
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
  void sayAlreadyThereSetting.getValue().then((on) => (state.sayAlreadyThere = on));
  sayAlreadyThereSetting.watch((on) => (state.sayAlreadyThere = on));
  void arrangeTabStripSetting.getValue().then((on) => (state.arrangeTabStrip = on));
  arrangeTabStripSetting.watch((on) => (state.arrangeTabStrip = on));
  void newTabBelowSetting.getValue().then((on) => (state.newTabBelow = on));
  newTabBelowSetting.watch((on) => (state.newTabBelow = on));
  /** Notices from the start, for the first view that opens. */
  const startNotices: string[] = [];
  /** The last run stopped while saving failed: said to the first view, then its mark goes. */
  let lostBefore = false;

  // Open windows of a room follow what was done elsewhere.
  void followActiveTabSetting.getValue().then((on) => (state.mirrorActive = on));
  followActiveTabSetting.watch((on) => (state.mirrorActive = on));

  void browser.tabs
    .query({ active: true })
    .then((tabs) => frontsAtStart(tabs, state.inFront, privateWindows.tabSeen));

  firefoxTabMenu();
  /** The browser's menus for extensions: Firefox's `menus`, Chrome's `contextMenus`. */
  function browserMenus() {
    const menus = (browser as unknown as { menus?: typeof browser.contextMenus }).menus;
    return (menus ?? browser.contextMenus) as
      | (typeof browser.contextMenus & {
          onShown?: {
            addListener(
              callback: (info: { contexts: string[] }, tab?: Browser.tabs.Tab) => void,
            ): void;
          };
          refresh?: () => void;
        })
      | undefined;
  }
  /**
   * The menus as the link menu uses them: Chrome reports failures in `lastError` to a
   * callback (a promise only in newer versions), Firefox with promises.
   */
  /** Firefox lets extensions into the menu of the tab strip; Chrome does not. */
  function firefoxTabMenu() {
    const menus = (browser as unknown as { menus?: typeof browser.contextMenus }).menus;
    if (!menus) return;
    // ignore: not there yet.
    menus.remove('new-tab-below').catch(() => undefined);
    menus.create({ id: 'new-tab-below', title: t.contextMenu.newTabBelow, contexts: ['tab'] });
    menus.onClicked.addListener((info, tab) => {
      if (info.menuItemId === 'new-tab-below' && tab?.id !== undefined) {
        void actions.openTabBelow(tab.id);
      }
    });
  }

  // --- The label of a link for "Add link to" (Chrome) ---------------------------------

  async function readLinkLabel(tabId: number, url: string): Promise<string | undefined> {
    const scripting = browser.scripting as typeof browser.scripting | undefined;
    if (!scripting) return undefined;
    let done = false;
    const read = scripting
      .executeScript({ target: { tabId }, func: linkLabelsInPage, args: [url] })
      .then(([result]) => {
        const found = Array.isArray(result?.result) ? result.result.length : 0;
        const label = chooseLinkLabel(result?.result, LINK_TITLE_MAX);
        // Counts only: never the label or the address.
        log('link-label', { found, taken: label !== undefined, late: done });
        return label;
      })
      .catch((error: unknown) => {
        // ignore: no label: the address stays the title; said in the log.
        log('link-label-error', { message: errorForLog(error) });
        return undefined;
      })
      .finally(() => (done = true));
    const late = new Promise<undefined>((resolve) =>
      setTimeout(() => {
        if (!done) log('link-label-late', {});
        done = true;
        resolve(undefined);
      }, LINK_LABEL_WAIT_MS),
    );
    return Promise.race([read, late]);
  }

  // --- Page texts for the search ---------------------------------------------------

  // Only while switched on and allowed; never of private tabs or tabs of private lists.
  let pageTextOn = false;
  async function extractText(tabId: number): Promise<string | undefined> {
    // Access to all pages and `scripting`, both optional: an install from before scripting
    // was optional may lack it (the settings page then asks again). Nothing is read without
    // them, and what was read stays.
    const allowed = await browser.permissions
      .contains(pageTextAccess())
      // ignore: unknown counts as not allowed: the page's text is not read.
      .catch(() => false);
    const scripting = browser.scripting as typeof browser.scripting | undefined;
    if (!allowed || !scripting) return undefined;
    const [result] = await scripting
      .executeScript({ target: { tabId }, func: extractPageText, args: [PAGE_TEXT_MAX] })
      // ignore: the page refuses scripts: its text is not read.
      .catch(() => []);
    const text = result?.result;
    return typeof text === 'string' ? text : undefined;
  }
  const pageTexts = createPageTexts({
    on: () => pageTextOn,
    nodes: () => (state.sync as TreeSync | undefined)?.tree.all(),
    tabNode: (tabId) => (state.sync as TreeSync | undefined)?.nodeOfSettledTab(tabId),
    isPrivate: (node) => inPrivateList(state.sync.tree.map, (id) => listsCtl.keptPrivate(id))(node),
    extract: extractText,
  });
  function readPageText(tabId: number, url: string | undefined): Promise<void> {
    return pageTexts.read(tabId, url);
  }
  void searchPageTextSetting.getValue().then((on) => {
    pageTextOn = on;
  });
  searchPageTextSetting.watch((on) => {
    pageTextOn = on;
    // Switched on: the open pages right away; switched off: what was read goes.
    // ignore: what was read stays, never searched while off; removed when switched off again.
    void (on
      ? readOpenPages(() => browser.tabs.query({}), readPageText)
      : clearPageTexts().catch(() => undefined));
  });

  // --- Access ----------------------------------------------------------------------

  // Access nothing needs any more goes back (see `accessKeeper`): all of it when a browser
  // session starts (from the start task below), on a change what that change made unneeded.
  const access = accessKeeper({
    needed: async () => {
      const sync = await syncSetting.getValue();
      const { server } = await serverSetting.getValue();
      return neededAccess(
        syncTargets(sync).includes('webdav') ? sync.url : undefined,
        server && server.enabled !== false ? server.url : undefined,
        await searchPageTextSetting.getValue(),
        isFirefox,
      );
    },
    // Firefox: the consent to send browsing activity goes with the last location that sends.
    granted: async () =>
      grantedAccess(
        // ignore: unknown counts as nothing granted: access asks again, nothing is removed.
        await browser.permissions.getAll().catch(() => ({ origins: [] })),
        browser.runtime.getManifest().permissions ?? [],
      ),
    remove: (entry) =>
      // ignore: not removed: the access stays, and it is tried again with the next change.
      browser.permissions.remove(removalOf(entry)).catch(() => false),
    fixed: browser.runtime.getManifest().host_permissions ?? [],
  });
  syncSetting.watch(() => void access.changed());
  serverSetting.watch(() => void access.changed());
  searchPageTextSetting.watch(() => void access.changed());

  // --- Private windows -------------------------------------------------------

  void privateCloseSetting.getValue().then((mode) => (state.privateClose = mode));
  privateCloseSetting.watch((mode) => (state.privateClose = mode));
  browser.windows.onCreated.addListener(events.windowCreated);
  void privateWindows.refreshPrivate();

  // --- Updates ----------------------------------------------------------------------------

  // An update waits while this listens (registered in the worker's first run, before any
  // await): first a pinned backup named after the coming version, made by this version,
  // then the reload that lets the update in. Not held up for long (`beforeUpdate`), except in
  // Firefox while the reload would close its last window, or tabs are still on their way.
  const recentTabs = new RecentTabs();
  const lookAgain = () => void updates.lookAgain();
  const hold = updateHold({
    ownWork: ownWorkOf(state, () => actions.opensWindow()),
    recent: recentTabs,
    look: lookAgain,
  });
  const updates = beforeUpdate({
    backup: backupBeforeUpdate(commit),
    reload: () => browser.runtime.reload(),
    log,
    flushLog,
    markTreeWindow: markTreeWindowForUpdate,
    hold,
  });
  browser.runtime.onUpdateAvailable.addListener((details) => void updates.update(details.version));
  if (hold) {
    onWindowsChange(recentTabs, lookAgain);
    // The background may have slept since the update came.
    lookAgain();
  }

  // --- The start --------------------------------------------------------------------------

  enqueue(async () => {
    let store: TreeStore;
    try {
      store = await TreeStore.open();
    } catch (error) {
      // Data of a newer Tab-Bat, or a database that does not open: said, and nothing else
      // runs on it.
      log('db-error', { message: errorForLog(error) });
      startNotices.push(TreeStore.isNewer(error) ? t.background.dbNewer : t.background.dbFailed);
      throw error;
    }
    state.store = store;
    let sync: TreeSync;
    try {
      sync = await treeAtStart(store);
    } catch (error) {
      // The database opened, but no tree came of it (a read that failed): said, as the views
      // have nothing else to show. A tree already in use (a step after it failed): the views
      // work, as below.
      log('start-error', { message: errorForLog(error) });
      const inUse = (state.sync as TreeSync | undefined) !== undefined;
      startNotices.push(
        inUse
          ? t.background.startFailed(errorText(error))
          : t.background.treeFailed(errorText(error)),
      );
      throw error;
    }
    try {
      await startWith(store, sync);
    } catch (error) {
      // The tree is matched (or unlinked) by now: the views work, but what follows (the sync
      // among it) may not run. Said, with a next step.
      startNotices.push(t.background.startFailed(errorText(error)));
      throw error;
    }
  });
  // The toolbar icon follows the profile once the start's work is done (or failed): a task
  // that only starts following, so the start never waits for the icon.
  enqueue(() => followToolbarIcon(toolbarIcon, log));

  /** The tree from the database and the session's memory, in use from here on. */
  async function treeAtStart(store: TreeStore): Promise<TreeSync> {
    // Labs first: the tree asks it from its first step on.
    await labsRead;
    if (await saveMarker.atStart()) {
      lostBefore = true;
      startNotices.push(t.background.saveLostBefore);
    }
    // The browser keeps the list even when space runs short (with unlimitedStorage).
    // ignore: not granted: the browser may clear storage only under pressure, as without it.
    void navigator.storage?.persist?.().catch(() => false);
    const storedNodes = await store.loadNodes();
    const { lost } = await listsCtl.load(storedNodes);
    if (lost > 0) startNotices.push(t.background.listsLost(lost));
    // The private list from the session's memory, after the background slept. Not readable:
    // the private list starts from the open private windows, and the session keeps what it
    // has until it can be read.
    const kept = await unknownOnError(readPrivateSession());
    const {
      tree: loaded,
      privateNodes,
      healed,
    } = treeFromStore(storedNodes, isKnown(kept) ? kept : undefined);
    if (healed > 0) {
      log('tree-healed', { nodeCount: healed });
      startNotices.push(t.background.treeHealed(healed));
    }
    const sync = new TreeSync(loaded, {
      archiveSize: DEFAULT_ARCHIVE_SIZE,
      ...listsCtl.treeOptions(),
      onHeldBack: (windowId) => actions.lookAgainAt(windowId),
      onClosing: (windowId) => actions.lookWhetherClosed(windowId),
      onReopenedClosing: (nodeId, windowId) => actions.finishBroughtBack(nodeId, windowId),
      onDecided: (windowId) => events.windowDecided(windowId),
      reopened: state.reopened,
      marksFollowFront: () => labs.markFollowsFront,
    });
    state.sync = sync;
    commit.holdPrivate(isKnown(kept) ? privateNodes : UNKNOWN);
    // The open tabs, counted once the tree is there (and again with each change).
    toolbarBadge.treeChanged();
    return sync;
  }

  /** The start once the tree is in use: matched with the browser, then the lists and the sync. */
  async function startWith(store: TreeStore, sync: TreeSync): Promise<void> {
    // Older lists without list ids: everything is in the first list.
    if (settleLists(sync.tree, MAIN_LIST) > 0) log('lists-settled', {});
    // A backup time not readable counts as none: one backup too many rather than one missing.
    // ignore: a backup is made with the next change.
    commit.lastBackupAt = await store.latestBackupTime().catch(() => undefined);
    // Tabs left open by a stop while getting titles: closed, and not read below.
    if (await titleTabs.atStart(() => browserSessionSeen.getValue())) {
      startNotices.push(t.background.titlesInterrupted);
    }
    // Their private windows were noted as the user's before that was known.
    void privateWindows.forgetHidden();
    const { newSession, windows, linkedBefore, matched } = await matchSession({
      commit,
      sync,
      // Session storage is empty after a browser start (and after an extension update).
      sessionSeen: {
        get: () => browserSessionSeen.getValue(),
        set: (seen) => browserSessionSeen.setValue(seen),
      },
      allWindows: () => bg.read.allWindows(),
      bringBack: async () => {
        const back = await bringBackAfterCrash({ commit, lists: listsCtl, sync, log });
        if (back.size > 0) startNotices.push(t.background.crashBroughtBack(back.size));
        return back;
      },
      takeSavedAtQuit: async () => {
        const ids = await savedAtQuitItem.getValue();
        // Not cleared: they count as none, or they would count at every later start.
        if (ids.length > 0) await savedAtQuitItem.removeValue();
        return ids;
      },
      log,
      backupFailed: (error) => {
        startNotices.push(t.background.backupFailed(errorText(error)));
      },
      matchFailed: () => startNotices.push(t.background.startNotMatched),
    });
    // Said once the windows are closed: a view may have taken the start's notices by then.
    listsCtl.leaveOtherKind((message) => {
      if (views.size > 0) notify(message);
      else startNotices.push(message);
    });
    if (matched && !newSession) {
      // Woken in the same browser session: the undo steps from before it slept.
      const steps = await unknownOnError(
        browser.storage.session?.get(UNDO_SESSION_KEY).then((all) => all?.[UNDO_SESSION_KEY]) ??
          Promise.resolve(undefined),
      );
      if (isKnown(steps)) commit.restoreSteps(steps, (id) => listsCtl.usableForUndo(id));
      else log('undo-session-unread', {});
      // A saved window it was opening when it stopped.
      await actions.resumeOpening(windows.map((w) => w.id).filter((id) => !linkedBefore.has(id)));
      setTimeout(
        () =>
          enqueue(async () => {
            sync.dropStaleLinks(await bg.read.allWindows());
          }),
        WINDOW_CLOSE_GRACE_MS * 2,
      );
    }
    // To the first view that opens: none is open at a start.
    actions.sayAdoptedPrivately((message) => startNotices.push(message));
    // Not matched: not known whether a session starts, so nothing is tidied up.
    void access.started(matched && newSession);
    // The browser's windows at its start, right after this task: marked ones open, the empty
    // start window closes where its setting says so. No wait for the browser: it brought the
    // last session back before Tab-Bat could read its windows (browser-start.ts). Not matched:
    // what the browser restored is unknown.
    if (matched && newSession) {
      // A window the start took over by its pinned tabs alone: worked tab by tab, its next
      // tab in place of the browser's new tab, in a step after this one.
      enqueue(() => actions.nextInPlaceOfBlankPages());
      setTimeout(() => {
        atBrowserStart(browserStartDeps()).catch((error: unknown) =>
          log('browser-start-error', { message: errorForLog(error) }),
        );
      });
    }
    // The page search on without the access it needs (an install from before `scripting`
    // was optional): said once per browser session, nothing read meanwhile, nothing deleted.
    if (matched && newSession && (await searchPageTextSetting.getValue())) {
      // ignore: unknown counts as allowed: no notice.
      const allowed = await browser.permissions.contains(pageTextAccess()).catch(() => true);
      if (!allowed) startNotices.push(t.background.pageTextBlocked);
    }
    log('start', {
      newSession,
      // Tab-Bat's own window is not among `windows`; its number tells it apart from the others.
      treeWindow: await getTreeWindowId(),
      windows: describeStartWindows(windows),
      links: windowLinks(),
    });
    // The data kept before an upgrade of the database: into the backups, now that the lists
    // and their keys are known. One that fails stays for the next start.
    const version = browser.runtime.getManifest().version;
    await backupUpgradeCopies(
      upgradeCopiesOf(store, listsCtl, () => backupsKept, version, log),
    ).catch((error: unknown) => log('upgrade-backup-error', { message: errorForLog(error) }));
    // Lists loaded or not as this computer wants them.
    await listsCtl.applyListStatus();
    // Page texts kept for the pages of private lists (by a version that still read them) go.
    void pageTexts.dropPrivate();
    // The lists in the places; rooms are gone, the server is one of the places.
    const listSync = createListSync({
      inQueue: (step) => commit.inQueue(step),
      inQueueSaved: (step) => commit.inQueueSaved(step),
      follow: (applied) => {
        actions.mirrorRoom(applied.mirror);
        // Deleted elsewhere: closed here as well, after a backup, and only so many at once.
        actions.closeDeletedElsewhere(applied.close);
      },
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
      // Windows open on other devices: "open on …" and the hint when opening.
      onJoinRequest: (name, listId) =>
        notify(t.background.listJoinRequest(name, listsCtl.listName(listId))),
      // Deleting safely: a list with open windows here is in use.
      hasOpen: (id) => topLevelIn(state.sync.tree.map, id).some((w) => state.sync.tree.hasOpen(w)),
      onDeletionAsks: (asks) => {
        void listsCtl.takeDeletionAsks(asks).then(
          (added) => {
            for (const ask of added) {
              log('list-deletion-asked', { list: ask.listId });
              notify(t.background.listDeletionAsk(listsCtl.listName(ask.listId), ask.deletedBy));
            }
          },
          // Not stored: the next round finds the asks again.
          (error: unknown) => log('deletion-asks-error', { message: errorForLog(error) }),
        );
      },
      onDeletedElsewhere: (name, by) => notify(t.background.listDeletedElsewhere(name, by)),
      cleanups: backupCleanups,
      onSharedId: () => {
        void machineIdSetting.setValue(newDeviceId());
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
      cleanups: {
        jobs: backupCleanups.jobs,
        editJobs: backupCleanups.edit,
        lists: () => listsCtl.lists,
        browser: (edit) => state.store.editBackups(edit),
      },
    });
    state.syncEngine = syncEngine;
    for (const name of earlyAlarms) syncEngine.alarm(name);
    earlyAlarms.clear();
    // The menu on links as the tree is now (Firefox keeps none across starts).
    linkMenu.changed();
  }

  /** What the browser start (`browser-start.ts`) works with. */
  function browserStartDeps(): BrowserStartDeps {
    const treeViewOpen = () => [...views].some(isTreeView);
    return {
      ...treeStartDeps(bg, actions),
      settings: async () => ({
        closeEmpty: await closeStartWindowSetting.getValue(),
        hintShown: await startWindowHintShownSetting.getValue(),
      }),
      browserStarted,
      treeWindow: async () => {
        // Without autostart no tree window is coming; with it, its page connects soon.
        if (!(await autostartSetting.getValue())) return getTreeWindowId();
        return waitUntil(
          async () =>
            (await getTreeWindowId()) !== null && treeViewOpen() ? getTreeWindowId() : null,
          { timeoutMs: START_WINDOW_CLOSE_MS, everyMs: 200 },
        ).then((id) => id ?? getTreeWindowId());
      },
      treeWindowNow: () => getTreeWindowId(),
      windows: async () =>
        (await browser.windows.getAll({ populate: true })).flatMap((w) => {
          const window = windowAtStart(w);
          return window ? [window] : [];
        }),
      closeWindow: (id) => browser.windows.remove(id),
      tellClosed: () => {
        for (const port of [...views].filter(isTreeView))
          port.postMessage({ type: 'start-window-closed' } satisfies ToViewMessage);
      },
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      now: Date.now,
    };
  }

  // --- The browser's events ---------------------------------------------------------------

  browser.tabs.onCreated.addListener((tab) => events.tabCreated(tab));
  browser.tabs.onUpdated.addListener(events.tabUpdated);
  browser.tabs.onRemoved.addListener(events.tabRemoved);
  browser.tabs.onMoved.addListener(events.tabMoved);
  browser.tabs.onDetached.addListener(titleTabs.detached);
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
  browser.runtime.onMessage.addListener(
    ownMessagesOnly(ownPage, (message: FromViewMessage) => {
      if (message?.type !== 'clear-all') return;
      log('settings', { type: message.type });
      return actions.clearAllAsked();
    }),
  );

  // The hidden developer menu on the settings page (decision 0021).
  const devMenu = createDevMenu({
    inQueue: (step) => commit.inQueueAsync(step),
    savedSoFar: async () => (await commit.inQueueSaved(() => undefined)).saved,
    backup: () => commit.inQueueAsync(() => commit.backup()),
    updateBackup: backupBeforeUpdate(commit),
    backupCount: async () => (await state.store.listBackups()).length,
    version: browser.runtime.getManifest().version,
    nodes: () => listsCtl.nodesWithParked(),
    lists: () => listsCtl.lists,
    partSizes: () => state.store.partSizes(),
    diagnosticsFile: () => diagnosticsFile(),
    failOnce: (place) => state.syncEngine?.failOnce(place),
    createList: (id, name) =>
      listsCtl.applyEdit({ kind: 'create', id, name, archiveSize: DEFAULT_ARCHIVE_SIZE }),
    addInto: (data, id) => actions.addFromBackup(() => data, id),
    deleteList: (id) => listsCtl.deleteList(id),
    testList: devTestListSetting,
    log,
    now: Date.now,
  });

  // The settings page asks for a sync round right now, and manages the other
  // computers in the target: it gets an answer to each request.
  const settingsRequest = (message: SettingsSyncMessage | DevMenuMessage) => {
    // Needs the tree only, not the sync: after the start, in the queue.
    if (message?.type === 'export-all') {
      return answer(() => commit.inQueueAsync(() => sealedBackup()));
    }
    if (message?.type === 'import-unseal') {
      return answer(() =>
        actions.unsealForImport(
          parseBackup(JSON.stringify(message.data)),
          message.keys,
          message.listKeys,
        ),
      );
    }
    // Needs neither the tree nor the sync: the file, and the storage key on this device.
    if (message?.type === 'import-envelope') {
      return answer(async () =>
        openBackupEnvelope(message.text, message.code, loadSyncKey, undefined, {
          get: await partsByDigest(pickedParts(message.parts)),
          unreadable: t.background.backupPartsPick,
        }),
      );
    }
    // The daily backups in the storage locations: read there, the names of the devices
    // as their notes say; one opened like a picked file. Nothing of them is kept here.
    if (message?.type === 'location-backups') {
      return answer(async () => {
        const self = await machineIdSetting.getValue();
        const names = new Map(devicesOf().map((device) => [device.member, device.name]));
        return listLocationBackups(await openLocations(), {
          self: isDeviceId(self) ? self : undefined,
          names,
        });
      });
    }
    if (message?.type === 'location-backup-open') {
      return answer(() => openBackupHere(message, message.code));
    }
    // Settings from another device that wait: neither the tree nor the sync.
    if (message?.type === 'settings-take') {
      return answer(() => takeWaitingSettings(picksOf(message.picks)));
    }
    if (message?.type === 'settings-keep') {
      return answer(() => keepOwnSettings(picksOf(message.picks)));
    }
    // Also before the sync has started: the settings go at once, the rest follows with it.
    if (message?.type === 'forget-places') {
      return answer(() =>
        forgetPlaces(forgetRequestOf(message), {
          engine: state.syncEngine,
          folderKept: async () => (await loadSyncFolder()) !== undefined,
          clearFolder: clearSyncFolder,
          clearKey: clearSyncKey,
          pageText: () => searchPageTextSetting.getValue(),
          granted: async () =>
            grantedAccess(
              await browser.permissions
                .getAll()
                // ignore: unknown counts as nothing granted; the next session's sweep gives it back.
                .catch(() => ({ origins: [] })),
              browser.runtime.getManifest().permissions ?? [],
            ),
          remove: (entry) => browser.permissions.remove(removalOf(entry)),
          fixed: browser.runtime.getManifest().host_permissions ?? [],
          firefox: isFirefox,
          log,
        }),
      );
    }
    if (!state.syncEngine) return;
    const engine = state.syncEngine;
    // Checked: the settings page is outside the background.
    if (isDevMenuMessage(message)) return devMenu(message);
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
  };
  browser.runtime.onMessage.addListener(ownMessagesOnly(ownPage, settingsRequest));

  const acceptView = (port: Browser.runtime.Port) => {
    views.add(port);
    port.onDisconnect.addListener(() => {
      views.delete(port);
      panelWindows.forget(port);
      // Its questions from the browser's menu count as no, after what it sent before.
      enqueue(() => linkMenu.viewClosed(port));
    });
    port.onMessage.addListener(({ ask, ...sent }: SentByView) => {
      const message = sent as FromViewMessage;
      if (message.type === 'panel-window') {
        panelWindows.announce(port, message.windowId, port.sender?.tab !== undefined);
        // After the tree, which goes out in the queue: the panel knows the entry then.
        enqueue(() => {
          if (!panelWindows.portsIn(message.windowId).includes(port)) return;
          const waiting = forPanel.take(message.windowId, Date.now());
          if (waiting) tellView(port, waiting);
        });
        return;
      }
      // Receiving the message is all a ping is for.
      if (message.type === 'ping') return;
      log('view', describeMessage(message as unknown as Record<string, unknown>));
      enqueue(
        async () =>
          (await viewMessages.askBeforeOpening(message, port))
            ? undefined
            : viewMessages.handleViewMessage(message, port),
        ask,
        port,
      );
      // A turn of its own, after the save.
      if (answeredWithDone(message)) enqueue(() => tellView(port, { type: 'done' }));
    });
    enqueue(async () => {
      // Not started (the database did not open, or no tree came of it): only what went wrong.
      if (!(state.sync as TreeSync | undefined)) {
        port.postMessage(noTreeMessage(startNotices));
        return;
      }
      const snapshot: ToViewMessage = { type: 'snapshot', nodes: [...state.sync.tree.all()] };
      port.postMessage(snapshot);
      // Something to say from the start (a healed tree): to the first view.
      for (const message of startNotices.splice(0)) {
        port.postMessage({ type: 'notice', message } satisfies ToViewMessage);
      }
      if (lostBefore) {
        lostBefore = false;
        saveMarker.shown();
      }
      // Saving fails right now: said to every view that opens, until it works again.
      const failing = commit.failingNotice;
      if (failing) port.postMessage({ type: 'notice', message: failing } satisfies ToViewMessage);
      // A view that opens wants the others' trees fresh.
      state.syncEngine?.refresh();
      const { openOnOthers, nextOpening } = state;
      for (const message of goingOnNow({
        remotes: allRemotes(),
        openOnOthers,
        nextOpening,
        titles: titles.progress(),
      })) {
        port.postMessage(message);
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
  };
  browser.runtime.onConnect.addListener(ownPortsOnly(TREE_VIEW_PORT, ownPage, acceptView));

  /** The diagnostic log with the tree as it is now, ready to be saved as a file. */
  function diagnosticsFile(): DiagnosticsFile {
    return diagnosticsFileOf(diagnostics.all(), state.sync.tree.all(), commit, {
      version: appVersion(),
      userAgent: navigator.userAgent,
      now: Date.now(),
      leftOut: inPrivateList(state.sync.tree.map, (id) => listsCtl.keptPrivate(id)),
    });
  }

  return { beforeUpdate: updates.update };
}
