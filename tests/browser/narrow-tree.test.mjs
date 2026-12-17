// The tree with a notice at the bottom and in a narrow window. While entries are on the move
// (Ctrl+X), the notice floats over the lowest rows: every row and list head the arrow keys
// reach comes up above it, also the head of an empty last list, where the stops end (seen in
// 1.3.0: the head lay under the notice, only a sliver of its focus ring showed). The undo
// history at 320 px and at 250 px (a 500 px side panel at 200 %) stays inside the page: no
// scrolling sideways while it is open. The counter in the toolbar ("1/3" windows,
// "1/62" tabs) is never cut at those widths, in English and German, with the sync mark shown:
// where it does not fit beside the buttons it takes a line below them (seen in 1.3.0: three
// lines clamped, the end cut off). "Move ›" of a tab with the targets of "Add link to", and the
// quick list that picks one, stay inside a 320 px window.
// covers: src/entrypoints/tree/App.svelte, src/entrypoints/tree/app.css
// covers: src/entrypoints/tree/TreeOverview.svelte, src/entrypoints/tree/UndoHistory.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { backupOf, extensionCopy, launch, removeTempDirs, tempDir, waitFor } from './lib.mjs';

const TABS = 30;
let s;
let tree;

const tabsOf = (prefix) =>
  Array.from({ length: TABS }, (_, i) => ({
    id: `${prefix}${i}`,
    url: `https://${prefix}${i}.example.com/`,
    title: `${prefix} ${i}`,
  }));

