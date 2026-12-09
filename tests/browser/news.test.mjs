/* global chrome -- code run in the extension pages and its worker */
// What is new (decision 0020): after a real update from 1.0.0 (the build loaded as 1.0.0,
// then reloaded as the version of package.json, so that Chrome sends `runtime.onInstalled`
// with the version updated from), the line shows at the top of the tree once, announced,
// with "More" and ×; it does not come again. A fresh install shows nothing. The line stays in
// view while a long list scrolls, without covering rows reached by keys or a drop at the
// top; the developer menu's sample news show a range over several milestones.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  backupOf,
  extensionCopy,
  launch,
  removeTempDirs,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

let fresh;
let updated;
let extension;
let version;

/**
 * The milestones with news, newest first, read from the messages. The help lists all of them,
 * also one ahead of the version (between a milestone's first news and its release the build
 * still has the version before); the line after an update ends at the version running, the
 * line for a range of the developer menu where the range ends (decisions 0020, 0021).
 */
const milestones = (() => {
  const text = readFileSync(
    join(import.meta.dirname, '../../src/lib/i18n/messages/news.ts'),
    'utf8',
  );
  const found = new Set([...text.matchAll(/'(\d+\.\d+)': news\(/g)].map((m) => m[1]));
  const sorted = [...found].sort((a, b) => compareMilestones(b, a));
  assert.ok(sorted.length > 0, 'milestones found in the news messages');
  return sorted;
})();
const newest = milestones[0];

/** Compares two milestones ("1.1") by their numbers. */
function compareMilestones(a, b) {
  const [a1, a2] = a.split('.').map(Number);
  const [b1, b2] = b.split('.').map(Number);
  return a1 - b1 || a2 - b2;
}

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
  // A long list of saved windows, so that the tree is a virtual list far taller than the
  // view (it changes nothing about the news: no update is noted by an import).
  const windows = Array.from({ length: 40 }, (_, w) => ({
    id: `w${w}`,
    tabs: Array.from({ length: 10 }, (_, i) => ({
      id: `w${w}t${i}`,
      url: `https://site${i}.example.com/${w}-${i}`,
      title: `Story ${w}-${i}`,
    })),
  }));
  await fresh.send({ type: 'import', data: backupOf(windows) });
  await waitFor(async () => (await fresh.nodes()).length > 400, { timeout: 60000, every: 500 });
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
    const headings = await page.$$eval('#help-news h4', (hs) =>
      hs.map((h) => h.textContent.trim()),
    );
    assert.equal(headings[0], `Version ${newest}`);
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
  // The milestones after 1.0 up to the version, oldest to newest: "New in 1.1:", or a range.
  // The newest milestone with news can be older than the version running (a fresh minor
  // version whose news entry is still empty).
  const versionMinor = version.split('.').slice(0, 2).join('.');
  const since = milestones.filter(
    (m) => compareMilestones(m, '1.0') > 0 && compareMilestones(m, versionMinor) <= 0,
  );
  const minor = since[0] ?? versionMinor;
  const oldest = since.at(-1) ?? minor;
  const span = oldest === minor ? minor : `${oldest} to ${minor}`;
  const line = await lineText(page);
  assert.ok(line.startsWith(`New in ${span}:`), `"New in ${span}:" at the start of: ${line}`);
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

/** Where the part that stays at the top ends, and where the line is, in the view. */
const boxes = (page) =>
  page.evaluate(() => {
    const box = (element) => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, height: rect.height, x: rect.left + 20 };
    };
    const lineBox = box(document.querySelector('.news .line'));
    const hit = document.elementFromPoint(lineBox.x, lineBox.top + lineBox.height / 2);
    return {
      top: box(document.querySelector('.top')),
      line: lineBox,
      lineHit: Boolean(hit?.closest('.news')),
      view: window.innerHeight,
      scrollY: window.scrollY,
    };
  });

