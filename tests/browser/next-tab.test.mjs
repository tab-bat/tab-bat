/* global chrome -- code run in the extension pages and its worker */
// Tab by tab: closing the last open tab of a window takes the browser window along, and the
// window opens again with the next saved tab. Meanwhile its row in the tree says so with a
// turning ring, and so does the next tab's row, until the window is open again. A tab the
// page opened beside the open one just closes: the next opens only with the last open tab.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  sleep,
  tabEventDone,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
let tree;
/** The ids the import gave the window and its two tabs. */
const ids = {};

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.setStorage({ language: 'en' });
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'work',
        name: 'Work through',
        tabs: [
          { id: 'first', url: pages.url('next-first') },
          { id: 'second', url: pages.url('next-second') },
        ],
      },
    ]),
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Work through'));
  const nodes = await s.nodes();
  ids.work = nodes.find((n) => n.name === 'Work through').id;
  ids.first = nodes.find((n) => n.url === pages.url('next-first')).id;
  ids.second = nodes.find((n) => n.url === pages.url('next-second')).id;
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector(`.row[data-id="${ids.work}"]`);
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const node = async (id) => (await s.nodes()).find((n) => n.id === id);

test('tab by tab: the row shows that the window opens again with the next tab', async () => {
  // The window open with its first tab only; the second stays saved.
  await s.send({ type: 'restore', nodeId: ids.first });
  assert.ok(await waitFor(async () => (await node(ids.first))?.chromeTabId != null));
  await s.send({ type: 'set-next-on-close', nodeId: ids.work, mode: 'order' });
  assert.ok(await waitFor(async () => (await node(ids.work))?.nextOnClose === 'order'));
  const closedWindow = (await node(ids.work)).chromeWindowId;

  // The mark shows only for a moment: the tree page notes when it comes and goes.
  await tree.evaluate(
    ({ workId, secondId }) => {
      const seen = { shown: false, label: null, gone: false };
      const tab = { shown: false, label: null, gone: false };
      window.__nextMark = seen;
      window.__tabMark = tab;
      const note = (state, mark) => {
        if (mark && !state.shown) {
          state.shown = true;
          state.label = mark.getAttribute('aria-label');
        }
        if (!mark && state.shown) state.gone = true;
      };
      const check = () => {
        note(seen, document.querySelector(`.row[data-id="${workId}"] .next-opening`));
        note(tab, document.querySelector(`.row[data-id="${secondId}"] .next-opening`));
      };
      new MutationObserver(check).observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
      });
    },
    { workId: ids.work, secondId: ids.second },
  );
  assert.equal(await tree.$('.next-opening'), null);

  // The user closes the last open tab in the browser: the window goes with it.
  await s.run(async (id) => chrome.tabs.remove(id), (await node(ids.first)).chromeTabId);

  assert.ok(
    await waitFor(
      async () => {
        const work = await node(ids.work);
        return (
          work?.chromeWindowId != null &&
          work.chromeWindowId !== closedWindow &&
          (await node(ids.second))?.chromeTabId != null
        );
      },
      { timeout: 15000 },
    ),
    'the window is open again with the next tab',
  );
  assert.ok(await waitFor(() => tree.evaluate(() => window.__nextMark.gone)), 'the mark went');
  assert.ok(await waitFor(() => tree.evaluate(() => window.__tabMark.gone)), 'the tab mark went');
  const seen = await tree.evaluate(() => window.__nextMark);
  assert.equal(seen.shown, true);
  assert.equal(seen.label, 'Opening the next tab …');
  const tab = await tree.evaluate(() => window.__tabMark);
  assert.equal(tab.shown, true);
  assert.equal(tab.label, 'Opens in a moment');
  assert.equal(await tree.$('.next-opening'), null);
  assert.deepEqual(s.errors, []);
});

