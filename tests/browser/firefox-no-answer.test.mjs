/* global chrome, WebExtensionPolicy -- code run in the extension's pages and in Firefox's window */
// Firefox: the tree page while the background is stopped (Firefox stops its event page when
// idle) and nobody answers: text typed meanwhile arrives once it is back, closing does not.
// The Chrome side is no-answer.test.mjs; the state is made the same way.
// covers: src/entrypoints/tree/view-requests.ts, src/entrypoints/tree/tree-client.svelte.ts
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { pageServer, removeTempDirs, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

const skip = firefoxSkip();
let f;
let pages;
after(async () => {
  await f?.close();
  await pages?.close();
  removeTempDirs();
});

test(
  'Firefox: with the background stopped, text waits for it and a late close is not done',
  { skip, timeout: 120000 },
  async () => {
    requireFirefox();
    f = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
    const stopBackground = async () => {
      const [context] = await f.chromeWindows();
      await f.inChrome(context, () =>
        WebExtensionPolicy.getByID('tab-bat@tab-bat').extension.terminateBackground({
          ignoreDevToolsAttached: true,
          disableResetIdleForTest: true,
        }),
      );
    };
    pages = await pageServer();
    await f.run((url) => chrome.windows.create({ url }).then(() => true), pages.url('a'));
    const window = await waitFor(async () => {
      const nodes = await f.nodes();
      const tab = nodes.find((n) => n.type === 'tab' && n.url === pages.url('a'));
      return tab && nodes.find((n) => n.id === tab.parentId);
    });
    const page = await f.extensionPage('tree.html');
    await page.waitForSelector(`.row[data-id="${window.id}"]`);
    const floating = () => page.evaluate(() => document.querySelector('.floating').innerText);

    await page.evaluate(() => {
      window.__connect = browser.runtime.connect;
      browser.runtime.connect = () => window.__connect.call(browser.runtime, { name: 'nobody' });
    });
    await stopBackground();
    await page.evaluate(
      (id) => document.querySelector(`.row[data-id="${id}"] .main`).focus(),
      window.id,
    );
    await page.keyboard.press('F2');
    await page.waitForSelector('.row .name-input');
    await page.keyboard.type('Meanwhile');
    await page.keyboard.press('Enter');
    await page.evaluate(
      (id) => document.querySelector(`.row[data-id="${id}"] .main`).focus(),
      window.id,
    );
    await page.keyboard.press('Delete');
    assert.ok(
      await waitFor(async () => /antwortet nicht|does not answer/.test(await floating()), {
        timeout: 15000,
        soft: true,
      }),
      'the page says that the background does not answer',
    );

    await page.evaluate(() => void (browser.runtime.connect = window.__connect));
    await stopBackground();
    const renamed = await waitFor(
      async () => (await f.nodes()).find((n) => n.id === window.id && n.name === 'Meanwhile'),
      { timeout: 10000, soft: true },
    );
    assert.ok(renamed, 'the name typed meanwhile arrived');
    assert.equal(renamed.chromeWindowId, window.chromeWindowId, 'the window is still open');
    assert.match(await floating(), /nicht ausgeführt|was not done/, 'and the close is said');
  },
);
