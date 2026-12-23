/**
 * The plan for a window that works through its tabs (out of the browser actions, so that it
 * can be tested on a plain tree): which saved tab opens next when tabs go, and when none does.
 * A next tab opens only when the tabs that go were the window's last open ones apart from
 * start tabs (`isStartTab`: pinned, or marked "Open with the window"), which stay where they are: a tab the page or the user opened beside the current
 * one just closes, and when the current one closes beside several others, the window's own
 * rule picks the tab that comes to the front.
 */
import { nextTab, tabsInOrder, type NextChoice, type NextOnClose } from '../../tree/next-tab';
import { windowOf } from '../../tree/rules';
import { isStartTab } from '../../tree/start-tabs';
import type { NodeId, TabNode, TreeNode, WindowNode } from '../../tree/types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** Tabs closed within this time of each other open only one next tab. */
export const NEXT_TOGETHER_MS = 600;

/** Windows closing within this time of each other close together (the browser ending). */
const CLOSING_TOGETHER_MS = 1500;

/**
 * A next tab to open in a window; `next` undefined: none left, which is said. `stays`: only
 * start tabs are left open, so the window stays and the next opens in it; otherwise the tab
 * that goes takes the window along, which opens again with the next.
 */
export interface NextPlan {
  windowId: NodeId;
  next?: NodeId;
  stays?: boolean;
  /** In order, no saved tab followed: the next is the first from the top, which is said. */
  wrapped?: boolean;
  /** How the next was chosen: by the reading mark, from the queue, in order or at random (for the log). */
  source?: NextChoice['source'];
}

/** The open tabs of a window that stay when `going` goes, in the window's order. */
function openOthers(nodes: Nodes, windowId: NodeId, going: readonly NodeId[]): TabNode[] {
  return tabsInOrder(nodes, windowId).filter(
    (tab) => tab.chromeTabId !== null && !going.includes(tab.id),
  );
}

/**
 * The window of the tabs that go, if it works through its tabs, is open in the browser, keeps
 * no other tab open but start tabs (in a group or below another tab too), and did not open a
 * next tab just now (`openedAt`: when each window opened its last one). Start tabs going while
 * other start tabs stay bring nothing: only the last of all takes the window along.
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
  if (others.some((tab) => !isStartTab(tab, window))) return undefined;
  const stays = others.length > 0;
  const startOnly = going.every((id) => {
    const tab = nodes.get(id);
    return tab?.type === 'tab' && isStartTab(tab, window);
  });
  if (stays && startOnly) return undefined;
  return { id: window.id, mode: window.nextOnClose, stays };
}

/** The part of a plan that the choice of the next tab gives. */
function planned(next: NextChoice | undefined): Pick<NextPlan, 'next' | 'wrapped' | 'source'> {
  if (!next) return { next: undefined };
  return next.wrapped
    ? { next: next.id, wrapped: true, source: next.source }
    : { next: next.id, source: next.source };
}

/**
 * Tabs the user deletes in Tab-Bat: the next tab of their window, worked out before they go
 * (after the last of them, none of them). Undefined when the window does not work through
 * its tabs, keeps another tab open that is no start tab, or opened one just now.
 */
export function nextBeforeDeleting(
  nodes: Nodes,
  tabIds: readonly NodeId[],
  openedAt: ReadonlyMap<NodeId, number>,
  now: number,
): (NextPlan & { mode: NextOnClose }) | undefined {
  const window = workingWindow(nodes, tabIds, openedAt, now);
  if (!window) return undefined;
  const next = nextTab(nodes, window.id, window.mode, {
    after: tabIds.at(-1),
    exclude: new Set(tabIds),
  });
  return { windowId: window.id, mode: window.mode, ...planned(next) };
}

/**
 * A tab the user closed in the browser: the next tab of its window, worked out while the tab
 * is still in its place. Undefined as for `nextBeforeDeleting`; so a plan means the tab was
 * the window's last open one, start tabs aside: with those left the window stays (`stays`),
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
  const next = nextTab(nodes, window.id, window.mode, { after: tabId, exclude: new Set([tabId]) });
  return { windowId: window.id, ...planned(next), ...(window.stays ? { stays: true } : {}) };
}

/**
 * The tab in front closed in a window that works through its tabs, and more than one other
 * tab of it, start tabs aside, stays open: the tab to bring to the front instead of the browser's
 * choice. In order the first of them in the window's order, at random any of them. Start
 * tabs are never chosen. Undefined when the rule does not apply.
 */
export function frontAfterClosing(
  nodes: Nodes,
  tabId: NodeId,
  random: () => number = Math.random,
): NodeId | undefined {
  const window = windowOf(nodes, tabId);
  if (!window?.nextOnClose || window.chromeWindowId === null) return undefined;
  const left = openOthers(nodes, window.id, [tabId]).filter((tab) => !isStartTab(tab, window));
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
