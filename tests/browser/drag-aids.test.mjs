// The helps for dragging in the tree: the gap between two rows as one place with one mark, the
// label at the pointer (away from the system's cursor) and what screen readers hear, a 3 px
// mark, grayed-out places with the label saying why, the level at the end of a block by the
// pointer's horizontal place, a collapsed window opening while the pointer rests on it, the
// even scrolling at the edge and the compact drag image; and the two settings under
// Appearance, the preview at the landing spot (a copy or a placeholder) and the landing block.
// Drag events are made in the page (`syntheticDrag`), so that the browser's own scrolling
// plays no part; real mouse drags check the gap, the label and the preview as a hand would do
// it. Firefox: firefox.test.mjs.
// covers: src/entrypoints/tree/drag-aids.svelte.ts, src/entrypoints/tree/drag-chip.ts
// covers: src/entrypoints/tree/DropGhost.svelte, src/entrypoints/tree/DropLabel.svelte
// covers: src/lib/tree/drop-place.ts, src/lib/tree/drop-target.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  removeTempDirs,
  sleep,
  syntheticDrag,
  tempDir,
  waitFor,
} from './lib.mjs';

const FILLERS = 25;

let s;
/**
 * The ids the import gave, by the names used here: tabs by their title, the windows by one
 * of their tabs.
 */
const ID = {};
const TITLES = {
  get: 'Getting started',
  rel: 'Release notes',
  wea: 'Weather forecast',
  len: 'Lentil curry',
  sour: 'Sourdough bread',
  rust: 'The Rust Programming Language',
  rain: 'Rain radar',
  pol: 'Pollen count',
  r1: 'Bat',
};
const WINDOW_OF = { research: 'get', reading: 'r1', f1: 'f1t0', old: 'o1' };

