import { browser, type Browser } from 'wxt/browser';
import type { ImportOptions } from './import/own-pages';
import { boundsIfVisible, type WindowBounds } from './screen';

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

/** Calls back with the id of the tree window whenever it changes. */
export function watchTreeWindowId(callback: (id: number | null) => void): () => void {
  return treeWindowId.watch(callback);
}

/** Browser id of the open tree window, or null. */
export function getTreeWindowId(): Promise<number | null> {
  return treeWindowId.getValue();
}

/**
 * Brings the tree window to the front, or opens it if it is not open yet.
 * There is at most one tree window.
 */
export async function showTreeWindow(): Promise<number> {
  // Asked for now, so a window the browser restores is welcome after all.
  stopClosingRestored?.();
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
  return created.id;
}

/** How long after the browser start restored tree windows are still closed. */
const RESTORE_WATCH_MS = 15_000;

let stopClosingRestored: (() => void) | undefined;

/**
 * Closes tree windows that the browser brought back from the last session, for when the
 * tree should not open on start. The browser may still be restoring windows, so tree
 * pages that show up shortly after are closed as well, unless `showTreeWindow` is called.
 */
export async function closeRestoredTreeWindows(watchMs = RESTORE_WATCH_MS): Promise<void> {
  const closeIfTree = (tab: Browser.tabs.Tab) => {
    if (tab.id !== undefined && isTreePageUrl(tab.url || tab.pendingUrl)) {
      // ignore: the tab is gone already.
      void browser.tabs.remove(tab.id).catch(() => undefined);
    }
  };
  const onUpdated = (_tabId: number, _change: unknown, tab: Browser.tabs.Tab) => closeIfTree(tab);
  browser.tabs.onCreated.addListener(closeIfTree);
  browser.tabs.onUpdated.addListener(onUpdated);
  const timer = setTimeout(() => stopClosingRestored?.(), watchMs);
  stopClosingRestored = () => {
    clearTimeout(timer);
    browser.tabs.onCreated.removeListener(closeIfTree);
    browser.tabs.onUpdated.removeListener(onUpdated);
    stopClosingRestored = undefined;
  };
  for (const tab of await browser.tabs.query({})) closeIfTree(tab);
}

/** Forgets the tree window once it has been closed. */
export async function handleWindowRemoved(windowId: number): Promise<void> {
  if ((await treeWindowId.getValue()) === windowId) {
    await treeWindowId.setValue(null);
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

/**
 * Finds the open tree window. Besides the one this session opened, that can be one
 * the browser restored on start.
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
  const restored = tabs.find((tab) => isTreePageUrl(tab.url || tab.pendingUrl));
  if (restored === undefined) return undefined;
  await treeWindowId.setValue(restored.windowId);
  return restored.windowId;
}
