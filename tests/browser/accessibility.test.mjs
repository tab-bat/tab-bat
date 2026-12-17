/* global chrome -- code run in the extension pages */
// The interface without a mouse or eyes: Tab from the toolbar reaches a row of the tree
// (roving tabindex, exactly one row with tabindex 0) and the arrow keys go on from there;
// the clean-up dialog names each copy of a duplicate and says in visible text what "Keep"
// does; a scroll event that comes late does not close the context menu; in the side panel
// the context menu and its lists of choices stay inside the window; the help searches
// itself on Ctrl+F; small windows keep the setup's buttons in view; the settings page "What
// is new" has a heading per version and its links are reached by keys; no settings page
// scrolls sideways at 320 px; what a row's menu does by keys leaves the focus in the tree;
// in forced colors what is on or selected shows.
// covers: src/entrypoints/tree/Cleanup.svelte, src/entrypoints/tree/ContextMenu.svelte
// covers: src/entrypoints/tree/Help.svelte, src/entrypoints/tree/Setup.svelte
// covers: src/entrypoints/tree/keyboard.ts, src/entrypoints/options/App.svelte
// covers: src/entrypoints/options/pages/NewsPage.svelte, src/entrypoints/options/settings.css
// covers: src/lib/ui/menu-place.ts, src/lib/ui/focus.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  chooseByKeys,
  extensionCopy,
  focusRow,
  launch,
  pageServer,
  removeTempDirs,
  settled,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
let tree;

/** Scrolls until a row with this title is in the page (only rows near the view are); its id. */
const findRow = (view, title) =>
  waitFor(async () => {
    const found = await view.evaluate((wanted) => {
      const title = [...document.querySelectorAll('.tree .row .title')].find(
        (element) => element.textContent.trim() === wanted,
      );
      if (title) return title.closest('.row').dataset.id;
      const end = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      window.scrollTo(0, end ? 0 : window.scrollY + window.innerHeight / 2);
      return undefined;
    }, title);
    return found;
  });

const savedTab = (id) => ({ id, url: `https://${id}.example.com/`, title: id });

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  // Two windows with the same address: a duplicate for the clean-up dialog.
  for (const name of ['first', 'second']) {
    await s.run(
      (url) => chrome.windows.create({ url, focused: false }),
      [pages.url('same'), pages.url(name)],
    );
  }
  await settled(s, 15000);
  // The interface in English: the test looks for its labels.
  await s.setStorage({ language: 'en' });
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 500, height: 700 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree .row');
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test('Tab reaches the tree before it leaves the page', { timeout: 60000 }, async () => {
  const stops = await tree.$$eval(
    '[role="treeitem"]',
    (items) => items.filter((item) => item.getAttribute('tabindex') === '0').length,
  );
  assert.equal(stops, 1, 'exactly one row is a tab stop before any click');

  const focused = () =>
    tree.evaluate(() => {
      const element = document.activeElement;
      return {
        role: element?.getAttribute('role') ?? null,
        id: element?.closest('.row')?.getAttribute('data-id') ?? null,
      };
    });
  let reached;
  for (let i = 0; i < 40 && !reached; i++) {
    await tree.keyboard.press('Tab');
    const now = await focused();
    if (now.role === 'treeitem') reached = now;
  }
  assert.ok(reached, 'a row of the tree takes the focus');

  const order = await tree.$$eval('[role="treeitem"]', (items) =>
    items.map((item) => item.closest('.row')?.getAttribute('data-id')),
  );
  assert.ok(order.length > 1, 'several rows');
  await tree.keyboard.press('ArrowDown');
  const next = await focused();
  assert.equal(next.role, 'treeitem');
  assert.equal(next.id, order[order.indexOf(reached.id) + 1], 'the arrow goes on from there');
});

test('the clean-up dialog explains "Keep" and names each copy', { timeout: 60000 }, async () => {
  await tree.click('.menu-button');
  const item = await tree.waitForSelector('.menu-items ::-p-text(Clean up …)');
  await item.click();
  const dialog = await tree.waitForSelector('dialog[aria-labelledby="cleanup-title"][open]');

  const hint = await dialog.$eval('#cleanup-hint', (p) => p.textContent);
  assert.match(hint, /“Keep”/, 'what Keep does is in the visible text');
  const keep = await dialog.$eval('[aria-describedby="cleanup-hint"]', (b) => b.textContent);
  assert.match(keep, /^Keep/);

  const modes = await dialog.$$eval('.modes button', (buttons) =>
    buttons.map((b) => [b.getAttribute('role'), b.getAttribute('aria-pressed')]),
  );
  assert.deepEqual(modes, [
    [null, 'true'],
    [null, 'false'],
  ]);
  const duplicates = await dialog.$('::-p-text(Duplicate tabs)');
  await duplicates.click();
  await dialog.waitForSelector('input[type="radio"][aria-label]');
  const names = await dialog.$$eval('input[type="radio"][aria-label]', (radios) =>
    radios.map((radio) => radio.getAttribute('aria-label')),
  );
  assert.equal(names.length, 2, names.join(' | '));
  assert.equal(new Set(names).size, names.length, `every copy has its own name: ${names}`);
  for (const name of names) assert.match(name, /^Keep copy \d of 2, in .+, (open|saved)/);
  await tree.keyboard.press('Escape');
  assert.deepEqual(s.errors, []);
});

