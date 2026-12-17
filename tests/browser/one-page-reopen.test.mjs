/* global chrome, SessionStore, WebExtensionPolicy -- code run in the extension pages and in Firefox's own window */
// A saved window of several tabs with one of them open, closed and brought back from the
// browser's history (Ctrl+Shift+T): it is the saved window again. A window opened by hand with
// the same page at the same place is not. In Chrome and in Firefox (skipped without a test
// Firefox on a developer's machine; on CI that fails).
// covers: src/lib/tree/reopened.ts, src/lib/background/keep-reopened.ts
// covers: src/lib/tree/window-match.ts, src/lib/tree/sync.ts
import { after, test } from 'node:test';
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
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

const sessions = [];
let pages;

after(async () => {
  for (const s of sessions) await s.close();
  await pages?.close();
  removeTempDirs();
});

const isOpen = (node) => typeof (node.chromeWindowId ?? node.chromeTabId) === 'number';
const byName = (nodes, name) => nodes.find((n) => n.type === 'window' && n.name === name);
const tabsOf = (nodes, id) => nodes.filter((n) => n.type === 'tab' && n.parentId === id);

/** The windows with one tab open, each as the user leaves it, and the one that stays open. */
async function setUp(s) {
  sessions.push(s);
  pages ??= await pageServer();
  const tabs = (id, names) =>
    names.map((name) => ({
      id: `${id}-${name}`,
      url: pages.url(name),
      pinned: name === 'p-2',
    }));
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      { id: 'o', name: 'Other', tabs: tabs('o', ['other']) },
      {
        id: 'n',
        name: 'Normal',
        nextOnClose: 'order',
        tabs: tabs('n', ['n-1', 'n-2', 'n-3', 'n-4']),
      },
      { id: 'p', name: 'Pinned', locked: true, tabs: tabs('p', ['p-1', 'p-2', 'p-3']) },
      { id: 'm', name: 'Maximized', tabs: tabs('m', ['m-1', 'm-2', 'm-3']) },
      { id: 'q', name: 'Quick', tabs: tabs('q', ['q-1', 'q-2', 'q-3']) },
    ]),
  });
  await waitFor(async () => byName(await s.nodes(), 'Quick'));
  // The browser needs a window that stays.
  await openOne(s, 'Other', 'other');
}

/** Opens one tab of a saved window and waits until its page is there. */
async function openOne(s, name, page) {
  const nodes = await s.nodes();
  const { id } = byName(nodes, name);
  const tab = tabsOf(nodes, id).find((n) => n.url === pages.url(page));
  await s.send({ type: 'restore', nodeId: tab.id, confirmed: true });
  const opened = await waitFor(async () => {
    const now = (await s.nodes()).find((n) => n.id === tab.id);
    return isOpen(now) && now;
  });
  // The browser's history keeps only pages that came in.
  await waitFor(() =>
    s.run(
      (tabId) => chrome.tabs.get(tabId).then((t) => t.status === 'complete'),
      opened.chromeTabId,
    ),
  );
  return { window: byName(await s.nodes(), name), tab: opened };
}

/**
 * The place of a window is known. Firefox tells of it only when the focus leaves the window.
 */
async function placeKnown(s, name, fits) {
  const focus = async (which) =>
    s.run(
      (id) => chrome.windows.update(id, { focused: true }).then(() => undefined),
      byName(await s.nodes(), which).chromeWindowId,
    );
  await waitFor(async () => {
    await focus(name);
    await focus('Other');
    return fits(byName(await s.nodes(), name));
  });
}

/** Closes a window in the browser; waits until it is saved. */
async function close(s, name) {
  const { chromeWindowId } = byName(await s.nodes(), name);
  await s.run((id) => chrome.windows.remove(id).then(() => undefined), chromeWindowId);
  await waitFor(async () => !isOpen(byName(await s.nodes(), name)));
}

