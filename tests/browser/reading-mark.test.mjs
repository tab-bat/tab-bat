/* global chrome -- code run in the extension pages and its worker */
// Tab by tab: the reading mark of a window set to one by one only. "Open this tab next" puts it
// on e; opening the window opens e, closing e brings f, which takes the mark; "Close and keep"
// keeps f saved with it, and after a restart opening the window opens f. The tree shows
// "Opens next" at the saved tab that opens next, with its name for screen readers, the icon
// only in a narrow side panel, and in the system's colours with forced colours.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  descendants,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
const profile = tempDir('profile');
const extension = extensionCopy();
/** The ids the import gave the window and its tabs d, e, f, g. */
const ids = {};

before(async () => {
  pages = await pageServer();
  s = await launch({ profile, extension });
  await s.setStorage({ language: 'en' });
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'w',
        name: 'Reading',
        locked: true,
        nextOnClose: 'order',
        tabs: ['d', 'e', 'f', 'g'].map((id) => ({ id, url: pages.url(`read-${id}`) })),
      },
    ]),
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Reading'));
  const nodes = await s.nodes();
  ids.w = nodes.find((n) => n.name === 'Reading').id;
  for (const id of ['d', 'e', 'f', 'g']) {
    ids[id] = nodes.find((n) => n.url === pages.url(`read-${id}`)).id;
  }
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const node = async (id) => (await s.nodes()).find((n) => n.id === id);
/** The tabs of the window that carry the reading mark. */
const marked = async () =>
  descendants(await s.nodes(), ids.w)
    .filter((n) => n.type === 'tab' && n.readingMark === true)
    .map((n) => n.id);
const isOpen = async (id) => (await node(id))?.chromeTabId != null;
const MARK = '[role="img"][aria-label="Tab by tab: opens next"]';

test('the mark moves on with each step, stays with "Close and keep" and after a restart', async () => {
  // d opens next anyway: "Open this tab next" on e.
  await s.send({ type: 'queue', nodeIds: [ids.e], move: 'next' });
  assert.ok(await waitFor(async () => (await marked()).join() === ids.e), 'e carries the mark');

  // The tree shows it at e, as the only one.
  const tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector(`.row[data-id="${ids.e}"] ${MARK}`);
  assert.equal((await tree.$$(MARK)).length, 1);
  const word = (sel) =>
    tree.$eval(sel, (mark) => getComputedStyle(mark.querySelector('.word')).display);
  assert.notEqual(await word(MARK), 'none', 'the word shows in a wide tree');
  // A narrow side panel: the icon alone, the name stays.
  await tree.setViewport({ width: 320, height: 600 });
  assert.ok(await waitFor(async () => (await word(MARK)) === 'none'), 'icon only at 320 px');
  assert.equal(
    await tree.$eval(MARK, (mark) => mark.getAttribute('title')),
    'Tab by tab: opens next',
  );
  // Forced colours: frame and icon in the text colour of the system, not the accent.
  await tree.emulateMediaFeatures([{ name: 'forced-colors', value: 'active' }]);
  const colours = await tree.$eval(MARK, (mark) => {
    const style = getComputedStyle(mark);
    return { border: style.borderTopColor, text: style.color, width: style.borderTopWidth };
  });
  assert.equal(colours.border, colours.text, 'frame in the text colour');
  assert.notEqual(colours.width, '0px', 'the frame stays');
  await tree.emulateMediaFeatures([{ name: 'forced-colors', value: 'none' }]);
  await tree.setViewport({ width: 900, height: 700 });

  // Opening the window opens e, which keeps the mark as the tab being read.
  await s.send({ type: 'restore', nodeId: ids.w });
  assert.ok(await waitFor(() => isOpen(ids.e), { timeout: 15000 }), 'e opened');
  assert.equal(await isOpen(ids.d), false, 'only the next tab opens');
  assert.equal((await marked()).join(), ids.e);
  // Not on the open tab being read: the mark in the tree moved to f, which opens next.
  await tree.waitForSelector(`.row[data-id="${ids.f}"] ${MARK}`);

  // e done: the window goes with it and opens again with f, which takes the mark.
  await s.run(async (id) => chrome.tabs.remove(id), (await node(ids.e)).chromeTabId);
  assert.ok(await waitFor(() => isOpen(ids.f), { timeout: 20000 }), 'f opened');
  assert.ok(await waitFor(async () => (await marked()).join() === ids.f), 'f carries the mark');
  assert.ok(await waitFor(async () => (await node(ids.e)) === undefined), 'e is done');

  // "Close and keep": f stays saved with its mark.
  await s.send({ type: 'save-close', nodeId: ids.w });
  assert.ok(await waitFor(async () => (await node(ids.w))?.chromeWindowId === null));
  assert.equal(await isOpen(ids.f), false);
  assert.equal((await marked()).join(), ids.f);
  assert.deepEqual(s.errors, []);
  await tree.close();

  // A restart keeps it: opening the window opens f again.
  await s.close();
  s = await launch({ profile, extension });
  assert.ok(await waitFor(async () => (await marked()).join() === ids.f, { timeout: 15000 }));
  await s.send({ type: 'restore', nodeId: ids.w });
  assert.ok(await waitFor(() => isOpen(ids.f), { timeout: 15000 }), 'f opened after the restart');
  assert.equal(await isOpen(ids.d), false);
  assert.equal(await isOpen(ids.g), false);
  assert.deepEqual(s.errors, []);
});
