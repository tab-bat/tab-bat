// The tree (a virtual list) while its scrollbar is dragged, on mixed rows: notes of
// one to many lines, sections, tab groups, notes in windows, tabs with notes, two lists.
// Rows of such a list are taller or lower than their estimate until they are drawn, and
// Chrome lets the thumb fall behind the pointer whenever the page's height changes during
// the drag. The list keeps its height from the press on the scrollbar to the release.
// covers: src/entrypoints/tree/VirtualTree.svelte, src/entrypoints/tree/virtual-view.svelte.ts
// covers: src/lib/tree/virtual-rows.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, removeTempDirs, sleep, tempDir, waitFor } from './lib.mjs';

const WINDOWS = 150;
const WORDS = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu'.split(' ');
const words = (seed, count) =>
  Array.from({ length: count }, (_, i) => WORDS[(seed * 7 + i * 5) % WORDS.length]).join(' ');

/** A list of windows with all kinds of rows, their heights mixed. */
function mixedBackup() {
  const nodes = [{ id: 'root', type: 'root', children: [], parentId: null }];
  const top = nodes[0].children;
  for (let w = 0; w < WINDOWS; w++) {
    if (w % 20 === 0) {
      top.push(`s${w}`);
      nodes.push({ id: `s${w}`, type: 'separator', text: `Section ${w}`, children: [] });
    }
    if (w % 6 === 3) {
      // One line, many lines, or paragraphs.
      const text =
        w % 3 === 0
          ? words(w, 3)
          : `${words(w, 30 + (w % 5) * 15)}\n\n${words(w + 1, 10 + (w % 4) * 20)}`;
      top.push(`n${w}`);
      nodes.push({ id: `n${w}`, type: 'note', text, children: [] });
    }
    const id = `w${w}`;
    top.push(id);
    const children = [];
    nodes.push({
      id,
      type: 'window',
      name: w % 5 === 0 ? `Project ${w}` : undefined,
      children,
      chromeWindowId: null,
      createdAt: 0,
      ...(w % 4 === 3 ? { listId: 'work' } : {}),
    });
    let group;
    for (let i = 0; i < 4 + (w % 9); i++) {
      if (w % 5 === 2 && i === 1) {
        group = { id: `g${w}`, type: 'group', chromeGroupId: null, color: 'red', children: [] };
        group.title = `Group ${w}`;
        children.push(group.id);
        nodes.push({ ...group, parentId: id });
      }
      if (w % 4 === 1 && i === 2) {
        children.push(`wn${w}`);
        nodes.push({ id: `wn${w}`, type: 'note', text: words(w, 20 + (w % 6) * 12), children: [] });
      }
      const tab = {
        id: `w${w}t${i}`,
        type: 'tab',
        url: `https://site${i}.example.com/${w}-${i}`,
        title: i % 4 === 0 ? `A long title ${words(w + i, 20)}` : `Story ${w}-${i}`,
        ...(i % 5 === 3 ? { note: words(i, 4) } : {}),
        children: [],
        chromeTabId: null,
        pinned: false,
        active: false,
      };
      (group ? nodes.find((node) => node.id === group.id).children : children).push(tab.id);
      nodes.push(tab);
      if (i === 4) group = undefined;
    }
  }
  // Each entry under the entry that lists it.
  for (const node of nodes)
    for (const child of node.children) {
      nodes.find((one) => one.id === child).parentId = node.id;
    }
  return { format: 'tab-bat-backup', version: 2, createdAt: Date.now(), nodes };
}

let s;
let count;

before(async () => {
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  const backup = mixedBackup();
  count = backup.nodes.length;
  await s.setStorage({
    lists: [
      { id: 'main', name: '' },
      { id: 'work', name: 'Work' },
    ],
  });
  await s.send({ type: 'import', data: backup });
  await until(async () => (await s.nodes()).length >= count, { timeout: 60000, every: 500 });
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

const X_INSET = 7;
const PRESS = 25;

/**
 * Drags the page's scrollbar from the top in steps at the pace of a hand; after each step,
 * how far the page scrolled (as a share of how far it can) and how tall it is. At the end
 * the pointer rests a moment before the release.
 */
async function dragScrollbar(page, steps, step) {
  const x = (await page.evaluate(() => window.innerWidth)) - X_INSET;
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  await page.mouse.move(x, PRESS);
  await page.mouse.down();
  const samples = [];
  const sample = async (moved) => {
    const at = await page.evaluate(() => ({
      y: window.scrollY,
      height: document.documentElement.scrollHeight,
      view: window.innerHeight,
    }));
    samples.push({ moved, share: at.y / (at.height - at.view), height: at.height });
  };
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x, PRESS + i * step);
    await sleep(30);
    await sample(i * step);
  }
  await sleep(400);
  await sample(steps * step);
  await page.mouse.up();
  return samples;
}

test(
  'the scrollbar thumb stays under the pointer while dragged over mixed rows',
  { timeout: 120000 },
  async () => {
    const page = await s.browser.newPage();
    page.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
    await page.setViewport({ width: 500, height: 900 });
    // The scrollbar's track: a plain page about as tall, whose thumb follows the pointer.
    await page.goto('about:blank');
    await page.evaluate(() => {
      document.body.style.margin = '0';
      document.body.innerHTML = '<div style="height: 60000px"></div>';
    });
    const plain = await dragScrollbar(page, 60, 5);
    // Pixels of the thumb's way per share scrolled (a fit through all steps).
    const track =
      plain.reduce((sum, p) => sum + p.moved * p.moved, 0) /
      plain.reduce((sum, p) => sum + p.moved * p.share, 0);

    await page.goto(`${s.base}/tree.html`);
    await page.waitForSelector('.tree .row');
    await page.bringToFront();
    await sleep(500);
    const samples = await dragScrollbar(page, 120, 5);
    const heights = new Set(samples.map((p) => p.height));
    const behind = samples.map((p) => p.moved - p.share * track);
    const worst = Math.max(...behind.map(Math.abs));
    // Without the fix it fell 100 px and more behind; a slower machine (CI) reads up to about
    // 15 px mid-step even with it.
    assert.ok(worst < 30, `thumb up to ${Math.round(worst)} px from the pointer`);
    assert.ok(Math.abs(behind.at(-1)) < 30, `at rest ${Math.round(behind.at(-1))} px off`);
    assert.equal(heights.size, 1, `the page kept its height: ${[...heights].join(', ')}`);

    // Let go: the list follows its rows again, and a drag from there works the same.
    const held = samples[0].height;
    await page.mouse.wheel({ deltaY: 300 });
    await sleep(300);
    const again = await dragScrollbar(page, 40, 5);
    const behindAgain = again.map((p) => p.moved - p.share * track);
    assert.ok(Math.max(...behindAgain.map(Math.abs)) < 30, 'the second drag follows too');
    assert.ok(
      again.some((p) => p.height !== held),
      `the list's height after the release follows the rows measured (${held})`,
    );
    assert.deepEqual(s.errors, []);
    await page.close();
  },
);
