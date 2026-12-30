import type { DeletionAsk } from './lists/registry';
import type { WindowLabelMode } from './tree/labels';
import type { Locale } from './i18n/locale';
import type { PrivateCloseMode } from './private-windows';
import { DEFAULT_QUICK_SORT, type QuickSort } from './tree/quick-list';
import { DEFAULT_LINK_RECENT } from './tree/link-targets';
import type { CustomColors, Theme } from './themes';
import { UNLIMITED_ARCHIVE } from './tree/sync';
import type { ListInfo } from './tree/lists';
import type { IncomingJoin, OutgoingJoin } from './background/list-join';
import type { DeviceId } from './guards';
import type { NoteRun, NoteWriters } from './shared/presence';
import { MAIN_LIST, PRIVATE_LIST, type ListId } from './tree/types';
import type { LabChoices } from './labs';
import type { CleanupJobs } from './lists/backup-cleanups';
import { PROFILE_DEFAULT } from './profile';

export { UNLIMITED_ARCHIVE };

/**
 * User settings. They live in `storage.local`; the background script and every open
 * page watch them, so a change applies right away.
 */

/** A stored value that can be read and written whole. */
export interface StoredValue<T> {
  getValue(): Promise<T>;
  setValue(value: T): Promise<void>;
}

const editing = new WeakMap<object, Promise<unknown>>();

/**
 * Changes a stored value as it is at that moment, never as it was read before some await:
 * read and written with nothing of this context in between, the edits of one value one
 * after the other. A change that gives `now` itself back writes nothing. Gives the value
 * as it is afterwards. For state that several steps change (a round of the sync and the
 * user in the settings, say): writing back a copy read earlier would undo what changed
 * meanwhile.
 */
export function editValue<T>(item: StoredValue<T>, change: (now: T) => T): Promise<T> {
  const step = (editing.get(item) ?? Promise.resolve()).then(async () => {
    const now = await item.getValue();
    const next = change(now);
    if (next !== now) await item.setValue(next);
    return next;
  });
  // A failed edit fails its caller, not the next one.
  editing.set(
    item,
    // ignore: a failed edit fails its caller, not the next one.
    step.catch(() => undefined),
  );
  return step;
}

/**
 * Changes from another device that wait for the user (decision 0013): only settings, with
 * their time and the device's name. Read through `waitingOf` (`settings-waiting.ts`).
 */
export const settingsWaiting = storage.defineItem<Record<string, unknown>>(
  'local:settingsWaiting',
  { fallback: {} },
);

/** Changes the user chose not to take ("keep mine"): the time of each. Read through `refusedOf`. */
export const settingsRefused = storage.defineItem<Record<string, unknown>>(
  'local:settingsRefused',
  { fallback: {} },
);

export const MAX_ARCHIVE_SIZE = 500;

/**
 * How many windows closed in the browser the archive keeps. 0 turns the archive off,
 * `UNLIMITED_ARCHIVE` (-1) keeps all of them.
 */
/**
 * The archive size chosen last for a list: a new list starts with it. No setting of
 * its own; the size is set at each list.
 */
export const lastArchiveSizeSetting = storage.defineItem<number | null>(
  'local:lastListArchiveSize',
  { fallback: null },
);

/** Whether the tree window opens when the browser starts. */
export const autostartSetting = storage.defineItem<boolean>('local:autostart', {
  fallback: true,
});

/**
 * Whether Tab-Bat closes the browser's empty start window (only the new tab) at a browser
 * start, as soon as its own window or one it opened at start is open (`emptyStartWindow` in
 * `tree/start-windows.ts`).
 */
export const closeStartWindowSetting = storage.defineItem<boolean>('local:closeStartWindow', {
  fallback: false,
});

/**
 * Whether the tree has said once that Tab-Bat closed the empty start window. Of this device;
 * set only after the hint reached the tree window.
 */
export const startWindowHintShownSetting = storage.defineItem<boolean>(
  'local:startWindowHintShown',
  { fallback: false },
);

/**
 * How long movements in the interface take: as the system asks (no movement with
 * "reduce motion"), none, short or normal.
 */
export const MOTION_CHOICES = ['system', 'normal', 'short', 'off'] as const;
export type MotionChoice = (typeof MOTION_CHOICES)[number];

export const motionSetting = storage.defineItem<MotionChoice>('local:motion', {
  fallback: 'system',
});

