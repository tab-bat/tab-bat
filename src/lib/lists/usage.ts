/**
 * Who uses a list, as far as this device can tell: the devices it sees, and the
 * list's last change, which reaches every device with the list's events. For the settings,
 * and for the question before deleting.
 */
import type { RoomMember } from '../shared/presence';
import type { ListId } from '../tree/types';

/** A list's last change, as the background reports it. */
export interface ListActivity {
  listId: ListId;
  changedAt?: number;
  changedBy?: string;
  self: boolean;
}

/** A change on another device within this time warns before deleting. */
export const RECENT_MS = 30 * 24 * 60 * 60 * 1000;

/** Who changed the list last: this device, a device seen here (its label), or another. */
export function changedBy(
  activity: ListActivity | undefined,
  devices: readonly RoomMember[],
): { kind: 'self' } | { kind: 'device'; label: string } | { kind: 'unknown' } | undefined {
  if (activity?.changedAt === undefined) return undefined;
  if (activity.self) return { kind: 'self' };
  const device = devices.find((d) => d.member === activity.changedBy);
  return device
    ? { kind: 'device', label: `${device.name} · ${device.browser}` }
    : { kind: 'unknown' };
}

/**
 * Whether deleting the list may take it from someone: another device changed it
 * lately, or another device this one sees has it active.
 */
export function usedElsewhere(
  listId: ListId,
  activity: ListActivity | undefined,
  devices: readonly RoomMember[],
  now: number,
): boolean {
  const changedElsewhere =
    activity?.changedAt !== undefined && !activity.self && now - activity.changedAt < RECENT_MS;
  const activeElsewhere = devices.some((d) => !d.self && d.lists?.includes(listId));
  return changedElsewhere || activeElsewhere;
}
