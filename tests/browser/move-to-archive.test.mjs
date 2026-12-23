/* global chrome -- code run in the extension pages and its worker */
// "Move to the archive" from the context menu: an open window (named, with a pinned tab and a
// tab group) and a saved one go together, the open one closes in the browser; the tree says so
// and the keyboard goes on from a row that stays; one undo opens it again as it was. Opened from
// the archive, the named window goes back there with its name.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  descendants,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
let tree;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.control();
  await s.setStorage({ language: 'en' });
  // A tab of the start window, so that it lands in none of the windows of the test.
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 500, height: 800 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree');
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const node = async (id) => (await s.nodes()).find((n) => n.id === id);
const tabsIn = (nodes, id) => descendants(nodes, id).filter((n) => n.type === 'tab');
const browserWindows = () =>
  s.run(() => chrome.windows.getAll({ windowTypes: ['normal'] }).then((all) => all.length));

/** A named window with a pinned tab, a tab in a group and a plain one; its entry's id. */
async function openWindow(prefix) {
  const urls = ['p', 'g', 'c'].map((n) => pages.url(`${prefix}-${n}`));
  const windowId = await s.run(async (url) => {
    const window = await chrome.windows.create({ url, focused: false });
    const tabs = await chrome.tabs.query({ windowId: window.id });
    await chrome.tabs.update(tabs[0].id, { pinned: true });
    const createProperties = { windowId: window.id };
    await chrome.tabs.group({ tabIds: [tabs[1].id], createProperties });
    return window.id;
  }, urls);
  const nodeId = await waitFor(async () => {
    const nodes = await s.nodes();
    const found = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    const tabs = found ? tabsIn(nodes, found.id) : [];
    const ready =
      tabs.length === 3 &&
      tabs.every((n) => n.url.startsWith(pages.base)) &&
      tabs[0].pinned &&
      descendants(nodes, found.id).some((n) => n.type === 'group');
    return ready ? found.id : undefined;
  });
  await s.send({ type: 'rename', nodeId, name: prefix });
  await waitFor(async () => (await node(nodeId)).name === prefix);
  return { nodeId, windowId, urls };
}

/** Right-clicks a row and chooses an entry of its context menu. */
async function chooseInMenu(id, label) {
  await tree.click(`.row[data-id="${id}"] .main`, { button: 'right' });
  await tree.waitForSelector('.context-menu');
  const chosen = await tree.evaluate((text) => {
    const item = [...document.querySelectorAll('.context-menu [role="menuitem"]')].find(
      (entry) => entry.querySelector('.label')?.textContent.trim() === text,
    );
    item?.click();
    return item !== undefined;
  }, label);
  assert.ok(chosen, `the menu offers "${label}"`);
}

test('windows moved to the archive', async (t) => {
  const open = await openWindow('trip');
  const saved = await openWindow('later');
  const stays = await openWindow('stays');
  await s.send({ type: 'save-close', nodeId: saved.nodeId });
  await waitFor(async () => (await node(saved.nodeId)).chromeWindowId === null);

  await t.test(
    'an open and a saved one together, said, the focus on a row that stays',
    async () => {
      const before = await browserWindows();
      for (const id of [open.nodeId, saved.nodeId]) {
        await tree.waitForSelector(`.row[data-id="${id}"] .main`);
        await tree.keyboard.down('Control');
        await tree.click(`.row[data-id="${id}"] .main`);
        await tree.keyboard.up('Control');
      }
      await chooseInMenu(saved.nodeId, 'Move to the archive');
      await waitFor(async () => {
        const both = [await node(open.nodeId), await node(saved.nodeId)];
        return both.every((n) => n.archivedAt && n.chromeWindowId === null);
      });
      await waitFor(async () => (await browserWindows()) === before - 1);
      const nodes = await s.nodes();
      assert.equal(nodes.find((n) => n.id === open.nodeId).name, 'trip', 'the name stays');
      assert.deepEqual(
        tabsIn(nodes, open.nodeId).map((n) => [n.url, n.pinned, n.chromeTabId]),
        open.urls.map((url, i) => [url, i === 0, null]),
        'every tab is saved there, the pinned one pinned',
      );
      await tree.waitForFunction(
        () =>
          [...document.querySelectorAll('[role="status"]')].some((region) =>
            region.textContent.includes('2 windows moved to the archive.'),
          ),
        { timeout: 10000 },
      );
      assert.equal(
        await tree.evaluate(() => document.activeElement?.closest('.row')?.dataset.id),
        stays.nodeId,
        'the keyboard goes on from the next window',
      );
      assert.equal(await tree.$(`.row[data-id="${open.nodeId}"]`), null, 'gone from the list');
    },
  );

  await t.test('one undo brings both back, the open one open again', async () => {
    await s.send({ type: 'undo' });
    const back = await waitFor(async () => {
      const n = await node(open.nodeId);
      const tabs = tabsIn(await s.nodes(), open.nodeId);
      return n.chromeWindowId && tabs.every((x) => x.chromeTabId !== null) ? n : undefined;
    });
    assert.equal(back.archivedAt, undefined);
    const other = await node(saved.nodeId);
    assert.equal(other.archivedAt, undefined);
    assert.equal(other.chromeWindowId, null, 'the saved one stays saved');
    const strip = await s.run(
      (windowId) =>
        chrome.tabs
          .query({ windowId })
          .then((tabs) => tabs.map((x) => [x.pendingUrl || x.url, x.pinned, x.groupId !== -1])),
      back.chromeWindowId,
    );
    assert.deepEqual(
      strip,
      open.urls.map((url, i) => [url, i === 0, i === 1]),
      'in the browser as before: order, pin and group',
    );
  });

  await t.test(
    'opened from the archive, a named window goes back there with its name',
    async () => {
      await chooseInMenu(saved.nodeId, 'Move to the archive');
      const first = await waitFor(async () => (await node(saved.nodeId)).archivedAt);
      await s.send({ type: 'restore', nodeId: tabsIn(await s.nodes(), saved.nodeId)[2].id });
      const windowId = await waitFor(async () => {
        const n = await node(saved.nodeId);
        return n.fromArchive && n.chromeWindowId ? n.chromeWindowId : undefined;
      });
      await waitFor(async () => tabsIn(await s.nodes(), saved.nodeId)[2].chromeTabId !== null);
      await tree.waitForSelector(`.row[data-id="${saved.nodeId}"] .ghost-mark`);
      await s.run((id) => chrome.windows.remove(id), windowId);
      const back = await waitFor(async () => {
        const n = await node(saved.nodeId);
        return n.archivedAt ? n : undefined;
      });
      assert.ok(back.archivedAt > first);
      assert.equal(back.name, 'later');
      assert.equal(tabsIn(await s.nodes(), saved.nodeId).length, 3);
    },
  );
  assert.deepEqual(s.errors, []);
});
