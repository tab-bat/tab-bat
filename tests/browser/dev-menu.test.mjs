// The hidden developer menu (decision 0021): hidden in a build for the stores; seven clicks on
// the version (Enter counts too) open it, a note counts down and screen readers hear it; it
// stays on this device. "Show as after this update" brings the line of what is new into the
// tree as a real update does; the line forgets it once shown. A test list for big trees is
// filled after asking, counted, and removed again.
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

/** The settings page in English, at a hash. */
async function settings(hash = '') {
  const page = await s.browser.newPage();
  page.on('pageerror', (error) => s.errors.push(`options: ${error.message}`));
  await page.setViewport({ width: 1000, height: 800 });
  await page.goto(`${s.base}/options.html${hash}`);
  await page.waitForSelector('header .version');
  return page;
}

const navLinks = (page) =>
  page.$$eval('nav a', (links) => links.map((link) => link.textContent.trim()));
const note = (page) => page.$eval('.version-note', (element) => element.textContent.trim());

test(
  'seven clicks on the version open the developer menu; it stays',
  { timeout: 60000 },
  async () => {
    const page = await settings('#developer');
    // Hidden: not in the navigation, and its hash shows the first page.
    assert.ok(!(await navLinks(page)).includes('Developer'));
    assert.equal(await page.$('[data-page="developer"]'), null);
    assert.equal(await page.$eval('[data-page="settings"]', (element) => element.hidden), false);
    assert.equal(
      await page.$eval('.version-note', (element) => element.getAttribute('role')),
      'status',
    );

    // Four clicks with the mouse, then Enter on the version, as from the keyboard.
    for (let i = 0; i < 4; i++) await page.click('header .version');
    assert.equal(await note(page), '3 more clicks to the developer menu.');
    await page.focus('header .version');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert.equal(await note(page), 'One more click to the developer menu.');
    assert.notEqual((await s.storage('devMenu')).devMenu, true);
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () => document.querySelector('[data-page="developer"]')?.hidden === false,
    );
    assert.match(await note(page), /developer menu is open/);
    assert.ok((await navLinks(page)).includes('Developer'));
    assert.ok(await waitFor(async () => (await s.storage('devMenu')).devMenu === true));

    // A hit target big enough.
    const height = await page.$eval('header .version', (b) => b.getBoundingClientRect().height);
    assert.ok(height >= 24, `the version is ${height} px high`);

    // On this device until hidden: a new settings page has it, also narrow, with nothing to
    // scroll sideways, in both languages.
    await page.close();
    for (const language of ['de', 'en']) {
      await s.setStorage({ language });
      const again = await settings('#developer');
      await again.setViewport({ width: 400, height: 700 });
      await again.waitForFunction(
        () => document.querySelector('[data-page="developer"]')?.hidden === false,
      );
      const over = await again.$eval('html', (html) => html.scrollWidth - html.clientWidth);
      assert.ok(over <= 0, `developer menu at 400 px (${language}): ${over} px sideways`);
      await again.close();
    }
    assert.deepEqual(s.errors, []);
  },
);

test(
  '"Show as after this update" brings the line into the tree, once',
  { timeout: 60000 },
  async () => {
    const page = await settings('#developer');
    await page.waitForSelector('#dev-news select');
    const [from, to] = await page.$$('#dev-news select');
    const choices = await from.$$eval('option', (options) => options.map((o) => o.value));
    assert.ok(choices.length >= 2, choices.join(', '));
    await from.select(choices[0]);
    await to.select(choices[1]);
    // The Tab-Bat window opens, as after an update; the line comes there.
    const opened = s.browser.waitForTarget(
      (t) => t.type() === 'page' && t.url().startsWith(`${s.base}/tree.html`),
      { timeout: 20000 },
    );
    await page.$$eval('#dev-news button', (buttons) =>
      buttons.find((button) => button.textContent.trim() === 'Show as after this update').click(),
    );
    const tree = await (await opened).page();
    tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
    await tree.waitForFunction(() => document.querySelector('.news .line')?.textContent.trim(), {
      timeout: 20000,
    });
    assert.equal(await tree.$eval('.news .line', (line) => line.getAttribute('role')), 'status');
    const line = await tree.$eval('.news .line', (element) =>
      element.textContent.replace(/\s+/g, ' ').trim(),
    );
    assert.ok(line.startsWith(`New in ${choices[1]}:`), line);
    assert.ok(
      await waitFor(
        async () => ((await s.storage('newsPendingSince')).newsPendingSince ?? null) === null,
      ),
      'forgotten once shown',
    );
    await page.waitForFunction(() =>
      document.querySelector('#dev-news .waiting')?.textContent.includes('Nothing waits'),
    );
    await tree.close();
    await page.close();
    assert.deepEqual(s.errors, []);
  },
);

