/* global chrome -- code run in the extension pages */
// The tree, a virtual list (only the rows near the view are in the page), where that could
// show: a real mouse drag across many rows (the browser scrolls while the pointer is held at
// the edge) with the dragged window dimmed together with its tabs; window blocks as tall as
// in the nested tree before it (measured on 0.48.22: the numbers below); a long note that
// wrapped not kept at its old height after the window got wider; the archive drawn the same
// way; what screen readers learn about the rows; and the side panel, which shows the whole
// tree and starts at its own window.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  removeTempDirs,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

const WINDOWS = 60;
// As many as the archive keeps at first.
const ARCHIVED = 20;
const TABS = 10;
const NOTE = 'A long note that wraps over several lines in a narrow window. '.repeat(8);

let s;

before(async () => {
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  const windowsOf = (prefix, count) =>
    Array.from({ length: count }, (_, w) => ({
      id: `${prefix}${w}`,
      tabs: Array.from({ length: TABS }, (_, i) => ({
        id: `${prefix}${w}t${i}`,
        url: `https://site${i}.example.com/${prefix}${w}-${i}`,
        title: `${prefix === 'a' ? 'Old' : 'Story'} ${w}-${i}`,
      })),
    }));
  const backup = backupOf([...windowsOf('w', WINDOWS), ...windowsOf('a', ARCHIVED)]);
  // Archived one after the other: the archive shows the newest first, a0 last.
  backup.nodes.forEach((node, index) => {
    if (node.type === 'window' && node.id.startsWith('a')) node.archivedAt = 1000 + index;
  });
  // A long note at the top level, in the middle of the list.
  backup.nodes[0].children.splice(WINDOWS / 2, 0, 'note');
  backup.nodes.push({ id: 'note', type: 'note', text: NOTE, children: [], parentId: 'root' });
  await s.send({ type: 'import', data: backup });
  await until(async () => (await s.nodes()).length > (WINDOWS + ARCHIVED) * (TABS + 1), {
    timeout: 60000,
    every: 500,
  });
  // The interface in English: the test looks for its labels.
  await s.setStorage({ language: 'en' });
  await s.closeViews();
});
after(async () => {
  await s?.close();
  removeTempDirs();
});

/** Waits for a check to hold, and fails the test if it does not in time. */
async function until(check, options) {
  assert.ok(await waitFor(check, options), String(check));
}

/** A tree view, once its rows are there. */
async function openTree({ width = 500, height = 700 } = {}) {
  // The page the test reads the tree from opens first: opened later, its tab would come to
  // the front over the tree's, and a drag in a tab behind does not scroll.
  await s.control();
  const tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width, height });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree .row');
  return tree;
}

const frame = (page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));

/** The id of the entry with a title (a tab) or the window of a tab with that title. */
async function idOf(title, { window = false } = {}) {
  const tab = (await s.nodes()).find((node) => node.title === title);
  return window ? tab.parentId : tab.id;
}

// How far apart two windows of 10 tabs each were in the nested tree (0.48.22, 500 × 700).
const WINDOW_BLOCK = 289.52;

test('window blocks are as tall as in the nested tree before', { timeout: 60000 }, async () => {
  const ids = [];
  for (let w = 0; w < 3; w++) ids.push(await idOf(`Story ${w}-0`, { window: true }));
  const tree = await openTree();
  await frame(tree);
  const tops = await tree.evaluate(
    (all) =>
      all.map((id) => document.querySelector(`.row[data-id="${id}"]`).getBoundingClientRect().top),
    ids,
  );
  await tree.close();
  for (let i = 1; i < ids.length; i++) {
    const apart = tops[i] - tops[i - 1];
    assert.ok(
      Math.abs(apart - WINDOW_BLOCK) < 0.5,
      `window ${i}: ${apart} px below the one before, in the nested tree ${WINDOW_BLOCK}`,
    );
  }
});

// A jump puts a tab together with its window if both fit. In the virtual list the rows are
// siblings, so the tab's window was not found and the tab landed in the middle. Where the
// nested tree put them (0.48.22, 500 × 700): the tab's top and its window's top.
const JUMP_PLACES = [263.16, 160.78];