before(async () => {
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  const tab = (id, title) => ({ id, url: `https://example.com/${id}`, title });
  const backup = backupOf([
    {
      id: 'research',
      name: 'Research',
      tabs: [
        tab('get', 'Getting started'),
        tab('rel', 'Release notes'),
        tab('wea', 'Weather forecast'),
        tab('len', 'Lentil curry'),
        tab('sour', 'Sourdough bread'),
        tab('rust', 'The Rust Programming Language'),
      ],
    },
    { id: 'reading', name: 'Reading list', tabs: [tab('r1', 'Bat'), tab('r2', 'Hiking trails')] },
    ...Array.from({ length: FILLERS }, (_, w) => ({
      id: `f${w}`,
      tabs: Array.from({ length: 6 }, (_, i) => tab(`f${w}t${i}`, `Story ${w}-${i}`)),
    })),
    { id: 'old', tabs: [tab('o1', 'Old page')] },
  ]);
  // Two tabs below "Weather forecast", the reading list collapsed, one window archived.
  const node = (id) => backup.nodes.find((one) => one.id === id);
  for (const child of [tab('rain', 'Rain radar'), tab('pol', 'Pollen count')]) {
    backup.nodes.push({
      ...child,
      type: 'tab',
      children: [],
      parentId: 'wea',
      chromeTabId: null,
      pinned: false,
      active: false,
    });
    node('wea').children.push(child.id);
  }
  node('reading').collapsed = true;
  node('old').archivedAt = 1000;
  await s.send({ type: 'import', data: backup });
  await until(async () => (await s.nodes()).length > FILLERS * 7 + 12, {
    timeout: 60000,
    every: 500,
  });
  const nodes = await s.nodes();
  const byTitle = (title) => nodes.find((one) => one.type === 'tab' && one.title === title);
  for (const [name, title] of Object.entries(TITLES)) ID[name] = byTitle(title).id;
  ID.f1t0 = byTitle('Story 1-0').id;
  ID.o1 = byTitle('Old page').id;
  for (const [name, child] of Object.entries(WINDOW_OF)) {
    ID[name] = nodes.find((one) => one.id === ID[child]).parentId;
  }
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

/** A tree view with these settings for dragging (else their defaults), once its rows are there. */
async function openTree(settings = {}) {
  await s.setStorage({ dropPreview: 'off', dropBlock: 'off', ...settings });
  await s.control();
  const tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.setViewport({ width: 420, height: 560 });
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector('.tree .row');
  await tree.bringToFront();
  await syntheticDrag(tree);
  return tree;
}

const parentAndPlace = async (id) => {
  const nodes = await s.nodes();
  const node = nodes.find((one) => one.id === id);
  const parent = nodes.find((one) => one.id === node.parentId);
  return { parent: parent.id, siblings: parent.children };
};

/** Puts a tab back where it was, for the tests after. */
async function putBack(id, beforeId) {
  await s.send({ type: 'move', nodeId: id, targetId: beforeId, position: 'before' });
  await until(async () => {
    const { siblings } = await parentAndPlace(id);
    return siblings.indexOf(id) === siblings.indexOf(beforeId) - 1;
  });
}

const label = (tree) =>
  tree.evaluate(() => document.querySelector('[data-drop-label]')?.textContent.trim());
/** Where the dot of the line mark beside a row is centred (its line's start), in the view. */
const dotLeft = (tree, id) =>
  tree.$eval(
    `.row[data-id="${id}"]`,
    (row) => row.parentElement.querySelector('.drop-line').getBoundingClientRect().left,
  );
/** Where the icons of a row's level start: its button, right of the chevron's room. */
const iconLeft = (tree, id) =>
  tree.$eval(`.row[data-id="${id}"] .main`, (main) => main.getBoundingClientRect().left);

const announced = (tree) =>
  tree.evaluate(() => document.querySelector('[data-drop-announce]')?.textContent.trim());

test(
  'the gap as one place, the label away from the cursor, a 3 px mark, grayed out',
  { timeout: 60000 },
  async () => {
    const tree = await openTree();
    await tree.evaluate((id) => window.__drag.start(id), ID.rel);
    // The top of "Sourdough bread" is the gap below "Lentil curry": one mark, in the gap.
    await tree.evaluate((id) => window.__drag.over(id, 0.1), ID.sour);
    const mark = await tree.$eval(`.row[data-id="${ID.len}"]`, (row) => {
      const line = row.parentElement.querySelector('.drop-line');
      const rect = line.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      return {
        after: row.classList.contains('drop-after'),
        inRow: row.contains(line),
        height: rect.height,
        middle: (rect.top + rect.bottom) / 2 - box.bottom,
      };
    });
    assert.ok(mark.after, 'after "Lentil curry"');
    assert.equal(mark.inRow, false, 'beside the row, not inside the dimmed row');
    assert.equal(mark.height, 3, 'the mark is 3 px');
    assert.ok(Math.abs(mark.middle) <= 0.5, `centred on the border (${mark.middle})`);
    assert.equal(await tree.$(`.row[data-id="${ID.sour}"].drop-before`), null, 'one mark only');
    // The bottom of "Lentil curry" is the same place.
    await tree.evaluate((id) => window.__drag.over(id, 0.9), ID.len);
    assert.ok(await tree.$(`.row[data-id="${ID.len}"].drop-after`));
    assert.equal(await label(tree), 'After ›Lentil curry‹');
    assert.equal(await announced(tree), 'After ›Lentil curry‹');
    // The label starts right of the pointer (60 px into the row), clear of the box and "+" of
    // the system's cursor, and below it.
    const placed = await tree.$eval(`.row[data-id="${ID.len}"]`, (row) => {
      const rect = row.getBoundingClientRect();
      const box = document.querySelector('[data-drop-label]').getBoundingClientRect();
      return { right: box.left - (rect.left + 60), down: box.top - (rect.top + rect.height * 0.9) };
    });
    assert.ok(placed.right >= 26 && placed.right <= 30, `right of the pointer (${placed.right})`);
    assert.ok(placed.down >= 28 && placed.down <= 32, `below the pointer (${placed.down})`);
    // Into a row in its middle; the label names it.
    await tree.evaluate((id) => window.__drag.over(id, 0.5), ID.sour);
    assert.equal(await label(tree), 'Into ›Sourdough bread‹');
    // The archive's heading takes nothing: grayed out, and the label says why.
    const greyed = await tree.$eval(
      '[data-archive-head]',
      (head) => getComputedStyle(head).opacity,
    );
    assert.equal(Number(greyed).toFixed(2), '0.38');
    await tree.evaluate(() => window.__drag.overElement('[data-archive-head]'));
    assert.equal(await label(tree), 'Not into the archive');
    assert.ok(await tree.$('[data-drop-label].refused'), 'in gray');
    // Back over a row: the label says where again.
    await tree.evaluate((id) => window.__drag.over(id, 0.9), ID.len);
    assert.equal(await label(tree), 'After ›Lentil curry‹');
    await tree.evaluate((id) => window.__drag.drop(id, 0.9), ID.len);
    await until(async () => {
      const { siblings } = await parentAndPlace(ID.rel);
      return siblings.indexOf(ID.rel) === siblings.indexOf(ID.len) + 1;
    });
    assert.equal(await tree.$('[data-drop-label]'), null, 'the label goes with the drop');
    await putBack(ID.rel, ID.wea);

    // A window dragged: the tabs take nothing and are grayed out, the windows are not.
    await tree.evaluate((id) => window.__drag.start(id), ID.f1);
    await tree.evaluate((id) => window.__drag.over(id, 0.1), ID.reading);
    const rows = await tree.$$eval('.tree .row[data-id]', (all) =>
      all.map((row) => ({ id: row.dataset.id, greyed: row.classList.contains('greyed') })),
    );
    const of = (id) => rows.find((row) => row.id === id);
    assert.ok(of(ID.get)?.greyed, 'a tab is grayed out');
    assert.ok(!of(ID.research)?.greyed && !of(ID.reading)?.greyed, 'windows are not');
    assert.ok(!of(ID.f1)?.greyed, 'the dragged window is only dimmed');
    await tree.evaluate(() => window.__drag.end());
    await until(async () => (await tree.$$('.row.greyed')).length === 0);
    assert.deepEqual(s.errors, []);
    await tree.close();
  },
);

test('the level at the end of a block, by the pointer', { timeout: 60000 }, async () => {
  const tree = await openTree();
  await tree.evaluate((id) => window.__drag.start(id), ID.get);
  // Below "Pollen count", the last tab below "Weather forecast": right, as its last child.
  await tree.evaluate((id) => window.__drag.over(id, 0.9, 200), ID.pol);
  assert.equal(await label(tree), 'Below ›Weather forecast‹, last');
  const own = await tree.$eval(`.row[data-id="${ID.pol}"]`, (row) => ({
    shift: row.parentElement.style.getPropertyValue('--end-shift'),
    marks: row.parentElement.querySelectorAll('.drop-line').length,
    others: document.querySelectorAll('.drop-ring').length,
  }));
  assert.deepEqual(own, { shift: '', marks: 1, others: 0 }, 'one mark at its level, no ring');
  assert.ok(
    Math.abs((await dotLeft(tree, ID.pol)) - (await iconLeft(tree, ID.pol))) <= 4,
    'the dot at the icons of its level',
  );
  // Left of its icon (the row has no chevron: it starts at its icon): one level up, after
  // "Weather forecast"; the mark starts a level further left, at that level's icons.
  await tree.evaluate((id) => window.__drag.over(id, 0.9, -8), ID.pol);
  assert.equal(await label(tree), 'After ›Weather forecast‹');
  const up = await tree.$eval(`.row[data-id="${ID.pol}"]`, (row) => ({
    after: row.classList.contains('drop-after'),
    shift: row.parentElement.style.getPropertyValue('--end-shift'),
  }));
  assert.ok(up.after, 'the mark is below "Pollen count"');
  assert.equal(up.shift, '-1.05rem');
  const dot = await dotLeft(tree, ID.pol);
  const icon = await iconLeft(tree, ID.wea);
  assert.ok(Math.abs(dot - icon) <= 4, `at the icons of "Weather forecast" (${dot}, ${icon})`);
  // Over its icon, past the few pixels the place holds still for: its own level again, as the
  // icon is where that level starts.
  await tree.evaluate((id) => window.__drag.over(id, 0.9, 10), ID.pol);
  assert.equal(await label(tree), 'Below ›Weather forecast‹, last');
  await tree.evaluate((id) => window.__drag.drop(id, 0.9, -8), ID.pol);
  await until(async () => {
    const { parent, siblings } = await parentAndPlace(ID.get);
    return parent === ID.research && siblings.indexOf(ID.get) === siblings.indexOf(ID.wea) + 1;
  });
  await putBack(ID.get, ID.rel);
  assert.deepEqual(s.errors, []);
  await tree.close();
});

test(
  'the level at the end of a block: over the indent, two levels up',
  { timeout: 60000 },
  async () => {
    // "Release notes" as the last entry of a block three deep: inside "Pollen count", which is
    // inside "Weather forecast".
    await s.send({ type: 'move', nodeId: ID.rel, targetId: ID.pol, position: 'inside' });
    await until(async () => (await parentAndPlace(ID.rel)).parent === ID.pol);
    const tree = await openTree();
    await until(async () => Boolean(await tree.$(`.row[data-id="${ID.rel}"]`)));
    await tree.evaluate((id) => window.__drag.start(id), ID.get);
    const row = await tree.$eval(`.row[data-id="${ID.rel}"]`, (element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, y: rect.bottom - 2 };
    });
    // Over its icon (it has no chevron: the row starts at its icon): its own level, last in
    // "Pollen count".
    await tree.evaluate(({ left, y }) => window.__drag.overPoint(left + 3, y), row);
    assert.equal(await label(tree), 'Below ›Pollen count‹, last');
    // Over the indent left of the row (the pointer is no longer over the row): one level up,
    // after "Pollen count", the last in its parent; one indent further left, two levels up.
    const beside = (dx) =>
      tree.evaluate(
        ({ left, y }, x) => {
          const element = document.elementFromPoint(left + x, y);
          window.__drag.overPoint(left + x, y);
          return element.closest('.row') === null;
        },
        row,
        dx,
      );
    assert.ok(await beside(-6), 'the pointer is beside the row, over its indent');
    assert.equal(await label(tree), 'Below ›Weather forecast‹, last');
    assert.ok(await beside(-23));
    assert.equal(await label(tree), 'After ›Weather forecast‹');
    await tree.evaluate(({ left, y }) => window.__drag.dropPoint(left - 23, y), row);
    await until(async () => {
      const { parent, siblings } = await parentAndPlace(ID.get);
      return parent === ID.research && siblings.indexOf(ID.get) === siblings.indexOf(ID.wea) + 1;
    });
    // Back as before: "Release notes" before "Weather forecast", "Getting started" before it.
    await putBack(ID.rel, ID.wea);
    await putBack(ID.get, ID.rel);
    assert.deepEqual(s.errors, []);
    await tree.close();
  },
);

test(
  'the line of the gap starts at the icons of the level the entries land on',
  { timeout: 60000 },
  async () => {
    const tree = await openTree();
    const at = async (markId, levelId) => {
      const dot = await dotLeft(tree, markId);
      const icon = await iconLeft(tree, levelId);
      assert.ok(Math.abs(dot - icon) <= 4, `${markId}: dot ${dot}, icons ${icon}`);
    };
    await tree.evaluate((id) => window.__drag.start(id), ID.rel);
    // Level 3: between "Rain radar" and "Pollen count", below "Weather forecast".
    await tree.evaluate((id) => window.__drag.over(id, 0.1), ID.pol);
    assert.equal(await label(tree), 'After ›Rain radar‹');
    await at(ID.rain, ID.pol);
    // Level 2, below an expanded entry: above "Lentil curry" at the left, below "Pollen count"
    // at the level of "Lentil curry".
    await tree.evaluate((id) => window.__drag.over(id, 0.1, 4), ID.len);
    assert.equal(await label(tree), 'After ›Weather forecast‹');
    await at(ID.pol, ID.len);
    const leaf = await iconLeft(tree, ID.pol);
    assert.ok((await dotLeft(tree, ID.pol)) < leaf - 10, 'a level left of the deeper rows');
    await tree.evaluate(() => window.__drag.end());
    // Level 1: a window between two windows, below the block of the one above.
    await tree.evaluate((id) => window.__drag.start(id), ID.f1);
    await tree.evaluate((id) => window.__drag.over(id, 0.1), ID.reading);
    assert.equal(await label(tree), 'After ›Research‹');
    await at(ID.rust, ID.reading);
    await tree.evaluate(() => window.__drag.end());
    assert.deepEqual(s.errors, []);
    await tree.close();
  },
);

/** The rows shown as the landing block: each with its tint and the left of its bar. */
const blockRows = (tree) =>
  tree.$$eval('.tree li.flat.in-block', (items) =>
    items.map((item) => {
      const tint = item.querySelector('.block-tint');
      return {
        id: item.querySelector('.row')?.dataset.id,
        tint: tint ? getComputedStyle(tint).backgroundColor : undefined,
        bar: item.querySelector('.block-bar')?.getBoundingClientRect().left,
      };
    }),
  );

test(
  'the landing block, tinted: shown after a short rest, not during a quick pass',
  { timeout: 60000 },
  async () => {
    const tree = await openTree({ dropBlock: 'tint' });
    const ids = async () => (await blockRows(tree)).map((one) => one.id);
    await tree.evaluate((id) => window.__drag.start(id), ID.rel);
    // Before "Sourdough bread": the window "Research" holds the place; not shown at once.
    const early = await tree.evaluate(async (id) => {
      window.__drag.over(id, 0.1);
      await new Promise((done) => setTimeout(done, 40));
      return document.querySelectorAll('.tree li.flat.in-block').length;
    }, ID.sour);
    assert.equal(early, 0, 'not shown at once');
    await until(async () => (await ids()).includes(ID.research));
    const block = await blockRows(tree);
    for (const name of ['research', 'get', 'rel', 'wea', 'rain', 'pol', 'len', 'sour', 'rust']) {
      assert.ok(
        block.some((one) => one.id === ID[name]),
        `${name} is in it`,
      );
    }
    assert.ok(!block.some((one) => one.id === ID.reading), 'the next window is not');
    assert.ok(
      block.every((one) => one.tint && one.tint !== 'rgba(0, 0, 0, 0)'),
      `tinted (${block[0]?.tint})`,
    );
    assert.ok(
      block.every((one) => one.bar === undefined),
      'no bar',
    );
    // A quick pass into "Pollen count" and back: the block never changes on the way.
    const seen = await tree.evaluate(
      async (pol, sour) => {
        const shown = new Set();
        const look = () =>
          shown.add(
            [...document.querySelectorAll('.tree li.flat.in-block .row')]
              .map((row) => row.dataset.id)
              .join(','),
          );
        const wait = () => new Promise((done) => setTimeout(done, 20));
        window.__drag.over(pol, 0.5);
        for (let i = 0; i < 4; i++) {
          await wait();
          look();
        }
        window.__drag.over(sour, 0.1);
        for (let i = 0; i < 20; i++) {
          await wait();
          look();
        }
        return [...shown];
      },
      ID.pol,
      ID.sour,
    );
    assert.equal(seen.length, 1, `one block all along (${seen.length})`);
    assert.ok(seen[0].includes(ID.research));
    // Resting into "Pollen count": that entry alone, after the moment.
    await tree.evaluate((id) => window.__drag.over(id, 0.5), ID.pol);
    await until(async () => (await ids()).join() === ID.pol);
    await tree.evaluate(() => window.__drag.end());
    await until(async () => (await blockRows(tree)).length === 0);
    assert.deepEqual(s.errors, []);
    await tree.close();
  },
);

test(
  'the landing block as a bar at its indent, alone and with a light tint',
  { timeout: 60000 },
  async () => {
    for (const shown of ['bar', 'barTint']) {
      const tree = await openTree({ dropBlock: shown });
      await tree.evaluate((id) => window.__drag.start(id), ID.rel);
      await tree.evaluate((id) => window.__drag.over(id, 0.1), ID.sour);
      await until(async () => (await blockRows(tree)).some((one) => one.id === ID.research));
      const outer = await blockRows(tree);
      assert.ok(
        outer.every((one) => one.bar !== undefined),
        `${shown}: a bar on every row`,
      );
      const left = outer[0].bar;
      assert.ok(
        outer.every((one) => Math.abs(one.bar - left) < 0.5),
        'one straight bar',
      );
      if (shown === 'bar')
        assert.ok(
          outer.every((one) => one.tint === undefined),
          'no tint',
        );
      else
        assert.ok(
          outer.every((one) => one.tint !== undefined),
          'and a tint',
        );
      // Below "Pollen count", the last in "Weather forecast": the bar jumps a level right.
      await tree.evaluate((id) => window.__drag.over(id, 0.9), ID.pol);
      await until(async () => (await blockRows(tree))[0]?.id === ID.wea);
      const inner = await blockRows(tree);
      assert.deepEqual(
        inner.map((one) => one.id),
        [ID.wea, ID.rain, ID.pol],
      );
      const step = inner[0].bar - left;
      assert.ok(step > 12 && step < 22, `one indent further right (${step} px)`);
      await tree.evaluate(() => window.__drag.end());
      await until(async () => (await blockRows(tree)).length === 0);
      await tree.close();
    }
    assert.deepEqual(s.errors, []);
  },
);

/**
 * The preview of the dragged entries where they land, a copy or a placeholder: its place in
 * the view, or none.
 */
const ghostBox = (tree) =>
  tree.evaluate(() => {
    const ghost = document.querySelector('[data-drop-ghost]');
    if (!ghost) return undefined;
    const rect = ghost.getBoundingClientRect();
    const kind = ghost.querySelector('.kind');
    const box = ghost.querySelector('.ghost-row');
    const style = getComputedStyle(box);
    return {
      top: rect.top,
      bottom: rect.bottom,
      icon: kind?.getBoundingClientRect().left,
      left: box.getBoundingClientRect().left,
      look: kind
        ? `${kind.tagName} ${kind.className.replace(/\s*svelte-\S+/g, '')} ${kind.getAttribute('src') ?? ''}`
        : 'none',
      slot: {
        bar: `${style.borderLeftStyle} ${style.borderLeftWidth}`,
        background: style.backgroundColor,
        color: getComputedStyle(box.querySelector('.name')).color,
        text: getComputedStyle(document.body).color,
        icons: box.querySelectorAll('img, svg').length,
      },
      above: ghost.previousElementSibling?.querySelector('.row')?.dataset.id,
      below: ghost.nextElementSibling?.querySelector('.row')?.dataset.id,
      hidden: ghost.getAttribute('aria-hidden'),
      text: ghost.textContent.trim(),
    };
  });

for (const variant of ['preview', 'placeholder']) {
  test(
    `the ${variant} at the landing spot holds still while the pointer rests at its edges`,
    { timeout: 60000 },
    async () => {
      const tree = await openTree({ dropPreview: variant });
      const count = (await s.nodes()).length;
      await tree.evaluate((id) => window.__drag.start(id), ID.rel);
      const before = await tree.$eval(`.row[data-id="${ID.sour}"]`, (row) => {
        const rect = row.getBoundingClientRect();
        return { top: rect.top, height: rect.height };
      });
      // The top of "Sourdough bread": the copy goes in before it, and it moves down a row.
      await tree.evaluate((id) => window.__drag.over(id, 0.1), ID.sour);
      await until(async () => (await ghostBox(tree)) !== undefined);
      const ghost = await ghostBox(tree);
      assert.equal(ghost.above, ID.len);
      assert.equal(ghost.below, ID.sour);
      assert.equal(ghost.hidden, 'true', 'screen readers skip it');
      assert.equal(ghost.text, 'Release notes');
      if (variant === 'preview') {
        // The tab's own icon, as its row shows it: no window icon.
        const look = await tree.$eval(`.row[data-id="${ID.rel}"] .favicon`, (icon) => [
          icon.tagName,
          icon.className.includes('placeholder'),
          icon.getAttribute('src') ?? '',
        ]);
        const [tag, placeholder, src] = look;
        assert.ok(ghost.look.startsWith(tag), `the row's kind of icon (${ghost.look}, ${look})`);
        assert.equal(ghost.look.includes('placeholder'), placeholder);
        assert.ok(ghost.look.endsWith(` ${src}`), `the same address (${ghost.look})`);
        assert.equal(
          await tree.$eval('[data-drop-ghost]', (item) => item.querySelector('svg') === null),
          true,
          'no window icon',
        );
        assert.ok(Math.abs(ghost.icon - (await iconLeft(tree, ID.sour))) <= 2, 'at the icons');
      } else {
        // A slot, no entry: no icon, a solid bar at the landing indent, tinted, the name in
        // the accent color.
        assert.equal(ghost.look, 'none');
        assert.equal(ghost.slot.icons, 0, 'no icon');
        assert.equal(ghost.slot.bar, 'solid 3px');
        assert.notEqual(ghost.slot.background, 'rgba(0, 0, 0, 0)');
        assert.notEqual(ghost.slot.color, ghost.slot.text, 'the name not in the text color');
        const icons = await iconLeft(tree, ID.sour);
        assert.ok(
          Math.abs(ghost.left - icons) <= 6,
          `its bar at the level (${ghost.left}, ${icons})`,
        );
      }
      const moved = await tree.$eval(
        `.row[data-id="${ID.sour}"]`,
        (row) => row.getBoundingClientRect().top,
      );
      assert.ok(moved - before.top >= before.height - 2, 'the rows below make room');
      assert.ok(await tree.$(`.row[data-id="${ID.rel}"].dragging`), 'the dragged row stays');
      // The line mark is left out: the copy shows the place.
      const lines = await tree.$$eval('.drop-line', (all) =>
        all.filter((line) => getComputedStyle(line).display !== 'none'),
      );
      assert.equal(lines.length, 0, 'no line');
      // The browser says the pointer left "Sourdough bread" for the copy: the place stays.
      const middle = (ghost.top + ghost.bottom) / 2;
      await tree.evaluate((id, y) => window.__drag.leaveTo(id, 100, y), ID.sour, middle);
      assert.ok(await ghostBox(tree), 'still there after the leave');
      // Resting at its top and bottom edge, a pixel inside and outside, for a while.
      for (const y of [ghost.top + 1, ghost.top - 1, ghost.bottom - 1, ghost.bottom + 1]) {
        for (let i = 0; i < 6; i++) {
          await tree.evaluate((py) => window.__drag.overPoint(100, py), y + (i % 2) * 0.4);
          await sleep(25);
          const now = await ghostBox(tree);
          assert.ok(now, `the copy stays at ${y}`);
          assert.ok(Math.abs(now.top - ghost.top) < 0.5, `it does not move (${now.top})`);
          assert.equal(now.below, ID.sour);
        }
      }
      // Dropped on the copy: the tab lands where it was.
      await tree.evaluate((y) => window.__drag.dropPoint(100, y), middle);
      await until(async () => {
        const { siblings } = await parentAndPlace(ID.rel);
        return siblings.indexOf(ID.rel) === siblings.indexOf(ID.sour) - 1;
      });
      await until(async () => (await ghostBox(tree)) === undefined);
      assert.equal((await s.nodes()).length, count, 'nothing of the copy is stored');
      await putBack(ID.rel, ID.wea);
      assert.deepEqual(s.errors, []);
      await tree.close();
    },
  );
}

test(
  'the preview at the landing spot with the level by the pointer',
  { timeout: 60000 },
  async () => {
    const tree = await openTree({ dropPreview: 'preview' });
    await tree.evaluate((id) => window.__drag.start(id), ID.get);
    // Below "Pollen count", the last in "Weather forecast": the copy at its level.
    await tree.evaluate((id) => window.__drag.over(id, 0.9, 200), ID.pol);
    assert.equal(await label(tree), 'Below ›Weather forecast‹, last');
    await until(async () => (await ghostBox(tree)) !== undefined);
    const deep = await ghostBox(tree);
    assert.equal(deep.above, ID.pol);
    assert.ok(Math.abs(deep.icon - (await iconLeft(tree, ID.pol))) <= 2, 'at the third level');
    // Over the copy, left of the icons of "Weather forecast": one level up, same spot.
    const x = (await iconLeft(tree, ID.wea)) - 4;
    const y = (deep.top + deep.bottom) / 2;
    await tree.evaluate((px, py) => window.__drag.overPoint(px, py), x, y);
    assert.equal(await label(tree), 'After ›Weather forecast‹');
    const up = await ghostBox(tree);
    assert.ok(Math.abs(up.top - deep.top) < 0.5, 'the same spot');
    assert.ok(Math.abs(up.icon - (await iconLeft(tree, ID.wea))) <= 2, 'at the second level');
    await tree.evaluate((px, py) => window.__drag.dropPoint(px, py), x, y);
    await until(async () => {
      const { parent, siblings } = await parentAndPlace(ID.get);
      return parent === ID.research && siblings.indexOf(ID.get) === siblings.indexOf(ID.wea) + 1;
    });
    await putBack(ID.get, ID.rel);
    assert.deepEqual(s.errors, []);
    await tree.close();
  },
);

test(
  'leaving the rows for a spot that takes nothing clears the mark and the label',
  { timeout: 60000 },
  async () => {
    const tree = await openTree();
    await tree.evaluate((id) => window.__drag.start(id), ID.rel);
    // The top of "Sourdough bread": the gap below "Lentil curry", marked on that row.
    await tree.evaluate((id) => window.__drag.over(id, 0.1), ID.sour);
    assert.equal(await label(tree), 'After ›Lentil curry‹');
    // Up to the toolbar, which takes nothing.
    const spot = await tree.$eval('.toolbar', (element) => {
      const rect = element.getBoundingClientRect();
      return { x: rect.left + 6, y: rect.top + rect.height / 2 };
    });
    await tree.evaluate((id, { x, y }) => window.__drag.leaveTo(id, x, y), ID.sour, spot);
    await until(async () => (await label(tree)) === undefined);
    assert.equal(await tree.$(`.row[data-id="${ID.len}"].drop-after`), null, 'no mark left');
    await tree.evaluate(() => window.__drag.end());
    assert.deepEqual(s.errors, []);
    await tree.close();
  },
);

test('a collapsed window opens while the pointer rests on it', { timeout: 60000 }, async () => {
  const tree = await openTree();
  // Dragged itself, it stays collapsed however long the pointer rests on it.
  await tree.evaluate((id) => window.__drag.start(id), ID.reading);
  for (let i = 0; i < 8; i++) {
    await tree.evaluate((id) => window.__drag.over(id, 0.5), ID.reading);
    await sleep(150);
  }
  assert.ok((await s.nodes()).find((n) => n.id === ID.reading).collapsed, 'still collapsed');
  await tree.evaluate(() => window.__drag.end());
  await tree.evaluate((id) => window.__drag.start(id), ID.get);
  for (let i = 0; i < 12; i++) {
    await tree.evaluate((id) => window.__drag.over(id, 0.5), ID.reading);
    if (!(await s.nodes()).find((n) => n.id === ID.reading).collapsed) break;
    await sleep(150);
  }
  await until(async () => !(await s.nodes()).find((n) => n.id === ID.reading).collapsed);
  // Its tabs are rows now, to drop between.
  await until(async () => Boolean(await tree.$(`.row[data-id="${ID.r1}"]`)));
  await tree.evaluate(() => window.__drag.end());
  await s.send({ type: 'set-collapsed', nodeId: ID.reading, collapsed: true });
  assert.deepEqual(s.errors, []);
  await tree.close();
});

test('the list scrolls evenly at the bottom edge', { timeout: 60000 }, async () => {
  const tree = await openTree();
  await tree.evaluate(() => window.scrollTo(0, 0));
  await tree.evaluate((id) => window.__drag.start(id), ID.get);
  const height = await tree.evaluate(() => window.innerHeight);
  // Held near the bottom edge.
  for (let i = 0; i < 10; i++) {
    await tree.evaluate((y) => window.__drag.overPoint(100, y), height - 6);
    await sleep(100);
  }
  const scrolled = await tree.evaluate(() => window.scrollY);
  await tree.evaluate(() => window.__drag.end());
  assert.ok(scrolled > 200, `scrolled down (${scrolled} px)`);
  assert.deepEqual(s.errors, []);
  await tree.close();
});

test(
  'a real mouse drag: the gap and the label as a hand sees them',
  { timeout: 60000 },
  async () => {
    const tree = await openTree();
    await tree.evaluate(() => {
      window.dragStarts = 0;
      document.addEventListener('dragstart', () => window.dragStarts++, true);
    });
    const box = async (id) =>
      tree.$eval(`.row[data-id="${id}"]`, (row) => {
        const rect = row.getBoundingClientRect();
        return { x: rect.left + 60, top: rect.top, height: rect.height };
      });
    const frame = () =>
      tree.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));
    // A press before the page has the focus is not taken as the start of a drag.
    await until(() => tree.evaluate(() => document.hasFocus()));
    await frame();
    const from = await box(ID.rel);
    await tree.mouse.move(from.x, from.top + from.height / 2);
    await frame();
    await tree.mouse.down();
    // Past the browser's drag threshold at the pace of a hand.
    for (let i = 1; i <= 10; i++) {
      await tree.mouse.move(from.x, from.top + from.height / 2 + 4 * i);
      await sleep(30);
    }
    await until(() => tree.evaluate(() => window.dragStarts > 0));
    try {
      // Just inside the top of "Sourdough bread": the gap below "Lentil curry".
      const to = await box(ID.sour);
      await tree.mouse.move(to.x, to.top + 2, { steps: 5 });
      for (let i = 0; i < 20; i++) {
        await tree.mouse.move(to.x, to.top + 2 + (i % 2));
        await sleep(50);
      }
      await until(async () => (await label(tree)) === 'After ›Lentil curry‹');
      assert.ok(
        await tree.$(`.row[data-id="${ID.len}"].drop-after`),
        'one mark, below "Lentil curry"',
      );
      assert.equal(await tree.$(`.row[data-id="${ID.sour}"].drop-before`), null);
      // Near the pointer, clear of the cursor's box and "+", inside the view.
      const near = await tree.$eval('[data-drop-label]', (element) => {
        const rect = element.getBoundingClientRect();
        return {
          left: rect.left,
          inside: rect.left >= 0 && rect.right <= window.innerWidth && rect.top >= 0,
        };
      });
      assert.ok(near.inside, 'the label is inside the view');
      assert.ok(near.left - to.x >= 26, `right of the cursor (${near.left - to.x} px)`);
    } finally {
      // A release did not drop here in the headless test browser (the drops are tested with
      // the page's own events above): Escape ends the drag without one.
      await tree.keyboard.press('Escape').catch(() => {});
      await tree.mouse.up().catch(() => {});
    }
    await until(async () => (await tree.$('[data-drop-label]')) === null);
    const { siblings } = await parentAndPlace(ID.rel);
    assert.equal(siblings.indexOf(ID.rel), siblings.indexOf(ID.wea) - 1, 'nothing moved');
    assert.deepEqual(s.errors, []);
    await tree.close();
  },
);

