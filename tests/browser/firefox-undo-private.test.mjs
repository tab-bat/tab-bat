/* global chrome -- code run in the extension pages */
// The two undo histories in Firefox: a private tab deleted and one of a normal window come
// back each from the history of the entry chosen, the history has a tab for each, nothing of
// the private window is stored, and its steps are gone with it.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { focusRow, pageServer, readable, removeTempDirs, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
let s;
let tree;
const skip = firefoxSkip();
const secret = `secret${randomBytes(6).toString('hex')}`;
const plain = `normal${randomBytes(6).toString('hex')}`;

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
  await s.setStorage({ language: 'en', clickMode: 'double' });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const tabOf = async (name) =>
  (await s.viewNodes()).find((n) => n.type === 'tab' && n.url === pages.url(name));
const there = (name) => waitFor(() => tabOf(name));
const gone = (name) => waitFor(async () => !(await tabOf(name)));
const click = async (id) => {
  await focusRow(tree, id);
  await tree.evaluate((row) => document.querySelector(`.row[data-id="${row}"] .main`).click(), id);
};
const undo = async () => {
  await tree.keyboard.down('Control');
  await tree.keyboard.press('z');
  await tree.keyboard.up('Control');
};
async function deleteTab(name) {
  await click((await there(name)).id);
  // With Shift at once: without, the first Delete only closes an open tab.
  await tree.keyboard.down('Shift');
  await tree.keyboard.press('Delete');
  await tree.keyboard.up('Shift');
  assert.ok(await gone(name), `${name} is deleted`);
}
const marks = () => tree.evaluate(() => document.querySelectorAll('.private-mark').length);

test('Firefox: undo in private windows', { timeout: 180000, skip }, async (t) => {
  const open = (name, incognito) =>
    s.run(
      (url, inPrivate) => chrome.windows.create({ url, incognito: inPrivate }).then((w) => w.id),
      [1, 2, 3].map((n) => pages.url(`${name}-${n}`)),
      incognito,
    );
  await open(plain, false);
  // Before the private window opens: a page opens in the window in front, and that one closes.
  tree = await s.extensionPage('tree.html');
  const privateWindow = await open(secret, true);
  assert.ok(await there(`${secret}-3`), 'the private tabs are in the tree');

  await t.test('Ctrl+Z takes back in the history of the entry chosen', async () => {
    await deleteTab(`${plain}-2`);
    await deleteTab(`${secret}-2`);
    await click((await there(`${plain}-1`)).id);
    assert.equal(await marks(), 0);
    await undo();
    assert.ok(await there(`${plain}-2`), 'the normal tab is back');
    assert.ok(!(await tabOf(`${secret}-2`)), 'the private one is not, though deleted later');
    await click((await there(`${secret}-1`)).id);
    assert.equal(await marks(), 2);
    await undo();
    assert.ok(await there(`${secret}-2`), 'now it is');
  });

  await t.test('a tab for each history; nothing is stored; gone with the window', async () => {
    await tree.click('.history-button');
    await tree.waitForSelector('.history-items [role="tab"]');
    assert.deepEqual(
      await tree.evaluate(() =>
        [...document.querySelectorAll('[role="tab"]')].map((one) => one.textContent.trim()),
      ),
      ['Normal', 'Private (1)'],
    );
    await tree.keyboard.press('Escape');

    const places = { ...(await s.allIndexedDb()) };
    places['storage.local'] = JSON.stringify(await s.storage());
    const placesWith = (text) =>
      Object.keys(places).filter((k) => readable(places[k]).includes(text));
    assert.notDeepEqual(placesWith(plain), [], 'the check would see it');
    assert.deepEqual(placesWith(secret), []);

    await s.run((id) => chrome.windows.remove(id), privateWindow);
    assert.ok(await gone(`${secret}-1`));
    assert.ok(await waitFor(async () => (await marks()) === 0), 'the normal history is in use');
    // Once the notice of the undo has gone too.
    assert.ok(await waitFor(async () => !(await tree.content()).includes(secret)));
  });
});
