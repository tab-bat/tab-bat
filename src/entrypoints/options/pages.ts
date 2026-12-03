/**
 * The pages of the settings and the sections on each, for links: `options.html#data` shows a
 * page, `options.html#sync` the page with that section, opened (decision 0013).
 */
export const PAGES = ['settings', 'data', 'advanced', 'shortcuts', 'news', 'developer'] as const;
export type Page = (typeof PAGES)[number];

/** Each section that a link may point to, by the page it is on. */
export const SECTION_PAGE: Record<string, Page> = {
  clicking: 'settings',
  'new-tabs': 'settings',
  window: 'settings',
  dock: 'settings',
  appearance: 'settings',
  search: 'settings',
  lists: 'settings',
  cleanup: 'settings',
  private: 'settings',
  'this-device': 'data',
  sync: 'data',
  'sync-webdav': 'data',
  'sync-local': 'data',
  server: 'data',
  'sync-key': 'data',
  'other-devices': 'data',
  'also-sync': 'data',
  'transfer-waiting': 'data',
  'backups-local': 'data',
  'take-along': 'data',
  'transfer-out': 'data',
  'transfer-in': 'data',
  export: 'data',
  'forget-places': 'data',
  labs: 'advanced',
  'reset-settings': 'advanced',
  'start-over': 'advanced',
};

/**
 * The page a link's hash shows: the page itself, the page of a section, else the first. The
 * developer menu (decision 0021) only where it is shown; else the first page too.
 */
export function pageOf(hash: string, devMenu = false): Page {
  let id: string;
  try {
    id = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    // ignore: a hash that is no text: the first page.
    return 'settings';
  }
  const page =
    PAGES.find((candidate) => candidate === id) ??
    (Object.hasOwn(SECTION_PAGE, id) ? SECTION_PAGE[id]! : 'settings');
  return page === 'developer' && !devMenu ? 'settings' : page;
}
