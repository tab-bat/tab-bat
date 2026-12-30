/* global chrome, ChromeUtils, WebExtensionPolicy -- code run in the extension pages and in Firefox's own windows */
// Firefox: an update of Tab-Bat arrives while the Tab-Bat window is the only one open. Firefox
// closes the extension's pages on the reload that lets the update in, and ends without a window:
// so the update waits until another window is open, also when the background slept meanwhile, or
// until Firefox starts the next time. Skipped without a test Firefox on a developer's machine; on
// CI that fails.
//
// The update is announced as Firefox's add-on manager does it, by the listener that
// `runtime.onUpdateAvailable` registers there; its installation is a reload of the add-on, as the
// released test Firefox takes no unsigned update.
// covers: src/lib/background/update-backup.ts, src/lib/background/update-wait.ts, src/lib/tree-window.ts
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { backupOf, pageServer, removeTempDirs, sleep, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

const VERSION = '99.0.0';
let pages;
let s;

after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** The page showing the tree, waited for; other than `before` if that is given. */
async function treePage(before) {
  let tree;
  await waitFor(
    async () => {
      for (const page of await s.browser.pages()) {
        if (page === before) continue;
        // ignore: a page that is closing or loading answers later or never.
        const href = await page.evaluate(() => location.href).catch(() => '');
        if (href.startsWith(`${s.base}/tree.html`)) tree = page;
      }
      return tree;
    },
    { timeout: 30000, every: 250 },
  );
  return tree;
}

/** Closes every page but the tree's, and with them their windows. */
async function onlyTheTree(tree) {
  for (const page of await s.browser.pages()) if (page !== tree) await page.close();
  s.page = undefined;
  await waitFor(() =>
    tree.evaluate(async () => {
      const all = await chrome.windows.getAll({ populate: true });
      return all.length === 1 && all[0].tabs.length === 1;
    }),
  );
}

/** Pages of which those named `later-…` answer only once `answer` is called. */
async function slowPages() {
  const asked = new Set();
  let answer;
  const answered = new Promise((resolve) => (answer = resolve));
  const server = createServer((request, response) => {
    const name = request.url.slice(1);
    asked.add(name);
    const send = () =>
      response.writeHead(200, { 'Content-Type': 'text/html' }).end(`<title>${name}</title>`);
    if (name.startsWith('later')) void answered.then(send);
    else send();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: (name) => `http://127.0.0.1:${server.address().port}/${name}`,
    asked: async (name) => asked.has(name),
    answer,
    close: () => {
      answer();
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

/** Announces an update, as Firefox's add-on manager does. */
async function announce() {
  const [context] = await s.chromeWindows();
  await s.inChrome(
    context,
    (id, version) => {
      const { AddonManager, AddonManagerPrivate } = ChromeUtils.importESModule(
        'resource://gre/modules/AddonManager.sys.mjs',
      );
      const listener = AddonManagerPrivate.getUpgradeListener(id);
      if (!listener) throw new Error('Tab-Bat does not listen for updates');
      listener({ version, install: () => AddonManager.getAddonByID(id).then((a) => a.reload()) });
    },
    'tab-bat@tab-bat',
    VERSION,
  );
}

/** What the log says of updates, read in the tree page. */
const logged = (tree) =>
  tree.evaluate(async () =>
    ((await chrome.storage.local.get('diagnostics')).diagnostics ?? [])
      .map((entry) => entry.kind)
      .filter((kind) => kind.startsWith('update-')),
  );

/** How many backups are named after the coming version. */
const updateBackups = (page) =>
  page.evaluate(
    (version) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('tab-bat');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('backupInfo').objectStore('backupInfo').getAll();
          all.onerror = () => reject(all.error);
          all.onsuccess = () => {
            open.result.close();
            resolve(all.result.filter((info) => info.beforeUpdate === version).length);
          };
        };
      }),
    VERSION,
  );

const running = () => s.browser.process().exitCode === null && s.browser.connected;

test(
  'Firefox: an update waits while the Tab-Bat window is the only one, and Firefox stays open',
  { timeout: 300000, skip: firefoxSkip() },
  async (t) => {
    requireFirefox();
    pages = await pageServer();
    const profile = firefoxProfile();
    const extension = firefoxExtensionCopy();
    s = await launchFirefox({ profile, extension });
    let tree = await treePage();
    await s.setStorage({ setupPending: false, autostart: false });
    await s.send({
      type: 'import',
      data: backupOf([{ id: 'w', name: 'Reading', tabs: [{ id: 't', url: pages.url('kept') }] }]),
    });
    await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Reading'));

    await t.test('only the Tab-Bat window: the update waits, with a backup', async () => {
      await onlyTheTree(tree);
      await announce();
      await waitFor(async () => (await logged(tree)).includes('update-backup'));
      // Asserting that no reload comes: without the wait Firefox ended within a second.
      await sleep(3000);
      assert.ok(running(), 'Firefox still runs');
      assert.deepEqual(await logged(tree), ['update-waits', 'update-backup']);
      assert.equal(await updateBackups(tree), 1);
    });

    await t.test('the background sleeps and wakes: it still waits, said once', async () => {
      const [context] = await s.chromeWindows();
      const state = () =>
        s.inChrome(
          context,
          (id) => WebExtensionPolicy.getByID(id).extension.backgroundState,
          'tab-bat@tab-bat',
        );
      await s.inChrome(
        context,
        (id) =>
          WebExtensionPolicy.getByID(id).extension.terminateBackground({
            disableResetIdleForTest: true,
          }),
        'tab-bat@tab-bat',
      );
      // The open tree page connects again and so wakes it.
      await waitFor(async () => (await state()) === 'running');
      await sleep(2000); // Asserting that nothing is said or reloaded a second time.
      assert.ok(running(), 'Firefox still runs');
      assert.deepEqual(await logged(tree), ['update-waits', 'update-backup']);
    });

    await t.test(
      'a window opens: the update comes in, and the Tab-Bat window is back',
      async () => {
        const before = tree;
        await tree.evaluate(
          (url) => void browser.windows.create({ url }),
          pages.url('another-window'),
        );
        assert.ok(
          await waitFor(() => before.evaluate(() => false).catch(() => true), {
            timeout: 30000,
            soft: true,
          }),
          'the extension reloaded',
        );
        tree = await treePage(before);
        // Asserting that no second reload comes: what waited is gone from the session.
        await sleep(3000);
        assert.ok(running(), 'Firefox still runs');
        assert.equal(await updateBackups(tree), 2);
        assert.equal(
          (await tree.evaluate(() => chrome.storage.session.get('waitingUpdate'))).waitingUpdate,
          undefined,
        );
        const shown = await tree.evaluate(async (own) => {
          const all = await chrome.windows.getAll({ populate: true });
          return all.filter((w) => w.tabs.some((tab) => tab.url.startsWith(own))).length;
        }, s.base);
        assert.equal(shown, 1, 'one Tab-Bat window');
      },
    );

    await t.test('a saved window whose pages take long: it stays one window', async () => {
      const slow = await slowPages();
      try {
        const names = ['now', 'later-1', 'later-2'];
        await s.send({
          type: 'import',
          data: backupOf([
            { id: 'x', name: 'Slow', tabs: names.map((id) => ({ id, url: slow.url(id) })) },
          ]),
        });
        const slowWindows = async () => (await s.nodes()).filter((n) => n.name === 'Slow');
        const { id } = await waitFor(async () => (await slowWindows())[0]);
        await onlyTheTree(tree);
        await announce();
        await waitFor(async () => (await logged(tree)).at(-1) === 'update-backup');
        const before = tree;
        await s.send({ type: 'restore', nodeId: id });
        await waitFor(async () => (await Promise.all(names.map(slow.asked))).every(Boolean), {
          timeout: 20000,
        });
        // Asserting that no reload comes while two of the three tabs have no address yet.
        await sleep(8000);
        assert.equal(await before.evaluate(() => true).catch(() => false), true, 'no reload yet');
        slow.answer();
        assert.ok(
          await waitFor(() => before.evaluate(() => false).catch(() => true), {
            timeout: 60000,
            soft: true,
          }),
          'the update comes in once the pages are there',
        );
        tree = await treePage(before);
        s.page = undefined; // The control page went with the reload.
        const nodes = await waitFor(async () => {
          const all = await s.nodes();
          return all.some((n) => n.id === id && n.chromeWindowId !== null) ? all : undefined;
        });
        const urls = names.map((name) => slow.url(name));
        const tabs = nodes.filter((n) => n.type === 'tab' && urls.includes(n.url));
        assert.deepEqual(
          tabs.map((n) => [n.url, n.parentId, n.chromeTabId !== null]).sort(),
          urls.map((url) => [url, id, true]).sort(),
          'every tab once, open, in its own window',
        );
      } finally {
        await slow.close();
      }
    });

    await t.test('Firefox ends while it waits: the new version finds everything', async () => {
      await onlyTheTree(tree);
      await announce();
      await waitFor(async () => (await logged(tree)).at(-1) === 'update-backup');
      await waitFor(async () => (await updateBackups(tree)) === 5);
      await s.quit();
      // What Firefox does with a waiting update at its start: the new version is there.
      const file = join(extension, 'manifest.json');
      const manifest = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, JSON.stringify({ ...manifest, version: VERSION }));
      s = await launchFirefox({ profile, extension });
      const nodes = await s.nodes();
      assert.equal(await s.run(() => chrome.runtime.getManifest().version), VERSION);
      const window = nodes.find((n) => n.name === 'Reading');
      assert.ok(window, 'the saved window is there');
      assert.ok(nodes.some((n) => n.parentId === window.id && n.url === pages.url('kept')));
      assert.equal(await updateBackups(await s.control()), 5);
    });

    assert.deepEqual(await s.pageErrors(), []);
  },
);
