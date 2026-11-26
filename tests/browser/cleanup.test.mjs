// The clean-up dialog's "Show in the tree": a tab far down in a collapsed window is
// selected and scrolled into view with its window unfolded, with and without the virtual
// tree (where its row is not in the page at first); "Back to clean-up" brings the dialog
// back with the choice made and the group opened before.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { backupOf, extensionCopy, launch, removeTempDirs, tempDir, waitFor } from './lib.mjs';

const WINDOWS = 60;
const TABS = 8;
const FAR = 50;

let s;

before(async () => {
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  const backup = backupOf(
    Array.from({ length: WINDOWS }, (_, w) => ({
      id: `w${w}`,
      tabs: Array.from({ length: TABS }, (_, i) => ({
        id: `w${w}t${i}`,
        url: `https://site${i}.example.com/${w}-${i}`,
        title: `Story ${w}-${i}`,
      })),
    })),
  );
  // Imported tabs have no date: the clean-up lists them all under "Without a date".
  for (const node of backup.nodes) if (node.type === 'window') node.collapsed = true;
  await s.send({ type: 'import', data: backup });
  await until(async () => (await s.nodes()).length > WINDOWS * (TABS + 1), {
    timeout: 60000,
    every: 500,
  });
  await s.setStorage({ language: 'en' });
  await s.closeViews();
});
after(async () => {
  await s?.close();
  removeTempDirs();
});

async function until(check, options) {
  assert.ok(await waitFor(check, options), String(check));
}

async function nodeOf(title) {
  return (await s.nodes()).find((node) => node.title === title);
}

for (const virtualTree of [false, true]) {
  test(
    `shows an entry in the tree and comes back${virtualTree ? ' (virtual tree)' : ''}`,
    { timeout: 120000 },
    async () => {
      await s.setStorage({ labs: virtualTree ? { virtualTree: true } : {} });
      const tree = await s.browser.newPage();
      tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
      await tree.setViewport({ width: 500, height: 700 });
      await tree.goto(`${s.base}/tree.html`);
      await tree.waitForSelector(virtualTree ? '.tree.virtual .row' : '.tree .row');

      await tree.click('.menu-button');
      await (await tree.waitForSelector('.menu-items ::-p-text(Clean up …)')).click();
      const open = 'dialog[aria-labelledby="cleanup-title"][open]';
      await tree.waitForSelector(open);

      // Open the far window's group, tick one of its tabs, scroll the list down to it.
      const title = `Story ${FAR}-3`;
      const group = await tree.evaluateHandle(
        (label) =>
          [...document.querySelectorAll('dialog details')].find((details) =>
            details.querySelector(`[aria-label="Show “${label}” in the tree"]`),
          ),
        `Story ${FAR}-0`,
      );
      await group.evaluate((details) => {
        details.open = true;
        details.scrollIntoView();
      });
      const tick = await tree.$(`dialog li:has([aria-label="Show “${title}” in the tree"]) input`);
      await tick.click();
      const listScroll = await tree.$eval('dialog .list', (list) => list.scrollTop);
      assert.ok(listScroll > 0, 'the list in the dialog is scrolled');

      // A window row's button does not open or close its group.
      const windowLabel = await group.evaluate(
        (details) => details.querySelector('summary .label').textContent,
      );
      const windowButton = await group.$('summary .show');
      assert.equal(
        await windowButton.evaluate((button) => button.getAttribute('aria-label')),
        `Show “${windowLabel}” in the tree`,
      );

      const show = await tree.$(`dialog [aria-label="Show “${title}” in the tree"]`);
      // Reached with the keyboard: focus it and press Enter.
      await show.focus();
      await tree.keyboard.press('Enter');

      const tab = await nodeOf(title);
      await until(() => tree.evaluate((sel) => !document.querySelector(sel), open));
      // Unfolded, selected, in view; the clean-up waits at the bottom.
      await until(
        async () => (await s.nodes()).find((n) => n.id === tab.parentId)?.collapsed !== true,
      );
      await until(() =>
        tree.evaluate((id) => {
          const row = document.querySelector(`.row[data-id="${id}"]`);
          if (!row) return false;
          const rect = row.getBoundingClientRect();
          return (
            row.matches('.selected') &&
            rect.height > 0 &&
            rect.top >= 0 &&
            rect.bottom <= innerHeight
          );
        }, tab.id),
      );
      const back = await tree.waitForSelector('.away ::-p-text(Back to clean-up)');
      await back.click();

      await tree.waitForSelector(open);
      const after = await tree.evaluate((label) => {
        const button = document.querySelector(`dialog [aria-label="Show “${label}” in the tree"]`);
        return {
          ticked: button.closest('li').querySelector('input').checked,
          groupOpen: button.closest('details').open,
          focused: document.activeElement === button,
          scroll: document.querySelector('dialog .list').scrollTop,
        };
      }, title);
      assert.deepEqual(
        { ...after, scroll: after.scroll > 0 },
        { ticked: true, groupOpen: true, focused: true, scroll: true },
      );

      // Now the window's own button: the group stays open, the window is selected.
      await windowButton.click();
      await until(() => tree.evaluate((sel) => !document.querySelector(sel), open));
      await until(() =>
        tree.evaluate(
          (id) => document.querySelector(`.row[data-id="${id}"]`)?.matches('.selected'),
          tab.parentId,
        ),
      );
      await (await tree.waitForSelector('.away ::-p-text(Back to clean-up)')).click();
      await tree.waitForSelector(open);
      assert.equal(await group.evaluate((details) => details.open), true, 'the group stays open');

      await tree.keyboard.press('Escape');
      await tree.close();
      assert.deepEqual(s.errors, []);
    },
  );
}
