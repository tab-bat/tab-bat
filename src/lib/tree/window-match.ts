/**
 * The one rule by which open windows are matched to saved windows: at a browser start (the
 * restored windows), when an import or the menu links open windows, and when a window the
 * browser just opened takes on a saved one.
 *
 * A window is known by the addresses of its tabs. Each pair of windows gets a similarity:
 * the addresses both have, weighted by how rare they are (a page open in many windows says
 * little about which one it is), against all the addresses of the two. Pages that every
 * window may have (`isBlankPage`) say nothing and count only when two windows are
 * identical; two windows of blank pages only pair only where that is asked for (`blankPairs`:
 * the windows open when the browser ended, at its next start). The best pairs are taken first,
 * and a window is only linked when its match is clearly better than the next one; when in doubt, no link: the saved window stays saved and
 * the open one is added, so nothing is lost either way.
 */
import type { WindowBounds } from '../screen';
import { isBlankPage } from './new-tab';

export interface MatchWindow<K> {
  key: K;
  /** The addresses of its tabs, in order, blank pages included. */
  urls: readonly string[];
  /**
   * For a saved window: the addresses of the tabs that were open when it closed (some of
   * `urls`), where it remembers them. Those are what the browser brings back, so the window
   * is also known by them alone: three tabs that were open of ten saved ones pair.
   */
  lastOpen?: readonly string[];
  /** Where it is (or was) on the screen: tells windows with the same tabs apart. */
  bounds?: WindowBounds;
}

export interface MatchOptions<O, S> {
  /** Whether the two may be linked at all (never across a private list). */
  mayPair?: (open: O, saved: S) => boolean;
  /** Saved windows that win a tie against others that are not preferred. */
  preferred?: (saved: S) => boolean;
  /**
   * Whether two windows of the same blank pages only may pair. Only for the windows that were
   * open when the browser ended, matched at its next start: there one of only a new tab is
   * the same window coming back, and left unpaired it would stay behind as a saved window,
   * one more at every start. Anywhere else a new window would take on a saved one.
   */
  blankPairs?: boolean;
  /**
   * How a saved window counts by the tabs that were open when it closed (`lastOpen`). One
   * page that was open proves nothing about which window it is, so where nobody asked for the
   * link it takes more than the half rule:
   * - `exact` (the default; a window the browser just opened): the open window shows just
   *   those pages, at least two of them, as a reopen from the browser's history does;
   * - `two` (the start, where restored tabs may come back without an address): the half
   *   rule, with at least two pages in common;
   * - `half` (the menu and an import, asked for by the user): the half rule alone.
   */
  lastOpenRule?: LastOpenRule;
}

export type LastOpenRule = 'exact' | 'two' | 'half';

/** The fewest different pages a match by the tabs open at close needs where nobody asked for it. */
export const LAST_OPEN_MIN = 2;

/**
 * How much better than the next one a match has to be to count as clear: its similarity at
 * least this many times the other's.
 */
export const CLEAR_MARGIN = 1.5;

interface Pair<O, S> {
  open: MatchWindow<O>;
  saved: MatchWindow<S>;
  /** All addresses the same, blank pages included, and at least one not blank. */
  identical: boolean;
  similarity: number;
  preferred: boolean;
  distance: number;
}

/**
 * The pairs of open and saved windows to link, best first. Every window is in one pair at
 * most; windows without a clear match are in none. A pair needs at least half of the pages
 * of the larger window in the other one (or all addresses the same); a saved window that
 * remembers which of its tabs were open when it closed counts with those alone as well
 * (`lastOpen`), and the better of the two counts.
 */
