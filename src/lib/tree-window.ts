import { browser, type Browser } from 'wxt/browser';
import { isRecord } from './guards';
import type { ImportOptions } from './import/own-pages';
import { boundsIfVisible, type WindowBounds } from './screen';
import { isBlankPage, isNewTabPage } from './tree/new-tab';

/** Path of the tree view page inside the extension. */
export const TREE_PAGE_PATH = '/tree.html';

/** The quick list as a popup at the toolbar button, and its keyboard shortcut. */
export const QUICK_LIST_PAGE = '/quicklist.html';
export const QUICK_LIST_COMMAND = 'quick-list';

/** The other keyboard shortcuts of the whole browser; names as in the manifest. */
export const COMMANDS = {
  openTree: 'open-tree',
  saveCloseAll: 'save-close-all',
  saveCloseQuit: 'save-close-quit',
  saveCloseWindow: 'save-close-window',
  saveCloseTab: 'save-close-tab',
  saveCloseOthers: 'save-close-others',
  closePrivate: 'close-private',
  adoptPrivate: 'adopt-private',
  sidePanel: 'side-panel',
  newTabOther: 'new-tab-other',
} as const;

const DEFAULT_SIZE = { width: 480, height: 800 };

const treeWindowId = storage.defineItem<number | null>('session:treeWindowId', {
  fallback: null,
});

const treeWindowBounds = storage.defineItem<WindowBounds | null>('local:treeWindowBounds', {
  fallback: null,
});

/** The browser's ids of the tree window and its tab, kept past a reload of the extension. */
export interface RememberedTreeWindow {
  windowId: number;
  tabId: number;
}

/**
 * The tree window's ids, on this device only (not synced, not in the settings files): Chrome
 * keeps the window on an update and empties the session's storage, so this is how the start
 * finds it again (`reuseLeftoverTreeWindow`).
 */
const lastTreeWindow = storage.defineItem<RememberedTreeWindow | null>('local:lastTreeWindow', {
  fallback: null,
});

/** Set before an update or reload, so that the tree window comes back if it was open. */
const reopenTreeWindow = storage.defineItem<boolean>('local:reopenTreeWindowAfterUpdate', {
  fallback: false,
});

/** What an import is told of this extension: the address of its tree page, which it leaves out. */
export function importOptions(): ImportOptions {
  return { ownTreePage: browser.runtime.getURL(TREE_PAGE_PATH) };
}

export function isTreePageUrl(url: string | undefined): boolean {
  return !!url && url.startsWith(browser.runtime.getURL(TREE_PAGE_PATH));
}

/**
 * Whether an address is the quick list's page: in a tab only as Tab-Bat's small window for a
 * link from the browser's menu, which is no window of the tree.
 */
export function isQuickListUrl(url: string | undefined): boolean {
  return !!url && url.startsWith(browser.runtime.getURL(QUICK_LIST_PAGE));
}

/**
 * The tab of Tab-Bat's small window for what waits under `token`, by the sender of its port;
 * undefined for any other view, which is not closed with the answer.
 */
export function smallWindowTab(
  sender: { url?: string; tab?: { id?: number } } | undefined,
  token: string,
): number | undefined {
  const { url, tab } = sender ?? {};
  if (!url || !isQuickListUrl(url)) return undefined;
  return new URL(url).searchParams.get('link') === token ? tab?.id : undefined;
}

/** Calls back with the id of the tree window whenever it changes. */
export function watchTreeWindowId(callback: (id: number | null) => void): () => void {
  return treeWindowId.watch(callback);
}

/** Browser id of the open tree window, or null. */
export function getTreeWindowId(): Promise<number | null> {
  return treeWindowId.getValue();
}

/**
 * Steps on the tree window, one after the other: two callers at the same moment (the start
 * and a click on the toolbar button) would each find no window and open one.
 */
let treeWindowSteps: Promise<unknown> = Promise.resolve();

/**
 * Whether the tree window was asked for in this run of the worker (by a click, a key, the
 * start): the start then closes no restored tree window, also when the click came before the
 * closing began.
 */
let askedForThisRun = false;

export function treeWindowAskedFor(): boolean {
  return askedForThisRun;
}

function oneAtATime<T>(step: () => Promise<T>): Promise<T> {
  const run = treeWindowSteps.then(step);
  // ignore: a step that failed tells its own caller; the next one runs all the same.
  treeWindowSteps = run.catch(() => undefined);
  return run;
}