// In a long window the window's row and the next tab's row are far apart. Following the
// active tab, the list goes to the next tab at once: there the active tab will be.
test('tab by tab, following the active tab: the list shows the next tab of a long window', async () => {
  const count = 300;
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'long',
        name: 'Long window',
        tabs: Array.from({ length: count }, (_, i) => ({
          id: `l${i}`,
          url: pages.url(`long-${i}`),
        })),
      },
    ]),
  });
  await waitFor(
    async () => (await s.nodes()).filter((n) => n.url?.includes('/long-')).length === count,
  );
  const nodes = await s.nodes();
  const longId = nodes.find((n) => n.name === 'Long window').id;
  const at = (i) => nodes.find((n) => n.url === pages.url(`long-${i}`)).id;
  const closing = at(200);
  const next = at(201);
  await s.send({ type: 'restore', nodeId: closing });
  assert.ok(await waitFor(async () => (await node(closing))?.chromeTabId != null));
  await s.send({ type: 'set-next-on-close', nodeId: longId, mode: 'order' });
  assert.ok(await waitFor(async () => (await node(longId))?.nextOnClose === 'order'));

  /** Whether an entry's row is selected. */
  const selected = (id) =>
    tree.evaluate(
      (rowId) =>
        document.querySelector(
          `.row[data-id="${rowId}"][aria-selected="true"], .row[data-id="${rowId}"] [aria-selected="true"]`,
        ) !== null,
      id,
    );
  await tree.evaluate(() => localStorage.setItem('tab-bat:follow-active', 'true'));
  await tree.reload();
  // Following shows the active tab first.
  assert.ok(await waitFor(() => selected(closing)), 'following shows the active tab');
  // The user is at the top of the list, far above the tab that opens next.
  await tree.evaluate(() => window.scrollTo(0, 0));
  assert.ok(
    await waitFor(() =>
      tree.evaluate((id) => !document.querySelector(`.row[data-id="${id}"]`), next),
    ),
  );

  await tree.evaluate((nextId) => {
    const seen = { shown: false, inView: false, gone: false };
    window.__longMark = seen;
    new MutationObserver(() => {
      const mark = document.querySelector(`.row[data-id="${nextId}"] .next-opening`);
      if (mark && !seen.shown) {
        seen.shown = true;
        const box = mark.getBoundingClientRect();
        seen.inView = box.top >= 0 && box.bottom <= window.innerHeight;
      }
      if (!mark && seen.shown) seen.gone = true;
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  }, next);
  await s.run(async (id) => chrome.tabs.remove(id), (await node(closing)).chromeTabId);

  assert.ok(
    await waitFor(async () => (await node(next))?.chromeTabId != null, { timeout: 15000 }),
    'the window is open again with the next tab',
  );
  assert.ok(await waitFor(() => tree.evaluate(() => window.__longMark.gone)), 'the mark went');
  const seen = await tree.evaluate(() => window.__longMark);
  assert.equal(seen.shown, true, 'the next tab showed the mark');
  assert.equal(seen.inView, true, 'in view while it showed');
  // Then following selects it as the active tab.
  assert.ok(await waitFor(() => selected(next)), 'following selects it');
  assert.deepEqual(s.errors, []);
});

