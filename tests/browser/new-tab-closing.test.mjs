/* global chrome -- code run in the extension pages and its worker */
// A window closed in the browser that holds only new tab pages does not go to the archive:
// nothing of it stays. A named one stays in the list; one with a saved tab keeps that tab,
// and its open new tab goes without a window of its own in the archive.
// covers: src/lib/tree/closing.ts, src/lib/tree/new-tab.ts, src/lib/tree/sync.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  descendants,
  extensionCopy,
  graceOver,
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

/** A new browser window with the browser's own new tab (no address given), and its node. */
async function newTabWindow() {
  const windowId = await s.run(() => chrome.windows.create({ focused: false }).then((w) => w.id));
  const node = await waitFor(async () => {
    const nodes = await s.nodes();
    const window = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    const tabs = window ? descendants(nodes, window.id).filter((n) => n.type === 'tab') : [];
    return tabs.length > 0 && tabs.every((tab) => tab.url === 'chrome://newtab/')
      ? window
      : undefined;
  });
  assert.ok(node, 'the window and its new tab are in the tree');
  return { windowId, node };
}

const closeWindow = (windowId) => s.run((id) => chrome.windows.remove(id), windowId);

/** Waits until closing the window was decided (`graceOver`), and gives the tree then. */
async function closed(nodeId) {
  assert.ok(await graceOver(s, nodeId), 'closing was decided');
  return s.nodes();
}

test('a window of new tabs only goes when it closes; a kept one does not', async (t) => {
  await t.test('new tabs only: not in the archive, nothing of it stays', async () => {
    const { windowId, node } = await newTabWindow();
    await s.run((id) => chrome.tabs.create({ windowId: id, active: false }), windowId);
    await waitFor(
      async () =>
        descendants(await s.nodes(), node.id).filter((n) => n.type === 'tab').length === 2,
    );
    const archivedBefore = (await s.nodes()).filter((n) => n.archivedAt !== undefined).length;
    await closeWindow(windowId);
    const nodes = await closed(node.id);
    assert.equal(
      nodes.find((n) => n.id === node.id),
      undefined,
      'the window is not in the tree',
    );
    assert.equal(
      nodes.filter((n) => n.archivedAt !== undefined).length,
      archivedBefore,
      'nothing went to the archive',
    );
    assert.deepEqual(await settled(s), []);
  });

  await t.test('a named one stays in the list', async () => {
    const { windowId, node } = await newTabWindow();
    await s.send({ type: 'rename', nodeId: node.id, name: 'Kept new tab' });
    await waitFor(async () => (await s.nodes()).find((n) => n.id === node.id)?.name);
    await closeWindow(windowId);
    const nodes = await closed(node.id);
    const kept = nodes.find((n) => n.id === node.id);
    assert.ok(kept && kept.chromeWindowId === null, 'saved');
    assert.equal(kept.archivedAt, undefined, 'in the list, not in the archive');
  });

  await t.test('one with a saved tab: the tab stays, the new tab goes', async () => {
    const { windowId, node } = await newTabWindow();
    const page = pages.url('saved-beside-new-tab');
    await s.run(
      (id, url) => chrome.tabs.create({ windowId: id, url, active: false }),
      windowId,
      page,
    );
    const saved = await waitFor(async () =>
      (await s.nodes()).find((n) => n.type === 'tab' && n.url === page && n.parentId === node.id),
    );
    await s.send({ type: 'save-close', nodeId: saved.id });
    await waitFor(
      async () => (await s.nodes()).find((n) => n.id === saved.id)?.chromeTabId === null,
    );
    const archivedBefore = (await s.nodes()).filter((n) => n.archivedAt !== undefined).length;
    await closeWindow(windowId);
    const nodes = await closed(node.id);
    const kept = nodes.find((n) => n.id === node.id);
    assert.ok(kept && kept.chromeWindowId === null, 'the window stays saved');
    assert.deepEqual(
      descendants(nodes, node.id).map((n) => n.url),
      [page],
    );
    assert.equal(
      nodes.filter((n) => n.archivedAt !== undefined).length,
      archivedBefore,
      'nothing went to the archive',
    );
    assert.deepEqual(await settled(s), []);
  });
});
