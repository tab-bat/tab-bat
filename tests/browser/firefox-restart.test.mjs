// Restarts of the test Firefox with a window marked "Open at start" that is open when Firefox
// quits. Firefox hands out the same small window and tab ids again after a start, so the
// entries linked before must not take the new session's tabs by their ids: after each
// restart the marked window opens once with its pages, and no entry has lost its address.
// Firefox quits as its menu does (`quit()` in firefox.mjs). Skipped without a test Firefox on
// a developer's machine; on CI that fails.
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

test(
  'Firefox: a marked window open at the quit opens again after each restart, with its pages',
  { timeout: 240000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    pages = await pageServer();
    const daily = [pages.url('daily-1'), pages.url('daily-2')];
    const other = pages.url('other');
    const profile = firefoxProfile();
    const extension = firefoxExtensionCopy();
    s = await launchFirefox({ profile, extension });
    await s.send({
      type: 'import',
      data: backupOf([
        {
          id: 'daily',
          name: 'Daily',
          tabs: daily.map((url, i) => ({ id: `d${i}`, url })),
        },
      ]),
    });
    const dailyNode = async () => {
      const nodes = await s.nodes();
      return nodes.find((n) => n.type === 'window' && n.name === 'Daily');
    };
    const { id } = await waitFor(dailyNode);
    await s.send({ type: 'set-open-at-start', nodeIds: [id], on: true });
    await waitFor(async () => (await dailyNode())?.openAtStart === true);
    // Opened before the quit, and another window besides.
    await s.send({ type: 'restore', nodeId: id });
    await waitFor(async () => (await dailyNode())?.chromeWindowId);
    await s.run((url) => browser.windows.create({ url }), other);
    await waitFor(async () => (await s.nodes()).some((n) => n.url === other && n.chromeTabId));

    for (let round = 1; round <= 2; round++) {
      const before = (await s.nodes()).filter((n) => n.type === 'tab');
      await s.quit();
      s = await launchFirefox({ profile, extension });
      // Waits without a page of the test's: one would open as a tab in the marked window.
      const tabs = async () => {
        const { result } = await s.browser.connection.send('browsingContext.getTree', {
          maxDepth: 0,
        });
        return result.contexts.map((c) => c.url);
      };
      const opened = await waitFor(
        async () => {
          const now = await tabs();
          return daily.every((url) => now.includes(url));
        },
        { timeout: 30000, every: 500, soft: true },
      );
      assert.ok(
        opened,
        `round ${round}: opened with its pages (tabs: ${(await tabs()).join(', ')})`,
      );
      // Tab-Bat has linked the window to its entry; then a moment more, in which nothing may
      // open twice.
      await waitFor(
        async () => typeof (await s.nodes()).find((n) => n.id === id)?.chromeWindowId === 'number',
        { timeout: 20000 },
      );
      await sleep(2000);
      assert.equal(
        (await tabs()).filter((url) => daily.includes(url)).length,
        daily.length,
        `round ${round}: each page of the marked window once`,
      );

      const nodes = await s.nodes();
      const node = nodes.find((n) => n.id === id);
      assert.equal(typeof node?.chromeWindowId, 'number', `round ${round}: linked to its window`);
      const entries = nodes.filter((n) => n.type === 'tab' && n.parentId === id);
      assert.deepEqual(
        entries
          .filter((n) => daily.includes(n.url))
          .map((n) => n.url)
          .sort(),
        [...daily].sort(),
        `round ${round}: its entries keep their pages, each once`,
      );
      // Every entry from before is still there with its address, linked or not.
      for (const entry of before) {
        const now = nodes.find((n) => n.id === entry.id);
        assert.equal(now?.url, entry.url, `round ${round}: ${entry.url} kept`);
      }
    }
    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
  },
);