// The page in the only open tab opens a second tab in the window. Closing that one opens
// nothing; closing the first then, the last open tab, brings the next.
test('tab by tab: a tab the page opened just closes; the last open one brings the next', async () => {
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'beside',
        name: 'Opened beside',
        tabs: ['b1', 'b2', 'b3'].map((name) => ({ id: name, url: pages.url(`beside-${name}`) })),
      },
    ]),
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Opened beside'));
  const nodes = await s.nodes();
  const windowId = nodes.find((n) => n.name === 'Opened beside').id;
  const [b1, b2, b3] = ['b1', 'b2', 'b3'].map(
    (name) => nodes.find((n) => n.url === pages.url(`beside-${name}`)).id,
  );
  await s.send({ type: 'restore', nodeId: b1 });
  assert.ok(await waitFor(async () => (await node(b1))?.chromeTabId != null));
  await s.send({ type: 'set-next-on-close', nodeId: windowId, mode: 'order' });
  assert.ok(await waitFor(async () => (await node(windowId))?.nextOnClose === 'order'));
  const browserWindow = (await node(windowId)).chromeWindowId;

  // The page opens a second tab on its own (the first one its opener), which stays open.
  const page = await waitFor(async () =>
    (await s.browser.pages()).find((p) => p.url() === pages.url('beside-b1')),
  );
  await page.evaluate((url) => void window.open(url, '_blank'), pages.url('opened-by-page'));
  const opened = await waitFor(async () =>
    (await s.nodes()).find(
      (n) => n.type === 'tab' && n.url === pages.url('opened-by-page') && n.chromeTabId != null,
    ),
  );

  // The user closes the tab the page opened: nothing opens, the first tab stays alone.
  const loggedBefore = await nextTabLogs();
  await s.run(async (id) => chrome.tabs.remove(id), opened.chromeTabId);
  assert.ok(await waitFor(async () => !(await s.nodes()).some((n) => n.id === opened.id)));
  // Tab-Bat has taken the close in; from here on no next tab may come (it would be logged).
  await staysTrue(
    async () =>
      (await nextTabLogs()) === loggedBefore &&
      (await node(b2)).chromeTabId === null &&
      (await node(b3)).chromeTabId === null &&
      (await node(windowId)).chromeWindowId === browserWindow,
    'no next tab opens, the next tabs stay saved',
  );
  const tabsOpen = await s.run(
    async (id) => (await chrome.tabs.query({ windowId: id })).length,
    browserWindow,
  );
  assert.equal(tabsOpen, 1, 'one tab open, not two');

  // Now the first tab is the last open one: closing it brings the next, and only it.
  const loggedBeforeLast = await nextTabLogs();
  await s.run(async (id) => chrome.tabs.remove(id), (await node(b1)).chromeTabId);
  assert.ok(
    await waitFor(async () => (await node(b2))?.chromeTabId != null, { timeout: 15000 }),
    'the window is open again with the next tab',
  );
  // The step is over when the closed tab has gone from the list; then nothing else follows.
  assert.ok(await waitFor(async () => (await node(b1)) === undefined), 'the step is over');
  await staysTrue(
    async () =>
      (await nextTabLogs()) === loggedBeforeLast + 1 && (await node(b3)).chromeTabId === null,
    'only one next tab',
  );
  assert.deepEqual(s.errors, []);
});

/**
 * Asserts that `check` holds now and keeps holding for `ms` more: "nothing happens" has no
 * sign of its own to wait for, so it is looked at again and again, and a wrong opening is
 * caught the moment it shows, not only at the end.
 */
async function staysTrue(check, message, ms = 1500) {
  const end = Date.now() + ms;
  do {
    assert.ok(await check(), message);
    await sleep(150);
  } while (Date.now() < end);
}

/** How often Tab-Bat has logged that it opened a next tab. */
async function nextTabLogs() {
  return (await s.diagnostics()).filter((entry) => entry.kind === 'next-tab').length;
}

/** Imports a window with tabs named `names`; gives the ids of the window and the tabs. */
async function importWindow(name, names) {
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      { id: name, name, tabs: names.map((tab) => ({ id: tab, url: pages.url(tab) })) },
    ]),
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === name));
  const nodes = await s.nodes();
  return {
    windowId: nodes.find((n) => n.name === name).id,
    tabs: names.map((tab) => nodes.find((n) => n.url === pages.url(tab)).id),
  };
}

/** Opens saved tabs one after another; gives the browser window they are in. */
async function openTabs(windowId, tabIds) {
  for (const id of tabIds) {
    await s.send({ type: 'restore', nodeId: id });
    assert.ok(await waitFor(async () => (await node(id))?.chromeTabId != null));
  }
  return (await node(windowId)).chromeWindowId;
}

