// The browser start in the test Firefox: a window marked "Open at start" opens after a
// restart, once, the empty start window (Firefox's home page) closes, and a window the user
// opens later stays. Firefox installs the temporary add-on anew after each start
// (firefox.mjs), with `onInstalled` "install", which counts as a browser start, as in the
// test Chrome. Skipped
// without a test Firefox on a developer's machine; on CI that fails.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { backupOf, pageServer, removeTempDirs, sleep, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
let s;

after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const windows = () =>
  s.run(() =>
    browser.windows
      .getAll({ populate: true })
      .then((all) => all.map((w) => ({ id: w.id, type: w.type, tabs: w.tabs.map((t) => t.url) }))),
  );

test(
  'Firefox: a window marked "Open at start" opens after a restart, once; the start window closes',
  { timeout: 180000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    pages = await pageServer();
    const daily = pages.url('daily');
    const profile = firefoxProfile();
    const extension = firefoxExtensionCopy();
    s = await launchFirefox({ profile, extension });
    await s.send({
      type: 'import',
      data: backupOf([{ id: 'daily', name: 'Daily', tabs: [{ id: 'd1', url: daily }] }]),
    });
    const windowOf = async () => {
      const nodes = await s.nodes();
      const tab = nodes.find((n) => n.type === 'tab' && n.url === daily);
      return tab && nodes.find((n) => n.id === tab.parentId);
    };
    const node = await waitFor(windowOf);
    await s.send({ type: 'set-open-at-start', nodeIds: [node.id], on: true });
    await waitFor(async () => (await windowOf())?.openAtStart === true);
    await s.setStorage({ closeStartWindow: true });
    await s.close();

    s = await launchFirefox({ profile, extension, startPage: 'about:home' });
    // Waits without a page of the test's: reading opens an extension page as a tab, and a
    // start window with a second tab is no longer empty and stays. WebDriver BiDi lists the
    // tabs without opening one: until the marked window is open and the start window gone.
    const tabs = async () => {
      const { result } = await s.browser.connection.send('browsingContext.getTree', {
        maxDepth: 0,
      });
      return result.contexts.map((c) => c.url);
    };
    const started = await waitFor(
      async () => {
        const now = await tabs();
        return now.includes(daily) && !now.includes('about:home');
      },
      { timeout: 30000, every: 500, soft: true },
    );
    // A moment more, in which nothing may open twice.
    await sleep(3000);
    const all = await windows();
    assert.ok(started, `started as marked (tabs: ${(await tabs()).join(', ')})`);
    assert.equal(all.filter((w) => w.tabs.includes(daily)).length, 1, 'opened once');
    assert.deepEqual(
      all.filter((w) => w.tabs.includes('about:home')),
      [],
      'the start window with the home page closed',
    );
    // Firefox starts with one window: with it closed, the marked one is the only normal one
    // (the test's page opens as a tab in it).
    assert.deepEqual(
      all.filter((w) => w.type === 'normal' && !w.tabs.includes(daily)),
      [],
      'no other window left',
    );
    assert.notEqual((await windowOf()).chromeWindowId, null, 'linked to its entry');
    const hint = await waitFor(
      async () => (await s.storage('startWindowHintShown')).startWindowHintShown,
      { timeout: 20000, soft: true },
    );
    assert.equal(hint, true, 'the tree was told once');

    // A window the user opens after the start, with only a new tab: nothing closes it.
    const later = await s.run(() => browser.windows.create({}).then((w) => w.id));
    // Waits on purpose: the test asserts that nothing closes it.
    await sleep(3000);
    assert.ok(
      (await s.run(() => browser.windows.getAll())).some((w) => w.id === later),
      'a window opened later stays',
    );
    await s.run((id) => browser.windows.remove(id), later);
    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
  },
);
