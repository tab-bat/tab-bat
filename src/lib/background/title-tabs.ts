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
 * - A private window opened for titles (`openWindow`) is Tab-Bat's as a whole: it and all its
 *   tabs stay out of the tree (also out of the private list there), the log and the reads,
 *   and nothing in it is ever the user's. While it opens, every private window and tab the
 *   tree does not know is in doubt, as above.
 */
import { browser, type Browser } from 'wxt/browser';
import { errorKind } from '../diagnostics';
import { asksForLogin, leftBehind, type TitleTabRecord } from '../tree/page-title';
import { isBlankPage, isNewTabPage } from '../tree/new-tab';
import type { TreeSync } from '../tree/sync';
import { ROOT_ID, type NodeId } from '../tree/types';
import { openingWindow } from './attach';
import { gone } from './browser-io';
import type { Background, WindowReader } from './context';
import type { SessionStore } from './private-windows-controller';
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

/** The key in the session's memory for the tabs in private windows opened for titles. */
const PRIVATE_KEY = 'titleTabsPrivate';

/** What has become of a tab: still ours, the user's now, or gone. */
export type TitleTabState = 'ours' | 'taken' | 'gone';

export interface TitleTabsDeps {
  /** The tabs open now, where they outlast the background and the browser (no private ones). */
  records: {
    get(): Promise<unknown>;
    set(records: TitleTabRecord[]): Promise<unknown>;
  };
  /**
   * Where those in a private window opened for titles are kept instead: the session's memory,
   * which the browser empties as it quits, as private windows never come back.
   */
  session?: SessionStore;
  /** Handles an event as an ordinary tab's after all. */
  asUsual: {
    /** `from`: the tab it was opened from, as it was when its event came. */
    created(tab: Tab, from: number | undefined): void;
    /** A window that was in doubt while a private window opened, and is not ours. */
    windowCreated(window: { id?: number; incognito: boolean }): void;
    activated(info: { tabId: number; windowId: number }): void;
    /** Reads a window once more, for a tab that was in doubt and is not ours. */
    read(windowId: number): void;
  };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface Opening {
  /** -1 for a private window being opened: then any private window is in doubt. */
  windowId: number;
  inPrivate: boolean;
  url: string;
  /** The tabs left out meanwhile, with their windows, and their events. */
  doubted: Map<number, number>;
  created: { tab: Tab; from: number | undefined }[];
  /** Private windows left out meanwhile. */
  windows: { id?: number; incognito: boolean }[];
  /** The browser did not answer in time: only a tab at this address stays in doubt. */
  late: boolean;
}

/** The records as stored, checked: anything else is left out. */
export function parseRecords(value: unknown): TitleTabRecord[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[]).filter((item): item is TitleTabRecord => {
    if (typeof item !== 'object' || item === null) return false;
    const { nodeId, url, windowId, tabId, inPrivate } = item as Record<string, unknown>;
    return (
      typeof nodeId === 'string' &&
      typeof url === 'string' &&
      Number.isSafeInteger(windowId) &&
      (tabId === undefined || Number.isSafeInteger(tabId)) &&
      (inPrivate === undefined || inPrivate === true)
    );
  });
}

export type TitleTabs = ReturnType<typeof createTitleTabs>;

