/**
 * The start tabs of a window set to one by one only or worked tab by tab: the tabs that open
 * with it, that are never its next or a random tab, that do not carry the reading mark and do
 * not count as a tab being read. A pinned tab is one by itself; any other tab by the mark
 * "Open with the window" (`startTab`), for a tab that is to stay in its place in the window.
 *
 * The one place that decides it. What means the browser's own pin (its place at the left, an
 * unpin before a close, unloading, groups, matching what Firefox brings back) asks `pinned`.
 */
import { windowOf } from './rules';
import type { NodeId, TabNode, TreeNode, WindowNode } from './types';

/** The modes of a window that decide whether the mark counts. */
type Modes = Pick<WindowNode, 'locked' | 'nextOnClose'>;

/** Whether a window has a mode in which tabs open one by one, so that the mark counts in it. */
export function opensOneByOne(window: Modes | undefined): boolean {
  return Boolean(window?.locked) || window?.nextOnClose !== undefined;
}

/**
 * Whether the mark "Open with the window" of a tab counts in its window. In a window with
 * neither mode (moved there, or the modes switched off) it is kept but does nothing.
 */
export function opensWithWindow(
  tab: Pick<TabNode, 'startTab'>,
  window: Modes | undefined,
): boolean {
  return tab.startTab === true && opensOneByOne(window);
}

/** Whether a tab is a start tab of its window: pinned, or marked while the mark counts. */
export function isStartTab(
  tab: Pick<TabNode, 'pinned' | 'startTab'>,
  window: Modes | undefined,
): boolean {
  return tab.pinned || opensWithWindow(tab, window);
}

/**
 * Whether "Open with the window" is offered on a tab: where the mark counts, not in the archive
 * (which is only shown). A pinned tab opens with its window anyway; it is offered there only to
 * take the mark off.
 */
export function canOpenWithWindow(nodes: ReadonlyMap<NodeId, TreeNode>, tabId: NodeId): boolean {
  const tab = nodes.get(tabId);
  if (tab?.type !== 'tab' || (tab.pinned && !tab.startTab)) return false;
  const window = windowOf(nodes, tabId);
  return opensOneByOne(window) && window?.archivedAt === undefined;
}
