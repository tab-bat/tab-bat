/* global chrome -- code run in the extension pages */
// Labs (experiments in the settings) and the tree view, which graduated from it: "Advanced"
// shows Labs with its switches and choices (an option this version does not have shows as the
// default), "Reset settings" offers Labs as a part of its own and puts every experiment back,
// and the page still ends with "Reset settings" and "Start over"; the tree keeps only the
// rows near the view in the page (it is a virtual list), while the keyboard, the search and the sticky head go on
// working. Also: selecting the overview text in the toolbar does not scroll the list away
// (Chrome scrolls while a text selection is near the edge), the scrollbar still drags, and a
// double-click opens the entry under its first press when the list moved before the second.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  removeTempDirs,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

const WINDOWS = 60;
const TABS = 10;

let s;

before(async () => {
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  const windows = Array.from({ length: WINDOWS }, (_, w) => ({
    id: `w${w}`,
    tabs: Array.from({ length: TABS }, (_, i) => ({
      id: `w${w}t${i}`,
      url: `https://site${i}.example.com/${w}-${i}`,
      title: `Story ${w}-${i}`,
    })),
  }));
  await s.send({ type: 'import', data: backupOf(windows) });
  await until(async () => (await s.nodes()).length > WINDOWS * (TABS + 1), {
    timeout: 60000,
    every: 500,
  });
  // The interface in English: the test looks for its labels.
  await s.setStorage({ language: 'en' });
  // The settings page the session sends from reloads in the new language: a new one is
  // opened when needed.
  await s.closeViews();
});
after(async () => {
  await s?.close();
  removeTempDirs();
});

/** A tree view, once its rows are there. */
async function openTree() {
  const tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 500, height: 700 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree .row');
  return tree;
}

/** Waits for a check to hold, and fails the test if it does not in time. */
async function until(check, options) {
  assert.ok(await waitFor(check, options), String(check));
}

/**
 * Waits until the page stopped scrolling by itself (rows measured late move it a little):
 * the same place for ten frames in a row.
 */