/** The saved window is open again, its one tab in its old entry, and nothing is there twice. */
async function isBack(s, name, tabId) {
  const window = await waitFor(
    async () => {
      const now = byName(await s.nodes(), name);
      return isOpen(now) && now;
    },
    { timeout: 12000 },
  );
  // A moment more, in which nothing may come twice.
  await sleep(1500);
  const nodes = await s.nodes();
  assert.deepEqual(
    tabsOf(nodes, window.id)
      .filter(isOpen)
      .map((n) => n.id),
    [tabId],
    'the tab is in its old entry',
  );
  const { url } = nodes.find((n) => n.id === tabId);
  assert.equal(nodes.filter((n) => n.url === url).length, 1, 'no new window beside it');
  return nodes;
}

/** The flow; `reopen` does what Ctrl+Shift+T does in that browser. */
async function closeAndReopen(s, reopen, beforeReopen) {
  await setUp(s);

  // Tab by tab, with a start tab and a queue: all of it stays as it was.
  const n = byName(await s.nodes(), 'Normal').id;
  const entry = (nodes, page) => tabsOf(nodes, n).find((t) => t.url === pages.url(page));
  const before = await s.nodes();
  await s.send({ type: 'set-start-tab', nodeIds: [entry(before, 'n-4').id], on: true });
  await s.send({ type: 'queue', nodeIds: [entry(before, 'n-3').id], move: 'next' });
  const { tab } = await openOne(s, 'Normal', 'n-2');
  const marks = (nodes) =>
    Object.fromEntries(
      tabsOf(nodes, n)
        .map((t) => [
          t.title,
          [t.readingMark && 'reading', t.queueOrder !== undefined && 'queue', t.startTab && 'start']
            .filter(Boolean)
            .join(),
        ])
        .sort(),
    );
  await s.run(
    (id) =>
      chrome.windows
        .update(id, { left: 210, top: 120, width: 760, height: 560 })
        .then(() => undefined),
    byName(await s.nodes(), 'Normal').chromeWindowId,
  );
  await placeKnown(s, 'Normal', (w) => w.state === 'normal' && w.bounds?.width === 760);
  const marked = marks(await s.nodes());
  assert.deepEqual(Object.values(marked).sort(), ['', 'queue', 'reading', 'start']);
  // With Tab-Bat: closed in the browser, its next tab would open at once.
  await s.send({ type: 'save-close', nodeId: n });
  await waitFor(async () => !isOpen(byName(await s.nodes(), 'Normal')));

  // By hand, at just that place, with just that page: a window of its own.
  const { bounds } = byName(await s.nodes(), 'Normal');
  const byHand = await s.run(
    (url, place) => chrome.windows.create({ url, ...place }).then((w) => w.id),
    pages.url('n-2'),
    bounds,
  );
  await sleep(2500);
  const nodes = await s.nodes();
  assert.equal(isOpen(byName(nodes, 'Normal')), false, 'one opened by hand is not taken for it');
  const own = nodes.find((w) => w.type === 'window' && w.chromeWindowId === byHand);
  assert.deepEqual(own.bounds, bounds, 'it was at the same place');
  // Not the one closed last, which the browser brings back: it goes to another page first.
  await s.run(
    (id, url) =>
      chrome.tabs
        .query({ windowId: id })
        .then(([t]) => chrome.tabs.update(t.id, { url }))
        .then(() => undefined),
    byHand,
    pages.url('elsewhere'),
  );
  await waitFor(async () => (await s.nodes()).some((t) => t.url === pages.url('elsewhere')));
  await s.send({ type: 'rename', nodeId: own.id, name: 'By hand' });

  await reopen(s);
  assert.deepEqual(marks(await isBack(s, 'Normal', tab.id)), marked);

  // Its pinned tab alone, in a window set to one by one only.
  const pinned = await openOne(s, 'Pinned', 'p-2');
  await waitFor(async () => (await s.nodes()).find((t) => t.id === pinned.tab.id).pinned);
  await close(s, 'Pinned');
  // It sleeps only once it has nothing to do: what it keeps of the close is stored.
  await waitFor(() =>
    s.run(
      (id) =>
        chrome.storage.session
          .get('closedLately')
          .then(({ closedLately }) => closedLately?.some(([, { nodeId }]) => nodeId === id)),
      pinned.window.id,
    ),
  );
  await beforeReopen?.();
  await reopen(s);
  const after = await isBack(s, 'Pinned', pinned.tab.id);
  assert.equal(after.find((t) => t.id === pinned.tab.id).pinned, true);

  // Maximized: every maximized window is at that place.
  const large = await openOne(s, 'Maximized', 'm-2');
  await s.run(
    (id) => chrome.windows.update(id, { state: 'maximized' }).then(() => undefined),
    large.window.chromeWindowId,
  );
  await placeKnown(s, 'Maximized', (w) => w.state === 'maximized');
  await close(s, 'Maximized');
  await reopen(s);
  await isBack(s, 'Maximized', large.tab.id);

  // Brought back at once, before its close is finished; undo holds while the page loads.
  const quick = await openOne(s, 'Quick', 'q-2');
  // Firefox opens it maximized, like the last one.
  await placeKnown(s, 'Quick', (w) => Boolean(w.bounds ?? w.maximizedBounds));
  await s.run((id) => chrome.windows.remove(id).then(() => undefined), quick.window.chromeWindowId);
  await reopen(s);
  const back = await waitFor(
    async () => {
      const now = byName(await s.nodes(), 'Quick');
      return isOpen(now) && now.chromeWindowId !== quick.window.chromeWindowId && now;
    },
    { timeout: 12000 },
  );
  const separate = async () => {
    await pageLoads(s, back.chromeWindowId);
    const nodes = await s.nodes();
    assert.equal(isOpen(byName(nodes, 'Quick')), false, 'the saved window is closed again');
    assert.equal(tabsOf(nodes, back.id).length, 3, 'with all its entries');
    const other = nodes.find(
      (w) => w.type === 'window' && w.chromeWindowId === back.chromeWindowId,
    );
    assert.deepEqual(
      tabsOf(nodes, other.id).map((t) => t.url),
      [pages.url('q-2')],
      'the window brought back stands beside it',
    );
  };
  await s.send({ type: 'undo' });
  await separate();
  await s.send({ type: 'redo' });
  await isBack(s, 'Quick', quick.tab.id);
  await s.send({ type: 'undo' });
  await separate();
}

