import { isKeptIn } from './archive';
import { windowLabel } from './labels';
import { staysWhenClosed } from './start-windows';
import { ROOT_ID, type NodeId, type TabNode, type TreeNode, type WindowNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A saved tab that has not been used for a long time. */
export interface CleanupTab {
  id: NodeId;
  title: string;
  url: string;
  /** When it was used last, or kept on purpose; undefined if nobody knows. */
  lastUsed?: number;
}

/** The candidates of one window. */
export interface CleanupWindow {
  id: NodeId;
  label: string;
  named: boolean;
  tabs: CleanupTab[];
  /** Whether the window holds nothing but these tabs, so it can go as a whole. */
  whole: boolean;
}

export interface CleanupCandidates {
  /** Tabs older than the limit, by window in list order. */
  old: CleanupWindow[];
  /** Saved tabs without any date (for example from an old import), by window. */
  undated: CleanupWindow[];
}

/** When a tab counts as used last: used in the browser, or kept in a clean-up. */
export function lastUsedOf(tab: TabNode): number | undefined {
  const times = [tab.lastAccessed, tab.keptAt].filter((time): time is number => time !== undefined);
  return times.length > 0 ? Math.max(...times) : undefined;
}

/**
 * The saved tabs of the main list (not the archive) that were not used for `maxAgeDays`,
 * and those without any date. Open tabs never count, nor tabs with a note or a favorite
 * mark, nor one marked "Open with the window" where that counts: the user chose to keep them. A window with a favorite mark never goes as a whole.
 */
export function cleanupCandidates(
  nodes: Nodes,
  now: number,
  maxAgeDays: number,
): CleanupCandidates {
  const limit = now - maxAgeDays * DAY_MS;
  const old: CleanupWindow[] = [];
  const undated: CleanupWindow[] = [];
  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    const window = nodes.get(id);
    if (window?.type !== 'window' || window.archivedAt !== undefined) continue;
    const oldTabs: CleanupTab[] = [];
    const undatedTabs: CleanupTab[] = [];
    let others = 0;
    const visit = (nodeId: NodeId) => {
      const node = nodes.get(nodeId);
      if (!node) return;
      if (node.type === 'tab' && node.chromeTabId === null && !isKeptIn(node, window)) {
        const lastUsed = lastUsedOf(node);
        const tab = { id: node.id, title: node.title, url: node.url, lastUsed };
        if (lastUsed === undefined) undatedTabs.push(tab);
        else if (lastUsed < limit) oldTabs.push(tab);
        else others++;
      } else if (node.type !== 'group') {
        others++;
      }
      node.children.forEach(visit);
    };
    window.children.forEach(visit);
    const entry = (tabs: CleanupTab[], whole: boolean): CleanupWindow => ({
      id: window.id,
      label: windowLabel(nodes, window as WindowNode),
      named: staysWhenClosed(nodes, window as WindowNode),
      tabs,
      whole,
    });
    // A favorite window stays, so it is never "nothing but these tabs".
    if ((window as WindowNode).favoriteAt !== undefined) others++;
    const total = oldTabs.length + undatedTabs.length;
    if (oldTabs.length > 0) old.push(entry(oldTabs, others === 0 && undatedTabs.length === 0));
    if (undatedTabs.length > 0)
      undated.push(entry(undatedTabs, others === 0 && total === undatedTabs.length));
  }
  return { old, undated };
}

/** Whether a window holds nothing but these entries (and groups), as now. */
export function holdsJust(nodes: Nodes, windowId: NodeId, ids: readonly NodeId[]): boolean {
  const chosen = new Set(ids);
  const visit = (id: NodeId): boolean => {
    const node = nodes.get(id);
    if (!node) return true;
    if (node.type !== 'group' && !chosen.has(id)) return false;
    return node.children.every(visit);
  };
  return nodes.get(windowId)?.children.every(visit) ?? false;
}

/** The number of tabs in a list of candidate windows. */
export function tabCount(windows: readonly CleanupWindow[]): number {
  return windows.reduce((sum, window) => sum + window.tabs.length, 0);
}

/**
 * What deleting the selected tabs means: a window that would be left empty goes as a whole
 * (open windows never, they hold open tabs); otherwise the tabs go one by one, and their
 * sub-tabs move up.
 */
export function cleanupPlan(
  windows: readonly CleanupWindow[],
  selected: ReadonlySet<NodeId>,
): { windows: NodeId[]; tabs: NodeId[] } {
  const plan = { windows: [] as NodeId[], tabs: [] as NodeId[] };
  for (const window of windows) {
    const chosen = window.tabs.filter((tab) => selected.has(tab.id)).map((tab) => tab.id);
    if (chosen.length === 0) continue;
    if (window.whole && chosen.length === window.tabs.length) plan.windows.push(window.id);
    else plan.tabs.push(...chosen);
  }
  return plan;
}

/** Whether it is time to suggest a clean-up again; `intervalDays` 0 means never. */
export function cleanupDue(lastPrompt: number, now: number, intervalDays: number): boolean {
  return intervalDays > 0 && now - lastPrompt >= intervalDays * DAY_MS;
}
