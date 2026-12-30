/* global chrome -- code run in the extension pages and its worker */
// The popup of the toolbar button, opened for real in Chrome: the X at the top closes the window
// and keeps it, "This tab" opens in place and leads to the targets with the keyboard and back
// again, a copy of a page opens in the background in the target window, a private page is copied
// only after the yes in the popup itself, and a popup that closes before its answer adds
// nothing. "Show in Tab-Bat" shows the tab in front, also in a collapsed window, in the Tab-Bat
// window and in a side panel that is only opening. The entries earlier versions had on pages are
// gone after an update.
// covers: src/entrypoints/quicklist/App.svelte, src/entrypoints/quicklist/ThisTab.svelte
// covers: src/entrypoints/quicklist/TargetPick.svelte, src/entrypoints/quicklist/ShowIn.svelte
// covers: src/lib/background/link-menu.ts, src/lib/side-panel.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  extensionCopy,
  launch,
  openPopup,
  pageServer,
  pickInPopup,
  popupGone,
  removeTempDirs,
  settled,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.setStorage({ language: 'en' });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** A window with these pages; its browser id. */
const open = (names, { incognito = false } = {}) =>
  s.run(
    (url, i) => chrome.windows.create({ url, incognito: i }).then((w) => w.id),
    names.map((name) => pages.url(name)),
    incognito,
  );
const tabsOf = (windowId) => s.run((id) => chrome.tabs.query({ windowId: id }), windowId);
const windowNode = (windowId) =>
  waitFor(async () =>
    (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId),
  );
const withUrl = async (url) => (await s.nodes()).filter((n) => n.type === 'tab' && n.url === url);
/** What has the focus in a page, by its text or its label. */
const focused = (page) =>
  page.evaluate(() => {
    const at = document.activeElement;
    return at.getAttribute('aria-label') ?? at.textContent.replace(/\s+/g, ' ').trim();
  });