/** How the quick list is sorted. */
export const quickSortSetting = storage.defineItem<QuickSort>('local:quickSort', {
  fallback: DEFAULT_QUICK_SORT,
});

/** What happens when a private window closes: it goes, or Tab-Bat offers to keep it. */
export const privateCloseSetting = storage.defineItem<PrivateCloseMode>('local:privateClose', {
  fallback: 'discard',
});

/** From how many tabs opening at once Tab-Bat asks first; 0 never asks. */
export const OPEN_WARNING_DEFAULT = 50;
export const MAX_OPEN_WARNING = 10_000;

/**
 * How many tabs a change from another device opens, or sends to another address, at once at
 * most: from where opening asks first, or that default where the user never wants to be
 * asked (that is about the user's own opening, not someone else's).
 */
export const followLimit = (openWarning: number): number =>
  openWarning > 0 ? openWarning : OPEN_WARNING_DEFAULT;

export const openWarningSetting = storage.defineItem<number>('local:openWarningTabs', {
  fallback: OPEN_WARNING_DEFAULT,
});

/** A whole number between 0 and `MAX_OPEN_WARNING`, or undefined for anything else. */
export function parseOpenWarning(value: unknown): number | undefined {
  const count = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(count)) {
    return undefined;
  }
  return Math.max(0, Math.min(MAX_OPEN_WARNING, Math.floor(count)));
}

/**
 * Whether the quick list shows as a popup at the toolbar button: a click on the
 * button and the keyboard shortcut open it there. Otherwise both open the tree window, and
 * the shortcut opens the quick list in it.
 */
export const quickListPopupSetting = storage.defineItem<boolean>('local:quickListPopup', {
  fallback: true,
});

/**
 * The badge on the toolbar icon: a "!" when the sync needs attention (on by default: it is a
 * warning, seen also with the Tab-Bat window closed), and the number of open tabs (off by
 * default). The "!" wins; a failed save shows one whatever these say
 * (`src/lib/toolbar-badge.ts`).
 */
export const badgeSyncSetting = storage.defineItem<boolean>('local:badgeSync', {
  fallback: true,
});
export const badgeTabsSetting = storage.defineItem<boolean>('local:badgeTabs', {
  fallback: false,
});

/**
 * Whether a blank new tab (Ctrl+T) goes below the current one and right next to it in the
 * tab strip. Otherwise it goes to the end of the window, as the browser puts it. The
 * shortcut "new tab, the other way" does the opposite. Ctrl+T itself cannot be taken over.
 */
export const newTabBelowSetting = storage.defineItem<boolean>('local:newTabBelow', {
  fallback: false,
});

/**
 * Whether the browser's menu on a link offers "Tab-Bat: Add link to ›" (`link-targets.ts`).
 */
export const linkMenuSetting = storage.defineItem<boolean>('local:linkMenu', {
  fallback: true,
});

/**
 * Whether the browser's menu on a page offers "Tab-Bat: Add this page
 * to ›", with the targets of "Add link to". A setting of its own: this menu shows on every
 * right-click in a page, far more often than the one on links.
 */
export const pageMenuSetting = storage.defineItem<boolean>('local:pageMenu', {
  fallback: true,
});

/**
 * Whether the browser's menu on a page offers "Tab-Bat: Move this tab to ›", with the targets
 * of "Add link to": the page's tab moves there, as dropping it at the target's end does.
 */
export const moveMenuSetting = storage.defineItem<boolean>('local:moveMenu', {
  fallback: true,
});

/**
 * How many targets used last the browser's menus on links and pages and "Move ›" in the tree
 * show at their top (0 to 10).
 */
export const linkMenuRecentSetting = storage.defineItem<number>('local:linkMenuRecent', {
  fallback: DEFAULT_LINK_RECENT,
});

/**
 * The targets of those menus used last on this device, newest first: ids of windows and groups
 * of normal lists only (read through `usedTargetsOf`), one history for adding links and pages
 * and for moving tabs. Not a setting the user sets.
 */
export const linkTargetsUsedSetting = storage.defineItem<unknown>('local:linkTargetsUsed', {
  fallback: [],
});

/**
 * Whether the tabs below a tab dragged in the tab strip come along. Otherwise the
 * browser decides and the tree follows: they take its old place.
 */
