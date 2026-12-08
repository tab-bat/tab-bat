/**
 * The plan for a window that works through its tabs (out of the browser actions, so that it
 * can be tested on a plain tree): which saved tab opens next when tabs go, and when none does.
 * A next tab opens only when the tabs that go were the window's last open ones: a tab the page
 * or the user opened beside the current one just closes.
 */
import { nextTab, tabsInOrder, type NextOnClose } from '../../tree/next-tab';
import { windowOf } from '../../tree/rules';
import type { NodeId, TreeNode, WindowNode } from '../../tree/types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** Tabs closed within this time of each other open only one next tab. */
export const NEXT_TOGETHER_MS = 600;

/** Windows closing within this time of each other close together (the browser ending). */
const CLOSING_TOGETHER_MS = 1500;

/** A next tab to open in a window; `next` undefined: none left, which is said. */
export interface NextPlan {
  windowId: NodeId;
  next?: NodeId;
}

/**
 * The window of the tabs that go, if it works through its tabs, is open in the browser, has
 * no other tab open (in a group or below another tab too), and did not open a next tab just
 * now (`openedAt`: when each window opened its last one).
 */
function workingWindow(
  nodes: Nodes,
  going: readonly NodeId[],
  openedAt: ReadonlyMap<NodeId, number>,
  now: number,
): { id: NodeId; mode: NextOnClose } | undefined {
  const window = going[0] === undefined ? undefined : windowOf(nodes, going[0]);
  if (!window?.nextOnClose || window.chromeWindowId === null) return undefined;
  if (now - (openedAt.get(window.id) ?? 0) < NEXT_TOGETHER_MS) return undefined;
  const others = tabsInOrder(nodes, window.id).some(
    (tab) => tab.chromeTabId !== null && !going.includes(tab.id),
  );
  if (others) return undefined;
  return { id: window.id, mode: window.nextOnClose };
}

/**
 * Tabs the user deletes in Tab-Bat: the next tab of their window, worked out before they go
 * (after the last of them, none of them). Undefined when the window does not work through
 * its tabs, keeps another tab open, or opened one just now.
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
 * the window's last open one, which takes the window along.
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
  return { windowId: window.id, next };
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
