/* global chrome -- code run in the extension pages */
// The state filter next to the search, in the real tree view: by keyboard only, from the
// search field on (Tab to the button, Enter opens the menu, arrows and Enter choose), its
// name and a status say the filter that is on, only the entries in that state show, ← and
// → fold and unfold a window it shows, a search narrows it further, and Esc in the search
// clears both. Following the active tab leaves the filter on when a tab it hides comes to the
// front. At 320 px, in English and German, the search bar keeps its buttons inside the
// page; at 320 and 250 px the menu is inside on both sides. Opened again, the menu focuses
// the entry that is on; Enter in the empty search goes through what the filter leaves. In
// forced colours a filter that is on, and following, take the colours of a selection.
// Screenshots of each language at 320 px go to the folder named by SHOTS_DIR, when it is set.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  backupOf,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
let tree;

/** Saved windows: "Reading" (a favorite), "Archive later" with a favorite tab. */
function savedWindows() {
  const backup = backupOf([
    {
      id: 'reading',
      name: 'Reading',
      tabs: [{ id: 'r1', url: 'https://read.example.com/', title: 'Long read' }],
    },
    {
      id: 'later',
      name: 'Archive later',
      tabs: [
        { id: 'l1', url: 'https://later.example.com/a', title: 'Later one' },
        { id: 'l2', url: 'https://later.example.com/b', title: 'Kept favorite' },
      ],
    },
  ]);
  for (const node of backup.nodes) {
    if (node.id === 'reading' || node.id === 'l2') node.favoriteAt = 1;
  }
  return backup;
}

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.setStorage({ language: 'en' });
  await s.send({ type: 'import', target: 'keep', data: savedWindows() });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Archive later'));
  await s.run((url) => chrome.windows.create({ url, focused: false }), pages.url('open-page'));
  await waitFor(async () =>
    (await s.nodes()).some((n) => n.type === 'tab' && n.url === pages.url('open-page')),
  );
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 320, height: 600 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree .row[data-id]');
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** The titles of the rows shown, window names included. */
const shown = () =>
  tree.$$eval('.tree .row[data-id]', (rows) => rows.map((row) => row.textContent.trim()));
const has = (rows, text) => rows.some((row) => row.includes(text));
const button = () => tree.$eval('.state-filter > button', (b) => b.getAttribute('aria-label'));
const status = () => tree.$eval('.search [role="status"]', (region) => region.textContent.trim());

test(
  'the state filter by keyboard, with the search, cleared by Esc',
  { timeout: 120000 },
  async () => {
    await tree.focus('.search input');
    // Tab from the search field reaches the filter (the ✕ shows only while there is a search).
    await tree.keyboard.press('Tab');
    assert.equal(
      await tree.evaluate(() => document.activeElement?.getAttribute('aria-label')),
      'Filter by state',
    );
    await tree.keyboard.press('Enter');
    await tree.waitForSelector('.state-items');
    // The focus is in the menu, on the first entry; two down is "Only saved".
    await tree.keyboard.press('ArrowDown');
    await tree.keyboard.press('ArrowDown');
    await tree.keyboard.press('Enter');
    assert.ok(
      await waitFor(async () => (await button()) === 'Filter by state: Only saved'),
      'the name says the filter',
    );
    assert.equal(await status(), 'Only saved windows and tabs show');
    assert.ok(
      await waitFor(async () => {
        const rows = await shown();
        return has(rows, 'Reading') && has(rows, 'Archive later') && !has(rows, 'open-page');
      }),
      `only the saved windows show: ${JSON.stringify(await shown())}`,
    );

    // The filter shows a window folded as it is: ← and → fold and unfold it, as the twisty does.
    const later = (await s.nodes()).find((n) => n.name === 'Archive later');
    const folded = async () => (await s.nodes()).find((n) => n.id === later.id).collapsed === true;
    assert.equal(await folded(), false);
    await (await tree.waitForSelector(`.row[data-id="${later.id}"] .main`)).focus();
    await tree.keyboard.press('ArrowLeft');
    assert.ok(
      await waitFor(async () => (await folded()) && !has(await shown(), 'Later one')),
      '← folds the window under the filter',
    );
    await tree.keyboard.press('ArrowRight');
    assert.ok(
      await waitFor(async () => !(await folded()) && has(await shown(), 'Later one')),
      '→ unfolds it again',
    );

    // A search finds only what the filter leaves.
    await tree.focus('.search input');
    await tree.keyboard.type('later one');
    assert.ok(
      await waitFor(async () => {
        const rows = await shown();
        return has(rows, 'Later one') && !has(rows, 'Long read');
      }),
      'the search narrows the filter',
    );

    // Esc in the search clears both.
    await tree.keyboard.press('Escape');
    assert.ok(await waitFor(async () => (await button()) === 'Filter by state'), 'filter cleared');
    assert.equal(await tree.$eval('.search input', (input) => input.value), '');
    assert.equal(await status(), 'All entries show again');
    assert.ok(
      await waitFor(async () => has(await shown(), 'open-page')),
      'the open window shows again',
    );
    assert.deepEqual(s.errors, []);
  },
);

