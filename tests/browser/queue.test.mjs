/* global chrome -- code run in the extension pages and its worker */
// Tab by tab: the queue of a window set to one by one only. Tabs join it from the context menu
// and by the keys, move in it by its "Move to position …" and by dropping them on a number, also
// several selected ones; the numbers show it. The window then opens the first, the others follow
// as each is done, through a restart, and after the last the window's order goes on.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  sleep,
  syntheticDrag,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
let tree;
const profile = tempDir('profile');
const extension = extensionCopy();
/** The ids the import gave the window and its tabs a to h. */
const ids = {};
const TABS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

before(async () => {
  pages = await pageServer();
  s = await launch({ profile, extension });
  await s.setStorage({ language: 'en' });
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'w',
        name: 'Reading',
        locked: true,
        nextOnClose: 'order',
        tabs: TABS.map((id) => ({ id, title: `Tab ${id}`, url: pages.url(`queue-${id}`) })),
      },
    ]),
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Reading'));
  const nodes = await s.nodes();
  ids.w = nodes.find((n) => n.name === 'Reading').id;
  for (const id of TABS) ids[id] = nodes.find((n) => n.url === pages.url(`queue-${id}`)).id;
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const node = async (id) => (await s.nodes()).find((n) => n.id === id);
const isOpen = async (id) => (await node(id))?.chromeTabId != null;

/** What the tree shows: the tabs with a place, in the order of their places ("bd"). */
const shown = () =>
  tree.evaluate(
    (names) =>
      [...document.querySelectorAll('.row[data-id] [data-queue-place]')]
        .sort((x, y) => x.dataset.queuePlace - y.dataset.queuePlace)
        .map((mark) => names[mark.closest('.row').dataset.id])
        .join(''),
    Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name])),
  );
const shows = async (expected, what) => {
  const ok = await waitFor(async () => (await shown()) === expected);
  assert.ok(ok, `${what}: ${expected}, but ${await shown()}`);
};

async function openTree() {
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 900, height: 700 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector(`.row[data-id="${ids.h}"]`);
}

/** Clicks the entry of the open menu with this label. */
async function choose(label) {
  const found = await waitFor(() =>
    tree.evaluate((text) => {
      const entry = [...document.querySelectorAll('[role="menuitem"]')].find(
        (button) => button.querySelector('.label').textContent.trim() === text,
      );
      entry?.click();
      return entry !== undefined;
    }, label),
  );
  assert.ok(found, `the menu offers "${label}"`);
}
const rightClick = (selector) => tree.click(selector, { button: 'right' });
const row = (name) => `.row[data-id="${ids[name]}"]`;

test('tabs join the queue, move in it and leave it: menu, keys, numbers, dragging', async () => {
  await openTree();
  // Nothing in it: only the tab that opens next by the order says so.
  await shows('a', 'the order');

  await rightClick(`${row('d')} .title`);
  await choose('Queue ›');
  await choose('Add to queue');
  await shows('d', 'd in the queue');

  // By the keys: the row, its menu, the first entry "Queue ›" has, "Open this tab next".
  await tree.click(`${row('f')} .title`);
  await tree.keyboard.press('ContextMenu');
  await choose('Queue ›');
  await waitFor(() =>
    tree.evaluate(() => document.activeElement?.textContent.trim() === 'Open this tab next'),
  );
  await tree.keyboard.press('Enter');
  await shows('fd', 'f before it');
  assert.ok(
    await waitFor(() =>
      tree.evaluate(() =>
        [...document.querySelectorAll('[role="status"]')].some(
          (region) => region.textContent.trim() === 'Tab by tab: place 1 in the queue',
        ),
      ),
    ),
    'the new place is said',
  );

  // Dropped on the number of d: there, d behind it. Beside the number it is a move as before.
  await syntheticDrag(tree);
  const dropOn = (name, over) =>
    tree.evaluate(
      async (from, to) => {
        window.__drag.start(from);
        await new Promise((r) => setTimeout(r, 50));
        const mark = document.querySelector(`.row[data-id="${to}"] [data-queue-place]`);
        const rect = mark.getBoundingClientRect();
        const before = mark.closest('.row').getBoundingClientRect();
        const [x, y] = [rect.left + rect.width / 2, rect.top + rect.height / 2];
        window.__drag.overPoint(x, y);
        await new Promise((r) => setTimeout(r, 50));
        const said = mark.textContent.trim();
        const after = mark.closest('.row').getBoundingClientRect();
        const target = document.querySelector('.drop-before, .drop-after, .drop-inside') !== null;
        window.__drag.dropPoint(x, y);
        return { said, moved: before.height !== after.height || before.top !== after.top, target };
      },
      ids[name],
      ids[over],
    );
  assert.deepEqual(await dropOn('b', 'd'), {
    said: 'Queue at place 2',
    moved: false,
    target: false,
  });
  await shows('fbd', 'b at place 2');
  const children = (await node(ids.w)).children;
  assert.deepEqual(
    children,
    TABS.map((id) => ids[id]),
    'the window keeps its order',
  );

  // Two selected tabs, dropped on "Opens next": both at the front, in their order in the window.
  await tree.click(`${row('g')} .title`);
  await tree.keyboard.down('Control');
  await tree.click(`${row('e')} .title`);
  await tree.keyboard.up('Control');
  await dropOn('g', 'f');
  await shows('egfbd', 'e and g first');

  // A right-click on a number: its entries at once; "Move to position …" asks for the number.
  await tree.click(`${row('e')} .title`);
  await rightClick(`${row('e')} [data-queue-place]`);
  await choose('Move to position …');
  await tree.waitForSelector('dialog[open] input');
  await tree.keyboard.down('Control');
  await tree.keyboard.press('a');
  await tree.keyboard.up('Control');
  await tree.keyboard.type('40');
  await tree.keyboard.press('Enter');
  await shows('gfbde', 'e at the end');
  await rightClick(`${row('g')} [data-queue-place]`);
  await choose('Remove from queue');
  await shows('fbde', 'g is out');

  // One undo each.
  await s.send({ type: 'undo' });
  await shows('gfbde', 'g is back');
  await s.send({ type: 'undo' });
  await shows('egfbd', 'e is back at the front');
  await s.send({ type: 'redo' });
  await s.send({ type: 'redo' });
  await shows('fbde', 'again');

  // A narrow side panel and forced colours: the number stays, with its frame.
  await tree.setViewport({ width: 320, height: 600 });
  await tree.emulateMediaFeatures([{ name: 'forced-colors', value: 'active' }]);
  const look = await tree.$eval(`${row('b')} [data-queue-place]`, (mark) => {
    const style = getComputedStyle(mark);
    const rect = mark.getBoundingClientRect();
    return {
      text: mark.textContent.trim(),
      name: mark.getAttribute('aria-label'),
      frame: style.borderTopColor === style.color && style.borderTopWidth !== '0px',
      inside: rect.right <= window.innerWidth && rect.width > 0,
    };
  });
  assert.deepEqual(look, {
    text: '2',
    name: 'Tab by tab: place 2 in the queue',
    frame: true,
    inside: true,
  });
  await tree.close();
});

