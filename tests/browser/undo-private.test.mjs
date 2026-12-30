/* global chrome -- code run in the extension pages and its worker */
// The two undo histories in the tree page: Ctrl+Z means the history of the entry chosen, a
// private tab deleted and one of a normal window come back each from their own; the buttons
// carry a mark for the private one without anything moving, also in the width of a side panel
// and in forced colours; the history has a tab for each. Nothing of the private window is
// stored, also not the steps, and they are gone with the window.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  extensionCopy,
  filesContaining,
  focusRow,
  launch,
  pageServer,
  readable,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
let tree;
const profile = tempDir('profile');
const secret = `secret${randomBytes(6).toString('hex')}`;
const plain = `normal${randomBytes(6).toString('hex')}`;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile, extension: extensionCopy() });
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
const ctrl = async (key) => {
  await tree.keyboard.down('Control');
  await tree.keyboard.press(key);
  await tree.keyboard.up('Control');
};
/** Chooses a tab in the tree and deletes it with the keyboard. */
async function deleteTab(name) {
  await click((await there(name)).id);
  // With Shift at once: without, the first Delete only closes an open tab.
  await tree.keyboard.down('Shift');
  await tree.keyboard.press('Delete');
  await tree.keyboard.up('Shift');
  assert.ok(await gone(name), `${name} is deleted`);
}
/** The two buttons: name, mark, and where they and the search field are. */
const buttons = () =>
  tree.evaluate(() => {
    const box = (e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return [x, y, width, height].map(Math.round).join(' ');
    };
    const both = [...document.querySelectorAll('button.undo:not(.quick-button)')];
    return {
      names: both.map((b) => b.getAttribute('aria-label')),
      marks: both.filter((b) => b.querySelector('.private-mark')?.getClientRects().length).length,
      places: [...both, document.querySelector('.history-button')].map(box),
      wide: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });

test('undo in private windows has its own history', { timeout: 180000 }, async (t) => {
  await s.run(
    (urls) => chrome.windows.create({ url: urls, focused: false }).then(() => 0),
    [pages.url(`${plain}-1`), pages.url(`${plain}-2`), pages.url(`${plain}-3`)],
  );
  const privateWindow = await s.run(
    (urls) => chrome.windows.create({ url: urls, incognito: true }).then((w) => w.id),
    [pages.url(`${secret}-1`), pages.url(`${secret}-2`), pages.url(`${secret}-3`)],
  );
  assert.ok(await there(`${secret}-3`), 'the private tabs are in the tree');
  tree = await s.extensionPage('tree.html');

  await t.test('Ctrl+Z takes back in the history of the entry chosen', async () => {
    await deleteTab(`${plain}-2`);
    await deleteTab(`${secret}-2`);
    await click((await there(`${plain}-1`)).id);
    await ctrl('z');
    assert.ok(await there(`${plain}-2`), 'the normal tab is back');
    assert.ok(!(await tabOf(`${secret}-2`)), 'the private one is not, though deleted later');
    await click((await there(`${secret}-1`)).id);
    await ctrl('z');
    assert.ok(await there(`${secret}-2`), 'now it is');
    await ctrl('y');
    assert.ok(await gone(`${secret}-2`), 'and deleted again');
    assert.ok(await tabOf(`${plain}-2`), 'the normal one stays');
  });

  await t.test('the mark comes and goes, nothing else moves; also narrow and forced', async () => {
    for (const width of [900, 300]) {
      for (const forced of ['none', 'active']) {
        await tree.setViewport({ width, height: 700 });
        await tree.emulateMediaFeatures([{ name: 'forced-colors', value: forced }]);
        await click((await there(`${plain}-1`)).id);
        const normal = await buttons();
        await click((await there(`${secret}-1`)).id);
        const inPrivate = await buttons();
        const where = `${width} px, forced colours ${forced}`;
        assert.deepEqual(normal.names, ['Undo', 'Redo'], where);
        assert.deepEqual(
          inPrivate.names,
          ['Undo in private windows', 'Redo in private windows'],
          where,
        );
        assert.deepEqual([normal.marks, inPrivate.marks], [0, 2], where);
        assert.deepEqual(inPrivate.places, normal.places, where);
        assert.equal(inPrivate.wide, false, `${where}: nothing runs out of the page`);
      }
    }
    await tree.emulateMediaFeatures([]);
  });

  await t.test('the history has a tab for each, inside a narrow page', async () => {
    await tree.click('.history-button');
    await tree.waitForSelector('.history-items [role="tab"]');
    const seen = () =>
      tree.evaluate(() => {
        const { left, right } = document.querySelector('.history-items').getBoundingClientRect();
        return {
          tabs: [...document.querySelectorAll('[role="tab"]')].map((one) => one.textContent.trim()),
          chosen: document.querySelector('[role="tab"][aria-selected="true"]').textContent.trim(),
          inside: left >= 0 && right <= document.documentElement.clientWidth,
          text: document.querySelector('.history-items [role="menu"]').textContent,
        };
      });
    const first = await seen();
    assert.deepEqual(first.tabs, ['Normal', 'Private (1)']);
    assert.equal(first.chosen, 'Private (1)');
    assert.ok(first.inside, 'the whole menu is in the page');
    await tree.keyboard.press('ArrowLeft');
    await tree.waitForFunction(
      () =>
        document.querySelector('[role="tab"][aria-selected="true"]').textContent.trim() ===
        'Normal',
    );
    assert.ok(!(await seen()).text.includes(secret), 'nothing private among the normal steps');
    await tree.keyboard.press('Escape');
    await tree.setViewport({ width: 900, height: 700 });
  });

  await t.test('two tree views: each has its own choice, and its own latest action', async () => {
    const first = tree;
    const second = await s.extensionPage('tree.html?second');
    const marks = (page) => page.evaluate(() => document.querySelectorAll('.private-mark').length);
    try {
      await click((await there(`${plain}-1`)).id);
      tree = second;
      await click((await there(`${secret}-1`)).id);
      assert.deepEqual([await marks(first), await marks(second)], [0, 2]);
      // The browser opened the third tab from the second: it is below it, and went with it above.
      await ctrl('z');
      await deleteTab(`${secret}-3`);
      assert.deepEqual([await marks(first), await marks(second)], [0, 2]);
      // The first view still means the normal history, the second what was done in it.
      const before = await tree.evaluate(() => document.querySelector('button.undo').title);
      assert.match(before, new RegExp(`${secret}-3`));
      await ctrl('z');
      assert.ok(await there(`${secret}-3`), 'back by the view that deleted it');
      assert.equal(await marks(first), 0);
    } finally {
      tree = first;
      await second.close();
    }
  });

  await t.test('nothing of it is stored', async () => {
    const places = { ...(await s.allIndexedDb()) };
    places['storage.local'] = JSON.stringify(await s.storage());
    // The browser's memory, which it never writes to disk: the private windows themselves are
    // in it on purpose, for a background that wakes up; the steps kept there are the normal ones.
    const memory = await s.run(() => chrome.storage.session.get(null));
    assert.ok('undoSteps' in memory, 'the normal steps are kept there');
    for (const [key, value] of Object.entries(memory)) {
      if (key !== 'privateList') places[`memory/${key}`] = JSON.stringify(value);
    }
    const placesWith = (text) =>
      Object.keys(places).filter((k) => readable(places[k]).includes(text));
    assert.notDeepEqual(placesWith(plain), [], 'the check would see it');
    assert.deepEqual(placesWith(secret), []);
  });

  await t.test('with the last private window its steps are gone', async () => {
    await s.run((id) => chrome.windows.remove(id), privateWindow);
    assert.ok(await gone(`${secret}-1`));
    const names = await waitFor(async () => {
      const now = await buttons();
      return now.marks === 0 && now.names;
    });
    assert.deepEqual(names, ['Undo', 'Redo']);
    await tree.click('.history-button');
    await tree.waitForSelector('.history-items [role="menu"]');
    assert.equal(await tree.evaluate(() => document.querySelectorAll('[role="tab"]').length), 0);
    const steps = await tree.evaluate(() => document.querySelector('.history-items').textContent);
    assert.ok(!steps.includes(secret));
    await tree.keyboard.press('Escape');
  });

  await t.test('the page names it nowhere, once the notice of the last undo has gone', async () => {
    assert.ok(await waitFor(async () => !(await tree.content()).includes(secret)));
  });

  await t.test('and nothing is in any file of the profile', async () => {
    await s.close();
    s = undefined;
    assert.deepEqual(filesContaining(profile, secret), []);
  });
});
