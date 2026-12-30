/* global chrome -- code run in the extension pages and its worker */
// A tab that is in the target window already, for real in Chrome: the popup asks before the move,
// names the one there and starts on "Cancel"; "Close this tab, keep the one there" closes only
// this one and leaves the target closed, and one undo opens it again; "Move anyway" moves it. In
// the tree the move is done, and a notice offers to keep only the older one, with undo; a page
// that asks before it is left stays. Nothing sticks out with large text.
// covers: src/lib/background/older-one.ts, src/lib/tree/already-there.ts
// covers: src/entrypoints/tree/link-ask.ts, src/lib/ui/AskDialog.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  openPopup,
  pageServer,
  pickInPopup,
  popupGone,
  removeTempDirs,
  settled,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
const ids = {};

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.setStorage({ language: 'en' });
  const tab = (id, page) => ({ id, url: pages.url(page), title: id });
  const data = backupOf([
    { id: 'here', name: 'Here', tabs: [tab('algarve', 'algarve'), tab('stay', 'stay')] },
    {
      id: 'reading',
      name: 'Reading',
      tabs: [tab('first', 'first'), tab('there', 'algarve'), tab('last', 'last')],
    },
  ]);
  await s.send({ type: 'import', target: 'keep', data });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Reading'));
  const nodes = await s.nodes();
  for (const name of ['Here', 'Reading']) ids[name] = nodes.find((n) => n.name === name).id;
  for (const name of ['algarve', 'stay', 'first', 'there', 'last']) {
    ids[name] = nodes.find((n) => n.title === name).id;
  }
  await s.send({ type: 'restore', nodeId: ids.Here });
  assert.ok(await waitFor(async () => (await openIn('Here'))?.length === 2));
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const node = async (id) => (await s.nodes()).find((n) => n.id === id);
/** The web pages open in a window of the tree (not Tab-Bat's own); undefined while it is closed. */
async function openIn(name) {
  const { chromeWindowId } = await node(ids[name]);
  if (chromeWindowId === null) return undefined;
  // ignore: a window that is closing right now.
  const tabs = await s
    .run((windowId) => chrome.tabs.query({ windowId }), chromeWindowId)
    .catch(() => []);
  return tabs
    .map((x) => x.url || x.pendingUrl)
    .filter((url) => url.startsWith('http'))
    .map((url) => new URL(url).pathname.slice(1))
    .sort();
}
const isOpen = (name, ...wanted) =>
  waitFor(async () => (await openIn(name))?.join() === wanted.sort().join());
const inTree = async (name) => (await node(ids[name])).children;
/** The popup on the tab "algarve", with its question about "Reading". */
async function asked() {
  assert.deepEqual(await settled(s, 15000), []);
  const { chromeTabId } = await node(ids.algarve);
  await s.run((id) => chrome.tabs.update(id, { active: true }), chromeTabId);
  await waitFor(async () => (await node(ids.algarve)).active);
  const popup = await openPopup(s, (await node(ids.Here)).chromeWindowId);
  await pickInPopup(popup, 'move', 'Reading');
  await popup.waitForSelector('dialog[open]');
  return popup;
}
const choose = (page, scope, name) =>
  page.evaluate(
    (q, wanted) =>
      [...document.querySelectorAll(`${q} button`)]
        .find((button) => button.textContent.trim() === wanted)
        .click(),
    scope,
    name,
  );
/** The tree in a tab, after "Move ›" took "algarve" to "Reading". */
async function movedInTree() {
  const tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.goto(`${s.base}/tree.html`);
  const row = await tree.waitForSelector(`.row[data-id="${ids.algarve}"] .main`);
  await row.click({ button: 'right' });
  for (const label of ['Move ›', 'Find a target …']) {
    const entry = (wanted) =>
      [...document.querySelectorAll('.context-menu [role="menuitem"]')].find(
        (one) => one.querySelector('.label')?.textContent.trim() === wanted,
      );
    await tree.waitForFunction(entry, {}, label);
    await (await tree.evaluateHandle(entry, label)).evaluate((one) => one.click());
  }
  await (await tree.waitForSelector('.quick-overlay input')).type('Reading');
  await tree.waitForFunction(() =>
    [...document.querySelectorAll('.quick-overlay [role="option"]')].some((option) =>
      option.textContent.includes('Reading'),
    ),
  );
  await tree.keyboard.press('Enter');
  await tree.waitForFunction(() =>
    [...document.querySelectorAll('.notice button')].some((one) =>
      one.textContent.includes('Keep only the older one'),
    ),
  );
  return tree;
}
const noticeIn = (tree) =>
  tree.evaluate(() => document.querySelector('.notice')?.innerText.trim() ?? '');
const OLDER = 'Close this tab, keep the one there';

