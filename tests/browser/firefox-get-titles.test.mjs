// Titles of saved tabs fetched from their pages in the test Firefox, as `get-titles.test.mjs`
// for Chrome; and Firefox quits while pages load and opens its tabs again: those opened for
// titles close and are no entries. Skipped without a test Firefox on a developer's machine; on
// CI that fails.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { removeTempDirs, sleep, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';
import {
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

after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test(
  'Firefox: titles fetched from their pages',
  { timeout: 300000, skip: firefoxSkip() },
  async (t) => {
    requireFirefox();
    pages = await titlePages();
    const profile = firefoxProfile();
    const extension = firefoxExtensionCopy();
    // Firefox opens the tabs of the last session again.
    const prefs = { 'browser.startup.page': 3 };
    s = await launchFirefox({ profile, extension, prefs });
    await s.setStorage({ language: 'en' });
    const tree = await s.extensionPage('tree.html');
    await tree.waitForSelector('.tree');

    await titleSteps(t, s, tree, pages);
    await wrongPageSteps(t, s, tree, pages);
    await oneTabSteps(t, s, tree, pages, { firefox: true });
    await t.test('a tab the user goes to stays', () => takesOver(s, tree, pages));

    await t.test('Firefox quits in between: the tabs close, none is an entry', async () => {
      const cut = await importBare(s, pages, 'Cut', ['g', 'untitled-1', 'untitled-2']);
      await s.send({ type: 'get-titles', nodeIds: [cut.id], missing: true });
      await waitFor(async () => (await titlesOf(s, cut.tabs))[0] === 'Page g');
      // Loaded, and waited for as they have no title: Firefox opens them again.
      await waitFor(
        async () => pages.visits.filter((path) => path.startsWith('untitled')).length === 2,
      );
      await sleep(1000);
      await s.quit();
      s = await launchFirefox({ profile, extension, prefs });
      await waitFor(async () => (await titlesOf(s, cut.tabs))[0] === 'Page g');
      const gone = await waitFor(async () => (await openPages(s, pages)).length === 0, {
        soft: true,
      });
      assert.ok(gone, `the tabs left are closed (open: ${await openPages(s, pages)})`);
      const open = (await s.nodes()).filter((n) => n.type === 'tab' && n.chromeTabId !== null);
      assert.deepEqual(
        open.filter((n) => n.url.startsWith(pages.base)).map((n) => n.url),
        [],
        'none is an entry',
      );
    });

    // Last: the window it opens again stays open.
    await t.test('tab by tab, with a title tab in the window: the next opens', () =>
      nextTabStep(s, pages),
    );
  },
);
