/**
 * "Sort windows ›" at a list's head and at a section heading: the windows of a list (or of one
 * section) put in order once, by name, by tab count or by when they were used last, each in
 * either direction, and if wanted in groups: the favorites first, then the named windows.
 * Nothing keeps them sorted: the order then stays as the user leaves it.
 */
import { tabsOf } from './labels';
import {
  isArchivedWindow,
  MAIN_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
  type WindowNode,
} from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** What the windows can be sorted by. */
export const SORT_WINDOWS_BYS = ['name', 'tabs', 'used'] as const;
export type SortWindowsBy = (typeof SORT_WINDOWS_BYS)[number];

export function isSortWindowsBy(value: unknown): value is SortWindowsBy {
  return (SORT_WINDOWS_BYS as readonly unknown[]).includes(value);
}

/** The order within the groups when only they are wanted: as it is. */
export const KEEP_ORDER = 'kept';
export type SortOrder = SortWindowsBy | typeof KEEP_ORDER;

/** The groups of "favorites first", from the top. */
const WINDOW_GROUPS = ['favorite', 'named', 'unnamed'] as const;
export type WindowGroup = (typeof WINDOW_GROUPS)[number];

/** The group of a window: a favorite is one with or without a name of its own. */
export function windowGroup(window: WindowNode): WindowGroup {
  if (window.favoriteAt !== undefined) return 'favorite';
  return nameOf(window) === undefined ? 'unnamed' : 'named';
}

/** The entries in the groups of their windows, in each group in the order they come in. */
export function inWindowGroups<T>(entries: readonly T[], windowOf: (entry: T) => WindowNode): T[] {
  return WINDOW_GROUPS.flatMap((group) =>
    entries.filter((entry) => windowGroup(windowOf(entry)) === group),
  );
}

/** How the windows are put in order. */
export interface SortWay {
  by: SortOrder;
  /** The other way round (see `sortUnits`); within the groups only, which keep their places. */
  reversed?: boolean;
  /** The favorites at the top, then the named windows, then the others. */
  favoritesFirst?: boolean;
}

/**
 * What is sorted: a whole list (each of its sections on its own, and the windows before its
 * first section), or one section, named by its heading.
 */
export type SortScope = { listId: ListId } | { sectionId: NodeId };

/**
 * A window with what follows it on the top level up to the next window or section heading
 * (its notes): they move together, so that a note stays below the window it was below.
 */
interface Unit {
  window: WindowNode;
  ids: NodeId[];
}

/**
 * The list a scope is in, and its section heading if it is one; undefined for a heading that
 * is not one of a section (gone, or inside a window).
 */
function resolve(
  nodes: Nodes,
  scope: SortScope,
): { listId: ListId; sectionId?: NodeId } | undefined {
  if (!('sectionId' in scope)) return { listId: scope.listId };
  const heading = nodes.get(scope.sectionId);
  if (heading?.type !== 'separator' || heading.parentId !== ROOT_ID) return undefined;
  return { listId: heading.listId ?? MAIN_LIST, sectionId: heading.id };
}

/** The name a window sorts by: its own, trimmed; none for an unnamed window. */
function nameOf(node: WindowNode): string | undefined {
  const name = node.name?.trim();
  return name ? name : undefined;
}

/**
 * The order of the units, stable: equal keys keep their order.
 *
 * - `name`: A to Z by the window's own name, with the collator of `locale` (upper and lower
 *   case of the same letter count as equal, accents do not; numbers in names by their value:
 *   "Window 2" before "Window 10"). Unnamed windows come after the named ones.
 * - `tabs`: the most tabs first (tabs in groups and nested tabs count).
 * - `used`: the window that was in front in the browser last first (`lastFocusedAt`, which
 *   this device records); windows never in front here come last.
 *
 * `reversed` turns the keys around (Z to A, fewest tabs first, oldest first) and nothing
 * else: windows without a key (unnamed, never in front here) stay after the others, in their
 * order, and equal keys keep theirs. Put first, they would push the named windows down in one
 * direction only, and a window never in front here is not known to be the oldest.
 */
