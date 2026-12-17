/* global chrome -- code run in the extension pages and its worker */
// "Tab-Bat: Add this page to ›" in Chrome's menu on a page: the menu is there beside "Add link
// to" with the same targets, only on web pages and files, and follows its own setting; a click
// adds a copy of the tab's page (opened in the background in an open window) and leaves the
// page where it is; a page from a private window goes into a normal list only after the yes in
// Tab-Bat's small window. Headless Chrome neither shows nor clicks its own menu: the entries are
// found with `contextMenus.update` (which fails for an entry that is not there), and a click is
// dispatched to the worker's own `contextMenus.onClicked` listeners with the tab as Chrome
// gives it. Chrome cannot read its menu's entries back: the worker's `contextMenus.create` is
// wrapped to note them.
// covers: src/lib/background/link-menu.ts, src/lib/tree/link-targets.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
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

/** A click on an entry of the menu on the page of a tab, as the browser reports it. */
const click = (menuItemId, tab) =>
  s.inWorker(
    (info, source) => chrome.contextMenus.onClicked.dispatch(info, source),
    { menuItemId, editable: false, pageUrl: tab.url },
    tab,
  );

/** Notes the menu's entries as the background creates them, by id. In the worker's memory. */
const noteMenu = () =>
  s.inWorker(() => {
    if (self.menuItems) return;
    const api = chrome.contextMenus;
    const create = api.create.bind(api);
    api.create = (item, callback) => {
      self.menuItems[item.id] = item;
      return create(item, callback);
    };
    // Last: a worker that just started may not have its menus yet, and this runs again.
    self.menuItems = {};
  });
const menuItem = (id) => s.inWorker((entry) => self.menuItems[entry] ?? null, id);

/** The entries of the tree with this address. */
const withUrl = async (url) => (await s.nodes()).filter((n) => n.type === 'tab' && n.url === url);

/** The browser's tab with this id, as Chrome gives it with a click. */
const browserTab = (id) => s.run((tabId) => chrome.tabs.get(tabId), id);

test('add this page to', { timeout: 180000 }, async (t) => {
  await noteMenu();
  const windowId = await s.run(
    (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
    pages.url('office'),
  );
  assert.deepEqual(await settled(s, 15000), []);
  const office = (await s.nodes()).find(
    (n) => n.type === 'window' && n.chromeWindowId === windowId,
  );
  await s.send({ type: 'rename', nodeId: office.id, name: 'Office' });
  const otherId = await s.run(
    (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
    pages.url('reading'),
  );
  const [reading] = await s.run((id) => chrome.tabs.query({ windowId: id }), otherId);

  await t.test('the menu on pages offers the open window, beside the one on links', async () => {
    assert.ok(await waitFor(() => hasEntry(`tb-page:open:t:${office.id}`)), 'entry of Office');
    assert.equal(await hasEntry('tb-page:find'), true);
    assert.equal(await hasEntry('tb-link:find'), true);
    // With "Move this tab to" on too (the default): both under Tab-Bat's own entry.
    const parent = await waitFor(() => menuItem('tb-pages'));
    assert.deepEqual(parent.contexts, ['page']);
    assert.equal(parent.title, 'Tab-Bat');
    // Only on web pages and files: not on Tab-Bat's own pages.
    assert.deepEqual(parent.documentUrlPatterns, ['http://*/*', 'https://*/*', 'file:///*']);
    const root = await waitFor(() => menuItem('tb-page'));
    assert.equal(root.parentId, 'tb-pages');
    assert.match(root.title, /^(Add this page to|Diese Seite hinzufügen zu)$/);
  });

  await t.test('a copy of the page opens in the background; the page stays', async () => {
    const tab = await browserTab(reading.id);
    await click(`tb-page:open:t:${office.id}`, tab);
    assert.ok(
      await waitFor(async () =>
        (await withUrl(tab.url)).some((n) => n.parentId === office.id && n.chromeTabId !== null),
      ),
      'opened in Office',
    );
    const copy = (await withUrl(tab.url)).find((n) => n.parentId === office.id);
    assert.equal(copy.title, tab.title, "with the tab's title");
    const strip = await s.run((id) => chrome.tabs.query({ windowId: id }), windowId);
    assert.equal(strip.find((x) => x.id === copy.chromeTabId)?.active, false, 'in the background');
    const still = await s.run((id) => chrome.tabs.query({ windowId: id }), otherId);
    assert.deepEqual(
      still.map((x) => x.id),
      [reading.id],
      'the page is still open where it was',
    );
  });

  await t.test('from a private window only after the yes', async () => {
    const privateId = await s.run(
      (url) => chrome.windows.create({ url, incognito: true, focused: false }).then((w) => w.id),
      pages.url('private-page'),
    );
    const [privateTab] = await s.run((id) => chrome.tabs.query({ windowId: id }), privateId);
    const tab = await waitFor(async () => {
      const now = await browserTab(privateTab.id);
      return now.url ? now : undefined;
    });
    await click(`tb-page:open:t:${office.id}`, tab);
    const target = await s.browser.waitForTarget(
      (x) => x.type() === 'page' && x.url().includes('quicklist.html?link='),
      { timeout: 10000 },
    );
    assert.ok(target.url().includes('&page=1'), target.url());
    const page = await target.page();
    const add = await page.waitForSelector('dialog[open] button[type="submit"]', {
      timeout: 10000,
    });
    assert.deepEqual(await withUrl(tab.url), [], 'nothing added before the yes');
    assert.match(await add.evaluate((b) => b.textContent.trim()), /^(Add page|Seite hinzufügen)$/);
    assert.match(
      await page.$eval('h1', (h) => h.textContent.trim()),
      /^(Where should the page go\?|Wohin soll die Seite\?)$/,
    );
    await add.click();
    assert.ok(await waitFor(async () => (await withUrl(tab.url)).length === 1), 'added');
    assert.equal((await withUrl(tab.url))[0].parentId, office.id);
    await s.run((id) => chrome.windows.remove(id), privateId);
  });

  // Whether Chrome shows the menu on a file page cannot be seen headless; what a click there
  // does can.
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
    await click(`tb-page:open:t:${office.id}`, tab);
    assert.ok(
      await waitFor(async () =>
        (await withUrl(fileUrl)).some((n) => n.parentId === office.id && n.chromeTabId !== null),
      ),
      'the copy is in Office and open',
    );
    const copy = (await withUrl(fileUrl)).find((n) => n.parentId === office.id);
    assert.equal(copy.title, 'Notes');
    const opened = await s.run((id) => chrome.tabs.get(id), copy.chromeTabId);
    // The test Chrome gives an unpacked extension file access: the copy opens the file. Without
    // it, opening refuses the address and the placeholder page explains it (`opening.ts`).
    const access = await s.inWorker(() => chrome.extension.isAllowedFileSchemeAccess());
    assert.match(
      opened.pendingUrl ?? opened.url,
      access ? /^file:/ : /placeholder\.html/,
      `file access ${access}`,
    );
    await page.close();
  });

  await t.test('switched off, only the menu on pages is gone', async () => {
    await s.setStorage({ pageMenu: false });
    assert.ok(await waitFor(async () => !(await hasEntry('tb-page'))), 'gone');
    assert.equal(await hasEntry('tb-link'), true, 'the menu on links stays');
    await s.setStorage({ pageMenu: true });
    assert.ok(await waitFor(() => hasEntry('tb-page')), 'back');
  });

  assert.deepEqual(s.errors, []);
});
