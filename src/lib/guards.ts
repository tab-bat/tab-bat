/**
 * Small checks for data from outside: a storage, the server, a file, another device.
 * Typed only by a cast, a wrong shape would go on as if it were right; checked here, what
 * does not fit is left out (and the caller says so once) instead of stopping a list.
 * The bounds come from `limits.ts`; every guard here is run against the hostile values of
 * `test/hostile.ts` (`guards.test.ts`).
 */
import {
  MAX_BACKUP_NODES,
  MAX_NODE_ID_LENGTH,
  MAX_PACK_NUMBER,
  MAX_STAMP,
  MAX_TEXT_LENGTH,
  MAX_VALUE_DEPTH,
} from './limits';
import { HLC_FORM, inheritedName, type RoomEvent } from './shared/crdt';
import type { Presence } from './shared/presence';
import type { ListMeta } from './lists/registry';
import type { SnapshotFile } from './lists/replica';
import type { SealedContent } from './lists/sealed-backup';
import type { SealedBox } from './sync/format';
import { isListId, type ListId, type TreeNode } from './tree/types';

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';

/** Text of the user (a name, a title): any text up to `MAX_TEXT_LENGTH`. */
export const isText = (value: unknown): value is string =>
  isString(value) && value.length <= MAX_TEXT_LENGTH;

/** An entry's id: any text but the empty one, up to `MAX_NODE_ID_LENGTH`. */
export const isNodeId = (value: unknown): value is string =>
  isString(value) && value !== '' && value.length <= MAX_NODE_ID_LENGTH;

/** A time in milliseconds as Tab-Bat writes them: a whole number from 0 to `MAX_STAMP`. */
export const isStamp = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_STAMP;

/**
 * A version of Tab-Bat as the browser or a build names it: one to four whole numbers joined
 * by dots ("0.48.20"), each at most nine digits. Shown in the backups list; anything else is
 * not shown.
 */
export const isVersion = (value: unknown): value is string =>
  isString(value) && /^\d{1,9}(?:\.\d{1,9}){0,3}$/.test(value);

/** A pack number as it can be: a whole number from 0 to `MAX_PACK_NUMBER`. */
export function isPackNumber(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_PACK_NUMBER
  );
}

/**
 * A device's id (it numbers its packs, names its folder and snapshot, keys the cursors).
 * Branded: only `isDeviceId` (for ids from outside) and `newDeviceId` make one.
 */
export type DeviceId = string & { readonly __brand: 'DeviceId' };

/**
 * A device's id as it comes from outside (a folder name, a snapshot's cursor, a setting): the
 * same as a list id may be. A safe name (it is a path segment), never one every object
 * inherits (it is a key of cursors) and none that means something here. Ids made here
 * (UUIDs) always are.
 */
export function isDeviceId(value: unknown): value is DeviceId {
  return isListId(value);
}

/** A new id for this device: always one `isDeviceId` takes. */
export const newDeviceId = (): DeviceId => crypto.randomUUID() as string as DeviceId;

const isListIds = (value: unknown): value is ListId[] =>
  Array.isArray(value) && value.length <= MAX_BACKUP_NODES && value.every(isListId);

/**
 * Whether a value nests at most `levels` deep (objects and arrays; a value that contains
 * itself never is). A loop, not recursion: the value may be nested beyond what the stack holds.
 */
export function shallow(value: unknown, levels: number): boolean {
  const seen = new Set<object>();
  const work: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  while (work.length > 0) {
    const { value: next, depth } = work.pop()!;
    if (typeof next !== 'object' || next === null) continue;
    if (depth >= levels || seen.has(next)) return false;
    seen.add(next);
    for (const child of Object.values(next)) work.push({ value: child, depth: depth + 1 });
  }
  return true;
}

/** A change of one node: node id, time stamp, and only fields, place or deletion. */
export function isRoomEvent(value: unknown): value is RoomEvent {
  if (!isRecord(value) || !isNodeId(value.node)) return false;
  if (!isString(value.hlc) || !HLC_FORM.test(value.hlc)) return false;
  if (value.fields !== undefined) {
    if (!isRecord(value.fields)) return false;
    // A field name every object has would find what objects inherit: never a field.
    if (Object.keys(value.fields).some(inheritedName)) return false;
    if (!shallow(value.fields, MAX_VALUE_DEPTH)) return false;
  }
  if (value.place !== undefined) {
    const place = value.place;
    if (!isRecord(place) || !isNodeId(place.parent)) return false;
    if (place.after !== null && !isNodeId(place.after)) return false;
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
    isText(value.name) &&
    isText(value.browser) &&
    isText(value.app) &&
    isStamp(value.seenAt) &&
    Array.isArray(value.open) &&
    value.open.length <= MAX_BACKUP_NODES &&
    value.open.every(isNodeId) &&
    (value.lists === undefined || isListIds(value.lists)) &&
    (value.reads === undefined || isListIds(value.reads)) &&
    (value.run === undefined || isText(value.run)) &&
    (value.runSince === undefined || isStamp(value.runSince))
  );
}

