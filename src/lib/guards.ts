/**
 * Small checks for data from outside: a storage, the server, a file, another device.
 * Typed only by a cast, a wrong shape would go on as if it were right; checked here, what
 * does not fit is left out (and the caller says so once) instead of stopping a list.
 */
import { HLC_FORM, inheritedName, type RoomEvent } from './shared/crdt';
import type { Presence } from './shared/presence';
import type { ListMeta } from './lists/registry';
import { isListId } from './tree/types';

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);

/** A change of one node: node id, time stamp, and only fields, place or deletion. */
export function isRoomEvent(value: unknown): value is RoomEvent {
  if (!isRecord(value) || !isString(value.node) || value.node === '') return false;
  if (!isString(value.hlc) || !HLC_FORM.test(value.hlc)) return false;
  if (value.fields !== undefined) {
    if (!isRecord(value.fields)) return false;
    // A field name every object has would find what objects inherit: never a field.
    if (Object.keys(value.fields).some(inheritedName)) return false;
  }
  if (value.place !== undefined) {
    const place = value.place;
    if (!isRecord(place) || !isString(place.parent)) return false;
    if (place.after !== null && !isString(place.after)) return false;
  }
  return value.deleted === undefined || value.deleted === true;
}

/** The events of a pack or snapshot; the ones that do not fit are left out. */
export function roomEvents(value: unknown): { events: RoomEvent[]; dropped: number } {
  if (!Array.isArray(value)) return { events: [], dropped: 1 };
  const events = value.filter(isRoomEvent);
  return { events, dropped: value.length - events.length };
}

/** A device's note in `devices/`. */
export function isPresence(value: unknown): value is Presence {
  return (
    isRecord(value) &&
    isString(value.name) &&
    isString(value.browser) &&
    isString(value.app) &&
    isNumber(value.seenAt) &&
    isStrings(value.open) &&
    (value.lists === undefined || isStrings(value.lists)) &&
    (value.reads === undefined || isStrings(value.reads))
  );
}

/**
 * What stands in `devices/` in place of a removed device's note: up to which of its notes
 * (their `seenAt`) it is removed.
 */
export function isRemovedNote(value: unknown): value is { removed: number } {
  return isRecord(value) && isNumber(value.removed) && value.seenAt === undefined;
}

/** A list's description (`meta.json`, `secret.json`). */
export function isListMeta(value: unknown): value is ListMeta {
  return (
    isRecord(value) &&
    // Never the private windows, never a path.
    isListId(value.id) &&
    isString(value.name) &&
    isNumber(value.updatedAt) &&
    (value.archiveSize === undefined || isNumber(value.archiveSize)) &&
    (value.private === undefined || typeof value.private === 'boolean') &&
    (value.openPrivately === undefined || typeof value.openPrivately === 'boolean') &&
    (value.deletedAt === undefined || isNumber(value.deletedAt)) &&
    (value.deletedBy === undefined || isString(value.deletedBy)) &&
    (value.madePublicAt === undefined || isNumber(value.madePublicAt))
  );
}

/** JSON of a given shape, or undefined (not JSON, or another shape). */
export function parseAs<T>(text: string, guard: (value: unknown) => value is T): T | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return guard(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
