import { browser } from 'wxt/browser';
import { openInNormalWindow } from './normal-window';

/**
 * Opens the settings, at a section if given (`options.html#lists`). Reuses an open settings
 * tab, as the browser's own way of opening them does; else a new tab in the last used normal
 * window that is not private, or a window of their own (`openInNormalWindow`). Never rejects:
 * it is called from clicks that do not wait for it; what cannot open leaves nothing behind.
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
    if (open?.id === undefined) {
      await openInNormalWindow([url]);
      return;
    }
    await browser.tabs.update(open.id, { url, active: true });
    if (open.windowId !== undefined) {
      await browser.windows.update(open.windowId, { focused: true });
    }
  } catch {
    // ignore: the settings tab or window closed meanwhile; a click on the entry again opens them.
  }
}
