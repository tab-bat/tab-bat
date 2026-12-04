// The browser start in the test Firefox: a window marked "Open at start" opens after a
// restart, once, and the empty start window (Firefox's home page) closes. Firefox installs
// the temporary add-on anew after each start (firefox.mjs), with `onInstalled` "install",
// which counts as a browser start, as in the test Chrome. Skipped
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
    await s.setStorage({ openAtStart: true, closeStartWindow: true });
    await s.close();

    s = await launchFirefox({ profile, extension, startPage: 'about:home' });
    // Waits on purpose, without a page of the test's: reading opens an extension page as a
    // tab, and a start window with a second tab is no longer empty and stays.
    await sleep(12000);
    const all = await windows();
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
  },
);