test('a tab that is in the target already', { timeout: 180000 }, async (t) => {
  await t.test('the popup asks, on Cancel, and nothing sticks out', async () => {
    const popup = await asked();
    const dialog = await popup.$eval('dialog[open]', (d) => d.innerText);
    assert.match(dialog, /Already in “Reading”/);
    assert.match(dialog, /is saved there, as number 2 of 3\./);
    const focused = await popup.evaluate(() => document.activeElement.textContent.trim());
    assert.equal(focused, 'Cancel');
    for (const size of ['100%', '200%', '300%']) {
      const out = await popup.evaluate((percent) => {
        document.documentElement.style.fontSize = percent;
        const dialog = document.querySelector('dialog[open]');
        const box = dialog.getBoundingClientRect();
        if (dialog.scrollWidth > dialog.clientWidth) return ['scrolls sideways'];
        // At the usual size it needs no scrolling, also with few targets in the popup.
        if (percent === '100%' && dialog.scrollHeight > dialog.clientHeight) return ['scrolls'];
        return [...document.querySelectorAll('dialog[open] :is(h2, p, button)')]
          .filter((e) => {
            const { left, right } = e.getBoundingClientRect();
            return left < box.left - 1 || right > box.right + 1 || right > innerWidth + 1;
          })
          .map((e) => e.textContent.trim());
      }, size);
      assert.deepEqual(out, [], `inside at ${size}`);
    }
    await popup.keyboard.press('Escape');
    await popup.waitForFunction(() => !document.querySelector('dialog[open]'));
    await popup.close().catch(() => undefined); // ignore: it may be closing already.
    assert.equal((await inTree('Reading')).length, 3, 'nothing moved');
    assert.ok(await isOpen('Here', 'algarve', 'stay'));
  });

  await t.test('keep the one there: only this one closes; one undo opens it again', async () => {
    const popup = await asked();
    await choose(popup, 'dialog[open]', OLDER);
    assert.ok(await popupGone(s));
    assert.ok(await isOpen('Here', 'stay'));
    assert.equal(await node(ids.algarve), undefined);
    assert.equal(await openIn('Reading'), undefined, 'the target stays closed');
    assert.deepEqual(await inTree('Reading'), [ids.first, ids.there, ids.last]);
    await s.send({ type: 'undo' });
    assert.ok(await isOpen('Here', 'algarve', 'stay'));
    assert.ok(await node(ids.algarve));
  });

  await t.test('the last tab of its window: its window closes with it; one undo', async () => {
    await s.send({ type: 'save-close', nodeId: ids.stay });
    assert.ok(await isOpen('Here', 'algarve'));
    const popup = await asked();
    await choose(popup, 'dialog[open]', OLDER);
    assert.ok(await waitFor(async () => (await openIn('Here')) === undefined));
    assert.ok(await waitFor(async () => (await node(ids.algarve)) === undefined));
    // Nothing is to follow: past the time after which a window that closed is a step of its own.
    await new Promise((resolve) => setTimeout(resolve, 3000));
    assert.deepEqual(await settled(s, 15000), []);
    await s.send({ type: 'undo' });
    assert.ok(await isOpen('Here', 'algarve'), 'one undo opens it again');
    await s.send({ type: 'restore', nodeId: ids.stay });
    assert.ok(await isOpen('Here', 'algarve', 'stay'));
  });

  await t.test('in the tree: moved, then said; keep only the older one, then undo', async () => {
    const tree = await movedInTree();
    assert.match(await noticeIn(tree), /^“.+” is now twice in “Reading”\./);
    assert.ok(await isOpen('Reading', 'algarve'), 'moved, its window opened');
    for (const size of ['100%', '200%', '300%']) {
      const out = await tree.evaluate((percent) => {
        document.documentElement.style.fontSize = percent;
        return [...document.querySelectorAll('.notice, .notice *')].filter((e) => {
          const { left, right } = e.getBoundingClientRect();
          return left < -1 || right > innerWidth + 1;
        }).length;
      }, size);
      assert.equal(out, 0, `inside at ${size}`);
    }
    await choose(tree, '.notice', 'Keep only the older one');
    assert.ok(await waitFor(async () => (await node(ids.algarve)) === undefined));
    assert.ok(await waitFor(async () => (await openIn('Reading')) === undefined), 'closed again');
    assert.deepEqual(await inTree('Reading'), [ids.first, ids.there, ids.last]);
    assert.equal((await node(ids.Reading)).archivedAt, undefined, 'still in the list');
    assert.ok(await isOpen('Here', 'stay'));
    await s.send({ type: 'undo' });
    assert.ok(await isOpen('Here', 'algarve', 'stay'), 'one undo takes back both');
    assert.equal((await inTree('Reading')).length, 3);
    await tree.close();
  });

  await t.test('the page asks and the user stays: both are there', async () => {
    const url = pages.url('algarve');
    const page = await waitFor(async () =>
      (await s.browser.pages()).find((one) => one.url() === url),
    );
    await page.evaluate(() =>
      addEventListener('beforeunload', (event) => {
        event.preventDefault();
        event.returnValue = 'stay?';
      }),
    );
    await page.bringToFront();
    await page.click('h1');
    const tree = await movedInTree();
    const dialog = new Promise((resolve) => page.once('dialog', resolve));
    await choose(tree, '.notice', 'Keep only the older one');
    const question = await dialog;
    await waitFor(async () => /Both tabs stay/.test(await noticeIn(tree)));
    assert.match(await noticeIn(tree), /because the page asked/);
    await question.dismiss();
    assert.ok(await isOpen('Reading', 'algarve'), 'still open');
    assert.ok(await waitFor(async () => (await node(ids.algarve))?.chromeTabId), 'and followed');
    assert.ok(await node(ids.there));
    await page.evaluate(() =>
      addEventListener('beforeunload', (event) => event.stopImmediatePropagation(), true),
    );
    page.on('dialog', (one) => void one.accept());
    await tree.close();
    await s.send({ type: 'undo' });
    assert.ok(await isOpen('Here', 'algarve', 'stay'), 'and undo moves it back');
  });

  await t.test('move anyway: it is there twice', async () => {
    const popup = await asked();
    await choose(popup, 'dialog[open]', 'Move anyway');
    assert.ok(await popupGone(s));
    assert.ok(await waitFor(async () => (await inTree('Reading')).includes(ids.algarve)));
    assert.equal((await inTree('Reading')).length, 4);
    assert.ok(await isOpen('Here', 'stay'));
  });

  assert.deepEqual(s.errors, []);
});