/**
 * Brings the tree window to the front, or opens it if it is not open yet.
 * There is at most one tree window.
 */
export function showTreeWindow(): Promise<number> {
  // Asked for now, so a window the browser restores is welcome after all.
  askedForThisRun = true;
  stopClosingRestored?.();
  return oneAtATime(async () => {
    const existingId = await findTreeWindow();
    if (existingId !== undefined) {
      await browser.windows.update(existingId, { focused: true });
      return existingId;
    }

    const created = await browser.windows.create({
      url: browser.runtime.getURL(TREE_PAGE_PATH),
      type: 'popup',
      ...((await boundsIfVisible(await treeWindowBounds.getValue())) ?? DEFAULT_SIZE),
    });
    if (created?.id === undefined) {
      throw new Error('Could not open the Tab-Bat window');
    }
    await treeWindowId.setValue(created.id);
    await rememberTreeWindow(created.id, created.tabs?.[0]?.id);
    return created.id;
  });
}

/**
 * Remembers the tree window's ids past a reload. Without the tab's id (a browser that did not
 * hand it back), the window's tree page is looked up.
 */
async function rememberTreeWindow(windowId: number, tabId: number | undefined): Promise<void> {
  const id =
    tabId ??
    (await browser.tabs.query({ windowId })).find((tab) => isTreePageUrl(tab.url || tab.pendingUrl))
      ?.id;
  if (id === undefined) return;
  await lastTreeWindow.setValue({ windowId, tabId: id });
}

/** The remembered ids as stored, also by an older version: two ids, or nothing. */
function isRememberedTreeWindow(value: unknown): value is RememberedTreeWindow {
  const isId = (id: unknown) => Number.isSafeInteger(id) && (id as number) >= 0;
  return isRecord(value) && isId(value.windowId) && isId(value.tabId);
}

/**
 * Whether a browser window is the tree window left behind by an update or reload of the
 * extension: Chrome closes only the extension's page and keeps the window, with the same ids,
 * its one tab on the new tab page. The window and tab ids as remembered, a popup, never a
 * private window, and not at a browser start (the browser hands out small ids anew then).
 * A wrong match could only turn an empty new tab page into the tree.
 */
export function isLeftoverTreeWindow(
  window:
    | {
        id?: number;
        type?: string;
        incognito: boolean;
        tabs?: { id?: number; url?: string; pendingUrl?: string }[];
      }
    | undefined,
  remembered: unknown,
  browserStarted: boolean,
): boolean {
  if (browserStarted || window === undefined || !isRememberedTreeWindow(remembered)) return false;
  if (window.id !== remembered.windowId || window.type !== 'popup') return false;
  if (window.incognito) return false;
  const [tab, ...others] = window.tabs ?? [];
  if (tab === undefined || others.length > 0 || tab.id !== remembered.tabId) return false;
  return isNewTabPage(tab.url || tab.pendingUrl);
}

/**
 * After an update or reload of the extension: takes the tree window the browser kept
 * (`isLeftoverTreeWindow`) and shows the tree in it again, instead of opening a second one.
 * Never closes a window. Whether this run began with a browser start is asked after the
 * readings: the start events come first thing in a worker's run. True if it took one.
 */
export function reuseLeftoverTreeWindow(browserStarted: () => boolean): Promise<boolean> {
  return oneAtATime(async () => {
    try {
      // A tree window opened meanwhile (a click right after the update) stays the only one.
      const known = await treeWindowId.getValue();
      if (known !== null && (await windowExists(known))) return false;
      const remembered = await lastTreeWindow.getValue();
      if (!isRememberedTreeWindow(remembered)) return false;
      const window = await browser.windows
        .get(remembered.windowId, { populate: true })
        // ignore: gone: nothing left behind to take; the start goes on as without.
        .catch(() => undefined);
      if (browserStarted()) {
        // Ids of the last browser session, which the browser hands out anew: forgotten.
        await lastTreeWindow.setValue(null);
        return false;
      }
      if (!isLeftoverTreeWindow(window, remembered, false)) return false;
      await browser.tabs.update(remembered.tabId, { url: browser.runtime.getURL(TREE_PAGE_PATH) });
      await treeWindowId.setValue(remembered.windowId);
      return true;
    } catch {
      // ignore: not readable, or the tab went meanwhile: the start goes on as without one.
      return false;
    }
  });
}

