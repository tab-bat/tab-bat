/* global chrome -- code run in the extension pages */
// The numbers in the tree's head: "open/all" for windows and tabs beside their icons, the open
// numbers bold, grouped as the language writes them ("1,201" / "1.201"); a screen reader reads
// one sentence and the tooltip shows the same, with the version. They follow windows opening
// and closing, count a private window the tree shows (nothing of it is stored by this), and
// keep the open numbers marked by weight in forced colors, at 320 px. A window that goes to
// the archive leaves the numbers.
// covers: src/entrypoints/tree/TreeOverview.svelte, src/lib/tree/overview.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  headNumbers,
  headSentence,
  headSeen,
  launch,
  pageServer,
  readable,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';

let s;
let pages;
let tree;
let version;

/**
 * Waits until the head shows the numbers of the view's tree, and those numbers are as `until`
 * wants them (a change still on its way); returns them.
 */
async function headMatches(language, until = () => true) {
  let last;
  const ok = await waitFor(
    async () => {
      const counts = headNumbers(await s.viewNodes());
      const seen = await headSeen(tree);
      const label = headSentence(counts, language);
      last = { counts, seen, label };
      const n = (v) => v.toLocaleString(language);
      return (
        until(counts) &&
        seen.shown.join(' ') ===
          `${n(counts.openWindows)}/${n(counts.windows)} ${n(counts.openTabs)}/${n(counts.tabs)}` &&
        seen.bold.join(' ') ===
          `${counts.openWindows.toLocaleString(language)} ${counts.openTabs.toLocaleString(language)}` &&
        seen.hidden === 'true' &&
        seen.label === label &&
        seen.title === `${label}\nTab-Bat ${version}`
      );
    },
    { timeout: 15000 },
  );
  assert.ok(ok, `the head shows the tree's numbers: ${JSON.stringify(last)}`);
  return last.counts;
}

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  version = await s.run(() => chrome.runtime.getManifest().version);
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'big',
        name: 'Big',
        tabs: Array.from({ length: 1200 }, (_, i) => ({
          id: `b${i}`,
          url: `https://b${i}.example.com/`,
          title: `Big ${i}`,
        })),
      },
      { id: 'small', name: 'Small', tabs: [{ id: 's0', url: 'https://s.example.com/' }] },
    ]),
  });
  await waitFor(async () => (await s.nodes()).filter((n) => n.type === 'tab').length > 1200, {
    timeout: 30000,
  });
  await s.setStorage({ language: 'en' });
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 320, height: 600 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.toolbar .overview');
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test('the head shows open/all, one sentence for the tooltip and a screen reader', async () => {
  const counts = await headMatches('en');
  assert.ok(counts.tabs > 1200 && counts.windows >= 2, JSON.stringify(counts));
  assert.match((await headSeen(tree)).label, /of 1,2\d\d tabs open$/);
  assert.match((await headSeen(tree)).shown[1], /^\d+\/1,2\d\d$/, 'the total is grouped');
  // Nothing is cut or scrolls sideways at 320 px.
  const fits = await tree.evaluate(() => {
    const head = document.querySelector('.toolbar .overview');
    return (
      document.documentElement.scrollWidth <= innerWidth &&
      head.getBoundingClientRect().right <= innerWidth &&
      head.scrollWidth <= head.clientWidth + 1
    );
  });
  assert.ok(fits, 'the head fits at 320 px');
  assert.deepEqual(s.errors, []);
});

test('the numbers follow windows opening and closing, a private window counts', async () => {
  const before = await headMatches('en');
  const windowId = await s.run(
    (urls) => chrome.windows.create({ url: urls, focused: false }).then((w) => w.id),
    [pages.url('head-1'), pages.url('head-2')],
  );
  const opened = await headMatches(
    'en',
    (c) => c.openWindows > before.openWindows && c.openTabs >= before.openTabs + 2,
  );
  assert.equal(opened.openWindows, before.openWindows + 1);
  assert.equal(opened.openTabs, before.openTabs + 2);

  const secret = `headsecret${Date.now()}`;
  const privateId = await s.run(
    (url) => chrome.windows.create({ url, incognito: true, focused: false }).then((w) => w.id),
    pages.url(secret),
  );
  const withPrivate = await headMatches('en', (c) => c.openWindows > opened.openWindows);
  assert.equal(withPrivate.openWindows, opened.openWindows + 1, 'the private window counts');
  const stored =
    readable(JSON.stringify(await s.allIndexedDb())) + JSON.stringify(await s.storage());
  assert.ok(!stored.includes(secret), 'nothing of the private window is stored');

  await s.run((id) => chrome.windows.remove(id), privateId);
  await s.run((id) => chrome.windows.remove(id), windowId);
  const closed = await headMatches('en', (c) => c.openWindows === before.openWindows);
  assert.equal(closed.openWindows, before.openWindows);
  // The closed window went to the archive, which the head leaves out.
  assert.ok(
    await waitFor(async () => (await s.nodes()).some((n) => n.archivedAt !== undefined)),
    'the closed window is in the archive',
  );
  const archived = await headMatches('en', (c) => c.windows === before.windows);
  assert.equal(archived.tabs, before.tabs, 'its tabs are not counted either');
  assert.deepEqual(s.errors, []);
});

test('German numbers and words; forced colors keep the open numbers bold', async () => {
  await s.setStorage({ language: 'de' });
  try {
    await tree.reload();
    await tree.waitForSelector('.toolbar .overview');
    await headMatches('de');
    assert.match((await headSeen(tree)).label, /von 1\.2\d\d Tabs offen$/);
    assert.match((await headSeen(tree)).shown[1], /^\d+\/1\.2\d\d$/, 'grouped the German way');
    await tree.emulateMediaFeatures([{ name: 'forced-colors', value: 'active' }]);
    const weights = await tree.$$eval('.toolbar .overview .open', (all) =>
      all.map((e) => getComputedStyle(e).fontWeight),
    );
    assert.deepEqual(weights, ['600', '600']);
  } finally {
    await tree.emulateMediaFeatures([]);
    await s.setStorage({ language: 'en' });
  }
  assert.deepEqual(s.errors, []);
});