export function pairWindows<O, S>(
  open: readonly MatchWindow<O>[],
  saved: readonly MatchWindow<S>[],
  {
    mayPair = () => true,
    preferred = () => false,
    blankPairs = false,
    lastOpenRule = 'exact',
  }: MatchOptions<O, S> = {},
): { open: O; saved: S }[] {
  const weight = rarity(open, saved);
  const known = new Map<MatchWindow<unknown>, Known>();
  for (const o of open) known.set(o, knownBy(o));
  // Only saved windows that share an address with an open one can pair (or, where asked
  // for, one of blank pages only): the others are not looked at, so that a tree of
  // thousands of saved windows costs little at every event of a new window.
  const openUrls = new Set(open.flatMap((o) => known.get(o)!.telling));
  const near = saved.filter(
    (s) => s.urls.some((url) => openUrls.has(url)) || (blankPairs && s.urls.every(isBlankPage)),
  );
  for (const s of near) known.set(s, knownBy(s));
  const pairs: Pair<O, S>[] = [];
  for (const o of open) {
    const oTelling = known.get(o)!.telling;
    for (const s of near) {
      const { telling: sTelling, lastOpen } = known.get(s)!;
      // Windows of blank pages only are alike without being the same window: a new
      // window (only a new tab) must not take on a saved window that showed one. At a
      // start, the windows open before may (`blankPairs`).
      const identical =
        (blankPairs ? o.urls.length > 0 : oTelling.length > 0) && sameAddresses(o.urls, s.urls);
      // The saved window by all its tabs, and by those that were open when it closed.
      let similarity = -1;
      for (const sView of lastOpen ? [sTelling, lastOpen] : [sTelling]) {
        const shared = common(oTelling, sView);
        const half =
          shared.length > 0 && shared.length * 2 >= Math.max(oTelling.length, sView.length);
        const enough =
          sView === sTelling
            ? identical || half
            : lastOpenEnough(lastOpenRule, oTelling, sView, shared, half);
        if (!enough) continue;
        const both = sum(shared, weight);
        const all = sum(oTelling, weight) + sum(sView, weight) - both;
        similarity = Math.max(similarity, all > 0 ? both / all : 1);
      }
      if (similarity < 0 || !mayPair(o.key, s.key)) continue;
      pairs.push({
        open: o,
        saved: s,
        identical,
        similarity,
        preferred: preferred(s.key),
        distance: boundsDistance(o.bounds, s.bounds),
      });
    }
  }
  // The pairs each window is in, to find a pair's rivals.
  const byWindow = new Map<MatchWindow<unknown>, Pair<O, S>[]>();
  for (const pair of pairs) {
    for (const w of [pair.open, pair.saved]) {
      const list = byWindow.get(w);
      if (list) list.push(pair);
      else byWindow.set(w, [pair]);
    }
  }
  const samePages = (a: MatchWindow<unknown>, b: MatchWindow<unknown>) =>
    known.get(a)!.pages === known.get(b)!.pages;
  pairs.sort(
    (a, b) =>
      Number(b.identical) - Number(a.identical) ||
      b.similarity - a.similarity ||
      Number(b.preferred) - Number(a.preferred) ||
      a.distance - b.distance,
  );

  const usedOpen = new Set<MatchWindow<O>>();
  const usedSaved = new Set<MatchWindow<S>>();
  const linked: { open: O; saved: S }[] = [];
  const free = (p: Pair<O, S>) => !usedOpen.has(p.open) && !usedSaved.has(p.saved);
  // A pair in doubt may become clear once its rival is taken by a better match: again until
  // a round links nothing more.
  for (let found = true; found;) {
    found = false;
    for (const pair of pairs) {
      if (!free(pair)) continue;
      const doubt = [pair.open, pair.saved].some((w) =>
        byWindow
          .get(w)!
          .some((rival) => rival !== pair && free(rival) && rivals(pair, rival, samePages)),
      );
      if (doubt) continue;
      usedOpen.add(pair.open);
      usedSaved.add(pair.saved);
      linked.push({ open: pair.open.key, saved: pair.saved.key });
      found = true;
    }
  }
  return linked;
}

/**
 * The open windows left without a clear match: not in `pairs`, but sharing a page with a
 * saved window they may be linked to.
 */
export function unclearWindows<O, S>(
  open: readonly MatchWindow<O>[],
  saved: readonly MatchWindow<S>[],
  pairs: readonly { open: O }[],
  { mayPair = () => true }: Pick<MatchOptions<O, S>, 'mayPair'> = {},
): O[] {
  const linked = new Set(pairs.map((p) => p.open));
  const left = open
    .filter((o) => !linked.has(o.key))
    .map((o) => ({ key: o.key, telling: new Set(telling(o.urls)) }));
  const leftUrls = new Set(left.flatMap((o) => [...o.telling]));
  const unclear = new Set<O>();
  for (const s of saved) {
    if (!s.urls.some((url) => leftUrls.has(url))) continue;
    for (const o of left) {
      if (s.urls.some((url) => o.telling.has(url)) && mayPair(o.key, s.key)) unclear.add(o.key);
    }
  }
  return left.filter((o) => unclear.has(o.key)).map((o) => o.key);
}

/** An open window for `pairIntoPrivate`. */
export interface OpenExactWindow<K> {
  key: K;
  urls: readonly string[];
  /** How many of its tabs are unloaded and have no address yet (restored at a start). */
  unknown?: number;
}

