/**
 * What tells a window of one page that the browser brings back (Ctrl+Shift+T, its history)
 * from one the user opens with the same page: one page proves nothing by itself
 * (`window-match.ts`), so more is asked for.
 *
 * Both browsers give a restored tab something a tab that is only going to a page does not have
 * yet. Chrome creates it with its address (a new tab has an empty one, and the page only as
 * pending); Firefox gives it the title the page had while it has no address. Seen in both, not
 * documented. With that, the window has to have closed a moment ago in this browser session,
 * with just that page open, and to come back at its place on the screen. Where any of it is
 * missing, the window counts as a new one.
 */
import type { WindowBounds } from '../screen';
import { isBlankPage } from './new-tab';
import { isAddressTitle } from './address-title';
import type { NodeId, WindowState } from './types';

/** How long after its close a window of one page is recognized. */
export const REOPEN_MS = 10 * 60_000;

/** How long what a new tab showed at first says something about its window. */
const PROOF_MS = 15_000;

/**
 * How far a window may be from its old place: a scaled screen may round. Windows opened by
 * hand are placed further away from the last one (10 pixels in Chrome, 22 in Firefox).
 */
const SAME_PLACE_PX = 2;

/** A tab as the browser's events tell it. */
export interface EventTab {
  id?: number;
  url?: string;
  title?: string;
  status?: string;
  discarded?: boolean;
}

/** Where a window is (or was) on the screen. */
export interface WindowPlace {
  state?: WindowState;
  bounds?: WindowBounds;
  maximizedBounds?: WindowBounds;
}

/** A tab that was open in a closed window. */
export interface ClosedTab {
  url: string;
  title: string;
  pinned: boolean;
}

/** The close of a window, as noted when it happened. */
export interface Closing extends WindowPlace {
  nodeId: NodeId;
  at: number;
  /** How many tabs were open in it. */
  count: number;
  /** Those tabs: in memory only, gone once the background slept. */
  tabs?: readonly ClosedTab[];
}

/**
 * What came a moment ago, tabs with what they showed before their page loaded and windows, and
 * the windows that closed lately. Nothing of private windows and lists.
 */
export class Reopened {
  private readonly tabs = new Map<number, { at: number; address: boolean; title?: string }>();
  private readonly windows = new Map<number, number>();
  /** By the browser's id of the window: each close once. */
  private closed = new Map<number, Closing>();

  constructor(
    private readonly now: () => number = Date.now,
    /** Called when they changed: keeps them where they outlive the background going to sleep. */
    public keep: () => void = () => undefined,
  ) {}

  /** The browser created a window. Told at once, as the tabs. */
  windowCreated(windowId: number): void {
    for (const [id, at] of this.windows) if (this.now() - at > PROOF_MS) this.windows.delete(id);
    this.windows.set(windowId, this.now());
  }

  /** Whether a window came a moment ago. */
  windowIsNew(windowId: number): boolean {
    const at = this.windows.get(windowId);
    return at !== undefined && this.now() - at <= PROOF_MS;
  }

  /** The browser created a tab. Told at once, not in the queue: its first moment counts. */
  tabCreated(tab: EventTab): void {
    if (tab.id === undefined) return;
    for (const [id, { at }] of this.tabs) if (this.now() - at > PROOF_MS) this.tabs.delete(id);
    const address = Boolean(tab.url) && !isBlankPage(tab.url!) && tab.discarded !== true;
    // Firefox may tell of a tab twice.
    if (!this.tabs.has(tab.id)) this.tabs.set(tab.id, { at: this.now(), address });
    this.tabUpdated(tab);
  }

  /** The browser updated a tab: one created a moment ago may show a title without a page. */
  tabUpdated(tab: EventTab): void {
    const seen = tab.id === undefined ? undefined : this.tabs.get(tab.id);
    if (!seen || !tab.title || tab.status === 'loading') return;
    if (tab.url === '' || tab.url === 'about:blank') seen.title = tab.title;
  }

  /** When a tab came, if that was a moment ago and it may be one the browser brought back. */
  cameAt(tabId: number): number | undefined {
    const seen = this.tabs.get(tabId);
    if (!seen || (!seen.address && seen.title === undefined)) return undefined;
    return this.now() - seen.at <= PROOF_MS ? seen.at : undefined;
  }

  /**
   * Whether a tab showed before its page loaded what only one brought back shows, for a page
   * with this address and title. A title that is only the address proves nothing: Firefox
   * gives that to a tab that is going there.
   */
  broughtBack(tabId: number, page: { url: string; title: string }): boolean {
    const seen = this.cameAt(tabId) === undefined ? undefined : this.tabs.get(tabId);
    if (!seen) return false;
    return seen.address || (seen.title === page.title && !isAddressTitle(page.title, page.url));
  }