test('a late scroll event does not close the context menu; scrolling does', async () => {
  const menuOpen = () => tree.$('.context-menu').then(Boolean);
  // Clicking scrolls the row into view first; that scroll event can come after the menu opened.
  await tree.click('.tree .row', { button: 'right' });
  await tree.waitForSelector('.context-menu');
  await tree.evaluate(() => window.dispatchEvent(new Event('scroll')));
  // A fixed wait: the menu must not close meanwhile.
  await sleep(100);
  assert.ok(await menuOpen(), 'a scroll event without movement leaves the menu open');
  await tree.evaluate(() => {
    document.body.style.minHeight = '300vh';
    window.scrollBy(0, 50);
  });
  await waitFor(async () => !(await menuOpen()), { timeout: 3000 });
  assert.equal(await menuOpen(), false, 'scrolling the list closes the menu');
  await tree.evaluate(() => {
    window.scrollTo(0, 0);
    document.body.style.minHeight = '';
  });
  assert.deepEqual(s.errors, []);
});

// The key lists of the help and the settings: the keys never broke, so in a narrow place
// (the side panel, a small window, a zoomed page) what the keys do was squeezed or out of
// view. German has the longer key names ("Strg", "Umschalt", "Bild↑").
test(
  'small windows: the key lists fit, in the help and the settings, German and English',
  { timeout: 60000 },
  async () => {
    const sideways = (page, selector) =>
      page.$eval(selector, (element) => element.scrollWidth - element.clientWidth);
    // A failure must not leave German or open pages behind for the tests after it.
    try {
      for (const language of ['de', 'en']) {
        await s.setStorage({ language });
        for (const width of [320, 500]) {
          const page = await s.browser.newPage();
          await page.setViewport({ width, height: 700 });
          await page.goto(`${s.base}/tree.html`);
          await page.waitForSelector('.tree .row');
          await page.click('.help-button');
          await page.waitForSelector('dialog[open] [data-testid="tree-shortcuts"]');
          const over = await sideways(page, 'dialog[open]');
          assert.ok(over <= 0, `help at ${width} px (${language}): ${over} px out of view`);
          // What the keys do is as wide as a few words at least, not a sliver.
          const narrowest = await page.$$eval(
            'dialog[open] [data-testid="tree-shortcuts"] td:last-child',
            (cells) => Math.min(...cells.map((cell) => cell.getBoundingClientRect().width)),
          );
          assert.ok(
            narrowest >= 180,
            `help at ${width} px (${language}): ${narrowest} px for texts`,
          );
          // The states and their explanations: all in one column, wide enough to read, also the
          // clean-up's second and third, which once took the term's column and left a sliver.
          const texts = await page.$$eval('dialog[open] dl dd', (all) =>
            all.map((dd) => {
              const rect = dd.getBoundingClientRect();
              return { left: Math.round(rect.left), width: rect.width };
            }),
          );
          for (const [i, text] of texts.entries()) {
            assert.ok(
              text.left === texts[0].left && text.width >= 180,
              `help at ${width} px (${language}): explanation ${i} at ${text.left} px, ${text.width} px wide`,
            );
          }
          // Wider letters and a wider search field, as with the fonts on Linux (CI): the field
          // once pushed the help 14 px sideways there and not here, and later the browser's
          // address for its shortcuts, unbroken (a wide font where there is one, as there).
          if (width === 320) {
            await page.addStyleTag({
              content:
                '* { letter-spacing: 0.06em !important; font-family: Verdana, "DejaVu Sans", sans-serif !important; } input { font-size: 1.2em !important; }',
            });
            const wider = await sideways(page, 'dialog[open]');
            assert.ok(wider <= 0, `help at ${width} px (${language}), wider letters: ${wider} px`);
          }
          await page.close();
        }
        const options = await s.browser.newPage();
        await options.setViewport({ width: 400, height: 700 });
        await options.goto(`${s.base}/options.html#shortcuts`);
        await options.waitForSelector('[data-page="shortcuts"] [data-testid="tree-shortcuts"]');
        const over = await sideways(options, 'html');
        assert.ok(over <= 0, `settings at 400 px (${language}): ${over} px to scroll sideways`);
        await options.close();
      }
    } finally {
      for (const page of await s.browser.pages()) {
        if (/tree\.html$|options\.html#shortcuts$/.test(page.url()) && page !== tree) {
          await page.close().catch(() => undefined);
        }
      }
      await s.setStorage({ language: 'en' });
    }
    assert.deepEqual(s.errors, []);
  },
);

