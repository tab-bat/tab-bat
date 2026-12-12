import { tabsOf } from './labels';
import { isOpen, type NodeId, type TreeNode } from './types';

/** The numbers in the tree's head: open windows and tabs, and all of them. */
export interface OverviewCounts {
  openWindows: number;
  openTabs: number;
  windows: number;
  tabs: number;
}

/**
 * Counts the windows among `ids` and their tabs (also those below other tabs, notes and
 * groups), and of them the open ones. Notes and separators among them are skipped.
 */
export function overviewCounts(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  ids: readonly NodeId[],
): OverviewCounts {
  const counts: OverviewCounts = { openWindows: 0, openTabs: 0, windows: 0, tabs: 0 };
  for (const id of ids) {
    const node = nodes.get(id);
    if (node?.type !== 'window') continue;
    const tabs = tabsOf(nodes, id);
    counts.windows++;
    counts.tabs += tabs.length;
    if (!isOpen(node)) continue;
    counts.openWindows++;
    counts.openTabs += tabs.filter(isOpen).length;
  }
  return counts;
}

/** The layouts of the head the maintainer chooses from; see `TreeOverview.svelte`. */
export const OVERVIEW_VARIANTS = ['a', 'b', 'c', 'd'] as const;
export type OverviewVariant = (typeof OVERVIEW_VARIANTS)[number];

/** The layout asked for in the page address (`?head=b`), otherwise the first. */
export function overviewVariant(search: string): OverviewVariant {
  const asked = new URLSearchParams(search).get('head')?.toLowerCase();
  return OVERVIEW_VARIANTS.find((variant) => variant === asked) ?? OVERVIEW_VARIANTS[0];
}
