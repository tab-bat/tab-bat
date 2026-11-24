/**
 * Which addresses Tab-Bat opens by itself. Addresses come from other devices (shared
 * lists), files (backups, Tabs Outliner, Markdown, share codes) and the server; someone else
 * may have set them. What runs code or shows content made up by the address itself
 * (`javascript:`, `data:`, `blob:`, `view-source:`) and pages of other extensions open as the
 * placeholder page instead, where one click opens them anyway.
 */
const OPEN = new Set(['http:', 'https:', 'file:', 'ftp:', 'about:']);
/** The browsers' own pages (settings, history, new tab). */
const BROWSER_PAGES = new Set(['chrome:', 'edge:', 'brave:', 'opera:', 'vivaldi:']);
const EXTENSION_PAGES = new Set(['chrome-extension:', 'moz-extension:', 'extension:']);

/** `ownOrigin`: this extension's own origin; its pages open, other extensions' do not. */
export function openableUrl(url: string, ownOrigin = ''): boolean {
  let parsed: URL;
  try {
    // The parser drops tabs and line breaks, as the browser does: `java\tscript:` is found.
    parsed = new URL(url);
  } catch {
    return false;
  }
  const scheme = parsed.protocol.toLowerCase();
  if (OPEN.has(scheme) || BROWSER_PAGES.has(scheme)) return true;
  // Compared as text: not every engine gives such an address an origin.
  if (EXTENSION_PAGES.has(scheme)) return ownOrigin !== '' && url.startsWith(`${ownOrigin}/`);
  return false;
}

/** Whether a tab that is open may be sent to an address by itself (following a list). */
export function followableUrl(url: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}
