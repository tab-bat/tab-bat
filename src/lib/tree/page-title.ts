/**
 * Getting the title of a saved tab from its page: which tabs it is offered for, when a page has
 * settled on a title of its own, and whether the page shown is still the one asked for. The
 * background opens the page for a moment (`title-run.ts`); everything decided about it is here.
 */
import { isAddressTitle } from './address-title';
import { BROWSER_WARNING_TITLES } from './browser-warning-titles';
import { isWebUrl } from './openable';
import { listOf } from './lists';
import type { ListId, NodeId, TabNode, TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/**
 * Endings of files a browser saves instead of showing: opening such an address would put a file
 * into the user's download folder, and there is no page with a title.
 */
const FILES =
  /\.(?:7z|apk|appimage|bin|bz2|cab|csv|deb|dmg|docx?|epub|exe|gz|img|iso|jar|mobi|msi|msix|odt|ods|pkg|pptx?|rar|rpm|rtf|tar|tgz|torrent|xlsx?|xpi|xz|zip|zst)$/i;

/** Whether a page with a title can be behind an address: a web page, no file to download. */
export function canGetTitle(url: string): boolean {
  return isWebUrl(url) && !FILES.test(new URL(url).pathname);
}

/** Whether an entry has no title of a page: none at all, or one that only shows its address. */
export function showsOnlyAddress(tab: Pick<TabNode, 'title' | 'url'>): boolean {
  return tab.title.trim() === '' || isAddress(tab.title, tab.url);
}

/**
 * `isAddressTitle`, also for a host with other letters than a to z: its address says
 * `xn--mnchen-3ya.de`, the browser's title "münchen.de".
 */
function isAddress(title: string, url: string): boolean {
  if (isAddressTitle(title, url)) return true;
  const page = readAs(title);
  return page !== undefined && isWebUrl(url) && samePage(page.href, url);
}

/** A title with letters beyond ASCII read as an address, as browsers show one; else undefined. */
function readAs(title: string): URL | undefined {
  if (!/[^\p{ASCII}]/u.test(title) || /\s/.test(title)) return undefined;
  const url = title.includes('://') ? title : `http://${title}`;
  return isWebUrl(url) ? new URL(url) : undefined;
}

/** Whether a title is just the name of the page's host, with or without its port. */
function isHost(title: string, url: string): boolean {
  if (!isWebUrl(url)) return false;
  const { host, hostname } = new URL(url);
  if (title === host || title === hostname) return true;
  const read = readAs(title);
  return read !== undefined && read.pathname === '/' && read.hostname === hostname;
}

/** A title as it is compared with the known ones: without case, dots at the end, double spaces. */
const plain = (title: string) =>
  title
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s.…!]+$/, '')
    .trim();

/** What ends a known phrase at the start of a title: nothing more, or the site's name. */
const END = String.raw`(?= ?$| ?[-–—|:·•(/])`;

/**
 * Titles of pages that only come before the one asked for: a check for bots (Cloudflare's in
 * its languages), a page still loading. The real one may follow at the same address.
 */
const INTERIM = new RegExp(
  String.raw`^(?:${[
    'just a moment',
    'one moment(?:,? please)?',
    'please wait(?: a moment)?',
    'loading(?: page)?',
    'redirecting(?: to .+)?',
    'you are being redirected',
    'checking your browser.*',
    'verifying you are human.*',
    'ddos-guard',
    'attention required',
    'security check(?: required)?',
    'robot check',
    'are you (?:a robot|human)\\??',
    'nur einen moment(?: bitte)?',
    'einen moment(?: bitte)?',
    'bitte warten',
    'wird geladen',
    'lädt',
    'un instant',
    'veuillez patienter',
    'chargement(?: en cours)?',
    'un momento',
    'cargando',
    'caricamento(?: in corso)?',
    'um momento',
    'carregando',
    'een ogenblik geduld',
    'cierpliwości',
    'один момент',
    'bir dakika lütfen',
    'しばらくお待ちください',
    '请稍候',
    '請稍候',
    '잠시만 기다리십시오',
  ].join('|')})[.…! ]*(?:$|\|)`,
  'u',
);

/**
 * Titles a server gives a page that says it did not work, with or without its number;
 * Cloudflare's name the host first ("example.com | 522: Connection timed out").
 */
const ERROR_PHRASE = [
  'bad request',
  'unauthori[sz]ed',
  'authori[sz]ation required',
  'forbidden',
  'access denied',
  '(?:the )?(?:page|site|file) (?:was )?not found',
  'not found',
  'too many requests',
  '(?:internal )?server error',
  'bad gateway',
  'service (?:temporarily )?unavailable',
  'gateway time-?out',
  'web server is down',
  'seite (?:wurde )?nicht gefunden',
  'zugriff verweigert',
].join('|');
const ERROR = new RegExp(
  String.raw`^(?:(?:(?:http|status|error|fehler):? )*[45]\d\d(?:${END}| (?:error\b|${ERROR_PHRASE}))|(?:${ERROR_PHRASE})${END}|[^ |]+ \| 5\d\d: )`,
  'u',
);

/**
 * A title known not to be the page's: `interim` (another may follow), or `error` (a server's
 * or the browser's page about what went wrong). A wrong title is worse than none, so a page
 * really called "Not found" gets none.
 */
