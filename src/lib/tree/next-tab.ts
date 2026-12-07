/**
 * Working through a window tab by tab: which saved tab opens next after one was
 * closed, in the order of the list or at random. Pure; the background opens it.
 */
import type { NodeId, TabNode, TreeNode } from './types';
import { windowOf } from './rules';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** How a window picks the next tab after one closes. */
export type NextOnClose = 'order' | 'random';

/** All tabs of a window, nested ones and those in groups too, in the order of the list. */
export function tabsInOrder(nodes: Nodes, windowId: NodeId): TabNode[] {
  const tabs: TabNode[] = [];
  const walk = (id: NodeId) => {
    for (const childId of nodes.get(id)?.children ?? []) {
      const child = nodes.get(childId);
      if (!child) continue;
      if (child.type === 'tab') tabs.push(child);
      walk(childId);
    }
  };
  walk(windowId);
  return tabs;
}

/**
 * The saved tab to open: in order, the next saved one after `after` (the closed tab), else
 * the closest one before it; at random, any saved one. `exclude`: tabs that just closed
 * (still saved when they were kept). Undefined: none left.
 */
export function nextTab(
  nodes: Nodes,
  windowId: NodeId,
  mode: NextOnClose,
  after?: NodeId,
  exclude: ReadonlySet<NodeId> = new Set(),
  random: () => number = Math.random,
): NodeId | undefined {
  const tabs = tabsInOrder(nodes, windowId);
  const saved = (tab: TabNode) => tab.chromeTabId === null && !exclude.has(tab.id);
  if (mode === 'random') {
    const candidates = tabs.filter(saved);
    if (candidates.length === 0) return undefined;
    return candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))]!
      .id;
  }
  const index = after === undefined ? -1 : tabs.findIndex((tab) => tab.id === after);
  for (let i = index + 1; i < tabs.length; i++) if (saved(tabs[i]!)) return tabs[i]!.id;
  for (let i = index - 1; i >= 0; i--) if (saved(tabs[i]!)) return tabs[i]!.id;
  return undefined;
}

/**
 * Whether the tree shows that a window opens again with its next tab, in the moment after its
 * last open tab closed: the background said so (`pending`, the windows it is about to open
 * again), the window still works through its tabs, and it is not open in the browser (the
 * browser closed it, and it has not opened again yet). The mark goes when the window opens
 * again, or when the background says no next tab opens.
 */
export function opensNextShown(window: TreeNode | undefined, pending: readonly NodeId[]): boolean {
  if (window?.type !== 'window' || !window.nextOnClose || !pending.includes(window.id)) {
    return false;
  }
  return window.chromeWindowId === null || window.closingSince !== undefined;
}

/**
 * Whether following the active tab waits: a window shows that it opens again with its next
 * tab (`opensNextShown`), and the active tab is not in such a window. Closing the window's
 * last tab made another window's tab active; the list stays with the window that opens again,
 * and follows its next tab when it is there. Once no window waits, it follows again.
 */
export function followWaits(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  pending: readonly NodeId[],
  activeId: NodeId | undefined,
): boolean {
  const waiting = pending.filter((id) => opensNextShown(nodes.get(id), pending));
  if (waiting.length === 0) return false;
  const active = activeId === undefined ? undefined : windowOf(nodes, activeId);
  return active === undefined || !waiting.includes(active.id);
}
