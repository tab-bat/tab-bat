// The sticky window head with several lists: it names the window whose tabs are under it,
// and hides when the head of the next list reaches it, also after one long scroll step that
// skips the rows in between (seen in 1.0.0: the head of the window above stayed over the
// next list's name).
// covers: src/entrypoints/tree/StickyWindow.svelte, src/entrypoints/tree/VirtualTree.svelte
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
  await s.ask({
    type: 'lists-edit',
    edit: { kind: 'create', id: 'second', name: 'Second list', archiveSize: 50 },
  });
  await s.send({
    type: 'import',
    target: 'keep',
    data: {
      ...backupOf([
        { id: 'first', name: 'First window', tabs: tabsOf('first') },
        { id: 'other', name: 'Other window', listId: 'second', tabs: tabsOf('other') },
      ]),
      lists: [{ id: 'second', name: 'Second list' }],
    },
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Other window'));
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

/** Waits for a check to hold, and fails the test if it does not in time. */
async function until(check) {
  assert.ok(await waitFor(check), String(check));
}

/** Scrolls in one step so that the middle of `selector` is at the lower edge of the head. */
const scrollTo = (selector) =>
  tree.evaluate((selector) => {
    const items = [...document.querySelectorAll(selector)];
    const item = items.at(-1);
    const box = item.getBoundingClientRect();
    const edge = document.querySelector('.top').getBoundingClientRect().bottom + 28;
    window.scrollBy(0, box.top + box.height / 2 - edge);
  }, selector);

const head = () => tree.evaluate(() => document.querySelector('.sticky')?.textContent ?? null);

test('the head hides when the next list reaches it', { timeout: 60000 }, async () => {
  const nodes = await s.nodes();
  const first = nodes.find((n) => n.name === 'First window').id;
  const nearEnd = nodes.find((n) => n.title === `first ${TABS - 3}`).id;
  await tree.waitForSelector(`.row[data-id="${first}"]`);
  // Among the tabs of the first window: its head.
  await scrollTo(`.row[data-id="${nearEnd}"]`);
  await until(async () => (await head())?.includes('First window'));
  // One step on to the head of the second list: no window is under it.
  await scrollTo('.tree .list-head');
  await until(async () => (await head()) === null);
  // A few frames later still none (the head is not taken for a gap about to be drawn).
  await tree.evaluate(() => new Promise((done) => setTimeout(done, 300)));
  assert.equal(await head(), null);
  assert.deepEqual(s.errors, []);
});