/** The focused row's place in the view. */
const focusedRow = (page) =>
  page.evaluate(() => {
    const row = document.activeElement?.closest('.row');
    if (!row) return undefined;
    const rect = row.getBoundingClientRect();
    return { id: row.dataset.id, top: rect.top, bottom: rect.bottom };
  });

const frame = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

test(
  'the line stays in view while a long list scrolls; rows reached by keys and drops stay below it',
  { timeout: 180000 },
  async () => {
    assert.ok((await fresh.nodes()).length > 400, 'the long list is in');
    await fresh.setStorage({ newsPendingSince: '1.0.0' });
    const page = await treeView(fresh);
    // Narrow and low, as the side panel can be.
    await page.setViewport({ width: 320, height: 480 });
    await page.waitForFunction(() => document.querySelector('.news .line')?.textContent.trim(), {
      timeout: 20000,
    });

    // Down to the end of the list: the line is still there, under the search, and on top.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await frame(page);
    let at = await boxes(page);
    assert.ok(at.scrollY > 2000, `the list scrolled (${at.scrollY} px)`);
    assert.ok(at.line.top >= 0 && at.line.bottom <= at.top.bottom + 0.5, JSON.stringify(at));
    assert.ok(at.lineHit, 'nothing covers the line');

    // "More" open: its list scrolls by itself, and rows of the tree stay in view below.
    await page.click('.news .more');
    await page.waitForSelector('#news-list:not([hidden]) li');
    const list = await page.$eval('#news-list', (element) => ({
      height: element.getBoundingClientRect().height,
      overflow: getComputedStyle(element).overflowY,
    }));
    at = await boxes(page);
    assert.ok(list.height <= at.view * 0.4 + 1, `the list is ${list.height} px high`);
    assert.equal(list.overflow, 'auto');
    assert.ok(at.top.bottom < at.view - 100, `room for the tree below the top: ${at.top.bottom}`);

    // By keyboard, from the last row upwards: each row reached is shown below the top.
    await page.evaluate(() => document.querySelector('.tree [tabindex="0"]')?.focus());
    await page.keyboard.press('End');
    await frame(page);
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('ArrowUp');
      await frame(page);
      const row = await focusedRow(page);
      at = await boxes(page);
      assert.ok(row, `a row has the focus after ${i + 1} steps up`);
      assert.ok(
        row.top >= at.top.bottom - 0.5 && row.bottom <= at.view + 0.5,
        `row ${row.id} at ${row.top}–${row.bottom}, the top ends at ${at.top.bottom}`,
      );
    }

    // Back at the start, "More" closed: the first row is below the line, not under it.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.click('.news .more');
    await page.waitForSelector('#news-list[hidden]', { hidden: true });
    await frame(page);
    at = await boxes(page);
    const first = await page.$eval('.tree .row', (row) => {
      const rect = row.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + 60, rect.top + 3);
      return { top: rect.top, hit: Boolean(hit?.closest('.tree')) };
    });
    assert.ok(first.top >= at.top.bottom - 0.5, `the first row at ${first.top}`);
    assert.ok(first.hit, 'the upper edge of the first row takes the pointer (and a drop)');

    // A real drag onto the upper edge of the first window: it lands before it.
    const rootOrder = async () => (await fresh.nodes()).find((node) => node.id === 'root').children;
    // The first window row at the top, and the next one fully in view, to drag.
    const [top, dragged] = await page.evaluate((viewBottom) => {
      const rows = [...document.querySelectorAll('.tree li.window-item > .row')];
      const next = rows.slice(1).find((row) => row.getBoundingClientRect().bottom < viewBottom);
      return [rows[0]?.dataset.id, next?.dataset.id];
    }, at.view);
    assert.ok(top && dragged, 'two window rows in view');
    try {
      await page.bringToFront();
      await waitFor(() => page.evaluate(() => document.hasFocus()));
      const start = await page.$eval(`.row[data-id="${dragged}"] .main`, (element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.left + 60, y: rect.top + rect.height / 2 };
      });
      await page.mouse.move(start.x, start.y);
      await frame(page);
      await page.mouse.down();
      // Past the browser's drag threshold at the pace of a hand, not in one jump.
      for (let i = 1; i <= 10; i++) {
        await page.mouse.move(start.x, start.y - 4 * i);
        await sleep(30);
      }
      const target = await page.$eval(`.row[data-id="${top}"]`, (row) => {
        const rect = row.getBoundingClientRect();
        return { x: rect.left + 60, y: rect.top + 3 };
      });
      await page.mouse.move(target.x, target.y, { steps: 5 });
      // At the pace of a hand: the browser sends the next "dragover" only after the last.
      for (let i = 0; i < 10; i++) {
        await page.mouse.move(target.x, target.y + (i % 2));
        await sleep(50);
      }
      await page.mouse.up();
      assert.ok(
        await waitFor(async () => {
          const order = await rootOrder();
          return order.indexOf(dragged) === order.indexOf(top) - 1;
        }),
        'the window dragged onto the first row landed before it',
      );
    } finally {
      await page.mouse.up().catch(() => {});
    }
    await page.close();
    assert.deepEqual(fresh.errors, []);
  },
);

