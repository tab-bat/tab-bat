import { tabsOf } from './labels';
import { isArchivedWindow, isOpen, type NodeId, type TreeNode } from './types';

/** The numbers in the tree's head: open windows and tabs, and all of them. */
export interface OverviewCounts {
  openWindows: number;
  openTabs: number;
  windows: number;
  tabs: number;
}

/**
 * Counts the windows among `ids` and their tabs (also those below other tabs, notes and
 * groups), and of them the open ones. Archived windows, notes and separators among them are
 * skipped: the head counts the tree without the archive.
 */
export function overviewCounts(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  ids: readonly NodeId[],
): OverviewCounts {
  const counts: OverviewCounts = { openWindows: 0, openTabs: 0, windows: 0, tabs: 0 };
  for (const id of ids) {
    const node = nodes.get(id);
    if (node?.type !== 'window' || isArchivedWindow(node)) continue;
    const tabs = tabsOf(nodes, id);
    counts.windows++;
    counts.tabs += tabs.length;
    if (!isOpen(node)) continue;
    counts.openWindows++;
    counts.openTabs += tabs.filter(isOpen).length;
  }
  return counts;
}