/**
 * The pairs of an open normal window and the saved window of a private list it is: the
 * window of such a list comes back as a normal window, and unpaired its pages would land in
 * a normal list, with its sync and backups. Half the pages (`pairWindows`) are too little
 * here, as another window would get into the private list: the open window has to show
 * exactly the pages that were open when the saved one closed, or exactly all its pages, and
 * at least `minPages` different ones (by saved window). A page that has no address yet may be
 * any one of them, so with such pages two known ones are needed, and no other saved window
 * may fit the same way: what is linked wrongly would overwrite the saved pages.
 *
 * Where a saved window of a normal list (`normal`) fits as exactly, that one goes first: it
 * stands for one open window, left out here. A single page says little (a start page), so a
 * normal saved window that has it at all is enough to leave that window out. Every page of
 * a pair is in the private window already, and of a window left out in a normal one, so
 * neither choice brings a page into a list that does not have it. For the same reason two
 * saved windows that fit as well leave no doubt: the first given is taken.
 */
export function pairIntoPrivate<O, S>(
  open: readonly OpenExactWindow<O>[],
  saved: readonly MatchWindow<S>[],
  normal: readonly MatchWindow<unknown>[],
  { minPages = () => LAST_OPEN_MIN }: { minPages?: (saved: S) => number } = {},
): { open: O; saved: S }[] {
  const pairs: { open: O; saved: S }[] = [];
  const free = [...saved];
  const freeNormal = [...normal];
  for (const o of open) {
    const pages = new Set(telling(o.urls));
    if (pages.size === 0) continue;
    const index = free.findIndex((s) => pages.size >= minPages(s.key) && showsExactly(o, s));
    if (index === -1) continue;
    if (o.unknown) {
      const fitting = [...free, ...freeNormal].filter((w) => showsExactly(o, w));
      if (pages.size < LAST_OPEN_MIN || fitting.length > 1) continue;
    }
    const twin = freeNormal.findIndex((n) => showsExactly(o, n));
    if (twin !== -1) {
      freeNormal.splice(twin, 1);
      continue;
    }
    if (pages.size === 1 && hasPage(normal, [...pages][0]!)) continue;
    pairs.push({ open: o.key, saved: free[index]!.key });
    free.splice(index, 1);
  }
  return pairs;
}

/** Whether an open window shows exactly a saved one's tabs open at close, or all its tabs. */
function showsExactly(open: OpenExactWindow<unknown>, saved: MatchWindow<unknown>): boolean {
  const shown = telling(open.urls);
  return [saved.lastOpen, saved.urls].some((urls) => {
    const pages = telling(urls ?? []);
    return (
      pages.length === shown.length + (open.unknown ?? 0) &&
      common(shown, pages).length === shown.length
    );
  });
}

/**
 * Whether an open window may still become a saved one as more of its tabs come: all it shows
 * so far is in the saved one (and something is, or a tab without an address yet), and there
 * are no more of them than the saved one has.
 */
export function mayBecome(
  open: Omit<OpenExactWindow<unknown>, 'key'>,
  saved: Pick<MatchWindow<unknown>, 'urls'>,
): boolean {
  const shown = telling(open.urls);
  const count = shown.length + (open.unknown ?? 0);
  const pages = telling(saved.urls);
  return count > 0 && count <= pages.length && common(shown, pages).length === shown.length;
}

/**
 * Whether an open window is a saved one of a private list beyond doubt while its tabs may
 * still be coming: it is one now (`pairIntoPrivate`), and no other saved window has all its
 * pages and more.
 */
export function isPrivateForSure<S>(
  open: OpenExactWindow<unknown>,
  own: readonly MatchWindow<S>[],
  normal: readonly MatchWindow<unknown>[],
): boolean {
  if (open.unknown) return false;
  const taken = pairIntoPrivate([open], own, normal)[0]?.saved;
  if (taken === undefined) return false;
  const count = telling(open.urls).length;
  return ![...own, ...normal].some(
    (w) => w.key !== taken && mayBecome(open, w) && telling(w.urls).length > count,
  );
}

function hasPage(windows: readonly { urls: readonly string[] }[], page: string): boolean {
  return windows.some((w) => w.urls.includes(page));
}

/** A window for `pairByPinned`: its tabs, whether each is pinned and, saved, was open at close. */
export interface PinnedMatchWindow<K> {
  key: K;
  tabs: readonly { url: string; pinned: boolean; openAtClose?: boolean }[];
}

/**
 * The pairs of an open window that shows only pinned pages (and blank ones) and the saved
 * window those pinned pages belong to: Firefox brings back the pinned tabs of the last window
 * that closed, beside a new tab, also when it does not restore the session. One page in
 * common proves nothing (`LAST_OPEN_MIN`), so this is a narrow exception: the open window's
 * telling tabs are all pinned, and their addresses are exactly the pinned tabs of one saved
 * window, all of which were open when it closed. A second open or saved window that would fit
 * as well: no pair for either.
 */