// The settings page "What is new": a heading per version, its links reached by keys and
// opening the help in the Tab-Bat window, nothing sideways at 400 px in German and English,
// and the line after an update left as it is.
test(
  'settings, What is new: headings per version, links by keys, fits at 400 px',
  { timeout: 60000 },
  async () => {
    const before = (await s.storage('newsPendingSince')).newsPendingSince;
    try {
      for (const language of ['de', 'en']) {
        await s.setStorage({ language });
        const options = await s.browser.newPage();
        options.on('pageerror', (error) => s.errors.push(`options: ${error.message}`));
        await options.setViewport({ width: 400, height: 700 });
        await options.goto(`${s.base}/options.html#news`);
        await options.waitForSelector('[data-page="news"]:not([hidden]) li');
        const over = await options.$eval(
          'html',
          (element) => element.scrollWidth - element.clientWidth,
        );
        assert.ok(over <= 0, `What is new at 400 px (${language}): ${over} px to scroll sideways`);
        const headings = await options.$$eval('[data-page="news"] h3', (hs) =>
          hs.map((h) => h.textContent.trim()),
        );
        assert.ok(headings.length > 0 && headings.every((h) => /^Version \d+\.\d+$/.test(h)));
        // Chrome: the news only Firefox has are not listed.
        const titles = await options.$$eval('[data-page="news"] li b', (bs) =>
          bs.map((b) => b.textContent),
        );
        assert.ok(
          !titles.some((title) => /Firefox container|Tab-Umgebung|Container/.test(title)),
          titles.join(', '),
        );
        if (language === 'en') {
          // Tab reaches the links, each named with its news; Enter opens the help there.
          let named = '';
          for (let i = 0; i < 40 && !named; i++) {
            await options.keyboard.press('Tab');
            named = await options.evaluate(() =>
              document.activeElement?.classList.contains('help-link')
                ? document.activeElement.getAttribute('aria-label')
                : '',
            );
          }
          assert.match(named, /^In the help: /);
          await options.keyboard.press('Enter');
          // Every tree view takes the request (here also the one this file keeps open).
          const helpOpen = async () => {
            for (const page of await s.browser.pages()) {
              if (!page.url().includes('/tree.html')) continue;
              if (await page.$('dialog[open]').catch(() => null)) return true;
            }
            return false;
          };
          assert.ok(await waitFor(helpOpen), 'the help opens in Tab-Bat');
          // Taken by the help: forgotten.
          assert.equal((await s.storage('helpRequest')).helpRequest ?? null, null);
          await tree.evaluate(() => document.querySelector('dialog[open]')?.close());
        }
        await options.close();
      }
    } finally {
      for (const page of await s.browser.pages()) {
        const opened = page !== tree && page.url().includes('/tree.html');
        if (opened || /options\.html#news$/.test(page.url())) {
          await page.close().catch(() => undefined);
        }
      }
      await s.setStorage({ language: 'en' });
    }
    // Only read: what the line after an update has not shown yet is as it was.
    assert.equal((await s.storage('newsPendingSince')).newsPendingSince, before);
    assert.deepEqual(s.errors, []);
  },
);

