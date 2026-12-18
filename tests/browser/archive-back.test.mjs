/* global chrome -- code run in the extension pages and its worker */
// Windows taken back from the archive and dragged into and out of it: the icon on the row and
// the entry of the context menu, closed as they were and still in the list after opening and
// closing; dragged out, where they were dropped; an open window dragged in, which
// closes, and one undo that opens it again (with a real mouse); Ctrl+X by keyboard, both ways; the experiments
// for dragging together, with the mark and the label at the top of the archive; "Keep in the
// list" on an unnamed window, with its mark, and switched off again. Firefox:
// firefox-archive-back.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  descendants,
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
/** The ids the import gave the windows, by the name of their first tab. */
const ID = {};

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.control();
  const windows = ['one', 'two', 'old', 'new', 'newest'];
  const backup = backupOf(
    windows.map((id) => ({
      id,
      tabs: ['a', 'b'].map((n) => ({
        id: `${id}-${n}`,
        url: pages.url(`${id}-${n}`),
        title: `${id}-${n}`,
      })),
    })),
  );
  for (const [i, id] of ['old', 'new', 'newest'].entries()) {
    backup.nodes.find((n) => n.id === id).archivedAt = 1000 + i;
  }
  await s.send({ type: 'import', data: backup });
  await waitFor(async () => (await s.nodes()).some((n) => n.title === 'newest-b'));
  for (const node of await s.nodes()) {
    const name = windows.find((id) => node.title === `${id}-a`);
    if (name) ID[name] = node.parentId;
  }
  await s.setStorage({ language: 'en' });
  tree = await openTree();
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** A tree view with these experiments and the archive open. */
async function openTree(labs = {}) {
  await s.setStorage({ labs });
  const page = await s.browser.newPage();
  page.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await page.setViewport({ width: 500, height: 900 });
  await page.goto(`${s.base}/tree.html`);
  await page.waitForSelector('.tree .row');
  if ((await page.$eval('[data-archive-head] button', (b) => b.ariaExpanded)) === 'false') {
    await page.click('[data-archive-head] button');
  }
  await page.waitForSelector(row('old'));
  await page.bringToFront();
  await syntheticDrag(page);
  return page;
}

const row = (name) => `.row[data-id="${ID[name]}"]`;
const node = async (name) => (await s.nodes()).find((n) => n.id === ID[name]);
const archived = async (name) => Boolean((await node(name)).archivedAt);
const until = async (check) => assert.ok(await waitFor(check), String(check));
const order = async () => {
  const nodes = await s.nodes();
  const top = nodes.find((n) => n.type === 'root').children;
  return Object.keys(ID)
    .filter((name) => !nodes.find((n) => n.id === ID[name]).archivedAt)
    .sort((a, b) => top.indexOf(ID[a]) - top.indexOf(ID[b]));
};
const says = (text) =>
  tree.waitForFunction(
    (wanted) =>
      [...document.querySelectorAll('[role="status"]')].some((region) =>
        region.textContent.includes(wanted),
      ),
    { timeout: 10000 },
    text,
  );
const focused = () => tree.evaluate(() => document.activeElement?.closest('.row')?.dataset.id);
const undo = async (check) => {
  await s.send({ type: 'undo' });
  await until(check);
};

test('the icon takes a window back, closed; it stays when it is opened and closed', async () => {
  await tree.hover(`${row('new')} .main`);
  await tree.click(`${row('new')} [aria-label="Move back to the list"]`);
  await until(async () => !(await archived('new')));
  assert.equal((await node('new')).chromeWindowId, null, 'not opened');
  assert.deepEqual(await order(), ['one', 'two', 'new']);
  await says('Window moved back to the list.');
  await until(async () => (await focused()) === ID.old);

  await s.send({ type: 'restore', nodeId: ID.new });
  const windowId = await waitFor(async () => {
    const tabs = descendants(await s.nodes(), ID.new).filter((n) => n.type === 'tab');
    return tabs.every((n) => n.chromeTabId !== null) && (await node('new')).chromeWindowId;
  });
  assert.ok(windowId);
  await s.run((id) => chrome.windows.remove(id), windowId);
  await until(async () => (await node('new')).chromeWindowId === null);
  assert.equal(await archived('new'), false, 'closed, it stays in the list');
  await s.send({ type: 'move-to-archive', nodeIds: [ID.new] });
  await until(() => archived('new'));
  await tree.waitForSelector(`.archive ${row('new')}`);
});

