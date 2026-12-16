/**
 * Working through a window tab by tab: which saved tab opens next after one was
 * closed, in the order of the list or at random. Pure; the background opens it.
 */
import type { NodeId, TabNode, TreeNode, WindowNode } from './types';
import { windowOf } from './rules';
import { isStartTab } from './start-tabs';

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

/** The next tab of a window that works tab by tab, as `nextTab` chose it. */
export interface NextChoice {
  id: NodeId;
  /** Chosen by the reading mark, from the queue, in the window's order or at random. */
  source: NextOnClose | 'mark' | 'queue';
  /** In order: no saved tab followed, so the first one from the top of the window came. */
  wrapped: boolean;
}

/**
 * The reading mark of a window that counts: the first tab in the window's order that carries
 * it and is no start tab (`isStartTab`). Two marks come from two devices setting one at once; the next move
 * clears the others (`markOnly` in `reading-mark.ts`).
 */
export function markedTab(
  tabs: readonly TabNode[],
  window: WindowNode | undefined,
): TabNode | undefined {
  return tabs.find((tab) => tab.readingMark === true && !isStartTab(tab, window));
}

/** Whether a tab waits in the queue of its window: saved, placed there, and no start tab. */
export function isQueued(tab: TabNode, window: WindowNode | undefined): boolean {
  return tab.queueOrder !== undefined && tab.chromeTabId === null && !isStartTab(tab, window);
}

/**
 * The saved tabs of a window that open before its own order or chance decides, the first one
 * first: a saved tab that carries the reading mark, then the queue by `queueOrder` (the same
 * number on two tabs, from two devices: by id, so that all devices agree). Worked out from what
 * the tabs say now, so one that is gone, open, pinned or a start tab leaves no gap.
 */
export function waitingTabs(tabs: readonly TabNode[], window: WindowNode | undefined): TabNode[] {
  const marked = markedTab(tabs, window);
  const queued = tabs
    .filter((tab) => tab !== marked && isQueued(tab, window))
    .sort((a, b) => a.queueOrder! - b.queueOrder! || (a.id < b.id ? -1 : 1));
  return marked?.chromeTabId === null ? [marked, ...queued] : queued;
}

/**
 * The one place that decides which saved tab a window that works tab by tab opens next, for
 * every way it opens one: after its last open tab closed or was deleted (`after`: that tab,
 * `exclude`: the tabs that just went, still saved when they were kept), and when the window
 * itself opens (no `after`). Only saved tabs that are no start tabs count (`isStartTab`: pinned,
 * or marked "Open with the window"): those open with the window, never as its next tab.
 *
 * The reading mark (`markedTab`) comes first: on a saved tab, that tab opens next, in both
 * modes; then the first tab of the queue (`waitingTabs`). With none waiting, in order, the place
 * of the mark counts instead of `after`: the first such tab after
 * it, else the first from the top (`wrapped`); without a mark, after `after`. At random: any
 * of them. `ignoreMark`: "Open a random tab", which asks for chance only, so the queue does not
 * count either. Undefined: none left.
 */
export function nextTab(
  nodes: Nodes,
  windowId: NodeId,
  mode: NextOnClose,
  {
    after,
    exclude = new Set(),
    random = Math.random,
    ignoreMark = false,
  }: {
    after?: NodeId;
    exclude?: ReadonlySet<NodeId>;
    random?: () => number;
    ignoreMark?: boolean;
  } = {},
): NextChoice | undefined {
  const node = nodes.get(windowId);
  const window = node?.type === 'window' ? node : undefined;
  const tabs = tabsInOrder(nodes, windowId);
  const candidate = (tab: TabNode) =>
    tab.chromeTabId === null && !isStartTab(tab, window) && !exclude.has(tab.id);
  const mark = ignoreMark ? undefined : markedTab(tabs, window);
  const waiting = ignoreMark ? undefined : waitingTabs(tabs, window).find(candidate);
  if (waiting) {
    return { id: waiting.id, source: waiting === mark ? 'mark' : 'queue', wrapped: false };
  }
  if (mode === 'random') {
    const candidates = tabs.filter(candidate);
    if (candidates.length === 0) return undefined;
    const index = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));
    return { id: candidates[index]!.id, source: 'random', wrapped: false };
  }
  const anchor = mark?.id ?? after;
  const index = anchor === undefined ? -1 : tabs.findIndex((tab) => tab.id === anchor);
  const following = tabs.slice(index + 1).find(candidate);
  if (following) return { id: following.id, source: 'order', wrapped: false };
  const first = tabs.slice(0, index + 1).find(candidate);
  return first && { id: first.id, source: 'order', wrapped: true };
}