export function knownNoTitle(title: string): 'interim' | 'error' | undefined {
  if (BROWSER_WARNING_TITLES.has(title.trim())) return 'error';
  const text = plain(title);
  if (INTERIM.test(text)) return 'interim';
  return ERROR.test(text) ? 'error' : undefined;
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
 * Whether a title is the page's own: not empty, not its address, not just the name of its
 * host, which Chrome shows for a page that could not be loaded and Firefox while the site asks
 * for a login, and none known to belong to another page (`knownNoTitle`). The address asked
 * for counts too: Firefox shows it before the tab has one.
 */
export function isOwnTitle(title: string, asked: string, shown: string): boolean {
  if (title.trim() === '' || knownNoTitle(title)) return false;
  return [asked, shown].every((url) => !isAddress(title, url) && !isHost(title, url));
}

/** Firefox's own page about an error (no connection, a certificate it does not trust). */
const isErrorPage = (tab: PageTab) => tab.favIconUrl?.startsWith('chrome://global/') === true;

/** Firefox brought the tab to the front to ask for a name and password (HTTP authentication). */
export function asksForLogin(tab: PageTab): boolean {
  return tab.active === true && tab.status === 'loading' && isHost(tab.title ?? '', tab.url ?? '');
}

/** A page gets this long to bring its title; then Tab-Bat gives up. */
export const TITLE_WAIT_MS = 15_000;
/** A title counts once it stayed as it is for this long: many pages change it after loading. */
export const TITLE_SETTLE_MS = 1000;
/** The same while the page still loads: some never finish. */
export const TITLE_SETTLE_LOADING_MS = 3000;
/**
 * The same for a tab that has a title of its page already: a good one is worth more than a new
 * one, and an interim page that is not known by its title rarely stays as long.
 */
export const TITLE_SETTLE_AGAIN_MS = 5000;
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
 * One look at the tab that loads the page of an entry (`entry`, as it was when its page
 * opened): what was seen, for the next look, and the result once there is one. `waited`: how
 * long the tab has been open.
 */
export function lookAtPage(
  entry: Pick<TabNode, 'title' | 'url'>,
  tab: PageTab,
  before: PageSeen | undefined,
  { now, waited }: { now: number; waited: number },
): { seen: PageSeen; result?: TitleResult } {
  const asked = entry.url;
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
  const known = error ? 'error' : knownNoTitle(title);
  const own = !error && isOwnTitle(title, asked, url);
  // A good title gives way only to another that stays for long, never to one just passing.
  const replaces = isOwnTitle(entry.title, asked, asked) && title !== entry.title;
  let wait = loaded ? TITLE_SETTLE_MS : TITLE_SETTLE_LOADING_MS;
  if (own && replaces) wait = TITLE_SETTLE_AGAIN_MS;
  else if (known === 'interim') wait = Infinity;
  else if (!own && known !== 'error') wait = loaded ? NO_TITLE_MS : Infinity;
  if (!done(wait)) return { seen };
  if (!error && !samePage(asked, url)) return { seen, result: { kind: 'elsewhere' } };
  if (!own || (replaces && still < wait)) return { seen, result: { kind: 'none' } };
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
 * Whether what a tab shows belongs to the page it was sent to last (`asked`), when it showed
 * another page before (`previous`; undefined for a new tab, which starts blank). Only once a
 * load started there (`started`), and only at the address asked for or at one other than the
 * page before: Firefox still says "complete" for the page before, with its title, after the tab
 * was sent on, and Chrome keeps that page's address while the next one loads.
 */
export function pageArrived(
  asked: string,
  previous: string | undefined,
  tab: Pick<PageTab, 'url'>,
  started: boolean,
): boolean {
  if (previous === undefined) return true;
  if (!started) return false;
  const url = tab.url ?? '';
  return samePage(asked, url) || url !== previous;
}

/**
 * Whether a tab showing `shown` may start no load when sent to `asked`: the same address up to
 * the part after #, where the browser only scrolls (or does nothing), so that `pageArrived`
 * would wait in vain. Such a page gets a new tab.
 */
export function startsNoLoad(shown: string, asked: string): boolean {
  const cut = (url: string) => url.split('#')[0];
  return cut(shown) === cut(asked);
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
  /**
   * In a private window Tab-Bat opened for titles (the window and all its tabs are Tab-Bat's).
   * The window is -1 until the browser named it.
   */
  inPrivate?: true;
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
      if (record.inPrivate) {
        take(inPrivateWindow(record, tabs, known, isFree));
        continue;
      }
      const unknown = free.filter((tab) => isFree(tab) && !known.has(tab.id ?? null));
      take(
        record.tabId !== undefined
          ? unknown.find((tab) => tab.id === record.tabId)
          : unknown.findLast((tab) => tab.windowId === record.windowId && isOpening(record, tab)),
      );
    }
    return [...left];
  }
  // A private window never comes back after a browser start.
  const fetched = new Set(records.map((record) => record.nodeId));
  for (const record of records) {
    if (record.inPrivate) continue;
    const others = entries.some(
      (node) => node.url === record.url && (!fetched.has(node.id) || node.chromeTabId !== null),
    );
    // The last one: the tab was opened at the end of its window.
    if (!others) take(free.findLast((tab) => isFree(tab) && tab.url === record.url));
  }
  return [...left];
}

/**
 * The tab of a record in a private window Tab-Bat opened, within the same browser session: by
 * its id; stopped while it was being opened, the one at the record's address in the record's
 * window, or, stopped while the window was, the only tab of a private window. The window is Tab-Bat's, so its tab in front is too.
 */
function inPrivateWindow(
  record: TitleTabRecord,
  tabs: readonly OpenTab[],
  known: ReadonlySet<number | null>,
  isFree: (tab: OpenTab) => boolean,
): OpenTab | undefined {
  const candidates = tabs.filter(
    (tab) => tab.incognito === true && isFree(tab) && !known.has(tab.id ?? null),
  );
  if (record.tabId !== undefined) return candidates.find((tab) => tab.id === record.tabId);
  return candidates.findLast(
    (tab) =>
      isOpening(record, tab) &&
      (tab.windowId === record.windowId ||
        tabs.filter((other) => other.windowId === tab.windowId).length === 1),
  );
}
