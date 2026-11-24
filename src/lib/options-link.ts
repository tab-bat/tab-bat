import { browser } from 'wxt/browser';

/**
 * Opens the settings, at a section if given (`options.html#lists`). Reuses an
 * open settings tab, as the browser's own way of opening them does.
 */
export async function openOptions(section?: string): Promise<void> {
  if (!section) {
    await browser.runtime.openOptionsPage();
    return;
  }
  const base = browser.runtime.getURL('/options.html');
  const url = `${base}#${section}`;
  // ignore: unknown tabs: a new settings page opens.
  const [open] = await browser.tabs.query({ url: `${base}*` }).catch(() => []);
  if (open?.id !== undefined) {
    await browser.tabs.update(open.id, { url, active: true });
    if (open.windowId !== undefined) await browser.windows.update(open.windowId, { focused: true });
    return;
  }
  await browser.tabs.create({ url });
}
