/* global chrome -- code run in the extension's worker and in a page */
// "Tab-Bat: Add link to" in Chrome, which gives no link text with the click: the label of the
// link is read in the tab the menu was used in (activeTab, granted by the click, and
// scripting). Headless Chrome cannot click its own menu, and a dispatched click grants no
// activeTab: the copy of the extension here holds access to the test pages' address instead,
// which lets the same script run. Also: the two permissions add no install warning.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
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
let extension;

before(async () => {
  pages = await pageServer();
  extension = extensionCopy({ hosts: ['http://127.0.0.1/*'] });
  s = await launch({ profile: tempDir('profile'), extension });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test('activeTab and scripting add no install warning in Chrome', async () => {
  const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8'));
  manifest.host_permissions = [];
  assert.ok(manifest.permissions.includes('activeTab'), 'activeTab in the manifest');
  assert.ok(manifest.permissions.includes('scripting'), 'scripting in the manifest');
  const without = {
    ...manifest,
    permissions: manifest.permissions.filter((p) => p !== 'activeTab' && p !== 'scripting'),
  };
  const warnings = (m) =>
    s.inWorker(
      (text) =>
        new Promise((resolve) => chrome.management.getPermissionWarningsByManifest(text, resolve)),
      JSON.stringify(m),
    );
  assert.deepEqual(await warnings(manifest), await warnings(without));
});

test('a saved link takes the label the page gives it', { timeout: 120000 }, async () => {
  // The page with the links, and a window to save them into, closed so that it is saved.
  const pageWindow = await s.run(
    (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
    pages.url('videos'),
  );
  const targetWindow = await s.run(
    (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
    pages.url('target'),
  );
  assert.deepEqual(await settled(s, 15000), []);
  const target = (await s.nodes()).find(
    (n) => n.type === 'window' && n.chromeWindowId === targetWindow,
  );
  await s.send({ type: 'rename', nodeId: target.id, name: 'Later' });
  await s.run((id) => chrome.windows.remove(id), targetWindow);
  assert.ok(
    await waitFor(async () =>
      (await s.nodes()).some((n) => n.id === target.id && n.chromeWindowId === null),
    ),
  );
  const [tab] = await s.run((id) => chrome.tabs.query({ windowId: id }), pageWindow);
  assert.ok(
    await waitFor(
      async () => (await s.run((id) => chrome.tabs.get(id), tab.id)).status === 'complete',
    ),
  );
  // A thumbnail without text, and the video's title beside it with the same address.
  const video = pages.url('watch-1');
  const bare = pages.url('bare');
  await s.run(
    (tabId, links) =>
      chrome.scripting.executeScript({
        target: { tabId },
        func: (one, two) => {
          document.body.insertAdjacentHTML(
            'beforeend',
            `<a href="${one}"><img src="/nothing.png"></a><a href="${one}">Episode 1: the start</a>` +
              `<a href="${two}"><img src="/nothing.png"></a>`,
          );
        },
        args: links,
      }),
    tab.id,
    [video, bare],
  );
  const click = (linkUrl) =>
    s.inWorker(
      (info, source) => chrome.contextMenus.onClicked.dispatch(info, source),
      { menuItemId: `tb-link:open:t:${target.id}`, linkUrl, editable: false },
      { id: tab.id, incognito: false },
    );
  const saved = async (url) => (await s.nodes()).filter((n) => n.type === 'tab' && n.url === url);
  /** The reads of a link's label in the page, as the log has them (counts only). */
  const reads = async () =>
    (await s.diagnostics()).filter((entry) => entry.kind === 'link-label').map((e) => e.data);
  /** Waits for the read the click made: done, with or without a label. */
  const readDone = async (before, taken) => {
    const read = await waitFor(async () => (await reads())[before]);
    assert.equal(read.taken, taken, `the read: ${JSON.stringify(read)}`);
  };

  let before = (await reads()).length;
  await click(video);
  await readDone(before, true);
  assert.ok(await waitFor(async () => (await saved(video)).length === 1), 'saved');
  // The label is read, the tree matches the browser and has been still for a moment: a
  // label taken in late would have changed the title by now.
  assert.deepEqual(await settled(s), []);
  assert.equal((await saved(video))[0].title, 'Episode 1: the start');

  // No label anywhere: the read finds none, and the address stays the title.
  before = (await reads()).length;
  await click(bare);
  await readDone(before, false);
  assert.ok(await waitFor(async () => (await saved(bare)).length === 1), 'saved');
  assert.deepEqual(await settled(s), []);
  assert.equal((await saved(bare))[0].title, bare);
  assert.deepEqual(s.errors, []);
});