const steady = (page) =>
  page.evaluate(
    () =>
      new Promise((done) => {
        let last = window.scrollY;
        let same = 0;
        const look = () => {
          same = window.scrollY === last ? same + 1 : 0;
          last = window.scrollY;
          if (same >= 10) done();
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
  );

const frame = (page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));

test(
  'Labs on "Advanced": switches and choices, reset with the settings',
  { timeout: 60000 },
  async () => {
    // Choices stored by an older version (both experiments of 0.48) and an option this version
    // does not have (1.5, dropped again) change nothing: they show and count as their defaults.
    await s.setStorage({
      labs: { virtualTree: false, skipOffscreen: true, dropPlaces: 'block', dropGap: true },
    });
    const page = await s.browser.newPage();
    page.on('pageerror', (error) => s.errors.push(`options: ${error.message}`));
    // A link to the reset opens "Advanced" with that section opened.
    await page.goto(`${s.base}/options.html#reset-settings`);
    await page.waitForSelector('[data-page="advanced"] #reset-settings .body');
    const sections = await page.$$eval('main section[id]', (all) =>
      all.filter((one) => !one.classList.contains('sub')).map((one) => one.id),
    );
    assert.ok(sections.includes('labs'), `a Labs section (${sections})`);
    assert.deepEqual(
      sections.slice(-2),
      ['reset-settings', 'start-over'],
      '"Advanced" ends with "Reset settings", then "Start over"',
    );
    await page.goto(`${s.base}/options.html#labs`);
    await page.waitForSelector('#labs [data-lab="dropPlaces"]');
    // A choice: a select with its name as its label, its options numbered.
    const choice = await page.$eval('#labs select[data-lab="dropPlaces"]', (select) => ({
      value: select.value,
      label: select.closest('label').textContent,
      options: [...select.options].map((option) => option.textContent.trim()),
    }));
    assert.equal(choice.value, 'off', 'an unknown option shows as the default');
    assert.match(choice.label, /1 – Drop spots around the pointer/);
    assert.deepEqual(
      choice.options.map((text) => text.split(' ')[0]),
      ['1.0', '1.1', '1.2', '1.3', '1.4', '1.6', '1.7'],
    );
    // The target block: a choice of its own, numbered 8.
    const block = await page.$eval('#labs select[data-lab="dropBlock"]', (select) => ({
      label: select.closest('label').textContent,
      options: [...select.options].map((option) => option.textContent.trim()),
    }));
    assert.match(block.label, /8 – Target block/);
    assert.deepEqual(block.options, [
      '8.0 Off',
      '8.1 Tint, delayed and soft',
      '8.2 Bar at the indent',
      '8.3 Bar and light tint',
    ]);
    for (const id of [
      'dropChip',
      'dropFold',
      'titlesParallel',
      'titlesPrivate',
      'markFollowsFront',
    ]) {
      assert.ok(await page.$(`#labs input[data-lab="${id}"]`), `${id} is a switch`);
    }
    // Tab-Bat may use private windows here: the switch for titles in one can be used.
    assert.equal(
      await page.$eval('#labs input[data-lab="titlesPrivate"]', (box) => box.disabled),
      false,
    );
    // A switch, with its stored choice.
    assert.ok(await page.$eval('#labs input[data-lab="dropGap"]', (box) => box.checked));
    // Choosing stores the option, only that.
    await page.select('#labs select[data-lab="dropPlaces"]', 'two');
    await until(async () => (await s.storage('labs')).labs.dropPlaces === 'two');
    // "Reset settings" offers Labs as a part of its own, and puts every experiment back.
    await page.goto(`${s.base}/options.html#reset-settings`);
    await page.waitForSelector('[data-page="advanced"] #reset-settings .body');
    const parts = await page.$$eval('#reset-settings .body label', (labels) =>
      labels.map((one) => one.textContent.trim()),
    );
    assert.ok(parts.includes('Labs'), `Labs to reset (${parts})`);
    await page.evaluate(() => {
      const labs = [...document.querySelectorAll('#reset-settings .body label')].find(
        (one) => one.textContent.trim() === 'Labs',
      );
      labs.querySelector('input').click();
    });
    await page.click('#reset-settings .btn-danger');
    await page.waitForSelector('dialog[open] button[type="submit"]');
    await page.click('dialog[open] button[type="submit"]');
    await until(async () => Object.keys((await s.storage('labs')).labs ?? {}).length === 0);
    assert.deepEqual(s.errors, []);
    await page.close();
    await s.setStorage({ labs: {} });
  },
);

test('the tree keeps only the rows near the view', { timeout: 120000 }, async () => {
  const nodes = await s.nodes();
  const idOf = (title) => nodes.find((node) => node.title === title).id;
  const lastTab = idOf(`Story ${WINDOWS - 1}-${TABS - 1}`);
  const nearLast = idOf(`Story ${WINDOWS - 1}-${TABS - 2}`);
  const match = idOf('Story 7-3');
  const tree = await openTree();
  // The first two rows: the first window and its first tab.
  const [firstWindow, firstTab] = await tree.$$eval('.tree .row[data-id]', (all) =>
    all.slice(0, 2).map((row) => row.dataset.id),
  );
  const rows = () => tree.$$eval('.tree .row[data-id]', (all) => all.length);
  const all = WINDOWS * (TABS + 1);
  assert.ok((await rows()) < all / 3, `only some rows in the page (${await rows()} of ${all})`);
  // The list is as tall as with all rows: the gaps stand for the others.
  const height = await tree.evaluate(() => document.documentElement.scrollHeight);
  assert.ok(height > all * 20, `the page is as tall as the whole tree (${height} px)`);

  // Screen readers learn each row's place among its siblings.
  const first = await tree.$eval('.tree [role="treeitem"]', (item) => ({
    level: item.getAttribute('aria-level'),
    size: item.getAttribute('aria-setsize'),
    pos: item.getAttribute('aria-posinset'),
  }));
  const windows = (await s.nodes()).filter((node) => node.type === 'window').length;
  assert.deepEqual(first, { level: '1', size: String(windows), pos: '1' });
  const stops = await tree.$$eval(
    '[role="treeitem"]',
    (items) => items.filter((item) => item.getAttribute('tabindex') === '0').length,
  );
  assert.equal(stops, 1, 'exactly one row is a tab stop');

  // Scrolled to the end: the last rows are drawn there.
  await tree.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await until(async () =>
    tree.evaluate((id) => Boolean(document.querySelector(`.row[data-id="${id}"]`)), lastTab),
  );
  // The sticky head names the window whose tabs are in view, when its own row is above.
  await tree.evaluate((id) => {
    const row = document.querySelector(`.row[data-id="${id}"]`);
    const edge = document.querySelector('.top').getBoundingClientRect().bottom;
    window.scrollBy(0, row.getBoundingClientRect().top - edge - 60);
  }, nearLast);
  await until(async () =>
    tree.evaluate(
      (id) =>
        document.querySelector('.sticky') !== null &&
        Boolean(document.querySelector(`.row[data-id="${id}"]`)),
      nearLast,
    ),
  );

  // The keyboard: Home goes to the first row, far out of view; it is drawn and has the focus.
  await tree.click(`.row[data-id="${nearLast}"] .main`);
  await tree.keyboard.press('Home');
  await until(async () =>
    tree.evaluate((id) => document.activeElement?.closest('.row')?.dataset.id === id, firstWindow),
  );
  await frame(tree);
  assert.ok(
    await tree.evaluate(() => window.scrollY < 200),
    'the first row came into view with the focus',
  );
  await tree.keyboard.press('ArrowDown');
  await until(async () =>
    tree.evaluate((id) => document.activeElement?.closest('.row')?.dataset.id === id, firstTab),
  );
  // The focused row stays in the page while it is far out of view.
  await tree.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
  // A fixed wait: the focused row must not leave the page meanwhile.
  await sleep(300);
  assert.ok(await tree.$(`.row[data-id="${firstTab}"]`), 'the focused row stays in the page');

  // The search: only the matches are rows, and clearing it brings all back.
  await tree.type('.search input', 'Story 7-3');
  await until(async () =>
    tree.evaluate(
      (id) =>
        Boolean(document.querySelector(`.row[data-id="${id}"]`)) &&
        // "Story 7-3", "Story 17-3" … with their windows.
        document.querySelectorAll('.tree .row[data-id]').length === 12,
      match,
    ),
  );
  await tree.click('.clear-search');
  await until(async () => (await rows()) > 20);
  assert.deepEqual(s.errors, []);
  await tree.close();
});

test('selecting the overview text does not scroll the list', { timeout: 60000 }, async () => {
  const tree = await openTree();
  await tree.bringToFront();
  await tree.evaluate(() => window.scrollTo(0, 3000));
  await steady(tree);
  const scrolled = await tree.evaluate(() => window.scrollY);
  const box = await tree.$eval('.overview', (element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.left, y: rect.top + rect.height / 2, width: rect.width };
  });
  // Whether a text selection began: Chrome on Linux may drop it again on release.
  await tree.evaluate(() => {
    window.__selectStarted = false;
    document.addEventListener('selectstart', () => (window.__selectStarted = true), {
      once: true,
    });
  });
  // Along the text, and up beyond the edge of the page: Chrome scrolled to the top here.
  await tree.mouse.move(box.x + 2, box.y);
  await tree.mouse.down();
  for (let i = 1; i <= 15; i++) {
    await tree.mouse.move(box.x + 2 + (i * box.width) / 15, box.y - i);
    // At the pace of a hand: the page must not scroll meanwhile.
    await sleep(30);
  }
  // A fixed wait: the page must not scroll while the button is held.
  await sleep(300);
  await tree.mouse.up();
  assert.equal(await tree.evaluate(() => window.scrollY), scrolled);
  assert.ok(await tree.evaluate(() => window.__selectStarted), 'a text selection began');

  // The scrollbar still drags (its press is outside the toolbar).
  const width = await tree.evaluate(() => window.innerWidth);
  await tree.evaluate(() => window.scrollTo(0, 0));
  await until(async () => tree.evaluate(() => window.scrollY === 0));
  // The rows at the top drawn, so that the page is laid out before the press.
  await frame(tree);
  await frame(tree);
  await tree.mouse.click(box.x + 2, box.y);
  await tree.mouse.move(width - 7, 25);
  await tree.mouse.down();
  await tree.mouse.move(width - 7, 300, { steps: 10 });
  await tree.mouse.up();
  await until(async () => tree.evaluate(() => window.scrollY > 1000));
  await tree.close();
});

// The list may move between the two presses of a double-click (the background woke up as
// the window came to the front, and the list followed the active tab): the entry under the
// first press opens, not the one that moved under the second.
test('a double-click opens the entry of its first press', { timeout: 90000 }, async () => {
  const nodes = await s.nodes();
  const nodeOf = (id) => nodes.find((node) => node.id === id);
  const opened = async () =>
    (await s.windows()).flatMap((w) => w.tabs.map((tab) => tab.pendingUrl || tab.url));
  for (const scrolled of [3000, 6000]) {
    const tree = await openTree();
    await tree.evaluate((y) => window.scrollTo(0, y), scrolled);
    await sleep(300);
    // A saved tab in the middle of the view.
    const rows = await tree.$$eval('.tree .row[data-id]', (all) =>
      all.map((row) => {
        const rect = row.getBoundingClientRect();
        return { id: row.dataset.id, x: rect.left + 60, y: rect.top + rect.height / 2 };
      }),
    );
    const first = rows.find((row) => row.y > 300 && nodeOf(row.id)?.type === 'tab');
    assert.ok(first, 'a tab row in view');
    const rowAt = () =>
      tree.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.closest('.row')?.dataset.id,
        first,
      );
    assert.equal(await rowAt(), first.id);
    await tree.mouse.move(first.x, first.y);
    await tree.mouse.down({ clickCount: 1 });
    await tree.mouse.up({ clickCount: 1 });
    // The list moves by a few rows before the second press.
    await tree.evaluate(() => window.scrollBy(0, 80));
    await frame(tree);
    const second = await rowAt();
    assert.ok(second && second !== first.id, 'another row under the pointer now');
    await tree.mouse.down({ clickCount: 2 });
    await tree.mouse.up({ clickCount: 2 });

    const url = nodeOf(first.id).url;
    await until(async () => (await opened()).includes(url), { timeout: 10000 });
    assert.ok(!(await opened()).includes(nodeOf(second)?.url), 'not the row of the second press');
    await tree.close();
    await s.run(async (address) => {
      for (const w of await chrome.windows.getAll({ populate: true })) {
        if (w.tabs.some((tab) => (tab.pendingUrl || tab.url) === address)) {
          await chrome.windows.remove(w.id);
        }
      }
    }, url);
  }
  assert.deepEqual(s.errors, []);
});