export function pairByPinned<O, S>(
  open: readonly PinnedMatchWindow<O>[],
  saved: readonly PinnedMatchWindow<S>[],
  { mayPair = () => true }: Pick<MatchOptions<O, S>, 'mayPair'> = {},
): { open: O; saved: S }[] {
  const shown = open.flatMap((o) => {
    const pages = onlyPinned(o.tabs);
    return pages ? [{ key: o.key, pages }] : [];
  });
  const kept = saved.flatMap((s) => {
    const pages = pinnedOpenAtClose(s.tabs);
    return pages ? [{ key: s.key, pages }] : [];
  });
  const fits: { open: O; saved: S }[] = [];
  for (const o of shown) {
    for (const s of kept) {
      if (sameAddresses(o.pages, s.pages) && mayPair(o.key, s.key)) {
        fits.push({ open: o.key, saved: s.key });
      }
    }
  }
  const count = <K>(keys: K[]) => {
    const counts = new Map<K, number>();
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
    return counts;
  };
  const byOpen = count(fits.map((f) => f.open));
  const bySaved = count(fits.map((f) => f.saved));
  return fits.filter((f) => byOpen.get(f.open) === 1 && bySaved.get(f.saved) === 1);
}

/**
 * `pairByPinned` for the saved windows of private lists, whose windows come back as normal
 * ones: for the open windows no saved window of a normal list (`normal`) may stand for. One
 * that fits as well (in doubt or not) goes first, and for a single page one that has it at
 * all. Two private windows that fit as well leave no doubt (see `pairIntoPrivate`).
 */
export function pairByPinnedIntoPrivate<O, S>(
  open: readonly PinnedMatchWindow<O>[],
  saved: readonly PinnedMatchWindow<S>[],
  normal: readonly PinnedMatchWindow<unknown>[],
): { open: O; saved: S }[] {
  const pairs: { open: O; saved: S }[] = [];
  const free = [...saved];
  const pinnedOf = (w: PinnedMatchWindow<unknown>) => pinnedOpenAtClose(w.tabs) ?? [];
  for (const o of open) {
    const pages = onlyPinned(o.tabs);
    if (!pages) continue;
    if (normal.some((n) => sameAddresses(pages, pinnedOf(n)))) continue;
    const kept = normal.map((n) => ({ urls: n.tabs.map((t) => t.url) }));
    if (new Set(pages).size === 1 && hasPage(kept, pages[0]!)) continue;
    const index = free.findIndex((s) => sameAddresses(pages, pinnedOf(s)));
    if (index === -1) continue;
    pairs.push({ open: o.key, saved: free[index]!.key });
    free.splice(index, 1);
  }
  return pairs;
}

/**
 * The addresses of an open window's telling tabs when all of them are pinned (the rest only
 * blank pages); undefined when one is not, or none tells anything.
 */
function onlyPinned(tabs: PinnedMatchWindow<unknown>['tabs']): string[] | undefined {
  const tellingTabs = tabs.filter((t) => !isBlankPage(t.url));
  if (tellingTabs.length === 0 || tellingTabs.some((t) => !t.pinned)) return undefined;
  return tellingTabs.map((t) => t.url);
}

/**
 * The addresses of a saved window's pinned telling tabs when all of them were open when it
 * closed; undefined when one was not, or it has none.
 */
function pinnedOpenAtClose(tabs: PinnedMatchWindow<unknown>['tabs']): string[] | undefined {
  const pinned = tabs.filter((t) => t.pinned && !isBlankPage(t.url));
  if (pinned.length === 0 || pinned.some((t) => t.openAtClose !== true)) return undefined;
  return pinned.map((t) => t.url);
}

/** A tab of a saved window that just took over an open window, for `tabsOnTheWay`. */
export interface TakenOverTab<K> {
  key: K;
  url: string;
  /** Linked to a browser tab now. */
  open: boolean;
  /** Was open when the window closed. */
  openAtClose: boolean;
}

/**
 * The saved tabs of a window that just took over an open one that may still come as browser
 * tabs: a new tab with one of their addresses takes that entry. When in doubt, fewer: a tab
 * that comes and takes none gets an entry of its own, while one the user opened by hand
 * that takes a saved entry deletes it when closed.
 * - A window that remembers no tabs open at close: all its saved tabs (another program
 *   reopens the window as a whole).
 * - The open tabs show a page that was not open at close: the same.
 * - They show just the pages open at close (a reopen from the browser's history): none.
 * - Some of those only: the others open at close, the ones the browser can still bring.
 */
