/**
 * Going on to the next tab of a window worked tab by tab without being done with the current
 * one: the two buttons in the popup. What the popup shows and what the background does ask the
 * same functions here, so that the tab the popup names is the one that opens. Pure.
 */
import { isKeptIn } from './archive';
import { isBlankPage } from './new-tab';
import { nextTab, tabsInOrder, waitingTabs, type NextChoice } from './next-tab';
import { neverStored } from './private-list';
import { listOf } from './lists';
import { windowOf } from './rules';
import { isStartTab } from './start-tabs';
import type { NodeId, TabNode, TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/**
 * What becomes of the current tab with "Close and keep, open the next":
 * - `keep`: it closes and stays saved in its place
 * - `discard`: an empty new tab page, which closes without staying in the list
 * - `pinned`, `with-window`: a start tab (`isStartTab`), which stays open; not possible
 * - `private`: a private window keeps nothing; not offered
 */
export type StepOnClose = 'keep' | 'discard' | 'pinned' | 'with-window' | 'private';

export interface StepOn {
  windowId: NodeId;
  /** The tab that opens next, as "Opens next" shows it; `random`: chance decides; none: no other. */
  next: { id: NodeId } | 'random' | undefined;
  close: StepOnClose;
}

/** Whether a tab can open as the next one of a window: saved in it and no start tab. */
function mayOpenNext(nodes: Nodes, windowId: NodeId, tab: TreeNode | undefined): tab is TabNode {
  if (tab?.type !== 'tab' || tab.chromeTabId !== null) return false;
  const window = windowOf(nodes, tab.id);
  return window?.id === windowId && !isStartTab(tab, window);
}

/**
 * What the two buttons do on an open tab. Undefined where they are not offered: its window does
 * not work tab by tab, or is not open (any more).
 */
export function stepOn(nodes: Nodes, tabId: NodeId): StepOn | undefined {
  const tab = nodes.get(tabId);
  if (tab?.type !== 'tab' || tab.chromeTabId === null) return undefined;
  const window = windowOf(nodes, tabId);
  if (!window?.nextOnClose || window.chromeWindowId === null || window.closingSince !== undefined) {
    return undefined;
  }
  const close = (): StepOnClose => {
    if (neverStored(listOf(nodes, tabId))) return 'private';
    if (tab.pinned) return 'pinned';
    if (isStartTab(tab, window)) return 'with-window';
    // One with a note or a star is kept like any other: something of the user's is on it.
    return isBlankPage(tab.url) && !isKeptIn(tab, window) ? 'discard' : 'keep';
  };
  const next = (): StepOn['next'] => {
    const tabs = tabsInOrder(nodes, window.id);
    if (window.nextOnClose === 'random' && waitingTabs(tabs, window).length === 0) {
      return tabs.some((one) => mayOpenNext(nodes, window.id, one)) ? 'random' : undefined;
    }
    const choice = nextTab(nodes, window.id, window.nextOnClose!);
    return choice && { id: choice.id };
  };
  return { windowId: window.id, next: next(), close: close() };
}

/**
 * The tab to open for one of the buttons: the one the popup named (`shown`), as long as it can
 * still open, also when the queue or the order changed since, or opened meanwhile (then no other
 * opens); else, and by chance, the next as it is now.
 */
export function nextForStep(
  nodes: Nodes,
  windowId: NodeId,
  shown?: NodeId,
): (Omit<NextChoice, 'source'> & { source: NextChoice['source'] | 'shown' }) | undefined {
  const window = nodes.get(windowId);
  if (window?.type !== 'window' || !window.nextOnClose) return undefined;
  const choice = nextTab(nodes, windowId, window.nextOnClose);
  if (shown === undefined || shown === choice?.id) return choice;
  const tab = nodes.get(shown);
  const isOpen = tab?.type === 'tab' && tab.chromeTabId !== null;
  const openedSince = isOpen && windowOf(nodes, shown)?.id === windowId;
  if (!openedSince && !mayOpenNext(nodes, windowId, tab)) return choice;
  return { id: shown, source: 'shown', wrapped: false };
}
