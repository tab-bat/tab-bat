/* global chrome -- code run in the extension pages and its worker */
// Flow 5: sequences of browser events. Tabs dragged between windows (onDetached /
// onAttached), a tab into a window of its own, a move in Tab-Bat, a window with many tabs
// closed (onRemoved for each tab, then the window), many tabs closed at once. After each
// step the stored tree must match `windows.getAll`.
// covers: src/lib/background/, src/lib/tree/sync.ts, src/lib/tree/window-match.ts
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

    await t.test(
      'a tab opened by hand with the address of a saved entry leaves it saved',
      async () => {
        const list = urls('by-hand', 2);
        const w5 = await openWindow(list);
        assert.deepEqual(await settled(s), []);
        const saved = (await s.nodes()).find((n) => n.type === 'tab' && n.url === list[1]);
        await s.send({ type: 'save-close', nodeId: saved.id });
        await waitFor(
          async () => (await s.nodes()).find((n) => n.id === saved.id)?.chromeTabId === null,
        );

        const byHand = await s.run(
          (windowId, url) => chrome.tabs.create({ windowId, url, active: false }).then((t) => t.id),
          w5,
          list[1],
        );
        await waitFor(async () => (await s.nodes()).some((n) => n.chromeTabId === byHand));
        assert.deepEqual(await settled(s), []);
        assert.equal((await s.nodes()).find((n) => n.id === saved.id)?.chromeTabId, null);

        await s.run((id) => chrome.tabs.remove(id), byHand);
        await waitFor(async () => !(await s.nodes()).some((n) => n.chromeTabId === byHand));
        const entry = (await s.nodes()).find((n) => n.id === saved.id);
        assert.ok(entry, 'the saved entry is still there');
        assert.equal(entry.chromeTabId, null);
        assert.equal(entry.url, list[1]);

        // Opened from Tab-Bat, the entry itself becomes the open tab again.
        await s.send({ type: 'restore', nodeId: saved.id });
        const opened = await waitFor(
          async () => (await s.nodes()).find((n) => n.id === saved.id)?.chromeTabId ?? undefined,
        );
        assert.ok(opened, 'the entry is linked to the tab Tab-Bat opened');
        assert.equal(
          (await s.nodes()).filter((n) => n.type === 'tab' && n.url === list[1]).length,
          1,
          'nothing twice',
        );
        assert.deepEqual(await settled(s), []);
      },
    );

    await t.test(
      'nor in a window reopened with the tabs open at close, half of all its tabs',
      async () => {
        const list = urls('history', 8);
        const w6 = await openWindow(list);
        assert.deepEqual(await settled(s, 15000), []);
        let nodes = await s.nodes();
        const windowNode = nodes.find((n) => n.type === 'window' && n.chromeWindowId === w6);
        // The last four saved (read later), then the window saved and closed with a to d open.
        for (const url of list.slice(4)) {
          const tab = nodes.find((n) => n.type === 'tab' && n.url === url);
          await s.send({ type: 'save-close', nodeId: tab.id });
          await waitFor(
            async () => (await s.nodes()).find((n) => n.id === tab.id)?.chromeTabId === null,
          );
        }
        await s.send({ type: 'save-close', nodeId: windowNode.id });
        await waitFor(
          async () =>
            (await s.nodes()).find((n) => n.id === windowNode.id)?.chromeWindowId === null,
          { timeout: 10000 },
        );
        nodes = await s.nodes();
        const later = nodes.find((n) => n.type === 'tab' && n.url === list[4]);

        // As the browser's history brings it back: a window with just a to d.
        const w7 = await openWindow(list.slice(0, 4));
        await waitFor(
          async () => (await s.nodes()).find((n) => n.id === windowNode.id)?.chromeWindowId === w7,
          { timeout: 10000 },
        );
        // Within the window's first seconds, a tab opened by hand at e's address.
        const byHand = await s.run(
          (windowId, url) => chrome.tabs.create({ windowId, url, active: false }).then((t) => t.id),
          w7,
          list[4],
        );
        await waitFor(async () => (await s.nodes()).some((n) => n.chromeTabId === byHand));
        assert.equal((await s.nodes()).find((n) => n.id === later.id)?.chromeTabId, null);
        await s.run((id) => chrome.tabs.remove(id), byHand);
        await waitFor(async () => !(await s.nodes()).some((n) => n.chromeTabId === byHand));
        const entry = (await s.nodes()).find((n) => n.id === later.id);
        assert.ok(entry, 'the saved entry is still there');
        assert.equal(entry.chromeTabId, null);
        assert.equal(entry.url, list[4]);
        assert.deepEqual(await settled(s), []);
      },
    );

    assert.deepEqual(s.errors, []);
  },
);

// Once, the child tabs pulled along to the right came back mixed up: Chrome moves several
// tabs given at once one after another, each to the index plus its place.
test(
  'a tab moved to the right pulls its child tabs along in order',
  { timeout: 60000 },
  async () => {
    await s.setStorage({ arrangeTabStrip: true });
    const windowId = await s.run(
      async (urls) => {
        const w = await chrome.windows.create({ url: urls[0], focused: false });
        const [first] = await chrome.tabs.query({ windowId: w.id });
        for (const url of urls.slice(1)) {
          // b and c opened from a, so below it in the tree.
          const opener = /-[bc]$/.test(url) ? first.id : undefined;
          await chrome.tabs.create({ windowId: w.id, url, active: false, openerTabId: opener });
          await new Promise((r) => setTimeout(r, 150));
        }
        return w.id;
      },
      ['a', 'b', 'c', 'd', 'e'].map((n) => pages.url(`along-${n}`)),
    );
    assert.deepEqual(await settled(s, 15000), []);
    const strip = async () =>
      (await tabsOf(windowId)).map((tab) => (tab.pendingUrl || tab.url).replace(/.*along-/, ''));
    const tabs = await tabsOf(windowId);
    const nodes = await s.nodes();
    const a = nodes.find((n) => n.chromeTabId === tabs[0].id);
    assert.deepEqual(
      // In the order of a's children: the list of all nodes has no order of its own.
      a.children.map((id) => nodes.find((n) => n.id === id)?.chromeTabId),
      [tabs[1].id, tabs[2].id],
      'b and c below a',
    );
    // As a drag of a to the end of the strip.
    await s.run((id) => chrome.tabs.move(id, { index: -1 }), tabs[0].id);
    await waitFor(async () => (await strip()).at(-1) !== 'a', { timeout: 5000 });
    await sleep(500);
    assert.deepEqual(await strip(), ['d', 'e', 'a', 'b', 'c']);
    assert.deepEqual(await settled(s), []);
    await s.setStorage({ arrangeTabStrip: false });
    assert.deepEqual(s.errors, []);
  },
);
