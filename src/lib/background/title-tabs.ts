/**
 * The tabs Tab-Bat opens for a moment to get a title (`title-run.ts`), kept apart from the
 * user's: they never reach the tree, and with it the database, the sync, the menus, the counts
 * and the page search. All of these read the tree, so one place is enough: the events of such a
 * tab end here (`created`, `updated` and so on say "not for the tree"), and no read of a window
 * shows it (`reader`).
 *
 * - The browser may report a tab before it answers `tabs.create` with its id. Until then every
 *   tab of that window the tree does not know is in doubt: left out, and taken in right after
 *   the answer if it is not ours.
 * - A tab the user takes over (goes to it, pins, groups, moves or unmutes it) is the user's
 *   from then on: an ordinary tab, never closed by Tab-Bat.
 * - Which tabs are open is kept on this device before they open (`records`), so that the next
 *   start finds those a stop left behind (`leftBehind`).
 */
import { browser, type Browser } from 'wxt/browser';
import { errorKind } from '../diagnostics';
import { asksForLogin, leftBehind, type TitleTabRecord } from '../tree/page-title';
import type { TreeSync } from '../tree/sync';
import type { NodeId } from '../tree/types';
import { gone } from './browser-io';
import type { Background, WindowReader } from './context';
import { inTime, realTimer } from './time-limit';

type Tab = Browser.tabs.Tab;

/** How long Tab-Bat waits for the browser to create such a tab, or to list its tabs. */
export const TITLE_TAB_CREATE_MS = 10_000;
/** How long after that a tab at its address stays out of the tree, as it may still be ours. */
export const TITLE_TAB_LATE_MS = 60_000;
/** After a window closed this long ago, the browser was not quitting. */
export const QUIT_MS = 10_000;
/** How long closing all of them may hold up closing the windows. */
export const CLOSE_ALL_MS = 3000;
/**
 * A tab that comes to the front is looked at again after this long: the browser may have
 * brought it there because another one closed.
 */
export const IN_FRONT_MS = 150;
/** A tab of the window closed this shortly before: the browser chose the next one, not the user. */
export const CLOSED_BEFORE_MS = 500;

/** What has become of a tab: still ours, the user's now, or gone. */
export type TitleTabState = 'ours' | 'taken' | 'gone';

export interface TitleTabsDeps {
  /** The tabs open now, where they outlast the background and the browser (no private ones). */
  records: {
    get(): Promise<unknown>;
    set(records: TitleTabRecord[]): Promise<unknown>;
  };
  /** Handles an event as an ordinary tab's after all. */
  asUsual: {
    /** `from`: the tab it was opened from, as it was when its event came. */
    created(tab: Tab, from: number | undefined): void;
    activated(info: { tabId: number; windowId: number }): void;
    /** Reads a window once more, for a tab that was in doubt and is not ours. */
    read(windowId: number): void;
  };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface Opening {
  windowId: number;
  url: string;
  /** The tabs left out meanwhile, with their events. */
  doubted: Set<number>;
  created: { tab: Tab; from: number | undefined }[];
  /** The browser did not answer in time: only a tab at this address stays in doubt. */
  late: boolean;
}

/** The records as stored, checked: anything else is left out. */
export function parseRecords(value: unknown): TitleTabRecord[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).filter((item): item is TitleTabRecord => {
    if (typeof item !== 'object' || item === null) return false;
    const { nodeId, url, windowId, tabId } = item as Record<string, unknown>;
    return (
      typeof nodeId === 'string' &&
      typeof url === 'string' &&
      Number.isSafeInteger(windowId) &&
      (tabId === undefined || Number.isSafeInteger(tabId))
    );
  });
}

export type TitleTabs = ReturnType<typeof createTitleTabs>;