export const arrangeTabStripSetting = storage.defineItem<boolean>('local:arrangeTabStrip', {
  fallback: false,
});

/** Whether a single or a double click opens an entry or brings it to the front. */
export const CLICK_MODES = ['single', 'double'] as const;
export type ClickMode = (typeof CLICK_MODES)[number];

export const clickModeSetting = storage.defineItem<ClickMode>('local:clickMode', {
  fallback: 'double',
});

/** How unnamed windows are labelled: their sites, their sites' icons, or the active tab. */
export const windowLabelSetting = storage.defineItem<WindowLabelMode>('local:windowLabel', {
  fallback: 'domains',
});

/**
 * What the tree shows where dragged entries would land, besides the mark: nothing more
 * (`off`), a faint copy of them as a row of its own (`preview`), or an empty placeholder in
 * the accent color (`placeholder`); the rows below make room for both.
 */
export const DROP_PREVIEW_MODES = ['off', 'preview', 'placeholder'] as const;
export type DropPreviewMode = (typeof DROP_PREVIEW_MODES)[number];

export const dropPreviewSetting = storage.defineItem<DropPreviewMode>('local:dropPreview', {
  fallback: 'off',
});

/** A stored preview choice as one this version has, else the default (a newer version's). */
export function dropPreviewOf(value: unknown): DropPreviewMode {
  return (DROP_PREVIEW_MODES as readonly unknown[]).includes(value)
    ? (value as DropPreviewMode)
    : dropPreviewSetting.fallback;
}

/**
 * How the tree shows the block (window or entry) dragged entries would land in, once the
 * pointer stayed on it for a moment: not at all, tinted, with a bar at its indent along its
 * rows, or with the bar and a lighter tint.
 */
export const DROP_BLOCK_MODES = ['off', 'tint', 'bar', 'barTint'] as const;
export type DropBlockMode = (typeof DROP_BLOCK_MODES)[number];

export const dropBlockSetting = storage.defineItem<DropBlockMode>('local:dropBlock', {
  fallback: 'off',
});

/** A stored block choice as one this version has, else the default (a newer version's). */
export function dropBlockOf(value: unknown): DropBlockMode {
  return (DROP_BLOCK_MODES as readonly unknown[]).includes(value)
    ? (value as DropBlockMode)
    : dropBlockSetting.fallback;
}

/**
 * A whole number between 0 and `MAX_ARCHIVE_SIZE`, `UNLIMITED_ARCHIVE` for any negative
 * number, or undefined for anything that is not a number.
 */
export function parseArchiveSize(value: unknown): number | undefined {
  const size = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(size)) {
    return undefined;
  }
  if (size < 0) return UNLIMITED_ARCHIVE;
  return Math.min(MAX_ARCHIVE_SIZE, Math.floor(size));
}

/**
 * What opening a window that is only partly open does: open its saved tabs as well
 * (`open-all`), or only bring it to the front (`focus`).
 */
export const PARTIAL_WINDOW_MODES = ['open-all', 'focus'] as const;
export type PartialWindowMode = (typeof PARTIAL_WINDOW_MODES)[number];

export const partialWindowSetting = storage.defineItem<PartialWindowMode>('local:partialWindow', {
  fallback: 'open-all',
});

/**
 * How a saved window opens: every tab loads (`load`), or only the active one, the others
 * unloaded until they come to the front (`unloaded`; see `opensUnloaded`).
 */
export const OPEN_LOAD_MODES = ['load', 'unloaded'] as const;
export type OpenLoadMode = (typeof OPEN_LOAD_MODES)[number];

export const openLoadSetting = storage.defineItem<OpenLoadMode>('local:openLoad', {
  fallback: 'load',
});

/**
 * With only the active tab loading (`unloaded` above): whether the tabs marked "Open with the
 * window" load too, where the mark counts (see `windowLoads`). Without effect otherwise.
 */
export const openLoadMarkedSetting = storage.defineItem<boolean>('local:openLoadMarked', {
  fallback: true,
});

/**
 * Open tabs moved into a saved window: the window opens with them (and, with `open-all`,
 * its other tabs too), or they close and stay saved there (`close`).
 */
export const MOVE_INTO_SAVED_MODES = ['open-moved', 'open-all', 'close'] as const;
export type MoveIntoSavedMode = (typeof MOVE_INTO_SAVED_MODES)[number];

