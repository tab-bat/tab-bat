/* global chrome -- code run in the extension pages */
// A window opened from the archive in the test Firefox, through the tree page: the mark in its
// row and the dashed frame, closing it sends it back to the archive whole, and a click on the
// mark ("Keep in the list") keeps it whole in the list instead. As `from-archive.test.mjs` for
// Chrome. Skipped without a test Firefox on a developer's machine; on CI that fails.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { descendants, graceOver, pageServer, removeTempDirs, waitFor } from './lib.mjs';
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

const tabsIn = (nodes, id) => descendants(nodes, id).filter((n) => n.type === 'tab');

/** A window with three pages, closed in the browser: it goes to the archive. */
async function archivedWindow(prefix) {
  const urls = ['a', 'b', 'c'].map((n) => pages.url(`${prefix}-${n}`));
  const windowId = await s.run((url) => chrome.windows.create({ url }).then((w) => w.id), urls);
  const nodeId = await waitFor(async () => {
    const nodes = await s.nodes();
    const node = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    // Linked, and with their addresses: Firefox reports `about:blank` until a tab's load starts.
    const tabs = node ? tabsIn(nodes, node.id) : [];
    return tabs.length === 3 && tabs.every((n, i) => n.chromeTabId !== null && n.url === urls[i])
      ? node.id
      : undefined;
  });
  await s.run((id) => chrome.windows.remove(id), windowId);
  const archived = await waitFor(
    async () => {
      const node = (await s.nodes()).find((n) => n.id === nodeId);
      return node?.archivedAt ? node : undefined;
    },
    { timeout: 10000 },
  );
  return { nodeId, urls, archivedAt: archived.archivedAt };
}

/** Opens the second tab of the archived window as a click in the tree does. */
async function openOneTab(nodeId) {
  const second = tabsIn(await s.nodes(), nodeId)[1];
  await s.send({ type: 'restore', nodeId: second.id });
  const node = await waitFor(async () => {
    const n = (await s.nodes()).find((x) => x.id === nodeId);
    return n?.chromeWindowId && n.fromArchive ? n : undefined;
  });
  // Until the opened tab is linked to its entry.
  await waitFor(async () => tabsIn(await s.nodes(), nodeId)[1].chromeTabId !== null);
  return node.chromeWindowId;
}

test(
  'Firefox: a window opened from the archive, its mark and "Keep in the list"',
  { timeout: 180000, skip: firefoxSkip() },
  async (t) => {
    requireFirefox();
    pages = await pageServer();
    s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
    // The texts below are the English ones (the test Firefox asks for German).
    await s.setStorage({ language: 'en' });
    // The tree page before the windows of the test, so that it never opens as a tab in the
    // window opened from the archive.
    const tree = await s.extensionPage('tree.html');
    await tree.waitForSelector('.tree');

    await t.test('the mark shows, and the window goes back to the archive whole', async () => {
      const { nodeId, urls, archivedAt } = await archivedWindow('ghost');
      const windowId = await openOneTab(nodeId);
      const nodes = await s.nodes();
      assert.equal(nodes.find((n) => n.id === nodeId).archivedAt, undefined, 'out of the archive');
      assert.deepEqual(
        tabsIn(nodes, nodeId).map((n) => n.chromeTabId !== null),
        [false, true, false],
        'only the tab opened is open',
      );
      const mark = await tree.waitForSelector(`.row[data-id="${nodeId}"] .ghost-mark`);
      assert.equal(await mark.evaluate((m) => m.textContent.trim()), 'From archive');
      assert.equal(
        await tree.evaluate(
          (id) =>
            document
              .querySelector(`.row[data-id="${id}"]`)
              .closest('li')
              .classList.contains('ghost'),
          nodeId,
        ),
        true,
        'the dashed frame',
      );

      await s.run((id) => chrome.windows.remove(id), windowId);
      const back = await waitFor(
        async () => {
          const n = (await s.nodes()).find((x) => x.id === nodeId);
          return n?.archivedAt ? n : undefined;
        },
        { timeout: 10000 },
      );
      assert.ok(back.archivedAt > archivedAt, 'at the top of the archive');
      assert.equal(back.fromArchive, undefined);
      assert.deepEqual(
        tabsIn(await s.nodes(), nodeId).map((n) => [n.url, n.chromeTabId]),
        urls.map((url) => [url, null]),
        'every tab back, the one opened too, as saved entries',
      );
      await tree.waitForSelector(`.row[data-id="${nodeId}"] .ghost-mark`, { hidden: true });
    });

    await t.test('a click on the mark keeps it whole in the list', async () => {
      const { nodeId } = await archivedWindow('kept');
      const windowId = await openOneTab(nodeId);
      const mark = await tree.waitForSelector(`.row[data-id="${nodeId}"] .ghost-mark`);
      await mark.click();
      await waitFor(async () => (await s.nodes()).find((n) => n.id === nodeId).keepInList === true);
      await tree.waitForSelector(`.row[data-id="${nodeId}"] .ghost-mark`, { hidden: true });

      await s.run((id) => chrome.windows.remove(id), windowId);
      await waitFor(
        async () => (await s.nodes()).find((x) => x.id === nodeId)?.chromeWindowId === null,
        { timeout: 10000 },
      );
      // The grace period of a closed window is over (it could still go to the archive before).
      await graceOver(s, nodeId);
      const nodes = await s.nodes();
      assert.equal(nodes.find((n) => n.id === nodeId).archivedAt, undefined, 'stays in the list');
      assert.deepEqual(
        tabsIn(nodes, nodeId).map((n) => n.chromeTabId),
        [null, null, null],
        'with all its tabs, saved',
      );
      assert.ok(
        !nodes.some(
          (n) =>
            n.type === 'window' &&
            n.archivedAt &&
            n.id !== nodeId &&
            descendants(nodes, n.id).some((x) => x.url?.includes('kept-')),
        ),
        'nothing of it in the archive',
      );
      // For good: opened again from the list and closed, it stays there again.
      await s.send({ type: 'restore', nodeId: tabsIn(nodes, nodeId)[1].id });
      const again = await waitFor(async () => {
        const now = await s.nodes();
        const linked = tabsIn(now, nodeId)[1].chromeTabId !== null;
        return linked ? now.find((n) => n.id === nodeId).chromeWindowId : undefined;
      });
      await s.run((id) => chrome.windows.remove(id), again);
      await waitFor(
        async () => (await s.nodes()).find((x) => x.id === nodeId)?.chromeWindowId === null,
        { timeout: 10000 },
      );
      await graceOver(s, nodeId);
      const later = await s.nodes();
      assert.equal(later.find((n) => n.id === nodeId).archivedAt, undefined, 'stays again');
      assert.equal(tabsIn(later, nodeId).length, 3, 'with all its tabs again');
    });

    await tree.close();
    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
  },
);
