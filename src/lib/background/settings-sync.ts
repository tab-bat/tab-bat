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
import { editValue, settingsRefused, settingsWaiting } from '../settings';
import type { SyncStore } from '../sync/store';
import { effectivePortableSettings } from '../settings';
import {
  PORTABLE_GROUP_IDS,
  isPortableKey,
  portableKeys,
  reconcileSettings,
  splitIncoming,
  syncedKey,
  withNewer,
  type PortableGroup,
  type PortableKey,
  type SyncedSetting,
} from '../portable-settings';
import {
  picked,
  refusedOf,
  stillWaiting,
  waitingOf,
  withHeld,
  withoutDone,
  withRefused,
  type WaitingPick,
} from '../settings-waiting';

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

/**
 * Per storage location, the time each setting had when this device last sent it there: tells
 * a change that is out from one that is not (`reconcileSettings`).
 */
export const settingsSent = storage.defineItem<Record<string, Record<string, number>>>(
  'local:settingsSent',
  { fallback: {} },
);

/** Values just taken from elsewhere: their change is not a change of this browser. */
const applied = new Map<string, string>();

/**
 * Takes settings from Tab-Bat's sync (or the browser's, once) in, with their times. The
 * times are read anew here, after every stamp of a change that is waiting to be written:
 * a setting changed here since the caller compared it (at or after the incoming time) is
 * left as it is. The values are stored first, their times last: a stop in between leaves
 * the incoming value with the older time of here, and nothing goes out as newer than it is.
 * Returns how many settings were written.
 */
export async function applyIncomingSettings(
  incoming: Record<string, SyncedSetting>,
): Promise<number> {
  const fitting = Object.entries(incoming).filter(
    // Only values that fit; `reconcileSettings` checks them already.
    ([key, entry]) => isPortableKey(key) && checkPortable(key, entry.v) !== undefined,
  );
  if (fitting.length === 0) return 0;
  const times = await editValue(settingsTimes, (now) => now);
  const taken = fitting.filter(([key, entry]) => entry.t > (own(times, key) ?? 0));
  if (taken.length === 0) return 0;
  for (const [key, entry] of taken) applied.set(key, JSON.stringify(entry.v));
  await browser.storage.local.set(Object.fromEntries(taken.map(([key, entry]) => [key, entry.v])));
  await editValue(settingsTimes, (now) => withIncomingTimes(now, taken));
  return taken.length;
}

/**
 * Keeps changes a round held back for the user: a newer one replaces one waiting, one
 * refused is not offered again. Then those that no longer wait go.
 */
export async function holdIncomingSettings(held: Record<string, SyncedSetting>): Promise<void> {
  if (Object.keys(held).length > 0) {
    const refused = refusedOf(await settingsRefused.getValue());
    await editValue(settingsWaiting, (now) => withHeld(waitingOf(now), refused, held));
  }
  await pruneWaitingSettings();
}

/**
 * Takes out what no longer waits: a change in effect here already, a setting changed here
 * since, a refused one. Each reads the state as it is right before the edit.
 */
export async function pruneWaitingSettings(): Promise<void> {
  if (Object.keys(waitingOf(await settingsWaiting.getValue())).length === 0) return;
  const effective = await effectivePortableSettings();
  const times = await settingsTimes.getValue();
  const refused = refusedOf(await settingsRefused.getValue());
  await editValue(settingsWaiting, (now) =>
    stillWaiting(waitingOf(now), effective, times, refused),
  );
}

/**
 * "Take over": the picked changes, as they still wait, go in with their time (a setting
 * changed here since stays as it is). The value first; that it waits goes last, so that a
 * stop in between leaves it waiting, and the next look finds it in effect and lets it go.
 * Returns how many went in: none when they no longer wait or were changed here since.
 */
export async function takeWaitingSettings(picks: readonly WaitingPick[]): Promise<number> {
  const chosen = picked(waitingOf(await settingsWaiting.getValue()), picks);
  if (Object.keys(chosen).length === 0) return 0;
  const taken = await applyIncomingSettings(chosen);
  await editValue(settingsWaiting, (now) => withoutDone(waitingOf(now), chosen));
  return taken;
}

/**
 * "Keep mine": the picked changes are refused, so that the same values are not offered
 * again; a newer change from elsewhere is. This device's value stays, and nothing is written
 * to the storage location: the other devices keep theirs (decision 0013). The refusal first,
 * then the change goes from those waiting. Returns how many were refused.
 */
