import { browser } from 'wxt/browser';
import { browserFeatures } from './platform';

/**
 * The list in the browser's side panel: Chrome's side panel, Firefox's sidebar. It
 * shows only the window it is in. The browser lets an extension open it only right on a
 * user's click or key press, and only in one window at a time.
 */
export const SIDE_PANEL_QUERY = 'panel=1';

export type PanelApi = {
  sidePanel?: { open(options: { windowId: number }): Promise<void> };
  sidebarAction?: { open(): Promise<void>; toggle(): Promise<void> };
};

/**
 * Opens the side panel in a window (Chrome), or toggles the sidebar of the current window
 * (Firefox, which cannot open it in another one). Call it right in the click or key press.
 * False when the browser has neither (some Chromium browsers), so the caller can say so.
 */
export function openSidePanel(
  windowId: number | undefined,
  { toggle = true } = {},
  api: PanelApi = browser as unknown as PanelApi,
): boolean {
  const panel = browserFeatures(api).panel;
  const { sidePanel, sidebarAction } = api;
  if (panel === 'side-panel') {
    // ignore: refused (not from a click): nothing opens.
    if (windowId !== undefined) void sidePanel?.open({ windowId }).catch(() => undefined);
  } else if (panel === 'sidebar') {
    const opening = toggle ? sidebarAction?.toggle() : sidebarAction?.open();
    // ignore: refused (not from a click): nothing opens.
    void opening?.catch(() => undefined);
  }
  return panel !== 'none';
}

/** Whether this page is the list in a side panel. */
export function inSidePanel(): boolean {
  return location.search.includes(SIDE_PANEL_QUERY);
}
