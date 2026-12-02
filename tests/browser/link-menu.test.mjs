/* global chrome -- code run in the extension pages and its worker */
// "Tab-Bat: Add link to ›" in Chrome's menu on links: the menu is there and follows the tree
// and its setting, a click adds the link (opened in the background in an open window, saved
// in a saved one), and a link from a private window goes into a normal list only after the
// yes in Tab-Bat's small window. Headless Chrome neither shows nor clicks its own menu: the
// entries are found with `contextMenus.update` (which fails for an entry that is not there),
// and a click is dispatched to the worker's own `contextMenus.onClicked` listeners.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  settled,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** Whether the browser's menu has an entry with this id. */
const hasEntry = (id) =>
  s.inWorker(
    (entry) =>
      new Promise((resolve) =>
        chrome.contextMenus.update(entry, {}, () => resolve(!chrome.runtime.lastError)),
      ),
    id,
  );

/** A click on an entry of the menu, on a link of a tab, as the browser reports it. */
const click = (menuItemId, linkUrl, tab) =>
  s.inWorker(
    (info, source) => chrome.contextMenus.onClicked.dispatch(info, source),
    { menuItemId, linkUrl, linkText: 'A linked page', editable: false, pageUrl: pages.base },
    tab,
  );

/** The small windows opened so far, by their address. */
const asked = new Set();

/** The entries of the tree with this address. */
const withUrl = async (url) => (await s.nodes()).filter((n) => n.type === 'tab' && n.url === url);

test('add link to', { timeout: 180000 }, async (t) => {
  const windowId = await s.run(
    (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
    pages.url('office'),
  );
  assert.deepEqual(await settled(s, 15000), []);
  const office = (await s.nodes()).find(
    (n) => n.type === 'window' && n.chromeWindowId === windowId,
  );
  await s.send({ type: 'rename', nodeId: office.id, name: 'Office' });
  const [tab] = await s.run((id) => chrome.tabs.query({ windowId: id }), windowId);

  await t.test('the menu offers the open window', async () => {
    assert.ok(await waitFor(() => hasEntry(`tb-link:open:t:${office.id}`)), 'entry of Office');
    assert.equal(await hasEntry('tb-link'), true);
    assert.equal(await hasEntry('tb-link:find'), true);
  });

  await t.test('an open window gets the link opened in the background', async () => {
    const url = pages.url('opened');
    await click(`tb-link:open:t:${office.id}`, url, { id: tab.id, incognito: false });
    assert.ok(
      await waitFor(async () => (await withUrl(url)).some((n) => n.chromeTabId !== null)),
      'opened',
    );
    const [node] = await withUrl(url);
    assert.equal(node.parentId, office.id);
    const strip = await s.run((id) => chrome.tabs.query({ windowId: id }), windowId);
    assert.equal(strip.find((x) => x.id === node.chromeTabId)?.active, false, 'in the background');
  });

  await t.test('a saved window gets it saved', async () => {
    await s.run((id) => chrome.windows.remove(id), windowId);
    assert.ok(
      await waitFor(async () =>
        (await s.nodes()).some((n) => n.id === office.id && n.chromeWindowId === null),
      ),
    );
    assert.ok(await waitFor(async () => !(await hasEntry(`tb-link:open:t:${office.id}`))));
    const url = pages.url('saved');
    await click(`tb-link:open:t:${office.id}`, url, { id: tab.id, incognito: false });
    assert.ok(await waitFor(async () => (await withUrl(url)).length === 1), 'saved');
    const [node] = await withUrl(url);
    assert.equal(node.parentId, office.id);
    assert.equal(node.chromeTabId, null);
  });

  await t.test('from a private window only after the yes', async () => {
    const privateId = await s.run(
      (url) => chrome.windows.create({ url, incognito: true, focused: false }).then((w) => w.id),
      pages.url('private-page'),
    );
    const [privateTab] = await s.run((id) => chrome.tabs.query({ windowId: id }), privateId);
    const url = pages.url('from-private');
    await click(`tb-link:fav:t:${office.id}`, url, { id: privateTab.id, incognito: true });
    const target = await s.browser.waitForTarget((x) => x.url().includes('quicklist.html?link='), {
      timeout: 10000,
    });
    asked.add(target.url());
    const page = await target.page();
    // The question's own button (its text is in the browser's language).
    const add = await page.waitForSelector('dialog[open] button[type="submit"]', {
      timeout: 10000,
    });
    assert.deepEqual(await withUrl(url), [], 'nothing added before the yes');
    assert.match(await add.evaluate((b) => b.textContent.trim()), /^(Add link|Link hinzufügen)$/);
    await add.click();
    assert.ok(await waitFor(async () => (await withUrl(url)).length === 1), 'added after the yes');
    assert.equal((await withUrl(url))[0].parentId, office.id);
    await s.run((id) => chrome.windows.remove(id), privateId);
  });

  await t.test('"Find a target …": searched and picked with the keyboard', async () => {
    const url = pages.url('found');
    await click('tb-link:find', url, { id: tab.id, incognito: false });
    const target = await s.browser.waitForTarget(
      (x) => x.url().includes('quicklist.html?link=') && !asked.has(x.url()),
      { timeout: 10000 },
    );
    const page = await target.page();
    const search = await page.waitForSelector('input[role="combobox"]', { timeout: 10000 });
    await page.waitForSelector('[role="option"]', { timeout: 10000 });
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    assert.ok(sideways <= 0, `the small window scrolls ${sideways} px sideways`);
    await search.type('Office');
    await page.keyboard.press('Enter');
    assert.ok(await waitFor(async () => (await withUrl(url)).length === 1), 'added');
    assert.equal((await withUrl(url))[0].parentId, office.id);
  });

  await t.test('switched off, the menu is gone', async () => {
    await s.setStorage({ linkMenu: false });
    assert.ok(await waitFor(async () => !(await hasEntry('tb-link'))), 'gone');
    await s.setStorage({ linkMenu: true });
    assert.ok(await waitFor(() => hasEntry('tb-link')), 'back');
  });

  assert.deepEqual(s.errors, []);
});
