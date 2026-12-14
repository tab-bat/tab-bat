// The browser start in the test Firefox: a window marked "Open at start" opens after a
// restart, once, the empty start window (Firefox's home page) closes, and a window the user
// opens later stays; with the last session restored nothing opens twice and no restored window
// closes. Firefox installs the temporary add-on anew after each start
// (firefox.mjs), with `onInstalled` "install", which counts as a browser start, as in the
// test Chrome. Skipped
// without a test Firefox on a developer's machine; on CI that fails.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { backupOf, pageServer, removeTempDirs, sleep, waitFor } from './lib.mjs';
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

const windows = () =>
  s.run(() =>
    browser.windows
      .getAll({ populate: true })
      .then((all) => all.map((w) => ({ id: w.id, type: w.type, tabs: w.tabs.map((t) => t.url) }))),
  );

test(
  'Firefox: a window marked "Open at start" opens after a restart, once; the start window closes',
  { timeout: 180000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    pages = await pageServer();
    const daily = pages.url('daily');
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
    const profile = firefoxProfile();
    const extension = firefoxExtensionCopy();
    s = await launchFirefox({ profile, extension });
    await s.send({
      type: 'import',
      data: backupOf([
        { id: 'daily', name: 'Daily', tabs: [{ id: 'd1', url: daily }] },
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
    const windowOf = async (url = daily) => {
      const nodes = await s.nodes();
      const tab = nodes.find((n) => n.type === 'tab' && n.url === url);
      return tab && nodes.find((n) => n.id === tab.parentId);
    };
    const marked = [daily, pinned, onlyPinned, onlyNext, neither];
    const markedNodes = [];
    for (const url of marked) markedNodes.push(await waitFor(() => windowOf(url)));
    await s.send({ type: 'set-open-at-start', nodeIds: markedNodes.map((n) => n.id), on: true });
    for (const url of marked) {
      await waitFor(async () => (await windowOf(url))?.openAtStart === true);
    }
    await s.setStorage({ closeStartWindow: true });
    await s.close();

    s = await launchFirefox({ profile, extension, startPage: 'about:home' });
    // Waits without a page of the test's: reading opens an extension page as a tab, and a
    // start window with a second tab is no longer empty and stays. WebDriver BiDi lists the
    // tabs without opening one: until the marked window is open and the start window gone.
    const tabs = async () => {
      const { result } = await s.browser.connection.send('browsingContext.getTree', {
        maxDepth: 0,
      });
      return result.contexts.map((c) => c.url);
    };
    const started = await waitFor(
      async () => {
        const now = await tabs();
        return (
          now.includes(daily) &&
          now.includes(pinned) &&
          now.includes(first) &&
          now.includes(onlyPinned) &&
          now.includes(onlyNext) &&
          !now.includes('about:home')
        );
      },
      { timeout: 30000, every: 500, soft: true },
    );
    assert.ok(started, `started as marked (tabs: ${(await tabs()).join(', ')})`);
    // Tab-Bat has linked the open window to its entry; then a moment more, in which nothing
    // may open twice.
    await waitFor(async () => typeof (await windowOf())?.chromeWindowId === 'number');
    // The start is through with all marked windows, the one that opens nothing included.
    const done = await waitFor(
      async () => (await s.diagnostics()).some((e) => e.kind === 'start-marked-done'),
      { timeout: 20000, soft: true },
    );
    assert.ok(done, 'the start went through the marked windows');
    await sleep(3000);
    const all = await windows();
    assert.equal(all.filter((w) => w.tabs.includes(daily)).length, 1, 'opened once');
    assert.deepEqual(
      // The test's own page may open as a tab in it.
      all
        .filter((w) => w.tabs.includes(pinned))
        .map((w) => w.tabs.filter((url) => url.startsWith('http'))),
      [[pinned, first]],
      'the one-by-one window opened once, with its pinned tab and its next tab only',
    );
    const httpTabsOf = (url) =>
      all
        .filter((w) => w.tabs.includes(url))
        .map((w) => w.tabs.filter((u) => u.startsWith('http')));
    assert.deepEqual(httpTabsOf(onlyPinned), [[onlyPinned]], 'only its pinned tab');
    assert.deepEqual(httpTabsOf(onlyNext), [[onlyNext]], 'only its next tab');
    assert.deepEqual(httpTabsOf(neither), [], 'neither pinned nor tab by tab: closed');
    assert.deepEqual(
      all.filter((w) => w.tabs.includes('about:home')),
      [],
      'the start window with the home page closed',
    );
    // Firefox starts with one window: with it closed, the marked ones are the only normal ones
    // (the test's page opens as a tab in it).
    assert.deepEqual(
      all.filter(
        (w) =>
          w.type === 'normal' &&
          ![daily, pinned, onlyPinned, onlyNext].some((url) => w.tabs.includes(url)),
      ),
      [],
      'no other window left',
    );
    assert.equal(typeof (await windowOf()).chromeWindowId, 'number', 'linked to its entry');
    const hint = await waitFor(
      async () => (await s.storage('startWindowHintShown')).startWindowHintShown,
      { timeout: 20000, soft: true },
    );
    assert.equal(hint, true, 'the tree was told once');

    // A window the user opens after the start, with only a new tab: nothing closes it.
    const later = await s.run(() => browser.windows.create({}).then((w) => w.id));
    // Tab-Bat has seen it (its entry is in the tree); then a wait on purpose: the test asserts
    // that nothing closes it.
    await waitFor(async () =>
      (await s.nodes()).some((n) => n.type === 'window' && n.chromeWindowId === later),
    );
    await sleep(3000);
    assert.ok(
      (await s.run(() => browser.windows.getAll())).some((w) => w.id === later),
      'a window opened later stays',
    );
    await s.run((id) => browser.windows.remove(id), later);
    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
    await s.close();
  },
);

test(
  'Firefox: a new window with only a new tab does not take on a saved window with only a new tab',
  { timeout: 120000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    await s?.close();
    s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
    // The page a new window shows here (the test Firefox shows about:blank, not about:newtab):
    // the saved window holds the same.
    const blank = await s.run(async () => {
      const w = await browser.windows.create({});
      await browser.windows.remove(w.id);
      return w.tabs[0].url;
    });
    await s.send({
      type: 'import',
      data: backupOf([{ id: 'scratch', name: 'Scratch', tabs: [{ id: 'n1', url: blank }] }]),
    });
    const scratch = async () =>
      (await s.nodes()).find((n) => n.type === 'window' && n.name === 'Scratch');
    await waitFor(scratch);
    // As Ctrl+N: a window with one new tab.
    const id = await s.run(() => browser.windows.create({}).then((w) => w.id));
    const entry = await waitFor(async () =>
      (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === id),
    );
    assert.notEqual(entry.name, 'Scratch', 'the new window has an entry of its own');
    assert.equal((await scratch()).chromeWindowId, null, 'the saved window stays saved');
    await s.close();
    s = undefined;
  },
);

// Firefox brings the last session back itself ("Open previous windows and tabs") before the
// temporary add-on is installed again: the marked window is among the restored ones, and
// Tab-Bat's start must neither open it a second time nor close a restored window.
const RESTORE = { 'browser.startup.page': 3 };

test(
  'Firefox: with the last session restored, nothing twice, nothing restored closes',
  { timeout: 180000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    await s?.close();
    pages ??= await pageServer();
    const daily = pages.url('restore-daily');
    const kept = pages.url('restore-kept');
    const profile = firefoxProfile();
    const extension = firefoxExtensionCopy();
    s = await launchFirefox({ profile, extension, prefs: RESTORE });
    await s.send({
      type: 'import',
      data: backupOf([{ id: 'daily', name: 'Daily', tabs: [{ id: 'd1', url: daily }] }]),
    });
    const windowOf = async () => {
      const nodes = await s.nodes();
      const tab = nodes.find((n) => n.type === 'tab' && n.url === daily);
      return tab && nodes.find((n) => n.id === tab.parentId);
    };
    const node = await waitFor(windowOf);
    await s.send({ type: 'set-open-at-start', nodeIds: [node.id], on: true });
    await waitFor(async () => (await windowOf())?.openAtStart === true);
    await s.setStorage({ closeStartWindow: true });
    // Both open when Firefox quits: the marked window, and one of the user's own.
    await s.send({ type: 'restore', nodeId: (await windowOf()).id });
    await waitFor(async () => (await windowOf())?.chromeWindowId);
    await s.run((url) => browser.windows.create({ url }), kept);
    await waitFor(async () => {
      const all = await windows();
      return all.some((w) => w.tabs.includes(daily)) && all.some((w) => w.tabs.includes(kept));
    });
    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages before the restart');
    // Quit as the user does: Firefox keeps the windows for the next start.
    await s.quit();

    s = await launchFirefox({ profile, extension, prefs: RESTORE });
    // BiDi lists the tabs without opening a page of the test's; a restored tab that is not
    // loaded yet shows its address there too.
    const tabs = async () => {
      const { result } = await s.browser.connection.send('browsingContext.getTree', {
        maxDepth: 0,
      });
      return result.contexts.map((c) => c.url);
    };
    const restored = await waitFor(
      async () => {
        const now = await tabs();
        return now.includes(daily) && now.includes(kept);
      },
      { timeout: 30000, every: 500, soft: true },
    );
    assert.ok(restored, `Firefox brought both windows back (tabs: ${(await tabs()).join(', ')})`);
    // Waits on purpose: Tab-Bat's start must not open the marked window a second time. Once
    // it has linked the restored window to its entry, it has looked at it.
    await waitFor(async () => typeof (await windowOf())?.chromeWindowId === 'number', {
      timeout: 20000,
    });
    await sleep(4000);
    const all = await windows();
    assert.equal(all.filter((w) => w.tabs.includes(daily)).length, 1, 'the marked window once');
    assert.equal(all.filter((w) => w.tabs.includes(kept)).length, 1, 'the restored one stays');
    const nodes = await s.nodes();
    assert.equal(
      nodes.filter((n) => n.type === 'tab' && n.url === daily).length,
      1,
      'one entry for it in the tree',
    );
    assert.equal(
      nodes.filter((n) => n.type === 'tab' && n.url === kept).length,
      1,
      'one entry for the restored one',
    );
    assert.deepEqual(
      nodes.filter((n) => n.type === 'window' && n.archivedAt !== undefined),
      [],
      'nothing in the archive',
    );
    assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
  },
);
