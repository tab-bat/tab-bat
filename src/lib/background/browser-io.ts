/**
 * Reading the browser's windows for the tree, and small helpers around the browser's calls
 * (out of the tracker).
 */
import { browser, type Browser } from 'wxt/browser';
import { isFirefox } from '../platform';
import { isNewTabPage } from '../tree/new-tab';
import { isWebUrl, openableUrl } from '../tree/openable';
import type { BrowserGroup, BrowserWindow } from '../tree/sync';
import type { SectionColor } from '../tree/types';
import type { ToViewMessage } from '../messages';
import { getTreeWindowId } from '../tree-window';
import { toBrowserWindow } from './browser-read';
import type { WindowReader } from './context';
import { inTime, realTimer } from './time-limit';

// Plain strings instead of the WindowType enum, which Firefox does not provide at runtime.
const TRACKED_WINDOW_TYPES = ['normal', 'popup'] as Browser.windows.WindowType[];

/** All tracked windows with their tabs (not the tree window). */
export async function readAllWindows(): Promise<BrowserWindow[]> {
  const treeWindowId = await getTreeWindowId();
  const windows = await browser.windows.getAll({
    populate: true,
    windowTypes: TRACKED_WINDOW_TYPES,
  });
  const groups = await readGroups();
  return windows.flatMap((window) => {
    // Private windows are in the tree, in the private list (never stored).
    const converted = toBrowserWindow(window, groups);
    return converted && converted.id !== treeWindowId ? [converted] : [];
  });
}

/** The browser's tab groups, of one window or of all; undefined where there are none. */
export async function readGroups(windowId?: number): Promise<BrowserGroup[] | undefined> {
  if (!browser.tabGroups) return undefined;
  try {
    const groups = await browser.tabGroups.query(windowId === undefined ? {} : { windowId });
    return groups.map((g) => ({
      id: g.id,
      windowId: g.windowId,
      title: g.title || undefined,
      color: g.color as SectionColor,
      collapsed: g.collapsed,
    }));
  } catch {
    // ignore: unknown groups: the tree keeps its links to them as they are (`reconcile`).
    return undefined;
  }
}

/** Reads one window with its tabs, or undefined if it is gone or not tracked. */
export async function readWindow(windowId: number): Promise<BrowserWindow | undefined> {
  if (windowId === (await getTreeWindowId())) return undefined;
  try {
    const window = await browser.windows.get(windowId, { populate: true });
    if (!window.type || !TRACKED_WINDOW_TYPES.includes(window.type as Browser.windows.WindowType)) {
      return undefined;
    }
    return toBrowserWindow(window, await readGroups(windowId));
  } catch {
    // ignore: gone (or not readable): the callers take it as a window no longer there.
    return undefined;
  }
}

/**
 * Answers a view. The view may be gone by then (closed, or its page reloaded while the step
 * waited or ran): posting to it throws, and what is told to nobody must not stop the step, which
 * would stay half done and without its undo.
 */
export function tellView(
  port: { postMessage(message: ToViewMessage): void },
  message: ToViewMessage,
): void {
  try {
    port.postMessage(message);
  } catch {
    // ignore: the view is gone; it gets everything anew when it connects again.
  }
}

/** Closing something that is already gone is not an error (`gone`, without its value). */
export async function ignoreGone(promise: Promise<unknown>): Promise<void> {
  await gone(promise);
}

/** How long closing a window or tab is waited for (`closeWindows`, `closeTabs`). */
export const CLOSE_WAIT_MS = 2000;

/**
 * Closes browser windows. A page in one can ask before it is left, and the window then stays
 * open as long as the user does not answer, or for good. Firefox gives no answer to the call
 * until then, so it is waited for only `CLOSE_WAIT_MS`: in the background's queue, everything
 * else would wait for it (events, messages, saving). One that is gone already is no error.
 */
export async function closeWindows(windowIds: readonly number[]): Promise<void> {
  await notForever(windowIds.map((id) => browser.windows.remove(id)));
}