test(
  'following the active tab leaves the filter on when a tab it hides comes to the front',
  { timeout: 120000 },
  async () => {
    await tree.evaluate(() => localStorage.setItem('tab-bat:follow-active', 'true'));
    await tree.reload();
    await tree.waitForSelector('.tree .row[data-id]');
    try {
      await tree.click('.state-filter > button');
      await tree.waitForSelector('.state-items');
      // "Only saved"; the saved tab opened comes to the front and is open, so the filter hides it.
      await (await tree.$$('.state-items [role="menuitemradio"]'))[2].click();
      assert.ok(await waitFor(async () => (await button()) === 'Filter by state: Only saved'));
      const later = (await s.nodes()).find((n) => n.title === 'Later one');
      await s.send({ type: 'restore', nodeId: later.id });
      assert.ok(
        await waitFor(async () => (await s.nodes()).find((n) => n.id === later.id)?.chromeTabId),
        'the saved tab opened',
      );
      // Time for the browser to report it as the active tab and for the view to follow it.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      assert.equal(await button(), 'Filter by state: Only saved', 'the filter stays on');
      const rows = await shown();
      assert.ok(
        has(rows, 'Long read') && has(rows, 'Kept favorite') && !has(rows, 'open-page'),
        `only saved entries still show: ${JSON.stringify(rows)}`,
      );
      assert.equal(await tree.$(`.row[data-id="${later.id}"]`), null, 'not the opened tab');
      await tree.focus('.search input');
      await tree.keyboard.press('Escape');
      assert.ok(await waitFor(async () => (await button()) === 'Filter by state'));
    } finally {
      await tree.evaluate(() => localStorage.setItem('tab-bat:follow-active', 'false'));
    }
    assert.deepEqual(s.errors, []);
  },
);