test(
  'a jump to a tab lands where it did in the nested tree before',
  { timeout: 60000 },
  async () => {
    const tab = await idOf('Story 20-3');
    const windowId = await idOf('Story 20-3', { window: true });
    const places = async () => {
      const tree = await openTree();
      await tree.type('.search input', 'Story 20-3');
      // The matches in the whole tree, not alone: the jump has a way to go.
      const mode = await tree.waitForSelector('.search button.mode[aria-pressed]');
      const inContext = () => mode.evaluate((button) => button.getAttribute('aria-pressed'));
      const was = await inContext();
      if (was === 'false') await mode.click();
      await until(async () => (await inContext()) === 'true');
      await tree.focus('.search input');
      await tree.keyboard.press('Enter');
      await tree.waitForSelector(`.row.current-hit[data-id="${tab}"]`);
      await frame(tree);
      const found = await tree.evaluate(
        (ids) =>
          ids.map(
            (id) => document.querySelector(`.row[data-id="${id}"]`)?.getBoundingClientRect().top,
          ),
        [tab, windowId],
      );
      // As it was, for the tests after this one.
      if (was === 'false') {
        await mode.click();
        await until(async () => (await inContext()) === 'false');
      }
      await tree.close();
      return found;
    };
    const found = await places();
    assert.ok(found[1] > 0 && found[1] < found[0], `the window's row is in view (${found})`);
    for (const i of [0, 1]) {
      assert.ok(
        Math.abs(found[i] - JUMP_PLACES[i]) < 2,
        `${i === 0 ? 'the tab' : 'its window'} at ${found[i]} px, in the nested tree at ${JUMP_PLACES[i]} px`,
      );
    }
    assert.deepEqual(s.errors, []);
  },
);

test(
  'a wrapped note out of view does not keep its height after the window got wider',
  {
    timeout: 60000,
  },
  async () => {
    const tree = await openTree();
    const note = async () =>
      tree.evaluate(() => {
        const row = document.querySelector('.row[data-id] .note-text')?.closest('li');
        return row ? row.getBoundingClientRect().height : undefined;
      });
    // Scrolled to the note: drawn and measured, many lines tall.
    await tree.evaluate(async () => {
      for (let i = 0; i < 50 && !document.querySelector('.note-text'); i++) {
        window.scrollBy(0, 600);
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      }
    });
    await until(async () => (await note()) > 60);
    const tall = await note();
    // Away from it, then wider: the note is no longer in the page.
    await tree.evaluate(() => window.scrollTo(0, 0));
    await until(async () => (await note()) === undefined);
    const before = await tree.evaluate(() => document.documentElement.scrollHeight);
    await tree.setViewport({ width: 1400, height: 700 });
    await frame(tree);
    await frame(tree);
    const after = await tree.evaluate(() => document.documentElement.scrollHeight);
    assert.ok(
      before - after > tall / 3,
      `the list got shorter by the note's old extra height (${before} → ${after}, note ${tall})`,
    );
    // Drawn again, it is measured at its new height.
    await tree.evaluate(async () => {
      for (let i = 0; i < 50 && !document.querySelector('.note-text'); i++) {
        window.scrollBy(0, 600);
        await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      }
    });
    await until(async () => (await note()) !== undefined);
    assert.ok((await note()) < tall, 'the note is lower in the wider window');
    await tree.close();
  },
);

test(
  'the archive is drawn as the list: only the rows near the view',
  { timeout: 60000 },
  async () => {
    const tree = await openTree();
    await tree.click('.archive .toggle');
    const archived = () => tree.$$eval('.archive .tree .row[data-id]', (all) => all.length);
    await until(async () => (await archived()) > 0);
    const all = ARCHIVED * (TABS + 1);
    assert.ok(
      (await archived()) < all / 2,
      `only some archived rows (${await archived()} of ${all})`,
    );
    // Scrolled to the end: the last archived rows are drawn there.
    await tree.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const last = await idOf(`Old 0-${TABS - 1}`);
    await until(async () =>
      tree.evaluate(
        (id) => Boolean(document.querySelector(`.archive .row[data-id="${id}"]`)),
        last,
      ),
    );
    assert.deepEqual(s.errors, []);
    await tree.close();
  },
);

