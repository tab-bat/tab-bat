/* global chrome -- code run in the extension's worker and pages */
// The browser start: windows marked "Open at start" open, the browser's empty start window
// closes once the tree window is open, and with the last session restored ("continue where
// you left off") nothing opens twice and no restored window closes. The test browser loads
// the extension anew at each start and sends `onInstalled` "install", never `onStartup`; an
// install counts as a browser start (browser-start.ts), so the same code runs as in a real start.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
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

/** The browser's windows, read in the worker: no extension page of the test's in between. */
const windows = () =>
  s.inWorker(() =>
    chrome.windows.getAll({ populate: true }).then((all) =>
      all.map((w) => ({
        id: w.id,
        type: w.type,
        tabs: w.tabs.map((t) => t.url || t.pendingUrl),
      })),
    ),
  );
const holding = (all, url) => all.filter((w) => w.tabs.includes(url));
const emptyStart = (all) =>
  all.filter((w) => w.type === 'normal' && w.tabs.length === 1 && w.tabs[0] === 'chrome://newtab/');

test(
  'browser start: marked windows open, the empty start window closes',
  { timeout: 240000 },
  async (t) => {
    const daily = pages.url('daily');
    const other = pages.url('other');
    const kept = pages.url('kept');
    // A one-by-one window works tab by tab: at start its pinned tab and its next tab open.
    const [pinned, first, second] = ['read-pinned', 'read-1', 'read-2'].map((p) => pages.url(p));
    // One by one with only a pinned tab, with only a next tab, and with neither (stays closed).
    const [onlyPinned, notPinned, onlyNext, laterNext, neither] = [
      'only-pinned',
      'not-pinned',
      'only-next',
      'later-next',
      'neither',
    ].map((p) => pages.url(p));

    s = await launch({ profile, extension });
    await s.send({
      type: 'import',
      data: backupOf([
        { id: 'daily', name: 'Daily', tabs: [{ id: 'd1', url: daily }] },
        { id: 'other', name: 'Other', tabs: [{ id: 'o1', url: other }] },
        {
          id: 'reading',
          name: 'Reading',
          locked: true,
          nextOnClose: 'order',
          tabs: [
            { id: 'r0', url: pinned, pinned: true },
            { id: 'r1', url: first },
            { id: 'r2', url: second },
          ],
        },
        {
          id: 'pinned-only',
          name: 'Pinned only',
          locked: true,
          tabs: [
            { id: 'po1', url: onlyPinned, pinned: true },
            { id: 'po2', url: notPinned },
          ],
        },
        {
          id: 'next-only',
          name: 'Next only',
          locked: true,
          nextOnClose: 'order',
          tabs: [
            { id: 'no1', url: onlyNext },
            { id: 'no2', url: laterNext },
          ],
        },
        { id: 'neither', name: 'Neither', locked: true, tabs: [{ id: 'ne1', url: neither }] },
      ]),
    });
    const windowOf = async (url) => {
      const nodes = await s.nodes();
      const tab = nodes.find((n) => n.type === 'tab' && n.url === url);
      return tab && nodes.find((n) => n.id === tab.parentId);
    };
    const marked = [daily, pinned, onlyPinned, onlyNext, neither];
    const markedNodes = [];
    for (const url of marked) markedNodes.push(await waitFor(() => windowOf(url)));
    await s.send({
      type: 'set-open-at-start',
      nodeIds: markedNodes.map((n) => n.id),
      on: true,
    });
    for (const url of marked) {
      await waitFor(async () => (await windowOf(url))?.openAtStart === true);
    }
    assert.equal((await windowOf(other)).openAtStart, undefined, 'only the marked one');
    await s.setStorage({ autostart: true, closeStartWindow: true });
    await s.close();

    await t.test('a new start: the marked window opens, the start window closes', async () => {
      s = await launch({ profile, extension, asStarted: true });
      // A window opens with the browser's empty tab, which goes once its own tabs are open:
      // each window is waited for until it holds as many tabs as it opens with.
      const settled = (all, url, count) => {
        const found = holding(all, url);
        return found.length === 1 && found[0].tabs.length === count;
      };
      const started = await waitFor(
        async () => {
          const all = await windows();
          return holding(all, daily).length === 1 &&
            settled(all, pinned, 2) &&
            settled(all, onlyPinned, 1) &&
            settled(all, onlyNext, 1) &&
            emptyStart(all).length === 0
            ? all
            : undefined;
        },
        { timeout: 20000 },
      );
      assert.ok(started, 'the marked window is open and the start window closed');
      assert.equal(holding(started, other).length, 0, 'an unmarked window stays saved');
      assert.deepEqual(
        holding(started, pinned)[0].tabs,
        [pinned, first],
        'the one-by-one window opens with its pinned tab and its next tab only',
      );
      assert.deepEqual(holding(started, onlyPinned)[0].tabs, [onlyPinned], 'only its pinned tab');
      assert.deepEqual(holding(started, onlyNext)[0].tabs, [onlyNext], 'only its next tab');
      // The marked window that opens nothing: once the start says it is through with the
      // marked windows (it would have opened it before), it still is not open.
      await waitFor(async () =>
        (await s.diagnostics()).some((entry) => entry.kind === 'start-marked-done'),
      );
      assert.equal(
        holding(await windows(), neither).length,
        0,
        'neither pinned nor tab by tab: closed',
      );
      assert.ok(
        started.some((w) => w.type === 'popup' && w.tabs[0]?.includes('/tree.html')),
        'the tree window is open',
      );
      const hint = await waitFor(() =>
        s.inWorker(() =>
          chrome.storage.local.get('startWindowHintShown').then((v) => v.startWindowHintShown),
        ),
      );
      assert.equal(hint, true, 'the tree was told once');
      // The closed window did not go into the archive; an entry it was matched with stays saved.
      const nodes = await s.nodes();
      const openIds = new Set(started.map((w) => w.id));
      const stale = nodes.filter(
        (n) => n.type === 'window' && n.chromeWindowId !== null && !openIds.has(n.chromeWindowId),
      );
      assert.deepEqual(stale, [], 'no entry linked to the closed window');
      assert.deepEqual(
        nodes.filter((n) => n.type === 'window' && n.archivedAt !== undefined),
        [],
        'nothing in the archive',
      );
      assert.notEqual((await windowOf(daily)).chromeWindowId, null, 'the marked window is linked');
    });

    await t.test('a window the user opens later with a new tab stays', async () => {
      const id = await s.inWorker(() => chrome.windows.create({}).then((w) => w.id));
      // Tab-Bat has seen it (its entry is in the tree); then a wait on purpose: the test asserts
      // that nothing closes it.
      await waitFor(async () =>
        (await s.nodes()).some((n) => n.type === 'window' && n.chromeWindowId === id),
      );
      await sleep(3000);
      assert.ok(
        (await windows()).some((w) => w.id === id),
        'still open',
      );
      await s.inWorker((wid) => chrome.windows.remove(wid), id);
      await s.inWorker((url) => chrome.windows.create({ url }), kept);
      await waitFor(async () => holding(await windows(), kept).length === 1);
      await sleep(1000);
      await s.close();
    });

    await t.test(
      'with the last session restored: nothing twice, nothing restored closes',
      async () => {
        s = await launch({ profile, extension, restore: true, asStarted: true });
        const restored = await waitFor(
          async () => {
            const all = await windows();
            return holding(all, daily).length > 0 && holding(all, kept).length > 0
              ? all
              : undefined;
          },
          { timeout: 20000 },
        );
        assert.ok(restored, 'the browser brought both windows back');
        // Waits on purpose: Tab-Bat's start must not open the marked window a second time.
        await sleep(4000);
        const all = await windows();
        assert.equal(holding(all, daily).length, 1, 'the marked window is there once');
        assert.equal(holding(all, kept).length, 1, 'the restored window was not closed');
        assert.equal(holding(all, pinned).length, 1, 'the one-by-one window is there once');
        assert.equal(holding(all, second).length, 0, 'and did not open its other tab');
        const nodes = await s.nodes();
        const dailyTabs = nodes.filter((n) => n.type === 'tab' && n.url === daily);
        assert.equal(dailyTabs.length, 1, 'one entry for it in the tree');
      },
    );
  },
);

test(
  'a new window with only a new tab does not take on a saved window with only a new tab',
  { timeout: 120000 },
  async () => {
    await s?.close();
    s = await launch({ profile: tempDir('profile'), extension });
    await s.send({
      type: 'import',
      data: backupOf([
        { id: 'scratch', name: 'Scratch', tabs: [{ id: 'n1', url: 'chrome://newtab/' }] },
      ]),
    });
    const scratch = async () =>
      (await s.nodes()).find((n) => n.type === 'window' && n.name === 'Scratch');
    await waitFor(scratch);
    // As Ctrl+N: a window with one new tab.
    const id = await s.inWorker(() => chrome.windows.create({}).then((w) => w.id));
    const entry = await waitFor(async () =>
      (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === id),
    );
    assert.notEqual(entry.name, 'Scratch', 'the new window has an entry of its own');
    assert.equal((await scratch()).chromeWindowId, null, 'the saved window stays saved');
    await s.close();
    s = undefined;
  },
);