// The help over the tree: Ctrl+F searched the tree behind it. Its own search, in the
// Tab-Bat window and in the side panel (the same page with ?panel=1).
test('Ctrl+F in the open help searches the help, Enter goes on, Esc clears, then closes', async () => {
  for (const address of ['tree.html', 'tree.html?panel=1']) {
    const page = await s.browser.newPage();
    await page.setViewport({ width: 400, height: 700 });
    await page.goto(`${s.base}/${address}`);
    await page.waitForSelector('.tree .row');
    await page.click('.help-button');
    await page.waitForSelector('dialog[open] #help-copy');
    const state = () =>
      page.evaluate(() => ({
        focus: document.activeElement?.getAttribute('aria-label') ?? null,
        value: document.querySelector('dialog .find input')?.value,
        status: document.querySelector('dialog .found')?.textContent.trim(),
        open: document.querySelector('dialog[open]') !== null,
        parts: [...document.querySelectorAll('dialog section[data-part]')]
          .filter((section) => !section.hidden)
          .map((section) => section.dataset.part),
        current: document.querySelector('[data-help-current]')?.textContent ?? '',
        marked: CSS.highlights.get('help-match')?.size ?? 0,
      }));
    await page.keyboard.down('Control');
    await page.keyboard.press('f');
    await page.keyboard.up('Control');
    let now = await state();
    assert.equal(now.focus, 'Search the help', `${address}: Ctrl+F goes to the help's field`);
    await page.keyboard.type('archive');
    now = await waitFor(async () => {
      const seen = await state();
      return seen.status?.startsWith('Match 1 of') ? seen : undefined;
    });
    assert.ok(now, `${address}: the first match is counted`);
    assert.ok(!now.parts.includes('bugs'), `${address}: parts without a match are hidden`);
    assert.ok(now.marked > 0, `${address}: the words are marked`);
    const first = now.current;
    await page.keyboard.press('Enter');
    now = await state();
    assert.match(now.status, /^Match 2 of/);
    assert.notEqual(now.current, first);
    await page.keyboard.press('Escape');
    now = await state();
    assert.equal(now.value, '', `${address}: Esc clears the field`);
    assert.equal(now.open, true, `${address}: the first Esc leaves the help open`);
    assert.equal(now.marked, 0);
    await page.keyboard.press('Escape');
    const closed = await waitFor(async () => !(await state()).open);
    assert.ok(closed, `${address}: Esc on the empty field closes the help`);
    // The tree's search was never touched.
    assert.equal(await page.$eval('.search input', (input) => input.value), '');
    await page.close();
  }
  assert.deepEqual(s.errors, []);
});

// The side panel in German: "Tab für Tab ›" replaced the menu's entries with longer ones,
// which went past the window's right edge and were cut off with "…".
test(
  'side panel: the tab by tab choices open inside the window, no entry cut off',
  { timeout: 60000 },
  async () => {
    await s.setStorage({ language: 'de' });
    const panel = await s.browser.newPage();
    // A failure must not leave German or the panel behind for the tests after this one.
    try {
      panel.on('pageerror', (error) => s.errors.push(`panel: ${error.message}`));
      await panel.setViewport({ width: 320, height: 600 });
      await panel.goto(`${s.base}/tree.html?panel=1`);
      await panel.bringToFront();
      const row = await panel.waitForSelector('.tree .row.window');
      // At the right edge of the row: the menu has no room to its right.
      const box = await row.boundingBox();
      await panel.mouse.click(box.x + box.width - 4, box.y + box.height / 2, { button: 'right' });
      const item = await panel.waitForSelector('.context-menu ::-p-text(Tab für Tab ›)');
      await item.click();
      await panel.waitForSelector('.context-menu ::-p-text(Nach dem letzten offenen Tab)');
      const fits = () =>
        panel.$eval('.context-menu', (menu) => {
          const box = menu.getBoundingClientRect();
          return {
            inside:
              box.left >= 0 &&
              box.top >= 0 &&
              box.right <= window.innerWidth &&
              box.bottom <= window.innerHeight,
            cut: [...menu.querySelectorAll('button, button *')]
              .filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth)
              .map((e) => e.textContent.trim()),
            entries: menu.querySelectorAll('button').length,
          };
        });
      // The menu is placed again once its new size is measured.
      await waitFor(async () => (await fits()).inside, { timeout: 3000 });
      const result = await fits();
      assert.ok(result.inside, 'the menu is inside the window');
      assert.deepEqual(result.cut, [], 'no entry is cut off');
      assert.equal(result.entries, 4, 'the three choices and back');
    } finally {
      await panel.close();
      await s.setStorage({ language: 'en' });
    }
    assert.deepEqual(s.errors, []);
  },
);

