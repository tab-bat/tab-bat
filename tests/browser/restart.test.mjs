/* global chrome -- code run in the extension pages and its worker */
// Flow 1: restart. Windows with tabs, the browser quits and starts again with the
// last session: the same entries are linked again, nothing twice, named windows keep their
// name. Then without the session (nothing comes back): nothing is lost. And the service
// worker stopped while it sleeps or in the middle of an action.
// covers: src/lib/background/browser-start.ts, src/lib/background/session-start.ts
// covers: src/lib/tree/window-match.ts, src/lib/tree/sync.ts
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
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
const profile = tempDir('profile');
const extension = extensionCopy();

before(async () => {
  pages = await pageServer();
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const openWindow = (list) =>
  s.run((url) => chrome.windows.create({ url, focused: false }).then((w) => w.id), list);
const testTabs = (nodes) => nodes.filter((n) => n.type === 'tab' && n.url.startsWith(pages.base));
const windowWith = (nodes, url) => {
  const tab = nodes.find((n) => n.type === 'tab' && n.url === url);
  let node = tab;
  while (node && node.type !== 'window') node = nodes.find((n) => n.id === node.parentId);
  return node;
};
/** A page of a tab, to navigate or close it without the extension (and without waking it). */
const tabPage = async (url) => {
  const target = s.browser.targets().find((t) => t.type() === 'page' && t.url() === url);
  return target?.page();
};

test('restart with session restore', { timeout: 180000 }, async (t) => {
  s = await launch({ profile, extension });
  await openWindow([pages.url('a1'), pages.url('a2')]);
  await openWindow([pages.url('b1'), pages.url('b2'), pages.url('b3')]);
  await openWindow([pages.url('m1'), pages.url('m2')]);
  await s.send({
    type: 'import',
    data: backupOf([{ id: 'saved', name: 'Saved', tabs: [{ id: 's1', url: pages.url('s1') }] }]),
  });
  assert.deepEqual(await settled(s, 15000), []);
  let nodes = await s.nodes();
  const named = windowWith(nodes, pages.url('b1'));
  await s.send({ type: 'rename', nodeId: named.id, name: 'Named' });
  // A window with open tabs and a note (mixed).
  const mixed = windowWith(nodes, pages.url('m1'));
  await s.send({
    type: 'insert',
    node: { id: 'note', type: 'note', text: 'Note in the window' },
    parentId: mixed.id,
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.id === 'note'));
  nodes = await s.nodes();
  const before = new Map(testTabs(nodes).map((n) => [n.url, n.id]));
  const windowsBefore = nodes
    .filter((n) => n.type === 'window')
    .map((n) => n.id)
    .sort();
  await s.close();

  await t.test(
    'browser starts with the last session: the same entries, nothing twice',
    async () => {
      s = await launch({ profile, extension, restore: true });
      assert.deepEqual(await settled(s, 20000), []);
      const after = await s.nodes();
      const tabs = testTabs(after);
      for (const [url, id] of before) {
        const same = tabs.filter((n) => n.url === url);
        assert.equal(same.length, 1, `${url} exactly once in the tree`);
        assert.equal(same[0].id, id, `${url} still has its entry`);
      }
      assert.equal(tabs.length, before.size, 'no further entries');
      const windowsAfter = after.filter((n) => n.type === 'window');
      for (const id of windowsBefore)
        assert.ok(
          windowsAfter.some((w) => w.id === id),
          `window ${id} is still there`,
        );
      assert.ok(!windowsAfter.some((w) => w.archivedAt), 'nothing in the archive');
      const renamed = after.find((n) => n.id === named.id);
      assert.equal(renamed.name, 'Named');
      assert.notEqual(renamed.chromeWindowId, null, 'the named window is linked again');
      const saved = windowsAfter.filter((n) => n.name === 'Saved');
      assert.equal(saved.length, 1, 'the saved window once');
      assert.equal(saved[0].chromeWindowId, null, 'and saved');
      assert.ok(
        after.some((n) => n.id === 'note' && n.parentId === mixed.id),
        'the note stays in the window',
      );
    },
  );

  await t.test('browser starts without the last session: nothing is lost', async () => {
    await s.close();
    s = await launch({ profile, extension, restore: false });
    // The start has matched the browser's windows with the tree and saved that.
    assert.ok(
      await waitFor(
        async () =>
          (await s.run(() => chrome.storage.session.get('browserSessionSeen')))
            .browserSessionSeen === true,
        { timeout: 15000 },
      ),
      'the start is done',
    );
    // And what follows it has ended: the tree stays as the browser is.
    assert.deepEqual(await settled(s), []);
    const after = await s.nodes();
    const urls = testTabs(after).map((n) => n.url);
    for (const url of before.keys()) assert.ok(urls.includes(url), `${url} is still in the tree`);
    assert.equal(after.find((n) => n.id === named.id)?.name, 'Named');
    assert.equal(after.find((n) => n.id === named.id)?.chromeWindowId, null, 'named and saved');
    assert.ok(
      after.some((n) => n.id === 'note'),
      'the note is still there',
    );
  });

  // The windows open again, for the tests with the sleeping worker.
  await s.close();
  s = await launch({ profile, extension, restore: false });
  const single = await openWindow([pages.url('single-1')]);
  await openWindow([pages.url('closed-1'), pages.url('closed-2'), pages.url('closed-3')]);
  await openWindow([pages.url('gone-1'), pages.url('gone-2')]);
  assert.deepEqual(await settled(s, 15000), []);
  nodes = await s.nodes();
  const singleNode = windowWith(nodes, pages.url('single-1'));
  await s.send({ type: 'rename', nodeId: singleNode.id, name: 'Single' });
  await waitFor(
    async () => (await s.nodes()).find((n) => n.id === singleNode.id)?.name === 'Single',
  );

  const sleepNow = async () => {
    await s.closeViews();
    // A fixed wait: the background takes in that the views went before it stops; nothing
    // shows that from outside.
    await sleep(300);
    assert.ok(await s.stopWorker(), 'the background is stopped');
  };

  await t.test(
    'background asleep, tab navigates: the entry stays, with the new address',
    async () => {
      const before = (await s.nodes()).find(
        (n) => n.type === 'tab' && n.url === pages.url('single-1'),
      );
      await sleepNow();
      const page = await tabPage(pages.url('single-1'));
      await page.goto(pages.url('single-2'));
      assert.ok(
        await waitFor(async () => s.workerRunning(), { timeout: 20000 }),
        'the event wakes the background',
      );
      const after = await waitFor(async () => {
        const nodes = await s.nodes();
        return nodes.find((n) => n.id === before.id)?.url === pages.url('single-2')
          ? nodes
          : undefined;
      });
      const tab = after?.find((n) => n.id === before.id);
      assert.equal(tab?.url, pages.url('single-2'), 'the same entry has the new address');
      // The test session's screen reaches every start of the worker: without it, headless
      // Chrome crashed when the next test opened a window.
      assert.ok(await s.screenFixed(), 'the woken background has the test screen');
      assert.ok(
        !after.some((n) => n.type === 'tab' && n.url === pages.url('single-1')),
        'no saved copy',
      );
      const win = after.find((n) => n.id === singleNode.id);
      assert.equal(win.name, 'Single');
      assert.equal(win.chromeWindowId, single, 'the named window stays linked');
      assert.equal(after.filter((n) => n.type === 'window' && n.name === 'Single').length, 1);
      assert.deepEqual(await settled(s), []);
    },
  );

  await t.test('background asleep, tab closed: the entry is gone', async () => {
    await sleepNow();
    await (await tabPage(pages.url('closed-2'))).close();
    assert.ok(
      await waitFor(
        async () =>
          !(await s.nodes()).some((n) => n.type === 'tab' && n.url === pages.url('closed-2')),
      ),
      'not left as a saved tab',
    );
    assert.ok(await s.screenFixed(), 'the woken background has the test screen');
    assert.deepEqual(await settled(s), []);
  });

  await t.test('background asleep, unnamed window closed: goes to the archive', async () => {
    const quiet = await s.quiet();
    const windowId = (await s.windows()).find((w) =>
      w.tabs.some((tab) => tab.url === pages.url('gone-1')),
    ).id;
    await sleepNow();
    // As the user's click on the window's X: from a page that does not wake the worker.
    await quiet.evaluate((id) => chrome.windows.remove(id), windowId);
    assert.ok(
      await waitFor(async () => s.workerRunning(), { timeout: 20000 }),
      'the event wakes the background',
    );
    // Archived once the time for a window that may come back has passed.
    const after = await waitFor(
      async () => {
        const nodes = await s.nodes();
        return windowWith(nodes, pages.url('gone-1'))?.archivedAt ? nodes : undefined;
      },
      { timeout: 15000 },
    );
    assert.ok(after, 'archived');
    const win = windowWith(after, pages.url('gone-1'));
    assert.ok(win, 'the window is still in the tree');
    assert.equal(win.chromeWindowId, null);
    assert.ok(win.archivedAt, 'in the archive, not as a normal saved window');
    assert.deepEqual(
      descendants(after, win.id).map((n) => n.url),
      [pages.url('gone-1'), pages.url('gone-2')],
    );
    assert.ok(await s.screenFixed(), 'the woken background has the test screen');
    assert.deepEqual(await settled(s), []);
  });

  // Once, the half opened window came back as a new one, its tabs were there twice.
  await t.test(
    'background stopped in the middle of opening a window: the tree is right afterwards',
    async () => {
      const urls = Array.from({ length: 8 }, (_, i) => pages.url(`middle-${i + 1}`));
      await s.send({
        type: 'import',
        data: backupOf([
          { id: 'middle', name: 'Middle', tabs: urls.map((url, i) => ({ id: `mt${i}`, url })) },
        ]),
      });
      const saved = await waitFor(async () =>
        (await s.nodes()).find((n) => n.type === 'window' && n.name === 'Middle'),
      );
      assert.ok(saved, 'imported');
      const quiet = await s.quiet();
      const opened = () =>
        quiet.evaluate(() =>
          chrome.tabs
            .query({})
            .then(
              (tabs) =>
                tabs.filter((tab) => (tab.pendingUrl || tab.url).includes('middle-')).length,
            ),
        );
      await s.send({ type: 'restore', nodeId: saved.id, confirmed: true });
      // Stopped right away, while the window opens. The tabs opening wake it again at once,
      // so a stop Chrome reported counts, even if it is running again by now.
      assert.ok(await s.stopWorker({ mayWake: true }), 'the background is stopped');
      const openAtStop = await opened();
      t.diagnostic(`open when stopped: ${openAtStop} of ${urls.length} tabs`);
      // Stopped late, with every tab open, "each tab exactly once" below would hold without
      // the resume on waking having anything to do.
      assert.ok(openAtStop < urls.length, `stopped while the window opened (${openAtStop} open)`);
      // Something wakes it again (here the view's next message), a moment later: woken at
      // once, headless Chrome is still tearing the worker down and its pages may go with it.
      await sleep(500);
      await s.send({ type: 'ping' });
      await waitFor(async () => s.workerRunning(), { timeout: 20000 });
      const problems = await settled(s, 15000);
      const resumed =
        (await waitFor(async () => {
          const found = ((await s.storage('diagnostics')).diagnostics ?? []).filter(
            (entry) => entry.kind === 'resume-opening' && entry.data?.node === saved.id,
          );
          return found.length > 0 ? found : undefined;
        })) ?? [];
      t.diagnostic(`on waking: ${JSON.stringify(resumed)}`);
      assert.ok(resumed.length > 0, 'on waking, opening the window "Middle" was resumed');
      assert.deepEqual(problems, []);
      const after = await s.nodes();
      for (const url of urls) {
        assert.equal(
          after.filter((n) => n.type === 'tab' && n.url === url).length,
          1,
          `${url} exactly once`,
        );
      }
      assert.equal(
        after.filter((n) => n.type === 'window' && n.name === 'Middle').length,
        1,
        'one window "Middle"',
      );
      // Finished on waking: open, with all its tabs in their order.
      const win = after.find((n) => n.type === 'window' && n.name === 'Middle');
      assert.ok(await waitFor(async () => (await opened()) === urls.length), 'all tabs open');
      assert.deepEqual(
        descendants(await s.nodes(), win.id).map((n) => n.url),
        urls,
        'in their order',
      );
      assert.notEqual(
        (await s.nodes()).find((n) => n.id === win.id).chromeWindowId,
        null,
        'the window is open',
      );
      assert.equal(
        (await s.nodes()).filter(
          (n) => n.type === 'tab' && n.url.includes('middle-') && n.chromeTabId === null,
        ).length,
        0,
        'no tab left saved',
      );
    },
  );

  assert.deepEqual(s.errors, []);
});
