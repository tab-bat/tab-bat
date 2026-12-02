/* global chrome -- code run in the extension pages and its worker */
// What is new (decision 0020): after a real update from 1.0.0 (the build loaded as 1.0.0,
// then reloaded as the version of package.json, so that Chrome sends `runtime.onInstalled`
// with the version updated from), the line shows at the top of the tree once, announced,
// with "More" and ×; it does not come again. A fresh install shows nothing.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extensionCopy, launch, removeTempDirs, sleep, tempDir, waitFor } from './lib.mjs';

let fresh;
let updated;
let extension;
let version;

/** Sets the version in the manifest of an extension copy. */
function setVersion(dir, value) {
  const file = join(dir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  version ??= manifest.version;
  manifest.version = value;
  writeFileSync(file, JSON.stringify(manifest, null, 2));
}

before(async () => {
  fresh = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  extension = extensionCopy();
  setVersion(extension, '1.0.0');
  updated = await launch({ profile: tempDir('profile'), extension });
});
after(async () => {
  await fresh?.close();
  await updated?.close();
  removeTempDirs();
});

/** A tree view in English, its list loaded. */
async function treeView(session) {
  await session.setStorage({ language: 'en' });
  const page = await session.browser.newPage();
  page.on('pageerror', (error) => session.errors.push(`tree: ${error.message}`));
  await page.setViewport({ width: 500, height: 700 });
  await page.goto(`${session.base}/tree.html`);
  await page.waitForSelector('main .tree, main .hint');
  return page;
}

/** The text of the line, '' while there is none. */
const lineText = (page) =>
  page.$eval('.news .line', (line) => line.textContent.replace(/\s+/g, ' ').trim());

test('a fresh install shows no news', { timeout: 60000 }, async () => {
  assert.equal((await fresh.storage('newsPendingSince')).newsPendingSince, undefined);
  const page = await treeView(fresh);
  // Asserting that nothing comes: a moment for the view to read the storage.
  await sleep(1000);
  assert.equal(await lineText(page), '');
  assert.equal(await page.$('.news button'), null);
  await page.close();
});

test(
  'the help lists every milestone’s news at any time, and shows no line',
  { timeout: 60000 },
  async () => {
    const page = await treeView(fresh);
    await page.click('.help-button');
    await page.waitForSelector('dialog[open]');
    const button = await page.waitForSelector('dialog button[aria-controls="help-news"]');
    assert.equal(await button.evaluate((b) => b.textContent.trim()), 'Show what is new');
    assert.equal(await button.evaluate((b) => b.getAttribute('aria-expanded')), 'false');
    await button.click();
    await page.waitForSelector('#help-news:not([hidden]) li');
    assert.equal(await button.evaluate((b) => b.getAttribute('aria-expanded')), 'true');
    const minor = version.split('.').slice(0, 2).join('.');
    const headings = await page.$$eval('#help-news h4', (hs) =>
      hs.map((h) => h.textContent.trim()),
    );
    assert.equal(headings[0], `Version ${minor}`);
    // Chrome: the news only Firefox has are not listed.
    const titles = await page.$$eval('#help-news li b', (bs) => bs.map((b) => b.textContent));
    assert.ok(!titles.includes('Tabs in containers marked:'), titles.join(', '));
    // A link goes to its part of the help.
    await page.click('#help-news .help-link');
    // Only opened, not shown as after an update: no line, nothing stored.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('dialog[open]'));
    assert.equal(await lineText(page), '');
    assert.equal((await fresh.storage('newsPendingSince')).newsPendingSince, undefined);
    await page.close();
    assert.deepEqual(fresh.errors, []);
  },
);

test('after the update from 1.0.0: once, with "More" and ×', { timeout: 90000 }, async () => {
  assert.equal((await updated.storage('newsPendingSince')).newsPendingSince, undefined);
  // As in the everyday browser: the tree window opens by itself after the update, in English.
  await updated.setStorage({ language: 'en', autostart: true });
  // The update: the new version on disk, loaded again from the same path, so the same
  // extension (id and data) updated, as a store update does it. (`runtime.reload` does not
  // bring back one loaded over the protocol.)
  setVersion(extension, version);
  await updated.closeViews();
  await updated.cdp.send('Extensions.loadUnpacked', { path: extension, enableInIncognito: true });
  const target = await updated.browser.waitForTarget(
    (t) => t.type() === 'page' && t.url().startsWith(`${updated.base}/tree.html`),
    { timeout: 20000 },
  );
  const page = await target.page();
  page.on('pageerror', (error) => updated.errors.push(`tree: ${error.message}`));
  assert.equal(await updated.inWorker(() => chrome.runtime.getManifest().version), version);
  await page.waitForFunction(() => document.querySelector('.news .line')?.textContent.trim(), {
    timeout: 20000,
  });
  const minor = version.split('.').slice(0, 2).join('.');
  assert.match(await lineText(page), new RegExp(`^New in ${minor.replace('.', '\\.')}:`));
  assert.equal(await page.$eval('.news .line', (line) => line.getAttribute('role')), 'status');
  // Once in the page, forgotten: it does not come again on this device.
  assert.ok(
    await waitFor(
      async () => ((await updated.storage('newsPendingSince')).newsPendingSince ?? null) === null,
    ),
    'forgotten once shown',
  );

  // By keyboard: Tab from the search reaches "More" before the tree; Enter opens the list.
  await page.focus('.search input');
  const reached = [];
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    const label = await page.evaluate(
      () =>
        document.activeElement?.getAttribute('aria-label') ??
        document.activeElement?.textContent.trim(),
    );
    reached.push(label);
    if (label === 'More') break;
  }
  assert.equal(reached.at(-1), 'More', `Tab reached: ${reached.join(', ')}`);
  await page.keyboard.press('Enter');
  await page.waitForSelector('#news-list:not([hidden]) li');
  assert.equal(
    await page.$eval('.news .more', (button) => button.getAttribute('aria-expanded')),
    'true',
  );
  const links = await page.$$eval('#news-list button', (buttons) =>
    buttons.map((button) => button.getAttribute('aria-label')),
  );
  assert.ok(links.length > 0 && links.every((label) => label.startsWith('In the help: ')));
  // A link opens the help.
  await page.click('#news-list button');
  await page.waitForSelector('dialog[open]');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));

  // × hides the line; the focus goes on to the tree.
  await page.click('.news .close');
  await page.waitForFunction(() => !document.querySelector('.news button'));
  assert.equal(await lineText(page), '');
  assert.ok(
    await page.evaluate(() => document.activeElement?.closest('main, .search') !== null),
    'the focus is in the tree or the search, not lost',
  );

  // A new view: nothing.
  await page.close();
  const again = await treeView(updated);
  // Asserting that nothing comes: a moment for the view to read the storage.
  await sleep(1000);
  assert.equal(await lineText(again), '');
  await again.close();
  assert.deepEqual(updated.errors, []);
});
