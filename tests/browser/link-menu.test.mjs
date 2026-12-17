/* global chrome -- code run in the extension pages and its worker */
// "Tab-Bat: Add link to ›" in Chrome's menu on links: the menu is there and follows the tree
// and its setting, a click adds the link (opened in the background in an open window, saved
// in a saved one), and a link from a private window goes into a normal list only after the
// yes in Tab-Bat's small window, or in the Tab-Bat window while that is open. Headless Chrome neither shows nor clicks its own menu: the
// entries are found with `contextMenus.update` (which fails for an entry that is not there),
// and a click is dispatched to the worker's own `contextMenus.onClicked` listeners. Chrome
// cannot read its menu's titles back: the worker's `contextMenus.create` is wrapped to note
// them (and `remove` to count how often the menu is built again).
// covers: src/lib/background/link-menu.ts, src/lib/tree/link-targets.ts
// covers: src/entrypoints/quicklist/LinkWindow.svelte, src/entrypoints/tree/LinkQuestion.svelte
// covers: src/entrypoints/tree/link-ask.ts, src/entrypoints/options/parts/LinkMenu.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extensionCopy,
  launch,
  linkAnswer,
  pageServer,
  questionOver,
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

/**
 * Notes the menu's entries as the background creates them, by id with their titles, and
 * counts how often the whole menu is taken away to be built again. In memory of the worker:
 * gone if it sleeps, so the tests that read it run while it is awake.
 */
const noteMenu = () =>
  s.inWorker(() => {
    if (self.menuNotes) return;
    // First: a worker just starting may not have it yet, and `inWorker` then tries again.
    const api = chrome.contextMenus;
    const notes = { titles: {}, rebuilt: 0 };
    const create = api.create.bind(api);
    const remove = api.remove.bind(api);
    api.create = (item, callback) => {
      notes.titles[item.id] = item.title ?? '';
      return create(item, callback);
    };
    api.remove = (id, callback) => {
      if (id === 'tb-link') {
        notes.rebuilt++;
        notes.titles = {};
      }
      return remove(id, callback);
    };
    self.menuNotes = notes;
  });
/** The titles of the menu's targets, and how often it was built again so far. */
const menuNotes = () =>
  s.inWorker(() => ({
    titles: Object.entries(self.menuNotes.titles)
      .filter(([id]) => id.includes(':t:'))
      .map(([, title]) => title),
    all: self.menuNotes.titles,
    rebuilt: self.menuNotes.rebuilt,
  }));

test('a woken background leaves the menu as it is', { timeout: 60000 }, async () => {
  const url = pages.url('wakes');
  const windowId = await s.run(
    (address) => chrome.windows.create({ url: address, focused: false }).then((w) => w.id),
    url,
  );
  const node = await waitFor(async () =>
    (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId),
  );
  const entry = `tb-link:open:t:${node.id}`;
  assert.ok(await waitFor(() => hasEntry(entry)), 'the window in the menu');
  const page = (await s.browser.pages()).find((p) => p.url() === url);
  await s.closeViews();
  // The last build waits a second after the last change.
  await sleep(2000);
  assert.ok(await s.stopWorker(), 'the background is stopped');
  // The same page again wakes it, and changes nothing the menu shows.
  await page.reload();
  assert.ok(await waitFor(() => s.workerRunning()), 'awake again');
  await noteMenu();
  // A fixed wait: the start builds the menu a second after it is done, if at all.
  await sleep(3000);
  assert.equal((await menuNotes()).rebuilt, 0, 'not built again');
  assert.equal(await hasEntry(entry), true, 'still there');
  await s.run((id) => chrome.windows.remove(id), windowId);
  assert.ok(await waitFor(async () => !(await hasEntry(entry))), 'and it follows the tree');
});

/** The small windows opened so far, by their address. */
const asked = new Set();

/** The entries of the tree with this address. */
const withUrl = async (url) => (await s.nodes()).filter((n) => n.type === 'tab' && n.url === url);