test(
  'screen readers learn the same about the rows as in the nested tree before',
  {
    timeout: 60000,
  },
  async () => {
    const rows = async () => {
      const tree = await openTree();
      await frame(tree);
      const cdp = await tree.createCDPSession();
      const property = (node, name) => node.properties?.find((p) => p.name === name)?.value.value;
      // The first rows in the order of the page, as the accessibility tree has them.
      const items = [];
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeIds } = await cdp.send('DOM.querySelectorAll', {
        nodeId: root.nodeId,
        selector: 'main ul.tree [role="treeitem"]',
      });
      for (const nodeId of nodeIds.slice(0, 40)) {
        const { nodes } = await cdp.send('Accessibility.getPartialAXTree', {
          nodeId,
          fetchRelatives: false,
        });
        const node = nodes[0];
        items.push({
          role: node.role?.value,
          name: node.name?.value,
          level: property(node, 'level'),
          expanded: property(node, 'expanded'),
          selected: property(node, 'selected'),
        });
      }
      const { nodes } = await cdp.send('Accessibility.getFullAXTree');
      const gaps = nodes.filter((node) => !node.ignored && node.role?.value === 'listitem').length;
      await tree.close();
      return { items, gaps };
    };
    const { items, gaps } = await rows();
    assert.equal(items.length, 40);
    // First the browser's own window (its tabs depend on the browser), then the imported
    // ones, each with its tabs below it, as the nested tree had them.
    for (const item of items) {
      assert.equal(item.role, 'treeitem');
      assert.equal(item.selected, false);
    }
    const start = items.findIndex((item) => item.name?.startsWith('site0.example.com'));
    assert.ok(start > 0, 'the imported windows follow');
    const expected = [0, 1].flatMap((w) => [
      {
        role: 'treeitem',
        name: 'site0.example.com · site1.example.com +8 10 tabs',
        level: 1,
        expanded: true,
        selected: false,
      },
      ...Array.from({ length: TABS }, (_, i) => ({
        role: 'treeitem',
        name: `Story ${w}-${i}`,
        level: 2,
        // A tab has no children: nothing to expand.
        expanded: undefined,
        selected: false,
      })),
    ]);
    assert.deepEqual(items.slice(start, start + expected.length), expected);
    assert.equal(gaps, 0, 'the gaps are not read out');
  },
);

// The page's scroll padding (rows reached by keys stop below the top) applied also to the
// toolbar, which stays in place within it: each focus there (the ⋯ menu opening or closing,
// the search) scrolled the list up by half its height.
test(
  'the list stays where it is while the ⋯ menu opens and closes, and for the search',
  { timeout: 60000 },
  async () => {
    const tree = await openTree();
    try {
      await tree.bringToFront();
      const middle = async () => {
        await tree.evaluate(() =>
          window.scrollTo(0, Math.round(document.documentElement.scrollHeight / 2)),
        );
        await frame(tree);
        await frame(tree);
        return tree.evaluate(() => window.scrollY);
      };
      const stays = async (what, at) => {
        await frame(tree);
        await frame(tree);
        const now = await tree.evaluate(() => window.scrollY);
        assert.equal(now, at, `${what}: the list moved from ${at} to ${now} px`);
      };
      const menuOpen = () => tree.$('.menu-items[role="menu"]');

      let at = await middle();
      assert.ok(at > 2000, `scrolled into the middle (${at} px)`);
      // With the mouse: the first entry gets the focus.
      await tree.click('.menu-button');
      await tree.waitForSelector('.menu-items [role="menuitemcheckbox"]:focus');
      await stays('opened with the mouse', at);
      // Esc: the focus goes back to the button.
      await tree.keyboard.press('Escape');
      await tree.waitForSelector('.menu-button:focus');
      assert.equal(await menuOpen(), null, 'closed');
      await stays('closed with Esc', at);

      // With the keyboard, on the button.
      at = await middle();
      await tree.focus('.menu-button');
      await stays('the button focused', at);
      await tree.keyboard.press('Enter');
      await tree.waitForSelector('.menu-items [role="menuitemcheckbox"]:focus');
      await stays('opened with Enter', at);
      await tree.keyboard.press('Escape');
      await tree.waitForSelector('.menu-button:focus');
      await stays('closed with Esc after Enter', at);

      // An entry that does nothing to the tree: the menu closes, the focus goes back.
      at = await middle();
      await tree.click('.menu-button');
      await tree.waitForSelector('.menu-items [role="menuitemcheckbox"]:focus');
      const backupNow = await tree.waitForSelector('.menu-items ::-p-text(Back up now)');
      await backupNow.click();
      await until(async () => (await menuOpen()) === null);
      await stays('an entry chosen', at);

      // The search field in the same top.
      at = await middle();
      await tree.focus('.search input');
      await stays('the search focused', at);
      assert.deepEqual(s.errors, []);
    } finally {
      await tree.close();
    }
  },
);

