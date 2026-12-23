/* global chrome -- code run in the extension's worker and in Chrome's extensions page */
// Updates while the Tab-Bat window is open, three in a row. Chrome closes only the extension's
// page on an update and keeps its window, with a new tab page in it, and empties the session's
// storage: the start takes that window back for the tree instead of opening another one. Each
// time exactly one Tab-Bat window, the same one, and no window left with only a new tab; also
// with "Open at start" off. A Tab-Bat window closed before an update stays closed then.
//
// The update as the store makes it: the same folder loaded again with a higher version (the
// same extension, id and data). The local build for the everyday Chrome updates itself through
// the backup before an update and `runtime.reload()`, as a store update does after
// `runtime.onUpdateAvailable`; it needs the "everyday" build (`npx wxt build -b chrome --mode
// everyday`, which `npm run test:browser` makes for this file).
// covers: src/lib/tree-window.ts, src/lib/local-build.ts, src/lib/background/update-backup.ts
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, extensionCopy, launch, removeTempDirs, sleep, tempDir, waitFor } from './lib.mjs';

const sessions = [];

after(async () => {
  for (const session of sessions) await session.close();
  removeTempDirs();
});

/** Raises the last number of the version in an extension folder's manifest. */
function raiseVersion(dir) {
  const file = join(dir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  manifest.version = manifest.version.replace(/\d+$/, (n) => String(Number(n) + 1));
  writeFileSync(file, JSON.stringify(manifest, null, 2));
  return manifest.version;
}

/** The browser's windows with their tabs, read in the worker (no page of the test's in between). */
const windowsOf = (s) =>
  s.inWorker(() =>
    chrome.windows.getAll({ populate: true }).then((all) =>
      all.map((w) => ({
        id: w.id,
        type: w.type,
        tabs: w.tabs.map((t) => ({ id: t.id, url: t.url || t.pendingUrl })),
      })),
    ),
  );

/** What counts: the windows showing the tree, and the popups left with only a new tab. */
async function shape(s) {
  const all = await windowsOf(s);
  const tree = `${s.base}/tree.html`;
  return {
    tree: all.filter((w) => w.tabs.some((t) => t.url.startsWith(tree))).map((w) => w.id),
    leftovers: all.filter(
      (w) => w.type === 'popup' && w.tabs.length === 1 && w.tabs[0].url === 'chrome://newtab/',
    ).length,
  };
}

/**
 * After an update: waits for the Tab-Bat window to show the tree, then a moment more, in
 * which a second window or a leftover would come.
 */
async function settledAfterUpdate(s) {
  await waitFor(
    async () => {
      const now = await shape(s);
      return now.tree.length === 1 && now.leftovers === 0;
    },
    { timeout: 20000, every: 250, soft: true },
  );
  // Asserting that nothing more comes: a second opener would have opened by now.
  await sleep(3000);
  return shape(s);
}

/** Opens the Tab-Bat window as the toolbar button does, and gives its id. */
async function openTreeWindow(s) {
  await s.send({ type: 'show-in-tree' });
  const opened = await waitFor(async () => {
    const now = await shape(s);
    return now.tree.length === 1 ? now.tree[0] : undefined;
  });
  assert.ok(opened, 'the Tab-Bat window opened');
  // The settings page the test sends from goes with each update.
  await s.page?.close();
  s.page = undefined;
  return opened;
}

test(
  'Chrome: three updates in a row with the Tab-Bat window open: the same window comes back each time, nothing left behind',
  { timeout: 240000 },
  async (t) => {
    const extension = extensionCopy();
    const s = await launch({ profile: tempDir('profile'), extension });
    sessions.push(s);
    let treeWindow;

    const updateThreeTimes = async () => {
      for (let round = 1; round <= 3; round++) {
        const version = raiseVersion(extension);
        await s.cdp.send('Extensions.loadUnpacked', { path: extension, enableInIncognito: true });
        assert.ok(
          await waitFor(
            async () => (await s.inWorker(() => chrome.runtime.getManifest().version)) === version,
            { timeout: 20000, every: 250, soft: true },
          ),
          `update ${round} to ${version} took effect`,
        );
        const after = await settledAfterUpdate(s);
        assert.deepEqual(after, { tree: [treeWindow], leftovers: 0 }, `after update ${round}`);
      }
    };

    await t.test('with "Open at start" on', async () => {
      await s.setStorage({ autostart: true });
      treeWindow = await openTreeWindow(s);
      await updateThreeTimes();
    });

    await t.test('with "Open at start" off', async () => {
      await s.setStorage({ autostart: false });
      treeWindow = await openTreeWindow(s);
      await updateThreeTimes();
    });

    await t.test('closed before the update, "Open at start" off: it stays closed', async () => {
      await s.closeTreeWindow();
      raiseVersion(extension);
      await s.cdp.send('Extensions.loadUnpacked', { path: extension, enableInIncognito: true });
      // Asserting that nothing comes: the start has decided by then.
      await sleep(4000);
      assert.deepEqual(await shape(s), { tree: [], leftovers: 0 });
    });

    assert.deepEqual(s.errors, []);
  },
);

test(
  'Chrome: the local build updates itself three times with the Tab-Bat window open: one window, the same, also with "Open at start" off',
  { timeout: 240000 },
  async (t) => {
    const from = join(ROOT, '.output', 'chrome-mv3-everyday');
    assert.ok(existsSync(join(from, 'manifest.json')), 'built: chrome-mv3-everyday');
    const extension = join(tempDir('ext'), 'chrome-mv3-everyday');
    cpSync(from, extension, { recursive: true });
    const buildFile = join(extension, 'local-build.json');
    const writeBuild = (builtAt) =>
      writeFileSync(buildFile, JSON.stringify({ version: '9.9.0', builtAt }));
    writeBuild('first');
    const s = await launch({ profile: tempDir('profile'), extension });
    sessions.push(s);
    // `runtime.reload()` leaves an unpacked extension switched off in a new profile unless
    // developer mode is on, as it is where the local build is installed.
    const extensionsPage = await s.browser.newPage();
    await extensionsPage.goto('chrome://extensions');
    await extensionsPage.evaluate(
      () =>
        new Promise((resolve) =>
          chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, resolve),
        ),
    );
    await extensionsPage.close();

    let builds = 0;
    const updateThreeTimes = async (treeWindow) => {
      for (let round = 1; round <= 3; round++) {
        // A mark in the worker running now; the worker after the reload has none.
        await s.inWorker(() => (self.beforeUpdate = true));
        writeBuild(`build ${++builds}`);
        // The build is noticed within three seconds, then the backup and the reload.
        assert.ok(
          await waitFor(() => s.inWorker(() => self.beforeUpdate !== true), {
            timeout: 30000,
            every: 250,
            soft: true,
          }),
          `update ${round} took effect`,
        );
        const after = await settledAfterUpdate(s);
        assert.deepEqual(after, { tree: [treeWindow], leftovers: 0 }, `after update ${round}`);
      }
    };

    await t.test('with "Open at start" on', async () => {
      await s.setStorage({ autostart: true });
      await updateThreeTimes(await openTreeWindow(s));
    });

    await t.test('with "Open at start" off', async () => {
      await s.setStorage({ autostart: false });
      await updateThreeTimes(await openTreeWindow(s));
    });

    assert.deepEqual(s.errors, []);
  },
);
