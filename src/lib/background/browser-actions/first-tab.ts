/**
 * Which saved tab a saved window is created with (out of the browser actions, so that the
 * choice can be tested without a browser). A window created with a saved tab's address has no
 * empty tab of the browser's own that would show and close again.
 */
import { isNewTabPage } from '../../tree/new-tab';
import type { TabNode } from '../../tree/types';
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
 * The first of `tabs` (the order they open in: the window's order, or for a window set to one
 * by one its pinned tabs and then its next tab), if the window can be created with it.
 * Undefined, and the window is created empty as before, when there is none, or when it would
 * not open with its address: as a placeholder page, or not at all in a private window.
 * `container`: the container it may open in (see `containerToOpen`).
 */
export function firstTabToOpen(
  tabs: readonly TabNode[],
  {
    privateWindow,
    ownOrigin,
    container,
    firefox,
  }: { privateWindow: boolean; ownOrigin: string; container?: string; firefox?: boolean },
): FirstTab | undefined {
  const node = tabs[0];
  if (!node) return undefined;
  if (tabOpening(node.url, { privateWindow, ownOrigin, firefox }) !== 'address') return undefined;
  return {
    node,
    ...(isNewTabPage(node.url) ? {} : { url: node.url }),
    // A private window has no containers.
    ...(container !== undefined && !privateWindow ? { cookieStoreId: container } : {}),
  };
}
