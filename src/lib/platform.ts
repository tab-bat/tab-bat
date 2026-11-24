/**
 * The operating system, where it matters for the interface: Macs name and use some keys
 * differently (⌘ instead of Ctrl, no Page Up or Home keys on many keyboards).
 */
export function detectMac(
  nav:
    | { platform?: string; userAgentData?: { platform?: string } }
    | undefined = globalThis.navigator as never,
): boolean {
  const platform = nav?.userAgentData?.platform || nav?.platform || '';
  return /^mac/i.test(platform);
}

/** Whether Tab-Bat runs on a Mac. */
export const isMac = detectMac();

/**
 * The browser, where Tab-Bat behaves differently (asked only here). Known when
 * building: each browser gets its own build.
 */
export const isFirefox = import.meta.env.BROWSER === 'firefox';

/** Chrome keeps the icons of pages and gives them to extensions (`_favicon`). */
export const hasFaviconStore = import.meta.env.BROWSER === 'chrome';