function sortUnits(
  nodes: Nodes,
  units: Unit[],
  by: SortWindowsBy,
  reversed: boolean,
  locale: string,
): Unit[] {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'accent' });
  const keyed = units.map((unit, index) => {
    const node = unit.window;
    const key =
      by === 'name'
        ? nameOf(node)
        : by === 'tabs'
          ? tabsOf(nodes, node.id).length
          : node.lastFocusedAt;
    return { unit, index, key };
  });
  keyed.sort((a, b) => {
    if (a.key === undefined || b.key === undefined) {
      if (a.key !== b.key) return a.key === undefined ? 1 : -1;
      return a.index - b.index;
    }
    const compared =
      typeof a.key === 'string'
        ? collator.compare(a.key, b.key as string)
        : (b.key as number) - (a.key as number);
    const directed = reversed ? -compared : compared;
    return directed === 0 ? a.index - b.index : directed;
  });
  return keyed.map(({ unit }) => unit);
}

/**
 * One stretch of the top level between section headings (`ids` without the heading), sorted:
 * entries before its first window stay at its start, each window takes what follows it.
 */
function sortStretch(nodes: Nodes, ids: NodeId[], way: SortWay, locale: string): NodeId[] {
  const lead: NodeId[] = [];
  const units: Unit[] = [];
  for (const id of ids) {
    const node = nodes.get(id);
    if (node?.type === 'window') units.push({ window: node, ids: [id] });
    else if (units.length > 0) units.at(-1)!.ids.push(id);
    else lead.push(id);
  }
  const { by, reversed = false, favoritesFirst = false } = way;
  const ordered = by === KEEP_ORDER ? units : sortUnits(nodes, units, by, reversed, locale);
  const grouped = favoritesFirst ? inWindowGroups(ordered, (unit) => unit.window) : ordered;
  return [...lead, ...grouped.flatMap((unit) => unit.ids)];
}

/**
 * The top level after sorting, or undefined if nothing would change (or there is nothing to
 * sort). Only the entries of the list move, and only among the places they hold: section
 * headings stay where they are and each section is sorted on its own (from a heading, only
 * that section), the windows before the first section among themselves; archived windows
 * keep their places; a note on the top level goes with the window above it.
 */
export function sortedTopLevel(
  nodes: Nodes,
  scope: SortScope,
  way: SortWay,
  locale: string,
): NodeId[] | undefined {
  const where = resolve(nodes, scope);
  if (!where) return undefined;
  const { listId, sectionId } = where;
  const top = nodes.get(ROOT_ID)?.children ?? [];
  const inList = (id: NodeId) => (nodes.get(id)?.listId ?? MAIN_LIST) === listId;
  // The places of the list's entries that may move: not its archived windows.
  const slots: number[] = [];
  top.forEach((id, index) => {
    if (inList(id) && !isArchivedWindow(nodes.get(id))) slots.push(index);
  });
  const entries = slots.map((index) => top[index]!);
  // Cut at the section headings: each stretch is sorted on its own, its heading stays first.
  const sorted: NodeId[] = [];
  let heading: NodeId | undefined;
  let stretch: NodeId[] = [];
  const flush = () => {
    const wanted = sectionId === undefined || heading === sectionId;
    if (heading !== undefined) sorted.push(heading);
    sorted.push(...(wanted ? sortStretch(nodes, stretch, way, locale) : stretch));
  };
  for (const id of entries) {
    if (nodes.get(id)?.type === 'separator') {
      flush();
      heading = id;
      stretch = [];
    } else {
      stretch.push(id);
    }
  }
  flush();
  if (sorted.every((id, i) => id === entries[i])) return undefined;
  const next = [...top];
  slots.forEach((index, i) => (next[index] = sorted[i]!));
  return next;
}

/**
 * Whether sorting has anything to put in order: at least two windows in one stretch (the
 * list's windows before its first section, or a section). The menu offers it only then.
 */
export function canSortWindows(nodes: Nodes, scope: SortScope): boolean {
  const where = resolve(nodes, scope);
  if (!where) return false;
  const { listId, sectionId } = where;
  const top = nodes.get(ROOT_ID)?.children ?? [];
  let heading: NodeId | undefined;
  let windows = 0;
  for (const id of top) {
    const node = nodes.get(id);
    if (!node || (node.listId ?? MAIN_LIST) !== listId) continue;
    if (node.type === 'separator') {
      heading = id;
      windows = 0;
    } else if (
      node.type === 'window' &&
      node.archivedAt === undefined &&
      (sectionId === undefined || heading === sectionId)
    ) {
      windows++;
      if (windows >= 2) return true;
    }
  }
  return false;
}
