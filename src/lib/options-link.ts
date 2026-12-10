import { browser, type Browser } from 'wxt/browser';

/** How the settings are shown at a section (`optionsOpening`). */
export type OptionsOpening =
  | { kind: 'show'; tabId: number; windowId?: number; url: string }
  | { kind: 'tab'; windowId: number; url: string }
  | { kind: 'window'; url: string };

type WindowSeen = Pick<Browser.windows.Window, 'id' | 'type' | 'incognito'>;

/**
 * Where the settings open at a section: an open settings tab shows it; else a new tab in the
 * last used normal window that is not private, or in another such window; with none, a window
 * of their own. Firefox opens no tab when the Tab-Bat window is the only window left, and
 * puts it into a private window when one was the last used, so the window is always named.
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
  const target = usable(lastFocused) ? lastFocused : windows.find(usable);
  return target ? { kind: 'tab', windowId: target.id, url } : { kind: 'window', url };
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
    const windows = await browser.windows.getAll({ windowTypes: ['normal'] }).catch(() => []);
    const opening = optionsOpening(url, open, lastFocused, windows);
    if (opening.kind === 'show') {
      await browser.tabs.update(opening.tabId, { url, active: true });
      if (opening.windowId !== undefined) {
        await browser.windows.update(opening.windowId, { focused: true });
      }
    } else if (opening.kind === 'tab') {
      await browser.tabs.create({ windowId: opening.windowId, url });
      await browser.windows.update(opening.windowId, { focused: true });
    } else {
      await browser.windows.create({ url, type: 'normal', focused: true });
    }
  } catch {
    // ignore: the settings tab or window closed meanwhile; a click on the entry again opens them.
  }
}