/** Closes browser tabs, as `closeWindows`: here Chrome is the one that gives no answer. */
export async function closeTabs(tabs: number | readonly number[]): Promise<void> {
  if (typeof tabs === 'number') return notForever([browser.tabs.remove(tabs)]);
  if (tabs.length > 0) await notForever([browser.tabs.remove([...tabs])]);
}

async function notForever(closes: readonly Promise<unknown>[]): Promise<void> {
  const all = Promise.all(closes.map((close) => ignoreGone(close)));
  await inTime(all, CLOSE_WAIT_MS, { timer: realTimer, late: () => undefined });
}

/**
 * Gives a window the focus, also a minimized one: most systems open it with the focus; where
 * the browser leaves it minimized, it is opened first. Not asked for beforehand, as "normal"
 * could take a maximized window its size.
 */
export async function focusWindow(windowId: number): Promise<void> {
  const window = await browser.windows.update(windowId, { focused: true });
  if (window?.state !== 'minimized') return;
  await browser.windows.update(windowId, { state: 'normal' });
  await browser.windows.update(windowId, { focused: true });
}

/**
 * Brings a window the user came from to the front again. One minimized meanwhile stays so, as
 * the focus would open it; one that is gone is left.
 */
export async function bringBack(windowId: number): Promise<void> {
  const window = await gone(browser.windows.get(windowId));
  if (!window || window.state === 'minimized') return;
  await ignoreGone(browser.windows.update(windowId, { focused: true }));
}

/**
 * A call on a tab or window that may be gone meanwhile (closed by the user, or by the browser
 * as it quits): what it gives, or undefined if the browser refuses it. Closing, moving or
 * changing something that is already gone is not an error; nothing is to be done for it, and
 * nothing is concluded from it. The one reason a failed browser call needs no comment.
 */
export async function gone<T>(promise: Promise<T>): Promise<T | undefined> {
  try {
    return await promise;
  } catch {
    // ignore: the tab or window is gone; there is nothing left to do for it.
    return undefined;
  }
}

/**
 * Opens an empty normal window if closing these would close the last normal one. With that the
 * browser would quit, and at its next start could bring back the windows closed last: those of
 * a private list that is gone or not loaded would be new windows then, in a normal list.
 */
export async function keepOneOpen(closing: readonly number[]): Promise<void> {
  const windows = await browser.windows.getAll();
  const normal = windows.filter((window) => window.type === 'normal' && !window.incognito);
  const stays = (id: number | undefined) => id === undefined || !closing.includes(id);
  if (normal.length === 0 || normal.some((window) => stays(window.id))) return;
  await browser.windows.create({});
}

/**
 * Firefox: whether the user has allowed opening tabs in containers (the permission `cookies`,
 * which Firefox asks for to pass a container). Chrome has no containers and never holds it.
 */
export async function containersAllowed(): Promise<boolean> {
  return (
    browser.permissions
      .contains({ permissions: ['cookies'] })
      // ignore: unknown counts as not allowed: the tab opens without its container.
      .catch(() => false)
  );
}

/**
 * Whether an address can open in a private window: web pages; local files only in
 * Chrome (Firefox refuses them from extensions).
 */
export function canOpenPrivately(url: string, firefox = isFirefox): boolean {
  return isWebUrl(url, { file: !firefox });
}

/**
 * How a saved tab opens: at its own address, as the placeholder page, or not at all (it
 * stays saved). A private window never gets the placeholder page: it is a page of Tab-Bat,
 * which a browser may refuse to load in a private window and open in a normal one instead,
 * with the address and title of the private tab in it. So only what can open privately opens
 * there.
 */
export function tabOpening(
  url: string,
  {
    privateWindow,
    ownOrigin,
    firefox = isFirefox,
  }: { privateWindow: boolean; ownOrigin: string; firefox?: boolean },
): 'address' | 'placeholder' | 'stay-saved' {
  if (isNewTabPage(url)) return 'address';
  if (privateWindow) return canOpenPrivately(url, firefox) ? 'address' : 'stay-saved';
  return openableUrl(url, ownOrigin) ? 'address' : 'placeholder';
}

/** The browser's windows as the tree sees them. */
export const browserWindows: WindowReader = { window: readWindow, allWindows: readAllWindows };