test('add link to', { timeout: 180000 }, async (t) => {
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
  const [tab] = await s.run((id) => chrome.tabs.query({ windowId: id }), windowId);

  await t.test('the menu offers the open window', async () => {
    assert.ok(await waitFor(() => hasEntry(`tb-link:open:t:${office.id}`)), 'entry of Office');
    assert.equal(await hasEntry('tb-link'), true);
    assert.equal(await hasEntry('tb-link:find'), true);
  });

  await t.test('each target shows its tabs; a burst of new tabs builds the menu once', async () => {
    const entry = `tb-link:open:t:${office.id}`;
    assert.ok(
      await waitFor(async () => (await menuNotes()).all[entry] === 'Office (1)'),
      'Office (1)',
    );
    const before = (await menuNotes()).rebuilt;
    await s.run(
      (id, urls) =>
        Promise.all(urls.map((url) => chrome.tabs.create({ windowId: id, url, active: false }))),
      windowId,
      Array.from({ length: 8 }, (_, i) => pages.url(`burst-${i}`)),
    );
    assert.ok(
      await waitFor(async () => (await menuNotes()).all[entry] === 'Office (9)', {
        timeout: 15000,
      }),
      'Office (9)',
    );
    // Asserts that nothing more comes: the delay of one second, and a margin.
    await new Promise((resolve) => setTimeout(resolve, 2500));
    assert.equal((await menuNotes()).rebuilt - before, 1, 'built again once');
  });

  await t.test(
    '⚠ on every target while a private window is in front, none for a normal one',
    async () => {
      const privateId = await s.run(
        (url) => chrome.windows.create({ url, incognito: true, focused: true }).then((w) => w.id),
        pages.url('private-front'),
      );
      const marked = async () => {
        const { titles } = await menuNotes();
        return titles.length > 0 && titles.every((title) => title.startsWith('⚠ '));
      };
      const unmarked = async () => {
        const { titles } = await menuNotes();
        return titles.length > 0 && titles.every((title) => !title.includes('⚠'));
      };
      assert.ok(await waitFor(marked), 'marked with a private window in front');
      await s.run((id) => chrome.windows.update(id, { focused: true }), windowId);
      assert.ok(await waitFor(unmarked), 'unmarked with a normal window in front');
      // Focus leaving the browser changes nothing. (Headless Chrome reports no focus for a
      // window brought to the front a second time, so the way back is not tried here.)
      const before = (await menuNotes()).rebuilt;
      await s.inWorker(() => chrome.windows.onFocusChanged.dispatch(chrome.windows.WINDOW_ID_NONE));
      // Asserts that nothing comes: the menu would be built at once.
      await new Promise((resolve) => setTimeout(resolve, 500));
      assert.equal((await menuNotes()).rebuilt, before, 'not built again');
      assert.ok(await unmarked());
      await s.run((id) => chrome.windows.remove(id), privateId);
    },
  );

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
    const target = await s.browser.waitForTarget(
      (x) => x.type() === 'page' && x.url().includes('quicklist.html?link='),
      {
        timeout: 10000,
      },
    );
    asked.add(target.url());
    const page = await target.page();
    // The question's own button (its text is in the browser's language).
    const add = await page.waitForSelector('dialog[open] button[type="submit"]', {
      timeout: 10000,
    });
    assert.deepEqual(await withUrl(url), [], 'nothing added before the yes');
    assert.match(await add.evaluate((b) => b.textContent.trim()), /^(Add link|Link hinzufügen)$/);
    // The small window may close before the input is answered; what counts is the link.
    await add.click().catch(() => undefined);
    assert.ok(await waitFor(async () => (await withUrl(url)).length === 1), 'added after the yes');
    assert.equal((await withUrl(url))[0].parentId, office.id);
    await s.run((id) => chrome.windows.remove(id), privateId);
  });

  await t.test('"Find a target …": searched and picked with the keyboard', async () => {
    const url = pages.url('found');
    await click('tb-link:find', url, { id: tab.id, incognito: false });
    const target = await s.browser.waitForTarget(
      (x) => x.type() === 'page' && x.url().includes('quicklist.html?link=') && !asked.has(x.url()),
      { timeout: 10000 },
    );
    const page = await target.page();
    const search = await page.waitForSelector('input[role="combobox"]', { timeout: 10000 });
    await page.waitForSelector('[role="option"]', { timeout: 10000 });
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    assert.ok(sideways <= 0, `the small window scrolls ${sideways} px sideways`);
    // The link wraps instead of being cut where addresses differ, and the status for a link
    // gone meanwhile is in the page before it is filled, so that screen readers hear it.
    const line = await page.$eval('.head .link', (p) => getComputedStyle(p).whiteSpace);
    assert.equal(line, 'normal');
    assert.equal(await page.$eval('.window > [role="status"]', (p) => p.textContent), '');
    await search.type('Office');
    // The small window may close before the input is answered; what counts is the link.
    await page.keyboard.press('Enter').catch(() => undefined);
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

test('the question in the open Tab-Bat window', { timeout: 120000 }, async (t) => {
  const office = (await s.nodes()).find((n) => n.type === 'window' && n.name === 'Office');
  assert.ok(office, 'Office from the test before');
  const privateId = await s.run(
    (url) => chrome.windows.create({ url, incognito: true, focused: true }).then((w) => w.id),
    pages.url('private-asking'),
  );
  const [privateTab] = await s.run((id) => chrome.tabs.query({ windowId: id }), privateId);
  const source = { id: privateTab.id, windowId: privateId, incognito: true };
  const smallWindows = () =>
    s.browser
      .targets()
      .filter((x) => x.type() === 'page' && x.url().includes('quicklist.html?link=')).length;
  const before = smallWindows();
  /** Whether the private window the menu was used in is the one in front. */
  const pageInFront = () => s.run((id) => chrome.windows.get(id).then((w) => w.focused), privateId);
  // Opened as its shortcut does.
  await s.inWorker(() => chrome.commands.onCommand.dispatch('open-tree'));
  const treeTarget = await s.browser.waitForTarget(
    (x) => x.type() === 'page' && x.url() === `${s.base}/tree.html`,
    { timeout: 10000 },
  );
  let tree = await treeTarget.page();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.waitForSelector('.tree .row', { timeout: 10000 });
  const treeWindowId = await tree.evaluate(() => chrome.windows.getCurrent().then((w) => w.id));

  await t.test('asked there, at 320 px, no small window; added after the yes', async () => {
    await tree.setViewport({ width: 320, height: 640 });
    await s.run((id) => chrome.windows.update(id, { focused: true }), privateId);
    const url = pages.url('asked-in-view');
    await click(`tb-link:fav:t:${office.id}`, url, source);
    const add = await tree.waitForSelector('dialog[open] button[type="submit"]', {
      timeout: 10000,
    });
    const shown = await tree.evaluate(() => {
      const dialog = document.querySelector('dialog[open]');
      const box = dialog.getBoundingClientRect();
      return {
        fits: box.left >= 0 && box.right <= window.innerWidth,
        sideways: document.documentElement.scrollWidth - window.innerWidth,
        name: document.getElementById(dialog.getAttribute('aria-labelledby'))?.textContent,
        subject: dialog.querySelector('.subject')?.textContent,
        focus: document.activeElement?.textContent.trim(),
      };
    });
    assert.ok(shown.fits, 'the dialog fits 320 px');
    assert.ok(shown.sideways <= 0, `the window scrolls ${shown.sideways} px sideways`);
    assert.match(shown.name, /privat/i);
    assert.equal(shown.subject, 'A linked page');
    assert.match(shown.focus, /^(Cancel|Abbrechen)$/);
    assert.ok(
      await waitFor(() =>
        s.run((id) => chrome.windows.get(id).then((w) => w.focused), treeWindowId),
      ),
      'the Tab-Bat window is in front',
    );
    assert.equal(smallWindows(), before, 'no small window');
    assert.deepEqual(await withUrl(url), [], 'nothing added before the yes');
    await add.click();
    assert.ok(await waitFor(async () => (await withUrl(url)).length === 1), 'added after the yes');
    assert.equal((await withUrl(url))[0].parentId, office.id);
    assert.ok(await waitFor(pageInFront), 'the window of the page is in front again');
    await tree.setViewport(null);
  });

  await t.test('Esc is a no', async () => {
    const url = pages.url('escaped-in-view');
    await click(`tb-link:fav:t:${office.id}`, url, source);
    await tree.waitForSelector('dialog[open] button[type="submit"]', { timeout: 10000 });
    await tree.keyboard.press('Escape');
    assert.ok(await waitFor(() => tree.evaluate(() => !document.querySelector('dialog[open]'))));
    // Asserts that nothing comes.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    assert.deepEqual(await withUrl(url), []);
    assert.equal(smallWindows(), before, 'no small window');
    assert.ok(await pageInFront(), 'the window of the page is in front again');
  });

  await t.test('a view closed while it asks: no, its yes later adds nothing', async () => {
    // A view of the test's own in the Tab-Bat window's page, connected last: it gets the
    // question (its token), then goes away while it asks.
    const asking = tree.evaluate(
      () =>
        new Promise((resolve) => {
          const port = chrome.runtime.connect({ name: 'tree-view' });
          window.__asking = port;
          port.onMessage.addListener((m) => m.type === 'link-question' && resolve(m.token));
        }),
    );
    // Connected before the click.
    await tree.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
    const url = pages.url('closed-in-view');
    await click(`tb-link:fav:t:${office.id}`, url, source);
    const token = await asking;
    assert.equal(typeof token, 'string');
    await tree.evaluate(() => window.__asking.disconnect());
    await questionOver(tree, token);
    // The yes it would have sent, from another view: nothing waits under the token any more.
    const answer = await linkAnswer(tree, {
      type: 'link-add',
      token,
      targetId: office.id,
      leave: true,
    });
    assert.deepEqual(answer, { type: 'link', token }, 'handled, and nothing added');
    assert.deepEqual(await withUrl(url), [], 'not added');
    assert.equal(smallWindows(), before, 'no small window');
    await tree.close();
    assert.ok(
      await waitFor(async () =>
        s.browser.targets().every((x) => x.url() !== `${s.base}/tree.html`),
      ),
    );
  });

  await t.test('no Tab-Bat window: the small window asks, as before', async () => {
    const url = pages.url('asked-in-small-window');
    await click(`tb-link:fav:t:${office.id}`, url, source);
    const target = await s.browser.waitForTarget(
      (x) => x.type() === 'page' && x.url().includes('quicklist.html?link=') && !asked.has(x.url()),
      { timeout: 10000 },
    );
    asked.add(target.url());
    const page = await target.page();
    const add = await page.waitForSelector('dialog[open] button[type="submit"]', {
      timeout: 10000,
    });
    assert.deepEqual(await withUrl(url), []);
    // The small window may close before the input is answered; what counts is the link.
    await add.click().catch(() => undefined);
    assert.ok(await waitFor(async () => (await withUrl(url)).length === 1), 'added after the yes');
  });

  await s.run((id) => chrome.windows.remove(id), privateId);
  assert.deepEqual(s.errors, []);
});