export const moveIntoSavedSetting = storage.defineItem<MoveIntoSavedMode>('local:moveIntoSaved', {
  fallback: 'open-moved',
});

/** How often (in minutes) Tab-Bat saves an automatic backup; also on every browser start. */
export const BACKUP_INTERVALS = [15, 60, 360, 1440] as const;

export const backupIntervalSetting = storage.defineItem<number>('local:backupInterval', {
  fallback: 60,
});

/** How many automatic backups Tab-Bat keeps; older ones are deleted. */
export const MAX_BACKUPS_KEPT = 200;

/** A backup into the download folder: how often, how many stay, when the last one was. */
export const downloadBackupSetting = storage.defineItem<'off' | 'daily' | 'weekly'>(
  'local:downloadBackup',
  { fallback: 'off' },
);
export const downloadBackupKeepSetting = storage.defineItem<number>('local:downloadBackupKeep', {
  fallback: 10,
});
/** Why the last download backup did not complete, until one does. */
export const downloadBackupErrorSetting = storage.defineItem<string | null>(
  'local:downloadBackupError',
  { fallback: null },
);
export const downloadBackupLastSetting = storage.defineItem<number | null>(
  'local:downloadBackupLast',
  { fallback: null },
);

export const backupsKeptSetting = storage.defineItem<number>('local:backupsKept', {
  fallback: 20,
});

/** A whole number between 1 and `MAX_BACKUPS_KEPT`, or undefined for anything else. */
export function parseBackupsKept(value: unknown): number | undefined {
  const count = Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(count)) {
    return undefined;
  }
  return Math.max(1, Math.min(MAX_BACKUPS_KEPT, Math.floor(count)));
}

export type { Theme };

/** A colour preset (see lib/themes.ts), or light and dark as the system says. */
export const themeSetting = storage.defineItem<Theme>('local:theme', {
  fallback: 'system',
});

/** Colours the user changed, per preset. */
export const customColorsSetting = storage.defineItem<CustomColors>('local:themeColors', {
  fallback: {},
});

/** The language of the interface: the browser's, or a fixed one. */
export type LanguageChoice = 'browser' | Locale;

export const languageSetting = storage.defineItem<LanguageChoice>('local:language', {
  fallback: 'browser',
});

/** How often (in days) Tab-Bat suggests cleaning up old tabs; 0 never (see lib/tree/cleanup.ts). */
export const CLEANUP_INTERVALS = [0, 7, 30, 90, 365] as const;

export const cleanupIntervalSetting = storage.defineItem<number>('local:cleanupInterval', {
  fallback: 30,
});

/** After how many days without use a saved tab counts as old. */
export const CLEANUP_AGES = [90, 180, 365, 730, 1095] as const;

export const cleanupAgeSetting = storage.defineItem<number>('local:cleanupAge', {
  fallback: 365,
});

/** When the tree window last suggested a clean-up; set on the first start, so it waits. */
export const cleanupLastPrompt = storage.defineItem<number | null>('local:cleanupLastPrompt', {
  fallback: null,
});

/**
 * How the search shows its matches: as a filter (only matches and their windows) or in
 * context (the whole list, matches highlighted, Next/Previous jumps between them).
 */
export const SEARCH_MODES = ['filter', 'context'] as const;
export type SearchMode = (typeof SEARCH_MODES)[number];

export const searchModeSetting = storage.defineItem<SearchMode>('local:searchMode', {
  fallback: 'filter',
});

/** Search in one's own words: filler words drop out, typos count, best matches first. */
export const searchWordsSetting = storage.defineItem<boolean>('local:searchWords', {
  fallback: true,
});

/** Search the text of pages; needs access to all pages, asked for when switched on. */
export const searchPageTextSetting = storage.defineItem<boolean>('local:searchPageText', {
  fallback: false,
});

/**
 * Docking: the tree window at the left edge of its screen (`tree`), and with `all`
 * the browser windows on that screen next to it as well.
 */
export const DOCK_MODES = ['off', 'tree', 'all'] as const;
export type DockMode = (typeof DOCK_MODES)[number];

export const dockModeSetting = storage.defineItem<DockMode>('local:dockMode', {
  fallback: 'off',
});

/** The docked tree window's width for each screen size ("1920x1040"), as the user set it. */
export const dockWidthsSetting = storage.defineItem<Record<string, number>>('local:dockWidths', {
  fallback: {},
});

