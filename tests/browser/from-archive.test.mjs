/* global chrome -- code run in the extension pages and its worker */
// A window opened from the archive: one tab of an archived window opened from the tree, the
// mark in its row, and closing it sends the window back to the archive whole; a click on the
// mark keeps it in the list instead.
// covers: src/lib/tree/archive.ts, src/lib/tree/closing.ts, src/lib/tree/ghost.ts
// covers: src/lib/tree/sync.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  descendants,
  extensionCopy,
  graceOver,
  launch,
  pageServer,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await treePage();
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const tabsIn = (nodes, id) => descendants(nodes, id).filter((n) => n.type === 'tab');

let tree;

/**
 * The tree view, as a tab of the start window: opened before the windows of the test, so that
 * it never lands in the window opened from the archive (that would be another tab in it).
 */
async function treePage() {
  if (tree) return tree;
  await s.control();
  // The texts below are the English ones; the test browser may follow the system's language.
  await s.setStorage({ language: 'en' });
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 500, height: 700 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree');
  return tree;
}

/**
 * A window with three pages, closed in the browser: it goes to the archive. `group`: its
 * second tab is in a tab group.
 */
async function archivedWindow(prefix, { group = false } = {}) {
  const urls = ['a', 'b', 'c'].map((n) => pages.url(`${prefix}-${n}`));
  const windowId = await s.run(
    async (url, grouped) => {
      const window = await chrome.windows.create({ url, focused: false });
      if (grouped) {
        const createProperties = { windowId: window.id };
        await chrome.tabs.group({ tabIds: [window.tabs[1].id], createProperties });
      }
      return window.id;
    },
    urls,
    group,
  );
  // All three tabs in the tree, and the group. (No `settled`: the tree view's own tab in the
  // start window is no entry of the tree, by design.)
  await waitFor(async () => {
    const nodes = await s.nodes();
    const node = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    if (!node) return false;
    const grouped = descendants(nodes, node.id).some((n) => n.type === 'group');
    return (
      tabsIn(nodes, node.id).filter((n) => n.chromeTabId !== null).length === 3 && grouped === group
    );
  });
  const nodeId = (await s.nodes()).find(
    (n) => n.type === 'window' && n.chromeWindowId === windowId,
  ).id;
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

test('a window opened from the archive', async (t) => {
  await t.test('shows the mark, and goes back to the archive whole when closed', async () => {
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
    assert.equal(await mark.evaluate((m) => m.textContent), 'From archive');
    assert.match(
      await mark.evaluate((m) => m.getAttribute('aria-label')),
      /^From archive: goes back to the archive when closed/,
    );
    assert.equal(
      await tree.evaluate(
        (id) =>
          document.querySelector(`.row[data-id="${id}"]`).closest('li').classList.contains('ghost'),
        nodeId,
      ),
      true,
      'the dashed frame',
    );

    // The mark is there only for the grace period: noted as soon as it shows, so that a slow
    // runner that looks late still sees what it said.
    await tree.evaluate((id) => {
      const note = () => {
        const mark = document.querySelector(`.row[data-id="${id}"] .closing-mark`);
        if (!mark || window.__closingMark) return;
        window.__closingMark = {
          text: mark.textContent.trim(),
          label: mark.getAttribute('aria-label'),
        };
      };
      new MutationObserver(note).observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
    }, nodeId);
    await s.run((id) => chrome.windows.remove(id), windowId);
    // During the grace period it keeps its look and says where it is going.
    const closing = await waitFor(() => tree.evaluate(() => window.__closingMark), {
      timeout: 10000,
    });
    assert.deepEqual(closing, { text: 'Going to the archive', label: 'Going to the archive' });
    const back = await waitFor(
      async () => {
        const n = (await s.nodes()).find((x) => x.id === nodeId);
        return n?.archivedAt ? n : undefined;
      },
      { timeout: 10000 },
    );
    assert.ok(back.archivedAt > archivedAt, 'at the top of the archive');
    await tree.waitForSelector(`.row[data-id="${nodeId}"] .closing-mark`, { hidden: true });
    assert.equal(back.fromArchive, undefined);
    const after = await s.nodes();
    assert.deepEqual(
      tabsIn(after, nodeId).map((n) => [n.url, n.chromeTabId]),
      urls.map((url) => [url, null]),
      'every tab back, the one opened too, as saved entries',
    );
    assert.deepEqual(s.errors, []);
  });

  await t.test('a click on the mark keeps it in the list', async () => {
    const { nodeId } = await archivedWindow('kept');
    const windowId = await openOneTab(nodeId);
    const mark = await tree.waitForSelector(`.row[data-id="${nodeId}"] .ghost-mark`);
    // A small mark, but a target at least 24 px high: 11 px above or below its middle hit it.
    const box = await mark.boundingBox();
    assert.ok(box.height < 24, `the mark itself is small (${box.height} px)`);
    const x = box.x + box.width / 2;
    const middle = box.y + box.height / 2;
    for (const y of [middle - 11.5, middle + 11.5]) {
      assert.equal(
        await tree.evaluate(
          (px, py, id) =>
            document.elementFromPoint(px, py)?.closest(`.row[data-id="${id}"] .ghost-mark`) != null,
          x,
          y,
          nodeId,
        ),
        true,
        `a click ${Math.round(y - middle)} px from the middle hits the mark`,
      );
    }
    await tree.mouse.click(x, middle - 11.5);
    // Kept: no longer a window from the archive, but one to keep whole when it closes.
    await waitFor(async () => (await s.nodes()).find((n) => n.id === nodeId).keepInList === true);
    await tree.waitForSelector(`.row[data-id="${nodeId}"] .ghost-mark`, { hidden: true });

    await s.run((id) => chrome.windows.remove(id), windowId);
    // Kept whole, like a named window: every tab stays in it, nothing goes to the archive.
    await waitFor(
      async () => {
        const n = (await s.nodes()).find((x) => x.id === nodeId);
        return n?.chromeWindowId === null;
      },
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
          descendants(nodes, n.id).some((t) => t.url?.includes('kept-')),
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
    assert.deepEqual(s.errors, []);
  });

  await t.test('“Close and keep” on its group keeps it in the list', async () => {
    const { nodeId } = await archivedWindow('group', { group: true });
    await openOneTab(nodeId);
    // The opened tab is in its group again, in the browser too.
    const groupId = await waitFor(async () => {
      const nodes = await s.nodes();
      const group = descendants(nodes, nodeId).find((n) => n.type === 'group');
      return group?.chromeGroupId ? group.id : undefined;
    });
    assert.notEqual((await s.nodes()).find((n) => n.id === nodeId).fromArchive, 'kept');

    await s.send({ type: 'save-close', nodeId: groupId });
    // Its only open tab closed, the window closes with it: kept whole, not archived.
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
    assert.deepEqual(s.errors, []);
  });
});
