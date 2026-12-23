// A window that Firefox brings back at its start with only its pinned tabs, also without "Open
// previous windows and tabs": Tab-Bat takes it as the saved window those pinned tabs belong to
// (not a new window beside it), and a window worked tab by tab opens its next tab into it. The
// test Firefox brings the pinned tab back in a window of its own (the start window with its
// blank page stays apart); the new tab page beside the pinned tab, as seen in a real Firefox,
// is held by the unit tests (`pinned-start.test.ts`). Firefox quits as its menu does (`quit()`
// in firefox.mjs), so that it keeps the last session. Skipped without a test Firefox on a
// developer's machine; on CI that fails.
// covers: src/lib/background/browser-start.ts, src/lib/tree/window-match.ts, src/lib/tree/sync.ts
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
  'Firefox: a window brought back with only its pinned tab is the saved window, its next tab opens',
  { timeout: 180000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    pages = await pageServer();
    const [pinned, first, second] = ['start-pinned', 'read-1', 'read-2'].map((p) => pages.url(p));
    const profile = firefoxProfile();
    const extension = firefoxExtensionCopy();
    s = await launchFirefox({ profile, extension });
    await s.send({
      type: 'import',
      data: backupOf([
        {
          id: 'reading',
          name: 'Reading',
          locked: true,
          nextOnClose: 'order',
          tabs: [
            { id: 'r0', url: pinned, pinned: true },
            { id: 'r1', url: first },
            { id: 'r2', url: second },
          ],
        },
      ]),
    });
    const readingNode = async () =>
      (await s.nodes()).find((n) => n.type === 'window' && n.name === 'Reading');
    const { id } = await waitFor(readingNode);
    // Opened from Tab-Bat: its pinned start tab and its next tab; the tab after it opened by
    // hand, so that the one pinned page is too little for the rule that matches windows (one
    // of three open at the quit).
    await s.send({ type: 'restore', nodeId: id });
    const entryOf = async (url) => (await s.nodes()).find((n) => n.type === 'tab' && n.url === url);
    await waitFor(async () => (await entryOf(first))?.chromeTabId);
    await s.send({ type: 'restore', nodeId: (await entryOf(second)).id });
    await waitFor(async () => (await entryOf(second))?.chromeTabId);
    // It is the last normal window when Firefox quits; Tab-Bat's own window stays beside it.
    const readingWindow = (await readingNode()).chromeWindowId;
    await s.run(
      (keep) =>
        browser.windows
          .getAll()
          .then((all) =>
            Promise.all(
              all
                .filter((w) => w.type === 'normal' && w.id !== keep)
                .map((w) => browser.windows.remove(w.id)),
            ),
          ),
      readingWindow,
    );
    await s.quit();

    // Firefox starts with its blank window and brings back the pinned tab; the rest of the
    // last session stays closed.
    s = await launchFirefox({ profile, extension });
    // Waits without a page of the test's: one would open as a tab in the restored window, a
    // tab that is not pinned.
    const tabs = async () => {
      const { result } = await s.browser.connection.send('browsingContext.getTree', {
        maxDepth: 0,
      });
      return result.contexts.map((c) => c.url);
    };
    const settled = await waitFor(
      async () => {
        const now = await tabs();
        return now.includes(pinned) && now.includes(first);
      },
      { timeout: 30000, every: 500, soft: true },
    );
    assert.ok(
      settled,
      `the pinned tab came back with the next tab (tabs: ${(await tabs()).join(', ')})`,
    );
    // A moment more, in which nothing may open twice.
    await sleep(2000);
    const now = await tabs();
    assert.deepEqual(
      now.filter((url) => [pinned, first, second].includes(url)),
      [pinned, first],
      'the pinned tab and the next tab once each, the tab after it saved',
    );

    const nodes = await s.nodes();
    const holders = nodes
      .filter((n) => n.type === 'tab' && n.url === pinned)
      .map((n) => n.parentId);
    assert.deepEqual(holders, [id], 'one window entry with the pinned page, no duplicate');
    const reading = nodes.find((n) => n.id === id);
    assert.equal(typeof reading?.chromeWindowId, 'number', 'the saved window took it over');
    // In the order of the tree; the test's own page opened as a tab in it left out.
    const entries = reading.children
      .map((child) => nodes.find((n) => n.id === child))
      .filter((n) => n.type === 'tab' && n.url.startsWith('http'));
    assert.deepEqual(
      entries.map((n) => [n.url, n.pinned, typeof n.chromeTabId === 'number']),
      [
        [pinned, true, true],
        [first, false, true],
        [second, false, false],
      ],
      'its entries: the pinned one keeps its pin and place, the next one open',
    );
    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
  },
);