test('the popup', { timeout: 180000 }, async (t) => {
  const officeId = await open(['office']);
  const readingId = await open(['reading-1', 'reading-2']);
  assert.deepEqual(await settled(s, 15000), []);
  const office = await windowNode(officeId);
  const reading = await windowNode(readingId);
  await s.send({ type: 'rename', nodeId: office.id, name: 'Office' });
  await s.send({ type: 'rename', nodeId: reading.id, name: 'Reading' });

  await t.test('the keyboard through "This tab" and back, a step at a time', async () => {
    const popup = await openPopup(s, readingId);
    assert.equal(await focused(popup), 'Find a window', 'the search has the focus');
    // Back from the search over "This tab" with the keyboard only.
    await popup.keyboard.down('Shift');
    await popup.keyboard.press('Tab');
    await popup.keyboard.up('Shift');
    assert.match(await focused(popup), /^This tab reading-/);
    await popup.keyboard.press('Enter');
    await popup.keyboard.press('Tab');
    assert.equal(await focused(popup), 'Move to ›');
    await popup.keyboard.press('Enter');
    await popup.waitForSelector('section');
    assert.equal(await focused(popup), 'Find a target');
    await popup.keyboard.press('Escape');
    await popup.waitForSelector('.this-tab');
    assert.ok(await waitFor(async () => (await focused(popup)) === 'Move to ›'), 'back there');
    await popup.keyboard.press('Escape');
    assert.match(await focused(popup), /^This tab/, 'closed, on its own button');
    // One more Esc is Chrome's own key for closing it, which headless Chrome does not know.
    await popup.evaluate(() => window.close()).catch(() => undefined);
  });

  await t.test('a copy of the page opens in the background; the page stays', async () => {
    const [, tab] = await tabsOf(readingId);
    await s.run((id) => chrome.tabs.update(id, { active: true }), tab.id);
    const popup = await openPopup(s, readingId);
    await pickInPopup(popup, 'copy', 'Office');
    assert.ok(await popupGone(s), 'the popup closes');
    const copy = await waitFor(async () =>
      (await withUrl(tab.url)).find((n) => n.parentId === office.id && n.chromeTabId !== null),
    );
    assert.ok(copy, 'open in Office');
    assert.equal(copy.title, tab.title, "with the tab's title");
    const strip = await tabsOf(officeId);
    assert.equal(strip.find((x) => x.id === copy.chromeTabId)?.active, false, 'in the background');
    assert.ok(
      (await tabsOf(readingId)).some((x) => x.id === tab.id),
      'the page is still open where it was',
    );
  });

  await t.test('a double click adds one copy; Enter held down picks nothing', async () => {
    const copies = async () => (await withUrl(pages.url('reading-2'))).length;
    const before = await copies();
    const popup = await openPopup(s, readingId);
    await popup.focus('.this-tab .lead');
    await popup.keyboard.press('Enter');
    await popup.focus('.this-tab .entries button:nth-of-type(2)');
    // Pressed again without a keyup: what the browser does for a key held down.
    for (let i = 0; i < 4; i++) await popup.keyboard.down('Enter');
    await popup.waitForSelector('section [role="option"]');
    for (let i = 0; i < 4; i++) await popup.keyboard.down('Enter');
    await popup.keyboard.up('Enter');
    await sleep(1000);
    assert.equal(await copies(), before, 'nothing picked');
    const twice = async () => {
      const target = await popup.waitForSelector('section [role="option"]');
      const box = await target.boundingBox();
      const [x, y] = [box.x + 40, box.y + 10];
      await popup.mouse.click(x, y);
      await sleep(120);
      // The popup may close under the second click.
      await popup.mouse.click(x, y, { clickCount: 2 }).catch(() => undefined);
    };
    // The page is in Office since the copy above: asked, and the second click is no answer.
    await twice();
    await popup.waitForSelector('dialog[open]');
    await sleep(500);
    assert.ok(await popup.$('dialog[open]'), 'still asks');
    await popup.keyboard.press('Escape');
    await popup.waitForFunction(() => !document.querySelector('dialog[open]'));
    assert.equal(await copies(), before, 'nothing added yet');
    await s.setStorage({ sayAlreadyThere: false });
    await twice();
    assert.ok(await popupGone(s), 'closed');
    await sleep(1500);
    assert.equal(await copies(), before + 1, 'added once');
    await s.setStorage({ sayAlreadyThere: true });
  });

  await t.test('with several lists and large text the X stays inside', async () => {
    const { lists } = await s.run(() => chrome.storage.local.get('lists'));
    const long = { id: 'long', name: 'A list with a rather long name', archiveSize: 50 };
    await s.setStorage({ lists: [...lists, long] });
    const popup = await openPopup(s, readingId);
    await popup.waitForSelector('.current select');
    const measured = (size) =>
      popup.evaluate((percent) => {
        document.documentElement.style.fontSize = percent;
        const right = (q) => document.querySelector(q).getBoundingClientRect().right;
        return {
          x: right('.close-window') <= right('.popup'),
          name: document.querySelector('.current .name').getBoundingClientRect().width,
        };
      }, size);
    for (const size of ['100%', '200%', '300%']) {
      const { x, name } = await measured(size);
      assert.ok(x, `the X is inside at ${size}`);
      assert.ok(name >= 145, `room for the name at ${size}: ${name}`);
    }
    await popup.evaluate(() => window.close()).catch(() => undefined);
    assert.ok(await popupGone(s));
    await s.setStorage({ lists });
  });

  await t.test('a local file: added like a file link', async () => {
    const dir = tempDir('file');
    writeFileSync(join(dir, 'notes.html'), '<title>Notes</title><p>Notes</p>');
    const fileUrl = pathToFileURL(join(dir, 'notes.html')).href;
    const page = await s.browser.newPage();
    await page.goto(fileUrl);
    const tab = await waitFor(async () =>
      (await s.run(() => chrome.tabs.query({}))).find((x) => x.url === fileUrl),
    );
    assert.ok(tab, 'the extension sees the file tab and its address');
    const popup = await openPopup(s, tab.windowId);
    await pickInPopup(popup, 'copy', 'Office');
    const copy = await waitFor(async () =>
      (await withUrl(fileUrl)).find((n) => n.parentId === office.id && n.chromeTabId !== null),
    );
    assert.equal(copy?.title, 'Notes', 'the copy is in Office and open');
    await page.close();
  });

  await t.test('a private page is copied only after the yes in the popup', async () => {
    const privateId = await open(['private-page'], { incognito: true });
    const url = pages.url('private-page');
    assert.deepEqual(await settled(s, 15000), []);
    // Closed with its question open: that is a no.
    const first = await openPopup(s, privateId);
    assert.ok(await first.$('.current .private'), 'the sign of a private window');
    assert.equal(await first.$('.close-window'), null, 'no X: it is never kept');
    await pickInPopup(first, 'copy', 'Office');
    await first.waitForSelector('dialog[open] button[type="submit"]', { timeout: 10000 });
    assert.equal(await focused(first), 'Cancel');
    // As a click beside it does: the popup goes with its question.
    await first.evaluate(() => window.close()).catch(() => undefined);
    assert.ok(await popupGone(s), 'closed');
    await sleep(1000);
    assert.deepEqual(await withUrl(url), [], 'nothing added without the yes');
    const second = await openPopup(s, privateId);
    await pickInPopup(second, 'copy', 'Office');
    const add = await second.waitForSelector('dialog[open] button[type="submit"]', {
      timeout: 10000,
    });
    await add.click().catch(() => undefined);
    assert.ok(await waitFor(async () => (await withUrl(url)).length === 1), 'added');
    assert.equal((await withUrl(url))[0].parentId, office.id);
    await s.run((id) => chrome.windows.remove(id), privateId);
  });

  await t.test('"Show in Tab-Bat": the tab in front, in a collapsed window too', async () => {
    const [, tab] = await tabsOf(readingId);
    const node = (await s.nodes()).find((n) => n.chromeTabId === tab.id);
    await s.send({ type: 'set-collapsed', nodeId: reading.id, collapsed: true });
    const popup = await openPopup(s, readingId);
    const coming = s.browser.waitForTarget((x) => x.url().includes('/tree.html'), {
      timeout: 10000,
    });
    await popup.click('::-p-text(In the Tab-Bat window)');
    const tree = await (await coming).page();
    const selected = (page) =>
      waitFor(
        () =>
          page.evaluate((id) => {
            const row = document.querySelector(`.row[data-id="${id}"]`);
            const box = row?.getBoundingClientRect();
            return Boolean(
              row?.matches('.selected, .current') && box.bottom > 0 && box.top < innerHeight,
            );
          }, node.id),
        { soft: true },
      );
    assert.ok(await selected(tree), 'its row is selected and in view');
    await s.closeTreeWindow();

    await s.send({ type: 'set-collapsed', nodeId: reading.id, collapsed: true });
    const again = await openPopup(s, readingId);
    await again.click('::-p-text(In the side panel)');
    const panel = await waitFor(async () => {
      const target = s.browser.targets().find((x) => x.url().includes('tree.html?panel=1'));
      return target && ((await target.page()) ?? (await target.asPage()));
    });
    assert.ok(panel, 'the side panel opened');
    assert.ok(await selected(panel), 'and starts at the tab');
    await s.inWorker((id) => chrome.sidePanel.close?.({ windowId: id }), readingId);
  });

  await t.test('the X closes the window and keeps it', async () => {
    const popup = await openPopup(s, readingId);
    const x = await popup.waitForSelector('.close-window');
    assert.equal(await x.evaluate((b) => b.title), 'Close this window and keep it');
    await x.click().catch(() => undefined);
    const kept = await waitFor(async () => {
      const now = (await s.nodes()).find((n) => n.id === reading.id);
      return now?.chromeWindowId === null ? now : undefined;
    });
    assert.ok(kept, 'saved');
    const windows = await s.run(() => chrome.windows.getAll());
    assert.equal(
      windows.some((w) => w.id === readingId),
      false,
      'closed in the browser',
    );
    const urls = (await s.nodes()).map((n) => n.url);
    for (const name of ['reading-1', 'reading-2']) assert.ok(urls.includes(pages.url(name)), name);
  });

  await t.test('entries earlier versions had on pages go when the menu is built', async () => {
    const has = (id) =>
      s.inWorker(
        (entry) =>
          new Promise((resolve) =>
            chrome.contextMenus.update(entry, {}, () => resolve(!chrome.runtime.lastError)),
          ),
        id,
      );
    await s.inWorker(async () => {
      const make = (item) => new Promise((done) => chrome.contextMenus.create(item, done));
      await make({ id: 'tb-pages', title: 'Tab-Bat', contexts: ['page'] });
      await make({ id: 'tb-move', parentId: 'tb-pages', title: 'Old', contexts: ['page'] });
    });
    assert.equal(await has('tb-move'), true, 'there as an earlier version left them');
    // Switched off: gone all the same, with the rest.
    await s.setStorage({ linkMenu: false });
    assert.ok(await waitFor(async () => !(await has('tb-pages'))), 'gone');
    assert.equal(await has('tb-move'), false);
    assert.equal(await has('tb-link'), false);
    await s.setStorage({ linkMenu: true });
    assert.ok(await waitFor(() => has('tb-link')), '"Add link to" is back');
  });

  assert.deepEqual(s.errors, []);
});