test('the window opens the queue one after the other, then its order goes on', async () => {
  await openTree();
  await s.send({ type: 'restore', nodeId: ids.w });
  assert.ok(await waitFor(() => isOpen(ids.f), { timeout: 15000 }), 'f opened');
  // f is being read: the numbers count what comes after it.
  await shows('bde', 'after f');
  assert.equal((await node(ids.f)).queueOrder, undefined);

  // "Open this tab next" while f is open: h after it, f keeps the mark.
  await s.send({ type: 'queue', nodeIds: [ids.h], move: 'next' });
  await shows('hbde', 'h first');
  assert.equal((await node(ids.f)).readingMark, true);
  // One of the queue deleted, one moved away: the others move up.
  await s.send({ type: 'delete', nodeId: ids.b });
  await shows('hde', 'b deleted');

  const done = async (name, next) => {
    // A fixed wait: a tab closed within 0.6 s of opening as the next one brings no other.
    await sleep(1000);
    await s.run(async (id) => chrome.tabs.remove(id), (await node(ids[name])).chromeTabId);
    assert.ok(await waitFor(() => isOpen(ids[next]), { timeout: 20000 }), `${next} opened`);
    assert.ok(await waitFor(async () => (await node(ids[name])) === undefined), `${name} is done`);
  };
  await done('f', 'h');
  await shows('de', 'after h');

  // "Close and keep": h comes first again, the others stay behind it, also after a restart.
  await s.send({ type: 'save-close', nodeId: ids.w });
  await shows('hde', 'closed');
  // "Clear queue" on the window: h, interrupted, stays first; undo brings the others back.
  await rightClick(`.row[data-id="${ids.w}"]`);
  await choose('Clear queue');
  await shows('h', 'cleared');
  await s.send({ type: 'undo' });
  await shows('hde', 'undone');
  assert.deepEqual(s.errors, []);
  // (For a while after a start tree pages close again, "Open at start" being off: what waits
  // is read from the entries.)
  await s.close();
  s = await launch({ profile, extension });
  const waits = async () =>
    (await s.nodes())
      .filter((n) => n.type === 'tab' && n.chromeTabId === null)
      .filter((n) => n.queueOrder !== undefined || n.readingMark)
      .sort((x, y) => !x.readingMark - !y.readingMark || x.queueOrder - y.queueOrder)
      .map((n) => TABS.find((name) => ids[name] === n.id))
      .join('');
  const waitsFor = async (expected, what) =>
    assert.ok(
      await waitFor(async () => (await waits()) === expected),
      `${what}: ${expected}, but ${await waits()}`,
    );
  await waitsFor('hde', 'after the restart');
  await s.send({ type: 'restore', nodeId: ids.w });
  assert.ok(await waitFor(() => isOpen(ids.h), { timeout: 15000 }), 'h opened again');
  await done('h', 'd');
  await waitsFor('e', 'd open');
  await done('d', 'e');
  // The queue is empty: the order goes on after e.
  await waitsFor('', 'the queue is empty');
  await done('e', 'g');
  await s.send({ type: 'queue', nodeIds: [ids.c, ids.a], move: 'end' });
  await waitsFor('ac', 'a and c');
  await s.send({ type: 'clear-queue', nodeId: ids.w });
  await waitsFor('', 'cleared');
  assert.deepEqual(s.errors, []);
});
