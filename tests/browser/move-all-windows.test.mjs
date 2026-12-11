/* global chrome -- code run in the extension pages and its worker */
// "Move all windows to ›" in the context menu of a list's head, with a list of real size:
// the developer menu's test list (450 windows, 6,300 tabs) goes into the other list and back,
// together with a window open in the browser. Everything arrives in one step, in its order;
// the open window stays open and is linked to its new list; nothing opens or closes, and the
// view stays usable.
// It checks durations against a budget: never next to other files (scripts/test-browser.mjs).
// test-browser: alone
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, pageServer, removeTempDirs, tempDir, waitFor } from './lib.mjs';

const WINDOWS = 450;

let pages;
let s;
let tree;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  // The interface in English: the test reads its labels.
  await s.setStorage({ language: 'en' });
  await s.closeViews();
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** The windows on the top level of a list, as stored, in their order, without the archive. */
function windowsIn(nodes, listId) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const root = nodes.find((n) => n.type === 'root');
  return root.children
    .map((id) => byId.get(id))
    .filter((n) => n?.type === 'window' && n.listId === listId && n.archivedAt === undefined);
}

/** Right-clicks the head of the list with this name and picks "Move all windows to ›" → `to`. */
async function moveAll(from, to) {
  const head = await tree.waitForFunction(
    (name) =>
      [...document.querySelectorAll('.list-head')].find(
        (li) => li.querySelector('.list-name')?.textContent.trim() === name,
      ),
    { timeout: 30000 },
    from,
  );
  await head.click({ button: 'right' });
  const pick = (label) =>
    tree.waitForFunction(
      (text) =>
        [...document.querySelectorAll('.context-menu [role="menuitem"]')].find(
          (button) => button.querySelector('.label')?.textContent.trim() === text,
        ),
      { timeout: 10000 },
      label,
    );
  await (await pick('Move all windows to ›')).click();
  await (await pick(to)).click();
}

test('all windows of a big list into another list and back', { timeout: 300000 }, async () => {
  const testList = await s.ask({ type: 'dev-big-tree', size: 'large' });
  assert.equal(typeof testList, 'string');
  const windowId = await s.run(
    (url) => chrome.windows.create({ url, focused: false }).then((window) => window.id),
    pages.url('open-one'),
  );
  await waitFor(async () => (await s.nodes()).some((n) => n.chromeWindowId === windowId), {
    timeout: 30000,
  });
  const before = await s.nodes();
  const open = before.find((n) => n.chromeWindowId === windowId);
  const home = open.listId;
  assert.equal(windowsIn(before, testList).length, WINDOWS);
  const browserWindows = await s.run(() => chrome.windows.getAll().then((all) => all.length));

  const { lists } = await s.storage('lists');
  const name = (id) => lists.find((list) => list.id === id)?.name;
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 700, height: 900 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.list-head');

  // The test list into the other one: 450 saved windows.
  const order = windowsIn(before, testList).map((n) => n.id);
  const moving = Date.now();
  await moveAll('Test: many tabs', name(home) || 'My list');
  assert.ok(
    await waitFor(async () => windowsIn(await s.nodes(), testList).length === 0, {
      timeout: 60000,
      every: 250,
    }),
    'every window left the test list',
  );
  const took = Date.now() - moving;
  console.log(`${WINDOWS} windows moved in ${took} ms`);
  // On the shared CI machines only written down; one write for all of them takes well
  // under a second here, one per window took many.
  if (!process.env.CI) assert.ok(took <= 10000, `${took} ms`);
  const moved = await s.nodes();
  const there = windowsIn(moved, home).map((n) => n.id);
  // The browser's own first window is in that list too.
  const homeBefore = windowsIn(before, home).length;
  assert.equal(there.length, WINDOWS + homeBefore);
  // At the end of the list, in their order, after the windows that were there.
  assert.deepEqual(there.slice(-WINDOWS), order);
  assert.ok(there.includes(open.id));

  // And back, the open window with them: it stays open and goes to the test list.
  await moveAll(name(home) || 'My list', 'Test: many tabs');
  assert.ok(
    await waitFor(async () => windowsIn(await s.nodes(), home).length === 0, {
      timeout: 60000,
      every: 250,
    }),
    'every window left the list',
  );
  const back = await s.nodes();
  assert.equal(windowsIn(back, testList).length, WINDOWS + homeBefore);
  const still = back.find((n) => n.id === open.id);
  assert.equal(still.listId, testList);
  assert.equal(still.chromeWindowId, windowId);
  assert.equal(
    await s.run(() => chrome.windows.getAll().then((all) => all.length)),
    browserWindows,
    'no window opened or closed',
  );
  // A new tab in the open window goes to its new list with it.
  await s.run((id, url) => chrome.tabs.create({ windowId: id, url }), windowId, pages.url('new'));
  assert.ok(
    await waitFor(async () =>
      (await s.nodes()).some((n) => n.type === 'tab' && n.url === pages.url('new')),
    ),
  );
  assert.equal((await s.nodes()).find((n) => n.id === open.id).listId, testList);
  assert.deepEqual(s.errors, []);
});