test('the context menu takes several back as one step', async () => {
  for (const name of ['old', 'newest']) {
    await tree.keyboard.down('Control');
    await tree.click(`${row(name)} .main`);
    await tree.keyboard.up('Control');
  }
  await tree.click(`${row('old')} .main`, { button: 'right' });
  await tree.waitForSelector('.context-menu');
  await tree.evaluate(() =>
    [...document.querySelectorAll('.context-menu [role="menuitem"]')]
      .find((item) => item.querySelector('.label')?.textContent.trim() === 'Move back to the list')
      .click(),
  );
  await until(async () => !(await archived('old')) && !(await archived('newest')));
  assert.equal(await archived('new'), true);
  await says('2 windows moved back to the list.');
  await undo(async () => (await archived('old')) && (await archived('newest')));
});

test('dragged out, a window is in the list where it was dropped', async () => {
  await tree.evaluate(
    (from, to) => {
      window.__drag.start(from);
      window.__drag.drop(to, 0.05);
    },
    ID.old,
    ID.two,
  );
  await until(async () => !(await archived('old')));
  assert.deepEqual(await order(), ['one', 'old', 'two']);
  await undo(() => archived('old'));
});

test('an open window dragged in closes; undo opens it again', async () => {
  await s.send({ type: 'restore', nodeId: ID.one });
  const isOpen = async () => {
    const tabs = descendants(await s.nodes(), ID.one).filter((n) => n.type === 'tab');
    return tabs.length === 2 && tabs.every((n) => n.chromeTabId !== null);
  };
  await until(isOpen);
  await tree.bringToFront();
  await until(() => tree.evaluate(() => document.hasFocus()));
  // As a hand does it: the archive is marked, no longer over the list, and takes the drop.
  const at = async (name) => {
    const box = await (await tree.$(`${row(name)} .main`)).boundingBox();
    return [box.x + 40, box.y + box.height / 2];
  };
  const marked = () => tree.evaluate(() => Boolean(document.querySelector('.header.drop')));
  const [x, y] = await at('one');
  await tree.mouse.move(x, y);
  await tree.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await tree.mouse.move(x, y + 4 * i);
    await sleep(30);
  }
  for (const [name, wanted] of [
    ['old', true],
    ['two', false],
    ['old', true],
  ]) {
    const [toX, toY] = await at(name);
    await tree.mouse.move(toX, toY, { steps: 5 });
    for (let i = 0; i < 10; i++) {
      await tree.mouse.move(toX, toY + (i % 2));
      await sleep(50);
    }
    await until(async () => (await marked()) === wanted);
  }
  await tree.mouse.up();
  await until(() => archived('one'));
  assert.equal((await node('one')).chromeWindowId, null);
  await says('Window moved to the archive.');
  await until(() =>
    tree.$eval('.archive .tree .row', (r) => r.dataset.id).then((id) => id === ID.one),
  );
  await undo(async () => !(await archived('one')) && (await isOpen()));
  await s.send({ type: 'save-close', nodeId: ID.one });
  await until(async () => (await node('one')).chromeWindowId === null);
});

test('with Ctrl+X by keyboard, in and out; onto the heading while it is collapsed', async () => {
  await tree.bringToFront();
  const cut = async (name) => {
    await tree.click(`${row(name)} .main`);
    await tree.keyboard.down('Control');
    await tree.keyboard.press('x');
    await tree.keyboard.up('Control');
  };
  const down = async (name) => {
    for (let i = 0; i < 20 && (await focused()) !== ID[name]; i++) {
      await tree.keyboard.press('ArrowDown');
    }
    assert.equal(await focused(), ID[name]);
  };
  await cut('two');
  await down('old');
  await tree.keyboard.press('Enter');
  await until(() => archived('two'));
  await undo(async () => !(await archived('two')));

  await cut('old');
  // Up into the list, to a window there.
  for (let i = 0; i < 20 && (await focused()) !== ID.two; i++) await tree.keyboard.press('ArrowUp');
  await tree.keyboard.press('Enter');
  await until(async () => !(await archived('old')));
  assert.deepEqual(await order(), ['one', 'two', 'old']);
  await undo(() => archived('old'));

  await tree.click('[data-archive-head] button');
  await cut('two');
  await tree.focus('[data-archive-head] button');
  await tree.keyboard.press('Enter');
  await until(() => archived('two'));
  assert.equal(
    await tree.$eval('[data-archive-head] button', (b) => b.ariaExpanded),
    'false',
    'the heading took the window and did not unfold',
  );
  await undo(async () => !(await archived('two')));
});

