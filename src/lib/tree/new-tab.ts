/**
 * The browser's blank new tab: Ctrl+T or the plus button. Such a tab was not opened from the
 * page that was in front, even if the browser says so. One list for every place that asks,
 * so that a new tab counts the same when a tab is placed and when windows are compared.
 */
const NEW_TAB_PAGES = [
  'chrome://newtab/',
  'chrome://new-tab-page/',
  'chrome-search://local-ntp/local-ntp.html',
  'edge://newtab/',
  'brave://newtab/',
  'vivaldi://newtab/',
  'about:newtab',
  'about:home',
  // Firefox: the new tab of a private window, and the blank new tab when the new tab page is
  // set to a blank page.
  'about:privatebrowsing',
  'chrome://browser/content/blanktab.html',
];

/** Whether an address is the browser's new tab (also with a query, `?q=`). */
export function isNewTabPage(url: string | undefined): boolean {
  // An empty address or about:blank can be a link on its way; those stay below their page.
  if (!url) return false;
  return NEW_TAB_PAGES.some(
    (page) => url === page || url.startsWith(page.replace(/\/$/, '') + '?'),
  );
}

/**
 * Pages that every window may have and that say nothing about it: the new tab, and a tab
 * without an address yet (empty or `about:blank`).
 */
export function isBlankPage(url: string): boolean {
  return url === '' || url === 'about:blank' || isNewTabPage(url);
}