/**
 * The saved tab the tree marks with "Opens next" in a window that works tab by tab: in order
 * the one `nextTab` gives when the window opens (the marked one, the first of the queue, or the
 * first after the mark's place); at random only one that waits (`waitingTabs`), as the rest is
 * chance. Never the open tab
 * being read. Undefined: none, or the window does not work tab by tab.
 */
export function nextShown(nodes: Nodes, windowId: NodeId): NodeId | undefined {
  const window = nodes.get(windowId);
  if (window?.type !== 'window' || !window.nextOnClose) return undefined;
  if (window.nextOnClose === 'order') return nextTab(nodes, windowId, 'order')?.id;
  return waitingTabs(tabsInOrder(nodes, windowId), window)[0]?.id;
}

/** A window that went with its last open tab and opens again in a moment, with this tab. */
export interface NextOpening {
  windowId: NodeId;
  tabId: NodeId;
}

/** The windows that open again with their next tab (window → tab), as the views are told. */
export function nextOpenings(windows: ReadonlyMap<NodeId, NodeId>): NextOpening[] {
  return [...windows].map(([windowId, tabId]) => ({ windowId, tabId }));
}

/**
 * Whether the tree shows that a window opens again with its next tab, in the moment after its
 * last open tab closed: the background said so (`pending`, the windows it is about to open
 * again), the window still works through its tabs, and it is not open in the browser (the
 * browser closed it, and it has not opened again yet). The mark goes when the window opens
 * again, or when the background says no next tab opens.
 */
export function opensNextShown(
  window: TreeNode | undefined,
  pending: readonly NextOpening[],
): boolean {
  if (
    window?.type !== 'window' ||
    !window.nextOnClose ||
    !pending.some((opening) => opening.windowId === window.id)
  ) {
    return false;
  }
  return window.chromeWindowId === null || window.closingSince !== undefined;
}

/**
 * Whether a tab's row shows that it is the one that opens in a moment: the next tab of a
 * window that shows it opens again (`opensNextShown`), still saved and still in that window.
 * In a long window its row is often far from the window's row.
 */
export function nextTabShown(
  nodes: Nodes,
  tabId: NodeId,
  pending: readonly NextOpening[],
): boolean {
  const opening = pending.find((entry) => entry.tabId === tabId);
  if (!opening) return false;
  const tab = nodes.get(tabId);
  if (tab?.type !== 'tab' || tab.chromeTabId !== null) return false;
  return (
    windowOf(nodes, tabId)?.id === opening.windowId &&
    opensNextShown(nodes.get(opening.windowId), pending)
  );
}

/**
 * The tab to bring into view when the background says which windows open again: the next tab
 * of a window that was not said before (`before`), if it is still a saved tab of that window.
 * There the active tab will be in a moment; following the active tab shows it already.
 */
export function nextTabToShow(
  nodes: Nodes,
  before: readonly NextOpening[],
  now: readonly NextOpening[],
): NodeId | undefined {
  for (const opening of now) {
    if (before.some((entry) => entry.windowId === opening.windowId)) continue;
    const tab = nodes.get(opening.tabId);
    if (tab?.type !== 'tab' || tab.chromeTabId !== null) continue;
    if (windowOf(nodes, opening.tabId)?.id === opening.windowId) return opening.tabId;
  }
  return undefined;
}

/**
 * Whether following the active tab waits: a window shows that it opens again with its next
 * tab (`opensNextShown`), and the active tab is not in such a window. Closing the window's
 * last tab made another window's tab active; the list stays with the window that opens again,
 * and follows its next tab when it is there. Once no window waits, it follows again.
 */
export function followWaits(
  nodes: Nodes,
  pending: readonly NextOpening[],
  activeId: NodeId | undefined,
): boolean {
  const waiting = pending
    .map((opening) => opening.windowId)
    .filter((id) => opensNextShown(nodes.get(id), pending));
  if (waiting.length === 0) return false;
  const active = activeId === undefined ? undefined : windowOf(nodes, activeId);
  return active === undefined || !waiting.includes(active.id);
}