// The menu of a row by keys only: the row moves or goes, and the keyboard (and a screen reader)
// stays in the tree instead of on the page as a whole.
test(
  'the menu of a row by keys: the focus stays in the tree, a move to a target is said',
  { timeout: 120000 },
  async () => {
    const view = await s.browser.newPage();
    view.on('pageerror', (error) => s.errors.push(`view: ${error.message}`));
    await view.setViewport({ width: 500, height: 700 });
    await view.goto(`${s.base}/tree.html`);
    await view.bringToFront();
    const imported = backupOf([
      { id: 'from', name: 'From', tabs: ['m1', 'm2', 'm3', 'm4', 'm5'].map(savedTab) },
      // Between the two, so that the target is out of view.
      {
        id: 'between',
        name: 'Between',
        tabs: Array.from({ length: 60 }, (_, i) => savedTab(`b${i}`)),
      },
      { id: 'goal', name: 'Goal', tabs: ['g1'].map(savedTab) },
    ]);
    for (const node of imported.nodes) if (node.id === 'goal') node.favoriteAt = 1;
    await s.send({ type: 'import', data: imported });
    const titled = async (title) => (await s.nodes()).find((n) => n.title === title);
    const named = async (name) => (await s.nodes()).find((n) => n.name === name);
    const goal = await waitFor(() => named('Goal'));
    const at = () =>
      view.evaluate(() => {
        const active = document.activeElement;
        const box = active.getBoundingClientRect();
        const row = active.closest('.row');
        return {
          row: row?.querySelector('.title')?.textContent.trim() ?? active.tagName,
          inView: box.top >= 0 && box.bottom <= window.innerHeight,
        };
      });
    const onRow = async (title, message) => {
      await waitFor(async () => (await at()).row === title, { soft: true });
      assert.deepEqual(await at(), { row: title, inView: true }, message);
    };
    const openMenu = async () => {
      await view.keyboard.down('Shift');
      await view.keyboard.press('F10');
      await view.keyboard.up('Shift');
      await view.waitForSelector('.context-menu [role="menuitem"]');
    };
    const first = 'With a click (instead of dragging)';
    const move = async (choice) => {
      await openMenu();
      await chooseByKeys(view, { entry: 'Move ›', first, choice });
    };
    try {
      // To a target far below: the row comes into view there, with the focus.
      await focusRow(view, (await titled('m1')).id);
      await move('★ Goal (1)');
      await waitFor(async () => (await titled('m1')).parentId === goal.id);
      await onRow('m1', 'moved to the target: on the moved row');
      assert.equal(
        await view.$eval('.floating [role="status"] span', (e) => e.textContent),
        'Tab moved to “Goal”.',
      );
      // Back up: the tree draws only the rows near the view.
      await view.evaluate(() => window.scrollTo(0, 0));
      await focusRow(view, (await titled('m2')).id);
      await move('To the bottom');
      const last = (await titled('m2')).id;
      await waitFor(async () => (await named('From')).children.at(-1) === last);
      await onRow('m2', 'to the bottom: on the moved row');
      // Deleted: the row after it, as after the Delete key.
      await focusRow(view, (await titled('m3')).id);
      await openMenu();
      // "Delete" is the menu's last entry.
      await view.keyboard.press('End');
      assert.match(await view.evaluate(() => document.activeElement.textContent), /Delete/);
      await view.keyboard.press('Enter');
      await waitFor(async () => (await titled('m3')) === undefined);
      await onRow('m4', 'deleted: on the next row');

      // "Find a target …", left with Esc: back on the row; picked: on the moved row.
      await move('Find a target …');
      await view.waitForSelector('.quick-overlay input:focus');
      const dialog = await view.$eval('.quick-overlay', (overlay) => ({
        role: overlay.getAttribute('role'),
        name: document.getElementById(overlay.getAttribute('aria-labelledby'))?.textContent,
      }));
      assert.deepEqual(dialog, { role: 'dialog', name: 'Where should the entry go?' });
      await view.keyboard.press('Escape');
      await view.waitForFunction(() => !document.querySelector('.quick-overlay'));
      await onRow('m4', 'Esc in the quick list: back on the row');
      await move('Find a target …');
      await view.waitForSelector('.quick-overlay input:focus');
      await view.keyboard.type('Goal');
      await view.waitForFunction(
        () => document.querySelectorAll('.quick-overlay [role="option"]').length === 1,
      );
      await view.keyboard.press('Enter');
      await waitFor(async () => (await titled('m4')).parentId === goal.id);
      await onRow('m4', 'picked: on the moved row');
    } finally {
      await view.close();
    }
    assert.deepEqual(s.errors, []);
  },
);

test('small windows: nothing to scroll sideways, the setup keeps Next in view', async () => {
  await tree.setViewport({ width: 320, height: 600 });
  const sideways = await tree.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(sideways <= 0, `the tree at 320 px scrolls ${sideways} px sideways`);

  // About a 600x500 window at 150 % zoom, with the setup open (the test browser starts
  // without it).
  await tree.setViewport({ width: 450, height: 380 });
  await s.setStorage({ setupPending: true });
  await tree.waitForSelector('.setup footer');
  const steps = await tree.$eval('.setup .step', (e) => Number(/(\d+)\D*$/.exec(e.textContent)[1]));
  for (let step = 1; step < steps; step++) {
    const inView = await tree.$$eval('.setup footer .btn-primary, .setup footer .link', (buttons) =>
      buttons.every((b) => {
        const box = b.getBoundingClientRect();
        return box.height > 0 && box.top >= 0 && box.bottom <= window.innerHeight;
      }),
    );
    assert.ok(inView, `Next and Skip are in view at step ${step}`);
    await tree.click('.setup footer .btn-primary');
  }
  assert.deepEqual(s.errors, []);
});

