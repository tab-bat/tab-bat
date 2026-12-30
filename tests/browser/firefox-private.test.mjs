/* global chrome -- code run in the extension pages */
// Private windows in Firefox, beyond the smoke flow: the tree shows them in their own section;
// a tab moved from there into a normal window asks first, as Firefox cannot move a tab between
// private and normal windows (it closes and opens again there). "Cancel" leaves it where it
// was, and then its address is nowhere in IndexedDB or `storage.local`, also after a backup;
// the yes moves it, and the tab moved is stored like any other (which shows the check would
// see a leak). Moved by keyboard (Ctrl+X, arrows, Enter) in Tab-Bat's tree page.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { backupOf, pageServer, readable, removeTempDirs, waitFor } from './lib.mjs';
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
const plain = `normal${randomBytes(6).toString('hex')}`;
const kept = `kept${randomBytes(6).toString('hex')}`;
const moved = `moved${randomBytes(6).toString('hex')}`;
const DIALOG = 'dialog[aria-labelledby="confirmacross-title"]';

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
  await s.setStorage({ language: 'en' });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** Everything the extension stores in IndexedDB and `storage.local`, as text per place. */
async function everything() {
  const places = { ...(await s.allIndexedDb()) };
  places['storage.local'] = JSON.stringify(await s.storage());
  return Object.fromEntries(Object.entries(places).map(([k, v]) => [k, readable(v)]));
}
const placesWith = (places, text) => Object.keys(places).filter((k) => places[k].includes(text));

const focusedRow = () => tree.evaluate(() => document.activeElement?.closest('.row')?.dataset.id);
const viewTab = async (url) => (await s.viewNodes()).find((n) => n.type === 'tab' && n.url === url);

/** Cuts the row of a node and pastes it on another row, by keyboard; waits for the question. */
async function moveByKeys(fromId, toId) {
  const row = await tree.waitForSelector(`.row[data-id="${fromId}"] .main`);
  await row.focus();
  await tree.keyboard.down('Control');
  await tree.keyboard.press('x');
  await tree.keyboard.up('Control');
  for (let i = 0; i < 60 && (await focusedRow()) !== toId; i++) {
    await tree.keyboard.press('ArrowUp');
  }
  assert.equal(await focusedRow(), toId, 'the target row has the focus');
  await tree.keyboard.press('Enter');
  await tree.waitForSelector(`${DIALOG}[open]`);
  return tree.evaluate(
    (d) => ({
      title: document.querySelector(`${d} h2`).textContent.trim(),
      buttons: [...document.querySelectorAll(`${d} .actions button`)].map((b) =>
        b.textContent.trim(),
      ),
    }),
    DIALOG,
  );
}
async function answer(label) {
  const button = await tree.evaluateHandle(
    (d, l) =>
      [...document.querySelectorAll(`${d} .actions button`)].find(
        (b) => b.textContent.trim() === l,
      ),
    DIALOG,
    label,
  );
  await button.asElement().click();
  await tree.waitForSelector(DIALOG, { hidden: true });
}

