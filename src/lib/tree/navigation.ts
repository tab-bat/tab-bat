import { listOf } from './lists';
import { sectionMembers, sectionOf } from './sections';
import { isArchivedWindow, ROOT_ID, type ListId, type NodeId, type TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** A jump within the window of a row. */
export type WindowJump = 'window' | 'last' | 'active';

/**
 * Where a jump within the window of a row lands: the window row itself, its last tab (in
 * list order, however deep), or its active tab (the one in front, or for a saved window the
 * one that was in front last). Undefined if there is no such row.
 */
export function windowJumpTarget(nodes: Nodes, id: NodeId, jump: WindowJump): NodeId | undefined {
  let windowId: NodeId | undefined;
  for (let node = nodes.get(id); node; node = nodes.get(node.parentId ?? '')) {
    if (node.type === 'window') {
      windowId = node.id;
      break;
    }
  }
  if (windowId === undefined) return undefined;
  if (jump === 'window') return windowId;
  const tabs: TreeNode[] = [];
  const visit = (parentId: NodeId) => {
    for (const childId of nodes.get(parentId)?.children ?? []) {
      const child = nodes.get(childId);
      if (child?.type === 'tab') tabs.push(child);
      if (child) visit(childId);
    }
  };
  visit(windowId);
  if (jump === 'last') return tabs.at(-1)?.id;
  const active = tabs.filter((tab) => tab.type === 'tab' && tab.active);
  return (active.find((tab) => tab.type === 'tab' && tab.chromeTabId !== null) ?? active[0])?.id;
}

/** The open windows of the main list (not the archive), in list order. */
export function openWindows(nodes: Nodes): NodeId[] {
  return (nodes.get(ROOT_ID)?.children ?? []).filter((id) => {
    const node = nodes.get(id);
    return node?.type === 'window' && node.chromeWindowId !== null && !node.archivedAt;
  });
}

/**
 * Where a jump to a window lands: its active open tab, however deep, so that a window with
 * many saved tabs above its one open tab shows that tab and not the title. Without an
 * active tab the first open one, otherwise the window itself.
 */
export function jumpTarget(nodes: Nodes, windowId: NodeId): NodeId {
  let firstOpen: NodeId | undefined;
  const visit = (id: NodeId): NodeId | undefined => {
    for (const childId of nodes.get(id)?.children ?? []) {
      const child = nodes.get(childId);
      if (child?.type === 'tab' && child.chromeTabId !== null) {
        if (child.active) return child.id;
        firstOpen ??= child.id;
      }
      const found = visit(childId);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return visit(windowId) ?? firstOpen ?? windowId;
}

/**
 * The open window to jump to from `current` (the window the user is at, if it is one of
 * `windows`) or from a position: `before` is how many of the windows lie above the place the
 * user looks at. At either end it starts over from the other end.
 */
export function nextOpenWindow(
  windows: readonly NodeId[],
  direction: 1 | -1,
  from: { current?: NodeId; before: number },
): NodeId | undefined {
  if (windows.length === 0) return undefined;
  const at = from.current === undefined ? -1 : windows.indexOf(from.current);
  let index: number;
  if (at !== -1) index = at + direction;
  else index = direction > 0 ? from.before : from.before - 1;
  return windows[(index + windows.length) % windows.length];
}

/** What "collapse all" and "expand all" work on. */
export type CollapseScope = 'windows' | 'sections';

/**
 * The entries whose collapsed state changes. Windows: collapsing folds the windows of the
 * main list and the archive; expanding opens them and everything inside them. Sections: the
 * headings of sections that have entries.
 */
export function collapseChanges(nodes: Nodes, scope: CollapseScope, collapsed: boolean): NodeId[] {
  const top = nodes.get(ROOT_ID)?.children ?? [];
  const changes: NodeId[] = [];
  const add = (node: TreeNode | undefined) => {
    if (node && Boolean(node.collapsed) !== collapsed) changes.push(node.id);
  };
  for (const id of top) {
    const node = nodes.get(id);
    if (scope === 'sections') {
      if (node?.type === 'separator' && sectionMembers(nodes, id).length > 0) add(node);
      continue;
    }
    if (node?.type !== 'window') continue;
    if (node.children.length > 0) add(node);
    if (collapsed) continue;
    const inside = [...node.children];
    while (inside.length > 0) {
      const child = nodes.get(inside.pop()!);
      if (!child || child.children.length === 0) continue;
      add(child);
      inside.push(...child.children);
    }
  }
  return changes;
}

/** What has to open so that an entry shows in the tree. */
export interface RevealPlan {
  /** Collapsed parents (innermost first), then a collapsed section above the entry. */
  unfold: NodeId[];
  /** Whether the entry lies in the archive while the archive is closed. */
  openArchive: boolean;
  /** The entry's list, if its head is collapsed. */
  openList?: ListId;
}

/**
 * What hides an entry and has to open to show it: its collapsed parents, the collapsed
 * section its window is in, the closed archive and a collapsed list head. Undefined if the
 * entry is not in the tree (any more).
 */
export function revealPlan(
  nodes: Nodes,
  id: NodeId,
  view: { archiveOpen: boolean; hiddenLists?: ReadonlySet<ListId> },
): RevealPlan | undefined {
  const node = nodes.get(id);
  if (!node || node.type === 'root') return undefined;
  const unfold: NodeId[] = [];
  let top: NodeId = id;
  for (let n: TreeNode | undefined = node; n && n.parentId !== null;) {
    const parent = nodes.get(n.parentId);
    if (parent && parent.type !== 'root' && parent.collapsed) unfold.push(parent.id);
    if (parent?.type === 'root') top = n.id;
    n = parent;
  }
  const section = sectionOf(nodes, top);
  if (section?.collapsed) unfold.push(section.id);
  const window = nodes.get(top);
  const openArchive = isArchivedWindow(window) && !view.archiveOpen;
  const list = listOf(nodes, top);
  return { unfold, openArchive, ...(view.hiddenLists?.has(list) ? { openList: list } : {}) };
}

/** How many entries are out of sight, and the name of what hides them if it is one thing. */
export interface FoldedAway {
  count: number;
  name?: string;
}

/**
 * Which of these windows of the archive are out of sight once they are back in the list, in a
 * collapsed section or list: said then, since they would seem to be gone. Undefined: none.
 */
export function foldedAway(
  nodes: Nodes,
  ids: readonly NodeId[],
  hiddenLists: ReadonlySet<ListId> | undefined,
  listName: (listId: ListId) => string,
): FoldedAway | undefined {
  const names = ids.flatMap((id) => {
    const plan = revealPlan(nodes, id, { archiveOpen: true, hiddenLists });
    // What hides it first: the list with its sections, else the section.
    if (plan?.openList !== undefined) return [listName(plan.openList)];
    const section = nodes.get(plan?.unfold[0] ?? '');
    return section ? [section.type === 'separator' ? (section.text ?? '') : ''] : [];
  });
  if (names.length === 0) return undefined;
  const name = names.every((one) => one === names[0]) ? names[0] : undefined;
  return { count: names.length, ...(name ? { name } : {}) };
}

/**
 * Where the side panel starts: the active tab of the window it is in, or that window's row
 * where the tab is folded away; nothing where even the window is hidden (in a collapsed
 * section or list). Only shows what is shown already: opening the panel unfolds nothing.
 */
export function panelStart(
  nodes: Nodes,
  chromeWindowId: number | undefined,
  view: { archiveOpen: boolean; hiddenLists?: ReadonlySet<ListId> },
): NodeId | undefined {
  if (chromeWindowId === undefined) return undefined;
  const windowId = nodes.get(ROOT_ID)?.children.find((id) => {
    const node = nodes.get(id);
    return node?.type === 'window' && node.chromeWindowId === chromeWindowId;
  });
  if (windowId === undefined) return undefined;
  const shown = (id: NodeId) => {
    const plan = revealPlan(nodes, id, view);
    return plan !== undefined && plan.unfold.length === 0 && !plan.openArchive && !plan.openList;
  };
  return [jumpTarget(nodes, windowId), windowId].find(shown);
}
