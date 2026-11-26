/**
 * Settings through Tab-Bat's own sync: a settings file in each storage location, also
 * between Chrome and Firefox. Only the portable settings of the chosen groups, never
 * secrets; per setting the one changed last wins (`reconcileSettings`). The browser's own
 * sync (`storage.sync`) is no longer a route: it is read once more to take its settings
 * over, then Tab-Bat's entries there are removed (`retireBrowserSync`).
 */
import { errorForLog } from '../diagnostics';
import { browser } from 'wxt/browser';
import { openText, sealText, SyncError } from '../sync/format';
import { checkPortable } from '../portable-values';
import { isRecord, own } from '../guards';
import type { SyncStore } from '../sync/store';
import { effectivePortableSettings } from '../settings';
import {
  PORTABLE_GROUP_IDS,
  isPortableKey,
  portableKeys,
  reconcileSettings,
  syncedKey,
  takenUnasked,
  withNewer,
  type PortableGroup,
  type PortableKey,
  type SyncedSetting,
} from '../portable-settings';

/** Whether settings go through Tab-Bat's own sync, which groups. */
export interface SettingsSyncConfig {
  /** Through Tab-Bat's own sync (storage locations); also between Chrome and Firefox. */
  own?: boolean;
  groups: PortableGroup[];
  /**
   * Set by older versions: settings went through the browser's sync. Still read once, to
   * take over what is there (`retireBrowserSync`), then dropped.
   */
  enabled?: boolean;
}

export const settingsSyncConfig = storage.defineItem<SettingsSyncConfig>('local:settingsSync', {
  fallback: { groups: PORTABLE_GROUP_IDS },
});

/** When each portable setting was last changed in this browser. */
export const settingsTimes = storage.defineItem<Record<string, number>>('local:settingsTimes', {
  fallback: {},
});

/** Values just taken from elsewhere: their change is not a change of this browser. */
const applied = new Map<string, string>();

/** Takes settings from Tab-Bat's sync (or the browser's, once) in, with their times. */
export async function applyIncomingSettings(incoming: Record<string, SyncedSetting>) {
  // Only values that fit; `reconcileSettings` checks them already.
  incoming = Object.fromEntries(
    Object.entries(incoming).filter(([key, entry]) => checkPortable(key, entry.v) !== undefined),
  );
  if (Object.keys(incoming).length === 0) return;
  const times = { ...(await settingsTimes.getValue()) };
  for (const [key, entry] of Object.entries(incoming)) {
    if (!isPortableKey(key)) continue;
    applied.set(key, JSON.stringify(entry.v));
    times[key] = entry.t;
  }
  await settingsTimes.setValue(times);
  await browser.storage.local.set(
    Object.fromEntries(Object.entries(incoming).map(([key, entry]) => [key, entry.v])),
  );
}

/**
 * The settings file in Tab-Bat's own sync, one per storage or room: read, the newer
 * ones taken in, the newer ones from here written back (merged, so that nobody's are lost).
 */
export async function syncSettingsFile(
  store: SyncStore,
  path: string,
  key: CryptoKey | undefined,
): Promise<void> {
  const config = await settingsSyncConfig.getValue();
  if (!config.own) return;
  const keys = portableKeys(config.groups);
  const remote = await readSettingsFile(store, path, key);
  if (remote === undefined) return;
  const local = await browser.storage.local.get(keys);
  const times = { ...(await settingsTimes.getValue()) };
  const { toLocal, toSync } = reconcileSettings(keys, local, times, remote);
  // What a settings file would be shown with a warning for is not taken in unasked.
  await applyIncomingSettings(takenUnasked(await effectivePortableSettings(), toLocal));
  if (Object.keys(toSync).length === 0) return;
  // Read again right before writing: what another device wrote meanwhile stays, and a
  // setting changed there later than here is not written over.
  const now = await readSettingsFile(store, path, key);
  if (now === undefined) return;
  await store.put(path, await sealText(key, JSON.stringify(withNewer(now, toSync)), 'settings'));
}

/**
 * The settings file opened: undefined if it is to be left alone (another key, a newer
 * Tab-Bat), empty if there is none yet, or if it is sealed with this key in the form of
 * Tab-Bat before 0.41, which is no longer read: else it would be left alone for good and no
 * setting would go out there again. What it held reached every device that read it then.
 */
async function readSettingsFile(
  store: SyncStore,
  path: string,
  key: CryptoKey | undefined,
): Promise<Record<string, SyncedSetting> | undefined> {
  const text = await store.get(path);
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(await openText(key, text, { context: 'settings' }));
    // An object of settings; each value is checked when it is taken in.
    return isRecord(parsed) ? (parsed as Record<string, SyncedSetting>) : undefined;
  } catch (error) {
    if (error instanceof SyncError && error.reason === 'old-format') return {};
    // ignore: another key or a newer Tab-Bat: leave the file alone.
    return undefined;
  }
}

/**
 * Where the browser's sync was switched on here: takes over, once, what it holds for the
 * chosen groups and is newer than here or missing here (per setting the one changed last
 * wins, as the route always did), then removes Tab-Bat's entries there and the switch. A
 * failure leaves the switch on, so that the next start tries again; nothing is removed
 * before it was taken over.
 */
export async function retireBrowserSync(
  log: (kind: string, data?: Record<string, unknown>) => void,
): Promise<void> {
  const config = await settingsSyncConfig.getValue();
  if (!config.enabled) return;
  const area = browser.storage.sync as typeof browser.storage.sync | undefined;
  if (area) {
    const keys = portableKeys(config.groups);
    const raw = await area.get(null);
    const synced = Object.fromEntries(
      keys.map((key) => [key, own(raw, syncedKey(key)) as SyncedSetting | undefined]),
    );
    const local = await browser.storage.local.get(keys);
    const times = { ...(await settingsTimes.getValue()) };
    const { toLocal } = reconcileSettings(keys, local, times, synced);
    if (Object.keys(toLocal).length > 0) {
      await applyIncomingSettings(toLocal);
      log('settings-sync-in', { keys: Object.keys(toLocal) });
    }
    const ours = Object.keys(raw).filter((key) => key.startsWith(syncedKey('')));
    if (ours.length > 0) await area.remove(ours);
  }
  // Read again: the settings page may have changed the groups meanwhile.
  const { enabled: _enabled, ...rest } = await settingsSyncConfig.getValue();
  void _enabled;
  await settingsSyncConfig.setValue(rest);
  log('settings-sync-retired');
}

/**
 * Gives each change of a portable setting here its time, for Tab-Bat's sync; a value just
 * taken in from elsewhere keeps the time it came with. Retires the browser's sync once.
 */
export function startSettingsSync(log: (kind: string, data?: Record<string, unknown>) => void) {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const own = Object.keys(changes).filter((key): key is PortableKey => {
      if (!isPortableKey(key)) return false;
      const value = JSON.stringify(changes[key]?.newValue);
      if (applied.get(key) === value) {
        applied.delete(key);
        return false;
      }
      return true;
    });
    if (own.length === 0) return;
    void settingsTimes.getValue().then(async (stored) => {
      const times = { ...stored };
      for (const key of own) times[key] = Date.now();
      await settingsTimes.setValue(times);
    });
  });
  void retireBrowserSync(log).catch((error: unknown) =>
    log('settings-sync-error', { message: errorForLog(error) }),
  );
}
