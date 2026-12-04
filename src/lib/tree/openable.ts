/**
 * Which addresses Tab-Bat opens by itself. Addresses come from other devices (shared
 * lists), files (backups, Tabs Outliner, Markdown, share codes) and the server; someone else
 * may have set them. What runs code or shows content made up by the address itself
 * (`javascript:`, `data:`, `blob:`, `view-source:`), pages of other extensions and most of the
 * browser's own pages open as the placeholder page instead, where one click opens them anyway.
 */
const OPEN = new Set(['http:', 'https:', 'file:', 'ftp:']);
/** The browsers' own pages (settings, history, new tab). */
const BROWSER_PAGES = new Set(['chrome:', 'edge:', 'brave:', 'opera:', 'vivaldi:']);
const EXTENSION_PAGES = new Set(['chrome-extension:', 'moz-extension:', 'extension:']);
/**
 * The browser's own pages that open by themselves, by host (`chrome://settings`), and only as
 * the start page of that host. Others can act as soon as they open (the debug pages that quit,
 * restart, crash or hang the browser) or open on a dialog that deletes or resets
 * (`chrome://settings/clearBrowserData`, `.../resetProfileSettings`). A short list of what is
 * harmless does not need to follow every browser's new pages; a list of what is dangerous would.
 */
const BROWSER_PAGES_OPEN = new Set([
  'newtab',
  'settings',
  'extensions',
  'history',
  'downloads',
  'bookmarks',
]);
/** `about:` pages that open by themselves; in Chrome other ones stand for its own pages. */
const ABOUT_PAGES_OPEN = new Set(['blank', 'newtab', 'home']);

function parse(url: string): URL | undefined {
  try {
    // The parser drops tabs and line breaks, as the browser does: `java\tscript:` is found.
    return new URL(url);
  } catch {
    // ignore: not an address: the callers treat it as not openable.
    return undefined;
  }
}

/** The start page of a host: `chrome://settings`, also with a query (`/?search=x`). */
const startPage = (parsed: URL) => parsed.pathname === '' || parsed.pathname === '/';

/** `ownOrigin`: this extension's own origin; its pages open, other extensions' do not. */
export function openableUrl(url: string, ownOrigin = ''): boolean {
  const parsed = parse(url);
  if (!parsed) return false;
  const scheme = parsed.protocol.toLowerCase();
  if (OPEN.has(scheme)) return true;
  if (scheme === 'about:') return ABOUT_PAGES_OPEN.has(parsed.pathname.toLowerCase());
  if (BROWSER_PAGES.has(scheme)) {
    return BROWSER_PAGES_OPEN.has(parsed.host.toLowerCase()) && startPage(parsed);
  }
  // Compared as text: not every engine gives such an address an origin.
  if (EXTENSION_PAGES.has(scheme)) return ownOrigin !== '' && url.startsWith(`${ownOrigin}/`);
  return false;
}

/**
 * Whether an address is one of the browser's own pages (also as `about:`). As a kind of
 * address it runs no code of its own: a share code may carry it, and the placeholder page
 * names it as such when it does not open by itself.
 */
export function browserPageUrl(url: string): boolean {
  const scheme = parse(url)?.protocol.toLowerCase();
  return scheme === 'about:' || (scheme !== undefined && BROWSER_PAGES.has(scheme));
}

/**
 * Whether an address goes into a bookmark file, or comes in from one: pages of any kind,
 * also those that open only as the placeholder page. Not what runs code or makes up its
 * content from the address (`javascript:`, `data:`, `blob:`, `vbscript:`), which a browser
 * imports from a bookmark file as a bookmarklet, nor Firefox's smart folders (`place:`).
 * Decided by the parsed scheme and a list of what is taken, not by a text prefix.
 */
export function bookmarkableUrl(url: string): boolean {
  const scheme = parse(url)?.protocol.toLowerCase();
  if (scheme === undefined) return false;
  return (
    OPEN.has(scheme) ||
    scheme === 'about:' ||
    BROWSER_PAGES.has(scheme) ||
    EXTENSION_PAGES.has(scheme)
  );
}

/**
 * Whether an address is a web page (`http:` or `https:`, in any case), by the parsed scheme;
 * with `file`, a local file as well. The one answer to "is this a web address" for every
 * place that asks (the icon, the page text, private windows, drops, labels, settings).
 */
export function isWebUrl(url: string, { file = false }: { file?: boolean } = {}): boolean {
  const scheme = parse(url)?.protocol.toLowerCase();
  return scheme === 'http:' || scheme === 'https:' || (file && scheme === 'file:');
}

/** Whether a tab that is open may be sent to an address by itself (following a list). */
export function followableUrl(url: string): boolean {
  return isWebUrl(url);
}
