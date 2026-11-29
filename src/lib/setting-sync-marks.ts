/**
 * What the marks at a setting say about the sync (layout preview of the settings page):
 * synced with the other devices, could be but is off, or this device only. Nothing while
 * no storage location is set up, as nothing can be synced then.
 */
import { groupOf, PORTABLE_GROUP_IDS, type PortableGroup } from './portable-settings';

export type SyncMark = 'synced' | 'off' | 'device';

/** The part of the settings-sync choice the marks need. */
export interface SyncChoice {
  own?: boolean;
  groups: readonly PortableGroup[];
}

/** The mark of a setting stored under `keys` (none: a setting of the browser itself). */
export function syncMarkOf(
  keys: readonly string[],
  choice: SyncChoice,
  storage: boolean,
): SyncMark | undefined {
  if (!storage) return undefined;
  const groups = keys.map(groupOf).filter((group) => group !== undefined);
  if (groups.length === 0) return 'device';
  return choice.own && groups.every((group) => choice.groups.includes(group)) ? 'synced' : 'off';
}

/** Whether a section's settings are synced: the sync is on, with all of its groups. */
export function sectionSynced(groups: readonly PortableGroup[], choice: SyncChoice): boolean {
  return Boolean(choice.own) && groups.every((group) => choice.groups.includes(group));
}

/**
 * The choice after a section's sync switch: its groups on or off, the others as they are,
 * in their usual order. Switching on also switches the sync of settings on: a section
 * that says "synced" must be.
 */
export function withSectionSync(
  choice: SyncChoice,
  groups: readonly PortableGroup[],
  on: boolean,
): { own: boolean; groups: PortableGroup[] } {
  const next = on
    ? PORTABLE_GROUP_IDS.filter((group) => groups.includes(group) || choice.groups.includes(group))
    : choice.groups.filter((group) => !groups.includes(group));
  return { own: on ? true : Boolean(choice.own), groups: next };
}