// The side panel showed only the window it was in, since the nested tree took seconds to
// draw there; with the virtual list it shows the whole tree, and starts at its own window.
test(
  'the side panel shows the whole tree, starting at its own window',
  { timeout: 60000 },
  async () => {
    // A window at the end of the list, far below the first ones.
    const windowId = await s.run(
      (url) => chrome.windows.create({ url, focused: true }).then((w) => w.id),
      `${s.base}/options.html`,
    );
    let windowNode;
    await until(async () => {
      windowNode = (await s.nodes()).find(
        (node) => node.type === 'window' && node.chromeWindowId === windowId,
      );
      return windowNode !== undefined;
    });
    await s.run(
      (id, url) => chrome.tabs.create({ windowId: id, url }),
      windowId,
      `${s.base}/tree.html?panel=1`,
    );
    const target = await s.browser.waitForTarget((t) => t.url().includes('tree.html?panel=1'));
    const panel = await target.page();
    panel.on('pageerror', (error) => s.errors.push(`panel: ${error.message}`));
    await panel.waitForSelector('.tree .row');
    // At its own window: the window's row is in view, far down the list.
    await until(async () =>
      panel.evaluate((id) => {
        const top = document.querySelector(`.row[data-id="${id}"]`)?.getBoundingClientRect().top;
        return top !== undefined && top >= 0 && top < window.innerHeight && window.scrollY > 5000;
      }, windowNode.id),
    );
    // The whole tree, drawn as in Tab-Bat's window: the archive, only some rows, all the height.
    const shown = await panel.evaluate(() => ({
      rows: document.querySelectorAll('.tree .row[data-id]').length,
      archive: document.querySelector('.archive') !== null,
      height: document.documentElement.scrollHeight,
    }));
    assert.ok(shown.archive, 'the archive is there');
    assert.ok(shown.rows < (WINDOWS * (TABS + 1)) / 3, `only some rows (${shown.rows})`);
    assert.ok(shown.height > WINDOWS * WINDOW_BLOCK, `as tall as the whole tree (${shown.height})`);
    // The other windows are there too.
    await panel.evaluate(() => window.scrollTo(0, 0));
    const first = await idOf('Story 0-0', { window: true });
    await until(async () =>
      panel.evaluate((id) => Boolean(document.querySelector(`.row[data-id="${id}"]`)), first),
    );
    assert.deepEqual(s.errors, []);
    await panel.close();
    await s.run((id) => chrome.windows.remove(id), windowId);
  },
);