// The settings at 320 px (a narrow window, large text): no page scrolls sideways, and on "Data
// and devices" the state of each place in "Where your backups are" wraps below its name.
// German and English.
test(
  'settings at 320 px: no page scrolls sideways, the backup overview wraps',
  { timeout: 120000 },
  async () => {
    // A backup in the browser, so that the overview has a state with a time and a count.
    await s.send({ type: 'backup-now' });
    try {
      for (const language of ['en', 'de']) {
        await s.setStorage({ language });
        const options = await s.browser.newPage();
        options.on('pageerror', (error) => s.errors.push(`options: ${error.message}`));
        await options.setViewport({ width: 320, height: 700 });
        for (const page of ['settings', 'data', 'advanced', 'shortcuts', 'news']) {
          await options.goto(`${s.base}/options.html#${page}`);
          await options.waitForSelector('header .setup');
          if (page === 'data') {
            await options.waitForFunction(
              () => document.querySelectorAll('.overview li .state').length > 0,
            );
          }
          const seen = await options.evaluate(() => {
            const width = document.documentElement.clientWidth;
            const outside = [...document.querySelectorAll('header *, .overview li *')]
              .map((element) => element.getBoundingClientRect())
              .filter((box) => box.width > 0 && box.right > width + 0.5);
            return {
              sideways: document.documentElement.scrollWidth - width,
              outside: outside.length,
            };
          });
          const at = `${language}, ${page} at 320 px`;
          assert.equal(seen.sideways, 0, `${at}: no scrolling sideways`);
          assert.equal(seen.outside, 0, `${at}: the header and the backup overview are inside`);
        }
        await options.close();
      }
    } finally {
      await s.setStorage({ language: 'en' });
    }
    assert.deepEqual(s.errors, []);
  },
);

// After "Make private" in Settings → Lists the new key is what comes next: in view, with the
// focus (the button that asked is gone), and its warning wraps instead of being cut off on one
// line by the rule for the lists' names; nothing to scroll sideways. German and English.
test(
  'settings, Make private: the new key in view with the focus, its warning wraps',
  { timeout: 90000 },
  async () => {
    const labels = {
      en: { more: 'More …', make: 'Make private' },
      de: { more: 'Mehr …', make: 'Privat machen' },
    };
    try {
      for (const language of ['en', 'de']) {
        await s.setStorage({ language });
        const name = `Plans ${language}`;
        await s.ask({
          type: 'lists-edit',
          edit: { kind: 'create', id: `plans-${language}`, name, archiveSize: 50 },
        });
        const options = await s.browser.newPage();
        options.on('pageerror', (error) => s.errors.push(`options: ${error.message}`));
        await options.setViewport({ width: 640, height: 700 });
        await options.goto(`${s.base}/options.html#lists`);
        const clickText = (scope, text) =>
          options.waitForFunction(
            (scope, text) => {
              const button = [...document.querySelectorAll(`${scope} button`)].find(
                (b) => b.textContent.trim() === text,
              );
              button?.click();
              return Boolean(button);
            },
            {},
            scope,
            text,
          );
        await options.waitForFunction(
          (name) =>
            [...document.querySelectorAll('#lists li.row .name strong')].some((s) =>
              s.textContent.includes(name),
            ),
          {},
          name,
        );
        await options.evaluate(
          (name, more) =>
            [...document.querySelectorAll('#lists li.row')]
              .find((row) => row.querySelector('.name strong').textContent.includes(name))
              .querySelectorAll('button')
              .forEach((b) => b.textContent.trim() === more && b.click()),
          name,
          labels[language].more,
        );
        await clickText('#lists li.panel', labels[language].make);
        await options.waitForSelector('dialog[open]');
        await clickText('dialog[open]', labels[language].make);
        await options.waitForFunction(() => document.activeElement?.matches('.key[tabindex="-1"]'));
        const seen = await options.evaluate(() => {
          const key = document.activeElement;
          const box = key.getBoundingClientRect();
          return {
            inView: box.top >= 0 && box.bottom <= window.innerHeight + 1,
            lines: key.querySelector('strong').getClientRects().length,
            sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          };
        });
        assert.ok(seen.inView, `the key is in view (${language})`);
        assert.ok(seen.lines > 1, `the warning wraps (${language}): ${seen.lines} line(s)`);
        assert.ok(seen.sideways <= 0, `nothing sideways (${language}): ${seen.sideways} px`);
        await options.close();
      }
    } finally {
      await s.setStorage({ language: 'en' });
    }
    assert.deepEqual(s.errors, []);
  },
);

