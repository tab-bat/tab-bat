// Switches on the settings page that touch the browser's permissions: switched off, they are
// saved at once, also when a storage location asks to keep its own access in the same click.
// The access is in the manifest of the test copy: headless Chrome cannot answer a question.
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
        page.evaluate(() => document.querySelector('[role="status"]')?.textContent === 'Saved'),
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