// Last: it moves a window, and the tests above read the tree as it was made.
test(
  'a real drag across many rows: the list scrolls, the window lands far below',
  {
    timeout: 120000,
  },
  async () => {
    const dragged = await idOf('Story 1-0', { window: true });
    const rootOrder = async () => (await s.nodes()).find((node) => node.id === 'root').children;
    const tabs = (await s.nodes()).filter((node) => node.parentId === dragged).map((n) => n.id);
    const tree = await openTree();
    // Each step says what did not happen when it fails, not only "false".
    const step = async (what, check) => {
      assert.ok(await waitFor(check), `${what} did not happen`);
    };
    try {
      await tree.bringToFront();
      // A press before the page has the focus and its rows are laid out is not taken as the
      // start of a drag on a slow machine (a CI runner).
      await step('the tree page getting the focus', () => tree.evaluate(() => document.hasFocus()));
      await frame(tree);
      await tree.evaluate(() => {
        window.dragStarts = 0;
        document.addEventListener('dragstart', () => window.dragStarts++, true);
      });
      const start = await tree.$eval(`.row[data-id="${dragged}"] .main`, (element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.left + 60, y: rect.top + rect.height / 2 };
      });
      await tree.mouse.move(start.x, start.y);
      await frame(tree);
      await tree.mouse.down();
      // Past the browser's drag threshold at the pace of a hand, not in one jump.
      for (let i = 1; i <= 10; i++) {
        await tree.mouse.move(start.x, start.y + 4 * i);
        await sleep(30);
      }
      await step('the browser starting a drag ("dragstart")', () =>
        tree.evaluate(() => window.dragStarts > 0),
      );
      await step('the window and its tabs dimmed as one block', () =>
        tree.evaluate(
          (ids) =>
            ids.every((id) =>
              document.querySelector(`.row[data-id="${id}"]`)?.matches('.dragging'),
            ),
          [dragged, ...tabs],
        ),
      );
      // Held at the bottom edge: the browser scrolls the list, rows are drawn as they come.
      for (let i = 0; i < 60; i++) {
        await tree.mouse.move(start.x, 690 + (i % 2));
        await sleep(50);
      }
      // Out of the edge, and the list still: the browser scrolls on a timer while the pointer
      // is held there, also between two moves. A row measured while it still scrolls is
      // somewhere else at the drop (on a slow machine, a CI runner), and a window dropped onto
      // the middle of a window row merges into it.
      await tree.mouse.move(start.x, 350, { steps: 3 });
      let last = -1;
      await step('the list standing still after the pointer left the edge', async () => {
        await frame(tree);
        await frame(tree);
        const now = await tree.evaluate(() => window.scrollY);
        const still = now === last;
        last = now;
        return still;
      });
      const scrolled = await tree.evaluate(() => window.scrollY);
      assert.ok(scrolled > 1500, `the list scrolled while dragging (${scrolled} px)`);
      // The dragged row stays in the page far above the view: its drag goes on.
      assert.ok(await tree.$(`.row[data-id="${dragged}"].dragging`), 'the dragged row is kept');

      // Onto the upper edge of a window row in view: the window goes before it.
      const target = await tree.evaluate(() => {
        for (const row of document.querySelectorAll('.tree li.window-item > .row')) {
          const rect = row.getBoundingClientRect();
          if (rect.top > 250 && rect.bottom < 600) {
            return { id: row.dataset.id, x: rect.left + 60, y: rect.top + 3 };
          }
        }
        return undefined;
      });
      assert.ok(target, 'a window row in view');
      // From above, at the pace of a hand: the browser sends the next "dragover" only after the
      // last, and a place holds a few pixels past its border. Coming from below, over the
      // middle of the row, "into" it would still hold here, and the drop would merge the two.
      for (const y of [target.y - 16, target.y - 8]) {
        await tree.mouse.move(target.x, y);
        await sleep(50);
      }
      for (let i = 0; i < 10; i++) {
        await tree.mouse.move(target.x, target.y + (i % 2));
        await sleep(50);
      }
      // The gap above the row is one place, marked below the last row of the block before.
      const marked = () =>
        tree.evaluate(() =>
          [...document.querySelectorAll('.row.drop-before, .row.drop-inside, .row.drop-after')].map(
            (row) => `${row.className.match(/drop-\w+/)[0]} ${row.dataset.id}`,
          ),
        );
      const above = await tree.evaluate((id) => {
        const rows = [...document.querySelectorAll('.tree .row[data-id]')].map((r) => r.dataset.id);
        return rows[rows.indexOf(id) - 1];
      }, target.id);
      assert.deepEqual(await marked(), [`drop-after ${above}`], 'the gap above the row is marked');
      await tree.mouse.up();
      // Where it was marked, nowhere else.
      const landed = async () => {
        const order = await rootOrder();
        return order.includes(dragged) && order.indexOf(dragged) === order.indexOf(target.id) - 1;
      };
      if (!(await waitFor(landed, { soft: true }))) {
        const node = (await s.nodes()).find((n) => n.id === dragged);
        assert.fail(
          `the window did not land before ${target.id}: ${
            node ? `it is in ${node.parentId}` : 'it was merged into another'
          }, the list is ${(await rootOrder()).join(' ')}`,
        );
      }
      await step(
        'the dimming ending after the drop',
        async () => (await tree.$$('.row.dragging')).length === 0,
      );
      assert.deepEqual(s.errors, []);
    } finally {
      // Whatever happened: no drag left open that could still drop later (Escape ends it
      // without a drop).
      await tree.keyboard.press('Escape').catch(() => {});
      await tree.mouse.up().catch(() => {});
      await tree.close().catch(() => {});
    }
  },
);
