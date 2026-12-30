/* global chrome -- code run in the extension pages and its worker */
// The popup in a window worked tab by tab, opened for real in Chrome: it names the tab that opens
// next, "Close and keep, open the next" opens that one and closes and keeps the current one in the
// same window, "Open the next, leave this one open" opens it beside, both by mouse and keys, and
// one undo takes each back (the next tab stays open after the first); on a pinned tab the first is gray. A page that asks before it is left
// stays open in the browser while its entry is saved. Nothing sticks out with large text.
// covers: src/entrypoints/quicklist/NextTab.svelte, src/lib/tree/step-on.ts
// covers: src/lib/background/browser-actions/closing.ts, src/lib/background/browser-actions/undo.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  openPopup,
  pageServer,
  popupGone,
  removeTempDirs,
  settled,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
const NAMES = ['one', 'two', 'three', 'four'];
/** The entries by the name of their page, and the window. */
const ids = {};

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.setStorage({ language: 'en' });
  const tabs = NAMES.map((name) => ({ id: name, url: pages.url(name), title: name }));
  const data = backupOf([{ id: 'read', name: 'Reading', tabs }]);
  await s.send({ type: 'import', target: 'keep', data });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Reading'));
  const nodes = await s.nodes();
  ids.window = nodes.find((n) => n.name === 'Reading').id;
  for (const name of NAMES) ids[name] = nodes.find((n) => n.url === pages.url(name)).id;
  await s.send({ type: 'set-next-on-close', nodeId: ids.window, mode: 'order' });
  await s.send({ type: 'restore', nodeId: ids.one });
  assert.ok(await open('one'));
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const node = async (id) => (await s.nodes()).find((n) => n.id === id);
/** Waits until exactly these tabs are open, in the tree and in the browser's window. */
const open = (...names) =>
  waitFor(async () => {
    const nodes = await s.nodes();
    const windowId = nodes.find((n) => n.id === ids.window).chromeWindowId;
    if (windowId === null) return false;
    const inTree = NAMES.filter((n) => nodes.find((x) => x.id === ids[n]).chromeTabId !== null);
    const tabs = await s.run((id) => chrome.tabs.query({ windowId: id }), windowId);
    const urls = tabs.map((x) => x.url || x.pendingUrl).sort();
    const wanted = names.map((n) => pages.url(n)).sort();
    return inTree.join() === names.join() && urls.join() === wanted.join();
  });
const active = async () => {
  const { chromeWindowId } = await node(ids.window);
  const [tab] = await s.run(
    (windowId) => chrome.tabs.query({ windowId, active: true }),
    chromeWindowId,
  );
  return tab.url;
};
const marked = async () => (await s.nodes()).filter((n) => n.readingMark).map((n) => n.title);
const popup = async () => {
  assert.deepEqual(await settled(s, 15000), []);
  const page = await openPopup(s, (await node(ids.window)).chromeWindowId);
  await page.waitForSelector('.step-on');
  return page;
};
const lead = (page) => page.$eval('.step-on p', (p) => p.textContent.replace(/\s+/g, ' ').trim());
const KEEP = '.step-on button:nth-of-type(1)';
const STAY = '.step-on button:nth-of-type(2)';