// A pinned tab stays where it is: closing the last other tab keeps the window open, and the
// next tab opens in it.
test('tab by tab: beside a pinned tab, the next opens in the same window', async () => {
  const { windowId, tabs } = await importWindow('Pinned beside', ['pin-p', 'pin-a', 'pin-b']);
  const [p, a, b] = tabs;
  const browserWindow = await openTabs(windowId, [p, a]);
  await s.run(async (id) => chrome.tabs.update(id, { pinned: true }), (await node(p)).chromeTabId);
  assert.ok(await waitFor(async () => (await node(p))?.pinned === true));
  await s.send({ type: 'set-next-on-close', nodeId: windowId, mode: 'order' });
  assert.ok(await waitFor(async () => (await node(windowId))?.nextOnClose === 'order'));

  await s.run(async (id) => chrome.tabs.remove(id), (await node(a)).chromeTabId);
  assert.ok(await waitFor(async () => (await node(b))?.chromeTabId != null), 'the next tab opened');
  assert.equal((await node(windowId)).chromeWindowId, browserWindow, 'in the same window');
  const pinned = await s.run(
    async (id) => (await chrome.tabs.query({ windowId: id })).map((tab) => tab.pinned),
    browserWindow,
  );
  assert.deepEqual(pinned, [true, false]);
  assert.deepEqual(s.errors, []);
});

// In order, the tab in front closed beside two others: the first (leftmost) comes to the
// front, not the neighbour the browser picks.
test('tab by tab in order: closing the tab in front of three brings the leftmost', async () => {
  const { windowId, tabs } = await importWindow('Three open', ['o-1', 'o-2', 'o-3', 'o-4']);
  const browserWindow = await openTabs(windowId, tabs.slice(0, 3));
  const strip = await s.run(
    async (id) => (await chrome.tabs.query({ windowId: id })).map((tab) => tab.id),
    browserWindow,
  );
  const open = [];
  for (const id of tabs.slice(0, 3)) open.push((await node(id)).chromeTabId);
  assert.deepEqual(strip, open, 'the tabs in the order of the list');
  await s.send({ type: 'set-next-on-close', nodeId: windowId, mode: 'order' });
  assert.ok(await waitFor(async () => (await node(windowId))?.nextOnClose === 'order'));
  // The third is in front; the browser would bring the second when it closes.
  await s.run(async (id) => chrome.tabs.update(id, { active: true }), strip[2]);
  // Until Tab-Bat has it as the tab in front (it must know which one closes).
  assert.ok(await waitFor(async () => (await node(tabs[2]))?.active === true), 'in front');
  const loggedBeforeClose = await nextTabLogs();
  await s.run(async (id) => chrome.tabs.remove(id), strip[2]);
  const inFront = (id) => s.run(async (tab) => (await chrome.tabs.get(tab)).active, id);
  assert.ok(await waitFor(() => inFront(strip[0])), 'the leftmost tab is in front');
  await staysTrue(
    async () =>
      (await inFront(strip[0])) &&
      (await node(tabs[3])).chromeTabId === null &&
      (await nextTabLogs()) === loggedBeforeClose,
    'the leftmost tab stays in front and no next tab opens',
    1000,
  );
  assert.deepEqual(s.errors, []);
});

