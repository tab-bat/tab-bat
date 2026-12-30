// Entries dragged with the mouse from one Tab-Bat view over another: refused, with the label at
// the pointer saying why, in both directions (the window and a side panel's page). A link from
// a page still comes in, entries still move within a view, and a field of another page still
// gets an entry's address. A real drag needs both views in one page here (the test's mouse
// belongs to one page), so they lie side by side in frames, each a view of its own.
// Firefox: firefox.test.mjs, with events made in two pages.
// covers: src/lib/tree/entry-drag.ts, src/entrypoints/tree/drag-aids.svelte.ts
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

const REFUSED = /^(Drag within one Tab-Bat view only|Nur innerhalb einer Tab-Bat-Ansicht)$/;

let s;
let page;
let left;
let right;
const ID = {};

/** Waits for a check to hold, and fails the test if it does not in time. */
async function until(check, options) {
  assert.ok(await waitFor(check, options), String(check));
}

before(async () => {
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  const tab = (id) => ({ id, url: `https://example.com/${id}`, title: `Page ${id}` });
  await s.send({
    type: 'import',
    data: backupOf([
      { id: 'w1', name: 'First', tabs: [tab('a'), tab('b')] },
      { id: 'w2', name: 'Second', tabs: [tab('c'), tab('d')] },
    ]),
  });
  await until(async () => (await s.nodes()).some((n) => n.title === 'Page d'));
  for (const node of await s.nodes()) {
    if (node.title?.startsWith('Page ')) ID[node.title.slice(5)] = node.id;
  }
  await s.closeViews();
  await s.control();
  page = await s.browser.newPage();
  page.on('pageerror', (error) => s.errors.push(error.message));
  await page.setViewport({ width: 1000, height: 700 });
  await page.goto(`${s.base}/placeholder.html`);
  await page.evaluate(() => {
    document.title = 'Two views';
    document.body.innerHTML = `
      <div style="position:fixed;inset:0 0 auto 0;height:40px">
        <a id="link" href="https://page.example.com/">A link on a page</a>
        <input id="field" />
      </div>
      <iframe name="left" src="/tree.html" style="position:fixed;left:0;top:40px;width:490px;height:650px;border:0"></iframe>
      <iframe name="right" src="/tree.html?panel=1" style="position:fixed;left:500px;top:40px;width:490px;height:650px;border:0"></iframe>`;
    window.dragStarts = 0;
    document.addEventListener('dragstart', () => window.dragStarts++, true);
  });
  const frameOf = async (path) => {
    await until(async () => page.frames().some((f) => f.url().endsWith(path)));
    const frame = page.frames().find((f) => f.url().endsWith(path));
    await frame.waitForSelector(`.tree .row[data-id="${ID.d}"]`);
    await frame.evaluate(() => {
      window.dragStarts = 0;
      document.addEventListener('dragstart', () => window.dragStarts++, true);
    });
    return frame;
  };
  left = await frameOf('/tree.html');
  right = await frameOf('/tree.html?panel=1');
  await page.bringToFront();
});
after(async () => {
  await s?.close();
  removeTempDirs();
});

/** A row's place in the page, `ratio` of its height down. */
async function rowAt(frame, id, ratio = 0.5) {
  const box = await (await frame.$(`.row[data-id="${id}"] .main`)).boundingBox();
  return { x: box.x + 60, y: box.y + box.height * ratio };
}
async function placeOf(selector) {
  const box = await (await page.$(selector)).boundingBox();
  return { x: box.x + 10, y: box.y + box.height / 2 };
}

/** A real mouse drag from one point to another, held there; `starts`: where it begins. */
async function dragTo(starts, from, to) {
  await until(() => page.evaluate(() => document.hasFocus()));
  const before = await starts.evaluate(() => window.dragStarts);
  await page.mouse.move(from.x, from.y);
  await sleep(50);
  await page.mouse.down();
  // At the pace of a hand: past the threshold of a drag, then over.
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(from.x + 2 * i, from.y + i);
    await sleep(30);
  }
  await until(async () => (await starts.evaluate(() => window.dragStarts)) > before);
  await page.mouse.move(to.x, to.y, { steps: 5 });
  for (let i = 0; i < 8; i++) {
    await page.mouse.move(to.x + (i % 2), to.y);
    await sleep(50);
  }
}

const label = (frame) =>
  frame.evaluate(() => document.querySelector('[data-drop-label]')?.textContent.trim() ?? '');
const structure = async () =>
  (await s.nodes()).map((n) => [n.id, n.parentId, n.url ?? '', n.children.join()].join('|')).sort();

for (const [name, from, to] of [
  ['the window to the side panel', () => left, () => right],
  ['the side panel to the window', () => right, () => left],
]) {
  test(`an entry dragged from ${name} is refused, and the label says why`, async () => {
    const before = await structure();
    await dragTo(from(), await rowAt(from(), ID.a), await rowAt(to(), ID.c, 0.9));
    await until(async () => REFUSED.test(await label(to())));
    // The whole sentence is in view.
    assert.ok(
      await to().evaluate(() => {
        const element = document.querySelector('[data-drop-label]');
        return element.scrollWidth <= element.clientWidth;
      }),
      'the label is not cut off',
    );
    assert.equal(await to().$('.row.drop-before, .row.drop-after, .row.drop-inside'), null);
    await page.mouse.up();
    await until(async () => (await label(to())) === '');
    // A fixed wait: what is asserted is that nothing is added.
    await sleep(1000);
    assert.deepEqual(await structure(), before);
    // The view it came from is through with it.
    await until(() => from().evaluate(() => !document.querySelector('.row.dragging')));
  });
}

test('a link from a page still becomes a tab at the mark', async () => {
  await dragTo(page, await placeOf('#link'), await rowAt(right, ID.c, 0.9));
  await until(() => right.$('.row.drop-before, .row.drop-after, .row.drop-inside'));
  await page.mouse.up();
  await until(async () => (await s.nodes()).some((n) => n.url === 'https://page.example.com/'));
});

test('an entry still moves within its view, and its address still goes into a field', async () => {
  await dragTo(right, await rowAt(right, ID.b), await rowAt(right, ID.d, 0.9));
  await page.mouse.up();
  await until(async () => {
    const nodes = await s.nodes();
    const parent = (id) => nodes.find((n) => n.id === id).parentId;
    return parent(ID.b) === parent(ID.d) || parent(ID.b) === ID.d;
  });
  await dragTo(left, await rowAt(left, ID.a), await placeOf('#field'));
  await page.mouse.up();
  await until(async () => (await page.$eval('#field', (f) => f.value)) === 'https://example.com/a');
  assert.deepEqual(s.errors, []);
});