before(async () => {
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  for (const [id, name] of [
    ['work', 'Work'],
    ['empty', 'Empty'],
  ]) {
    await s.ask({ type: 'lists-edit', edit: { kind: 'create', id, name, archiveSize: 50 } });
  }
  await s.send({
    type: 'import',
    target: 'keep',
    data: {
      ...backupOf([
        { id: 'first', name: 'First window', tabs: tabsOf('first') },
        { id: 'other', name: 'Work window', listId: 'work', tabs: tabsOf('other') },
      ]),
      lists: [
        { id: 'work', name: 'Work' },
        { id: 'empty', name: 'Empty' },
      ],
    },
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Work window'));
  await s.setStorage({ language: 'en' });
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 500, height: 600 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree .list-head');
});
after(async () => {
  await s?.close();
  removeTempDirs();
});

/**
 * What has the focus, and whether it is what shows at its middle (nothing over it); for a
 * list's head its list, for a row its id.
 */
const focused = () =>
  tree.evaluate(() => {
    const active = document.activeElement;
    const box = active.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return {
      head: active.closest('[data-list-head]')?.dataset.listHead,
      row: active.closest('.row')?.dataset.id,
      clear: Boolean(hit && active.contains(hit)),
    };
  });

test(
  'while entries are on the move, no row or head the arrow keys reach is under the notice',
  { timeout: 120000 },
  async () => {
    const nodes = await s.nodes();
    const first = nodes.find((n) => n.name === 'First window').id;
    const row = await tree.waitForSelector(`.row[data-id="${first}"] .main`);
    await row.focus();
    await tree.keyboard.down('Control');
    await tree.keyboard.press('x');
    await tree.keyboard.up('Control');
    await tree.waitForSelector('.notice');
    const covered = [];
    let at = await focused();
    for (let i = 0; i < 4 * TABS && at.head !== 'empty'; i++) {
      await tree.keyboard.press('ArrowDown');
      at = await focused();
      if (!at.clear) covered.push(at.head ?? at.row);
    }
    assert.equal(at.head, 'empty', 'the arrow keys end on the head of the empty list');
    assert.deepEqual(covered, [], 'every stop shows above the notice');
    // Enter puts the window into the empty list: that is what the user saw.
    await tree.keyboard.press('Enter');
    await waitFor(async () => (await s.nodes()).find((n) => n.id === first)?.listId === 'empty');
    assert.deepEqual(s.errors, []);
  },
);

test(
  'the undo history in a narrow window: nothing to scroll sideways',
  { timeout: 60000 },
  async () => {
    for (const width of [320, 250]) {
      await tree.setViewport({ width, height: 600 });
      const button = await tree.waitForSelector('.history-button:not([disabled])');
      await button.click();
      await tree.waitForSelector('.history-items');
      const sizes = await tree.evaluate(() => {
        const box = document.querySelector('.history-items').getBoundingClientRect();
        const page = document.documentElement;
        return {
          sideways: page.scrollWidth - page.clientWidth,
          left: box.left,
          right: page.clientWidth - box.right,
          // The time of the step to undo next shows whole.
          ago: (() => {
            const ago = document.querySelector('.history-items [data-next] .ago');
            return ago ? ago.getBoundingClientRect().right <= page.clientWidth : true;
          })(),
        };
      });
      assert.ok(
        sizes.sideways <= 0,
        `at ${width} px the page scrolls ${sizes.sideways} px sideways`,
      );
      assert.ok(sizes.left >= 0 && sizes.right >= 0, `at ${width} px the history is inside`);
      assert.ok(sizes.ago, `at ${width} px the time of a step shows whole`);
      await tree.keyboard.press('Escape');
      await tree.waitForSelector('.history-items', { hidden: true });
    }
    await tree.setViewport({ width: 500, height: 600 });
    assert.deepEqual(s.errors, []);
  },
);

test(
  'a notice that comes or grows over the row with the focus brings that row up above it',
  { timeout: 60000 },
  async () => {
    await tree.setViewport({ width: 320, height: 600 });
    // No notice from before.
    await tree.evaluate(() => document.querySelector('.notice button[aria-label]')?.click());
    await tree.waitForSelector('.notice', { hidden: true });
    // The focus by keyboard on the lowest row in view.
    const row = await tree.waitForSelector('.tree .row[data-id] .main');
    await row.focus();
    await tree.keyboard.press('ArrowDown');
    await tree.evaluate(() => {
      const rows = [...document.querySelectorAll('.tree .row[data-id] .main')];
      rows.findLast((r) => r.getBoundingClientRect().bottom <= window.innerHeight - 4)?.focus();
    });
    const frames = () =>
      tree.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      );
    // A short notice comes ("S" with no jump to go back from) ...
    await tree.keyboard.press('s');
    await tree.waitForSelector('.notice');
    await frames();
    assert.ok((await focused()).clear, 'clear of the short notice');
    // ... and grows into the longer one of a move: the same notice, a longer text.
    await tree.keyboard.down('Control');
    await tree.keyboard.press('x');
    await tree.keyboard.up('Control');
    await tree.waitForSelector('.row.dragging');
    await frames();
    assert.ok((await focused()).clear, 'clear of the notice grown over it');
    await tree.keyboard.press('Escape');
    await tree.setViewport({ width: 500, height: 600 });
    assert.deepEqual(s.errors, []);
  },
);

test(
  'the counter in the toolbar shows whole in a narrow window, below the buttons if need be',
  { timeout: 90000 },
  async () => {
    // A storage location set up (one that does not answer): the sync mark is a further button.
    await s.setStorage({
      sync: {
        webdav: true,
        target: 'webdav',
        connected: ['webdav'],
        url: 'http://127.0.0.1:9/',
        user: 'test',
        password: 'test',
        folder: 'Tab-Bat',
        machineName: 'Test',
        encryption: 'none',
      },
    });
    try {
      for (const language of ['en', 'de']) {
        await s.setStorage({ language });
        for (const width of [500, 320, 250]) {
          await tree.setViewport({ width, height: 600 });
          await tree.goto(`${s.base}/tree.html`);
          await tree.waitForSelector('.toolbar .sync-badge');
          const seen = await tree.evaluate(() => {
            const overview = document.querySelector('.toolbar .overview');
            const toolbar = document.querySelector('.toolbar').getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(overview);
            const end = [...range.getClientRects()].at(-1);
            const first = document.querySelector('.toolbar .undo').getBoundingClientRect();
            const box = overview.getBoundingClientRect();
            return {
              text: overview.textContent.trim(),
              endInside: end.right <= toolbar.right + 0.5 && end.bottom <= toolbar.bottom + 0.5,
              notClipped: overview.scrollHeight <= overview.clientHeight + 1,
              notAbove: box.top >= first.top - 2,
              // Below the buttons, it has its line to itself: no button beside it there.
              ownLine: (() => {
                const buttons = [...document.querySelectorAll('.toolbar button')]
                  .map((button) => button.getBoundingClientRect())
                  .filter((b) => b.height > 0);
                const topLine = Math.min(...buttons.map((b) => b.bottom));
                return box.top < topLine || buttons.every((b) => b.bottom <= box.top + 1);
              })(),
            };
          });
          const where = `${language} at ${width} px: “${seen.text}”`;
          assert.ok(seen.endInside, `the counter's end shows, ${where}`);
          assert.ok(seen.notClipped, `nothing of the counter is cut, ${where}`);
          assert.ok(seen.notAbove, `the counter is beside or below the buttons, ${where}`);
          assert.ok(seen.ownLine, `below the buttons, the counter has its own line, ${where}`);
        }
      }
    } finally {
      const control = await s.control();
      await control.evaluate(() => globalThis.chrome.storage.local.remove('sync'));
      await s.setStorage({ language: 'en' });
      await tree.setViewport({ width: 500, height: 600 });
    }
    assert.deepEqual(s.errors, []);
  },
);

test(
  '"Move ›" of a tab with its targets, and "Find a target …", in a narrow window',
  { timeout: 60000 },
  async () => {
    /**
     * How far the page scrolls sideways, and whether the element is inside the window, or,
     * taller than the window, scrolls within itself. (The context menu may lie over the page's
     * scrollbar, as it does without "Move ›".)
     */
    const inside = (selector) =>
      tree.evaluate(async (sel) => {
        // Where it ends up, not where its appearing starts.
        await Promise.all(document.getAnimations().map((animation) => animation.finished));
        const page = document.documentElement;
        const element = document.querySelector(sel);
        const box = element.getBoundingClientRect();
        return {
          sideways: page.scrollWidth - page.clientWidth,
          inside: box.left >= 0 && box.right <= window.innerWidth,
          upright:
            box.top >= 0 &&
            box.bottom <= window.innerHeight + 0.5 &&
            (element.scrollHeight <= element.clientHeight + 1 ||
              ['auto', 'scroll'].includes(getComputedStyle(element).overflowY)),
          box: [box.left, box.top, box.right, box.bottom, window.innerWidth, window.innerHeight],
        };
      }, selector);
    /** Clicks the menu's entry with this label. */
    const choose = (label) =>
      tree.evaluate((wanted) => {
        const entry = [...document.querySelectorAll('.context-menu [role="menuitem"]')].find(
          (button) => button.querySelector('.label')?.textContent.trim() === wanted,
        );
        entry?.click();
        return Boolean(entry);
      }, label);
    // A tab of the open window the tree page is in: shown unfolded.
    const tab = (await s.nodes()).find((n) => n.type === 'tab' && n.chromeTabId !== null);
    for (const [language, move, find] of [
      ['en', 'Move ›', 'Find a target …'],
      ['de', 'Verschieben ›', 'Ziel suchen …'],
    ]) {
      await s.setStorage({ language });
      for (const height of [600, 360]) {
        const at = `${language}, 320 × ${height} px`;
        await tree.setViewport({ width: 320, height });
        const row = await tree.waitForSelector(`.row[data-id="${tab.id}"] .main`);
        await row.click({ button: 'right' });
        await tree.waitForSelector('.context-menu');
        await tree.waitForFunction(
          (wanted) =>
            [...document.querySelectorAll('.context-menu .label')].some(
              (label) => label.textContent.trim() === wanted,
            ),
          {},
          move,
        );
        assert.equal(await choose(move), true, at);
        await tree.waitForFunction(
          (wanted) =>
            [...document.querySelectorAll('.context-menu .label')].some(
              (label) => label.textContent.trim() === wanted,
            ),
          {},
          find,
        );
        const menu = await inside('.context-menu');
        assert.ok(menu.sideways <= 0, `${at}: the page scrolls ${menu.sideways} px sideways`);
        assert.ok(menu.inside, `${at}: the menu with the targets is inside: ${menu.box}`);
        assert.ok(menu.upright, `${at}: the menu shows whole or scrolls: ${menu.box}`);
        assert.equal(await choose(find), true, at);
        await tree.waitForSelector('.quick-overlay .pick-head');
        const pick = await inside('.quick-overlay');
        assert.ok(pick.sideways <= 0, `${at}: the page scrolls ${pick.sideways} px sideways`);
        assert.ok(pick.inside, `${at}: the quick list to pick a target is inside: ${pick.box}`);
        assert.ok(pick.upright, `${at}: the quick list shows whole or scrolls: ${pick.box}`);
        await tree.keyboard.press('Escape');
        await tree.waitForSelector('.quick-overlay', { hidden: true });
      }
    }
    await s.setStorage({ language: 'en' });
    await tree.setViewport({ width: 500, height: 600 });
    assert.deepEqual(s.errors, []);
  },
);
