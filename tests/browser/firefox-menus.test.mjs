/* global chrome -- code run in the extension pages */
// Firefox's menus for extensions (`menus`), as Firefox shows them: "Tab-Bat: Add link to ›" in
// the menu on a link, opened with a real right-click on a page (headless too). Firefox says on
// which tab the menu opens (`menus.onShown`): in a private window every target gets ⚠, back
// in a normal window none; the open windows' entries count their tabs. "Tab-Bat: Add this
// page to ›" on the page itself, with the same targets and marks. And the entries in the menu
// of the tab strip, which Chrome does not let extensions into: a new tab below the tab, and
// "Add this page to" for that tab, both under "Tab-Bat ›" (Firefox's own submenu for an
// extension with more than one entry there).
// The menus are read and clicked in Firefox's own window (see firefox.mjs); the menu of the tab
// strip is opened there by script, as BiDi has no pointer on Firefox's own interface.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pageServer, removeTempDirs, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
let s;
const skip = firefoxSkip();

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
  // The interface in English: the test reads the menu's labels.
  await s.setStorage({ language: 'en' });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** A window with these pages, named in the tree; its browser id. */
async function namedWindow(name, urls, { incognito = false } = {}) {
  const windowId = await s.run(
    (u, i) => chrome.windows.create({ url: u, incognito: i }).then((w) => w.id),
    urls,
    incognito,
  );
  const node = await waitFor(async () => {
    const nodes = incognito ? await s.viewNodes() : await s.nodes();
    const window = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    const tabs = nodes.filter((n) => n.type === 'tab' && n.parentId === window?.id);
    return tabs.length === urls.length ? window : undefined;
  });
  assert.ok(node, `${name} is in the tree with its tabs`);
  await s.send({ type: 'rename', nodeId: node.id, name });
  return windowId;
}

/** The page at this address, with a link on it, as puppeteer drives it. */
async function linkPage(url) {
  const page = await waitFor(async () => (await s.browser.pages()).find((p) => p.url() === url));
  assert.ok(page, `the page ${url} to right-click on`);
  await page.evaluate((href) => {
    const link = document.createElement('a');
    link.id = 'link';
    link.href = href;
    link.textContent = 'A linked page';
    link.style.cssText = 'display:block;font-size:40px';
    document.body.prepend(link);
  }, pages.url('linked'));
  return page;
}

/**
 * Right-clicks the link (or, with `selector`, another element of the page) and waits until the
 * menu shows entries that pass `check`.
 */
async function menuOnLink(page, check, selector = '#link') {
  await s.closeMenus();
  await page.bringToFront();
  await page.click(selector, { button: 'right' });
  // Firefox shows the menu first and Tab-Bat builds it again after `onShown`: waited for.
  let last;
  const shown = await waitFor(async () => {
    last = await s.shownPageMenu();
    return last && check(last.labels) ? last : undefined;
  });
  assert.ok(
    shown,
    last
      ? `the menu as expected (last seen: ${JSON.stringify(last)})`
      : 'the menu on the link did not open (no window of Firefox shows it)',
  );
  return shown;
}

const targets = (labels) =>
  labels.filter((l) => / \(\d+\)$/.test(l) && !l.startsWith('Tab-Bat: Add'));

/** A spot of the page away from the link, for the menu on the page itself. */
async function blankSpot(page) {
  await page.evaluate(() => {
    const spot = document.createElement('div');
    spot.id = 'spot';
    spot.style.cssText = 'height:120px';
    spot.textContent = ' ';
    document.body.append(spot);
  });
  return '#spot';
}