/**
 * What stands in `devices/` in place of a removed device's note: up to which of its notes
 * (their `seenAt`) it is removed.
 */
export function isRemovedNote(value: unknown): value is { removed: number } {
  return isRecord(value) && isStamp(value.removed) && value.seenAt === undefined;
}

/** A list's description (`meta.json`, `secret.json`). */
export function isListMeta(value: unknown): value is ListMeta {
  return (
    isRecord(value) &&
    // Never the private windows, never a path.
    isListId(value.id) &&
    isText(value.name) &&
    isStamp(value.updatedAt) &&
    // -1: an archive without a limit.
    (value.archiveSize === undefined ||
      value.archiveSize === -1 ||
      isPackNumber(value.archiveSize)) &&
    (value.private === undefined || typeof value.private === 'boolean') &&
    (value.openPrivately === undefined || typeof value.openPrivately === 'boolean') &&
    (value.deletedAt === undefined || isStamp(value.deletedAt)) &&
    (value.deletedBy === undefined || isText(value.deletedBy)) &&
    (value.madePublicAt === undefined || isStamp(value.madePublicAt))
  );
}

/** The box of a sealed text: format, data, and the nonce when it is encrypted. */
export function isSealedBox(value: unknown): value is SealedBox {
  return (
    isRecord(value) &&
    isPackNumber(value.v) &&
    isString(value.d) &&
    // A nonce is 12 bytes in Base64.
    (value.iv === undefined || (isString(value.iv) && value.iv.length <= 64))
  );
}

/**
 * A snapshot file of a list: its cursor (numbers, each a pack number) decides what counts as
 * read, so it is checked as a whole.
 */
export function isSnapshotFile(value: unknown): value is SnapshotFile {
  return (
    isRecord(value) &&
    value.v === 1 &&
    isString(value.data) &&
    isStamp(value.at) &&
    (value.member === undefined || isDeviceId(value.member)) &&
    isRecord(value.cursor) &&
    // Keys become paths when tidying (`events/<device>/…`): device ids only, besides the
    // server's position, which is no pack number.
    Object.entries(value.cursor).every(([key, seq]) =>
      key === '@pos'
        ? Number.isSafeInteger(seq) && (seq as number) >= 0
        : isDeviceId(key) && isPackNumber(seq),
    )
  );
}

/**
 * What a sealed list in a backup holds: its list and its nodes, each with an id and children
 * (the nodes themselves are made sound by the caller).
 */
export function isSealedContent(value: unknown): value is SealedContent {
  const isNode = (node: unknown): node is TreeNode =>
    isRecord(node) && isNodeId(node.id) && Array.isArray(node.children);
  return (
    isRecord(value) &&
    Array.isArray(value.nodes) &&
    value.nodes.length <= MAX_BACKUP_NODES &&
    value.nodes.every(isNode) &&
    isRecord(value.list) &&
    // An id that is no list id gets a new one on import: not refused here.
    isNodeId(value.list.id) &&
    isText(value.list.name)
  );
}

/**
 * A property of an object, but only its own: a name every object inherits (`constructor`,
 * `__proto__`) finds nothing instead of what objects inherit.
 */
export function own<T>(object: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

/**
 * Sets a property under a name that may come from outside. A name every object inherits is
 * refused (false): set, it would change the object's prototype or hide what it inherits.
 */
export function setOwn<T>(object: Record<string, T>, key: string, value: NoInfer<T>): boolean {
  if (inheritedName(key)) return false;
  // eslint-disable-next-line tab-bat/no-string-key-lookup -- the name was checked just above.
  object[key] = value;
  return true;
}

/** JSON of a given shape, or undefined (not JSON, or another shape). */
export function parseAs<T>(text: string, guard: (value: unknown) => value is T): T | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return guard(value) ? value : undefined;
  } catch {
    // ignore: not JSON is the same as another shape: the caller decides.
    return undefined;
  }
}
