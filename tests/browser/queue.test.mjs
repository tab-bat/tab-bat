/* global chrome -- code run in the extension pages and its worker */
// Tab by tab: the queue of a window set to one by one only. Tabs join it from the context menu
// and by the keys, move in it by its "Move to position …" and by dropping them on a number, also
// several selected ones and onto the number of a tab below the dragged one; the numbers show it.
// The window then opens the first, the others follow as each is done, through a restart, and
// after the last the window's order goes on.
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

test('a tab dragged onto the number of a tab below it: only it joins, also while the dragged rows fold away', async () => {
  // p with tabs below it: p1 (with p1a), p2, p3, p4; o above it, q below. The queue: p2, p3, p1a, q.
  const url = (id) => pages.url(`nest-${id}`);
  const tab = (id) => ({ id, title: `Tab ${id}`, url: url(id) });
  const backup = backupOf([
    { id: 'n', name: 'Nested', locked: true, nextOnClose: 'order', tabs: ['o', 'p', 'q'].map(tab) },
  ]);
  const BELOW = { p1: 'p', p2: 'p', p3: 'p', p4: 'p', p1a: 'p1' };
  for (const [id, parentId] of Object.entries(BELOW)) {
    backup.nodes.push({
      ...tab(id),
      type: 'tab',
      children: [],
      parentId,
      chromeTabId: null,
      pinned: false,
      active: false,
    });
    backup.nodes.find((one) => one.id === parentId).children.push(id);
  }
  await s.send({ type: 'import', target: 'keep', data: backup });
  assert.ok(await waitFor(async () => (await s.nodes()).some((one) => one.url === url('p1a'))));
  const nodes = await s.nodes();
  const nest = { n: nodes.find((one) => one.name === 'Nested').id };
  for (const id of ['o', 'p', 'q', ...Object.keys(BELOW)]) {
    nest[id] = nodes.find((one) => one.url === url(id)).id;
  }
  const names = Object.fromEntries(Object.entries(nest).map(([name, id]) => [id, name]));
  const queue = async () =>
    (await s.nodes())
      .filter((one) => names[one.id] && one.queueOrder !== undefined)
      .sort((x, y) => x.queueOrder - y.queueOrder)
      .map((one) => names[one.id])
      .join(' ');
  const queues = async (expected, what) =>
    assert.ok(
      await waitFor(async () => (await queue()) === expected),
      `${what}: ${expected}, but ${await queue()}`,
    );
  const children = async () =>
    Object.fromEntries(
      (await s.nodes()).filter((one) => names[one.id]).map((one) => [names[one.id], one.children]),
    );
  for (const id of ['p2', 'p3', 'p1a', 'q']) {
    await s.send({ type: 'queue', nodeIds: [nest[id]], move: 'end' });
  }
  await queues('p2 p3 p1a q', 'at first');
  const before = await children();

  const ALL = 'n o p p1 p1a p2 p3 p4 q';
  const FOLDED = 'n o p p1 p1a p2 p3 q';
  /** The rows of the window as drawn, without those folded away. */
  const drawn = () =>
    tree.evaluate(
      (of) =>
        [...document.querySelectorAll('.row[data-id]')]
          .filter((one) => of[one.dataset.id] && !one.closest('li.folded'))
          .map((one) => of[one.dataset.id])
          .join(' '),
      names,
    );
  const draws = async (expected, what) =>
    assert.ok(
      await waitFor(async () => (await drawn()) === expected),
      `${what}: ${expected}, but ${await drawn()}`,
    );
  const open = async (labs) => {
    await s.setStorage({ labs });
    tree = await s.browser.newPage();
    tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
    await tree.setViewport({ width: 900, height: 700 });
    await tree.goto(`${s.base}/tree.html`);
    await tree.waitForSelector(`.row[data-id="${nest.q}"]`);
  };
  /** The middle of something in a row, and the row's top. */
  const box = (id, selector) =>
    tree.$eval(
      `.row[data-id="${nest[id]}"]`,
      (one, inside) => {
        const rect = one.querySelector(inside).getBoundingClientRect();
        return {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
          top: one.getBoundingClientRect().top,
        };
      },
      selector,
    );
  const NUMBER = '[data-queue-place]';

  for (const labs of [{}, { dropFold: true, dropLabel: true, dropGap: true }]) {
    const what = JSON.stringify(labs);
    await open(labs);
    await syntheticDrag(tree);
    const start = async () => {
      await tree.evaluate((id) => window.__drag.start(id), nest.p);
      await draws(labs.dropFold ? FOLDED : ALL, what);
    };
    const over = ({ x, y }) => tree.evaluate((...at) => void window.__drag.overPoint(...at), x, y);
    const dropAt = ({ x, y }) => tree.evaluate((...at) => window.__drag.dropPoint(...at), x, y);
    const label = () =>
      tree.evaluate(() => document.querySelector('[data-drop-label]')?.textContent.trim());

    // The row is dimmed, the number that takes the drop is not.
    await start();
    const look = await tree.$eval(`.row[data-id="${nest.p3}"]`, (one) => {
      const look = (element) => {
        const { opacity, filter } = getComputedStyle(element);
        return `${opacity} ${filter}`;
      };
      return {
        row: look(one),
        main: look(one.querySelector('.main')),
        number: look(one.querySelector('[data-queue-place]')),
        title: getComputedStyle(one.querySelector('.title')).filter,
      };
    });
    assert.deepEqual(
      look,
      { row: '1 none', main: '1 none', number: '1 none', title: 'opacity(0.5)' },
      what,
    );

    // Beside the number nothing lands, and nothing is said or marked.
    const beside = await box('p3', '.title');
    await over(beside);
    // A fixed wait: nothing appears.
    await sleep(100);
    assert.equal(await label(), undefined, what);
    assert.equal(await tree.$('.drop-before, .drop-after, .drop-inside'), null, what);
    await dropAt(beside);
    // A fixed wait: nothing is changed.
    await sleep(300);
    assert.deepEqual(await children(), before, `${what}: beside the number`);
    assert.equal(await queue(), 'p2 p3 p1a q', `${what}: beside the number`);

    // On the number of p3: p gets its place, the others move back by one, the tree stays.
    await start();
    const number = await box('p3', NUMBER);
    await over(number);
    const said = () =>
      tree.$eval(`.row[data-id="${nest.p3}"] [data-queue-place]`, (one) => one.textContent.trim());
    assert.ok(await waitFor(async () => (await said()) === 'Queue at place 2'), what);
    assert.equal(await label(), labs.dropLabel ? 'Queue at place 2' : undefined);
    await dropAt(number);
    await queues('p2 p p3 p1a q', what);
    assert.deepEqual(await children(), before, `${what}: the tree stays`);
    await draws(ALL, 'all rows are back');
    await s.send({ type: 'undo' });
    await queues('p2 p3 p1a q', `${what}: undone`);
    await tree.close();
  }

  // With the mouse: the dragged row stays under the pointer while the others fold, and no row
  // moves on the way to the number, with the preview and the block of the experiments.
  await open({ dropFold: true, dropPlaces: 'preview', dropBlock: 'barTint' });
  await tree.bringToFront();
  assert.ok(await waitFor(() => tree.evaluate(() => document.hasFocus())));
  const from = await box('p', '.title');
  await tree.mouse.move(from.x, from.y);
  await tree.mouse.down();
  await tree.mouse.move(from.x, from.y + 4, { steps: 4 });
  await draws(FOLDED, 'with the mouse');
  assert.equal((await box('p', '.title')).top, from.top, 'the dragged row stays where it was');
  const tops = async () => {
    const boxes = await Promise.all(['p', 'p1a', 'p3'].map((id) => box(id, '.title')));
    return boxes.map(({ top }) => top);
  };
  /** Moves the pointer there over everything in between, and stays. */
  let at = from;
  const glide = async (to) => {
    for (let i = 1; i <= 16; i++) {
      const part = Math.min(1, i / 12);
      const y = at.y + (to.y - at.y) * part + (i % 2) * 0.5;
      await tree.mouse.move(at.x + (to.x - at.x) * part, y);
      await sleep(30);
    }
    at = to;
  };
  // Over o, where the preview makes room above the dragged row; then down to the number of p3.
  await glide(await box('o', '.title'));
  assert.ok(await waitFor(() => tree.$('[data-drop-ghost]:not(.empty)')), 'the preview');
  const held = await tops();
  assert.ok(held[0] > from.top, 'the preview is above');
  await glide(await box('p3', NUMBER));
  assert.ok(await waitFor(() => tree.$('.aimed')), 'over the number');
  assert.equal(await tree.$('[data-drop-ghost]:not(.empty)'), null, 'no preview of another place');
  assert.deepEqual(await tops(), held, 'no row moved');
  assert.ok(
    await waitFor(async () => (await tree.$('li.in-block')) === null),
    'no block of another place',
  );
  await tree.mouse.up();
  await queues('p2 p p3 p1a q', 'with the mouse');
  assert.deepEqual(await children(), before, 'with the mouse: the tree stays');
  await tree.close();

  await s.setStorage({ labs: {} });
  await s.send({ type: 'delete', nodeId: nest.n, withChildren: true });
  assert.ok(await waitFor(async () => (await node(nest.n)) === undefined));
  assert.deepEqual(s.errors, []);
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