test(
  'a test list for big trees: filled after asking, counted, removed again',
  { timeout: 90000 },
  async () => {
    await s.setStorage({ language: 'en' });
    const page = await settings('#developer');
    await page.waitForSelector('#dev-big-tree button');
    /** Clicks the button with this text in a part of the page. */
    const press = (scope, text) =>
      page.$$eval(
        `${scope} button`,
        (buttons, label) => buttons.find((b) => b.textContent.trim() === label).click(),
        text,
      );
    await press('#dev-big-tree', 'Fill a test list: 50 windows, 500 tabs …');
    await page.waitForSelector('dialog[open]');
    await press('dialog[open]', 'Fill');
    assert.ok(
      await waitFor(async () => typeof (await s.storage('devTestList')).devTestList === 'string', {
        timeout: 30000,
      }),
      'the test list is filled',
    );
    const { devTestList } = await s.storage('devTestList');
    const nodes = await s.nodes();
    assert.equal(
      nodes.filter((node) => node.type === 'window' && node.listId === devTestList).length,
      50,
    );
    // Counted, by name.
    await press('#dev-inside', 'Count');
    await page.waitForSelector('#dev-inside table.lists tbody tr');
    const rows = await page.$$eval('#dev-inside table.lists tbody tr', (trs) =>
      trs.map((tr) => [...tr.children].map((cell) => cell.textContent.trim())),
    );
    assert.deepEqual(
      rows.find(([name]) => name === 'Test: many tabs'),
      ['Test: many tabs', '50', '500', '550'],
    );

    await press('#dev-big-tree', 'Remove the test list …');
    await page.waitForSelector('dialog[open]');
    await press('dialog[open]', 'Remove');
    assert.ok(
      await waitFor(async () => ((await s.storage('devTestList')).devTestList ?? null) === null, {
        timeout: 30000,
      }),
      'the test list is removed',
    );
    assert.equal((await s.nodes()).filter((node) => node.listId === devTestList).length, 0);
    await page.close();
    assert.deepEqual(s.errors, []);
  },
);

test(
  '"Include sample news": two made-up versions to pick; hiding the menu switches them off',
  { timeout: 60000 },
  async () => {
    await s.setStorage({ language: 'en' });
    const page = await settings('#developer');
    await page.waitForSelector('#dev-news select');
    const choices = () =>
      page.$eval('#dev-news select', (select) => [...select.options].map((o) => o.value));
    assert.ok(!(await choices()).includes('0.98'));
    const box = await page.waitForSelector('#dev-news input[type="checkbox"]');
    assert.equal(
      await box.evaluate((input) => input.closest('label').textContent.trim()),
      'Include sample news',
    );
    await box.click();
    assert.ok(
      await waitFor(async () => (await s.storage('devNewsSamples')).devNewsSamples === true),
    );
    await page.waitForFunction(() =>
      [...document.querySelector('#dev-news select').options].some((o) => o.value === '0.98'),
    );
    const all = await choices();
    assert.ok(all.includes('0.98') && all.includes('0.99'), all.join(', '));
    // Picked anew: from the oldest, so that one click shows several versions.
    await page.waitForFunction(() => document.querySelector('#dev-news select').value === '0.97');
    // The bigger test list is offered too.
    const fills = await page.$$eval('#dev-big-tree button', (buttons) =>
      buttons.map((b) => b.textContent.trim()),
    );
    assert.ok(fills.includes('Fill a test list: 1,000 windows, 20,000 tabs …'), fills.join(' | '));

    // Hidden: the samples go with the menu.
    await page.$$eval('.hide button', (buttons) => buttons[0].click());
    assert.ok(await waitFor(async () => (await s.storage('devMenu')).devMenu === false));
    assert.equal((await s.storage('devNewsSamples')).devNewsSamples, false);
    await page.close();
    assert.deepEqual(s.errors, []);
  },
);
