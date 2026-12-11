/**
 * Which saved tab a saved window is created with (out of the browser actions, so that the
 * choice can be tested without a browser). A window created with a saved tab's address has no
 * empty tab of the browser's own that would show and close again; created with the tab that
 * comes to the front, it shows that page at once, and only that one loads when the others
 * open unloaded.
 */
import { isNewTabPage } from '../../tree/new-tab';
import type { NodeId, TabNode } from '../../tree/types';
import { tabOpening } from '../browser-io';

/** The saved tab a window is created with, and what `windows.create` gets for it. */
export interface FirstTab {
  node: TabNode;
  /** Undefined: the browser's own new tab page. */
  url?: string;
  /** Firefox: the container it opens in. */
  cookieStoreId?: string;
}

/**
 * The tab of a window being opened that comes to the front: the one asked for (a one-by-one
 * window's next tab), else the one that was in front when it closed, else its first.
 */
export function frontTab(tabs: readonly TabNode[], frontId?: NodeId): TabNode | undefined {
  return tabs.find((tab) => tab.id === frontId) ?? tabs.find((tab) => tab.active) ?? tabs[0];
}

/**
 * The tab of `tabs` (in the order they open) a window is created with: the one that comes to
 * the front (`frontTab`), else, if that one cannot, the first. Undefined, and the window is
 * created empty as before, when neither can: a tab that would open as a placeholder page, or
 * not at all in a private window, is never created with the window. `containers`: whether
 * tabs may open in their containers (Firefox, see `containerToOpen`).
 */
export function firstTabToOpen(
  tabs: readonly TabNode[],
  {
    front: frontId,
    privateWindow,
    ownOrigin,
    containers = false,
    firefox,
  }: {
    front?: NodeId;
    privateWindow: boolean;
    ownOrigin: string;
    containers?: boolean;
    firefox?: boolean;
  },
): FirstTab | undefined {
  const opensAsAddress = (node: TabNode) =>
    tabOpening(node.url, { privateWindow, ownOrigin, firefox }) === 'address';
  const node = [frontTab(tabs, frontId), tabs[0]].find(
    (candidate): candidate is TabNode => candidate !== undefined && opensAsAddress(candidate),
  );
  if (!node) return undefined;
  return {
    node,
    ...(isNewTabPage(node.url) ? {} : { url: node.url }),
    // A private window has no containers.
    ...(containers && node.container && !privateWindow ? { cookieStoreId: node.container } : {}),
  };
}
