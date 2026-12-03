/**
 * Setting a section of the settings page back to its defaults: which settings belong to it,
 * which of them differ from their default, and what access goes back with them. Pure: the
 * settings page reads the values and writes the defaults (`resetToDefaults`).
 */
import { own } from './guards';
import { portableKeys, sameSetting, type PortableGroup } from './portable-settings';
import { defaultOf, type ResettableKey } from './settings';

/**
 * The device-only settings of a section that a reset sets back with it, on this device only
 * (they do not travel). Not the Firefox containers: their "default" is the browser's
 * permission, not a stored value.
 */
const DEVICE_KEYS: Partial<Record<PortableGroup, readonly ResettableKey[]>> = {
  backups: ['downloadBackup', 'downloadBackupKeep'],
};

/** The settings a reset of these sections sets back, in the order of the page. */
export function resetKeysOf(groups: readonly PortableGroup[]): ResettableKey[] {
  return groups.flatMap((group) => [
    ...portableKeys([group]),
    // A group this version does not know brings no keys.
    ...(Object.hasOwn(DEVICE_KEYS, group) ? (DEVICE_KEYS[group] ?? []) : []),
  ]);
}

/** A setting that differs from its default: the value in effect here, and the default. */
export interface ResetChange {
  key: ResettableKey;
  from: unknown;
  to: unknown;
}

/**
 * Of these settings, those that differ from their default, with the value in effect here
 * (`effective`: as set, else the default) and the default it goes back to, in their order.
 * A setting not read counts as at its default.
 */
export function changesToDefault(
  keys: readonly ResettableKey[],
  effective: Partial<Record<ResettableKey, unknown>>,
  defaults: (key: ResettableKey) => unknown = defaultOf,
): ResetChange[] {
  return keys.flatMap((key) => {
    const to = defaults(key);
    const from = Object.hasOwn(effective, key) ? own(effective, key) : to;
    return sameSetting(from, to) ? [] : [{ key, from, to }];
  });
}

/** The settings of a section that differ from their default: none while it is as Tab-Bat starts. */
export function sectionChanges(
  group: PortableGroup,
  effective: Partial<Record<ResettableKey, unknown>>,
  defaults: (key: ResettableKey) => unknown = defaultOf,
): ResetChange[] {
  return changesToDefault(resetKeysOf([group]), effective, defaults);
}

/**
 * Access the browser granted for a setting that a reset switches off: given back as the
 * setting's own switch does. `page-text`: all pages and `scripting` ("Also search the text
 * of pages"); `downloads`: the backup into the download folder.
 */
export type AccessGivenBack = 'page-text' | 'downloads';

export function accessGivenBack(changes: readonly ResetChange[]): AccessGivenBack[] {
  const back: AccessGivenBack[] = [];
  for (const { key, from, to } of changes) {
    if (key === 'searchPageText' && from === true && to !== true) back.push('page-text');
    if (key === 'downloadBackup' && from !== 'off' && to === 'off') back.push('downloads');
  }
  return back;
}
