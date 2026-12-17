/**
 * Which fields each kind of node may have, and of which type: for backups and
 * for what comes in from a shared list. A value of the wrong type is left out.
 */
import { MAX_QUEUE_ORDER, MAX_STAMP, MAX_TEXT_LENGTH } from '../limits';
import { isContainerId } from './container';
import { SECTION_COLORS, type DeviceField, type TreeNode } from './types';

type Check = (value: unknown) => boolean;
export const isString: Check = (v) => typeof v === 'string';
/** A text of an entry (title, address, note): one longer than `MAX_TEXT_LENGTH` is none Tab-Bat wrote. */
const isText: Check = (v) => typeof v === 'string' && v.length <= MAX_TEXT_LENGTH;
/** A time in milliseconds (the browser gives fractions), up to `MAX_STAMP`. */
const isTime: Check = (v) => typeof v === 'number' && v >= 0 && v <= MAX_STAMP;
/** A position or size on a screen. */
const isCoordinate: Check = (v) => typeof v === 'number' && Math.abs(v) <= 1_000_000;
/** The number that places a tab in the queue of its window (a fraction between two others). */
const isQueueOrder: Check = (v) => typeof v === 'number' && Math.abs(v) <= MAX_QUEUE_ORDER;
const isBoolean: Check = (v) => typeof v === 'boolean';
const oneOf =
  (...values: readonly unknown[]): Check =>
  (v) =>
    values.includes(v);
const isBounds: Check = (v) =>
  typeof v === 'object' &&
  v !== null &&
  (['left', 'top', 'width', 'height'] as const).every((k) =>
    isCoordinate((v as Record<string, unknown>)[k]),
  );
const isColor = oneOf(...SECTION_COLORS);

/** What places a node in the tree: set by the tree's structure, not copied as a field. */
type Structural = 'id' | 'type' | 'parentId' | 'children';

/**
 * Fields that name another node by id. An import gives every node a new id, so a backup
 * does not carry them.
 */
export const ID_FIELDS = ['activeTab'] as const;

type NodeOf<K extends TreeNode['type']> = Extract<TreeNode, { type: K }>;
/** The fields every kind of node has (those of the base node). */
type CommonField = Exclude<keyof TreeNode, Structural>;
/**
 * The fields of a kind a backup carries: all but the structural, common, device-only and
 * id ones. A new field of a node type that is none of those is a compile error below until
 * it gets a check, so that a backup never drops it without a decision.
 */
type BackedUpField<K extends TreeNode['type']> = Exclude<
  keyof NodeOf<K>,
  Structural | CommonField | DeviceField | (typeof ID_FIELDS)[number]
>;

/** The fields every kind of node may have besides id, type, parent and children. */
export const COMMON: Record<string, Check> = {
  collapsed: isBoolean,
  listId: isText,
} satisfies Record<CommonField, Check>;

/** The fields of each kind that a backup carries; anything else stays out. */
export const FIELDS: Record<TreeNode['type'], Record<string, Check>> = {
  root: {},
  window: {
    name: isText,
    favoriteAt: isTime,
    lastFocusedAt: isTime,
    locked: isBoolean,
    nextOnClose: oneOf('order', 'random'),
    createdAt: isTime,
    bounds: isBounds,
    maximizedBounds: isBounds,
    state: oneOf('normal', 'maximized', 'fullscreen'),
    archivedAt: isTime,
    keepInList: isBoolean,
  },
  tab: {
    url: isText,
    title: isText,
    favIconUrl: isText,
    pinned: isBoolean,
    active: isBoolean,
    lastAccessed: isTime,
    keptAt: isTime,
    openAtClose: isBoolean,
    note: isText,
    favoriteAt: isTime,
    readingMark: isBoolean,
    queueOrder: isQueueOrder,
    startTab: isBoolean,
    container: isContainerId,
  },
  note: { text: isText },
  separator: { text: isText, color: isColor, favoriteAt: isTime },
  group: { title: isText, color: isColor, favoriteAt: isTime },
} satisfies { [K in TreeNode['type']]: Record<BackedUpField<K>, Check> };

/**
 * Whether a field of a node may take this value. A field this version does not know (from
 * a newer one) passes: it is ignored where it is not known.
 */
export function fieldFits(type: unknown, key: string, value: unknown): boolean {
  // A name every object has is never a field.
  if (key in Object.prototype) return false;
  if (key === 'type') return typeof value === 'string' && value.length <= 64;
  // Own names only: kind and field come from elsewhere, and a name like `constructor` or
  // `hasOwnProperty` would otherwise find what every object inherits.
  const checks =
    typeof type === 'string' && Object.hasOwn(FIELDS, type)
      ? FIELDS[type as TreeNode['type']]
      : undefined;
  const check =
    checks && Object.hasOwn(checks, key)
      ? checks[key]
      : Object.hasOwn(COMMON, key)
        ? COMMON[key]
        : undefined;
  return check ? check(value) : true;
}
