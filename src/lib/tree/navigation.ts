import { sectionMembers } from './sections';
import { ROOT_ID, type NodeId, type TreeNode } from './types';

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