/** The window's page loads once more, so that its events surely come after what was done. */
async function pageLoads(s, windowId) {
  await s.run(
    (id) =>
      chrome.tabs
        .query({ windowId: id })
        .then(([tab]) => chrome.tabs.reload(tab.id))
        .then(() => undefined),
    windowId,
  );
  await sleep(1500);
  await waitFor(() =>
    s.run(
      (id) => chrome.tabs.query({ windowId: id }).then(([tab]) => tab.status === 'complete'),
      windowId,
    ),
  );
}

test('Chrome: a window of one tab reopened is the saved one', { timeout: 120000 }, async () => {
  const s = await launch({
    profile: tempDir('profile'),
    // The test's way to what Ctrl+Shift+T does; Tab-Bat itself does not ask for it.
    extension: extensionCopy({ permissions: ['sessions'] }),
  });
  await closeAndReopen(
    s,
    () => s.run(() => chrome.sessions.restore().then(() => undefined)),
    // The window coming back wakes the background then.
    async () => assert.equal(await s.stopWorker({ mayWake: true }), true),
  );
});

test(
  'Firefox: a window of one tab reopened is the saved one',
  { timeout: 180000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    const s = await launchFirefox({
      profile: firefoxProfile(),
      extension: firefoxExtensionCopy(),
    });
    const inFirefox = async (fn, ...args) => {
      const [window] = await s.chromeWindows();
      return s.inChrome(window, fn, ...args);
    };
    await closeAndReopen(
      s,
      () =>
        inFirefox(() => {
          SessionStore.undoCloseWindow(0);
        }),
      // As after 30 s without anything to do; the window coming back wakes it.
      async () =>
        assert.equal(
          await inFirefox(async (id) => {
            const { extension } = WebExtensionPolicy.getByID(id);
            await extension.terminateBackground();
            return extension.backgroundState;
          }, 'tab-bat@tab-bat'),
          'stopped',
        ),
    );
  },
);