test(
  'a change from elsewhere after an entry of the menu takes no other row',
  { timeout: 120000 },
  async () => {
    const view = await s.browser.newPage();
    view.on('pageerror', (error) => s.errors.push(`view: ${error.message}`));
    await view.setViewport({ width: 500, height: 500 });
    await view.goto(`${s.base}/tree.html`);
    await view.bringToFront();
    const tabs = Array.from({ length: 40 }, (_, i) => savedTab(`e${i}`));
    await s.send({ type: 'import', data: backupOf([{ id: 'else', name: 'Elsewhere', tabs }]) });
    const look = () =>
      view.evaluate(() => ({
        focus: document.activeElement.closest('.row')?.dataset.id ?? document.activeElement.tagName,
        selected: [...document.querySelectorAll('.row.selected')].map((row) => row.dataset.id),
        y: window.scrollY,
      }));
    const openMenu = async () => {
      await view.keyboard.down('Shift');
      await view.keyboard.press('F10');
      await view.keyboard.up('Shift');
      await view.waitForSelector('.context-menu [role="menuitem"]');
    };
    try {
      for (const scrolled of [true, false]) {
        const id = await findRow(view, scrolled ? 'e1' : 'e2');
        await focusRow(view, id);
        await openMenu();
        await view.evaluate(() => {
          [...document.querySelectorAll('.context-menu [role="menuitem"]')]
            .find((entry) => entry.textContent.includes('Copy address'))
            .focus();
        });
        await view.keyboard.press('Enter');
        await view.waitForFunction(() => !document.querySelector('.context-menu'));
        if (scrolled) await view.evaluate(() => window.scrollBy(0, 60));
        const { y } = await look();
        // As another device or view does it: this view did not ask.
        await s.send({ type: 'delete', nodeId: id });
        assert.ok(
          await view.waitForFunction(
            (gone) => !document.querySelector(`.row[data-id="${gone}"]`),
            {},
            id,
          ),
        );
        // Asserts that nothing comes.
        await sleep(300);
        assert.deepEqual(await look(), { focus: 'BODY', selected: [], y });
      }
    } finally {
      await view.close();
    }
    assert.deepEqual(s.errors, []);
  },
);

test(
  '"Find a target …" with a question: after Cancel and after Yes the focus is on the row',
  { timeout: 120000 },
  async () => {
    const url = pages.url('private-picked');
    const privateId = await s.run(
      (address) => chrome.windows.create({ url: address, incognito: true }).then((w) => w.id),
      url,
    );
    const goal = backupOf([{ id: 'into', name: 'Question goal', tabs: [savedTab('q1')] }]);
    await s.send({ type: 'import', data: goal });
    const view = await s.browser.newPage();
    view.on('pageerror', (error) => s.errors.push(`view: ${error.message}`));
    await view.setViewport({ width: 500, height: 700 });
    await view.goto(`${s.base}/tree.html`);
    await view.bringToFront();
    // Not in the database, as everything of a private window: from the view.
    const id = await findRow(view, 'private-picked');
    const focused = () =>
      view.evaluate(() => document.activeElement.closest('.row')?.dataset.id ?? 'no row');
    const pick = async () => {
      await view.keyboard.down('Shift');
      await view.keyboard.press('F10');
      await view.keyboard.up('Shift');
      await view.waitForSelector('.context-menu [role="menuitem"]');
      const first = 'With a click (instead of dragging)';
      await chooseByKeys(view, { entry: 'Move ›', first, choice: 'Find a target …' });
      await view.waitForSelector('.quick-overlay input:focus');
      await view.keyboard.type('Question goal');
      await view.waitForFunction(
        () => document.querySelectorAll('.quick-overlay [role="option"]').length === 1,
      );
      await view.keyboard.press('Enter');
      await view.waitForSelector('dialog[open]');
    };
    try {
      await focusRow(view, id);
      await pick();
      await view.keyboard.press('Escape');
      await view.waitForFunction(() => !document.querySelector('dialog[open]'));
      await waitFor(async () => (await focused()) === id, { soft: true });
      assert.equal(await focused(), id, 'after Cancel');
      await pick();
      // The question's last button is its yes.
      await view.$$eval('dialog[open] button', (buttons) => buttons.at(-1).focus());
      await view.keyboard.press('Enter');
      await view.waitForFunction(() => !document.querySelector('dialog[open]'));
      assert.notEqual(await focused(), 'no row', 'after Yes');
      const into = (await s.nodes()).find((n) => n.name === 'Question goal').id;
      const moved = await waitFor(async () => {
        const now = (await s.nodes()).find((n) => n.url === url);
        return now?.parentId === into && now;
      });
      await waitFor(async () => (await focused()) === moved.id, { soft: true });
      assert.equal(await focused(), moved.id, 'on the moved row');
    } finally {
      await view.close();
      await s.run((w) => chrome.windows.remove(w).catch(() => undefined), privateId);
    }
    assert.deepEqual(s.errors, []);
  },
);

