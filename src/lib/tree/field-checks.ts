/**
 * Which fields each kind of node may have, and of which type: for backups and
 * for what comes in from a shared list. A value of the wrong type is left out.
 */
import { SECTION_COLORS, type TreeNode } from './types';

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

/** The fields every kind of node may have besides id, type, parent and children. */
export const COMMON: Record<string, Check> = { collapsed: isBoolean, listId: isString };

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
};

/**
 * Whether a field of a node may take this value. A field this version does not know (from
 * a newer one) passes: it is ignored where it is not known.
 */
export function fieldFits(type: unknown, key: string, value: unknown): boolean {
  if (key === 'type') return typeof value === 'string';
  const checks = typeof type === 'string' ? FIELDS[type as TreeNode['type']] : undefined;
  const check = checks?.[key] ?? COMMON[key];
  return check ? check(value) : true;
}
