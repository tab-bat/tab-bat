/**
 * "Tab-Bat: Add link to ›" in the browser's menu on a link, and "Tab-Bat: Add this page to ›" on
 * a page (Firefox: on a tab of the tab strip too): which targets the menus offer and in which
 * order, what becomes of the link or page at each target, and what is said about its source.
 * Both menus are the same but for their ids and titles; a page is added as a copy, like a link,
 * and stays open where it is. A target is a window (open or saved) or a tab group in one. Pure:
 * the background builds the menus from `linkMenu` and adds with `linkLanding` and `linkContainer`.
 *
 * The menu is the browser's own: Chrome builds it before the right-click, the same in every
 * window, private ones too (one background spans both, `incognito: 'spanning'`). So it offers
 * only entries of normal lists (like the address bar's search); the private windows and private
 * lists are targets only in "Find a target …", Tab-Bat's own window. Its ⚠ marks follow the
 * window in front (`marksForFront`), as a right-click brings its window to the front.
 */
import { MAX_NODE_ID_LENGTH, MAX_TEXT_LENGTH } from '../limits';
import { droppableUrl } from './dropped-links';
import { autoWindowLabel, tabsOf } from './labels';
import { listOf } from './lists';
import { windowOf } from './rules';
import {
  ROOT_ID,
  type GroupNode,
  type ListId,
  type NodeId,
  type TreeNode,
  type WindowNode,
} from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** How many targets used last the menu may show at most, and by default. */
export const MAX_LINK_RECENT = 10;
export const DEFAULT_LINK_RECENT = 3;
/** Entries on one level of the menu at most; everything else through "Find a target …". */
export const MENU_LEVEL_MAX = 15;
/** Characters of a target's name in the menu. */
export const MENU_LABEL_MAX = 60;
/** Characters of a link's title, as it is saved. */
export const LINK_TITLE_MAX = 1000;

/** Which of the two menus: on a link, or on a page (and Firefox's tab strip). */
export type MenuKind = 'link' | 'page';

/** The id of each menu's own entry in the browser's menu; everything of it starts with it. */
export const MENU_ROOTS: Readonly<Record<MenuKind, string>> = { link: 'tb-link', page: 'tb-page' };

export type LinkTarget = WindowNode | GroupNode;

/**
 * The target a node stands for, or undefined: a window that is neither archived nor closing,
 * or a tab group in such a window. Any list; the menu leaves out those kept private.
 */
export function linkTarget(nodes: Nodes, id: NodeId): LinkTarget | undefined {
  const node = nodes.get(id);
  if (node?.type === 'window') return node.parentId === ROOT_ID && usable(node) ? node : undefined;
  if (node?.type !== 'group') return undefined;
  const window = windowAbove(nodes, node);
  return window && usable(window) ? node : undefined;
}

const usable = (window: WindowNode) =>
  window.archivedAt === undefined && window.closingSince === undefined;

/** The window a group is in, if that window is on the top level. */
function windowAbove(nodes: Nodes, group: GroupNode): WindowNode | undefined {
  const window = windowOf(nodes, group.id);
  return window?.parentId === ROOT_ID ? window : undefined;
}

/** The window of a target: itself, or the one its group is in. */
export function targetWindow(nodes: Nodes, target: LinkTarget): WindowNode | undefined {
  return target.type === 'window' ? target : windowAbove(nodes, target);
}

/** The groups of a window, in tree order (also below tabs and notes). */
export function groupsOf(nodes: Nodes, window: WindowNode): GroupNode[] {
  const groups: GroupNode[] = [];
  const stack = [...window.children].reverse();
  while (stack.length > 0) {
    const node = nodes.get(stack.pop()!);
    if (node?.type === 'group') groups.push(node);
    else if (node?.type === 'tab' || node?.type === 'note') {
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!);
    }
  }
  return groups;
}

/** A window's name, or its sites, as the quick list shows it by default. */
export function windowName(nodes: Nodes, window: WindowNode): string {
  return window.name ?? autoWindowLabel(tabsOf(nodes, window.id), 'domains');
}

