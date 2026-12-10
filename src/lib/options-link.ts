import { browser, type Browser } from 'wxt/browser';

/**
 * How the settings are shown at a section (`optionsOpening`). `browser`: a new tab where the
 * browser puts it (its last used normal window), a window of their own if it refuses.
 */
export type OptionsOpening =
  | { kind: 'show'; tabId: number; windowId?: number; url: string }
  | { kind: 'tab'; windowId: number; url: string }
  | { kind: 'browser'; url: string }
  | { kind: 'window'; url: string };

type TabSeen = Pick<Browser.tabs.Tab, 'active'> & { lastAccessed?: number };
type WindowSeen = Pick<Browser.windows.Window, 'id' | 'type' | 'incognito'> & {
  focused?: boolean;
  tabs?: TabSeen[];
};

/** When a window was last used: its active tab's `lastAccessed`. */
const lastUsed = (window: WindowSeen) => window.tabs?.find((tab) => tab.active)?.lastAccessed;

/**
 * Where the settings open at a section: an open settings tab shows it; else a new tab in the
 * last used normal window that is not private; with none, a window of their own.
 *
 * The last used window is `lastFocused` when it is such a window (Chrome; Firefox with the
 * sidebar). From the Tab-Bat window, Firefox's `getLastFocused` gives that window itself
 * (it ignores `windowTypes`), `getAll` lists the oldest window first, and every window's
 * active tab counts as used just now. Firefox's own choice for a tab without a window is
 * right then (its last used normal window), and Chrome's too, as long as no private window
 * is open that either might choose. With one open, the window is named: the one whose active
 * tab was used last (Chrome), else the focused one, else the newest. Firefox opens no tab
 * without a normal window: `browser` falls back to a window of their own.
 */
export function optionsOpening(
  url: string,
  openTab: Pick<Browser.tabs.Tab, 'id' | 'windowId'> | undefined,
  lastFocused: WindowSeen | undefined,
  windows: WindowSeen[],
): OptionsOpening {
  if (openTab?.id !== undefined) {
    return { kind: 'show', tabId: openTab.id, windowId: openTab.windowId, url };
  }
  const usable = (w: WindowSeen | undefined): w is WindowSeen & { id: number } =>
    w?.id !== undefined && w.type === 'normal' && !w.incognito;
  if (usable(lastFocused)) return { kind: 'tab', windowId: lastFocused.id, url };
  const candidates = windows.filter(usable);
  if (!candidates.length) return { kind: 'window', url };
  const privateOpen = windows.some((w) => w.type === 'normal' && w.incognito);
  if (!privateOpen) return { kind: 'browser', url };
  return { kind: 'tab', windowId: latest(candidates).id, url };
}

/** The window used last; times that do not tell (none, or a tie) leave focus and age. */
function latest<T extends WindowSeen>(windows: T[]): T {
  const times = windows.map(lastUsed);
  const known = times.filter((time): time is number => time !== undefined);
  const best = known.length ? Math.max(...known) : undefined;
  if (best !== undefined && known.filter((time) => time === best).length === 1) {
    return windows[times.indexOf(best)]!;
  }
  return windows.find((w) => w.focused) ?? windows[windows.length - 1]!;
}

/**
 * Opens the settings, at a section if given (`options.html#lists`). Reuses an
 * open settings tab, as the browser's own way of opening them does. Never rejects: it is
 * called from clicks that do not wait for it; what cannot open leaves nothing behind.
 */
export async function openOptions(section?: string): Promise<void> {
  try {
    if (!section) {
      await browser.runtime.openOptionsPage();
      return;
    }
    const base = browser.runtime.getURL('/options.html');
    const url = `${base}#${section}`;
    // ignore: unknown tabs: a new settings page opens.
    const [open] = await browser.tabs.query({ url: `${base}*` }).catch(() => []);
    // ignore: no normal window (only the Tab-Bat window): another one is looked for.
    const lastFocused = await browser.windows
      .getLastFocused({ windowTypes: ['normal'] })
      .catch(() => undefined);
    // ignore: no windows known: the settings open in a window of their own.
    const windows = await browser.windows
      .getAll({ windowTypes: ['normal'], populate: true })
      .catch(() => []);
    const opening = optionsOpening(url, open, lastFocused, windows);
    if (opening.kind === 'show') {
      await browser.tabs.update(opening.tabId, { url, active: true });
      if (opening.windowId !== undefined) {
        await browser.windows.update(opening.windowId, { focused: true });
      }
      return;
    }
    if (opening.kind === 'tab' || opening.kind === 'browser') {
      const windowId = opening.kind === 'tab' ? opening.windowId : undefined;
      // ignore: refused (the window closed meanwhile, or none for Firefox): a window of their own.
      const tab = await browser.tabs.create({ windowId, url }).catch(() => undefined);
      if (tab?.windowId !== undefined) {
        await browser.windows.update(tab.windowId, { focused: true });
        return;
      }
    }
    await browser.windows.create({ url, type: 'normal', focused: true, incognito: false });
  } catch {
    // ignore: the settings tab or window closed meanwhile; a click on the entry again opens them.
  }
}
