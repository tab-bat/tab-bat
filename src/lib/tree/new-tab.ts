/**
 * Whether an address is the browser's blank new tab: Ctrl+T or the plus button. Such
 * a tab was not opened from the page that was in front, even if the browser says so.
 */
const NEW_TAB_PAGES = [
  'chrome://newtab/',
  'chrome://new-tab-page/',
  'chrome-search://local-ntp/local-ntp.html',
  'edge://newtab/',
  'brave://newtab/',
  'about:newtab',
  'about:home',
];

export function isNewTabPage(url: string | undefined): boolean {
  // An empty address or about:blank can be a link on its way; those stay below their page.
  if (!url) return false;
  return NEW_TAB_PAGES.some(
    (page) => url === page || url.startsWith(page.replace(/\/$/, '') + '?'),
  );
}