export async function keepOwnSettings(picks: readonly WaitingPick[]): Promise<number> {
  const chosen = picked(waitingOf(await settingsWaiting.getValue()), picks);
  if (Object.keys(chosen).length === 0) return 0;
  await editValue(settingsRefused, (now) => withRefused(refusedOf(now), chosen));
  await editValue(settingsWaiting, (now) => withoutDone(waitingOf(now), chosen));
  return Object.keys(chosen).length;
}

/**
 * The times with those of the settings just taken in. A time stored meanwhile that is
 * later stays: it is the stamp of a change made here after the value came in.
 */
export function withIncomingTimes(
  now: Record<string, number>,
  taken: readonly (readonly [string, SyncedSetting])[],
): Record<string, number> {
  const newer = taken.filter(([key, entry]) => entry.t > (own(now, key) ?? 0));
  if (newer.length === 0) return now;
  return { ...now, ...Object.fromEntries(newer.map(([key, entry]) => [key, entry.t])) };
}

/**
 * The settings file in Tab-Bat's own sync, one per storage or room: read, the newer
 * ones taken in, the newer ones from here written back (merged, so that nobody's are lost).
 * `place`: the storage location, for what was sent there.
 */
export async function syncSettingsFile(
  store: SyncStore,
  path: string,
  key: CryptoKey | undefined,
  device?: string,
  place = path,
): Promise<void> {
  const config = await settingsSyncConfig.getValue();
  if (!config.own) return;
  const keys = portableKeys(config.groups);
  const remote = await readSettingsFile(store, path, key);
  if (remote === undefined) return;
  const local = await browser.storage.local.get(keys);
  const times = { ...(await settingsTimes.getValue()) };
  const sent = own(await settingsSent.getValue(), place) ?? {};
  const {
    toLocal,
    toSync,
    times: right,
  } = reconcileSettings(keys, local, times, remote, Date.now(), sent);
  if (Object.keys(right).length > 0) {
    // Only where it is still the time compared: a setting changed here since keeps its new one.
    await editValue(settingsTimes, (now) => ({
      ...now,
      ...Object.fromEntries(
        Object.entries(right).filter(([key]) => own(now, key) === own(times, key)),
      ),
    }));
  }
  // What a settings file would be shown with a warning for is not taken in unasked: it waits
  // for the user.
  const { taken, held } = splitIncoming(await effectivePortableSettings(), toLocal);
  await applyIncomingSettings(taken);
  await holdIncomingSettings(held);
  if (Object.keys(toSync).length === 0) return;
  // Read again right before writing: what another device wrote meanwhile stays, and a
  // setting changed there later than here is not written over.
  const now = await readSettingsFile(store, path, key);
  if (now === undefined) return;
  // The name of this device goes along with what changed here, to say where a change came from
  // (one whose time is only set right keeps the name it has).
  const named = device
    ? Object.fromEntries(Object.entries(toSync).map(([k, entry]) => [k, { d: device, ...entry }]))
    : toSync;
  const merged = withNewer(now, named, remote);
  await store.put(path, await sealText(key, JSON.stringify(merged), 'settings'));
  // Only once it is there: noted before a write that fails, it would count as sent.
  const out = Object.entries(named).filter(([k, entry]) => own(merged, k) === entry);
  await editValue(settingsSent, (before) => ({
    ...before,
    [place]: { ...own(before, place), ...Object.fromEntries(out.map(([k, { t }]) => [k, t])) },
  }));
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
  // As it is then: the settings page may have changed the groups meanwhile.
  await editValue(settingsSyncConfig, (now) => {
    const rest = { ...now };
    delete rest.enabled;
    return rest;
  });
  log('settings-sync-retired');
}

/**
 * Gives each change of a portable setting here its time, for Tab-Bat's sync; a value just
 * taken in from elsewhere keeps the time it came with. Retires the browser's sync once.
 */
export function startSettingsSync(log: (kind: string, data?: Record<string, unknown>) => void) {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const changed = Object.keys(changes).filter((key): key is PortableKey => {
      if (!isPortableKey(key)) return false;
      const value = JSON.stringify(changes[key]?.newValue);
      if (applied.get(key) === value) {
        applied.delete(key);
        return false;
      }
      return true;
    });
    if (changed.length === 0) return;
    const at = Date.now();
    // One edit after the other: changes that follow each other closely each keep their time.
    void editValue(settingsTimes, (now) => ({
      ...now,
      ...Object.fromEntries(changed.map((key) => [key, at])),
    }))
      // A setting changed here: a change from elsewhere for it no longer waits.
      .then(() => pruneWaitingSettings())
      .catch((error: unknown) => log('settings-sync-error', { message: errorForLog(error) }));
  });
  void retireBrowserSync(log).catch((error: unknown) =>
    log('settings-sync-error', { message: errorForLog(error) }),
  );
}