export function tabsOnTheWay<K>(tabs: readonly TakenOverTab<K>[]): K[] {
  const waiting = tabs.filter((t) => !t.open);
  const lastOpen = telling(tabs.filter((t) => t.openAtClose).map((t) => t.url));
  if (lastOpen.length === 0) return waiting.map((t) => t.key);
  const shown = telling(tabs.filter((t) => t.open).map((t) => t.url));
  if (common(shown, lastOpen).length < shown.length) return waiting.map((t) => t.key);
  if (sameAddresses(shown, lastOpen)) return [];
  return waiting.filter((t) => t.openAtClose).map((t) => t.key);
}

/** Whether an open window matches a saved one by its tabs open at close (`lastOpenRule`). */
function lastOpenEnough(
  rule: LastOpenRule,
  oTelling: readonly string[],
  lastOpen: readonly string[],
  shared: readonly string[],
  half: boolean,
): boolean {
  if (rule === 'half') return half;
  if (new Set(shared).size < LAST_OPEN_MIN) return false;
  if (rule === 'two') return half;
  return sameAddresses(oTelling, lastOpen);
}

interface Known {
  /** Its telling addresses. */
  telling: string[];
  /** The telling addresses of the tabs open when it closed, where it has any. */
  lastOpen?: string[];
  /** Its telling addresses as one sorted string, to find windows with the same pages. */
  pages: string;
}

function knownBy(w: MatchWindow<unknown>): Known {
  const tellingUrls = telling(w.urls);
  const lastOpen = w.lastOpen && telling(w.lastOpen);
  return {
    telling: tellingUrls,
    lastOpen: lastOpen?.length && lastOpen.length < tellingUrls.length ? lastOpen : undefined,
    pages: JSON.stringify([...tellingUrls].sort()),
  };
}

/** Whether `rival` (sharing a window with `pair`) leaves it in doubt. */
function rivals<O, S>(
  pair: Pair<O, S>,
  rival: Pair<O, S>,
  samePages: (a: MatchWindow<unknown>, b: MatchWindow<unknown>) => boolean,
): boolean {
  // The other window has the same pages as this one: either is as good for the tabs, and
  // the order (identical, preferred, then the place on the screen) picks one.
  const twins =
    rival.open === pair.open
      ? samePages(rival.saved, pair.saved)
      : samePages(rival.open, pair.open);
  if (twins) return false;
  if (pair.identical && !rival.identical) return false;
  if (pair.preferred && !rival.preferred && rival.similarity <= pair.similarity) return false;
  return rival.similarity * CLEAR_MARGIN > pair.similarity;
}

/** The addresses that tell a window apart: all but blank pages. */
function telling(urls: readonly string[]): string[] {
  return urls.filter((url) => !isBlankPage(url));
}

/** The addresses both lists have, counting one that is there twice twice. */
function common(a: readonly string[], b: readonly string[]): string[] {
  const left = new Map<string, number>();
  for (const url of b) left.set(url, (left.get(url) ?? 0) + 1);
  return a.filter((url) => {
    const count = left.get(url) ?? 0;
    if (count > 0) left.set(url, count - 1);
    return count > 0;
  });
}

function sameAddresses(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && common(a, b).length === a.length;
}

/**
 * Each address weighs one over the number of windows that have it, on the side where most
 * have it: a page in every window weighs little, one in a single window a whole.
 */
function rarity(
  open: readonly MatchWindow<unknown>[],
  saved: readonly MatchWindow<unknown>[],
): (url: string) => number {
  const count = (windows: readonly MatchWindow<unknown>[]) => {
    const counts = new Map<string, number>();
    for (const w of windows) {
      for (const url of new Set(w.urls)) counts.set(url, (counts.get(url) ?? 0) + 1);
    }
    return counts;
  };
  const inOpen = count(open);
  const inSaved = count(saved);
  return (url) => 1 / Math.max(1, inOpen.get(url) ?? 0, inSaved.get(url) ?? 0);
}

function sum(urls: readonly string[], weight: (url: string) => number): number {
  return urls.reduce((total, url) => total + weight(url), 0);
}

/** How far apart two windows are on the screen; unknown is farthest. */
function boundsDistance(a: WindowBounds | undefined, b: WindowBounds | undefined): number {
  if (!a || !b) return Number.MAX_SAFE_INTEGER;
  return (
    Math.abs(a.left - b.left) +
    Math.abs(a.top - b.top) +
    Math.abs(a.width - b.width) +
    Math.abs(a.height - b.height)
  );
}