test('“Keep in the list” on an unnamed window: its mark, closing keeps it, off again, undo', async () => {
  await tree.bringToFront();
  await tree.click(`${row('one')} .main`);
  const kept = async () => Boolean((await node('two')).keepInList);
  const mark = `${row('two')} [role="img"][aria-label^="Kept in the list"]`;
  /** The labels of the context menu of a row; with `pick`, clicks that entry. */
  const menu = async (name, pick) => {
    await tree.click(`${row(name)} .main`, { button: 'right' });
    await tree.waitForSelector('.context-menu');
    const labels = await tree.$$eval('.context-menu [role="menuitem"] .label', (all) =>
      all.map((l) => l.textContent.trim()),
    );
    if (pick === undefined) await tree.keyboard.press('Escape');
    else {
      await tree.evaluate(
        (wanted) =>
          [...document.querySelectorAll('.context-menu [role="menuitem"]')]
            .find((item) => item.querySelector('.label')?.textContent.trim() === wanted)
            .click(),
        pick,
      );
    }
    await tree.waitForSelector('.context-menu', { hidden: true });
    return labels;
  };
  const labels = await menu('two', 'Keep in the list');
  assert.ok(!labels.includes('Don’t keep in the list'));
  await until(kept);
  await tree.waitForSelector(mark);

  await s.send({ type: 'restore', nodeId: ID.two });
  const windowId = await waitFor(async () => {
    const tabs = descendants(await s.nodes(), ID.two).filter((n) => n.type === 'tab');
    return tabs.every((n) => n.chromeTabId !== null) && (await node('two')).chromeWindowId;
  });
  assert.ok(windowId);
  await s.run((id) => chrome.windows.remove(id), windowId);
  await until(async () => (await node('two')).chromeWindowId === null);
  assert.equal(await archived('two'), false, 'closed, it stays in the list');
  assert.equal(await kept(), true);

  assert.ok(!(await menu('two')).includes('Keep in the list'));
  await menu('two', 'Don’t keep in the list');
  await until(async () => !(await kept()));
  await tree.waitForSelector(mark, { hidden: true });
  await undo(kept);
  await tree.waitForSelector(mark);
  await s.send({ type: 'set-keep-in-list', nodeIds: [ID.two], on: false });
  await until(async () => !(await kept()));
});

test('the experiments together: mark, label and gray-out at the archive', async () => {
  await tree.close();
  tree = await openTree({
    dropPlaces: 'preview',
    dropGap: true,
    dropLabel: true,
    dropSteady: true,
    dropLevel: true,
    dropGreyed: true,
    dropBlock: 'tint',
    dropFold: true,
    dropChip: true,
  });
  const label = () =>
    tree.$eval('[data-drop-label]', (l) => l.textContent.trim()).catch(() => undefined);
  const gray = (selector) => tree.$eval(selector, (e) => getComputedStyle(e).opacity !== '1');
  await tree.evaluate((id) => window.__drag.start(id), ID.two);
  // The dragged rows fold away just after the start, and the place is then found anew by the
  // next "dragover" (a real drag sends them on and on): over the archive only after that.
  await until(() => tree.$(`li.folded:has(> ${row('two')})`).then(Boolean));
  await tree.evaluate((id) => window.__drag.over(id, 0.9), ID.old);
  await until(async () => (await label()) === 'To the top of the archive');
  assert.equal(await gray('[data-archive-head]'), false, 'the heading takes a window');
  const first = await tree.evaluate(() => {
    const list = document.querySelector('.archive .tree');
    return (
      list.querySelector('li:not(.gap)').matches('.drop-ghost, [data-drop-ghost]') ||
      list.innerHTML.slice(0, 300)
    );
  });
  assert.equal(first, true, 'the preview stands at the top');
  await tree.evaluate((id) => window.__drag.over(id, 0.05), ID.one);
  await until(async () => /^(Before|After) /.test(await label()));
  await tree.evaluate(() => window.__drag.overElement('[data-archive-head]'));
  await until(async () => (await label()) === 'To the top of the archive');
  await tree.evaluate(() => window.__drag.end());

  // A window of the archive: nowhere there.
  await tree.evaluate((id) => window.__drag.start(id), ID.old);
  await tree.evaluate((id) => window.__drag.over(id, 0.1), ID.new);
  await until(async () => (await label()) === 'Not into the archive');
  assert.equal(await gray('[data-archive-head]'), true);
  await tree.evaluate((id) => window.__drag.over(id, 0.05), ID.one);
  await until(async () => /^(Before|After) /.test(await label()));
  await tree.evaluate((id) => window.__drag.drop(id, 0.05), ID.one);
  await until(async () => !(await archived('old')));
  assert.deepEqual(await order(), ['old', 'one', 'two']);
  await undo(() => archived('old'));
  assert.deepEqual(s.errors, []);
});