/** Where sync files go. */
export type SyncTarget = 'webdav' | 'local';

/** Where the tree goes for backups and for the other computers to see. */
export interface SyncSettings {
  /** The WebDAV switch: shown to set up; it sends only once connected (`target`). */
  webdav?: boolean;
  /** The switch of the local folder, as for WebDAV. */
  local?: boolean;
  /** The target connected last (before 0.28.1 the only one). */
  target: 'off' | SyncTarget;
  /** The targets set up (0.28.1): all that are switched on are used side by side. */
  connected?: SyncTarget[];
  /** When the key was last changed here; a change makes everything go up again. */
  keyChangedAt?: number;
  /** WebDAV: the address of a folder the user may write to, and the login. */
  url: string;
  user: string;
  password: string;
  /** The folder for Tab-Bat inside it. */
  folder: string;
  /** How this computer is shown on the others. */
  machineName: string;
  /** End-to-end encryption: none, a generated key (recovery code) or a passphrase. */
  encryption: 'none' | 'key' | 'passphrase';
}

export const syncSetting = storage.defineItem<SyncSettings>('local:sync', {
  fallback: {
    target: 'off',
    url: '',
    user: '',
    password: '',
    folder: 'Tab-Bat',
    machineName: '',
    // The recommended choice is the one already picked.
    encryption: 'key',
  },
});

/** The targets set up, whether switched on or not. */
export function connectedTargets(
  settings: Pick<SyncSettings, 'connected' | 'target'>,
): SyncTarget[] {
  return settings.connected ?? (settings.target === 'off' ? [] : [settings.target]);
}

/** The targets sync uses: each switched on and set up. */
export function syncTargets(settings: SyncSettings): SyncTarget[] {
  return connectedTargets(settings).filter((target) =>
    target === 'webdav'
      ? settings.webdav !== false && Boolean(settings.url)
      : settings.local !== false,
  );
}

/** Whether sync runs at all. */
export function syncActive(settings: SyncSettings): boolean {
  return syncTargets(settings).length > 0;
}

/** This computer's id in the sync target; stays when it is renamed. */
export const machineIdSetting = storage.defineItem<string | null>('local:machineId', {
  fallback: null,
});

/** How the last sync went, for the settings and the tree window. */
export interface SyncStatus {
  lastUpload?: number;
  lastFetch?: number;
  lastBackup?: number;
  /** The first problem, for the heading; `errors` has them per target. */
  error?: string;
  /**
   * Per target, and two of the lists in all of them: `locked`, a list locked here (only the
   * user gets past it), and `lists`, any other (packs that wait, a list that failed); and
   * `key`, of the key on this device. Each its own, so that one does not hide the other.
   */
  errors?: Partial<Record<SyncTarget | 'server' | 'lists' | 'locked' | 'key', string>>;
  /** When the last round that ended with a problem ended: the time `error` is from. */
  failedAt?: number;
  /**
   * A round running now: since when, and the places it goes to. Read through `syncState`
   * (`src/lib/sync/sync-state.ts`), which does not trust it past a bound: a background that
   * stopped in the middle of a round leaves it behind.
   */
  syncing?: { since: number; places: (SyncTarget | 'server')[] };
  /** Per place (0.37.4): when it was last synced with, and when it last got a backup. */
  places?: Partial<Record<SyncTarget | 'server', PlaceStatus>>;
}

export interface PlaceStatus {
  lastSync?: number;
  lastBackup?: number;
  /** When a round last failed at this place: the time its entry in `errors` is from. */
  failedAt?: number;
  /** The server only: the live connection was refused several times in a row. */
  liveRefused?: boolean;
}

export const syncStatusSetting = storage.defineItem<SyncStatus>('local:syncStatus', {
  fallback: {},
});

/**
 * Removed devices, here or on another device: their packs are no longer waited for, and
 * their notes up to this time (their own `seenAt`; before, the time of the removal) are not
 * shown. A newer note brings the device back.
 */
export const removedDevicesSetting = storage.defineItem<Record<DeviceId, number>>(
  'local:removedDevices',
  { fallback: {} },
);

/**
 * When this installation last wrote its note into `devices/` (to notice a shared id). After a
 * crash of the computer it may be older than that note.
 */
