/* global chrome -- code run in the extension pages and its worker */
// Flow 5: sequences of browser events. Tabs dragged between windows (onDetached /
// onAttached), a tab into a window of its own, a move in Tab-Bat, a window with many tabs
// closed (onRemoved for each tab, then the window), many tabs closed at once. After each
// step the stored tree must match `windows.getAll`.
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

const urls = (prefix, n) => Array.from({ length: n }, (_, i) => pages.url(`${prefix}-${i + 1}`));
const openWindow = (list) =>
  s.run((url) => chrome.windows.create({ url, focused: false }).then((w) => w.id), list);
const tabsOf = (windowId) => s.run((id) => chrome.tabs.query({ windowId: id }), windowId);

test(
  'event sequences: the tree matches windows.getAll afterwards',
  { timeout: 120000 },
  async (t) => {
    const w1 = await openWindow(urls('many', 30));
    const w2 = await openWindow(urls('target', 3));
    await t.test('two windows opened (30 and 3 tabs)', async () => {
      assert.deepEqual(await settled(s, 15000), []);
    });

    await t.test('tabs dragged in the tab strip into another window', async () => {
      const tabs = await tabsOf(w1);
      await s.run(
        (ids, w) => chrome.tabs.move(ids, { windowId: w, index: 1 }),
        [tabs[4].id, tabs[5].id],
        w2,
      );
      await s.run((id, w) => chrome.tabs.move(id, { windowId: w, index: -1 }), tabs[10].id, w2);
      assert.deepEqual(await settled(s), []);
      assert.equal((await tabsOf(w2)).length, 6);
    });

    await t.test('tab dragged into a window of its own', async () => {
      const tabs = await tabsOf(w1);
      await s.run((id) => chrome.windows.create({ tabId: id, focused: false }), tabs[0].id);
      assert.deepEqual(await settled(s), []);
    });

    await t.test('tab dragged in Tab-Bat into another window', async () => {
      const nodes = await s.nodes();
      const target = nodes.find((n) => n.type === 'tab' && n.url === pages.url('target-2'));
      const moving = nodes.find((n) => n.type === 'tab' && n.url === pages.url('many-20'));
      await s.send({ type: 'move', nodeId: moving.id, targetId: target.id, position: 'after' });
      const moved = await waitFor(async () =>
        (await tabsOf(w2)).some((tab) => tab.url === pages.url('many-20')),
      );
      assert.ok(moved, 'the tab moved to the other window in the browser');
      assert.deepEqual(await settled(s), []);
    });

    await t.test('many tabs closed at once', async () => {
      const tabs = await tabsOf(w1);
      await s.run(
        (ids) => chrome.tabs.remove(ids),
        tabs.slice(2, 7).map((tab) => tab.id),
      );
      assert.deepEqual(await settled(s), []);
      const nodes = await s.nodes();
      for (const tab of tabs.slice(2, 7)) {
        assert.ok(
          !nodes.some((n) => n.type === 'tab' && n.url === tab.url),
          `${tab.url} is out of the tree`,
        );
      }
    });

    await t.test('window with many tabs closed: goes to the archive whole', async () => {
      const left = (await tabsOf(w1)).map((tab) => tab.url);
      assert.ok(left.length >= 15);
      await s.run((id) => chrome.windows.remove(id), w1);
      // The grace period (2 s) tells closing a window from quitting the browser.
      const archived = await waitFor(
        async () => {
          const nodes = await s.nodes();
          return nodes.find(
            (n) => n.type === 'window' && n.archivedAt && n.chromeWindowId === null,
          );
        },
        { timeout: 10000 },
      );
      assert.ok(archived, 'a window in the archive');
      const nodes = await s.nodes();
      const kept = descendants(nodes, archived.id)
        .filter((n) => n.type === 'tab')
        .map((n) => n.url);
      assert.deepEqual(kept, left, 'all tabs in their order in the archive');
      assert.ok(!nodes.some((n) => n.chromeWindowId === w1), 'nothing counts as open any more');
      assert.deepEqual(await settled(s), []);
    });

    await t.test('quick sequence: opening, moving, closing mixed up', async () => {
      const w3 = await openWindow(urls('sequence', 8));
      const tabs = await tabsOf(w3);
      await s.run(
        async (ids, from, to) => {
          const steps = [
            chrome.tabs.move(ids[1], { windowId: to, index: 0 }),
            chrome.tabs.remove(ids[2]),
            chrome.tabs.create({ windowId: from, url: 'about:blank', active: false }),
            chrome.tabs.move(ids[3], { index: 0 }),
            chrome.tabs.remove(ids[4]),
            chrome.tabs.move(ids[5], { windowId: to, index: 2 }),
          ];
          await Promise.allSettled(steps);
        },
        tabs.map((tab) => tab.id),
        w3,
        w2,
      );
      await sleep(500);
      assert.deepEqual(await settled(s), []);
    });

    await t.test('mixed window closed: open tabs to the archive, saved ones stay', async () => {
      const list = urls('mixed', 5);
      const w4 = await openWindow(list);
      assert.deepEqual(await settled(s), []);
      let nodes = await s.nodes();
      const win = nodes.find((n) => n.type === 'window' && n.chromeWindowId === w4);
      const saved = nodes.find((n) => n.type === 'tab' && n.url === list[4]);
      await s.send({ type: 'save-close', nodeId: saved.id });
      await s.send({
        type: 'insert',
        node: { id: 'note-mixed', type: 'note', text: 'Note' },
        parentId: win.id,
      });
      await waitFor(
        async () => (await s.nodes()).find((n) => n.id === saved.id)?.chromeTabId === null,
      );
      await s.run((id) => chrome.windows.remove(id), w4);
      const archive = await waitFor(
        async () => {
          const now = await s.nodes();
          return now.find(
            (n) =>
              n.type === 'window' &&
              n.archivedAt &&
              descendants(now, n.id).some((c) => c.url === list[0]),
          );
        },
        { timeout: 10000 },
      );
      nodes = await s.nodes();
      const all = nodes.filter((n) => n.type === 'tab').map((n) => n.url);
      for (const url of list) assert.ok(all.includes(url), `${url} is still in the tree`);
      assert.ok(archive, 'the open tabs are in the archive as a window');
      assert.deepEqual(
        descendants(nodes, archive.id).map((n) => n.url),
        list.slice(0, 4),
      );
      const kept = nodes.find((n) => n.id === win.id);
      assert.ok(kept && kept.chromeWindowId === null, 'the window stays saved');
      assert.deepEqual(
        descendants(nodes, win.id).map((n) => n.url ?? n.text),
        [list[4], 'Note'],
      );
      assert.deepEqual(await settled(s), []);
    });

    assert.deepEqual(s.errors, []);
  },
);