/** What a target is called: a window by its name, a group with its window's. */
export function targetLabel(nodes: Nodes, target: LinkTarget, unnamedGroup: string): string {
  if (target.type === 'window') return windowName(nodes, target);
  const window = targetWindow(nodes, target);
  const group = target.title || unnamedGroup;
  return window ? `${group} · ${windowName(nodes, window)}` : group;
}

/** Where a link added to a target ends up. */
export type LinkLanding = 'open' | 'saved';

/**
 * A window open here gets the link opened in the background ("for now"): its group too, if
 * that is open. Anything else gets it as a saved tab at its end ("for later"): a saved window,
 * one open only on another device (that device opens it there, as for every tab added to a
 * window open there), a window set to "open tabs one by one only", one worked through tab by
 * tab (the link waits in the queue), and a saved group in an open window.
 */
export function linkLanding(nodes: Nodes, target: LinkTarget): LinkLanding {
  const window = targetWindow(nodes, target);
  if (!window || window.chromeWindowId === null) return 'saved';
  if (window.locked || window.nextOnClose) return 'saved';
  if (target.type === 'group' && target.chromeGroupId === null) return 'saved';
  return 'open';
}

/**
 * The container the link goes into: the one most tabs of the target are in (of a group, its
 * tabs; of a window, all of them), none if most are in none. A tie goes to the later tab, the
 * one nearer to where the link goes. Firefox only; Chrome's tabs have none.
 */
export function linkContainer(nodes: Nodes, target: LinkTarget): string | undefined {
  const counts = new Map<string, number>();
  let best = '';
  for (const tab of tabsOf(nodes, target.id)) {
    const container = tab.container ?? '';
    const count = (counts.get(container) ?? 0) + 1;
    counts.set(container, count);
    if (count >= (counts.get(best) ?? 0)) best = container;
  }
  return best || undefined;
}

/** A link as the menu gives it: only addresses of web pages and files, a title of one line. */
export interface MenuLink {
  url: string;
  title: string;
}

/** The link the menu was used on, or undefined if it is none Tab-Bat takes. */
export function menuLink(url: unknown, text: unknown): MenuLink | undefined {
  if (typeof url !== 'string' || url.length > MAX_TEXT_LENGTH || !droppableUrl(url))
    return undefined;
  const title =
    typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, LINK_TITLE_MAX) : '';
  return { url, title: title || url };
}

/**
 * The page the menu on a page was used on: the tab's address and title (Firefox's tab strip
 * names the tab right-clicked, which need not be the one in front); without a tab address, the
 * address the click names, with itself as the title. Undefined if it is none Tab-Bat takes.
 */
export function menuPage(
  tab: { url?: unknown; title?: unknown } | undefined,
  pageUrl: unknown,
): MenuLink | undefined {
  if (typeof tab?.url === 'string' && tab.url !== '') return menuLink(tab.url, tab.title);
  return menuLink(pageUrl, undefined);
}

/** The targets used last, newest first, with this one in front; each once, at most ten. */
export function rememberTarget(used: readonly NodeId[], id: NodeId): NodeId[] {
  return [id, ...used.filter((other) => other !== id)].slice(0, MAX_LINK_RECENT);
}

/** The stored targets used last, as far as they can be taken: ids, each once, at most ten. */
export function usedTargetsOf(value: unknown): NodeId[] {
  if (!Array.isArray(value)) return [];
  const ids: NodeId[] = [];
  for (const id of value) {
    if (
      typeof id === 'string' &&
      id.length > 0 &&
      id.length <= MAX_NODE_ID_LENGTH &&
      !ids.includes(id)
    ) {
      ids.push(id);
    }
    if (ids.length >= MAX_LINK_RECENT) break;
  }
  return ids;
}

/** How many targets used last the menu shows: a whole number from 0 to ten, else undefined. */
export function parseLinkRecent(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(MAX_LINK_RECENT, Math.floor(value)));
}

/** An entry of the menu, as the browser's menus take it (`parentId` by nesting). */
export type MenuEntry =
  | { kind: 'target'; id: string; title: string }
  | { kind: 'submenu'; id: string; title: string; children: MenuEntry[] }
  | { kind: 'separator'; id: string };

