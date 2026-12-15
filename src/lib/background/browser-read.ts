/**
 * Windows and tabs of the browser as the tree sees them (out of the tracker, tested
 * on their own): Tab-Bat's own pages left out, placeholders as the tab they stand for.
 */
import { containerOf } from '../tree/container';
import type { Browser } from 'wxt/browser';
import { placeholderTarget } from '../placeholder';
import type { BrowserGroup, BrowserTab, BrowserWindow } from '../tree/sync';
import { isQuickListUrl, isTreePageUrl } from '../tree-window';

export function toBrowserWindow(
  window: Browser.windows.Window,
  groups?: (BrowserGroup & { windowId?: number })[],
): BrowserWindow | undefined {
  if (window.id === undefined) return undefined;
  const tabs = (window.tabs ?? []).flatMap((tab) => {
    const converted = toBrowserTab(tab);
    return converted ? [converted] : [];
  });
  const { left, top, width, height } = window;
  const bounds =
    left !== undefined && top !== undefined && width !== undefined && height !== undefined
      ? { left, top, width, height }
      : undefined;
  return {
    id: window.id,
    tabs,
    state: window.state as BrowserWindow['state'],
    bounds,
    ...(window.incognito ? { incognito: true } : {}),
    ...(window.type === 'popup' ? { popup: true } : {}),
    groups: groups
      ?.filter((g) => g.windowId === window.id)
      .map(({ id, title, color, collapsed }) => ({ id, title, color, collapsed })),
  };
}

/** Converts a browser tab, or returns undefined for tabs that are not tracked. */
export function toBrowserTab(tab: Browser.tabs.Tab): BrowserTab | undefined {
  // -1: the browser's TAB_ID_NONE (devtools and the like).
  if (tab.id === undefined || tab.id === -1) return undefined;
  const url = tab.url || tab.pendingUrl || '';
  // Tab-Bat's own windows: the tree, and the small window for a link.
  if (isTreePageUrl(url) || isQuickListUrl(url)) return undefined;
  // A placeholder stands for the tab it replaces, so the tree keeps the original.
  const original = placeholderTarget(url);
  return {
    id: tab.id,
    windowId: tab.windowId,
    url: original?.url ?? url,
    title: original?.title ?? (tab.title || url),
    favIconUrl: tab.favIconUrl || undefined,
    pinned: tab.pinned,
    active: tab.active,
    openerTabId: tab.openerTabId,
    groupId: tab.groupId,
    lastAccessed: (tab as { lastAccessed?: number }).lastAccessed,
    splitViewId: (tab as { splitViewId?: number }).splitViewId,
    audible: tab.audible,
    muted: tab.mutedInfo?.muted,
    discarded: tab.discarded,
    // Firefox only; never the store of a private window or the default one.
    container: containerOf((tab as { cookieStoreId?: string }).cookieStoreId),
  };
}
