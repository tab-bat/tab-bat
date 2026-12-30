import { autoWindowLabel, tabsOf, type WindowLabelMode } from './labels';
import {
  groupsOf,
  linkTarget,
  targetWindow,
  type TargetItem,
  type TargetSections,
} from './link-targets';
import type { NextOnClose } from './next-tab';
import { oneByOneOpens, type OneByOneOpens } from './open-window';
import { inState } from './state-filter';
import { countsAsNamed } from './start-windows';
import {
  ROOT_ID,
  type SectionColor,
  type GroupNode,
  type NodeId,
  type SeparatorNode,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from './types';

/** How many favicons and tab titles an entry carries to make an unnamed window recognisable. */
export const QUICK_ICONS = 5;
export const QUICK_TITLES = 10;

/** A window in the quick list, or a favourite tab, group or section. */
export interface QuickEntry {
  id: NodeId;
  /** What tells it from the others where one entry can stand in several sections; else `id`. */
  key?: string;
  kind: 'window' | 'tab' | 'group' | 'section';
  /** The name, or the title of the active (or first) tab. */
  label: string;
  named: boolean;
  favorite: boolean;
  /** Locked windows open tab by tab only. */
  locked: boolean;
  /** A window that works tab by tab, and how. */
  nextOnClose?: NextOnClose;
  /** A closed window set to one by one only: what a click opens (`oneByOneOpens`). */
  opens?: OneByOneOpens;
  open: boolean;
  /** The browser window used last (not the tree window). */
  current: boolean;
  /** Tabs of a window or group; windows of a section; nothing for a tab. */
  tabCount: number;
  /** The first tabs, for their favicons. */
  iconTabs: TabNode[];
  /** The titles of the first tabs, for a tooltip, and how many tabs are not among them. */
  titles: string[];
  moreTitles: number;
  /** While searching: the title of the first tab that matches, if the label does not. */
  matchedTab?: string;
  /** Among the sections of targets, a group: its color. */
  color?: SectionColor;
  /** A group listed right below its window: that window's label, which its own leaves out. */
  below?: string;
}

/** How the quick list is sorted. */
export const QUICK_SORT_BYS = ['tree', 'name', 'favorite', 'used', 'tabs'] as const;
export type QuickSortBy = (typeof QUICK_SORT_BYS)[number];

export interface QuickSort {
  by: QuickSortBy;
  /** The other way round than usual for this order. */
  reversed: boolean;
  /** Favourites, open windows and closed named windows apart (default), or one list. */
  grouped: boolean;
}

export const DEFAULT_QUICK_SORT: QuickSort = { by: 'tree', reversed: false, grouped: true };

export type QuickSectionKey = 'recent' | 'favorites' | 'locked' | 'open' | 'named' | 'all';

export interface QuickSection {
  key: QuickSectionKey;
  entries: QuickEntry[];
}

export interface QuickList {
  /** Non-empty sections in the order shown: favourites, open, closed named; or just `all`. */
  sections: QuickSection[];
}

/**
 * The favourites, the other open windows and the other closed named windows (also those kept
 * in the list, `countsAsNamed`), sorted as chosen. A search keeps the windows where every word
 * of the query is in the label, or in the title or address of one tab; windows that match by
 * their label come first.
 *
 * With `targets`, the places a link can go ("Find a target …", `link-targets.ts`): every
 * window that is neither archived nor closing (saved unnamed ones under "named"), each
 * followed by its groups, and no tabs or sections; the windows in `leaveOut` (that of a tab
 * to move) are left out with their groups.
 */
export function quickList(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  {
    query = '',
    currentWindowId,
    sort = DEFAULT_QUICK_SORT,
    labelMode = 'domains',
    targets = false,
    leaveOut,
    unnamedGroup = '',
  }: {
    query?: string;
    currentWindowId?: number;
    sort?: QuickSort;
    labelMode?: WindowLabelMode;
    targets?: boolean;
    /** Windows not offered as targets. */
    leaveOut?: ReadonlySet<NodeId>;
    /** The name of a group without a title. */
    unnamedGroup?: string;
  } = {},
): QuickList {
  const terms = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => {
    const lower = text.toLocaleLowerCase();
    return terms.every((term) => lower.includes(term));
  };

  const found: { key: QuickSectionKey; entry: QuickEntry; byLabel: boolean; node: Marked }[] = [];
  const favoriteKey: QuickSectionKey = sort.grouped ? 'favorites' : 'all';
  const addFavorite = (entry: QuickEntry, node: Marked, text: string) => {
    if (terms.length === 0 || matches(text))
      found.push({ key: favoriteKey, entry, byLabel: true, node });
  };
  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    const node = nodes.get(id);
    if (node?.type === 'separator' && node.favoriteAt !== undefined) {
      if (!targets) addFavorite(sectionEntry(nodes, node, labelMode), node, node.text ?? '');
      continue;
    }
    if (node?.type !== 'window' || node.archivedAt !== undefined) continue;
    if (targets && (!linkTarget(nodes, id) || leaveOut?.has(id))) continue;
    // The same states as the tree's state filter.
    const open = inState(node, 'open');
    const favorite = inState(node, 'favorites');
    const key: QuickSectionKey = !sort.grouped
      ? 'all'
      : favorite
        ? 'favorites'
        : open
          ? 'open'
          : 'named';
    const tabs = tabsOf(nodes, id);
    const entry = toEntry(node, tabs, labelMode, currentWindowId);
    if (node.nextOnClose) entry.nextOnClose = node.nextOnClose;
    const opens = oneByOneOpens(nodes, id);
    if (opens !== undefined) entry.opens = opens;
    // Favourite groups and tabs right after their window (in tree order); as targets, every
    // group of the window, in the window's section unless it is a favourite.
    const addTabs = () => {
      for (const group of groupsOf(nodes, node)) {
        if (!targets && group.favoriteAt === undefined) continue;
        const groupEntry = toGroupEntry(nodes, group, entry, unnamedGroup);
        const text = `${groupEntry.label} ${groupEntry.titles.join(' ')}`;
        if (group.favoriteAt !== undefined) addFavorite(groupEntry, group, text);
        else if (terms.length === 0 || matches(text)) {
          found.push({ key, entry: groupEntry, byLabel: true, node: group });
        }
      }
      if (targets) return;
      for (const tab of tabs.filter((t) => t.favoriteAt !== undefined)) {
        addFavorite(
          tabEntry(tab, currentWindowId, node),
          tab,
          `${tab.title} ${tab.url} ${tab.note ?? ''}`,
        );
      }
    };
    // A closed window stands here when it stays closed: named, or kept in the list.
    if (!open && !favorite && !countsAsNamed(node) && !targets) {
      addTabs();
      continue;
    }
    if (terms.length === 0 || matches(entry.label)) {
      found.push({ key, entry, byLabel: true, node });
    } else {
      const tab = tabs.find((t) => matches(`${t.title} ${t.url}`));
      if (tab) {
        found.push({
          key,
          entry: { ...entry, matchedTab: tab.title || tab.url },
          byLabel: false,
          node,
        });
      }
    }
    addTabs();
  }

  const sorted = sortEntries(found, sort);
  // While searching, matches by the label come before matches by a tab.
  const ranked = [...sorted.filter((f) => f.byLabel), ...sorted.filter((f) => !f.byLabel)];
  const keys: QuickSectionKey[] = sort.grouped ? ['favorites', 'open', 'named'] : ['all'];
  return {
    sections: keys
      .map((key) => ({ key, entries: ranked.filter((f) => f.key === key).map((f) => f.entry) }))
      .filter((section) => section.entries.length > 0),
  };
}