/** The texts the menu shows. */
export interface MenuTexts {
  root: string;
  openWindows: string;
  wholeWindow: string;
  find: string;
  unnamedGroup: string;
  /** A target's number of tabs, after its name: "(12)". */
  tabCount: (count: number) => string;
}

export interface MenuOptions {
  /** Whether a list's entries are kept private: never in the browser's menu. */
  keptPrivate: (listId: ListId) => boolean;
  /** The targets used last, newest first (`usedTargetsOf`). */
  used: readonly NodeId[];
  /** How many of them to show (0 to ten). */
  recentCount: number;
  /**
   * The link is on a page kept private (a private window, a private list's tab): every
   * target, all normal, carries a ⚠, and adding asks first. Firefox says on which tab the menu
   * opens before it shows; Chrome builds it ahead for the window in front (`marksForFront`),
   * and asks after the click either way.
   */
  fromPrivate: boolean;
  texts: MenuTexts;
  /** Firefox takes "&" as the mark of a menu key: written twice there. */
  ampersands: boolean;
  /** The menu on links (the default) or the one on pages; only its ids and texts differ. */
  menu?: MenuKind;
}

/**
 * A menu entry's id for a target in a section; `parseMenuId` reads it back. A target in a
 * window's submenu (its groups, "(whole window)") has `in:` before it: a favourite group of a
 * favourite window is in the section twice, once in the window and once on its own, and the
 * browser refuses a second entry with the same id.
 */
const targetId = (root: string, section: string, id: NodeId, inWindow = false) =>
  `${root}:${section}:${inWindow ? 'in:' : ''}t:${id}`;
const windowMenuId = (root: string, section: string, id: NodeId) => `${root}:${section}:w:${id}`;

/** What a click on a menu entry asks for, and in which menu. */
export type MenuAsk = { menu: MenuKind } & ({ find: true } | { targetId: NodeId });

/**
 * What a click on a menu entry asks for: a target, or the search, in the menu on links or the
 * one on pages; undefined if none of ours.
 */
export function parseMenuId(id: unknown): MenuAsk | undefined {
  if (typeof id !== 'string') return undefined;
  const match = /^tb-(link|page):(?:find|(?:recent|fav|locked|open):(?:in:)?t:(.+))$/s.exec(id);
  if (!match) return undefined;
  const menu: MenuKind = match[1] === 'page' ? 'page' : 'link';
  return match[2] === undefined ? { menu, find: true } : { menu, targetId: match[2] };
}

/**
 * The menu "Tab-Bat: Add link to ›" (or, with `menu: 'page'`, "Tab-Bat: Add this page to ›"),
 * one entry with the targets below it, in sections, each
 * left out when empty: used last; favourites (windows and groups); windows set to "open tabs
 * one by one only"; "Open windows ›"; "Find a target …". A window with groups is a submenu:
 * "(whole window)", then its groups. At most `MENU_LEVEL_MAX` entries on a level: the sections
 * that come first fill it, and everything else is found through "Find a target …". Every target
 * shows its number of tabs after its name, "(whole window)" not: its window's line above has it.
 */
