// The search across all settings pages, in the real browser: the focus really reaches the
// setting on another page and in a section that was shut, and it is in view; the field keeps it
// while the keys move through the matches, and a screen reader has the marked one; Esc brings
// the page back where it was; narrow widths and forced colors.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, removeTempDirs, tempDir, waitFor } from './lib.mjs';

let s;

before(async () => {
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.setStorage({ language: 'en' });
  await s.closeViews();
});
after(async () => {
  await s?.close();
  removeTempDirs();
});

const FIELD = '[role="search"] input';

async function settings(hash = '', viewport = { width: 1100, height: 700 }) {
  const page = await s.browser.newPage();
  page.on('pageerror', (error) => s.errors.push(`options: ${error.message}`));
  await page.setViewport(viewport);
  await page.goto(`${s.base}/options.html${hash}`);
  await page.waitForSelector(FIELD);
  return page;
}

/** Types into the field, and waits until a match has this name. */
async function search(page, text, name) {
  await page.focus(FIELD);
  await page.keyboard.type(text);
  assert.ok(
    await waitFor(() =>
      page.evaluate(
        (wanted) =>
          [...document.querySelectorAll('[role="option"] .name')].some(
            (match) => match.textContent === wanted,
          ),
        name,
      ),
    ),
    `"${text}" finds "${name}"`,
  );
}

/** What has the focus: its setting's text, and whether it is in view. */
const focused = (page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    const { top, bottom } = element.getBoundingClientRect();
    return {
      tag: element.tagName,
      type: element.type,
      text: (element.closest('label, fieldset') ?? element).textContent,
      page: element.closest('[data-page]')?.dataset.page,
      inView: bottom > top && top >= 0 && bottom <= innerHeight,
      ring: element.matches(':focus-visible'),
    };
  });

test('by keys: to a setting on another page, in a shut section, with the focus in view', async () => {
  const page = await settings();
  await search(page, 'backups to', 'Backups to keep');
  await page.keyboard.press('Enter');
  assert.ok(await waitFor(async () => (await focused(page)).type === 'number'));
  const now = await focused(page);
  assert.equal(now.page, 'data');
  assert.ok(now.text.includes('Backups to keep'));
  assert.ok(now.inView, 'in view');
  assert.ok(now.ring, 'with the focus ring');
  assert.equal(await page.evaluate(() => location.hash), '#data');

  // A click on a match does the same; a section's match gives its title the focus.
  await search(page, 'cloud', 'Storage location');
  // That match, not the first: "WebDAV (Nextcloud …)" has the word in its name, too.
  await page.evaluate(() =>
    [...document.querySelectorAll('[role="option"]')]
      .find((option) => option.querySelector('.name')?.textContent === 'Storage location')
      .click(),
  );
  assert.ok(await waitFor(async () => (await focused(page)).tag === 'BUTTON'));
  const title = await focused(page);
  assert.ok(title.text.includes('Storage location'), title.text);
  assert.ok(title.inView);
  await page.close();
});

test('the field keeps the focus, and a screen reader has the marked match', async () => {
  const page = await settings();
  await search(page, 'private', 'Private windows');
  const field = async () => {
    const tree = await page.accessibility.snapshot({ root: await page.$(FIELD) });
    const marked = await page.evaluate(
      (selector) =>
        document.getElementById(
          document.querySelector(selector).getAttribute('aria-activedescendant'),
        )?.textContent,
      FIELD,
    );
    return { role: tree.role, name: tree.name, focused: tree.focused, marked };
  };
  const first = await field();
  assert.deepEqual(
    [first.role, first.name, first.focused],
    ['combobox', 'Search the settings', true],
  );
  assert.match(first.marked, /^\s*Private windows/);
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  const later = await field();
  assert.equal(later.focused, true);
  assert.notEqual(later.marked, first.marked);
  assert.ok(
    await waitFor(() =>
      page.$eval('.matches [role="status"]', (e) => /^\s*\d+ matches/.test(e.textContent)),
    ),
    'the number is said',
  );
  await page.close();
});

test('Esc brings the page back where it was', async () => {
  const page = await settings('#data', { width: 1100, height: 400 });
  await page.evaluate(() => window.scrollTo(0, 250));
  const before = await page.evaluate(() => scrollY);
  assert.ok(before > 100, 'scrolled');
  // Not by `focus()`, which could scroll: the field stays in view beside the page.
  await page.click(FIELD);
  await page.keyboard.type('colors');
  assert.ok(await waitFor(() => page.evaluate(() => scrollY === 0)), 'the matches from the top');
  await page.keyboard.press('Escape');
  assert.ok(await waitFor(() => page.evaluate((y) => scrollY === y, before)));
  assert.equal((await focused(page)).type, 'search');
  await page.close();
});

test('at 320 px and in German: nothing sideways, matches and none', async () => {
  await s.setStorage({ language: 'de' });
  try {
    const page = await settings('', { width: 320, height: 700 });
    const sideways = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    await search(page, 'schluessel', 'Schlüssel, der den Speicherort verschlüsselt');
    assert.equal(await sideways(), 0);
    await page.keyboard.type('xyz');
    assert.ok(
      await waitFor(() =>
        page.$eval('.matches [role="status"]', (e) => e.textContent.includes('Keine Treffer')),
      ),
    );
    assert.equal(await sideways(), 0);
    await page.close();
  } finally {
    await s.setStorage({ language: 'en' });
  }
});

test('forced colors: the marked match has an outline, the words found a line', async () => {
  const page = await settings();
  await page.emulateMediaFeatures([{ name: 'forced-colors', value: 'active' }]);
  await search(page, 'animations', 'Animations');
  const look = await page.evaluate(() => {
    const style = (selector) => getComputedStyle(document.querySelector(selector));
    return [style('.match.current').outlineStyle, style('.match mark').textDecorationLine];
  });
  assert.deepEqual(look, ['solid', 'underline']);
  await page.close();
  assert.deepEqual(s.errors, []);
});