/** Whether a browser window is still there. */
async function windowExists(windowId: number): Promise<boolean> {
  return browser.windows.get(windowId).then(
    (window) => window !== undefined,
    // ignore: gone.
    () => false,
  );
}

/** Before an update or reload of the extension: notes whether the tree window is open. */
export async function markTreeWindowForUpdate(): Promise<void> {
  await reopenTreeWindow.setValue((await getTreeWindowId()) !== null);
}

/** Reads the mark set before an update, and clears it. */
export async function takeReopenMark(): Promise<boolean> {
  const reopen = await reopenTreeWindow.getValue();
  if (reopen) await reopenTreeWindow.setValue(false);
  return reopen;
}

export interface TreeWindowStartDeps {
  /** Reads the mark `markTreeWindowForUpdate` set, and clears it (`takeReopenMark`). */
  takeReopenMark(): Promise<boolean>;
  /** Takes the tree window an update left behind (`reuseLeftoverTreeWindow`). */
  reuseLeftover(): Promise<boolean>;
  /** The setting "Open at start". */
  autostart(): Promise<boolean>;
  /** `treeShownInTab`. */
  shownInTab(): Promise<boolean>;
  /** `showTreeWindow`. */
  show(): Promise<unknown>;
  /** `closeRestoredTreeWindows`. */
  closeRestored(): Promise<void>;
  /** Whether this run began with a browser start (`browserStarted`), asked late. */
  browserStarted(): boolean;
  /** Whether the tree window was asked for in this run (`treeWindowAskedFor`). */
  askedFor(): boolean;
}

/**
 * The one decision about the tree window when a worker's run begins with an empty session
 * (a browser start, an install, an update, a reload): the window an update left behind is
 * taken first; else the tree window opens if it was open before the update, or if "Open at
 * start" is on and no tab shows the tree already (someone who keeps it as a pinned tab wants no
 * second one at every start); else tree windows the browser restored are closed, unless the tree window
 * was asked for meanwhile. One opener, so that nothing opens twice, and the leftover is taken
 * before the closing could close its tab. The taking back is queued first thing, so that a
 * click meanwhile comes after it (or it sees the click's window). The mark is cleared in
 * every case: it holds for the next start only, and not at a browser start (the browser
 * closed between the mark and the reload).
 */
export async function startTreeWindow(
  deps: TreeWindowStartDeps,
): Promise<'reused' | 'opened' | 'in a tab' | 'asked' | 'closed'> {
  // ignore: not taken back: the start goes on as without a window left behind.
  const reused = deps.reuseLeftover().catch(() => false);
  // ignore: a mark not readable counts as none: the setting decides.
  const reopen = await deps.takeReopenMark().catch(() => false);
  if (await reused) return 'reused';
  if (reopen && !deps.browserStarted()) {
    await deps.show();
    return 'opened';
  }
  if (await deps.autostart()) {
    // ignore: not readable counts as not shown: the window opens as set.
    if (await deps.shownInTab().catch(() => false)) return 'in a tab';
    await deps.show();
    return 'opened';
  }
  if (deps.askedFor()) return 'asked';
  await deps.closeRestored();
  return 'closed';
}

/** How long after the browser start restored tree windows are still closed. */
const RESTORE_WATCH_MS = 15_000;

let stopClosingRestored: (() => void) | undefined;

/**
 * Closes tree windows (`isTreeWindow`) that the browser brought back from the last session, for
 * when the tree should not open on start; the page as a tab of any other window is the user's.
 * The browser may still be restoring windows, so tree windows that show up shortly after are closed as well, unless `showTreeWindow` is called.
 */
export async function closeRestoredTreeWindows(watchMs = RESTORE_WATCH_MS): Promise<void> {
  let stopped = false;
  const closeIfTree = async (tab: Browser.tabs.Tab) => {
    if (stopped || tab.id === undefined || !isTreePageUrl(tab.url || tab.pendingUrl)) return;
    const window = await windowOfTab(tab);
    if (stopped || window === undefined || !isTreeWindow(window)) return;
    // ignore: the tab is gone already.
    await browser.tabs.remove(tab.id).catch(() => undefined);
  };
  const onCreated = (tab: Browser.tabs.Tab) => void closeIfTree(tab);
  const onUpdated = (_tabId: number, _change: unknown, tab: Browser.tabs.Tab) =>
    void closeIfTree(tab);
  browser.tabs.onCreated.addListener(onCreated);
  browser.tabs.onUpdated.addListener(onUpdated);
  const timer = setTimeout(() => stopClosingRestored?.(), watchMs);
  stopClosingRestored = () => {
    stopped = true;
    clearTimeout(timer);
    browser.tabs.onCreated.removeListener(onCreated);
    browser.tabs.onUpdated.removeListener(onUpdated);
    stopClosingRestored = undefined;
  };
  await Promise.all((await browser.tabs.query({})).map(closeIfTree));
}