/**
 * The sections of targets (`targetSections`) as entries of the quick list: used last,
 * favourites, windows that open tabs one by one only, open windows. A window's groups stand
 * right below it, a favourite group whose window is a favourite too only there.
 */
export function targetQuickSections(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  sections: TargetSections,
  {
    labelMode = 'domains',
    unnamedGroup = '',
  }: { labelMode?: WindowLabelMode; unnamedGroup?: string } = {},
): QuickSection[] {
  const windows = new Set(sections.favorites.map(({ target }) => target.id));
  const favorites = sections.favorites.filter(({ target }) => {
    const window = target.type === 'group' ? targetWindow(nodes, target) : undefined;
    return window === undefined || !windows.has(window.id);
  });
  const entries = (key: QuickSectionKey, items: readonly TargetItem[]) =>
    items.flatMap(({ target, groups }): QuickEntry[] => {
      const window = targetWindow(nodes, target);
      if (!window) return [];
      const own = toEntry(window, tabsOf(nodes, window.id), labelMode);
      const group = (node: GroupNode, below: boolean): QuickEntry => ({
        ...toGroupEntry(nodes, node, own, unnamedGroup),
        ...(node.color ? { color: node.color } : {}),
        ...(below ? { label: node.title || unnamedGroup, below: own.label } : {}),
        key: `${key}:${node.id}`,
      });
      if (target.type === 'group') return [group(target, false)];
      return [{ ...own, key: `${key}:${own.id}` }, ...groups.map((node) => group(node, true))];
    });
  return [
    { key: 'recent' as const, entries: entries('recent', sections.recent) },
    { key: 'favorites' as const, entries: entries('favorites', favorites) },
    { key: 'locked' as const, entries: entries('locked', sections.locked) },
    { key: 'open' as const, entries: entries('open', sections.open) },
  ].filter((section) => section.entries.length > 0);
}

/**
 * Sorts by the chosen order; its usual direction: names A to Z, the newest favourites and the
 * windows used last first, the most tabs first. Windows without the value (no favourite, never
 * focused) come last, in tree order, which is also the tie breaker.
 */
/** What the quick list can hold. */
type Marked = WindowNode | TabNode | GroupNode | SeparatorNode;

