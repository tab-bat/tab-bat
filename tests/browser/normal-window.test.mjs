/* global chrome -- code run in the extension pages */
// Tabs and settings that belong in a normal window, opened in Chrome from the Tab-Bat window
// while a private window is open and was focused last. Chrome would put a tab without a
// window into that private window, so Tab-Bat names the window: the normal one whose tab in
// front was used last. A single tab of a list read only here and the settings at Lists land
// there, never in the private window, nor in a normal window used earlier.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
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

before(async () => {
  pages = await pageServer();
});
after(async () => {
  await pages?.close();
  removeTempDirs();
});

/** A new browser with the extension, in English, a click opening an entry. */
async function start() {
  const s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.setStorage({ language: 'en', clickMode: 'single' });
  return s;
}

/**
 * Opens the Tab-Bat window (a popup, as the background opens it) and closes the page that
 * drives the session, so that no tab of the extension is open but the Tab-Bat window.
 */
async function treeWindow(s) {
  const url = `${s.base}/tree.html`;
  await s.run((u) => chrome.windows.create({ type: 'popup', url: u }), url);
  const target = await s.browser.waitForTarget((t) => t.url() === url, { timeout: 10000 });
  const tree = await target.page();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await s.page.close();
  s.page = undefined;
  await tree.waitForSelector('.tree');
  return tree;
}

/**
 * From the Tab-Bat window: two normal windows, `used` with a tab brought to the front after
 * `earlier` was made, then a private window, focused last. Waits until Chrome reports the
 * private window as the last focused one and `used` as the window whose tab in front was used
 * last, so that the private branch of the choice is the one that runs. And until the Tab-Bat
 * window shows them all: their rows push down what is below, and a click aimed before that
 * landed on another row.
 */
async function windowsUsed(tree) {
  const names = ['used', 'earlier', 'used-later', 'private'].map(
    (name) => `${name}${randomBytes(4).toString('hex')}`,
  );
  const urls = names.map((name) => pages.url(name));
  const ids = await tree.evaluate(async ([used, earlier, usedLater, priv]) => {
    const a = await chrome.windows.create({ url: used });
    const b = await chrome.windows.create({ url: earlier });
    // The next tab in front comes later than that of "earlier", not in the same millisecond.
    const [front] = await chrome.tabs.query({ windowId: b.id, active: true });
    while (Date.now() <= (front.lastAccessed ?? 0)) await new Promise((r) => setTimeout(r, 5));
    await chrome.tabs.create({ windowId: a.id, url: usedLater, active: true });
    await chrome.windows.update(a.id, { focused: true });
    const p = await chrome.windows.create({ url: priv, incognito: true, focused: true });
    await chrome.windows.update(p.id, { focused: true });
    return { used: a.id, earlier: b.id, priv: p.id };
  }, urls);
  const seen = await waitFor(
    () =>
      tree.evaluate(async ({ used, priv }) => {
        const last = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
        const all = await chrome.windows.getAll({ windowTypes: ['normal'], populate: true });
        const normal = all.filter((w) => !w.incognito);
        const usedAt = (w) => w.tabs.find((tab) => tab.active)?.lastAccessed ?? 0;
        const latest = normal.reduce((best, w) => (usedAt(w) > usedAt(best) ? w : best));
        return last.id === priv && latest.id === used ? { normal: normal.length } : undefined;
      }, ids),
    { timeout: 5000 },
  );
  assert.ok(seen, 'the private window focused last, the window "used" used last');
  // The window the browser started with is there too: three normal windows to choose from.
  assert.ok(seen.normal >= 3, `normal windows: ${seen.normal}`);
  // Each page's title is its path.
  await waitFor(() =>
    tree.evaluate((wanted) => {
      const shown = [...document.querySelectorAll('.tree .row .title')].map((e) => e.textContent);
      return wanted.every((name) => shown.includes(name));
    }, names),
  );
  return ids;
}

/** The windows that hold a tab with this address, once there is one. */
async function windowsWith(tree, url) {
  return waitFor(
    () =>
      tree.evaluate(async (u) => {
        const all = await chrome.windows.getAll({ populate: true });
        const holding = all.filter((w) => w.tabs.some((tab) => (tab.pendingUrl ?? tab.url) === u));
        return holding.length
          ? holding.map(({ id, type, incognito }) => ({ id, type, incognito }))
          : undefined;
      }, url),
    { timeout: 10000 },
  );
}

/**
 * Asserts that one tab holds this address, now and for a moment more, looked at again and
 * again: a second one opened by the same click would come right after the first, which the
 * caller has waited for (the sign that the click was handled).
 */