// One by one: opening the closed window opens its pinned tabs, its start tabs, and, tab by
// tab, its next tab, which comes to the front; the other tabs stay saved.
test('one by one, tab by tab: opening the window opens its pinned tabs and its next tab', async () => {
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'start',
        name: 'Start tabs',
        locked: true,
        nextOnClose: 'order',
        tabs: [
          { id: 'sa', url: pages.url('start-a') },
          { id: 'sb', url: pages.url('start-b') },
          { id: 'sp', url: pages.url('start-pinned'), pinned: true, active: true },
        ],
      },
    ]),
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Start tabs'));
  const nodes = await s.nodes();
  const windowId = nodes.find((n) => n.name === 'Start tabs').id;
  const [p, a, b] = ['start-pinned', 'start-a', 'start-b'].map(
    (name) => nodes.find((n) => n.url === pages.url(name)).id,
  );
  await s.send({ type: 'restore', nodeId: windowId });
  assert.ok(
    await waitFor(async () => (await node(a))?.chromeTabId != null && (await node(p))?.chromeTabId),
    'the pinned tab and the next tab opened',
  );
  const browserWindow = (await node(windowId)).chromeWindowId;
  const strip = await s.run(
    async (id) =>
      (await chrome.tabs.query({ windowId: id })).map((tab) => ({
        id: tab.id,
        pinned: tab.pinned,
        active: tab.active,
      })),
    browserWindow,
  );
  assert.deepEqual(
    strip.map((tab) => [tab.pinned, tab.active]),
    [
      [true, false],
      [false, true],
    ],
    'pinned first, the next tab in front',
  );
  assert.equal((await node(b)).chromeTabId, null, 'the other tab stays saved');
  // In the tree only the pinned tab moved, to the front as in the browser.
  const order = async () => (await node(windowId)).children;
  assert.ok(await waitFor(async () => (await order())[0] === p), 'the pinned tab is in front');
  assert.deepEqual(await order(), [p, a, b], 'the others keep their order');
  // Open, it only comes to the front. A request sent after it is handled after it (one queue):
  // once that one shows, the first is done.
  await s.send({ type: 'restore', nodeId: windowId });
  await s.send({ type: 'set-next-on-close', nodeId: windowId, mode: 'random' });
  assert.ok(await waitFor(async () => (await node(windowId))?.nextOnClose === 'random'));
  assert.equal((await node(b)).chromeTabId, null);
  assert.deepEqual(s.errors, []);
});

// One by one, kept open by its pinned tab: the closed tab does not come back with the read of
// the window that the next tab's opening brings (Firefox still lists a closing tab), so the
// next close brings the next tab again.
test('one by one, tab by tab: a tab closed beside a pinned tab does not come back', async () => {
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'ghost',
        name: 'Closed stays closed',
        locked: true,
        nextOnClose: 'order',
        tabs: [
          { id: 'gp', url: pages.url('ghost-pinned'), pinned: true, active: true },
          { id: 'ga', url: pages.url('ghost-a') },
          { id: 'gb', url: pages.url('ghost-b') },
          { id: 'gc', url: pages.url('ghost-c') },
          { id: 'gd', url: pages.url('ghost-d') },
          { id: 'ge', url: pages.url('ghost-e') },
        ],
      },
    ]),
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Closed stays closed'));
  const nodes = await s.nodes();
  const windowId = nodes.find((n) => n.name === 'Closed stays closed').id;
  const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map(
    (name) => nodes.find((n) => n.url === pages.url(`ghost-${name}`)).id,
  );
  await s.send({ type: 'restore', nodeId: windowId });
  assert.ok(await waitFor(async () => (await node(a))?.chromeTabId != null), 'A opened');
  const withUrl = async (name) => (await s.nodes()).filter((n) => n.url === pages.url(name));

  await s.run(async (id) => chrome.tabs.remove(id), (await node(a)).chromeTabId);
  assert.ok(await waitFor(async () => (await node(b))?.chromeTabId != null), 'B opened');
  // The step is over (the closed tab's entry has gone from the list), and the read of the
  // window that B's opening brings is done: A did not come back with it.
  assert.ok(await waitFor(async () => (await node(a)) === undefined), 'the step is over');
  await tabEventDone(s, (await node(b)).chromeTabId);
  assert.deepEqual(await withUrl('ghost-a'), [], 'A is not back');

  // At once: B's close is one of its own, however soon it comes.
  await s.run(async (id) => chrome.tabs.remove(id), (await node(b)).chromeTabId);
  assert.ok(await waitFor(async () => (await node(c))?.chromeTabId != null), 'C opened');
  assert.deepEqual(await withUrl('ghost-a'), []);
  assert.deepEqual(await withUrl('ghost-b'), []);

  // C and D deleted together in Tab-Bat: E opens before they go, and D never does.
  const opened = [];
  s.browser.on('targetcreated', (target) => opened.push(target.url()));
  s.browser.on('targetchanged', (target) => opened.push(target.url()));
  await s.send({
    type: 'batch',
    label: 'Delete',
    messages: [
      { type: 'delete', nodeId: c },
      { type: 'delete', nodeId: d },
    ],
  });
  assert.ok(await waitFor(async () => (await node(e))?.chromeTabId != null), 'E opened');
  assert.ok(await waitFor(async () => (await node(d)) === undefined), 'D is deleted');
  assert.ok(await waitFor(async () => opened.includes(pages.url('ghost-e'))), 'E loaded');
  assert.equal(opened.includes(pages.url('ghost-d')), false, 'D was not loaded for nothing');

  // Undo: both are back, C open, and E stays open as the one entry it is. Redo the same way.
  const eTab = (await node(e)).chromeTabId;
  const loads = opened.filter((url) => url === pages.url('ghost-e')).length;
  await s.send({ type: 'undo' });
  assert.ok(await waitFor(async () => (await node(c))?.chromeTabId != null), 'C is open again');
  await tabEventDone(s, (await node(c)).chromeTabId);
  assert.equal((await node(d))?.chromeTabId, null, 'D is saved again');
  assert.deepEqual(
    (await withUrl('ghost-e')).map((n) => [n.id, n.chromeTabId]),
    [[e, eTab]],
    'E once, still open',
  );
  await s.send({ type: 'redo' });
  assert.ok(await waitFor(async () => (await node(c)) === undefined), 'C is deleted again');
  assert.equal(await node(d), undefined);
  assert.deepEqual(
    (await withUrl('ghost-e')).map((n) => [n.id, n.chromeTabId]),
    [[e, eTab]],
  );
  assert.equal(opened.filter((url) => url === pages.url('ghost-e')).length, loads, 'loaded once');
  assert.deepEqual(s.errors, []);
});