/** Forgets the tree window once it has been closed. */
export async function handleWindowRemoved(windowId: number): Promise<void> {
  if ((await treeWindowId.getValue()) === windowId) {
    await treeWindowId.setValue(null);
  }
  const remembered = await lastTreeWindow.getValue();
  if (isRecord(remembered) && remembered.windowId === windowId) {
    await lastTreeWindow.setValue(null);
  }
}

/** Remembers where the tree window is, so that it opens there next time. */
export async function handleBoundsChanged(windowId: number): Promise<void> {
  if ((await treeWindowId.getValue()) !== windowId) return;
  const window = await browser.windows.get(windowId);
  if (window.state !== 'normal') return;
  const { left, top, width, height } = window;
  if (left === undefined || top === undefined || width === undefined || height === undefined) {
    return;
  }
  await treeWindowBounds.setValue({ left, top, width, height });
}

/** A browser window as far as the checks below look at it. */
interface WindowLook {
  type?: string;
  incognito: boolean;
  tabs?: { url?: string; pendingUrl?: string }[];
}

/**
 * Whether a window found with Tab-Bat's page in it is the tree window: a popup window with
 * nothing but this page, and not private. In any other window (opened from a bookmark, restored
 * with the session, dragged there) the page is a view like the side panel: the tree window is no
 * window of the tree, so taking that one for it would drop its other tabs out of the tree.
 */
export function isTreeWindow(window: WindowLook): boolean {
  if (window.type !== 'popup' || window.incognito) return false;
  const [tab, ...others] = window.tabs ?? [];
  return tab !== undefined && others.length === 0 && isTreePageUrl(tab.url || tab.pendingUrl);
}

/**
 * Whether a window holds nothing but Tab-Bat's page, or a tab that shows none yet (Firefox shows
 * a blank tab first): only then may its entry go because it is the tree window. Not readable:
 * no, as nothing is known of its tabs.
 */
export async function holdsOnlyTreePage(windowId: number): Promise<boolean> {
  try {
    const { tabs = [] } = await browser.windows.get(windowId, { populate: true });
    return tabs.every((tab) => {
      const url = tab.url || tab.pendingUrl || '';
      return isTreePageUrl(url) || isBlankPage(url);
    });
  } catch {
    // ignore: gone or not readable: its entry stays until its close is told.
    return false;
  }
}

/** The window a tab is in with its tabs, or undefined if it closed in the meantime. */
function windowOfTab({ windowId }: Browser.tabs.Tab): Promise<Browser.windows.Window | undefined> {
  return (
    browser.windows
      .get(windowId, { populate: true })
      // ignore: closed in the meantime: nothing to look at.
      .catch(() => undefined)
  );
}

/** Whether a tab of a window that is not private shows the tree, other than the tree window. */
export async function treeShownInTab(): Promise<boolean> {
  for (const tab of await browser.tabs.query({})) {
    if (!isTreePageUrl(tab.url || tab.pendingUrl)) continue;
    const window = await windowOfTab(tab);
    if (window && !window.incognito && !isTreeWindow(window)) return true;
  }
  return false;
}

/**
 * Finds the open tree window. Besides the one this session opened, that can be one
 * the browser restored on start (`isTreeWindow`).
 */
async function findTreeWindow(): Promise<number | undefined> {
  const storedId = await treeWindowId.getValue();
  if (storedId !== null) {
    try {
      await browser.windows.get(storedId);
      return storedId;
    } catch {
      // ignore: closed in the meantime: looked for below.
    }
  }
  const tabs = await browser.tabs.query({});
  for (const tab of tabs) {
    if (!isTreePageUrl(tab.url || tab.pendingUrl)) continue;
    const window = await windowOfTab(tab);
    if (window === undefined || !isTreeWindow(window)) continue;
    await treeWindowId.setValue(tab.windowId);
    await rememberTreeWindow(tab.windowId, tab.id);
    return tab.windowId;
  }
  return undefined;
}
