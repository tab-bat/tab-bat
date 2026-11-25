// The tree with the keyboard only: Tab from the toolbar reaches a row (roving tabindex,
// exactly one row with tabindex 0), and the arrow keys go on from the row Tab reached.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, pageServer, removeTempDirs, tempDir } from './lib.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

test('Tab reaches the tree before it leaves the page', { timeout: 60000 }, async () => {
  const tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 500, height: 700 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree .row');

  const stops = await tree.$$eval(
    '[role="treeitem"]',
    (items) => items.filter((item) => item.getAttribute('tabindex') === '0').length,
  );
  assert.equal(stops, 1, 'exactly one row is a tab stop before any click');

  const focused = () =>
    tree.evaluate(() => {
      const element = document.activeElement;
      return {
        role: element?.getAttribute('role') ?? null,
        id: element?.closest('.row')?.getAttribute('data-id') ?? null,
        body: element === document.body,
      };
    });
  let reached;
  for (let i = 0; i < 40 && !reached; i++) {
    await tree.keyboard.press('Tab');
    const now = await focused();
    if (now.role === 'treeitem') reached = now;
  }
  assert.ok(reached, 'a row of the tree takes the focus');

  const order = await tree.$$eval('[role="treeitem"]', (items) =>
    items.map((item) => item.closest('.row')?.getAttribute('data-id')),
  );
  if (order.length > 1) {
    await tree.keyboard.press('ArrowDown');
    const next = await focused();
    assert.equal(next.role, 'treeitem');
    assert.equal(next.id, order[order.indexOf(reached.id) + 1], 'the arrow goes on from there');
  }
  await tree.close();
  assert.deepEqual(s.errors, []);
});
