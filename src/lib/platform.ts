/**
 * The operating system, where it matters for the interface: Macs name and use some keys
 * differently (⌘ instead of Ctrl, no Page Up or Home keys on many keyboards).
 */
export function detectMac(
  nav: { platform?: string; userAgentData?: { platform?: string } } | undefined,
): boolean {
  const platform = nav?.userAgentData?.platform || nav?.platform || '';
  return /^mac/i.test(platform);
}

/** Whether Tab-Bat runs on a Mac. In the tests never, unless a test mocks it (src/test/machine.ts). */
export const isMac = detectMac(globalThis.navigator as never);

/**
 * The browser, where Tab-Bat behaves differently (asked only here). Known when
 * building: each browser gets its own build.
 */
export const isFirefox = import.meta.env.BROWSER === 'firefox';

/*
 * Browser checks outside this file are feature detection or labels, not behaviour switches:
 * `side-panel.ts` calls whichever of `sidePanel` and `sidebarAction` the browser has, and
 * `sync/machine-label.ts` reads the user agent and its brands only to name the device
 * ("Chrome on Windows") and the diagnostics only to show it. Neither changes what Tab-Bat does, so a browser that
 * reports itself differently gets a wrong label at worst, never different behaviour. Anything
 * that does change behaviour asks `isFirefox` or `browserFeatures` here.
 */

/**
 * What the browser offers where browsers differ beyond Chrome and Firefox: other Chromium
 * browsers (Edge, Brave, Vivaldi, Opera) run the Chrome build but may lack an API. Decided
 * by the APIs present, never by the browser's name.
 */
export interface BrowserFeatures {
  /** Chrome's side panel, Firefox's sidebar, or neither. */
  panel: 'side-panel' | 'sidebar' | 'none';
  /** Chrome's split view: two tabs side by side. */
  splitView: boolean;
}

export function browserFeatures(api: {
  sidePanel?: unknown;
  sidebarAction?: unknown;
  tabs?: object;
}): BrowserFeatures {
  return {
    panel: api.sidePanel ? 'side-panel' : api.sidebarAction ? 'sidebar' : 'none',
    splitView: api.tabs !== undefined && 'createSplit' in api.tabs,
  };
}

/** Chrome keeps the icons of pages and gives them to extensions (`_favicon`). */
export const hasFaviconStore = import.meta.env.BROWSER === 'chrome';

/**
 * Chrome's page for the extensions' keyboard shortcuts. Extensions cannot open it by a
 * link, so the settings offer to copy the address. Firefox has none at an address.
 */
export const CHROME_SHORTCUTS_PAGE = 'chrome://extensions/shortcuts';