export function createTitleTabs(
  bg: Pick<Background, 'state' | 'log' | 'timer'>,
  {
    records: stored,
    session,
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
  /** The ids of all of those so far: a read of the browser may still name one just closed. */
  const byPages = new Set<number>();
  const taken = new Set<number>();
  /** Those that went as their window closed, until their run asks. */
  const wentWithWindow = new Set<number>();
  const opening = new Set<Opening>();
  const records = new Set<TitleTabRecord>();
  /** The private windows opened for titles: theirs as a whole. */
  const windows = new Set<number>();
  /** Those of them the user opened a tab in. */
  const used = new Set<number>();
  /** Tabs being opened in them, until the browser says which ones they are. */
  const openingThere = new Set<Opening>();
  /** The tabs that came into them meanwhile: one of ours, or the user's. */
  const undecided = new Map<number, Tab>();
  /** Called at the next answer. */
  const waiting: (() => void)[] = [];
  /** How many loads each tab of ours started, for `pageArrived`. */
  const loads = new Map<number, number>();
  /** When the window's tab in front may have closed or left last, so that the browser chose another. */
  const closedAt = new Map<number, number>();
  /** Ours that came to the front, by window. */
  const inFront = new Map<number, number>();
  /** Tabs that came to the front, until it is decided whose they are. */
  const deciding = new Map<number, Promise<void>>();

  let writes: Promise<unknown> = Promise.resolve();
  /** Writes the records as they are when its turn comes; fails if they cannot be written. */
  function keep(): Promise<void> {
    const write = writes.then(() => {
      const all = [...records].map((record) => ({ ...record }));
      return Promise.all([
        stored.set(all.filter((record) => !record.inPrivate)),
        session?.set({ [PRIVATE_KEY]: all.filter((record) => record.inPrivate) }),
      ]);
    });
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
  /** A window the tree knows is the user's, also a private one: never the one being opened. */
  const windowInTree = (windowId: number) =>
    (state.sync as TreeSync | undefined)?.tree
      .childrenOf(ROOT_ID)
      .some((node) => node.type === 'window' && node.chromeWindowId === windowId) ?? false;

  type SeenTab = {
    id?: number;
    windowId: number;
    url?: string;
    active?: boolean;
    incognito?: boolean;
  };

  /** The tab being opened that this one may be. */
  function doubtOf(tab: SeenTab) {
    if (tab.id === undefined || taken.has(tab.id) || inTree(tab.id)) return undefined;
    return [...opening].find((one) => {
      const here = one.inPrivate
        ? tab.incognito === true && !windowInTree(tab.windowId)
        : one.windowId === tab.windowId;
      return here && (!one.late || (tab.url === one.url && !tab.active));
    });
  }

  /** The private window being opened that this window may be. */
  const windowDoubt = (window: { id?: number; incognito?: boolean }) =>
    window.incognito === true && window.id !== undefined && !windowInTree(window.id)
      ? [...opening].find((one) => one.inPrivate && !one.late)
      : undefined;

  /** Whether a tab is, or may be, one of these: not for the tree now. */
  function hides(tab: SeenTab): boolean {
    if (tab.id === undefined) return false;
    if (ours.has(tab.id) || windows.has(tab.windowId)) return true;
    const doubt = doubtOf(tab);
    doubt?.doubted.set(tab.id, tab.windowId);
    return doubt !== undefined;
  }

  /** Whether a window is, or may be, a private window opened for titles: not for the tree. */
  function hidesWindow(window: { id?: number; incognito?: boolean }): boolean {
    if (window.id === undefined) return false;
    if (windows.has(window.id)) return true;
    const doubt = windowDoubt(window);
    // Read again once it is known whose it is.
    if (doubt && !doubt.windows.some((one) => one.id === window.id)) {
      doubt.windows.push({ id: window.id, incognito: true });
    }
    return doubt !== undefined;
  }

  /** The browser's windows without these tabs, and without the private windows opened for titles. */
  function reader(read: WindowReader): WindowReader {
    const without = <W extends { id: number; incognito?: boolean; tabs: { id: number }[] }>(
      window: W,
    ): W => {
      const tabs = window.tabs.filter(
        (tab) => !hides({ ...tab, windowId: window.id, incognito: window.incognito }),
      );
      return tabs.length === window.tabs.length ? window : { ...window, tabs };
    };
    return {
      window: async (windowId) => {
        const window = await read.window(windowId);
        return window && !hidesWindow(window) ? without(window) : undefined;
      },
      allWindows: async () =>
        (await read.allWindows()).filter((window) => !hidesWindow(window)).map(without),
    };
  }

  function forget(tabId: number): void {
    const record = ours.get(tabId);
    ours.delete(tabId);
    popups.delete(tabId);
    loads.delete(tabId);
    if (record && records.delete(record)) keepLater();
  }

  /**
   * Whether a tab in a private window opened for titles is the user's: neither opened for a page
   * nor by one. A new tab page is, whatever it was opened from (Chrome names the tab in front for
   * Ctrl+T): no page can open it. While a tab is being opened there any other may be that one:
   * not by its address, which the browser writes in its own way and a page may change at once.
   */
  function usersOwn(tab: Tab): boolean {
    if (tab.id === undefined || ours.has(tab.id) || byPages.has(tab.id)) return false;
    const url = tab.pendingUrl || tab.url || '';
    if (isNewTabPage(url)) return true;
    const from = tab.openerTabId;
    if (from !== undefined && (ours.has(from) || byPages.has(from))) return false;
    return ![...openingThere].some(
      (one) =>
        one.windowId === tab.windowId &&
        (!one.late || url === '' || isBlankPage(url) || url === one.url),
    );
  }

  /**
   * Notes a new tab as the user's, in a private window of ours, or closes it as one a page the
   * user has not seen opened: nobody asked for it. False when it is neither, or not known yet.
   */
  function sorted(tab: Tab): boolean {
    if (tab.id === undefined) return false;
    // The run ends (`seenUsed`), and the tree gets the tab with the window (`release`).
    if (windows.has(tab.windowId) && usersOwn(tab)) {
      used.add(tab.windowId);
      return true;
    }
    const from = tab.openerTabId;
    if (from === undefined || !(ours.has(from) || byPages.has(from))) return false;
    ours.set(tab.id, undefined);
    popups.add(tab.id);
    byPages.add(tab.id);
    // Not even its id in the log for one in a private window.
    if (!tab.incognito && !windows.has(tab.windowId)) log('title-tab-popup', { tab: tab.id });
    void close(tab.id);
    return true;
  }

  /** The browser answered, or did not in time: whose the tabs are that came meanwhile. */
  function answered(): void {
    for (const [tabId, tab] of undecided) {
      if (ours.has(tabId) || sorted(tab)) undecided.delete(tabId);
    }
    for (const go of waiting.splice(0)) go();
  }

  /**
   * Whether the user has a tab of their own in a window: as its events said, or as the browser
   * says now, once it has named the tabs being opened there. Not known counts as yes.
   */
  async function usedByUser(windowId: number): Promise<boolean> {
    const isOpeningThere = () =>
      [...openingThere].some((one) => one.windowId === windowId && !one.late);
    while (!used.has(windowId) && isOpeningThere()) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    if (used.has(windowId)) return true;
    const tabs = await gone(browser.tabs.query({ windowId }));
    if (tabs && !tabs.some(usersOwn)) return false;
    if (windows.has(windowId)) used.add(windowId);
    return true;
  }

  /**
   * A private window opened for titles that the user has a tab in stays open and is an ordinary
   * private window from now on; ours in it are closed before (`closeAll`).
   */
  function release(windowId: number): void {
    used.delete(windowId);
    if (!windows.delete(windowId)) return;
    asUsual.windowCreated({ id: windowId, incognito: true });
    asUsual.read(windowId);
  }

  /** The answer is there: the tabs that were only in doubt are handled as usual. */
  function settle(one: Opening): void {
    if (openingThere.delete(one)) answered();
    if (!opening.delete(one)) return;
    const again = new Set<number>();
    for (const window of one.windows) {
      if (window.id === undefined || windows.has(window.id)) continue;
      asUsual.windowCreated(window);
      again.add(window.id);
    }
    for (const { tab, from } of one.created) {
      if (tab.id === undefined || ours.has(tab.id)) continue;
      asUsual.created(tab, from);
      // Its entry was not there yet when it came to the front.
      const { id: tabId, windowId } = tab;
      if (state.inFront.get(windowId) === tabId) asUsual.activated({ tabId, windowId });
    }
    // Left out of a read without an event of its own (moved here from another window, say).
    const told = new Set(one.created.map(({ tab }) => tab.id));
    for (const [id, windowId] of one.doubted) {
      if (!ours.has(id) && !told.has(id) && !windows.has(windowId)) again.add(windowId);
    }
    for (const windowId of again) asUsual.read(windowId);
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
    const inOurWindow = windows.has(windowId);
    const record: TitleTabRecord = {
      nodeId,
      url,
      windowId,
      ...(inOurWindow ? { inPrivate: true } : {}),
    };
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
    const one: Opening = {
      windowId,
      inPrivate: false,
      url,
      doubted: new Map(),
      created: [],
      windows: [],
      late: false,
    };
    // A private window of ours is hidden as a whole: only whose a tab there is can be in doubt.
    if (inOurWindow) openingThere.add(one);
    else opening.add(one);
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
        answered();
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

  /**
   * Opens a private window, minimized, with a muted tab at this address: Tab-Bat's as a whole
   * until it closes. Undefined when the browser refuses it or does not answer, or when it could
   * not be noted down first. Only where Tab-Bat may use private windows. Not in a task of the
   * queue.
   */
  async function openWindow(
    nodeId: NodeId,
    url: string,
  ): Promise<{ tabId: number; windowId: number } | undefined> {
    const record: TitleTabRecord = { nodeId, url, windowId: -1, inPrivate: true };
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
    const one: Opening = {
      windowId: -1,
      inPrivate: true,
      url,
      doubted: new Map(),
      created: [],
      windows: [],
      late: false,
    };
    opening.add(one);
    const properties = { incognito: true, state: 'minimized', url } as const;
    // Asked not to take the focus; a browser that does not know that refuses it. Tab-Bat's own,
    // so it is not moved to Tab-Bat's screen as a window opened from there (which shows it).
    const work = openingWindow(() =>
      browser.windows
        .create({ ...properties, focused: false })
        .catch(() => browser.windows.create(properties)),
    );
    /** Ours, with its tab, from the moment the browser names it. */
    const take = (window: Browser.windows.Window | undefined): number | undefined => {
      const tabId = window?.tabs?.[0]?.id;
      if (window?.id !== undefined) {
        windows.add(window.id);
        record.windowId = window.id;
        if (tabId !== undefined) {
          record.tabId = tabId;
          ours.set(tabId, record);
        }
        keepLater();
      }
      settle(one);
      return tabId;
    };
    work.catch(() => {
      settle(one);
      drop();
    });
    try {
      const made = await inTime(work, TITLE_TAB_CREATE_MS, {
        timer,
        late: (window) => {
          take(window);
          if (window?.id !== undefined) void removeWindow(window.id);
        },
      });
      if (!made.done) {
        log('title-window-timeout', { ms: TITLE_TAB_CREATE_MS });
        one.late = true;
        timer(() => {
          settle(one);
          drop();
        }, TITLE_TAB_LATE_MS);
        return undefined;
      }
      const tabId = take(made.value);
      const windowId = made.value?.id;
      if (windowId === undefined || tabId === undefined) {
        if (windowId !== undefined) await removeWindow(windowId);
        drop();
        return undefined;
      }
      await gone(browser.tabs.update(tabId, { muted: true }));
      return { tabId, windowId };
    } catch (error) {
      // ignore: refused (private windows switched off by a policy, say): said by the run.
      log('title-window-refused', { kind: errorKind(error) });
      return undefined;
    }
  }

  /** Closes a private window opened for titles, with all its tabs. */
  async function removeWindow(windowId: number): Promise<void> {
    if (!windows.has(windowId)) return;
    for (const [tabId, record] of ours) {
      if (record?.windowId === windowId) wentWithWindow.delete(tabId);
    }
    await gone(browser.windows.remove(windowId));
  }

  /**
   * Sends a tab of ours to the page of another entry: it keeps being ours. False when the
   * browser refuses it, or when it could not be noted down first.
   */
  async function navigate(tabId: number, nodeId: NodeId, url: string): Promise<boolean> {
    const record = ours.get(tabId);
    if (!record || popups.has(tabId)) return false;
    record.nodeId = nodeId;
    record.url = url;
    try {
      await keep();
    } catch (error) {
      log('title-record-error', { kind: errorKind(error) });
      return false;
    }
    if (!ours.has(tabId)) return false;
    return (await gone(browser.tabs.update(tabId, { url }))) !== undefined;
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
    if (!windows.has(tab.windowId)) byPages.delete(tab.id);
    // Not even its id in the log for one in a private window.
    if (!tab.incognito && !windows.has(tab.windowId)) log('title-tab-taken', { tab: tab.id });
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
      // In front, and its event not here yet: decided as by the event (not in a window of ours).
      if (tab?.active && !windows.has(tab.windowId)) await decide(tabId, tab.windowId);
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
    hidesWindow,
    reader,
    open,
    openWindow,
    removeWindow,
    usersOwn,
    usedByUser,
    release,
    navigate,
    close,
    stateOf,
    at,

    /** How many loads a tab of ours started so far (`pageArrived`). */
    loads: (tabId: number): number => loads.get(tabId) ?? 0,

    /** Whether a private window opened for titles is open. */
    hasWindow: (windowId: number): boolean => windows.has(windowId),

    /** Whether the user opened a tab in one, as far as the events said. */
    seenUsed: (windowId: number): boolean => used.has(windowId),

    /** Whether a tab of ours is in this window: it closes only once they are gone. */
    inWindow: (windowId: number): boolean =>
      [...ours.values()].some((record) => record?.windowId === windowId),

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
      const before = [
        // ignore: not readable: what was left behind comes into the tree as a tab.
        ...parseRecords(await stored.get().catch(() => [])),
        ...parseRecords(
          // ignore: not readable: what was left behind comes into the tree's private windows.
          (await session?.get(PRIVATE_KEY).catch(() => undefined))?.[PRIVATE_KEY],
        ).filter((record) => record.inPrivate),
      ];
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
      const privateIds = new Set(tabs.value.flatMap((tab) => (tab.incognito ? [tab.id] : [])));
      // Nothing of a private window in the log, not even its tabs' ids.
      log('title-tabs-left', {
        records: before.length,
        tabs: left.filter((id) => !privateIds.has(id)),
      });
      const leftWindows = new Set<number>();
      // Each keeps a record until it is gone: a stop before that tries again.
      for (const tab of tabs.value) {
        if (tab.id === undefined || !left.includes(tab.id)) continue;
        const url = tab.url || tab.pendingUrl || '';
        const nodeId = (before.find((record) => record.url === url) ?? before[0]!).nodeId;
        const record: TitleTabRecord = { nodeId, url, windowId: tab.windowId, tabId: tab.id };
        records.add(record);
        ours.set(tab.id, record);
        if (tab.incognito) {
          // Its private window is Tab-Bat's: hidden as a whole.
          record.inPrivate = true;
          windows.add(tab.windowId);
          leftWindows.add(tab.windowId);
        } else void close(tab.id);
      }
      for (const windowId of leftWindows) {
        const inside = tabs.value.filter((tab) => tab.windowId === windowId);
        // Closed with all its tabs, or, with one of the user's, only ours in it.
        if (!inside.some(usersOwn)) void removeWindow(windowId);
        else {
          const own = inside.flatMap(({ id }) => (id !== undefined && ours.has(id) ? [id] : []));
          void Promise.all(own.map(close)).then(() => release(windowId));
        }
      }
      keepLater();
      return same;
    },

    // --- The browser's events: true when the event is not for the tree ----------------------

    created(tab: Tab, from: number | undefined): boolean {
      if (tab.id === undefined) return false;
      if (ours.has(tab.id)) return true;
      if (sorted(tab)) return true;
      // Anything else in a private window of ours: decided once the browser has named the tabs
      // being opened there.
      if (windows.has(tab.windowId)) {
        undecided.set(tab.id, tab);
        return true;
      }
      const doubt = doubtOf({ ...tab, url: tab.url || tab.pendingUrl });
      if (!doubt) return false;
      doubt.doubted.set(tab.id, tab.windowId);
      doubt.created.push({ tab, from });
      return true;
    },

    updated(tabId: number, change: Browser.tabs.OnUpdatedInfo, tab: Tab): boolean {
      if (!ours.has(tabId)) return windows.has(tab.windowId);
      if (change.status === 'loading') loads.set(tabId, (loads.get(tabId) ?? 0) + 1);
      // Nothing in a private window of ours is the user's.
      if (windows.has(tab.windowId)) return true;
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
      undecided.delete(tabId);
      // Left out while a tab was being opened: gone now, so nothing to hand on afterwards.
      for (const one of opening) {
        one.doubted.delete(tabId);
        one.created = one.created.filter(({ tab }) => tab.id !== tabId);
      }
      if (windows.has(windowId) && !ours.has(tabId)) return true;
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

    moved: (tabId: number, windowId?: number): boolean =>
      ours.has(tabId) || (windowId !== undefined && windows.has(windowId)),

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
      // In a private window of ours the browser picks among ours: nothing to decide.
      if (windows.has(windowId)) return true;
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

    /** True when the window was a private window opened for titles, or in doubt as one. */
    windowCreated(window: { id?: number; incognito: boolean }): boolean {
      if (window.id === undefined) return false;
      if (windows.has(window.id)) return true;
      const doubt = windowDoubt(window);
      if (!doubt) return false;
      const known = doubt.windows.findIndex((one) => one.id === window.id);
      if (known >= 0) doubt.windows.splice(known, 1, window);
      else doubt.windows.push(window);
      return true;
    },

    /** True when the window gets no focus in the tree: a private window opened for titles. */
    focused: (windowId: number): boolean => windows.has(windowId),

    /** True when the window was a private window opened for titles, or in doubt as one. */
    windowRemoved(windowId: number): boolean {
      closedAt.delete(windowId);
      inFront.delete(windowId);
      let doubted = false;
      for (const one of opening) {
        const at = one.windows.findIndex((window) => window.id === windowId);
        if (at < 0) continue;
        one.windows.splice(at, 1);
        doubted = true;
      }
      used.delete(windowId);
      return windows.delete(windowId) || doubted;
    },
  };
}
