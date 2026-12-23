/* global chrome -- code run in the extension pages */
// Opening a saved window in Chrome: the window is created with the tab that comes to the
// front, the tabs before it open to its left (pinned ones pinned), the others after it, and
// no tab is created and closed again; each entry has
// its own tab, nothing twice. When Chrome refuses the first tab's address, the window opens
// as before: empty, the tabs, the empty tab closed (Firefox: `firefox.test.mjs`, with the
// placeholder page).
// covers: src/lib/background/browser-actions/opening.ts
// covers: src/lib/background/browser-actions/first-tab.ts
// covers: src/lib/background/browser-actions/window-create.ts, src/lib/tree/open-window.ts
// covers: src/lib/tree/sync.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  descendants,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  settled,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** Imports a saved window with these tabs; gives its entry. */
async function savedWindow(name, tabs) {
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([{ id: name, name, tabs }]),
  });
  return waitFor(async () =>
    (await s.viewNodes()).find((n) => n.type === 'window' && n.name === name),
  );
}

/** From now on, the tabs Chrome creates and the ones it closes. */
async function watchTabs() {
  await s.run(() => {
    // Listened to once; each call starts the lists anew.
    if (!globalThis.seen) {
      chrome.tabs.onCreated.addListener((tab) => globalThis.seen.created.push(tab.id));
      chrome.tabs.onRemoved.addListener((id) => globalThis.seen.removed.push(id));
    }
    globalThis.seen = { created: [], removed: [] };
  });
}

/** Opens the saved window; gives its browser window and its tabs, once all are there. */
async function open(w, count) {
  await s.send({ type: 'restore', nodeId: w.id });
  const windowId = await waitFor(
    async () => (await s.viewNodes()).find((n) => n.id === w.id)?.chromeWindowId ?? undefined,
  );
  const tabs = async () =>
    s.run(async (id) => chrome.tabs.query({ windowId: id }).catch(() => []), windowId);
  assert.ok(await waitFor(async () => (await tabs()).length === count), 'its tabs are open');
  assert.deepEqual(await settled(s, 15000), []);
  return { windowId, tabs: await tabs() };
}

test('opening a saved window in Chrome', { timeout: 120000 }, async (t) => {
  await t.test('created with the tab in front: no tab created and closed again', async () => {
    const w = await savedWindow('First tab', [
      { id: 'fp', url: pages.url('first-p'), title: 'p', pinned: true },
      { id: 'fa', url: pages.url('first-a'), title: 'a', active: true },
      { id: 'fb', url: pages.url('first-b'), title: 'b' },
    ]);
    await watchTabs();
    const { tabs } = await open(w, 3);
    const seen = await s.run(() => globalThis.seen);
    assert.deepEqual(seen.removed, [], 'no tab closed');
    assert.equal(seen.created.length, 3, `tabs created: ${JSON.stringify(seen.created)}`);
    assert.deepEqual(
      tabs.map((tab) => [(tab.url || tab.pendingUrl).replace(`${pages.base}/`, ''), tab.pinned]),
      [
        ['first-p', true],
        ['first-a', false],
        ['first-b', false],
      ],
    );
    const front = tabs.find((tab) => tab.active);
    assert.equal(front?.url, pages.url('first-a'), 'a in front');
    assert.equal(seen.created[0], front.id, 'the window came with a');
    // Each entry has its own tab, and there is no other entry.
    const entries = descendants(await s.viewNodes(), w.id).filter((n) => n.type === 'tab');
    assert.deepEqual(
      entries.map((n) => [n.url, n.chromeTabId, n.pinned === true]),
      tabs.map((tab) => [tab.url || tab.pendingUrl, tab.id, tab.pinned]),
    );
  });

  await t.test(
    'its first address refused: created empty as before, the empty tab closed',
    async () => {
      const refused = pages.url('refused-first');
      // Chrome refuses an address it may not open there (a `file://` page without access to
      // files; this test profile has that access): here the worker's `windows.create` does.
      await s.inWorker((url) => {
        const create = chrome.windows.create.bind(chrome.windows);
        chrome.windows.create = (data) =>
          data?.url === url
            ? Promise.reject(new Error('Cannot navigate to a file URL without local file access.'))
            : create(data);
      }, refused);
      const w = await savedWindow('Refused first', [
        { id: 'rf', url: refused, title: 'refused' },
        { id: 'ra', url: pages.url('refused-a'), title: 'a' },
      ]);
      await watchTabs();
      const { tabs } = await open(w, 2);
      const seen = await s.run(() => globalThis.seen);
      // The empty tab the window came with, created and closed.
      assert.equal(seen.removed.length, 1, `tabs closed: ${JSON.stringify(seen.removed)}`);
      assert.equal(seen.created.length, 3, `tabs created: ${JSON.stringify(seen.created)}`);
      const entries = descendants(await s.viewNodes(), w.id).filter((n) => n.type === 'tab');
      assert.deepEqual(
        entries.map((n) => [n.url, n.chromeTabId]),
        [
          [refused, tabs[0].id],
          [pages.url('refused-a'), tabs[1].id],
        ],
      );
    },
  );
});
