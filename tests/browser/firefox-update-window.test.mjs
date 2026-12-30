/* global chrome -- code run in the extension pages */
// Firefox: updates and reloads while the Tab-Bat window is open, three in a row. Firefox closes
// the extension's tab, and with it its window, on a reload; the start opens the Tab-Bat window
// again, exactly once: the start's one decision, not two openers at once (the local build's
// return of the window and "Open at start" both opened it, so it showed twice). The local
// build for an everyday Firefox updates itself through the backup before an update and
// `runtime.reload()`, as a store update does: the Tab-Bat window open before comes back, also
// with "Open at start" off. It needs the "everyday" build (`npx wxt build -b firefox --mode
// everyday`, which `npm run test:browser` makes for this file). Skipped without a test Firefox
// on a developer's machine; on CI that fails.
//
// Puppeteer's `newPage()` opens inside the focused Tab-Bat window here, which would change
// what is counted: everything is read in the tree page itself, found by its address.
// covers: src/lib/tree-window.ts, src/lib/local-build.ts, src/lib/background/update-backup.ts, src/lib/background/update-wait.ts
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, removeTempDirs, sleep, tempDir, waitFor } from './lib.mjs';
import { firefoxProfile, firefoxSkip, launchFirefox, requireFirefox } from './firefox.mjs';

let s;

after(async () => {
  await s?.close();
  removeTempDirs();
});

/** The pages showing the tree, as puppeteer drives them (it names them about:blank). */
async function treePages() {
  const found = [];
  for (const page of await s.browser.pages()) {
    // ignore: a page that is closing or loading answers later or never.
    const href = await page.evaluate(() => location.href).catch(() => '');
    if (href.startsWith(`${s.base}/tree.html`)) found.push(page);
  }
  return found;
}

/** The one tree page, waited for. */
async function treePage() {
  const [page] = await waitFor(
    async () => {
      const found = await treePages();
      return found.length > 0 ? found : undefined;
    },
    { timeout: 30000, every: 250 },
  );
  return page;
}

/** The windows showing the tree, and popups without it, read in a tree page. */
const shape = (page, base) =>
  page.evaluate(async (tree) => {
    const all = await chrome.windows.getAll({ populate: true });
    const hasTree = (w) => w.tabs.some((t) => (t.url || '').startsWith(tree));
    return {
      tree: all.filter(hasTree).length,
      otherPopups: all.filter((w) => w.type === 'popup' && !hasTree(w)).length,
    };
  }, `${base}/tree.html`);

/**
 * Waits until the tree page before is gone (the reload) and a tree page shows again, then a
 * moment more, in which a second Tab-Bat window would come; gives what is there then.
 */
async function afterReload(before) {
  assert.ok(
    await waitFor(
      () =>
        before
          .evaluate(() => location.href)
          .then((href) => !href.startsWith(`${s.base}/tree.html`))
          // A closed page throws: gone.
          .catch(() => true),
      { timeout: 30000, every: 250, soft: true },
    ),
    'the extension reloaded',
  );
  await treePage();
  // Asserting that nothing more comes: a second opener would have opened by now.
  await sleep(3000);
  const pages = await treePages();
  assert.ok(pages.length > 0, 'a tree page after the reload');
  return { pages: pages.length, ...(await shape(pages[0], s.base)) };
}

test(
  'Firefox: three reloads and three updates of the local build: one Tab-Bat window each time, also with "Open at start" off',
  { timeout: 300000, skip: firefoxSkip() },
  async (t) => {
    requireFirefox();
    const from = join(ROOT, '.output', 'firefox-mv3-everyday');
    assert.ok(existsSync(join(from, 'manifest.json')), 'built: firefox-mv3-everyday');
    const extension = join(tempDir('ext'), 'firefox-mv3-everyday');
    cpSync(from, extension, { recursive: true });
    const writeBuild = (builtAt) =>
      writeFileSync(
        join(extension, 'local-build.json'),
        JSON.stringify({ version: '9.9.0', builtAt }),
      );
    writeBuild('first');
    // A window with a page: an update waits while no window but Tab-Bat's own would stay.
    s = await launchFirefox({ profile: firefoxProfile(), extension, startPage: 'about:license' });
    // A new profile: "Open at start" is on until set, the Tab-Bat window opens.
    let page = await treePage();
    await page.evaluate(() => chrome.storage.local.set({ setupPending: false }));
    const one = { pages: 1, tree: 1, otherPopups: 0 };

    await t.test('reloaded, "Open at start" on', async () => {
      for (let round = 1; round <= 3; round++) {
        await page.evaluate(() => void setTimeout(() => chrome.runtime.reload(), 50));
        assert.deepEqual(await afterReload(page), one, `after reload ${round}`);
        page = await treePage();
      }
    });

    let builds = 0;
    const updateThreeTimes = async () => {
      for (let round = 1; round <= 3; round++) {
        // Noticed within three seconds, then the backup before the update and the reload.
        writeBuild(`build ${++builds}`);
        assert.deepEqual(await afterReload(page), one, `after update ${round}`);
        page = await treePage();
      }
    };

    await t.test('the local build updated, "Open at start" on', async () => {
      await page.evaluate(() => chrome.storage.local.set({ autostart: true }));
      await updateThreeTimes();
    });

    await t.test('the local build updated, "Open at start" off', async () => {
      await page.evaluate(() => chrome.storage.local.set({ autostart: false }));
      await updateThreeTimes();
    });

    assert.deepEqual(await s.pageErrors(), []);
  },
);