export const lastWriteSetting = storage.defineItem<number | null>('local:presenceLastWrite', {
  fallback: null,
});

/** The browser sessions this installation wrote its notes in, and a note it does not know. */
export const noteWritersSetting = storage.defineItem<NoteWriters>('local:presenceWriters', {
  fallback: { runs: [] },
});

/**
 * This browser session in this installation's notes: a random id, and where it wrote them. In
 * the session storage: it outlasts a restart of the background and is never in a copied
 * profile.
 */
export const noteRunItem = storage.defineItem<NoteRun | null>('session:presenceRun', {
  fallback: null,
});

/** Moving between private and normal windows reloads them; asked about each time unless this is set. */
export const privateMoveNoAskSetting = storage.defineItem<boolean>('local:privateMoveNoAsk', {
  fallback: false,
});

/** Moving or copying out of a private list into another is asked about each time unless this is set. */
export const privateLeaveNoAskSetting = storage.defineItem<boolean>('local:privateLeaveNoAsk', {
  fallback: false,
});

/** The settings that travel, by their storage key; see `portable-settings.ts`. */
const PORTABLE_ITEMS = {
  clickMode: clickModeSetting,
  quickListPopup: quickListPopupSetting,
  newTabBelow: newTabBelowSetting,
  arrangeTabStrip: arrangeTabStripSetting,
  linkMenu: linkMenuSetting,
  linkMenuRecent: linkMenuRecentSetting,
  pageMenu: pageMenuSetting,
  moveMenu: moveMenuSetting,
  openWarningTabs: openWarningSetting,
  partialWindow: partialWindowSetting,
  openLoad: openLoadSetting,
  openLoadMarked: openLoadMarkedSetting,
  quickSort: quickSortSetting,
  theme: themeSetting,
  themeColors: customColorsSetting,
  language: languageSetting,
  motion: motionSetting,
  windowLabel: windowLabelSetting,
  dropPreview: dropPreviewSetting,
  dropBlock: dropBlockSetting,
  autostart: autostartSetting,
  closeStartWindow: closeStartWindowSetting,
  badgeSync: badgeSyncSetting,
  badgeTabs: badgeTabsSetting,
  searchMode: searchModeSetting,
  searchWords: searchWordsSetting,
  searchPageText: searchPageTextSetting,
  backupInterval: backupIntervalSetting,
  backupsKept: backupsKeptSetting,
  dockMode: dockModeSetting,
  privateClose: privateCloseSetting,
  privateMoveNoAsk: privateMoveNoAskSetting,
  privateLeaveNoAsk: privateLeaveNoAskSetting,
  moveIntoSaved: moveIntoSavedSetting,
  cleanupInterval: cleanupIntervalSetting,
  cleanupAge: cleanupAgeSetting,
} as const;

export const PORTABLE_ITEM_KEYS = Object.keys(PORTABLE_ITEMS);

/**
 * The settings a reset sets back to their default: those that travel, and the device-only
 * ones that belong to a section with them (the backup into the download folder). Never the
 * lists, the storage locations and their key, the device's name or window positions, and
 * nothing whose "default" is the browser's permission (the Firefox containers).
 */
const RESETTABLE_ITEMS = {
  ...PORTABLE_ITEMS,
  downloadBackup: downloadBackupSetting,
  downloadBackupKeep: downloadBackupKeepSetting,
} as const;

export type ResettableKey = keyof typeof RESETTABLE_ITEMS;

export const isResettableKey = (key: string): key is ResettableKey =>
  Object.hasOwn(RESETTABLE_ITEMS, key);

/** The default of a setting a reset sets back. */
export const defaultOf = (key: ResettableKey): unknown => RESETTABLE_ITEMS[key].fallback;

/** Some settings a reset sets back, as they are in effect here: as set, else their default. */
export async function resettableValues(
  keys: readonly ResettableKey[],
): Promise<Partial<Record<ResettableKey, unknown>>> {
  const entries = await Promise.all(
    keys.map(async (key) => [key, await RESETTABLE_ITEMS[key].getValue()] as const),
  );
  return Object.fromEntries(entries);
}

/** Calls `changed` whenever one of these settings changes; gives back what stops it. */
export function watchResettable(keys: readonly ResettableKey[], changed: () => void): () => void {
  const stops = keys.map((key) =>
    (RESETTABLE_ITEMS[key] as { watch: (cb: () => void) => () => void }).watch(changed),
  );
  return () => stops.forEach((stop) => stop());
}

