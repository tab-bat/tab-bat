/**
 * Keeps the toolbar icon's badge up to date (`src/lib/toolbar-badge.ts` decides its text): a
 * failed save from the queue, the sync's state and the two settings from storage, the number
 * of open tabs from the tree. The badge is written only when its text or colour changes, and
 * the tabs are counted at most once per `BADGE_COUNT_DELAY_MS` however many changes come,
 * and only while the count is shown. Nothing of it is stored: the badge lives in the
 * browser's memory only.
 */
import { errorForLog } from '../diagnostics';
import {
  badgeSyncSetting,
  badgeTabsSetting,
  serverSetting,
  syncSetting,
  syncStatusSetting,
  type ServerConfig,
  type SyncSettings,
  type SyncStatus,
} from '../settings';
import { syncNeedsAttention } from '../sync/sync-state';
import { badgeOf, type Badge } from '../toolbar-badge';

/** How long tree changes gather before the open tabs are counted again. */
export const BADGE_COUNT_DELAY_MS = 500;

export interface ToolbarBadgeDeps {
  /** Writes the badge into the browser; may fail. */
  apply(badge: Badge): Promise<void>;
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
  /** Writes one after another, so that a later badge never lands before an earlier one. */
  let writes: Promise<void> = Promise.resolve();

  const syncProblem = () =>
    sync.status && sync.settings && sync.server
      ? syncNeedsAttention(sync.status, sync.settings, sync.server, deps.now())
      : undefined;

  function render(): Promise<void> {
    const badge = badgeOf({
      saveFailing,
      syncProblem: syncProblem(),
      showSync,
      showTabs,
      openTabs,
    });
    if (!badge || keyOf(badge) === shown) return writes;
    shown = keyOf(badge);
    writes = writes.then(() =>
      deps.apply(badge).catch((error: unknown) => {
        // Written again with the next change; the badge is a hint, the views say the rest.
        shown = undefined;
        deps.log('badge-error', { message: errorForLog(error) });
      }),
    );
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
  };
}

/** Feeds the badge from storage: the sync's state and setup, and the badge's two settings. */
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
}
