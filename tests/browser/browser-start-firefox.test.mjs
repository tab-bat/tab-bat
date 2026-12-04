// The browser start in the test Firefox: a window marked "Open at start" opens after a
// restart, once. Firefox installs the temporary add-on anew after each start (firefox.mjs),
// which the start's rules take like a browser start, as they do in the test Chrome. Skipped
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
  'Firefox: a window marked "Open at start" opens after a restart, once',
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

    s = await launchFirefox({ profile, extension });
    const opened = await waitFor(
      async () => (await windows()).filter((w) => w.tabs.includes(daily)).length === 1,
      { timeout: 20000 },
    );
    assert.ok(opened, 'the marked window opened');
    // Waits on purpose: the window must not open a second time.
    await sleep(3000);
    assert.equal((await windows()).filter((w) => w.tabs.includes(daily)).length, 1, 'once');
    assert.notEqual((await windowOf()).chromeWindowId, null, 'linked to its entry');
  },
);