test(
  'the developer menu’s sample news: a range over two milestones, in the line and the help',
  { timeout: 90000 },
  async () => {
    // Up to the newest milestone with news, also past the version running (decision 0021).
    const minor = newest;
    await fresh.setStorage({ devNewsSamples: true, newsPendingSince: `0.98>${minor}` });
    const page = await treeView(fresh);
    await page.waitForFunction(() => document.querySelector('.news .line')?.textContent.trim(), {
      timeout: 20000,
    });
    assert.match(
      await lineText(page),
      new RegExp(`^New in 0\\.99 to ${minor.replace('.', '\\.')}:`),
    );
    await page.click('.news .more');
    await page.waitForSelector('#news-list:not([hidden]) li');
    const headings = await page.$$eval('#news-list h2', (hs) =>
      hs.map((h) => h.textContent.trim()),
    );
    assert.deepEqual(
      headings,
      [...milestones, '0.99'].map((m) => `Version ${m}`),
    );
    const titles = await page.$$eval('#news-list li b', (bs) => bs.map((b) => b.textContent));
    assert.ok(
      titles.some((title) => title.startsWith('Sample: ')),
      titles.join(', '),
    );
    // Chrome: the sample only Firefox has is not listed.
    assert.ok(!titles.includes('Sample: only in Firefox:'), titles.join(', '));

    /** The versions the help's "Show what is new" lists, opened anew. */
    const helpHeadings = async () => {
      await page.click('.help-button');
      await page.waitForSelector('dialog[open]');
      const button = await page.waitForSelector('dialog button[aria-controls="help-news"]');
      // Closed first, if it was left open: it reads the news each time it opens.
      if ((await button.evaluate((b) => b.getAttribute('aria-expanded'))) === 'true') {
        await button.click();
      }
      await button.click();
      await page.waitForSelector('#help-news:not([hidden]) li');
      await frame(page);
      const found = await page.$$eval('#help-news h4', (hs) => hs.map((h) => h.textContent.trim()));
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      return found.join(', ');
    };
    assert.ok(
      await waitFor(
        async () =>
          (await helpHeadings()) ===
          [...milestones, '0.99', '0.98'].map((m) => `Version ${m}`).join(', '),
      ),
      'the help lists the samples while they are on',
    );
    await fresh.setStorage({ devNewsSamples: false });
    assert.ok(
      await waitFor(
        async () => (await helpHeadings()) === milestones.map((m) => `Version ${m}`).join(', '),
      ),
      'without the samples, the help lists the real news only',
    );
    await page.close();
    assert.deepEqual(fresh.errors, []);
  },
);
