/**
 * Getting the title of a saved tab from its page: which tabs it is offered for, when a page has
 * settled on a title of its own, and whether the page shown is still the one asked for. The
 * background opens the page for a moment (`title-run.ts`); everything decided about it is here.
 */
import { isWebUrl } from './openable';
import { listOf } from './lists';
import { isAddressTitle } from './sync';
import type { ListId, NodeId, TabNode, TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/**
 * Endings of files a browser saves instead of showing: opening such an address would put a file
 * into the user's download folder, and there is no page with a title.
 */
const FILES =
  /\.(?:7z|apk|appimage|bz2|deb|dmg|docx?|exe|gz|iso|jar|msi|msix|odt|ods|pkg|pptx?|rar|rpm|tar|tgz|torrent|xlsx?|xpi|xz|zip)$/i;

/** Whether a page with a title can be behind an address: a web page, no file to download. */
export function canGetTitle(url: string): boolean {
  return isWebUrl(url) && !FILES.test(new URL(url).pathname);
}

/** Whether an entry has no title of a page: none at all, or one that only shows its address. */
export function showsOnlyAddress(tab: Pick<TabNode, 'title' | 'url'>): boolean {
  return tab.title.trim() === '' || isAddressTitle(tab.title, tab.url);
}

/**
 * The saved tabs whose titles can be fetched for these entries, in their order, each once: a
 * tab itself, and the tabs in a window or tab group. `missing`: only those that show just
 * their address. Never one of a list kept private: its address would reach the browser's
 * normal history. (A read-only list is not in the tree.)
 */
export function titleTargets(
  nodes: Nodes,
  ids: readonly NodeId[],
  { missing, keptPrivate }: { missing: boolean; keptPrivate: (listId: ListId) => boolean },
): NodeId[] {
  const found = new Set<NodeId>();
  const take = (node: TreeNode | undefined) => {
    if (node?.type !== 'tab' || node.chromeTabId !== null || !canGetTitle(node.url)) return;
    if (missing && !showsOnlyAddress(node)) return;
    found.add(node.id);
  };
  const walk = (node: TreeNode | undefined) => {
    take(node);
    for (const child of node?.children ?? []) walk(nodes.get(child));
  };
  for (const id of ids) {
    const node = nodes.get(id);
    if (!node || node.type === 'root' || keptPrivate(listOf(nodes, id))) continue;
    if (node.type === 'window' || node.type === 'group') walk(node);
    else take(node);
  }
  return [...found];
}

/** Parts of a query that only say where a visitor came from; sites often take them away. */
const TRACKING = /^(?:utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid)$/i;

/**
 * An address as compared by `samePage`; undefined for one that is no web address. The part
 * after # counts only where it names a page of its own (`#/settings`, `#!/settings`).
 */
function pageKey(url: string): { http: boolean; rest: string } | undefined {
  if (!isWebUrl(url)) return undefined;
  const parsed = new URL(url);
  for (const name of [...parsed.searchParams.keys()]) {
    if (TRACKING.test(name)) parsed.searchParams.delete(name);
  }
  const host = parsed.host.replace(/^www\./, '');
  const path = parsed.pathname.replace(/\/+$/, '');
  const query = parsed.searchParams.toString();
  const route = /^#!?\//.test(parsed.hash) ? parsed.hash : '';
  return {
    http: parsed.protocol === 'http:',
    rest: JSON.stringify([host, path, query, route]),
  };
}

/**
 * Whether a page at `shown` is the one asked for as `asked`. The same: http that became https
 * (not the other way round), with or without `www.`, with or without a slash at the end,
 * another part after # (unless it names a page of its own), and tracking parts of the query
 * taken away. Anything else is another page: a login, a start page, another language.
 */
export function samePage(asked: string, shown: string): boolean {
  if (asked === shown) return true;
  const from = pageKey(asked);
  const to = pageKey(shown);
  if (!from || !to || from.rest !== to.rest) return false;
  return from.http || !to.http;
}

/** A browser tab as far as its title is read. */
export interface PageTab {
  url?: string;
  title?: string;
  status?: string;
  favIconUrl?: string;
  active?: boolean;
}

/**
 * Whether a title is the page's own: not empty, not its address, and not just the name of its
 * host, which Chrome shows for a page that could not be loaded and Firefox while the site asks
 * for a login. The address asked for counts too: Firefox shows it before the tab has one.
 */
export function isOwnTitle(title: string, asked: string, shown: string): boolean {
  if (title.trim() === '') return false;
  for (const url of [asked, shown]) {
    if (isAddressTitle(title, url)) return false;
    if (isWebUrl(url) && [new URL(url).host, new URL(url).hostname].includes(title)) return false;
  }
  return true;
}

/** Firefox's own page about an error (no connection, a certificate it does not trust). */
const isErrorPage = (tab: PageTab) => tab.favIconUrl?.startsWith('chrome://global/') === true;

/** Firefox brought the tab to the front to ask for a name and password (HTTP authentication). */
export function asksForLogin(tab: PageTab): boolean {
  const url = tab.url ?? '';
  return (
    tab.active === true &&
    tab.status === 'loading' &&
    isWebUrl(url) &&
    [new URL(url).host, new URL(url).hostname].includes(tab.title ?? '')
  );
}

/** A page gets this long to bring its title; then Tab-Bat gives up. */
export const TITLE_WAIT_MS = 15_000;
/** A title counts once it stayed as it is for this long: many pages change it after loading. */
export const TITLE_SETTLE_MS = 1000;
/** The same while the page still loads: some never finish. */
export const TITLE_SETTLE_LOADING_MS = 3000;
/** A loaded page without a title gets this long to bring one by a script. */
export const NO_TITLE_MS = 5000;
/** A tab that is done without having gone anywhere (a download, an empty answer). */
export const NO_PAGE_MS = 3000;

/** What was seen of a page last, and since when it looks like this. */
export interface PageSeen {
  key: string;
  at: number;
}

export type TitleResult =
  | { kind: 'title'; title: string; favIconUrl?: string }
  /** The page is at another address: its title is not the entry's. */
  | { kind: 'elsewhere' }
  | { kind: 'none' };

/**
 * One look at the tab that loads the page `asked`: what was seen, for the next look, and the
 * result once there is one. `waited`: how long the tab has been open.
 */
export function lookAtPage(
  asked: string,
  tab: PageTab,
  before: PageSeen | undefined,
  { now, waited }: { now: number; waited: number },
): { seen: PageSeen; result?: TitleResult } {
  const url = tab.url ?? '';
  const title = tab.title ?? '';
  const loaded = tab.status === 'complete';
  const error = isErrorPage(tab);
  const key = JSON.stringify([url, title, loaded, error]);
  const seen = before?.key === key ? before : { key, at: now };
  const still = now - seen.at;
  const over = waited >= TITLE_WAIT_MS;
  const done = (after: number) => over || still >= after;
  // Not there yet: Firefox starts each tab as a blank page.
  if (url === '' || url === 'about:blank') {
    const gaveUp = loaded ? done(NO_PAGE_MS) : over;
    return gaveUp ? { seen, result: { kind: 'none' } } : { seen };
  }
  const own = !error && isOwnTitle(title, asked, url);
  const wait = !own
    ? loaded
      ? error
        ? TITLE_SETTLE_MS
        : NO_TITLE_MS
      : Infinity
    : loaded
      ? TITLE_SETTLE_MS
      : TITLE_SETTLE_LOADING_MS;
  if (!done(wait)) return { seen };
  if (!error && !samePage(asked, url)) return { seen, result: { kind: 'elsewhere' } };
  if (!own) return { seen, result: { kind: 'none' } };
  return {
    seen,
    result: {
      kind: 'title',
      title,
      ...(tab.favIconUrl ? { favIconUrl: tab.favIconUrl } : {}),
    },
  };
}

/**
 * The browser window that takes the tab: a normal one that is not private, the one used last
 * first (`preferred`, best first). Never Tab-Bat's own (`treeWindowId`). Undefined: none is
 * open, and none is opened for it.
 */
export function windowForTitles(
  windows: readonly { id?: number; type?: string; incognito?: boolean; focused?: boolean }[],
  preferred: readonly (number | undefined)[],
  treeWindowId: number | null,
): number | undefined {
  const usable = windows.filter(
    (w) => w.id !== undefined && w.id !== treeWindowId && w.type === 'normal' && !w.incognito,
  );
  for (const id of preferred) if (usable.some((w) => w.id === id)) return id;
  return (usable.find((w) => w.focused) ?? usable.at(-1))?.id;
}

/** A tab opened to get a title, as kept on this device until it is closed again. */
export interface TitleTabRecord {
  /** The saved tab whose title it gets. */
  nodeId: NodeId;
  /** The address it shows: first the entry's, then where the page went. */
  url: string;
  windowId: number;
  /** Once the browser said so; without it the tab was just being opened. */
  tabId?: number;
}

/** A browser tab as `leftBehind` looks at it. */
export interface OpenTab extends PageTab {
  id?: number;
  windowId: number;
  pendingUrl?: string;
  pinned?: boolean;
  incognito?: boolean;
  groupId?: number;
}

/** Whether a tab the tree does not know is the one a record was opening. */
function isOpening(record: TitleTabRecord, tab: OpenTab): boolean {
  const url = tab.url || tab.pendingUrl || '';
  if (url === record.url) return true;
  return url === 'about:blank' && isAddressTitle(tab.title ?? '', record.url);
}

/**
 * The tabs a run left behind because the background or the browser stopped: to be closed, and
 * never to come into the tree. Within the same browser session by their ids (or, stopped while
 * one was opening, by address, window and the tree not knowing it). After a browser start the
 * ids mean nothing: a tab goes by its address, and only if no entry but the one whose title was
 * fetched has that address, as a tab of the user's had an entry. A tab in front, pinned or in
 * a tab group is the user's: it stays.
 */
export function leftBehind(
  records: readonly TitleTabRecord[],
  tabs: readonly OpenTab[],
  nodes: Iterable<TreeNode>,
  { sameSession }: { sameSession: boolean },
): number[] {
  const free = tabs.filter(
    (tab) => !tab.active && !tab.pinned && !tab.incognito && (tab.groupId ?? -1) === -1,
  );
  const entries = [...nodes].filter((node): node is TabNode => node.type === 'tab');
  const left = new Set<number>();
  const take = (tab: OpenTab | undefined) => {
    if (tab?.id !== undefined) left.add(tab.id);
  };
  const isFree = (tab: OpenTab) => tab.id !== undefined && !left.has(tab.id);
  if (sameSession) {
    const known = new Set(entries.map((node) => node.chromeTabId));
    for (const record of records) {
      const unknown = free.filter((tab) => isFree(tab) && !known.has(tab.id ?? null));
      take(
        record.tabId !== undefined
          ? unknown.find((tab) => tab.id === record.tabId)
          : unknown.findLast((tab) => tab.windowId === record.windowId && isOpening(record, tab)),
      );
    }
    return [...left];
  }
  const fetched = new Set(records.map((record) => record.nodeId));
  for (const record of records) {
    const others = entries.some(
      (node) =>
        node.url === record.url && (!fetched.has(node.id) || node.chromeTabId !== null),
    );
    // The last one: the tab was opened at the end of its window.
    if (!others) take(free.findLast((tab) => isFree(tab) && tab.url === record.url));
  }
  return [...left];
}