export function linkMenu(nodes: Nodes, options: MenuOptions): MenuEntry {
  const { texts } = options;
  const root = MENU_ROOTS[options.menu ?? 'link'];
  const warn = options.fromPrivate ? '⚠ ' : '';
  /** A name cut to `MENU_LABEL_MAX` with the count after it: the name is cut, not the count. */
  const shown = (text: string, count?: number) => {
    const after = count === undefined ? '' : ` ${texts.tabCount(count)}`;
    const room = MENU_LABEL_MAX - after.length;
    const short = text.length > room ? `${text.slice(0, room - 1)}…` : text;
    const title = `${short}${after}`;
    return options.ampersands ? title.replace(/&/g, '&&') : title;
  };
  /** The tabs of a target as the tree and the quick list count them, open and saved. */
  const counted = (target: LinkTarget) => tabsOf(nodes, target.id).length;
  const offered = (target: LinkTarget | undefined): target is LinkTarget =>
    target !== undefined && !options.keptPrivate(listOf(nodes, target.id));

  const windows: WindowNode[] = [];
  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    const node = linkTarget(nodes, id);
    if (node?.type === 'window' && offered(node)) windows.push(node);
  }

  /** A target as a leaf, or a window with groups as a submenu (not with `leaf`). */
  const entry = (section: string, target: LinkTarget, prefix = '', leaf = false): MenuEntry => {
    const label = targetLabel(nodes, target, texts.unnamedGroup);
    const title = `${warn}${prefix}${shown(label, counted(target))}`;
    const groups = target.type === 'window' && !leaf ? groupsOf(nodes, target) : [];
    if (groups.length === 0) {
      return { kind: 'target', id: targetId(root, section, target.id), title };
    }
    return {
      kind: 'submenu',
      id: windowMenuId(root, section, target.id),
      title,
      children: [
        {
          kind: 'target',
          id: targetId(root, section, target.id, true),
          title: `${warn}${texts.wholeWindow}`,
        },
        ...groups.slice(0, MENU_LEVEL_MAX - 1).map((group): MenuEntry => ({
          kind: 'target',
          id: targetId(root, section, group.id, true),
          title: `${warn}${shown(group.title || texts.unnamedGroup, counted(group))}`,
        })),
      ],
    };
  };

  const recent = options.used
    .map((id) => linkTarget(nodes, id))
    .filter(offered)
    .slice(0, Math.max(0, Math.min(MAX_LINK_RECENT, options.recentCount)))
    // The very target used: a window as a whole, not its groups to choose from again.
    .map((target) => entry('recent', target, '↻ ', true));
  const favorites: MenuEntry[] = [];
  for (const window of windows) {
    if (window.favoriteAt !== undefined) favorites.push(entry('fav', window, '★ '));
    for (const group of groupsOf(nodes, window)) {
      if (group.favoriteAt !== undefined) favorites.push(entry('fav', group, '★ '));
    }
  }
  const locked = windows
    .filter((window) => window.locked && window.favoriteAt === undefined)
    .map((window) => entry('locked', window));
  const open = windows
    .filter((window) => window.chromeWindowId !== null)
    .slice(0, MENU_LEVEL_MAX)
    .map((window) => entry('open', window));

  // The fixed entries at the end take their room first; the sections fill the rest in order.
  let room = MENU_LEVEL_MAX - 1 - (open.length > 0 ? 1 : 0);
  const sections: MenuEntry[][] = [];
  for (const section of [recent, favorites, locked]) {
    const taken = section.slice(0, Math.max(0, room));
    room -= taken.length;
    if (taken.length > 0) sections.push(taken);
  }
  if (open.length > 0) {
    sections.push([
      {
        kind: 'submenu',
        id: `${root}:open`,
        title: shown(texts.openWindows),
        children: open,
      },
    ]);
  }
  sections.push([{ kind: 'target', id: `${root}:find`, title: shown(texts.find) }]);
  const children: MenuEntry[] = [];
  sections.forEach((section, i) => {
    if (i > 0) children.push({ kind: 'separator', id: `${root}:sep:${i}` });
    children.push(...section);
  });
  return { kind: 'submenu', id: root, title: shown(texts.root), children };
}

/** The window in front, as the browser says: its id, and whether it is a private window. */
export interface FrontWindow {
  windowId: number;
  incognito: boolean;
}

/**
 * Whether the menu marks its targets with ⚠ while this window is in front: a private window,
 * or an open window of a list kept private (found by its browser id). A window the tree does
 * not know (yet), and no window known in front, mark nothing: the question after the click
 * still asks for every link that would leave a private list.
 */
export function marksForFront(
  nodes: Nodes,
  front: FrontWindow | undefined,
  keptPrivate: (listId: ListId) => boolean,
): boolean {
  if (!front) return false;
  if (front.incognito) return true;
  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    const node = nodes.get(id);
    if (node?.type === 'window' && node.chromeWindowId === front.windowId) {
      return keptPrivate(listOf(nodes, node.id));
    }
  }
  return false;
}
