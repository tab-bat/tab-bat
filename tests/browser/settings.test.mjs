/* global chrome -- code run in the extension worker */
// Switches on the settings page that touch the browser's permissions: switched off, they are
// saved at once, also when a storage location asks to keep its own access in the same click.
// The access is in the manifest of the test copy: headless Chrome cannot answer a question.
// Also the toolbar icon's quick list, and its button that opens the side panel in the click.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extensionCopy,
  launch,
  removeTempDirs,
  sleep,
  tabBatServer,
  tempDir,
  waitFor,
} from './lib.mjs';

let s;
let server;

before(async () => {
  server = await tabBatServer();
  s = await launch({
    profile: tempDir('profile'),
    extension: extensionCopy({ hosts: ['<all_urls>'], permissions: ['scripting'] }),
  });
  await s.setStorage({ language: 'en' });
  await s.closeViews();
});
after(async () => {
  await s?.close();
  await server?.stop();
  removeTempDirs();
});

const PAGE_TEXT = '#search label:nth-of-type(2) input[type="checkbox"]';

test('a new profile: the toolbar icon shows the quick list, switched off it opens Tab-Bat', async () => {
  const popup = () => s.inWorker(() => chrome.action.getPopup({}));
  // Never set on this profile: the default holds.
  assert.equal((await s.storage(['quickListPopup'])).quickListPopup, undefined);
  assert.ok(
    await waitFor(async () => (await popup()).endsWith('/quicklist.html')),
    'the icon opens the quick list',
  );
  await s.setStorage({ quickListPopup: false });
  assert.ok(await waitFor(async () => (await popup()) === ''), 'the icon opens Tab-Bat');
  await s.setStorage({ quickListPopup: true });
  assert.ok(await waitFor(async () => (await popup()).endsWith('/quicklist.html')));
});

test('"In the side panel" in the quick list opens the side panel in the click', async () => {
  // Chrome reports no window for a side panel's context (-1): counted, not placed.
  const panels = () =>
    s.inWorker(
      async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length,
    );
  assert.equal(await panels(), 0, 'no side panel open before');
  // The quick list in a tab of a normal window: its window is the one the panel opens in.
  const page = await s.browser.newPage();
  await page.goto(`${s.base}/quicklist.html`);
  const button = await page.waitForSelector('::-p-text(In the side panel)');
  await page.waitForFunction((b) => !b.disabled, {}, button);
  await button.click();
  assert.ok(await waitFor(async () => (await panels()) === 1), 'the side panel opened');
  if (!page.isClosed()) await page.close();
});

test(
  'the page search switched off with a storage location set up stays off',
  { timeout: 60000 },
  async () => {
    // A Tab-Bat server as storage location: its access is asked for in the click.
    await s.setStorage({
      searchPageText: true,
      rooms: { server: { url: server.url, token: server.token, enabled: true } },
    });
    const page = await s.browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${s.base}/options.html#search`);
    const box = await page.waitForSelector(PAGE_TEXT);
    assert.ok(await waitFor(() => box.evaluate((input) => input.checked)), 'on at first');
    // The page has read the location before the click.
    await sleep(500);
    await box.click();
    assert.ok(
      await waitFor(async () => (await s.storage(['searchPageText'])).searchPageText === false),
      'saved as off',
    );
    assert.ok(
      await waitFor(() =>
        page.evaluate(
          () => document.querySelector('header .saved[role="status"]')?.textContent === 'Saved',
        ),
      ),
      '"Saved" is shown',
    );
    assert.deepEqual(errors, []);
    // Still off a while later (nothing sets it back), and after a reload.
    await sleep(2000);
    assert.equal((await s.storage(['searchPageText'])).searchPageText, false);
    await page.reload();
    const again = await page.waitForSelector(PAGE_TEXT);
    await sleep(500);
    assert.equal(await again.evaluate((input) => input.checked), false, 'off after a reload');
    await page.close();
  },
);

test(
  'a section reset to its defaults: the page search goes off, with no error, and stays off',
  { timeout: 60000 },
  async () => {
    await s.setStorage({
      searchPageText: true,
      searchWords: false,
      rooms: { server: { url: server.url, token: server.token, enabled: true } },
    });
    const page = await s.browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${s.base}/options.html#search`);
    // Shown only while a setting of the section differs from its default.
    const reset = await page.waitForSelector('#search ::-p-text(Reset to the defaults …)');
    await reset.click();
    const dialog = await page.waitForSelector('dialog[open]');
    const text = await dialog.evaluate((d) => d.textContent);
    assert.ok(text.includes('Also search the text of pages: on → off'), text);
    assert.ok(text.includes('Search in your own words: off → on'), text);
    // The question's action, in the click that gives the access back.
    await (await dialog.waitForSelector('button[type="submit"]')).click();
    assert.ok(
      await waitFor(async () => {
        const stored = await s.storage(['searchPageText', 'searchWords']);
        return stored.searchPageText === false && stored.searchWords === true;
      }),
      'both at their defaults',
    );
    assert.ok(
      await waitFor(async () =>
        page.evaluate(
          () =>
            ![...document.querySelectorAll('#search button')].some(
              (button) => button.textContent.trim() === 'Reset to the defaults …',
            ),
        ),
      ),
      'the action is gone',
    );
    assert.deepEqual(errors, []);
    // Still off a while later (nothing sets it back).
    await sleep(2000);
    assert.equal((await s.storage(['searchPageText'])).searchPageText, false);
    await page.close();
  },
);