async function staysOnce(tree, url, message) {
  const end = Date.now() + 1500;
  do {
    const count = await tree.evaluate(
      async (u) =>
        (await chrome.tabs.query({})).filter((tab) => (tab.pendingUrl ?? tab.url) === u).length,
      url,
    );
    assert.equal(count, 1, message);
    await sleep(150);
  } while (Date.now() < end);
}

/** The first visible element matching the selector whose text includes this, once there. */
async function element(page, selector, text) {
  const handle = await waitFor(async () => {
    const found = await page.evaluateHandle(
      (sel, wanted) =>
        [...document.querySelectorAll(sel)].find(
          (el) => el.textContent.includes(wanted) && el.getClientRects().length > 0,
        ),
      selector,
      text,
    );
    return found.asElement() ?? undefined;
  });
  assert.ok(handle, `${selector} with "${text}"`);
  return handle;
}

test(
  'Chrome: a single tab of a list read only here opens in the normal window used last',
  { timeout: 120000 },
  async () => {
    const s = await start();
    try {
      const url = pages.url(`trip${randomBytes(6).toString('hex')}`);
      await s.ask({
        type: 'lists-edit',
        edit: { kind: 'create', id: 'trip', name: 'Trip', archiveSize: 50 },
      });
      await s.send({
        type: 'import',
        target: 'keep',
        data: {
          ...backupOf([
            {
              id: 'trip-window',
              name: 'Trip window',
              listId: 'trip',
              tabs: [{ id: 'trip-tab', url, title: 'Trip tab' }],
            },
          ]),
          lists: [{ id: 'trip', name: 'Trip' }],
        },
      });
      assert.ok(
        await waitFor(async () => (await s.nodes()).some((n) => n.url === url)),
        'the tab of the list stored',
      );
      // Read only here, as in Settings → Lists: out of the tree, shown below it.
      await s.ask({ type: 'lists-status', listId: 'trip', status: 'passive' });
      assert.ok(
        await waitFor(async () => !(await s.nodes()).some((n) => n.url === url)),
        'the list out of the tree',
      );
      const tree = await treeWindow(s);
      const ids = await windowsUsed(tree);

      // Unfolded and clicked as the user does: the list, its window, then the tab.
      await (await element(tree, '.remotes .toggle', 'Trip')).click();
      await (await element(tree, '.remotes .flat-window .chevron', '')).click();
      await (await element(tree, '.remotes .flat-tab .main', 'Trip tab')).click();

      const shownIn = await windowsWith(tree, url);
      assert.equal(shownIn?.length, 1, 'the tab opened once');
      await staysOnce(tree, url, 'the tab opened once');
      assert.notEqual(shownIn[0].id, ids.priv, 'not in the private window');
      assert.equal(shownIn[0].incognito, false);
      assert.equal(shownIn[0].id, ids.used, 'in the normal window used last');
      assert.deepEqual(s.errors, [], 'no errors in the pages');
    } finally {
      await s.close();
    }
  },
);

test(
  'Chrome: the settings open at Lists in the normal window used last',
  { timeout: 120000 },
  async () => {
    const s = await start();
    try {
      await s.ask({
        type: 'lists-edit',
        edit: { kind: 'create', id: 'work', name: 'Work', archiveSize: 50 },
      });
      // The settings page that drives the session closes here: the settings are not open.
      const tree = await treeWindow(s);
      const ids = await windowsUsed(tree);
      const options = `${s.base}/options.html`;
      assert.deepEqual(
        await tree.evaluate((u) => chrome.tabs.query({ url: `${u}*` }), options),
        [],
        'the settings not open',
      );

      // "Lists in the settings …" in the menu of the list's head.
      const head = await element(tree, '[data-list-head="work"]', 'Work');
      await head.click({ button: 'right' });
      await (
        await element(tree, '.context-menu [role="menuitem"]', 'Lists in the settings …')
      ).click();

      const shownIn = await windowsWith(tree, `${options}#lists`);
      assert.equal(shownIn?.length, 1, 'the settings opened once, at Lists');
      await staysOnce(tree, `${options}#lists`, 'the settings opened once, at Lists');
      assert.notEqual(shownIn[0].id, ids.priv, 'not in the private window');
      assert.equal(shownIn[0].incognito, false);
      assert.equal(shownIn[0].id, ids.used, 'in the normal window used last');
      assert.deepEqual(s.errors, [], 'no errors in the pages');
    } finally {
      await s.close();
    }
  },
);
