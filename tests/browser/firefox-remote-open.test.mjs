/* global chrome -- code run in the extension pages */
// Single tabs of another device's tree (or of a list read only here) opened in Firefox from
// the Tab-Bat window, with no normal window to take them: Firefox opens no tab without a
// window then, and with a private window open it would put the tab there. They open in a new
// normal window instead.
// covers: src/lib/normal-window.ts, src/lib/background/browser-actions/import.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { pageServer, removeTempDirs, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
const skip = firefoxSkip();

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
});
after(async () => {
  await pages?.close();
  removeTempDirs();
});

/**
 * Opens the Tab-Bat window (a popup, as the background opens it), closes the page that drives
 * the session, runs `prepare` in the Tab-Bat window and then asks there for one tab of another
 * device as a single tab. Gives the windows of Firefox that show it, and what `prepare` gave.
 */
async function openRemoteTab(f, url, prepare) {
  const page = await f.control();
  const tree = `${f.base}/tree.html?alone=1`;
  await page.evaluate((u) => chrome.windows.create({ type: 'popup', url: u }), tree);
  await page.close();
  f.page = undefined;
  const context = await waitFor(async () => {
    const { result } = await f.browser.connection.send('browsingContext.getTree', {});
    return result.contexts.find((c) => c.url === tree)?.context;
  });
  assert.ok(context, 'the Tab-Bat window');
  const inTree = (fn, ...args) => f.inChrome(context, fn, ...args);
  const prepared = await inTree(prepare);
  await inTree((u) => {
    const port = browser.runtime.connect({ name: 'tree-view' });
    port.postMessage({
      type: 'remote-open',
      machineId: 'machine-2',
      tabs: [{ url: u, title: 'From the other device' }],
      asWindow: false,
    });
  }, url);
  const shownIn = await waitFor(
    () =>
      inTree(async (u) => {
        const windows = await browser.windows.getAll({ populate: true });
        const holding = windows.filter((w) => w.tabs.some((tab) => tab.url === u));
        return holding.length
          ? holding.map(({ id, type, incognito }) => ({ id, type, incognito }))
          : undefined;
      }, url),
    { timeout: 10000 },
  );
  return { shownIn, prepared };
}

test(
  'Firefox: a single tab of another device opens from the Tab-Bat window alone',
  { timeout: 120000, skip },
  async () => {
    const f = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
    try {
      await f.setStorage({ language: 'en' });
      const url = pages.url(`alone${randomBytes(6).toString('hex')}`);
      const { shownIn } = await openRemoteTab(f, url, async () => {
        for (const w of await browser.windows.getAll({ windowTypes: ['normal'] })) {
          await browser.windows.remove(w.id);
        }
      });
      assert.equal(shownIn?.length, 1, 'the tab opened');
      assert.equal(shownIn[0].type, 'normal');
      assert.equal(shownIn[0].incognito, false);
    } finally {
      await f.close();
    }
  },
);

test(
  'Firefox: a single tab of another device never opens in a private window',
  { timeout: 120000, skip },
  async () => {
    const f = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
    try {
      await f.setStorage({ language: 'en' });
      const url = pages.url(`beside${randomBytes(6).toString('hex')}`);
      const { shownIn, prepared } = await openRemoteTab(f, url, async () => {
        const me = await browser.windows.getCurrent();
        const own = await browser.windows.create({ incognito: true, url: 'about:blank' });
        for (const w of await browser.windows.getAll({ windowTypes: ['normal'] })) {
          if (!w.incognito) await browser.windows.remove(w.id);
        }
        // The private window used last before the Tab-Bat window.
        await browser.windows.update(own.id, { focused: true });
        await new Promise((r) => setTimeout(r, 300));
        await browser.windows.update(me.id, { focused: true });
        return own.id;
      });
      assert.equal(shownIn?.length, 1, 'the tab opened');
      assert.notEqual(shownIn[0].id, prepared, 'not in the private window');
      assert.equal(shownIn[0].type, 'normal');
      assert.equal(shownIn[0].incognito, false);
    } finally {
      await f.close();
    }
  },
);
