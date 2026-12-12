/* global chrome -- code run in the extension pages */
// Firefox, unlike Chrome (`pinned-close.test.mjs`), does not unpin a pinned tab before it
// closes it: a closed window keeps its pins, and unpinning by hand unpins at once.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { descendants, pageServer, removeTempDirs, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
let s;
const skip = firefoxSkip();

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const entries = async (windowNodeId) =>
  descendants(await s.viewNodes(), windowNodeId).filter((n) => n.type === 'tab');

/** A named window (kept when closed) of one pinned tab and one other. */
async function pinnedWindow(name) {
  const w = await s.run(
    async (urls) => {
      const w = await chrome.windows.create({ url: urls });
      const tabs = await chrome.tabs.query({ windowId: w.id });
      await chrome.tabs.update(tabs[0].id, { pinned: true });
      return { id: w.id, tabs: tabs.map((tab) => tab.id) };
    },
    [pages.url(`${name}-p`), pages.url(`${name}-b`)],
  );
  const node = await waitFor(async () =>
    (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === w.id),
  );
  await s.send({ type: 'rename', nodeId: node.id, name });
  await waitFor(async () => (await entries(node.id))[0]?.pinned === true);
  return { ...w, node: node.id };
}

test('Firefox: pinned tabs on close', { timeout: 120000, skip }, async (t) => {
  await t.test('a closed window keeps its pin; Firefox reports no unpin', async () => {
    const w = await pinnedWindow('ff-close');
    const unpins = await s.run(async (id) => {
      const seen = [];
      const note = (_, info) => {
        if ('pinned' in info) seen.push(info.pinned);
      };
      chrome.tabs.onUpdated.addListener(note);
      await chrome.windows.remove(id);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      chrome.tabs.onUpdated.removeListener(note);
      return seen;
    }, w.id);
    assert.deepEqual(unpins, []);
    const saved = await waitFor(async () => {
      const now = await entries(w.node);
      return now.every((n) => n.chromeTabId === null) ? now : undefined;
    });
    assert.deepEqual(
      saved.map((n) => [n.chromeTabId, n.pinned]),
      [
        [null, true],
        [null, false],
      ],
    );
  });

  await t.test('unpinned by hand: the entry is unpinned', async () => {
    const w = await pinnedWindow('ff-hand');
    await s.run((id) => chrome.tabs.update(id, { pinned: false }), w.tabs[0]);
    assert.ok(await waitFor(async () => (await entries(w.node))[0]?.pinned === false));
    await s.run((id) => chrome.windows.remove(id), w.id);
  });
});
