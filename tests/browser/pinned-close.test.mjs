/* global chrome -- code run in the extension pages */
// Chrome unpins every pinned tab a few milliseconds before it closes it, when its window
// closes and when the tab alone closes (`pinned: false` in `tabs.onUpdated`, then
// `tabs.onRemoved`). A saved entry keeps its pin; unpinning by hand still unpins (Firefox:
// `firefox-pinned-close.test.mjs`).
// covers: src/lib/background/unpin.ts, src/lib/background/browser-events.ts
// covers: src/lib/tree/closing.ts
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
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** Notes the pin changes Chrome reports, and its closes, from now on. */
async function watch() {
  await s.run(() => {
    if (!globalThis.seen) {
      chrome.tabs.onUpdated.addListener((id, info) => {
        if ('pinned' in info) globalThis.seen.push(['pinned', id, info.pinned]);
      });
      chrome.tabs.onRemoved.addListener((id) => globalThis.seen.push(['removed', id]));
    }
    globalThis.seen = [];
  });
}

/** A named window (kept when closed) with `pinned` pinned tabs first, then `plain` others. */
async function pinnedWindow(name, pinned, plain) {
  const urls = Array.from({ length: pinned + plain }, (_, i) => pages.url(`${name}-${i}`));
  const w = await s.run(
    async (urls, pinned) => {
      const w = await chrome.windows.create({ url: urls });
      const tabs = await chrome.tabs.query({ windowId: w.id });
      for (const tab of tabs.slice(0, pinned)) await chrome.tabs.update(tab.id, { pinned: true });
      return { id: w.id, tabs: tabs.map((tab) => tab.id) };
    },
    urls,
    pinned,
  );
  const node = await waitFor(async () =>
    (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === w.id),
  );
  await s.send({ type: 'rename', nodeId: node.id, name });
  await waitFor(async () => (await entries(node.id)).filter((n) => n.pinned).length === pinned);
  await settled(s, 15000);
  return { ...w, node: node.id };
}

/** The tab entries of a window, in tree order, as the background has them. */
async function entries(windowNodeId) {
  return descendants(await s.viewNodes(), windowNodeId).filter((n) => n.type === 'tab');
}

/** Past the wait for an unpin (`UNPIN_WAIT_MS`) and what follows it. */
async function pastUnpinWait() {
  await sleep(1000);
  await settled(s, 15000);
}

test('Chrome: closing pinned tabs keeps their pins', { timeout: 180000 }, async (t) => {
  for (const [pinned, plain] of [
    [1, 0],
    [2, 0],
    [2, 1],
  ]) {
    await t.test(`a window of ${pinned} pinned and ${plain} other tabs closed`, async () => {
      const w = await pinnedWindow(`close-${pinned}-${plain}`, pinned, plain);
      await watch();
      await s.run((id) => chrome.windows.remove(id), w.id);
      await pastUnpinWait();
      // What the fix is for: Chrome still unpins before the close.
      const seen = await s.run(() => globalThis.seen);
      assert.equal(
        seen.filter(([kind, , value]) => kind === 'pinned' && !value).length,
        pinned,
        'Chrome no longer unpins a tab before it closes it: the hold of unpins (src/lib/background/unpin.ts) may go',
      );
      const saved = await entries(w.node);
      assert.deepEqual(
        saved.map((n) => ({ open: n.chromeTabId !== null, pinned: n.pinned })),
        [
          ...Array.from({ length: pinned }, () => ({ open: false, pinned: true })),
          ...Array.from({ length: plain }, () => ({ open: false, pinned: false })),
        ],
      );
    });
  }

  await t.test('a pinned tab with a star closed alone stays saved and pinned', async () => {
    const w = await pinnedWindow('star', 1, 1);
    const [entry] = await entries(w.node);
    await s.send({ type: 'set-favorite', nodeIds: [entry.id], favorite: true });
    await waitFor(async () => (await entries(w.node))[0].favoriteAt !== undefined);
    await s.run((id) => chrome.tabs.remove(id), w.tabs[0]);
    await pastUnpinWait();
    const kept = (await entries(w.node)).find((n) => n.id === entry.id);
    assert.equal(kept?.chromeTabId, null);
    assert.equal(kept?.pinned, true);
    await s.run((id) => chrome.windows.remove(id), w.id);
  });

  await t.test('unpinned by hand: the entry is unpinned', async () => {
    const w = await pinnedWindow('by-hand', 1, 1);
    await s.run((id) => chrome.tabs.update(id, { pinned: false }), w.tabs[0]);
    const entry = await waitFor(async () => {
      const [first] = await entries(w.node);
      return first?.pinned === false ? first : undefined;
    });
    assert.notEqual(entry.chromeTabId, null);
    await s.run((id) => chrome.windows.remove(id), w.id);
  });
});