/**
 * Sets settings back to their defaults by writing the default: only removing them would
 * leave nothing for the sync to send, and the old value would stay elsewhere. A key that
 * is not one of the settings a reset sets back is left out.
 */
export async function resetToDefaults(keys: readonly string[]): Promise<void> {
  const defaults = keys
    .filter(isResettableKey)
    .map((key) => ({ key: `local:${key}` as const, value: defaultOf(key) }));
  // In one write, so in one change event: the background notes all their times in one step.
  if (defaults.length > 0) await storage.setItems(defaults);
}

/** The settings that travel as they are in effect here: as set, else their default. */
export async function effectivePortableSettings(): Promise<Record<string, unknown>> {
  const entries = await Promise.all(
    Object.entries(PORTABLE_ITEMS).map(async ([key, item]) => [key, await item.getValue()]),
  );
  return Object.fromEntries(entries);
}

/**
 * Rooms: the Tab-Bat server, and the room this installation belongs to. Its tree is
 * the room's tree then, shared with the other members.
 */
export interface ServerConfig {
  /** The Tab-Bat server; `enabled: false` keeps it set up but unused (0.37.2). */
  server?: { url: string; token: string; enabled?: boolean };
}

/**
 * The lists: id and name, in their order. The first list holds everything that was
 * there before lists existed; its empty name shows as "My list".
 */
export const listsSetting = storage.defineItem<ListInfo[]>('local:lists', {
  fallback: [{ id: MAIN_LIST, name: '' }],
});

/** How a list is loaded on this computer; a list missing here is active. */
export type ListStatus = 'active' | 'passive' | 'unloaded';

export const LIST_STATUSES: readonly ListStatus[] = ['active', 'passive', 'unloaded'];

/**
 * Private lists whose key here no longer opens them: kept, but locked until the new
 * key is entered or the list is left. Written by the sync, shown in the settings.
 */
/** When a key entered for a private list turned out to open none of them. */
export const listKeyWrongSetting = storage.defineItem<number>('local:listKeyWrong', {
  fallback: 0,
});

/**
 * Lists deleted on another device that are in use here: kept until the user decides
 * in the settings, to delete them here too or to keep them (for everyone).
 */
export const listDeletionAsksSetting = storage.defineItem<DeletionAsk[]>('local:listDeletionAsks', {
  fallback: [],
});

export const lockedListsSetting = storage.defineItem<string[]>('local:lockedLists', {
  fallback: [],
});

/**
 * Lists that arrived on this device not loaded after its setup, and that the quiet note on
 * them was not closed for and no status was chosen for yet: ids only, never a name (decision
 * 0008). Written by the background alone; read through `arrivedHere` (`lists/arrived.ts`).
 */
export const arrivedListsSetting = storage.defineItem<ListId[]>('local:arrivedLists', {
  fallback: [],
});

/**
 * Per list locked here, the time of the sealed description that locked it: the lock holds
 * until a description that opens here is newer, also through rounds that do not reach the
 * place holding it (`withHeldLocks` in `src/lib/lists/registry.ts`).
 */
export const lockedListsAtSetting = storage.defineItem<Record<string, number>>(
  'local:lockedListsAt',
  { fallback: {} },
);

export const listStatusSetting = storage.defineItem<Record<ListId, ListStatus>>(
  'local:listStatus',
  { fallback: {} },
);

/** Where new windows go that no other window of a list opened (browser start, other programs). */
export const defaultListSetting = storage.defineItem<ListId>('local:defaultList', {
  fallback: MAIN_LIST,
});

/** Lists whose key changed here and whose old events still have to leave the places. */
export const listsRekeyedSetting = storage.defineItem<ListId[]>('local:listsRekeyed', {
  fallback: [],
});

/**
 * Lists whose key change waits, as the last sync round found them: its record does not hold
 * what the storage locations hold, so nothing of the list goes out. Per list, whether the
 * storage locations hold it private (what the list becomes here if the change is cancelled).
 */
export const listsRekeyWaitingSetting = storage.defineItem<Record<string, boolean>>(
  'local:listsRekeyWaiting',
  { fallback: {} },
);

