import { browser } from 'wxt/browser';
import { browserFeatures } from './platform';

/**
 * The list in the browser's side panel: Chrome's side panel, Firefox's sidebar. It
 * shows only the window it is in. The browser lets an extension open it only right on a
 * user's click or key press, and only in one window at a time.
 */
export const SIDE_PANEL_QUERY = 'panel=1';

export type PanelApi = {
  sidePanel?: {
    open(options: { windowId: number }): Promise<void>;
    /** Chrome 141 and newer. */
    close?(options: { windowId: number }): Promise<void>;
  };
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

/**
 * The browser window of each open side panel, by the connection of its page. Only a page
 * outside a tab is a panel: the tree page opened in a tab with `?panel=1` is not, and the
 * shortcut must not close it.
 */
export class PanelWindows<Port> {
  private readonly byPort = new Map<Port, number>();

  announce(port: Port, windowId: number, inTab: boolean): void {
    if (!inTab) this.byPort.set(port, windowId);
  }

  forget(port: Port): void {
    this.byPort.delete(port);
  }

  windows(): number[] {
    return [...this.byPort.values()];
  }

  portsIn(windowId: number): Port[] {
    return [...this.byPort].filter(([, id]) => id === windowId).map(([port]) => port);
  }
}

/** How long a side panel may take to open and still show what it was opened for. */
export const PANEL_OPENS_MS = 15_000;

/**
 * What a side panel that is only opening shows first, by its browser window, until its page
 * says which window it is in; in memory only. The browser can refuse to open it: what was kept
 * then does not wait for one opened much later.
 */
export class PanelWaiting<Message> {
  private readonly byWindow = new Map<number, { message: Message; until: number }>();

  keep(windowId: number, message: Message, now: number): void {
    this.byWindow.set(windowId, { message, until: now + PANEL_OPENS_MS });
  }

  /** What the panel of a window shows now, once; undefined if nothing (any more). */
  take(windowId: number, now: number): Message | undefined {
    const kept = this.byWindow.get(windowId);
    this.byWindow.delete(windowId);
    return kept && now <= kept.until ? kept.message : undefined;
  }
}

/** What the side panel shortcut does in a window. */
export type PanelToggle = 'open' | 'close' | 'ask-page' | 'none';

/**
 * What the shortcut does for a window: close the panel when it shows there, else open it.
 * Chrome closes it with `sidePanel.close` (141 and newer); without that, the page in the
 * panel is asked to close itself. Firefox toggles its sidebar, which knows by itself.
 */
export function panelToggle(
  windowId: number | undefined,
  openWindows: Iterable<number>,
  api: PanelApi = browser as unknown as PanelApi,
): PanelToggle {
  const panel = browserFeatures(api).panel;
  if (panel === 'none') return 'none';
  if (panel === 'sidebar' || windowId === undefined) return 'open';
  if (![...openWindows].includes(windowId)) return 'open';
  return api.sidePanel?.close ? 'close' : 'ask-page';
}

/**
 * The shortcut: opens or closes the side panel of a window. Opening must happen right in the
 * key press, so the decision uses only what the background already knows. `askPage` tells the
 * page in that window's panel to close itself. False when the browser has no side panel.
 */
export function toggleSidePanel(
  windowId: number | undefined,
  openWindows: Iterable<number>,
  askPage: (windowId: number) => void,
  api: PanelApi = browser as unknown as PanelApi,
): boolean {
  const action = panelToggle(windowId, openWindows, api);
  if (action === 'close' && windowId !== undefined) {
    // ignore: the panel closed meanwhile.
    void api.sidePanel?.close?.({ windowId }).catch(() => undefined);
  } else if (action === 'ask-page' && windowId !== undefined) {
    askPage(windowId);
  } else if (action === 'open') {
    openSidePanel(windowId, { toggle: true }, api);
  }
  return action !== 'none';
}

/** Whether this page is the list in a side panel. */
export function inSidePanel(): boolean {
  return location.search.includes(SIDE_PANEL_QUERY);
}
