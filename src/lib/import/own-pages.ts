/**
 * Tab-Bat's own tree page as other tools save it. Session Buddy and OneTab keep every window
 * and tab, Tab-Bat's tree window among them; brought back, it would be a saved tab of a page
 * that only shows the tree it is in. Such links stay out of an import and are counted.
 */

/** What the caller knows of the running extension; the converters stay without browser APIs. */
export interface ImportOptions {
  /** The address of this extension's tree page (`runtime.getURL('/tree.html')`). */
  ownTreePage?: string;
}

/** Any extension's `tree.html` at the top of its folder, with or without query or hash. */
const TREE_PAGE = /^(?:chrome|moz)-extension:\/\/[^/?#]+\/tree\.html(?:[?#]|$)/i;

/**
 * Whether a link is Tab-Bat's tree page: this extension's (`ownTreePage`), or one of another
 * Tab-Bat (another browser, the store or a local build), told by its title.
 */
export function isTabBatTreePage(url: string, title: string, ownTreePage?: string): boolean {
  if (ownTreePage && url.startsWith(ownTreePage)) {
    const rest = url.slice(ownTreePage.length);
    if (rest === '' || rest.startsWith('?') || rest.startsWith('#')) return true;
  }
  return TREE_PAGE.test(url) && /^Tab-Bat(?:\s|$)/.test(title.trim());
}
