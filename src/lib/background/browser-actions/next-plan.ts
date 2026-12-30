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

/** A next tab that closes sooner than this after it opened was hardly read: it counts as quick. */
export const NEXT_QUICK_MS = 600;

/**
 * How many next tabs open in a row while each closes quickly. More than a user closes in one
 * go: pages that close themselves at once (a download, a link to an app) would otherwise take
 * the whole window along, one tab after the other.
 */
export const NEXT_IN_A_ROW = 5;

/** The next tabs a window opened in a row: when the last one did, and how many. */
export interface NextRun {
  openedAt: number;
  count: number;
}

/** Whether the tab that closes now is the last next tab opened, hardly read. */
export function closedQuickly(run: NextRun | undefined, now: number): run is NextRun {
  return run !== undefined && now - run.openedAt < NEXT_QUICK_MS;
}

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
  /**
   * A tab of the window closed just before, and its next one had not opened in it yet. Going
   * with the whole window now, this tab was closed with it, not read: nothing opens.
   */
  overtakes?: boolean;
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
 * The window of the open tabs that go, if it works through its tabs, is open in the browser and
 * keeps no other tab open but start tabs (in a group or below another tab too). Start tabs
 * going while other start tabs stay bring nothing: only the last of all takes the window along.
 */
function workingWindow(
  nodes: Nodes,
  going: readonly NodeId[],
): { id: NodeId; mode: NextOnClose; stays: boolean } | undefined {
  const window = going[0] === undefined ? undefined : windowOf(nodes, going[0]);
  if (!window?.nextOnClose || window.chromeWindowId === null) return undefined;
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
 * Tabs of one window the user deletes in Tab-Bat, open and saved ones: the next tab of the
 * window, worked out before they go (after the last open one of them, none of them). Undefined
 * when none of them is open, or when the window does not work through its tabs or keeps another
 * tab open that is no start tab.
 */
export function nextBeforeDeleting(
  nodes: Nodes,
  tabIds: readonly NodeId[],
): (NextPlan & { mode: NextOnClose }) | undefined {
  const going = new Set(tabIds);
  const open = tabIds.filter((id) => {
    const tab = nodes.get(id);
    return tab?.type === 'tab' && tab.chromeTabId !== null;
  });
  const window = workingWindow(nodes, open);
  if (!window) return undefined;
  const last = tabsInOrder(nodes, window.id).findLast((tab) => open.includes(tab.id));
  const next = nextTab(nodes, window.id, window.mode, { after: last?.id, exclude: going });
  return { windowId: window.id, mode: window.mode, ...planned(next) };
}

/** An entry the user deletes in Tab-Bat, alone or with everything below it. */
export interface Deletion {
  id: NodeId;
  withChildren?: boolean;
}

/**
 * Entries deleted together: one next tab for each window whose last open tabs go with them
 * (`nextBeforeDeleting`), never a tab that goes too. None for a window that is deleted itself.
 */
export function nextsBeforeDeleting(
  nodes: Nodes,
  deletions: readonly Deletion[],
): (NextPlan & { mode: NextOnClose })[] {
  const deleted = new Set(deletions.map((deletion) => deletion.id));
  const going = new Map<NodeId, NodeId[]>();
  for (const { id, withChildren } of deletions) {
    const window = windowOf(nodes, id);
    if (!window || deleted.has(window.id)) continue;
    const tabs = going.get(window.id) ?? [];
    going.set(window.id, tabs);
    if (nodes.get(id)?.type === 'tab') tabs.push(id);
    if (withChildren) tabs.push(...tabsInOrder(nodes, id).map((tab) => tab.id));
  }
  return [...going.values()].flatMap((tabs) => nextBeforeDeleting(nodes, tabs) ?? []);
}

/**
 * A tab the user closed in the browser: the next tab of its window, worked out while the tab
 * is still in its place. Undefined as for `nextBeforeDeleting`; so a plan means the tab was
 * the window's last open one, start tabs aside: with those left the window stays (`stays`),
 * else it goes along.
 */
export function nextAfterClosing(nodes: Nodes, tabId: NodeId): NextPlan | undefined {
  const window = workingWindow(nodes, [tabId]);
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
