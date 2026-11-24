/**
 * Reading the browser's windows for the tree, and small helpers around the browser's calls
 * (out of the tracker).
 */
import { browser, type Browser } from 'wxt/browser';
import { isFirefox } from '../platform';
import type { BrowserGroup, BrowserWindow } from '../tree/sync';
import type { SectionColor } from '../tree/types';
import { getTreeWindowId } from '../tree-window';
import { toBrowserWindow } from './browser-read';
import type { WindowReader } from './context';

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
    return undefined;
  }
}

/** Closing something that is already gone is not an error. */
export async function ignoreGone(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch {
    // Already closed.
  }
}

/**
 * Whether an address can open in a private window: web pages; local files only in
 * Chrome (Firefox refuses them from extensions).
 */
export function canOpenPrivately(url: string, firefox = isFirefox): boolean {
  if (/^https?:/i.test(url)) return true;
  return /^file:/i.test(url) && !firefox;
}

/** The browser's windows as the tree sees them. */
export const browserWindows: WindowReader = { window: readWindow, allWindows: readAllWindows };
