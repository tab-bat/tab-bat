/**
 * The reading mark of a window worked through tab by tab: which tab it is reading, or which
 * saved tab opens next (`readingMark` on a tab; `nextTab` in `next-tab.ts` asks it first).
 * Pure: each function gives the changes, the background applies them in the step that made
 * them, so that one undo takes them back together.
 *
 * - A start tab of the window (`isStartTab`: pinned, or marked "Open with the window") never
 *   carries it, and does not count as an open tab.
 * - It moves to a saved tab Tab-Bat opens while no other such tab of its window is open
 *   (`markOnOpening`): the window opening, the next tab, a saved tab opened by hand.
 * - The tab being read keeps it while other tabs wait: "Open this tab next" and the other entries
 *   for the queue (`queue.ts`) put it on a saved tab only while no open tab carries it.
 * - A tab that is being read waits no more: with the mark, an open tab leaves the queue.
 * - When the marked tab leaves the window without a successor opening (deleted, closed and
 *   gone, moved to another window or list, made a start tab), it jumps in order to the
 *   following saved tab, at random it goes (`settleMarks`); while tabs wait in the queue it
 *   goes too, as the first of them opens next. A moved tab carries no mark and no place in the
 *   queue, nor does one that moves along inside something else.
 * - Switching tab by tab on again in an open window sets it on the tab in front
 *   (`markOnSwitchOn`).
 * - Labs "the reading mark follows the tab in front" (`markOnFront`): the tab in front of an
 *   open window takes it, and the window ending leaves it there.
 */