export function createTitleTabs(
  bg: Pick<Background, 'state' | 'log' | 'timer'>,
  {
    records: stored,
    asUsual,
    now = Date.now,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }: TitleTabsDeps,
) {
  const { state, log } = bg;
  const timer = bg.timer ?? realTimer;
  /** Ours, by id, with their record (none for one left behind or opened by such a page). */
  const ours = new Map<number, TitleTabRecord | undefined>();
  /** Those of them a page opened itself: closed whatever comes. */
  const popups = new Set<number>();
  const taken = new Set<number>();
  /** Those that went as their window closed, until their run asks. */
  const wentWithWindow = new Set<number>();
  const opening = new Set<Opening>();
  const records = new Set<TitleTabRecord>();
  /** When the window's tab in front may have closed or left last, so that the browser chose another. */
  const closedAt = new Map<number, number>();
  /** Ours that came to the front, by window. */
  const inFront = new Map<number, number>();
  /** Tabs that came to the front, until it is decided whose they are. */
  const deciding = new Map<number, Promise<void>>();

  let writes: Promise<unknown> = Promise.resolve();
  /** Writes the records as they are when its turn comes; fails if they cannot be written. */
  function keep(): Promise<void> {
    const write = writes.then(() => stored.set([...records].map((record) => ({ ...record }))));
    // ignore: this write's own caller hears of it; the next one writes everything anew.
    writes = write.catch(() => undefined);
    return write.then(() => undefined);
  }
  /** Writes them where a failure changes nothing: one record too many is looked at and goes. */
  const keepLater = () => {
    void keep().catch((error: unknown) => log('title-record-error', { kind: errorKind(error) }));
  };

  /** Asked by events too, which may come before the start loaded the tree. */
  const inTree = (tabId: number) =>
    (state.sync as TreeSync | undefined)?.nodeOfTab(tabId) !== undefined;

  /** The tab being opened that this one may be. */
  function doubtOf(tab: { id?: number; windowId: number; url?: string; active?: boolean }) {
    if (tab.id === undefined || taken.has(tab.id) || inTree(tab.id)) return undefined;
    return [...opening].find(
      (one) => one.windowId === tab.windowId && (!one.late || (tab.url === one.url && !tab.active)),
    );
  }

  /** Whether a tab is, or may be, one of these: not for the tree now. */
  function hides(tab: { id?: number; windowId: number; url?: string; active?: boolean }): boolean {
    if (tab.id === undefined) return false;
    if (ours.has(tab.id)) return true;
    const doubt = doubtOf(tab);
    doubt?.doubted.add(tab.id);
    return doubt !== undefined;
  }

  /** The browser's windows without these tabs. */
  function reader(read: WindowReader): WindowReader {
    const without = <W extends { id: number; tabs: { id: number }[] }>(window: W): W => {
      const tabs = window.tabs.filter((tab) => !hides({ ...tab, windowId: window.id }));
      return tabs.length === window.tabs.length ? window : { ...window, tabs };
    };
    return {
      window: async (windowId) => {
        const window = await read.window(windowId);
        return window && without(window);
      },
      allWindows: async () => (await read.allWindows()).map(without),
    };
  }

  function forget(tabId: number): void {
    const record = ours.get(tabId);
    ours.delete(tabId);
    popups.delete(tabId);
    if (record && records.delete(record)) keepLater();
  }

  /** The answer is there: the tabs that were only in doubt are handled as usual. */
  function settle(one: Opening): void {
    if (!opening.delete(one)) return;
    for (const { tab, from } of one.created) {
      if (tab.id === undefined || ours.has(tab.id)) continue;
      asUsual.created(tab, from);
      // Its entry was not there yet when it came to the front.
      const { id: tabId, windowId } = tab;
      if (state.inFront.get(windowId) === tabId) asUsual.activated({ tabId, windowId });
    }
    // Left out of a read without an event of its own (moved here from another window, say).
    const told = new Set(one.created.map(({ tab }) => tab.id));
    if ([...one.doubted].some((id) => !ours.has(id) && !told.has(id))) asUsual.read(one.windowId);
  }

  /**
   * Opens a muted tab in the background at the end of a window, without joining a tab group
   * there. Undefined when the browser refuses it or does not answer, or when it could not be
   * noted down first (a stop would leave it behind). Not in a task of the queue.
   */
  async function open(
    nodeId: NodeId,
    properties: { url: string; windowId: number; cookieStoreId?: string },
  ): Promise<number | undefined> {
    const { url, windowId, cookieStoreId } = properties;
    const record: TitleTabRecord = { nodeId, url, windowId };
    records.add(record);
    const drop = () => {
      if (records.delete(record)) keepLater();
    };
    try {
      await keep();
    } catch (error) {
      log('title-record-error', { kind: errorKind(error) });
      drop();
      return undefined;
    }
    const one: Opening = { windowId, url, doubted: new Set(), created: [], late: false };
    opening.add(one);
    const create = (container?: string) =>
      browser.tabs.create({
        windowId,
        url,
        active: false,
        // Firefox's own property, which Chrome's typings do not know.
        ...(container !== undefined ? { cookieStoreId: container } : {}),
      } as Browser.tabs.CreateProperties);
    /** Ours from the moment the browser names it. */
    const take = (tab: Tab) => {
      if (tab.id !== undefined && inTree(tab.id)) {
        // Answered so late that it is in the tree by now: an ordinary tab.
        drop();
      } else if (tab.id !== undefined) {
        record.tabId = tab.id;
        ours.set(tab.id, record);
        keepLater();
      }
      settle(one);
    };
    // The container was removed meanwhile: without it, as a saved tab opens then.
    const work =
      cookieStoreId === undefined ? create() : create(cookieStoreId).catch(() => create());
    // Refused, also after the time limit: no tab was made, none is in doubt any more.
    work.catch(() => {
      settle(one);
      drop();
    });
    try {
      const made = await inTime(work, TITLE_TAB_CREATE_MS, {
        timer,
        late: (tab) => {
          take(tab);
          if (tab.id !== undefined) void close(tab.id);
        },
      });
      if (!made.done) {
        log('title-tab-timeout', { ms: TITLE_TAB_CREATE_MS });
        one.late = true;
        // A tab of the user's at this address is not kept out of the tree for good.
        timer(() => {
          settle(one);
          drop();
        }, TITLE_TAB_LATE_MS);
        return undefined;
      }
      take(made.value);
      const tab = made.value;
      if (tab.id === undefined) {
        drop();
        return undefined;
      }
      await gone(browser.tabs.update(tab.id, { muted: true }));
      return tab.id;
    } catch (error) {
      // ignore: refused, said to the user by the run: no title for this tab.
      log('title-tab-refused', { kind: errorKind(error) });
      return undefined;
    }
  }

  function stateOf(tabId: number): TitleTabState {
    if (ours.has(tabId)) return 'ours';
    return taken.has(tabId) ? 'taken' : 'gone';
  }

  /** Where the page went, for the next start: a tab left behind is found by its address. */
  function at(tabId: number, url: string): void {
    const record = ours.get(tabId);
    if (!record || url === '' || url === 'about:blank' || record.url === url) return;
    record.url = url;
    keepLater();
  }

  /** The user's from now on: an ordinary tab, with sound, in the tree. */
  function giveUp(tab: Tab & { id: number }): void {
    forget(tab.id);
    taken.add(tab.id);
    log('title-tab-taken', { tab: tab.id });
    void gone(browser.tabs.update(tab.id, { muted: false }));
    asUsual.read(tab.windowId);
    if (tab.active) asUsual.activated({ tabId: tab.id, windowId: tab.windowId });
  }

  /** Closes a tab of ours; one the user took over meanwhile stays. */
  async function close(tabId: number): Promise<void> {
    await deciding.get(tabId);
    if (!ours.has(tabId)) return;
    if (!popups.has(tabId)) {
      const tab = await gone(browser.tabs.get(tabId));
      // In front, and its event not here yet: decided as by the event.
      if (tab?.active) await decide(tabId, tab.windowId);
      if (!ours.has(tabId)) return;
    }
    await gone(browser.tabs.remove(tabId));
    // Still there (a page that asks before it closes): once more, then it is an ordinary tab,
    // as nothing may stay open unseen.
    for (const last of [false, true]) {
      const still = await gone(browser.tabs.get(tabId));
      if (!still || !ours.has(tabId)) break;
      if (last) return giveUp({ ...still, id: tabId });
      await sleep(1000);
      await gone(browser.tabs.remove(tabId));
    }
    forget(tabId);
  }

  /**
   * A tab of ours is in front. The browser brought it there because the tab in front closed:
   * the tab in front before, or else the one beside it, comes to the front instead (or, with
   * none left, ours close and the window with them, as it would have closed without them).
   * Firefox brought it there to ask for a login: it closes. Else the user went to it and
   * keeps it.
   */
  function decide(tabId: number, windowId: number): Promise<void> {
    const running = deciding.get(tabId);
    if (running) return running;
    const since = now();
    const work = (async () => {
      await sleep(IN_FRONT_MS);
      const tab = await gone(browser.tabs.get(tabId));
      if (!tab?.active || !ours.has(tabId)) return;
      if (asksForLogin(tab)) {
        await gone(browser.tabs.remove(tabId));
        return;
      }
      const closed = closedAt.get(windowId);
      if (closed === undefined || since - closed > CLOSED_BEFORE_MS) {
        return giveUp({ ...tab, id: tabId });
      }
      // ignore: tabs unknown: the tab stays in front, as the user's.
      const strip = await browser.tabs.query({ windowId }).catch(() => undefined);
      if (!strip) return giveUp({ ...tab, id: tabId });
      const others = strip.filter((other) => other.id !== undefined && !ours.has(other.id));
      const beside =
        others.find((other) => other.id === state.inFront.get(windowId)) ??
        others.findLast((other) => other.index < tab.index) ??
        others[0];
      if (beside) await gone(browser.tabs.update(beside.id!, { active: true }));
      else {
        const left = strip.flatMap((other) => (other.id === undefined ? [] : [other.id]));
        for (const id of left) wentWithWindow.add(id);
        await gone(browser.tabs.remove(left));
      }
    })().finally(() => deciding.delete(tabId));
    deciding.set(tabId, work);
    return work;
  }

  return {
    hides,
    reader,
    open,
    close,
    stateOf,
    at,

    /** Whether a tab that is gone went as its window closed, which says nothing about its page. */
    wentWithWindow: (tabId: number): boolean => wentWithWindow.delete(tabId),

    /** Closes all of them, as the windows are about to close; waits only for a moment. */
    async closeAll(): Promise<void> {
      const all = Promise.all([...ours.keys()].map(close));
      await inTime(all, CLOSE_ALL_MS, { timer, late: () => undefined });
    },

    /**
     * At the start, before the tree is matched with the browser's windows: the tabs a run left
     * behind are hidden from that read and then closed. Says whether a run was cut off in this
     * browser session.
     */
    async atStart(sameSession: () => Promise<boolean>): Promise<boolean> {
      // ignore: not readable: what was left behind comes into the tree as a tab.
      const before = parseRecords(await stored.get().catch(() => []));
      if (before.length === 0) return false;
      const same = await sameSession();
      const tabs = await inTime(
        // ignore: not known, as after the time limit.
        browser.tabs.query({}).catch(() => undefined),
        TITLE_TAB_CREATE_MS,
        { timer, late: () => undefined },
      );
      // Not known: the records stay for the next start.
      if (!tabs.done || !tabs.value) return false;
      const left = leftBehind(before, tabs.value, state.sync.tree.all(), { sameSession: same });
      log('title-tabs-left', { records: before.length, tabs: left });
      // Each keeps a record until it is gone: a stop before that tries again.
      for (const tab of tabs.value) {
        if (tab.id === undefined || !left.includes(tab.id)) continue;
        const url = tab.url || tab.pendingUrl || '';
        const nodeId = (before.find((record) => record.url === url) ?? before[0]!).nodeId;
        const record = { nodeId, url, windowId: tab.windowId, tabId: tab.id };
        records.add(record);
        ours.set(tab.id, record);
        void close(tab.id);
      }
      keepLater();
      return same;
    },

    // --- The browser's events: true when the event is not for the tree ----------------------

    created(tab: Tab, from: number | undefined): boolean {
      if (tab.id === undefined) return false;
      if (ours.has(tab.id)) return true;
      // Opened by a page the user has not seen: nobody asked for it.
      if (tab.openerTabId !== undefined && ours.has(tab.openerTabId)) {
        ours.set(tab.id, undefined);
        popups.add(tab.id);
        log('title-tab-popup', { tab: tab.id });
        void close(tab.id);
        return true;
      }
      const doubt = doubtOf({ ...tab, url: tab.url || tab.pendingUrl });
      if (!doubt) return false;
      doubt.doubted.add(tab.id);
      doubt.created.push({ tab, from });
      return true;
    },

    updated(tabId: number, change: Browser.tabs.OnUpdatedInfo, tab: Tab): boolean {
      if (!ours.has(tabId)) return false;
      const byUser =
        change.pinned === true ||
        (change.groupId !== undefined && change.groupId !== -1) ||
        change.mutedInfo?.reason === 'user';
      if (byUser) giveUp({ ...tab, id: tabId });
      return true;
    },

    removed(
      tabId: number,
      { windowId, isWindowClosing }: { windowId: number; isWindowClosing: boolean },
    ): boolean {
      taken.delete(tabId);
      // One of ours that was not in front makes the browser choose no other.
      if (!ours.has(tabId) || inFront.get(windowId) === tabId) closedAt.set(windowId, now());
      if (!ours.has(tabId)) return false;
      const record = ours.get(tabId);
      if (isWindowClosing) wentWithWindow.add(tabId);
      if (isWindowClosing && record) {
        // The browser may be quitting, and opens its tabs again at the next start: noted down
        // until it is certain that it runs on.
        ours.delete(tabId);
        timer(() => {
          if (records.delete(record)) keepLater();
        }, QUIT_MS);
      } else forget(tabId);
      return true;
    },

    moved: (tabId: number): boolean => ours.has(tabId),

    /** A tab left for another window: the browser brings another one to the front here. */
    detached(_tabId: number, { oldWindowId }: { oldWindowId: number }): void {
      closedAt.set(oldWindowId, now());
    },

    /** Into another window: only the user does that. */
    attached(tabId: number): boolean {
      if (!ours.has(tabId)) return false;
      void gone(browser.tabs.get(tabId)).then((tab) => {
        if (tab && ours.has(tabId)) giveUp({ ...tab, id: tabId });
      });
      return true;
    },

    activated({ tabId, windowId }: { tabId: number; windowId: number }): boolean {
      if (!ours.has(tabId)) {
        inFront.delete(windowId);
        return false;
      }
      inFront.set(windowId, tabId);
      if (!popups.has(tabId)) void decide(tabId, windowId);
      return true;
    },

    replaced(addedTabId: number, removedTabId: number): boolean {
      if (!ours.has(removedTabId)) return false;
      const record = ours.get(removedTabId);
      ours.delete(removedTabId);
      if (record) {
        record.tabId = addedTabId;
        keepLater();
      }
      ours.set(addedTabId, record);
      // Its run knows only the id before.
      void close(addedTabId);
      return true;
    },

    windowRemoved(windowId: number): void {
      closedAt.delete(windowId);
      inFront.delete(windowId);
    },
  };
}
