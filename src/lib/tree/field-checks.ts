/**
 * Which fields each kind of node may have, and of which type: for backups and
 * for what comes in from a shared list. A value of the wrong type is left out.
 */
import { SECTION_COLORS, type DeviceField, type TreeNode } from './types';

type Check = (value: unknown) => boolean;
export const isString: Check = (v) => typeof v === 'string';
const isNumber: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const isBoolean: Check = (v) => typeof v === 'boolean';
const oneOf =
  (...values: readonly unknown[]): Check =>
  (v) =>
    values.includes(v);
const isBounds: Check = (v) =>
  typeof v === 'object' &&
  v !== null &&
  ['left', 'top', 'width', 'height'].every((k) => isNumber((v as Record<string, unknown>)[k]));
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
  listId: isString,
} satisfies Record<CommonField, Check>;

/** The fields of each kind that a backup carries; anything else stays out. */
export const FIELDS: Record<TreeNode['type'], Record<string, Check>> = {
  root: {},
  window: {
    name: isString,
    favoriteAt: isNumber,
    lastFocusedAt: isNumber,
    locked: isBoolean,
    nextOnClose: oneOf('order', 'random'),
    createdAt: isNumber,
    bounds: isBounds,
    maximizedBounds: isBounds,
    state: oneOf('normal', 'maximized', 'fullscreen'),
    archivedAt: isNumber,
  },
  tab: {
    url: isString,
    title: isString,
    favIconUrl: isString,
    pinned: isBoolean,
    active: isBoolean,
    lastAccessed: isNumber,
    keptAt: isNumber,
    openAtClose: isBoolean,
    note: isString,
    favoriteAt: isNumber,
  },
  note: { text: isString },
  separator: { text: isString, color: isColor, favoriteAt: isNumber },
  group: { title: isString, color: isColor },
} satisfies { [K in TreeNode['type']]: Record<BackedUpField<K>, Check> };

/**
 * Whether a field of a node may take this value. A field this version does not know (from
 * a newer one) passes: it is ignored where it is not known.
 */
export function fieldFits(type: unknown, key: string, value: unknown): boolean {
  if (key === 'type') return typeof value === 'string';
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