test('going on tab by tab from the popup', { timeout: 180000 }, async (t) => {
  const first = (await node(ids.window)).chromeWindowId;

  await t.test('close and keep: the tab named opens in the same window', async () => {
    const page = await popup();
    assert.equal(await lead(page), 'Tab by tab, next: two');
    // The click takes the popup along.
    await page.click(KEEP).catch(() => undefined);
    assert.ok(await popupGone(s));
    assert.ok(await open('two'));
    assert.equal(await active(), pages.url('two'));
    assert.deepEqual(await marked(), ['two']);
    assert.equal((await node(ids.window)).chromeWindowId, first, 'the window never closed');
  });

  await t.test('one undo brings the first back beside the next, in the same window', async () => {
    await s.send({ type: 'undo' });
    assert.ok(await open('one', 'two'));
    assert.equal(await active(), pages.url('one'));
    assert.deepEqual(await marked(), ['one']);
    assert.equal((await node(ids.window)).chromeWindowId, first);
    await s.send({ type: 'redo' });
    assert.ok(await open('two'));
    assert.deepEqual(await marked(), ['two']);
    assert.equal((await node(ids.window)).chromeWindowId, first);
  });

  await t.test('the next beside this one, with the keys; the queue comes first', async () => {
    await s.send({ type: 'queue', nodeIds: [ids.four], move: 'next' });
    const page = await popup();
    assert.equal(await lead(page), 'Tab by tab, next: four');
    // Back from the search: "This tab", then the second button.
    await page.keyboard.down('Shift');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.up('Shift');
    assert.equal(
      await page.evaluate(() => document.activeElement.textContent.trim()),
      'Open the next, leave this one open',
    );
    await page.keyboard.press('Enter').catch(() => undefined);
    assert.ok(await popupGone(s));
    assert.ok(await open('two', 'four'));
    assert.equal(await active(), pages.url('four'));
    assert.deepEqual(await marked(), ['four']);
    await s.send({ type: 'undo' });
    assert.ok(await open('two'));
    assert.equal(await active(), pages.url('two'));
    assert.deepEqual(await marked(), ['two']);
    await s.send({ type: 'clear-queue', nodeId: ids.window });
  });

  await t.test('Labs, the mark follows the active tab: the same', async () => {
    await s.setStorage({ labs: { markFollowsFront: true } });
    await s.send({ type: 'step-on', nodeId: ids.two, close: true, next: ids.three });
    assert.ok(await open('three'));
    // Longer than the mark waits before it follows a tab in front.
    await sleep(2500);
    assert.deepEqual(await marked(), ['three']);
    await s.send({ type: 'undo' });
    assert.ok(await open('two', 'three'));
    await sleep(2500);
    assert.deepEqual(await marked(), ['two']);
    await s.setStorage({ labs: {} });
    await s.send({ type: 'save-close', nodeId: ids.three });
    assert.ok(await open('two'));
  });

  await t.test('a pinned tab stays: only the second button works', async () => {
    const { chromeTabId } = await node(ids.two);
    await s.run((id) => chrome.tabs.update(id, { pinned: true }), chromeTabId);
    assert.ok(await waitFor(async () => (await node(ids.two)).pinned));
    const page = await popup();
    const gray = (selector) => page.$eval(selector, (b) => b.ariaDisabled);
    assert.deepEqual([await gray(KEEP), await gray(STAY)], ['true', 'false']);
    assert.match(await page.$eval(KEEP, (b) => b.textContent), /Pinned tabs stay open/);
    await page.click(KEEP);
    assert.ok(await open('two'), 'nothing happened');
    await page.close();
    await s.run((id) => chrome.tabs.update(id, { pinned: false }), chromeTabId);
    assert.ok(await waitFor(async () => !(await node(ids.two)).pinned));
  });

  await t.test('with large text nothing sticks out', async () => {
    const page = await popup();
    for (const size of [100, 200, 300]) {
      const out = await page.evaluate((percent) => {
        document.documentElement.style.fontSize = `${percent}%`;
        const popup = document.querySelector('.popup').getBoundingClientRect();
        return [...document.querySelectorAll('.step-on *')]
          .filter((e) => e.getBoundingClientRect().right > popup.right + 1)
          .map((e) => e.outerHTML.slice(0, 80));
      }, size);
      assert.deepEqual(out, [], `at ${size} %`);
    }
    await page.close();
  });

  await t.test(
    'a page that asks before it is left: the next is open, nothing is lost',
    async () => {
      const page = await waitFor(async () =>
        (await s.browser.pages()).find((p) => p.url() === pages.url('two')),
      );
      await page.evaluate(() => {
        window.addEventListener('beforeunload', (event) => event.preventDefault());
      });
      // A page may ask only once the user did something in it.
      await page.bringToFront();
      await page.mouse.click(5, 5);
      const asked = new Promise((resolve) => page.once('dialog', resolve));
      const { chromeTabId } = await node(ids.two);
      await s.send({ type: 'step-on', nodeId: ids.two, close: true, next: ids.three });
      const dialog = await asked;
      assert.ok(await waitFor(async () => (await node(ids.three)).chromeTabId !== null));
      await dialog.dismiss();
      const still = await s.run((id) => chrome.tabs.get(id).then((x) => x.url), chromeTabId);
      assert.equal(still, pages.url('two'), 'the user stayed: the tab is open');
      assert.deepEqual(await settled(s, 15000), [], 'and the tree has it');
      assert.ok(await node(ids.two), 'its entry is there');
      assert.ok(await waitFor(async () => (await marked()).join() === 'three'));
      assert.equal((await node(ids.four)).chromeTabId, null, 'nothing more opened');
    },
  );

  assert.deepEqual(s.errors, []);
});