/**
 * Lists made private still to be taken out of this device's older backups, per list: which
 * storage locations still wait, and the request for the other devices (ids only, see
 * `src/lib/lists/backup-cleanups.ts`). Changed only by edits.
 */
export const backupCleanupsSetting = storage.defineItem<CleanupJobs>('local:backupCleanups', {
  fallback: {},
});

/** Requests to join private lists: this device's own, and those of other devices. */
export const listJoinsSetting = storage.defineItem<OutgoingJoin[]>('local:listJoins', {
  fallback: [],
});
export const listRequestsSetting = storage.defineItem<IncomingJoin[]>('local:listRequests', {
  fallback: [],
});

/** Where new private windows go: the private windows (never stored), or a private list set to open privately. */
export const defaultPrivateListSetting = storage.defineItem<ListId>('local:defaultPrivateList', {
  fallback: PRIVATE_LIST,
});

/**
 * The setup in a few steps: asked for after installing (not after an update) and
 * from the settings; it shows at the top of Tab-Bat until done or skipped.
 */
export const setupPendingSetting = storage.defineItem<boolean>('local:setupPending', {
  fallback: false,
});

/**
 * What is new (`news.ts`): the version of an update whose news were not shown yet on this
 * device, or null. Set from `runtime.onInstalled`, forgotten once the line was shown; never
 * set on a fresh install. Not portable: each device shows the news once.
 */
export const newsPendingSetting = storage.defineItem<string | null>('local:newsPendingSince', {
  fallback: null,
});

/**
 * The hidden developer menu (decision 0021): opened on this device by clicking the version
 * on the settings page, until it is switched off in the menu itself. Not portable.
 */
export const devMenuSetting = storage.defineItem<boolean>('local:devMenu', { fallback: false });

/**
 * The test list the developer menu filled with many windows and tabs, to take it away again;
 * null when there is none. Stored only after the list is filled (the work first).
 */
export const devTestListSetting = storage.defineItem<string | null>('local:devTestList', {
  fallback: null,
});

/**
 * The developer menu's "Include sample news" (decision 0021): while true, the line of what is
 * new and the help's list take two made-up milestones along, on this device. Switched off
 * with "Hide the developer menu". Not portable.
 */
export const devNewsSamplesSetting = storage.defineItem<boolean>('local:devNewsSamples', {
  fallback: false,
});

/**
 * Firefox: the offer to open saved tabs in their container was answered (switched on there, or
 * closed), or the switch in the settings was used. It is not made again on this device.
 */
export const containerOfferAnsweredSetting = storage.defineItem<boolean>(
  'local:containerOfferAnswered',
  { fallback: false },
);

/** Tab by tab was switched on once: the hint when locking a window is not needed then. */
export const nextOnCloseKnownSetting = storage.defineItem<boolean>('local:nextOnCloseKnown', {
  fallback: false,
});

/**
 * This profile's name and color, and whether they are shown (`profile.ts`; off by default).
 * Read through `profileOf`. Of this profile only: not portable, so not synced and not in
 * settings files; backups hold no settings. A reset leaves it, as it leaves the device's name.
 */
export const profileSetting = storage.defineItem<unknown>('local:profile', {
  fallback: PROFILE_DEFAULT,
});

/** Lists hidden on this computer: not loaded, and folded away in the settings. */
export const hiddenListsSetting = storage.defineItem<ListId[]>('local:hiddenLists', {
  fallback: [],
});

/** Lists whose head is collapsed on this computer. */
export const collapsedListsSetting = storage.defineItem<ListId[]>('local:collapsedLists', {
  fallback: [],
});

/** The Tab-Bat server; stored under its old key from the rooms, so it stays. */
export const serverSetting = storage.defineItem<ServerConfig>('local:rooms', { fallback: {} });

/**
 * Whether the tab in front of a window of a list open on several devices follows along:
 * it goes out from here and is taken over here. Off by default. The storage key
 * is still the one from the rooms, so that the choice stays.
 */
export const followActiveTabSetting = storage.defineItem<boolean>('local:roomsMirrorActive', {
  fallback: false,
});

/**
 * Labs: the experiments switched on or off by hand on this device (see `labs.ts`). Read
 * through `labsOf`, which checks it and fills in the defaults. Not portable: it stays here.
 */
export const labsSetting = storage.defineItem<LabChoices>('local:labs', { fallback: {} });