test(
  'in forced colors a switch that is on, selected rows and the entry of the quick list show',
  { timeout: 120000 },
  async () => {
    const forced = (page, value) =>
      page.emulateMediaFeatures([{ name: 'forced-colors', value: value ? 'active' : 'none' }]);
    // The headless emulation keeps much of the page's own colors, so what is checked is the
    // rule: the system's colors, kept as they are (`forced-color-adjust`).
    const look = (page, selector, pseudo) =>
      page.$eval(
        selector,
        (element, part) => {
          const probe = document.createElement('span');
          probe.style.cssText =
            'forced-color-adjust: none; background: Highlight; color: HighlightText';
          document.body.append(probe);
          const { backgroundColor, color } = getComputedStyle(probe);
          probe.remove();
          const style = getComputedStyle(element, part);
          if (style.forcedColorAdjust !== 'none') return 'plain';
          if (style.backgroundColor === backgroundColor) return 'selection';
          return style.backgroundColor === color ? 'text of a selection' : 'plain';
        },
        pseudo,
      );
    /** The parts of a row whose text does not have the color of a selection's text. */
    const unread = (page, selector) =>
      page.$$eval(`${selector}, ${selector} *:not(input)`, (elements) => {
        const probe = document.createElement('span');
        probe.style.cssText = 'forced-color-adjust: none; color: HighlightText';
        document.body.append(probe);
        const { color } = getComputedStyle(probe);
        probe.remove();
        return elements
          .filter((element) => getComputedStyle(element).color !== color)
          .map((element) => element.outerHTML.slice(0, 80));
      });

    const options = await s.browser.newPage();
    try {
      await forced(options, true);
      // A section with switches of both kinds; only open sections have theirs in the page.
      await options.goto(`${s.base}/options.html#new-tabs`);
      const box = '.settings input[type="checkbox"]:not(.pick)';
      await options.waitForSelector(`${box}:checked`);
      await options.waitForSelector(`${box}:not(:checked)`);
      assert.ok(await options.evaluate(() => matchMedia('(forced-colors: active)').matches));
      assert.equal(await look(options, `${box}:checked`), 'selection', 'on');
      assert.equal(await look(options, `${box}:checked`, '::before'), 'text of a selection');
      assert.equal(await look(options, `${box}:not(:checked)`), 'plain', 'off');
      assert.equal(await look(options, 'nav a.current'), 'selection', 'the page shown');
      assert.equal(await look(options, 'nav a:not(.current)'), 'plain');
    } finally {
      await options.close();
    }

    await tree.bringToFront();
    await forced(tree, true);
    try {
      await tree.goto(`${s.base}/tree.html`);
      const rows = '.tree .row[data-id]';
      await tree.waitForSelector(rows);
      const id = await tree.$eval(rows, (row) => row.dataset.id);
      await focusRow(tree, id);
      await tree.keyboard.down('Shift');
      await tree.keyboard.press('ArrowDown');
      await tree.keyboard.up('Shift');
      await tree.waitForFunction(() => document.querySelectorAll('.row.selected').length > 1);
      await tree.mouse.move(0, 0);
      assert.equal(await look(tree, '.row.selected'), 'selection', 'a selected row');
      assert.equal(await look(tree, `${rows}:not(.selected)`), 'plain');
      assert.deepEqual(await unread(tree, '.row.selected'), []);

      // The quick list in Tab-Bat's small window, the same list as in the tree's.
      await tree.goto(`${s.base}/quicklist.html`);
      await tree.waitForSelector('.entry.highlighted');
      assert.equal(await look(tree, '.entry.highlighted'), 'selection', 'the quick list');
      assert.equal(await look(tree, '.entry:not(.highlighted)'), 'plain');
      assert.deepEqual(await unread(tree, '.entry.highlighted'), []);
    } finally {
      await forced(tree, false);
    }
    assert.deepEqual(s.errors, []);
  },
);