  /**
   * A tab was taken for one brought back and its window for `nodeId`: that is done with, so
   * that nothing takes it again once the user undid it.
   */
  taken(tabId: number, nodeId: NodeId): void {
    this.tabs.delete(tabId);
    for (const [windowId, closing] of this.closed) {
      if (closing.nodeId === nodeId) this.closed.delete(windowId);
    }
    this.keep();
  }

  /** A window (never one of a private list) closed. */
  windowClosed(windowId: number, closing: Closing): void {
    this.closed.set(windowId, closing);
    for (const [id, { at }] of this.closed) {
      if (this.now() - at > REOPEN_MS) this.closed.delete(id);
    }
    this.keep();
  }

  /** Whether the close of a browser window is noted. */
  hasClosing(windowId: number): boolean {
    return this.closed.has(windowId);
  }

  /** The closes of the last `REOPEN_MS` in this browser session. */
  closings(): Closing[] {
    return [...this.closed.values()].filter(({ at }) => this.now() - at <= REOPEN_MS);
  }

  /** A window noted as closed is open after all: there is nothing to bring back. */
  forgetClosing(windowId: number): void {
    if (this.closed.delete(windowId)) this.keep();
  }

  /** The browser started anew: what it closed before, it does not bring back one by one. */
  forgetClosings(): void {
    this.closed.clear();
    this.keep();
  }

  /** The closes for `restore`: no addresses, no titles. */
  closedLately(): [number, Omit<Closing, 'tabs'>][] {
    return [...this.closed].map(([id, { nodeId, at, count, state, bounds, maximizedBounds }]) => [
      id,
      { nodeId, at, count, state, bounds, maximizedBounds },
    ]);
  }

  /** The windows closed lately (`closedLately`), read again once the background woke. */
  restore(kept: unknown): void {
    if (!Array.isArray(kept)) return;
    const since = this.closed;
    this.closed = new Map();
    for (const pair of kept as unknown[]) {
      if (!Array.isArray(pair)) continue;
      const [id, closing] = pair as [unknown, Partial<Closing> | null | undefined];
      if (typeof id !== 'number' || typeof closing?.nodeId !== 'string') continue;
      if (!Number.isFinite(closing.at) || !Number.isFinite(closing.count)) continue;
      this.closed.set(id, closing as Closing);
    }
    for (const [id, closing] of since) this.closed.set(id, closing);
  }
}

/** A closed window for `pairReopened`. */
export interface ClosedWindow<K> extends WindowPlace {
  key: K;
  /** How many tabs were open when it closed. */
  count: number;
  /** Those tabs, where they are known. */
  tabs?: readonly ClosedTab[];
  /**
   * Whether it closed within `REOPEN_MS`; `unknown` for one of a private list, of which that
   * is not kept.
   */
  lately: boolean | 'unknown';
  /** It may take the new window; another one (archived, of a private list, gone) only leaves doubt. */
  takes: boolean;
}

/**
 * The closed window a new one of a single tab is, if there is no doubt: the only one that
 * closed lately with just this page open, its tab pinned like this one, at the same place on
 * the screen. One whose page is not known may have had this one. `maybeMore`: another one had
 * this page open beside others, whose tabs may still be coming. `broughtBack` is asked for the
 * saved page (`Reopened.broughtBack`).
 */
export function pairReopened<K>(
  open: WindowPlace & { url: string; pinned: boolean },
  closed: readonly ClosedWindow<K>[],
  broughtBack: (page: { url: string; title: string }) => boolean,
): { saved?: K; maybeMore: boolean } {
  if (isBlankPage(open.url)) return { maybeMore: false };
  const holding = closed.filter((w) => !w.tabs || w.tabs.some((t) => t.url === open.url));
  const maybeMore = holding.some((w) => w.count > 1);
  const fits = holding.filter((w) => {
    if (w.count !== 1 || w.lately === false || !samePlace(open, w)) return false;
    const tab = w.tabs?.[0];
    return !tab || (tab.pinned === open.pinned && broughtBack(tab));
  });
  const [only] = fits;
  if (fits.length !== 1 || !only!.takes) return { maybeMore };
  return { saved: only!.key, maybeMore };
}

/**
 * Whether two windows are at the same place: the same bounds for a normal window, the same
 * state and screen for a maximized one. Unknown is not the same.
 */
export function samePlace(a: WindowPlace, b: WindowPlace): boolean {
  if (a.state === undefined || a.state !== b.state) return false;
  const [one, other] =
    a.state === 'normal' ? [a.bounds, b.bounds] : [a.maximizedBounds, b.maximizedBounds];
  if (!one || !other) return false;
  return (['left', 'top', 'width', 'height'] as const).every(
    (side) => Math.abs(one[side] - other[side]) <= SAME_PLACE_PX,
  );
}
