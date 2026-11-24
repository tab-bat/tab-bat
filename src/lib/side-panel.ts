import { browser } from 'wxt/browser';

/**
 * The list in the browser's side panel: Chrome's side panel, Firefox's sidebar. It
 * shows only the window it is in. The browser lets an extension open it only right on a
 * user's click or key press, and only in one window at a time.
 */
export const SIDE_PANEL_QUERY = 'panel=1';

type PanelApi = {
  sidePanel?: { open(options: { windowId: number }): Promise<void> };
  sidebarAction?: { open(): Promise<void>; toggle(): Promise<void> };
};

/**
 * Opens the side panel in a window (Chrome), or toggles the sidebar of the current window
 * (Firefox, which cannot open it in another one). Call it right in the click or key press.
 */
export function openSidePanel(windowId: number | undefined, { toggle = true } = {}): void {
  const api = browser as unknown as PanelApi;
  if (api.sidePanel) {
    // ignore: refused (not from a click): nothing opens.
    if (windowId !== undefined) void api.sidePanel.open({ windowId }).catch(() => undefined);
  } else if (api.sidebarAction) {
    // ignore: refused (not from a click): nothing opens.
    void (toggle ? api.sidebarAction.toggle() : api.sidebarAction.open()).catch(() => undefined);
  }
}

/** Whether this page is the list in a side panel. */
export function inSidePanel(): boolean {
  return location.search.includes(SIDE_PANEL_QUERY);
}