test('Firefox: private windows in the tree', { timeout: 180000, skip }, async (t) => {
  const normalWindow = await s.run(
    (url) => chrome.windows.create({ url }).then((w) => w.id),
    pages.url(plain),
  );
  const privateWindow = await s.run(
    (urls) => chrome.windows.create({ url: urls, incognito: true }).then((w) => w.id),
    [pages.url(kept), pages.url(moved)],
  );
  assert.ok(await waitFor(() => viewTab(pages.url(moved))), 'the private tabs are in the tree');
  tree = await s.extensionPage('tree.html');

  await t.test('the private windows have their own section', async () => {
    const nodes = await s.viewNodes();
    const window = nodes.find((n) => n.type === 'window' && n.chromeWindowId === privateWindow);
    assert.equal(window?.listId, 'private');
    const normal = nodes.find((n) => n.type === 'window' && n.chromeWindowId === normalWindow);
    // The list's head above a row (the tree is one flat list of heads and rows).
    const headAbove = (id) =>
      tree.evaluate((rowId) => {
        const row = document.querySelector(`.row[data-id="${rowId}"]`);
        if (!row) return undefined;
        const heads = [...document.querySelectorAll('.list-head')].filter(
          (head) => head.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
        );
        return heads.at(-1)?.querySelector('.list-name')?.textContent.trim() ?? null;
      }, id);
    assert.equal(await waitFor(() => headAbove(window.id)), 'Private windows');
    const above = await waitFor(() => headAbove(normal.id));
    assert.ok(above && above !== 'Private windows', `the normal window is under ${above}`);
    assert.ok(!JSON.stringify(await s.nodes()).includes(kept), 'and not stored');
  });

  const normalRow = async () =>
    (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === normalWindow).id;

  await t.test('moving a tab out asks first; "Cancel" leaves it private', async () => {
    const question = await moveByKeys((await viewTab(pages.url(kept))).id, await normalRow());
    assert.equal(question.title, 'Move out of private windows?');
    assert.deepEqual(question.buttons, ['Cancel', 'Move and reload']);
    await answer('Cancel');
    const tab = await viewTab(pages.url(kept));
    const window = (await s.viewNodes()).find((n) => n.id === tab.parentId);
    assert.equal(window.chromeWindowId, privateWindow, 'still in the private window');
  });

  await t.test('the yes moves it into the normal window', async () => {
    const question = await moveByKeys((await viewTab(pages.url(moved))).id, await normalRow());
    assert.deepEqual(question.buttons, ['Cancel', 'Move and reload']);
    await answer('Move and reload');
    const tabs = await waitFor(async () => {
      const now = await s.run((id) => chrome.tabs.query({ windowId: id }), normalWindow);
      return now.some((tab) => tab.url === pages.url(moved)) ? now : undefined;
    });
    assert.ok(tabs, 'the tab opened in the normal window');
    assert.ok(
      tabs.every((tab) => !tab.incognito),
      'as a normal tab',
    );
    const left = await s.run((id) => chrome.tabs.query({ windowId: id }), privateWindow);
    assert.ok(!left.some((tab) => tab.url === pages.url(moved)), 'and closed in the private one');
  });

  /** The history's rows in the tree page, opened and closed again. */
  const historySteps = () =>
    tree.evaluate(async () => {
      const button = document.querySelector('.history-button');
      if (button.disabled) return [];
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const labels = [...document.querySelectorAll('.history .steps .label')];
      const texts = labels.map((label) => label.textContent);
      button.click();
      return texts;
    });
  const privateName = `named${randomBytes(6).toString('hex')}`;

  await t.test('a step on the private window is in the history while it is open', async () => {
    const window = (await s.viewNodes()).find((n) => n.chromeWindowId === privateWindow);
    await s.send({ type: 'rename', nodeId: window.id, name: privateName });
    assert.ok(
      await waitFor(async () => (await historySteps()).some((x) => x.includes(privateName))),
    );
  });

  await t.test('afterwards: the tab left private is nowhere, the moved one stored', async () => {
    await s.run((id) => chrome.windows.remove(id), privateWindow);
    assert.ok(
      await waitFor(
        async () => !(await s.viewNodes()).some((n) => n.chromeWindowId === privateWindow),
      ),
      'the private window left the tree',
    );
    // The tree page was a tab of the private window.
    tree = await s.extensionPage('tree.html');
    await tree.waitForSelector('.tree .row');
    // Its steps went with it; the confirmed move is still there to undo.
    const steps = await waitFor(async () => {
      const now = await historySteps();
      return now.some((label) => label.includes(privateName)) ? undefined : now;
    });
    assert.ok(steps, 'no step names the private window any more');
    assert.ok(
      steps.some((label) => label.includes(moved)),
      steps.join(' | '),
    );
    await s.send({ type: 'backup-now' });
    const places = await waitFor(async () => {
      const now = await everything();
      return placesWith(now, moved).includes('tab-bat/backups') ? now : undefined;
    });
    assert.ok(places, 'the backup holds the moved tab (the check sees a leak)');
    assert.ok(placesWith(places, plain).includes('tab-bat/nodes'));
    assert.deepEqual(placesWith(places, kept), [], 'the private address is nowhere');
  });

  await t.test('a private list left closes its open window, with nothing left of it', async () => {
    const id = `vault${randomBytes(6).toString('hex')}`;
    const url = pages.url(id);
    await s.ask({
      type: 'lists-edit',
      edit: { kind: 'create', id, name: 'Left', archiveSize: 50 },
    });
    await s.ask({ type: 'lists-private', listId: id, private: true });
    await s.send({
      type: 'import',
      target: 'keep',
      data: {
        ...backupOf([{ id: 'v', name: 'Left window', listId: id, tabs: [{ id: 'v1', url }] }]),
        lists: [{ id, name: 'Left', private: true }],
      },
    });
    const saved = await waitFor(async () =>
      (await s.nodes()).find((n) => n.name === 'Left window'),
    );
    assert.ok(saved, 'the window is saved in the list');
    await s.send({ type: 'restore', nodeId: saved.id });
    const openTabs = () =>
      s.run(
        (part) =>
          chrome.tabs
            .query({})
            .then(
              (tabs) => tabs.filter((x) => (x.url || x.pendingUrl || '').includes(part)).length,
            ),
        id,
      );
    assert.ok(await waitFor(async () => (await openTabs()) > 0), 'its window is open');
    await s.ask({ type: 'lists-leave', listId: id });
    assert.ok(await waitFor(async () => (await openTabs()) === 0), 'its window closed');
    assert.ok(
      await waitFor(async () => !JSON.stringify(await s.viewNodes()).includes(id)),
      'nothing of it in the tree',
    );
    assert.ok(!JSON.stringify(await s.nodes()).includes(id), 'nor stored');
  });

  await t.test(
    'a list that stops opening privately closes its private windows, saved',
    async () => {
      const id = `stops${randomBytes(6).toString('hex')}`;
      const url = pages.url(id);
      await s.ask({
        type: 'lists-edit',
        edit: { kind: 'create', id, name: 'Stops', archiveSize: 50 },
      });
      await s.ask({ type: 'lists-private', listId: id, private: true });
      await s.ask({ type: 'lists-edit', edit: { kind: 'open-privately', listId: id, on: true } });
      await s.send({
        type: 'import',
        target: 'keep',
        data: {
          ...backupOf([{ id: 's', name: 'Stops window', listId: id, tabs: [{ id: 's1', url }] }]),
          lists: [{ id, name: 'Stops', private: true, openPrivately: true }],
        },
      });
      const stopping = await waitFor(async () =>
        (await s.nodes()).find((n) => n.name === 'Stops window'),
      );
      await s.send({ type: 'restore', nodeId: stopping.id, confirmed: true });
      const node = async () => (await s.nodes()).find((n) => n.id === stopping.id);
      const opened = await waitFor(async () => (await node())?.chromeWindowId);
      assert.ok(opened, 'its window is open');
      const shows = () =>
        s.run(
          (windowId) =>
            chrome.windows.get(windowId, { populate: true }).then(
              (w) => w.incognito && w.tabs.map((x) => x.url),
              () => 'closed',
            ),
          opened,
        );
      assert.ok(await waitFor(async () => (await shows()).includes(url)), 'as a private window');
      await s.ask({ type: 'lists-edit', edit: { kind: 'open-privately', listId: id, on: false } });
      assert.ok(await waitFor(async () => (await shows()) === 'closed'), 'its window closed');
      assert.equal((await node())?.chromeWindowId, null, 'the entry is saved');
      assert.ok(
        (await s.nodes()).some((n) => n.parentId === stopping.id && n.url === url),
        'with its tab',
      );
    },
  );

  assert.deepEqual(await s.pageErrors(), [], 'no errors in the pages');
});
