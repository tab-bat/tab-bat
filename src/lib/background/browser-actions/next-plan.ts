/**
 * The plan for a window that works through its tabs (out of the browser actions, so that it
 * can be tested on a plain tree): which saved tab opens next when tabs go, and when none does.
 * A next tab opens only when the tabs that go were the window's last open ones apart from
 * pinned tabs, which stay where they are: a tab the page or the user opened beside the current
 * one just closes, and when the current one closes beside several others, the window's own
 * rule picks the tab that comes to the front.
 */
import { nextTab, tabsInOrder, type NextOnClose } from '../../tree/next-tab';
import { windowOf } from '../../tree/rules';
import type { NodeId, TabNode, TreeNode, WindowNode } from '../../tree/types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** Tabs closed within this time of each other open only one next tab. */
export const NEXT_TOGETHER_MS = 600;

/** Windows closing within this time of each other close together (the browser ending). */
const CLOSING_TOGETHER_MS = 1500;

/** A tab that left the front this long ago still counts as the one in front when it closes. */
export const LEFT_FRONT_MS = 1000;

/**
 * A next tab to open in a window; `next` undefined: none left, which is said. `stays`: only
 * pinned tabs are left open, so the window stays and the next opens in it; otherwise the tab
 * that goes takes the window along, which opens again with the next.
 */
export interface NextPlan {
  windowId: NodeId;
  next?: NodeId;
  stays?: boolean;
}

/** The open tabs of a window that stay when `going` goes, in the window's order. */
function openOthers(nodes: Nodes, windowId: NodeId, going: readonly NodeId[]): TabNode[] {
  return tabsInOrder(nodes, windowId).filter(
    (tab) => tab.chromeTabId !== null && !going.includes(tab.id),
  );
}

/**
 * The window of the tabs that go, if it works through its tabs, is open in the browser, keeps
 * no other unpinned tab open (in a group or below another tab too), and did not open a next
 * tab just now (`openedAt`: when each window opened its last one). Pinned tabs going while
 * other pinned tabs stay bring nothing: only the last of all takes the window along.
 */
function workingWindow(
  nodes: Nodes,
  going: readonly NodeId[],
  openedAt: ReadonlyMap<NodeId, number>,
  now: number,
): { id: NodeId; mode: NextOnClose; stays: boolean } | undefined {
  const window = going[0] === undefined ? undefined : windowOf(nodes, going[0]);
  if (!window?.nextOnClose || window.chromeWindowId === null) return undefined;
  if (now - (openedAt.get(window.id) ?? 0) < NEXT_TOGETHER_MS) return undefined;
  const others = openOthers(nodes, window.id, going);
  if (others.some((tab) => !tab.pinned)) return undefined;
  const stays = others.length > 0;
  const pinnedOnly = going.every((id) => {
    const tab = nodes.get(id);
    return tab?.type === 'tab' && tab.pinned;
  });
  if (stays && pinnedOnly) return undefined;
  return { id: window.id, mode: window.nextOnClose, stays };
}

/**
 * Tabs the user deletes in Tab-Bat: the next tab of their window, worked out before they go
 * (after the last of them, none of them). Undefined when the window does not work through
 * its tabs, keeps another unpinned tab open, or opened one just now.
 */
export function nextBeforeDeleting(
  nodes: Nodes,
  tabIds: readonly NodeId[],
  openedAt: ReadonlyMap<NodeId, number>,
  now: number,
): (NextPlan & { mode: NextOnClose }) | undefined {
  const window = workingWindow(nodes, tabIds, openedAt, now);
  if (!window) return undefined;
  const next = nextTab(nodes, window.id, window.mode, tabIds.at(-1), new Set(tabIds));
  return { windowId: window.id, next, mode: window.mode };
}

/**
 * A tab the user closed in the browser: the next tab of its window, worked out while the tab
 * is still in its place. Undefined as for `nextBeforeDeleting`; so a plan means the tab was
 * the window's last open unpinned one: with pinned tabs left the window stays (`stays`),
 * else it goes along.
 */
export function nextAfterClosing(
  nodes: Nodes,
  tabId: NodeId,
  openedAt: ReadonlyMap<NodeId, number>,
  now: number,
): NextPlan | undefined {
  const window = workingWindow(nodes, [tabId], openedAt, now);
  if (!window) return undefined;
  const next = nextTab(nodes, window.id, window.mode, tabId, new Set([tabId]));
  return window.stays ? { windowId: window.id, next, stays: true } : { windowId: window.id, next };
}

/**
 * Whether a closed tab was the one in front of its window: the browser may say which tab it
 * brings to the front before it says that the tab closed, so the one that left the front just
 * before (`leftFront`, with when) counts too.
 */
export function closedInFront(
  tabId: number,
  inFront: number | undefined,
  leftFront: { tabId: number; at: number } | undefined,
  now: number,
): boolean {
  if (inFront === tabId) return true;
  return leftFront?.tabId === tabId && now - leftFront.at <= LEFT_FRONT_MS;
}

/**
 * The tab in front closed in a window that works through its tabs, and more than one other
 * unpinned tab of it stays open: the tab to bring to the front instead of the browser's
 * choice. In order the first of them in the window's order, at random any of them. Pinned
 * tabs are never chosen. Undefined when the rule does not apply.
 */
export function frontAfterClosing(
  nodes: Nodes,
  tabId: NodeId,
  random: () => number = Math.random,
): NodeId | undefined {
  const window = windowOf(nodes, tabId);
  if (!window?.nextOnClose || window.chromeWindowId === null) return undefined;
  const left = openOthers(nodes, window.id, [tabId]).filter((tab) => !tab.pinned);
  if (left.length < 2) return undefined;
  if (window.nextOnClose === 'order') return left[0]!.id;
  return left[Math.min(left.length - 1, Math.floor(random() * left.length))]!.id;
}

/**
 * Whether a window that went with its last open tab opens again with the next one: not when
 * it is not closing (any more), nor when other windows close with it (the browser is ending).
 */
export function windowToReopen(
  nodes: Iterable<TreeNode>,
  window: TreeNode | undefined,
): { window: WindowNode } | { skip: 'not-closing' | 'closing-together' } {
  if (window?.type !== 'window' || window.closingSince === undefined) {
    return { skip: 'not-closing' };
  }
  const closingSince = window.closingSince;
  for (const n of nodes) {
    if (
      n.type === 'window' &&
      n.id !== window.id &&
      n.closingSince !== undefined &&
      Math.abs(n.closingSince - closingSince) < CLOSING_TOGETHER_MS
    ) {
      return { skip: 'closing-together' };
    }
  }
  return { window };
}