test('Firefox: the link menu and the tab strip menu', { timeout: 180000, skip }, async (t) => {
  const normalUrls = ['a', 'b', 'c'].map((p) => pages.url(`menu-normal-${p}`));
  const privateUrl = pages.url('menu-private');
  const normalId = await namedWindow('Normal three', normalUrls);
  await namedWindow('Private one', [privateUrl], { incognito: true });
  const normalPage = await linkPage(normalUrls[0]);
  const privatePage = await linkPage(privateUrl);

  await t.test('on a link in a normal window: the targets with their tab counts', async () => {
    const shown = await menuOnLink(normalPage, (labels) => labels.includes('Normal three (3)'));
    assert.equal(shown.private, false);
    assert.equal(shown.labels[0], 'Tab-Bat: Add link to');
    assert.ok(shown.labels.includes('Find a target …'), shown.labels.join(' | '));
    assert.ok(
      shown.labels.every((l) => !l.includes('⚠')),
      `no ⚠ in a normal window: ${shown.labels.join(' | ')}`,
    );
    assert.ok(
      !shown.labels.some((l) => l.startsWith('Private one')),
      'the private window is no target',
    );
    await s.closeMenus();
  });

  await t.test('on a link in a private window: ⚠ on every target', async () => {
    const shown = await menuOnLink(privatePage, (labels) => labels.includes('⚠ Normal three (3)'));
    assert.equal(shown.private, true);
    const marked = targets(shown.labels);
    assert.ok(marked.length >= 1, shown.labels.join(' | '));
    assert.ok(
      marked.every((l) => l.startsWith('⚠ ')),
      `every target marked: ${shown.labels.join(' | ')}`,
    );
    await s.closeMenus();
  });

  await t.test('back in the normal window, the marks are gone again', async () => {
    const shown = await menuOnLink(normalPage, (labels) => labels.includes('Normal three (3)'));
    assert.ok(
      shown.labels.every((l) => !l.includes('⚠')),
      shown.labels.join(' | '),
    );
    await s.closeMenus();
  });

  await t.test('on the page itself: "Add this page to", not "Add link to"', async () => {
    const spot = await blankSpot(normalPage);
    const shown = await menuOnLink(
      normalPage,
      (labels) => labels.includes('Normal three (3)'),
      spot,
    );
    assert.equal(shown.labels[0], 'Tab-Bat: Add this page to', shown.labels.join(' | '));
    assert.ok(!shown.labels.includes('Tab-Bat: Add link to'), shown.labels.join(' | '));
    assert.ok(shown.labels.includes('Find a target …'), shown.labels.join(' | '));
    assert.ok(
      shown.labels.every((l) => !l.includes('⚠')),
      shown.labels.join(' | '),
    );
    await s.closeMenus();
  });

  await t.test('on a private page: ⚠ on every target of "Add this page to"', async () => {
    const spot = await blankSpot(privatePage);
    const shown = await menuOnLink(
      privatePage,
      (labels) => labels.includes('⚠ Normal three (3)'),
      spot,
    );
    assert.equal(shown.private, true);
    assert.equal(shown.labels[0], 'Tab-Bat: Add this page to');
    const marked = targets(shown.labels);
    assert.ok(marked.length >= 1 && marked.every((l) => l.startsWith('⚠ ')), shown.labels.join());
    await s.closeMenus();
  });

  await t.test('the tab strip menu: a new tab below the tab, and the page to add', async () => {
    const window = await s.chromeWindowWith(normalUrls[0]);
    const labels = await s.openTabMenu(window, 0);
    assert.deepEqual(labels.slice(0, 3), [
      ' > Tab-Bat',
      'Tab-Bat > New tab below',
      'Tab-Bat > Tab-Bat: Add this page to',
    ]);
    assert.ok(labels.includes('Tab-Bat: Add this page to > Find a target …'), labels.join(' | '));
    const first = (await s.nodes()).find((n) => n.type === 'tab' && n.url === normalUrls[0]);
    assert.equal(await s.clickTabMenu(window, 'New tab below'), true);
    const below = await waitFor(async () =>
      (await s.nodes()).find((n) => n.type === 'tab' && n.parentId === first.id),
    );
    assert.ok(below, 'the new tab is below the tab in the tree');
    const tabs = await s.run((id) => chrome.tabs.query({ windowId: id }), normalId);
    const index = tabs.findIndex((tab) => tab.id === below.chromeTabId);
    assert.equal(index, 1, 'and right after it in the browser');
    assert.equal(tabs.length, normalUrls.length + 1);
  });

  await t.test('the tab strip menu adds that tab’s page, which stays where it is', async () => {
    const window = await s.chromeWindowWith(normalUrls[0]);
    const url = normalUrls[2];
    const strip = await s.run((id) => chrome.tabs.query({ windowId: id }), normalId);
    const index = strip.findIndex((tab) => tab.url === url);
    const before = strip.length;
    await s.closeMenus();
    const labels = await s.openTabMenu(window, index);
    const entry = labels.find((l) => /^Open windows > Normal three \(\d+\)$/.test(l));
    assert.ok(entry, labels.join(' | '));
    assert.equal(await s.clickTabMenu(window, entry.split(' > ')[1]), true);
    const copies = await waitFor(async () => {
      const found = (await s.nodes()).filter((n) => n.type === 'tab' && n.url === url);
      return found.length === 2 ? found : undefined;
    });
    assert.ok(copies, 'a copy of the page is in the window');
    const tabs = await s.run((id) => chrome.tabs.query({ windowId: id }), normalId);
    assert.equal(tabs.length, before + 1, 'opened in the background');
    assert.ok(tabs.filter((tab) => tab.url === url).length >= 1, 'the page itself stays open');
    assert.equal(tabs.at(-1).active, false, 'the copy is not in front');
  });

  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});