for (const variant of ['preview', 'placeholder']) {
  test(
    `a real mouse drag with the ${variant}: it holds still under a resting pointer`,
    { timeout: 60000 },
    async () => {
      const tree = await openTree({ dropPreview: variant });
      await tree.evaluate(() => {
        window.dragStarts = 0;
        document.addEventListener('dragstart', () => window.dragStarts++, true);
      });
      const box = async (id) =>
        tree.$eval(`.row[data-id="${id}"]`, (row) => {
          const rect = row.getBoundingClientRect();
          return { x: rect.left + 60, top: rect.top, height: rect.height };
        });
      const frame = () =>
        tree.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));
      await until(() => tree.evaluate(() => document.hasFocus()));
      await frame();
      const from = await box(ID.rel);
      // Where "Sourdough bread" is before anything moves.
      const to = await box(ID.sour);
      await tree.mouse.move(from.x, from.top + from.height / 2);
      await frame();
      await tree.mouse.down();
      for (let i = 1; i <= 10; i++) {
        await tree.mouse.move(from.x, from.top + from.height / 2 + 4 * i);
        await sleep(30);
      }
      await until(() => tree.evaluate(() => window.dragStarts > 0));
      try {
        // Down to where the top of "Sourdough bread" was: on the way the copy goes in at the
        // row under the pointer, and the rows below it move down.
        await tree.mouse.move(to.x, to.top + 2, { steps: 5 });
        // The browser sends the pointer's place on its own beat: a few moves in place first.
        for (let i = 0; i < 10; i++) {
          await tree.mouse.move(to.x, to.top + 2 + (i % 2));
          await sleep(50);
        }
        await until(async () => (await ghostBox(tree)) !== undefined);
        const first = await ghostBox(tree);
        const place = await label(tree);
        // On the way it went in above the row the pointer crossed: the pointer rests at its
        // lower edge (just inside, or on the top of the row below it).
        const y = to.top + 2;
        assert.ok(first.top <= y && first.bottom >= y - 4, `at the pointer (${first.top})`);
        // The pointer rests there, with a hand's tremble: the copy and the place stay.
        const seen = new Set();
        for (let i = 0; i < 30; i++) {
          await tree.mouse.move(to.x, to.top + 2 + (i % 2));
          await sleep(40);
          const now = await ghostBox(tree);
          const words = await label(tree);
          seen.add(now === undefined ? 'none' : `${Math.round(now.top)}:${now.below}:${words}`);
        }
        assert.deepEqual([...seen], [`${Math.round(first.top)}:${first.below}:${place}`]);
      } finally {
        await tree.keyboard.press('Escape').catch(() => {});
        await tree.mouse.up().catch(() => {});
      }
      await until(async () => (await ghostBox(tree)) === undefined);
      const { siblings } = await parentAndPlace(ID.rel);
      assert.equal(siblings.indexOf(ID.rel), siblings.indexOf(ID.wea) - 1, 'nothing moved');
      assert.deepEqual(s.errors, []);
      await tree.close();
    },
  );
}

