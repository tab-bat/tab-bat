/* global chrome -- code run in the extension pages */
// A tab Chrome unloads while the background sleeps: Chrome may give the unloaded tab a new id
// (`tabs.onReplaced`), and that event wakes the background. The window keeps its entry, with
// its name, and its tab is there once; also when it was the window's only tab.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  descendants,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  settled,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  // Chrome for Testing unloads a tab in place and keeps its id; the everyday Chrome may still
  // unload the older way, replacing the tab, as this switch makes the test Chrome do.
  s = await launch({
    profile: tempDir('profile'),
    extension: extensionCopy(),
    args: ['--disable-features=WebContentsDiscard'],
  });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** A named window, not focused, with the given pages; the last one in front. */
async function makeWindow(name, count) {
  const urls = Array.from({ length: count }, (_, i) => pages.url(`${name}-${i}`));
  const windowId = await s.run(
    async (urls) => (await chrome.windows.create({ url: urls, focused: false })).id,
    urls,
  );
  await waitFor(async () =>
    (await s.run((id) => chrome.tabs.query({ windowId: id }), windowId)).every(
      (tab) => tab.status === 'complete' && tab.title === new URL(tab.url).pathname.slice(1),
    ),
  );
  assert.deepEqual(await settled(s, 15000), []);
  const win = (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId);
  await s.send({ type: 'rename', nodeId: win.id, name });
  await waitFor(async () => (await s.viewNodes()).some((n) => n.name === name));
  return { id: win.id, windowId, urls };
}

/**
 * Unloads the window's first tab from a page that runs no extension code, with the background
 * stopped, and waits until the background woke and settled. The ids before and after.
 */
async function discardAsleep(w) {
  const quiet = await s.quiet();
  const tabId = await s.run(
    async (id) => (await chrome.tabs.query({ windowId: id }))[0].id,
    w.windowId,
  );
  await s.closeViews();
  // The background takes in that the views went before it stops.
  await sleep(300);
  assert.ok(await s.stopWorker(), 'the background is stopped');
  const discarded = await quiet.evaluate((id) => chrome.tabs.discard(id), tabId);
  assert.ok(
    await waitFor(async () => s.workerRunning(), { timeout: 5000 }),
    'the event wakes the background',
  );
  assert.deepEqual(await settled(s, 15000), []);
  return { before: tabId, after: discarded.id };
}

/** The window entries holding one of the pages, and their tabs. */
async function entriesOf(w) {
  const nodes = await s.nodes();
  return nodes
    .filter((n) => n.type === 'window')
    .map((win) => ({
      win,
      tabs: descendants(nodes, win.id).filter((n) => n.type === 'tab' && w.urls.includes(n.url)),
    }))
    .filter((e) => e.tabs.length > 0);
}

test('a tab unloaded while the background sleeps', { timeout: 120000 }, async (t) => {
  for (const count of [1, 2]) {
    await t.test(`a window of ${count} tab(s): one entry, named and open`, async () => {
      const w = await makeWindow(`asleep${count}`, count);
      const ids = await discardAsleep(w);
      // Kept, the test would show nothing.
      assert.notEqual(ids.after, ids.before, 'Chrome replaced the tab on unloading it');
      const found = await waitFor(
        async () => {
          const entries = await entriesOf(w);
          const tabs = entries.flatMap((e) => e.tabs);
          return tabs.length === count && tabs.every((n) => n.chromeTabId !== ids.before)
            ? entries
            : undefined;
        },
        { soft: true, timeout: 15000 },
      );
      const entries = found ?? (await entriesOf(w));
      assert.equal(
        entries.length,
        1,
        `one window entry: ${JSON.stringify(entries.map((e) => [e.win.name, e.win.chromeWindowId, e.tabs.map((n) => n.chromeTabId)]))}`,
      );
      assert.equal(entries[0].win.id, w.id, 'the entry the window had');
      assert.equal(entries[0].win.name, `asleep${count}`);
      assert.equal(entries[0].win.chromeWindowId, w.windowId);
      assert.equal(entries[0].tabs.length, count);
      assert.ok(entries[0].tabs.some((n) => n.chromeTabId === ids.after));
    });
  }
});
