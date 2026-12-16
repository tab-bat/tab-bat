/**
 * The queue of a window worked through tab by tab: the saved tabs the user chose to open before
 * the window's own order or chance decides. Pure: each function gives the changes, the background
 * applies them as one step to undo; `nextTab` (`next-tab.ts`) opens the first one.
 *
 * A queued tab says so itself (`queueOrder`), there is no list on the window: two devices that
 * change the queue at once would overwrite each other's list, while the tabs merge one by one.
 * What waits is read from the tabs as they are (`waitingTabs`), so a tab that is gone, open or a
 * start tab leaves no gap.
 *
 * Of the tabs that wait, the first one carries the reading mark as well, unless an open tab does:
 * so a device on a version without the queue opens that one first too. A marked saved tab without
 * a place in the queue is one whose reading was interrupted (the window closed) or where the
 * window's order goes on: it opens first, and leaves when another tab is chosen to open next.
 */
import { MAX_QUEUE_ORDER } from '../limits';
import { isQueued, nextShown, tabsInOrder, waitingTabs } from './next-tab';
import { markOnly, type MarkChange } from './reading-mark';
import { windowOf } from './rules';
import { isStartTab } from './start-tabs';
import { ROOT_ID, type NodeId, type TabNode, type TreeNode, type WindowNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/**
 * What to do with tabs in the queue of their window: "Open this tab next", "Add to queue" (or "Move
 * to the end"), "Move up", "Move down", "Remove from queue", or the place the first of them gets.
 */
export type QueueMove = 'next' | 'end' | 'up' | 'down' | 'remove' | number;

/** A window whose queue can be changed: worked tab by tab, not in the archive (only shown there). */
const worksWithQueue = (window: WindowNode | undefined): window is WindowNode =>
  window?.nextOnClose !== undefined && window.archivedAt === undefined;

/** The window in whose queue a node can wait: for a saved tab that is no start tab of it. */
export function queueWindowOf(nodes: Nodes, tabId: NodeId): WindowNode | undefined {
  const tab = nodes.get(tabId);
  if (tab?.type !== 'tab' || tab.chromeTabId !== null) return undefined;
  const window = windowOf(nodes, tabId);
  return worksWithQueue(window) && !isStartTab(tab, window) ? window : undefined;
}

/**
 * Whether "Open this tab next" is offered on a tab: one that can wait in the queue and is not the
 * one that opens next anyway (`nextShown`).
 */
export function canOpenNext(nodes: Nodes, tabId: NodeId): boolean {
  const window = queueWindowOf(nodes, tabId);
  return window !== undefined && nextShown(nodes, window.id) !== tabId;
}

/**
 * The place of a tab in the queue of its window, from 1, and how many wait. A tab first by the
 * reading mark alone counts once others wait behind it; on its own it is no queue.
 */
export function queuePlace(
  nodes: Nodes,
  tabId: NodeId,
): { place: number; count: number } | undefined {
  const window = queueWindowOf(nodes, tabId);
  if (!window) return undefined;
  const waiting = waitingTabs(tabsInOrder(nodes, window.id), window);
  const index = waiting.findIndex((tab) => tab.id === tabId);
  if (index === -1 || !waiting.some((tab) => tab.queueOrder !== undefined)) return undefined;
  return { place: index + 1, count: waiting.length };
}

/** The place someone typed for a tab in the queue: a whole number, at least 1. */
export function placeTyped(text: string): number | undefined {
  const typed = text.trim();
  return /^[+-]?\d+$/.test(typed) ? Math.max(1, Number(typed)) : undefined;
}

/** Whether tabs wait in the queue of a window, for "Clear queue". */
export function hasQueue(nodes: Nodes, windowId: NodeId): boolean {
  const window = nodes.get(windowId);
  if (window?.type !== 'window' || !worksWithQueue(window)) return false;
  return tabsInOrder(nodes, windowId).some((tab) => isQueued(tab, window));
}

/**
 * The window whose queue takes all of the dragged entries: each a tab that can wait in it.
 * Undefined when one of them is anything else, or they are in several windows.
 */
export function queueTakes(nodes: Nodes, ids: readonly NodeId[]): NodeId | undefined {
  const first = ids[0] === undefined ? undefined : queueWindowOf(nodes, ids[0]);
  if (!first) return undefined;
  return ids.every((id) => queueWindowOf(nodes, id)?.id === first.id) ? first.id : undefined;
}

/**
 * The place the first of these tabs gets when they are put at `place`, of one window: right behind
 * all that wait beside them at the latest, so several that wait already can land before it.
 */
export function placeOf(nodes: Nodes, ids: readonly NodeId[], place: number): number {
  const window = ids[0] === undefined ? undefined : queueWindowOf(nodes, ids[0]);
  if (!window) return place;
  const waiting = waitingTabs(tabsInOrder(nodes, window.id), window);
  return Math.min(place, waiting.filter((tab) => !ids.includes(tab.id)).length + 1);
}

/**
 * The changes that put tabs into the queue, move them in it or take them out. Tabs that cannot
 * wait are left out; tabs of several windows each change the queue of their own. Several go
 * together, in their order in the window. A place counts from 1 and is at most the end of the
 * queue. Empty when everything is so already.
 */
export function queueChanges(
  nodes: Nodes,
  tabIds: readonly NodeId[],
  move: QueueMove,
): MarkChange[] {
  const byWindow = new Map<NodeId, Set<NodeId>>();
  for (const id of tabIds) {
    const window = queueWindowOf(nodes, id);
    if (!window) continue;
    const ids = byWindow.get(window.id) ?? new Set();
    byWindow.set(window.id, ids.add(id));
  }
  return [...byWindow].flatMap(([windowId, ids]) => changesIn(nodes, windowId, ids, move));
}

/** `queueChanges` for the tabs of one window. */
function changesIn(
  nodes: Nodes,
  windowId: NodeId,
  ids: ReadonlySet<NodeId>,
  move: QueueMove,
): MarkChange[] {
  const window = nodes.get(windowId) as WindowNode;
  const tabs = tabsInOrder(nodes, windowId);
  const before = waitingTabs(tabs, window);
  const moved = tabs.filter((tab) => ids.has(tab.id));
  const after = reordered(before, moved, move);
  // A tab first by the reading mark alone joins the queue without a change of the order.
  const joins = after.some((tab) => ids.has(tab.id) && tab.queueOrder === undefined);
  const same = after.length === before.length && after.every((tab, i) => tab === before[i]);
  if (same && !joins) return [];

  const patches = new Map<NodeId, Omit<MarkChange, 'id'>>();
  const patch = (id: NodeId, change: Omit<MarkChange, 'id'>) =>
    patches.set(id, { ...patches.get(id), ...change });

  const stays = new Set(after);
  for (const tab of before) {
    if (stays.has(tab)) continue;
    if (tab.readingMark) patch(tab.id, { readingMark: undefined });
    if (tab.queueOrder !== undefined) patch(tab.id, { queueOrder: undefined });
  }
  // The open tab being read keeps the mark; else the first that waits carries it.
  const reading = tabs.find(
    (tab) => tab.readingMark && tab.chromeTabId !== null && !isStartTab(tab, window),
  );
  const marked = reading ?? after[0];
  if (marked) {
    for (const { id, ...change } of markOnly(nodes, windowId, marked.id)) patch(id, change);
  }
  // The mark alone keeps an interrupted tab first; it needs a place only behind another one.
  const interrupted = (tab: TabNode) =>
    tab === marked && tab === before[0] && tab.queueOrder === undefined && !ids.has(tab.id);
  const placed = after.filter((tab) => !interrupted(tab));
  const orders = ordersFor(placed, ids);
  placed.forEach((tab, i) => {
    if (tab.queueOrder !== orders[i]) patch(tab.id, { queueOrder: orders[i] });
  });
  return [...patches].map(([id, change]) => ({ id, ...change }));
}

/** The tabs that wait after a move, in their order. */
function reordered(
  before: readonly TabNode[],
  moved: readonly TabNode[],
  move: QueueMove,
): readonly TabNode[] {
  const going = new Set(moved);
  const rest = before.filter((tab) => !going.has(tab));
  const at = (index: number) => [...rest.slice(0, index), ...moved, ...rest.slice(index)];
  switch (move) {
    case 'remove':
      return rest;
    case 'end':
      return at(rest.length);
    case 'next':
      // Another tab chosen: one whose reading was interrupted is not what comes now.
      return [...moved, ...rest.filter((tab) => tab.queueOrder !== undefined)];
    case 'up':
    case 'down': {
      const index = before.findIndex((tab) => going.has(tab));
      if (index === -1) return before;
      return at(Math.max(0, index + (move === 'up' ? -1 : 1)));
    }
    default:
      return at(Math.min(Math.max(1, Math.trunc(move) || 1), rest.length + 1) - 1);
  }
}

/**
 * The numbers that bring `tabs` into their order: those not in `moving` keep theirs, each run of
 * others gets numbers between its neighbours. All count anew from 1 only where none fit between two
 * (the same number from two devices, or halved too often), where those that keep theirs do not stand
 * in its order (the one with the reading mark comes first whatever its number), or where the numbers
 * would grow too large.
 */
function ordersFor(tabs: readonly TabNode[], moving: ReadonlySet<NodeId>): number[] {
  const kept = tabs.map((tab) => (moving.has(tab.id) ? undefined : tab.queueOrder));
  const orders: number[] = [];
  for (let i = 0; i < tabs.length;) {
    const own = kept[i];
    if (own !== undefined) {
      orders.push(own);
      i++;
      continue;
    }
    let end = i;
    while (end < tabs.length && kept[end] === undefined) end++;
    const count = end - i;
    const low = i > 0 ? kept[i - 1] : undefined;
    const high = kept[end];
    for (let n = 1; n <= count; n++) {
      if (low !== undefined && high !== undefined) {
        orders.push(low + ((high - low) * n) / (count + 1));
      } else if (high !== undefined) orders.push(Math.ceil(high) - count - 1 + n);
      else orders.push(Math.floor(low ?? 0) + n);
    }
    i = end;
  }
  const fits = orders.every((order, i) => {
    if (Math.abs(order) > MAX_QUEUE_ORDER) return false;
    if (i === 0 || order > orders[i - 1]!) return true;
    // Two that had the same number stay as they are, while their ids give this order.
    const bothKept = kept[i] !== undefined && kept[i - 1] !== undefined;
    return bothKept && order === orders[i - 1] && tabs[i - 1]!.id < tabs[i]!.id;
  });
  return fits ? orders : tabs.map((_, i) => i + 1);
}

/**
 * "Clear queue": every tab of the window leaves it, also one that is open now and would wait
 * again once it is saved. The open tab being read, and a tab whose reading was interrupted, keep
 * the mark.
 */
export function clearQueueChanges(nodes: Nodes, windowId: NodeId): MarkChange[] {
  if (!hasQueue(nodes, windowId)) return [];
  return tabsInOrder(nodes, windowId)
    .filter((tab) => tab.queueOrder !== undefined)
    .map((tab) => ({
      id: tab.id,
      queueOrder: undefined,
      ...(tab.readingMark && tab.chromeTabId === null ? { readingMark: undefined } : {}),
    }));
}

/** What the rows of a window worked tab by tab show: the tab that opens next, and the places. */
export interface ShownQueue {
  next: NodeId | undefined;
  /** The place of each tab that waits, from 1. */
  places: ReadonlyMap<NodeId, number>;
}

/**
 * For the tree view: what each window worked tab by tab shows (not in the archive). Worked out
 * once for all rows, as each row asking for itself would go through its whole window.
 */
export function shownQueues(nodes: Nodes): Map<NodeId, ShownQueue> {
  const shown = new Map<NodeId, ShownQueue>();
  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    const window = nodes.get(id);
    if (window?.type !== 'window' || !worksWithQueue(window)) continue;
    const waiting = waitingTabs(tabsInOrder(nodes, id), window);
    const next = waiting[0]?.id ?? nextShown(nodes, id);
    shown.set(id, { next, places: new Map(waiting.map((tab, i) => [tab.id, i + 1])) });
  }
  return shown;
}