test(
  'at 320 px in English and German: the bar fits; screenshots',
  { timeout: 120000 },
  async () => {
    const dir = process.env.SHOTS_DIR;
    if (dir) mkdirSync(dir, { recursive: true });
    try {
      for (const language of ['en', 'de']) {
        await s.setStorage({ language });
        await tree.setViewport({ width: 320, height: 600 });
        await tree.goto(`${s.base}/tree.html`);
        await tree.waitForSelector('.tree .row[data-id]');
        await tree.click('.state-filter > button');
        await tree.waitForSelector('.state-items');
        // The menu has come in fully: its animation is over.
        await tree.evaluate(() =>
          Promise.all(document.getAnimations().map((animation) => animation.finished)),
        );
        const menu = await tree.evaluate(() => {
          const box = document.querySelector('.state-items').getBoundingClientRect();
          return { left: box.left, right: box.right, width: document.documentElement.clientWidth };
        });
        assert.ok(menu.right <= menu.width, `${language}: the menu stays inside (${menu.right})`);
        assert.ok(menu.left >= 0, `${language}: the menu's left edge is inside (${menu.left})`);
        if (dir) await tree.screenshot({ path: join(dir, `menu-320-${language}.png`) });
        // "Only favorites": the favorite window whole, the favorite tab with its window.
        const items = await tree.$$('.state-items [role="menuitemradio"]');
        await items[3].click();
        assert.ok(
          await waitFor(async () => {
            const rows = await shown();
            return has(rows, 'Kept favorite') && !has(rows, 'Later one') && has(rows, 'Long read');
          }),
          `${language}: only favorites show: ${JSON.stringify(await shown())}`,
        );
        const bar = await tree.evaluate(() => {
          const search = document.querySelector('.search').getBoundingClientRect();
          const outside = [...document.querySelectorAll('.search button')]
            .map((b) => b.getBoundingClientRect())
            .filter((b) => b.width > 0 && (b.right > search.right + 0.5 || b.width < 24));
          return {
            outside: outside.length,
            sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            field: document.querySelector('.search input').getBoundingClientRect().width,
          };
        });
        assert.equal(bar.outside, 0, `${language}: every button of the bar is inside, 24 px wide`);
        assert.equal(bar.sideways, 0, `${language}: no scrolling sideways`);
        assert.ok(bar.field >= 80, `${language}: the search field keeps room (${bar.field} px)`);
        if (dir) await tree.screenshot({ path: join(dir, `favorites-320-${language}.png`) });
        await tree.focus('.search input');
        await tree.keyboard.press('Escape');
        await waitFor(async () => !(await tree.$('.state-filter > button.on')));
      }
    } finally {
      await s.setStorage({ language: 'en' });
    }
    assert.deepEqual(s.errors, []);
  },
);

test(
  'at 320 and 250 px with a tree that scrolls: the menu is inside on both sides',
  { timeout: 120000 },
  async () => {
    // Enough rows for a scrollbar, which takes from the room the menu has.
    const many = backupOf(
      Array.from({ length: 30 }, (_, i) => ({
        id: `many-${i}`,
        name: `Many ${i}`,
        tabs: [{ id: `many-${i}-t`, url: `https://many.example.com/${i}`, title: `Many ${i}` }],
      })),
    );
    await s.send({ type: 'import', target: 'keep', data: many });
    await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Many 29'));
    try {
      for (const language of ['en', 'de']) {
        await s.setStorage({ language });
        for (const width of [320, 250]) {
          await tree.setViewport({ width, height: 500 });
          await tree.goto(`${s.base}/tree.html`);
          await tree.waitForSelector('.tree .row[data-id]');
          await tree.click('.state-filter > button');
          await tree.waitForSelector('.state-items');
          await tree.evaluate(() =>
            Promise.all(document.getAnimations().map((animation) => animation.finished)),
          );
          const seen = await tree.evaluate(() => {
            const menu = document.querySelector('.state-items');
            const box = menu.getBoundingClientRect();
            const cut = [...menu.querySelectorAll('[role="menuitemradio"]')].filter(
              (item) => item.scrollWidth > item.clientWidth + 1,
            );
            return {
              left: box.left,
              right: box.right,
              page: document.documentElement.clientWidth,
              scrolls: document.documentElement.scrollHeight > window.innerHeight,
              cut: cut.length,
              sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            };
          });
          const at = `${language} at ${width} px`;
          assert.ok(seen.scrolls, `${at}: the tree scrolls`);
          assert.ok(seen.left >= 0, `${at}: the menu's left edge is inside (${seen.left})`);
          assert.ok(seen.right <= seen.page, `${at}: its right edge is inside (${seen.right})`);
          assert.equal(seen.cut, 0, `${at}: no entry is cut`);
          assert.equal(seen.sideways, 0, `${at}: no scrolling sideways`);
          await tree.keyboard.press('Escape');
        }
      }
    } finally {
      await s.setStorage({ language: 'en' });
      await tree.setViewport({ width: 320, height: 600 });
    }
    assert.deepEqual(s.errors, []);
  },
);

