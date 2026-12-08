// The question before entries leave a private list opens on "Cancel": a held or repeated
// Enter, the key that placed the entries, does not answer it with yes. Moved by keyboard
// (Ctrl+X, arrows, Enter) from a private list to a normal one, with Enter pressed twice.
// Entries cut with Ctrl+X also go into an empty list through its head, and undo brings them back.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
let tree;
let secretId;
let normalId;

const focusedRow = () => tree.evaluate(() => document.activeElement?.closest('.row')?.dataset.id);

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.ask({
    type: 'lists-edit',
    edit: { kind: 'create', id: 'vault', name: 'Vault', archiveSize: 50 },
  });
  await s.ask({ type: 'lists-private', listId: 'vault', private: true });
  await s.ask({
    type: 'lists-edit',
    edit: { kind: 'create', id: 'work', name: 'Work', archiveSize: 50 },
  });
  await s.send({
    type: 'import',
    target: 'keep',
    data: {
      ...backupOf([
        {
          id: 'secret',
          name: 'Secret window',
          listId: 'vault',
          tabs: [{ id: 'st', url: pages.url('secret') }],
        },
        { id: 'normal', name: 'Normal window', tabs: [{ id: 'nt', url: pages.url('normal') }] },
      ]),
      lists: [
        { id: 'vault', name: 'Vault', private: true },
        { id: 'work', name: 'Work' },
      ],
    },
  });
  await waitFor(async () => (await s.nodes()).find((n) => n.name === 'Normal window'));
  // The interface in English: the test reads its labels.
  await s.setStorage({ language: 'en' });
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 700, height: 800 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree .row');
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test(
  'a repeated Enter does not move entries out of a private list',
  { timeout: 60000 },
  async () => {
    const nodes = await s.nodes();
    const id = (name) => nodes.find((n) => n.name === name).id;
    secretId = id('Secret window');
    normalId = id('Normal window');
    const row = await tree.waitForSelector(`.row[data-id="${secretId}"] .main`);
    await row.focus();
    await tree.keyboard.down('Control');
    await tree.keyboard.press('x');
    await tree.keyboard.up('Control');
    for (let i = 0; i < 60 && (await focusedRow()) !== normalId; i++) {
      await tree.keyboard.press('ArrowUp');
    }
    assert.equal(await focusedRow(), normalId);
    // Enter held down: the first keydown opens the question, the repeat lands on what has the focus.
    await tree.keyboard.down('Enter');
    await tree.waitForSelector('dialog[aria-labelledby="confirmacross-title"][open]');
    assert.equal(
      await tree.evaluate(() => document.activeElement?.textContent?.trim()),
      'Cancel',
      'the question opens on Cancel',
    );
    await tree.keyboard.down('Enter');
    await tree.keyboard.up('Enter');
    await tree.waitForSelector('dialog[aria-labelledby="confirmacross-title"]', { hidden: true });
    const entry = (await s.nodes()).find((n) => n.id === secretId);
    assert.equal(entry.listId, 'vault', 'the entry stays in the private list');
    assert.deepEqual(s.errors, []);
  },
);

test(
  'entries cut with Ctrl+X go into an empty list through its head',
  { timeout: 60000 },
  async () => {
    const listOf = async () => (await s.nodes()).find((n) => n.id === normalId)?.listId ?? 'main';
    const cut = async () => {
      const row = await tree.waitForSelector(`.row[data-id="${normalId}"] .main`);
      await row.focus();
      await tree.keyboard.down('Control');
      await tree.keyboard.press('x');
      await tree.keyboard.up('Control');
      await tree.waitForSelector('.row.dragging');
    };
    const head = '[data-list-head="work"] button';

    // By keyboard: the empty list's head focused, Enter puts them there (as a click does).
    await cut();
    await tree.focus(head);
    await tree.keyboard.press('Enter');
    await waitFor(async () => (await listOf()) === 'work');
    assert.equal(await tree.$eval(head, (b) => b.getAttribute('aria-expanded')), 'true');

    // One undo brings the window back.
    await tree.keyboard.down('Control');
    await tree.keyboard.press('z');
    await tree.keyboard.up('Control');
    await waitFor(async () => (await listOf()) === 'main');

    // With the mouse: a click on the head.
    await cut();
    await tree.click(head);
    await waitFor(async () => (await listOf()) === 'work');
    assert.equal(await tree.$('.row.dragging'), null, 'nothing is on the move any more');
    assert.deepEqual(s.errors, []);
  },
);
