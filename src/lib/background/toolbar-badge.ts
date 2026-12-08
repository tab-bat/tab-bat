/**
 * Keeps the toolbar icon's badge and tooltip up to date (`src/lib/toolbar-badge.ts` decides
 * them): a failed save from the queue, the sync's state and the two settings from storage,
 * the number of open tabs from the tree. The badge and the tooltip are each written only when
 * they change, and the tabs are counted at most once per `BADGE_COUNT_DELAY_MS` however many changes come,
 * and only while the count is shown. Nothing of it is stored: the badge lives in the
 * browser's memory only.
 */
import { errorForLog } from '../diagnostics';
import { applyLanguageChoice, intlLocale } from '../i18n/locale';
import {
  badgeSyncSetting,
  badgeTabsSetting,
  languageSetting,
  serverSetting,
  syncSetting,
  syncStatusSetting,
  type ServerConfig,
  type SyncSettings,
  type SyncStatus,
} from '../settings';
import { syncNeedsAttention, syncProblemLines } from '../sync/sync-state';
import { badgeOf, type Badge } from '../toolbar-badge';

/** How long tree changes gather before the open tabs are counted again. */
export const BADGE_COUNT_DELAY_MS = 500;

export interface ToolbarBadgeDeps {
  /** Writes the badge's text and colour into the browser; may fail. */
  apply(badge: Badge): Promise<void>;
  /** Writes the icon's tooltip, the default one for none; may fail. */
  applyTitle(title: string | undefined): Promise<void>;
  /** The open tabs Tab-Bat shows, or undefined before the tree is loaded. */
  openTabs(): number | undefined;
  /** Runs `run` in `ms` (a timer). */
  later(run: () => void, ms: number): void;
  now(): number;
  log(kind: string, data?: Record<string, unknown>): void;
}

/** The sync's side of the badge, as storage has it; each undefined until read. */
export interface SyncInputs {
  status?: SyncStatus;
  settings?: SyncSettings;
  server?: ServerConfig;
}

export interface ToolbarBadge {
  /** Saving fails (or failed before), or works again; resolves once the badge is written. */
  saveFailing(on: boolean): Promise<void>;
  /** The sync's status or its setup changed (only the fields given). */
  syncChanged(inputs: SyncInputs): void;
  /** One of the two settings changed (only those given). */
  settingsChanged(settings: { showSync?: boolean; showTabs?: boolean }): void;
  /** The tree changed: the open tabs are counted again in a moment, if they are shown. */
  treeChanged(): void;
  /** The language of the texts changed: the tooltip is written again in it. */
  languageChanged(): void;
}

const keyOf = (badge: Badge) => `${badge.text}\n${badge.color ?? ''}`;

export function createToolbarBadge(deps: ToolbarBadgeDeps): ToolbarBadge {
  let saveFailing = false;
  const sync: SyncInputs = {};
  let showSync: boolean | undefined;
  let showTabs: boolean | undefined;
  let openTabs: number | undefined;
  let countWaiting = false;
  /** What the browser shows, as last written; undefined: unknown (not written, or failed). */
  let shown: string | undefined;
  let shownTitle: { title?: string } | undefined;
  /** Writes one after another, so that a later badge never lands before an earlier one. */
  let writes: Promise<void> = Promise.resolve();

  /** Whether the sync needs attention and where, or nothing while not all of it is read. */
  const syncInputs = () => {
    if (!sync.status || !sync.settings || !sync.server) return { syncProblem: undefined };
    const now = deps.now();
    const syncProblem = syncNeedsAttention(sync.status, sync.settings, sync.server, now);
    return syncProblem
      ? {
          syncProblem,
          syncLines: syncProblemLines(sync.status, sync.settings, sync.server, now, intlLocale()),
        }
      : { syncProblem };
  };

  function render(): Promise<void> {
    const badge = badgeOf({
      saveFailing,
      ...syncInputs(),
      showSync,
      showTabs,
      openTabs,
    });
    if (!badge) return writes;
    // Written again with the next change; the badge is a hint, the views say the rest.
    const failed = (forget: () => void) => (error: unknown) => {
      forget();
      deps.log('badge-error', { message: errorForLog(error) });
    };
    if (keyOf(badge) !== shown) {
      shown = keyOf(badge);
      writes = writes.then(() => deps.apply(badge).catch(failed(() => (shown = undefined))));
    }
    if (!shownTitle || shownTitle.title !== badge.title) {
      shownTitle = { title: badge.title };
      writes = writes.then(() =>
        deps.applyTitle(badge.title).catch(failed(() => (shownTitle = undefined))),
      );
    }
    return writes;
  }

  function count(): void {
    openTabs = deps.openTabs();
  }

  return {
    saveFailing(on) {
      saveFailing = on;
      return render();
    },
    syncChanged(inputs) {
      Object.assign(sync, inputs);
      void render();
    },
    settingsChanged(settings) {
      if (settings.showSync !== undefined) showSync = settings.showSync;
      if (settings.showTabs !== undefined) {
        showTabs = settings.showTabs;
        // Not counted while hidden: counted now, not from before.
        if (showTabs) count();
        else openTabs = undefined;
      }
      void render();
    },
    treeChanged() {
      if (showTabs !== true || countWaiting) return;
      countWaiting = true;
      deps.later(() => {
        countWaiting = false;
        if (showTabs !== true) return;
        count();
        void render();
      }, BADGE_COUNT_DELAY_MS);
    },
    languageChanged() {
      void render();
    },
  };
}

/**
 * Feeds the badge from storage: the sync's state and setup, the badge's two settings, and
 * the language of its tooltip (applied here too, so that it is in place whichever watcher of
 * it runs first).
 */
export function followBadgeSettings(badge: ToolbarBadge): void {
  const fed = <T>(
    item: { getValue(): Promise<T>; watch(callback: (value: T) => void): unknown },
    feed: (value: T) => void,
  ) => {
    // ignore: not readable: the badge stays as it is until the next change of the setting.
    void item.getValue().then(feed, () => undefined);
    item.watch(feed);
  };
  fed(syncStatusSetting, (status) => badge.syncChanged({ status }));
  fed(syncSetting, (settings) => badge.syncChanged({ settings }));
  fed(serverSetting, (server) => badge.syncChanged({ server }));
  fed(badgeSyncSetting, (showSync) => badge.settingsChanged({ showSync }));
  fed(badgeTabsSetting, (showTabs) => badge.settingsChanged({ showTabs }));
  fed(languageSetting, (choice) => {
    applyLanguageChoice(choice);
    badge.languageChanged();
  });
}