test(
  'opened again, the menu puts the focus on the entry that is on',
  { timeout: 120000 },
  async () => {
    await tree.goto(`${s.base}/tree.html`);
    await tree.waitForSelector('.tree .row[data-id]');
    await tree.click('.state-filter > button');
    await (await tree.waitForSelector('.state-items [role="menuitemradio"]:nth-child(3)')).click();
    assert.ok(await waitFor(async () => (await button()) === 'Filter by state: Only saved'));
    await tree.focus('.state-filter > button');
    await tree.keyboard.press('Enter');
    await tree.waitForSelector('.state-items');
    await waitFor(() =>
      tree.evaluate(() => document.activeElement?.getAttribute('aria-checked') === 'true'),
    );
    // Enter on it keeps the filter as it is.
    await tree.keyboard.press('Enter');
    await sleep(300);
    assert.equal(await button(), 'Filter by state: Only saved', 'Enter Enter keeps the filter');

    // Enter in the empty search field goes through what the filter leaves.
    await tree.focus('.search input');
    await tree.keyboard.press('Enter');
    assert.ok(
      await waitFor(() =>
        tree.evaluate(() => /^1\//.test(document.querySelector('.search .matches').textContent)),
      ),
      'Enter goes to the first match',
    );
    await tree.keyboard.press('Escape');
    assert.ok(await waitFor(async () => (await button()) === 'Filter by state'));
    assert.deepEqual(s.errors, []);
  },
);

test(
  'in forced colours a filter that is on, and following the active tab, take the colours of a selection',
  { timeout: 120000 },
  async () => {
    await tree.emulateMediaFeatures([{ name: 'forced-colors', value: 'active' }]);
    try {
      await tree.goto(`${s.base}/tree.html`);
      await tree.waitForSelector('.tree .row[data-id]');
      // The headless emulation keeps much of the page's own colours, so what is checked is the
      // rule: the button that is on takes the system's colours of a selection, as a whole.
      const look = (selector) =>
        tree.$eval(selector, (element) => {
          const probe = document.createElement('span');
          probe.style.background = 'Highlight';
          document.body.append(probe);
          const highlight = getComputedStyle(probe).backgroundColor;
          probe.remove();
          const style = getComputedStyle(element);
          return style.forcedColorAdjust === 'none' && style.backgroundColor === highlight
            ? 'selection'
            : 'plain';
        });
      assert.ok(await tree.evaluate(() => matchMedia('(forced-colors: active)').matches));
      // Following first: the button shows only while no filter is on.
      const locate = '.search button[aria-keyshortcuts]';
      const shiftEnter = async () => {
        await tree.focus(locate);
        await tree.keyboard.down('Shift');
        await tree.keyboard.press('Enter');
        await tree.keyboard.up('Shift');
      };
      await tree.mouse.move(0, 0);
      await tree.focus('.search input');
      const followOff = await look(locate);
      await shiftEnter();
      try {
        await tree.waitForSelector(`${locate}.on`);
        await tree.focus('.search input');
        assert.equal(followOff, 'plain');
        assert.equal(await look(locate), 'selection', 'following the active tab');
      } finally {
        await shiftEnter();
        await tree.waitForSelector(`${locate}:not(.on)`);
      }

      await tree.mouse.move(0, 0);
      await tree.focus('.search input');
      const filterOff = await look('.state-filter > button');
      await tree.click('.state-filter > button');
      await (
        await tree.waitForSelector('.state-items [role="menuitemradio"]:nth-child(3)')
      ).click();
      assert.ok(await waitFor(async () => (await button()) === 'Filter by state: Only saved'));
      await tree.mouse.move(0, 0);
      await tree.focus('.search input');
      assert.equal(filterOff, 'plain');
      assert.equal(await look('.state-filter > button'), 'selection', 'the filter that is on');
      await tree.focus('.search input');
      await tree.keyboard.press('Escape');
      assert.ok(await waitFor(async () => (await button()) === 'Filter by state'));
    } finally {
      await tree.emulateMediaFeatures([{ name: 'forced-colors', value: 'none' }]);
    }
    assert.deepEqual(s.errors, []);
  },
);