import { markedTab, tabsInOrder, waitingTabs } from './next-tab';
import { isBlankPage } from './new-tab';
import { windowOf } from './rules';
import { isStartTab } from './start-tabs';
import type { NodeId, TabNode, TreeNode, WindowNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/**
 * A change on one tab of the reading mark (set or, as `undefined`, cleared) or of its place in
 * the queue, or of both. A field that is not named stays as it is.
 */
export interface MarkChange {
  id: NodeId;
  readingMark?: true | undefined;
  queueOrder?: number | undefined;
}

/** The change that takes a tab being read (open, with the mark) out of the queue, if it waits there. */
function waitsNoMore(tab: TabNode): Pick<MarkChange, 'queueOrder'> {
  return tab.chromeTabId !== null && tab.queueOrder !== undefined ? { queueOrder: undefined } : {};
}

/** Whether a node is a tab that carries the reading mark. */
export function carriesMark(node: TreeNode | null | undefined): node is TabNode {
  return node?.type === 'tab' && node.readingMark === true;
}

/**
 * The changes that put the mark on `tabId` alone in its window: set there, cleared on every
 * other tab of the window, also a second one from another device. An open tab leaves the queue
 * with it. Empty when it is so already.
 */
export function markOnly(
  nodes: Nodes,
  windowId: NodeId,
  tabId: NodeId,
  { leavesQueue = true }: { leavesQueue?: boolean } = {},
): MarkChange[] {
  const changes: MarkChange[] = [];
  for (const tab of tabsInOrder(nodes, windowId)) {
    const marked = tab.readingMark === true;
    if (tab.id === tabId && !marked) {
      changes.push({ id: tab.id, readingMark: true, ...(leavesQueue ? waitsNoMore(tab) : {}) });
    }
    if (tab.id !== tabId && marked) changes.push({ id: tab.id, readingMark: undefined });
  }
  return changes;
}

/**
 * Tab-Bat opens the saved tab `tabId`: in a window that works tab by tab, while no other
 * tab of it is open but start tabs, it becomes the tab being read and takes the mark. A tab
 * that opens beside another open one, and a start tab, leave the mark where it is.
 */
export function markOnOpening(nodes: Nodes, tabId: NodeId): MarkChange[] {
  const tab = nodes.get(tabId);
  if (tab?.type !== 'tab') return [];
  const window = windowOf(nodes, tabId);
  if (!window?.nextOnClose || isStartTab(tab, window)) return [];
  const othersOpen = tabsInOrder(nodes, window.id).some(
    (other) => other.id !== tabId && other.chromeTabId !== null && !isStartTab(other, window),
  );
  return othersOpen ? [] : markOnly(nodes, window.id, tabId);
}

/**
 * A tab opened as part of its whole window (or at the start) that already carries the mark: it
 * is being read now, so it waits no more.
 */
export function readOnOpening(nodes: Nodes, tabId: NodeId): MarkChange[] {
  const tab = nodes.get(tabId);
  if (!carriesMark(tab) || !windowOf(nodes, tabId)?.nextOnClose) return [];
  const leaves = waitsNoMore(tab);
  return 'queueOrder' in leaves ? [{ id: tabId, ...leaves }] : [];
}

/**
 * Tab by tab switched on again (from off) while the window is open: the mark goes anew to the
 * tab in front, if that is an open tab and no start tab. Switching between order and random, and
 * switching on a closed window, keep it where it is.
 */
export function markOnSwitchOn(nodes: Nodes, windowId: NodeId): MarkChange[] {
  const window = nodes.get(windowId);
  if (window?.type !== 'window' || !window.nextOnClose || window.chromeWindowId === null) {
    return [];
  }
  const front = tabsInOrder(nodes, windowId).find(
    (tab) => tab.active && tab.chromeTabId !== null && !isStartTab(tab, window),
  );
  return front ? markOnly(nodes, windowId, front.id) : [];
}

/**
 * Labs "the reading mark follows the tab in front" (`followsFront`; off: nothing, the mark
 * moves only on steps of reading): in an open window worked tab by tab that is not closing,
 * the tab in front takes the mark, unless it is a start tab or an empty new tab page, which
 * leave it where it is. Asked a moment after the front changed, and as the window ends
 * ("Close and keep", the browser closing it), so that the mark stays on the tab in front then.
 * A queued tab keeps its place in the queue while it carries the mark open: a look at it does
 * not reorder the queue set by hand; it leaves the queue once it is done (closed).
 */
export function markOnFront(nodes: Nodes, windowId: NodeId, followsFront: boolean): MarkChange[] {
  if (!followsFront) return [];
  const window = nodes.get(windowId);
  if (window?.type !== 'window' || !window.nextOnClose) return [];
  if (window.chromeWindowId === null || window.closingSince !== undefined) return [];
  const front = tabsInOrder(nodes, windowId).find((tab) => tab.active && tab.chromeTabId !== null);
  if (!front || isStartTab(front, window) || isBlankPage(front.url)) return [];
  return markOnly(nodes, windowId, front.id, { leavesQueue: false });
}

/** The window a node was in, walking up the parents as `get` gives them. */
function windowBy(get: (id: NodeId) => TreeNode | undefined, id: NodeId): NodeId | undefined {
  let node = get(id);
  const seen = new Set<NodeId>();
  while (node && !seen.has(node.id)) {
    if (node.type === 'window') return node.id;
    seen.add(node.id);
    node = node.parentId === null ? undefined : get(node.parentId);
  }
  return undefined;
}

/** A node if it is a window. */
const windowNode = (node: TreeNode | undefined): WindowNode | undefined =>
  node?.type === 'window' ? node : undefined;

/**
 * After a step, for each mark it took away: a marked tab that is gone (deleted, or closed and
 * gone), that left its window (moved to another window or list, itself or inside what was moved),
 * that is a start tab now (pinned, or marked so), or whose mark this step cleared. `step`: the nodes
 * the step changed, as they were before it (null: made by it); `nodes`: the tree now. A tab
 * that left or is a start tab loses its mark; then, when no other tab of the window carries one
 * now: when the lost tab was open and the window's only open tab now, start tabs aside, is one
 * the step opened (its successor, opened first so that the window stays), that one is being read
 * and takes the mark, as when the tab is closed in the browser (`successorOf`); otherwise in
 * order the mark jumps to the first tab after the lost one's place that was saved before the
 * step and still is, in the window and no start tab (from the top at the end); at random it is
 * gone, so that the next stays chance. While tabs wait in the queue it goes to the first of them,
 * which opens next anyway (`queue.ts`); it goes nowhere when the user took the marked tab out of
 * the queue (`leftQueue`).
 * A window that does not work tab by tab keeps nothing moving. Worked out on the state before,
 * so that the tabs that went in the same step are not chosen.
 */
export function settleMarks(
  step: ReadonlyMap<NodeId, TreeNode | null>,
  nodes: Nodes,
): MarkChange[] {
  const get = (id: NodeId): TreeNode | undefined =>
    step.has(id) ? (step.get(id) ?? undefined) : nodes.get(id);
  const previous = withMovedAlong(step, nodes, get);
  const changes: MarkChange[] = [];
  /** Per window, the tabs whose mark this step took away. */
  const lost = new Map<NodeId, NodeId[]>();
  changes.push(...leftWindow(previous, nodes, get));
  for (const [id, was] of previous) {
    if (!carriesMark(was)) continue;
    const windowBefore = windowBy(get, id);
    if (windowBefore === undefined || isStartTab(was, windowNode(get(windowBefore)))) continue;
    const now = nodes.get(id);
    const windowNow = windowOf(nodes, id);
    const stays =
      now?.type === 'tab' && !isStartTab(now, windowNow) && windowNow?.id === windowBefore;
    if (stays && now.readingMark === true) continue;
    if (carriesMark(now)) changes.push({ id, readingMark: undefined });
    if (stays && leftQueue(was, now)) continue;
    lost.set(windowBefore, [...(lost.get(windowBefore) ?? []), id]);
  }
  if (lost.size === 0) return changes;
  let before: Map<NodeId, TreeNode> | undefined;
  for (const [windowId, ids] of lost) {
    const window = nodes.get(windowId);
    if (window?.type !== 'window' || !window.nextOnClose) continue;
    const tabsNow = tabsInOrder(nodes, windowId);
    if (markedTab(tabsNow, window)) continue;
    const successor = successorOf(previous, nodes, windowId, ids);
    if (successor !== undefined) {
      changes.push({ id: successor.id, readingMark: true, ...waitsNoMore(successor) });
      continue;
    }
    const first = waitingTabs(tabsNow, window)[0];
    if (first) changes.push({ id: first.id, readingMark: true });
    if (first || window.nextOnClose !== 'order') continue;
    before ??= beforeStep(previous, nodes);
    const tabs = tabsInOrder(before, windowId);
    const windowThen = windowNode(before.get(windowId));
    const index = tabs.findIndex((tab) => ids.includes(tab.id));
    const savedNow = (tab: TabNode) => {
      if (tab.chromeTabId !== null || isStartTab(tab, windowThen)) return false;
      const now = nodes.get(tab.id);
      return (
        now?.type === 'tab' &&
        now.chromeTabId === null &&
        !isStartTab(now, window) &&
        windowOf(nodes, tab.id)?.id === windowId
      );
    };
    const target = tabs.slice(index + 1).find(savedNow) ?? tabs.slice(0, index + 1).find(savedNow);
    if (target) changes.push({ id: target.id, readingMark: true });
  }
  return changes;
}

/**
 * The nodes a step changed, and the tabs with a mark or a place in a queue that it took to
 * another window unchanged: below a tab, in a group or in a window that was moved or merged. The
 * tree notes the moved node only, so what is below one whose window changed is looked through,
 * each node once.
 */
function withMovedAlong(
  step: ReadonlyMap<NodeId, TreeNode | null>,
  nodes: Nodes,
  get: (id: NodeId) => TreeNode | undefined,
): ReadonlyMap<NodeId, TreeNode | null> {
  const all = new Map(step);
  const seen = new Set<NodeId>();
  for (const [id, was] of step) {
    const now = nodes.get(id);
    if (!was || !now || was.parentId === now.parentId || now.children.length === 0) continue;
    if (windowBy(get, id) === windowOf(nodes, id)?.id) continue;
    const below = [...now.children];
    while (below.length > 0) {
      const childId = below.pop()!;
      const child = nodes.get(childId);
      if (!child || seen.has(childId)) continue;
      seen.add(childId);
      below.push(...child.children);
      const counts = child.type === 'tab' && (child.readingMark || child.queueOrder !== undefined);
      if (counts && !all.has(childId)) all.set(childId, child);
    }
  }
  return all;
}

/**
 * The tabs that carry their place in a queue out of it: moved to another window or list, or a
 * start tab now (pinned, or marked so). They lose it, also while the window does not work tab by
 * tab: kept, it would put them into the queue of the window they are in now.
 */
function leftWindow(
  previous: ReadonlyMap<NodeId, TreeNode | null>,
  nodes: Nodes,
  get: (id: NodeId) => TreeNode | undefined,
): MarkChange[] {
  const changes: MarkChange[] = [];
  for (const [id, was] of previous) {
    if (was?.type !== 'tab' || was.queueOrder === undefined) continue;
    const now = nodes.get(id);
    if (now?.type !== 'tab' || now.queueOrder === undefined) continue;
    const window = windowOf(nodes, id);
    if (window?.id === windowBy(get, id) && !isStartTab(now, window)) continue;
    changes.push({ id, queueOrder: undefined });
  }
  return changes;
}

/**
 * Whether a marked tab was taken out of the queue by the user ("Remove from queue", "Clear
 * queue"): saved before and after, its place there gone with the mark. It was chosen, not read,
 * so nothing goes on from its place in the window.
 */
function leftQueue(was: TabNode, now: TabNode): boolean {
  return (
    was.chromeTabId === null &&
    now.chromeTabId === null &&
    was.queueOrder !== undefined &&
    now.queueOrder === undefined
  );
}

/**
 * The tab that took over from a marked tab being read: the step took away the mark of an open
 * tab (`lost`), and the window's only open tab now, start tabs aside, is one the step opened
 * (saved before it), as the window's last open tab closing opens the next.
 */
function successorOf(
  previous: ReadonlyMap<NodeId, TreeNode | null>,
  nodes: Nodes,
  windowId: NodeId,
  lost: readonly NodeId[],
): TabNode | undefined {
  const wasRead = lost.some((id) => {
    const was = previous.get(id);
    return was?.type === 'tab' && was.chromeTabId !== null;
  });
  if (!wasRead) return undefined;
  const window = windowNode(nodes.get(windowId));
  const open = tabsInOrder(nodes, windowId).filter(
    (tab) => tab.chromeTabId !== null && !isStartTab(tab, window),
  );
  if (open.length !== 1) return undefined;
  const was = previous.get(open[0]!.id);
  return was?.type === 'tab' && was.chromeTabId === null ? open[0]! : undefined;
}

/** The tree as it was before a step: `nodes` with the step's `previous` put back. */
function beforeStep(
  previous: ReadonlyMap<NodeId, TreeNode | null>,
  nodes: Nodes,
): Map<NodeId, TreeNode> {
  const before = new Map(nodes);
  for (const [id, node] of previous) {
    if (node) before.set(id, node);
    else before.delete(id);
  }
  return before;
}