function sortEntries<T extends { entry: QuickEntry; node: Marked }>(
  items: T[],
  { by, reversed }: QuickSort,
): T[] {
  const withIndex = items.map((item, index) => ({ item, index }));
  const value = ({ item }: { item: T }): number | string | undefined => {
    if (by === 'name') return item.entry.label.toLocaleLowerCase();
    if (by === 'favorite') return item.node.favoriteAt;
    if (by === 'used') {
      const node = item.node;
      return node.type === 'window'
        ? node.lastFocusedAt
        : node.type === 'tab'
          ? node.lastAccessed
          : undefined;
    }
    if (by === 'tabs') return item.entry.tabCount;
    return undefined;
  };
  const descending = by === 'favorite' || by === 'used' || by === 'tabs';
  const direction = (descending ? -1 : 1) * (reversed ? -1 : 1);
  withIndex.sort((a, b) => {
    if (by === 'tree') return (a.index - b.index) * direction;
    const va = value(a);
    const vb = value(b);
    if (va === undefined || vb === undefined) {
      if (va !== vb) return va === undefined ? 1 : -1;
      return a.index - b.index;
    }
    const compared =
      typeof va === 'string' ? va.localeCompare(vb as string) : (va as number) - (vb as number);
    return compared === 0 ? a.index - b.index : compared * direction;
  });
  return withIndex.map(({ item }) => item);
}

/** A group, named with its window (`window`: the window's entry). */
function toGroupEntry(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  group: GroupNode,
  window: QuickEntry,
  unnamedGroup: string,
): QuickEntry {
  const tabs = tabsOf(nodes, group.id);
  return {
    id: group.id,
    kind: 'group',
    label: `${group.title || unnamedGroup} · ${window.label}`,
    named: Boolean(group.title),
    favorite: group.favoriteAt !== undefined,
    locked: window.locked,
    open: group.chromeGroupId !== null,
    current: window.current,
    tabCount: tabs.length,
    iconTabs: tabs.slice(0, QUICK_ICONS),
    titles: tabs.slice(0, QUICK_TITLES).map((t) => t.title || t.url),
    moreTitles: Math.max(0, tabs.length - QUICK_TITLES),
  };
}

function tabEntry(
  tab: TabNode,
  currentWindowId: number | undefined,
  window: WindowNode,
): QuickEntry {
  return {
    id: tab.id,
    kind: 'tab',
    label: tab.note ? `${tab.note} · ${tab.title || tab.url}` : tab.title || tab.url,
    named: false,
    favorite: true,
    locked: false,
    open: tab.chromeTabId !== null,
    current: currentWindowId !== undefined && window.chromeWindowId === currentWindowId,
    tabCount: 0,
    iconTabs: [tab],
    titles: [tab.url],
    moreTitles: 0,
  };
}

function sectionEntry(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  node: SeparatorNode,
  labelMode: WindowLabelMode,
): QuickEntry {
  const top = nodes.get(ROOT_ID)?.children ?? [];
  const windows: NodeId[] = [];
  for (const id of top.slice(top.indexOf(node.id) + 1)) {
    const next = nodes.get(id);
    if (next?.type === 'separator') break;
    if (next?.type === 'window' && next.archivedAt === undefined) windows.push(id);
  }
  return {
    id: node.id,
    kind: 'section',
    label: node.text ?? '',
    named: true,
    favorite: true,
    locked: false,
    open: false,
    current: false,
    tabCount: windows.length,
    iconTabs: [],
    titles: windows.map((id) => {
      const window = nodes.get(id) as WindowNode;
      return window.name ?? autoWindowLabel(tabsOf(nodes, id), labelMode);
    }),
    moreTitles: 0,
  };
}

function toEntry(
  node: WindowNode,
  tabs: TabNode[],
  labelMode: WindowLabelMode,
  currentWindowId?: number,
): QuickEntry {
  return {
    id: node.id,
    kind: 'window',
    label: node.name ?? autoWindowLabel(tabs, labelMode),
    named: node.name !== undefined,
    favorite: node.favoriteAt !== undefined,
    locked: Boolean(node.locked),
    open: node.chromeWindowId !== null,
    current: currentWindowId !== undefined && node.chromeWindowId === currentWindowId,
    tabCount: tabs.length,
    iconTabs: tabs.slice(0, QUICK_ICONS),
    titles: tabs.slice(0, QUICK_TITLES).map((t) => t.title || t.url),
    moreTitles: Math.max(0, tabs.length - QUICK_TITLES),
  };
}

/**
 * Where showing a window from the quick list lands in the tree: on its active tab while it
 * is open, as that is where the user goes; else on the window itself.
 */
export function revealTarget(nodes: ReadonlyMap<NodeId, TreeNode>, id: NodeId): NodeId {
  const node = nodes.get(id);
  if (node?.type !== 'window' || node.chromeWindowId === null) return id;
  return tabsOf(nodes, id).find((tab) => tab.chromeTabId !== null && tab.active)?.id ?? id;
}

/** The entries in the order the list shows them. */
export function quickOrder(list: QuickList): QuickEntry[] {
  return list.sections.flatMap((section) => section.entries);
}

/** The entries of one section, or none. */
export function quickSection(list: QuickList, key: QuickSectionKey): QuickEntry[] {
  return list.sections.find((section) => section.key === key)?.entries ?? [];
}