/** A real mouse drag of a row started at the pace of a hand; resolves once it began. */
async function realDragStart(tree, id, { dy = 4, steps = 10 } = {}) {
  await tree.evaluate(() => {
    window.dragStarts = 0;
    window.dragEnds = 0;
    document.addEventListener('dragstart', () => window.dragStarts++, true);
    document.addEventListener('dragend', () => window.dragEnds++, true);
  });
  const frame = () =>
    tree.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));
  await until(() => tree.evaluate(() => document.hasFocus()));
  await frame();
  const from = await tree.$eval(`.row[data-id="${id}"]`, (row) => {
    const rect = row.getBoundingClientRect();
    return { x: rect.left + 60, y: rect.top + rect.height / 2 };
  });
  await tree.mouse.move(from.x, from.y);
  await frame();
  await tree.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await tree.mouse.move(from.x, from.y + dy * i);
    await sleep(30);
  }
  await until(() => tree.evaluate(() => window.dragStarts > 0));
  return { x: from.x, y: from.y + dy * steps };
}

test(
  'the compact drag image: a chip with the name, or the number for several',
  { timeout: 60000 },
  async () => {
    const watchChips = (tree) =>
      tree.evaluate(() => {
        window.chips = [];
        const own = DataTransfer.prototype.setDragImage;
        DataTransfer.prototype.setDragImage = function (element, x, y) {
          window.chips.push({
            inPage: element.isConnected,
            text: element.textContent.trim(),
            icon: element.querySelector('.drag-chip-icon')?.tagName ?? null,
            // Whether the icon has its picture right now: the browser takes it at once. A fresh
            // copy of the row's <img> can be loaded ("complete") and still not be decoded for
            // painting, so on the first drag the chip came without it: only pixels already
            // drawn count.
            iconDrawn: ((icon) => {
              if (!(icon instanceof HTMLCanvasElement) || icon.width === 0) return false;
              const { data } = icon.getContext('2d').getImageData(0, 0, icon.width, icon.height);
              return data.some((value, i) => i % 4 === 3 && value > 0);
            })(element.querySelector('.drag-chip-icon')),
            width: element.getBoundingClientRect().width,
          });
          return own.call(this, element, x, y);
        };
      });
    const chips = (tree) => tree.evaluate(() => window.chips);
    const tree = await openTree();
    await watchChips(tree);
    // The row shows its icon; the first drag of the tab already has it on the chip.
    await until(() =>
      tree.$eval(
        `.row[data-id="${ID.rel}"] img.favicon`,
        (img) => img.complete && img.naturalWidth > 0,
      ),
    );
    await tree.evaluate((id) => window.__drag.start(id), ID.rel);
    const [one] = await chips(tree);
    assert.equal(one.text, 'Release notes');
    assert.ok(one.inPage, 'in the page when the browser takes its picture (Firefox needs it)');
    assert.ok(one.icon, 'with the row’s icon');
    assert.ok(one.iconDrawn, 'the icon is drawn on the first drag already');
    assert.ok(one.width > 40 && one.width <= 240, `small (${one.width} px)`);
    await until(async () => (await tree.$('[data-drag-chip]')) === null);
    await tree.evaluate(() => window.__drag.end());
    // Two tabs selected (the drag selected "Release notes"): their number, without an icon.
    await tree.keyboard.down('Control');
    await tree.click(`.row[data-id="${ID.rel}"] .main`);
    await tree.click(`.row[data-id="${ID.len}"] .main`);
    await tree.click(`.row[data-id="${ID.sour}"] .main`);
    await tree.keyboard.up('Control');
    await tree.evaluate((id) => window.__drag.start(id), ID.len);
    const two = (await chips(tree)).at(-1);
    assert.equal(two.text, '2 tabs');
    assert.equal(two.icon, null);
    await tree.evaluate(() => window.__drag.end());
    // A real mouse drag starts with it.
    await tree.keyboard.press('Escape');
    await realDragStart(tree, ID.get);
    try {
      assert.equal((await chips(tree)).at(-1).text, 'Getting started');
    } finally {
      await tree.keyboard.press('Escape').catch(() => {});
      await tree.mouse.up().catch(() => {});
    }
    await until(() => tree.evaluate(() => window.dragEnds > 0));
    assert.deepEqual(s.errors, []);
    await tree.close();
  },
);