// The same while the background sleeps: the close wakes it, and it still knows which tab was
// in front (kept in the session), so the leftmost comes to the front, not the browser's choice.
// Last in this file: it closes the views.
test('tab by tab in order: closing the tab in front while the background sleeps', async () => {
  const { windowId, tabs } = await importWindow('Asleep three', ['z-1', 'z-2', 'z-3', 'z-4']);
  const browserWindow = await openTabs(windowId, tabs.slice(0, 3));
  const strip = await s.run(
    async (id) => (await chrome.tabs.query({ windowId: id })).map((tab) => tab.id),
    browserWindow,
  );
  await s.send({ type: 'set-next-on-close', nodeId: windowId, mode: 'order' });
  assert.ok(await waitFor(async () => (await node(windowId))?.nextOnClose === 'order'));
  await s.run(async (id) => chrome.tabs.update(id, { active: true }), strip[2]);
  assert.ok(await waitFor(async () => (await node(tabs[2]))?.active === true), 'in front');
  const quiet = await s.quiet();
  await s.closeViews();
  // Until it stopped: a view that just went may keep it awake a moment.
  assert.ok(await waitFor(() => s.stopWorker(), { timeout: 20000 }), 'the background is stopped');
  await quiet.evaluate((id) => chrome.tabs.remove(id), strip[2]);
  const inFront = (id) => quiet.evaluate(async (tab) => (await chrome.tabs.get(tab)).active, id);
  assert.ok(await waitFor(() => inFront(strip[0]), { timeout: 10000 }), 'the leftmost in front');
  // Tab-Bat has taken in the tab it brought to the front, after the browser's choice (it keeps
  // it in the session; read from the quiet page, as a view would open a tab): then nothing
  // else may come to the front.
  const kept = () =>
    quiet.evaluate(
      async (w, tab) =>
        ((await chrome.storage.session.get('tabsInFront')).tabsInFront ?? []).some(
          ([windowId, tabId]) => windowId === w && tabId === tab,
        ),
      browserWindow,
      strip[0],
    );
  assert.ok(await waitFor(kept), 'taken in');
  assert.equal(await inFront(strip[0]), true);
  assert.deepEqual(s.errors, []);
});
