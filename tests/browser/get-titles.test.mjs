/* global chrome -- code run in the extension pages and its worker */
// Titles of saved tabs fetched from their pages, from the context menu: one tab, a window with
// one page that leads elsewhere, stopping, no answer, undo; the tabs opened for it never enter
// the tree and are closed again, also after the background stopped in between; one the user
// goes to becomes an ordinary tab. (What each case does in detail: `title-run.test.ts`.)
// covers: src/lib/background/title-run.ts, src/lib/background/title-tabs.ts
// covers: src/lib/tree/page-title.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, removeTempDirs, sleep, tempDir, waitFor } from './lib.mjs';
import {
  chooseInMenu,
  importBare,
  nextTabStep,
  oneTabSteps,
  openPages,
  takesOver,
  titlePages,
  titlesOf,
  titleSteps,
  wrongPageSteps,
} from './titles.mjs';

let pages;
let s;
let tree;
const profile = tempDir('profile');
const extension = extensionCopy();

async function openTree() {
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 500, height: 900 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree');
}

before(async () => {
  pages = await titlePages();
  s = await launch({ profile, extension });
  await s.control();
  await s.setStorage({ language: 'en' });
  await openTree();
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test('titles fetched from their pages', async (t) => {
  await titleSteps(t, s, tree, pages);
  await wrongPageSteps(t, s, tree, pages);
  await oneTabSteps(t, s, tree, pages);

  await t.test('a tab the user goes to stays', () => takesOver(s, tree, pages));

  await t.test('the background stops in between: the tabs close, none is an entry', async () => {
    const cut = await importBare(s, pages, 'Cut', ['g', 'silent-6', 'silent-7']);
    await chooseInMenu(tree, cut.id, 'Get missing titles');
    await waitFor(async () => (await titlesOf(s, cut.tabs))[0] === 'Page g');
    const count = (await s.nodes()).length;
    assert.ok(await s.stopWorker({ mayWake: true }), 'the background is stopped');
    const gone = await waitFor(async () => (await openPages(s, pages)).length === 0, {
      soft: true,
    });
    assert.ok(gone, `the tabs left are closed (open: ${await openPages(s, pages)})`);
    const nodes = await s.nodes();
    assert.equal(nodes.length, count, 'no entry came or went');
    assert.equal((await titlesOf(s, cut.tabs))[0], 'Page g', 'the title already there stays');
    assert.equal(
      await s.run(() => chrome.storage.local.get('titleTabs').then((all) => all.titleTabs?.length)),
      0,
      'nothing is noted down any more',
    );
  });

  await t.test('Chrome quits in between and starts with the last session: the same', async () => {
    const cut = await importBare(s, pages, 'Quit', ['h', 'untitled-1', 'untitled-2']);
    // The user's page in front: the tree's tab does not come back, and the one beside it, one
    // of those opened for titles, would be in front and so count as the user's.
    const mine = pages.url('mine');
    await s.run((url) => chrome.tabs.create({ url, active: true }).then(() => true), mine);
    await waitFor(async () => (await s.nodes()).some((n) => n.url === mine && n.chromeTabId));
    await s.send({ type: 'get-titles', nodeIds: [cut.id], missing: true });
    await waitFor(async () => (await titlesOf(s, cut.tabs))[0] === 'Page h');
    // Loaded, and waited for as they have no title: Chrome opens them again.
    await waitFor(
      async () => pages.visits.filter((path) => path.startsWith('untitled')).length === 2,
    );
    await sleep(1000);
    assert.deepEqual(s.errors, []);
    await s.close();
    s = await launch({ profile, extension, restore: true });
    await waitFor(async () => (await titlesOf(s, cut.tabs))[0] === 'Page h');
    const gone = await waitFor(async () => (await openPages(s, pages)).join() === mine, {
      soft: true,
    });
    assert.ok(gone, `the tabs left are closed (open: ${await openPages(s, pages)})`);
    const open = (await s.nodes()).filter((n) => n.type === 'tab' && n.chromeTabId !== null);
    assert.deepEqual(
      open.filter((n) => n.url.startsWith(pages.base)).map((n) => n.url),
      [mine],
      'only the user’s page is an entry',
    );
  });

  // Last: the window it opens again stays open.
  await t.test('tab by tab, with a title tab in the window: the next opens', () =>
    nextTabStep(s, pages),
  );
  assert.deepEqual(s.errors, []);
});
