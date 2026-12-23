/* global chrome -- code run in the extension pages and its worker */
// "Open with the window" in a window whose tabs open one by one: the marked tab in the middle
// opens with the window at its place, the next tab in front; when the last tab being read
// closes, the next one opens beside it; closed in the browser it stays saved and is not the
// next tab; the last start tab closed ends the window. Without tab by tab only the marked tabs
// open. Set from the context menu; the row shows it.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  sleep,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
const NAMES = ['p', 'a', 'm', 'b', 'c', 'x', 'y'];
const page = (name) => pages.url(`start-${name}`);

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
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
        tabs: ['p', 'a', 'm', 'b', 'c'].map((name) => ({
          id: name,
          url: page(name),
          pinned: name === 'p',
        })),
      },
      {
        id: 'v',
        name: 'One by one',
        locked: true,
        tabs: ['x', 'y'].map((name) => ({ id: name, url: page(name) })),
      },
    ]),
  });
  await waitFor(() => entry('y'));
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const entry = async (name) =>
  (await s.nodes()).find((n) => n.type === 'tab' && n.url === page(name));
const isOpen = async (name) => (await entry(name))?.chromeTabId != null;
const close = async (name) =>
  s.run(async (id) => chrome.tabs.remove(id), (await entry(name)).chromeTabId);
/** A window's tabs in the browser from left to right, the one in front with a star. */
async function strip(windowId) {
  const node = (await s.nodes()).find((n) => n.id === windowId);
  if (node?.chromeWindowId == null) return '';
  const tabs = await s.run(
    async (id) =>
      (await chrome.tabs.query({})).filter((t) => t.windowId === id).map((t) => [t.url, t.active]),
    node.chromeWindowId,
  );
  const name = (url) => NAMES.find((n) => page(n) === url) ?? '?';
  return tabs.map(([url, active]) => `${name(url)}${active ? '*' : ''}`).join(' ');
}
async function shows(windowId, wanted, what) {
  const ok = await waitFor(async () => (await strip(windowId)) === wanted, {
    timeout: 20000,
    soft: true,
  });
  assert.ok(ok, `${what}: "${wanted}" wanted, "${await strip(windowId)}" there`);
}

test('tab by tab: marked in the menu, it opens with the window and stays saved', async () => {
  const windowId = (await entry('a')).parentId;
  const m = (await entry('m')).id;
  const tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector(`.row[data-id="${m}"]`);
  await tree.click(`.row[data-id="${m}"]`, { button: 'right' });
  const item = await tree.waitForSelector('::-p-aria(Open with the window[role="menuitem"])');
  await item.click();
  assert.ok(await waitFor(async () => (await entry('m')).startTab === true), 'marked');
  await tree.waitForSelector(
    `.row[data-id="${m}"] [role="img"][aria-label="Opens with the window"]`,
  );
  await tree.close();

  await s.send({ type: 'restore', nodeId: windowId });
  await shows(windowId, 'p a* m', 'the pinned tab left, the marked one at its place');

  await close('a');
  await shows(windowId, 'p m b*', 'the next tab beside it');
  assert.ok(await waitFor(async () => (await entry('a')) === undefined), 'a is done');
  assert.equal((await entry('b')).readingMark, true);

  // Closed in the browser: saved with its mark, not the next tab.
  await close('m');
  await shows(windowId, 'p b*', 'the marked tab closed alone');
  assert.ok(await waitFor(async () => (await entry('m'))?.chromeTabId === null), 'm is saved');
  assert.equal((await entry('m')).startTab, true);

  // By hand it opens without taking the reading mark.
  await s.send({ type: 'restore', nodeId: m });
  await waitFor(() => isOpen('m'));
  assert.equal((await entry('b')).readingMark, true);
  assert.equal((await entry('m')).readingMark, undefined);
  // Tabs closed within a moment after one opened bring no second next tab: wait that out.
  await sleep(1000);
  await close('b');
  await shows(windowId, 'p m c*', 'c is next, not m');
  await s.send({ type: 'save-close', nodeId: windowId });
  await waitFor(async () => !(await isOpen('c')));
  assert.deepEqual(s.errors, []);
});

test('one by one only: the marked tab opens alone; closed, the window ends and keeps it', async () => {
  const y = await entry('y');
  const windowId = y.parentId;
  await s.send({ type: 'set-start-tab', nodeIds: [y.id], on: true });
  await waitFor(async () => (await entry('y')).startTab === true);
  await s.send({ type: 'restore', nodeId: windowId });
  await shows(windowId, 'y*', 'only the marked tab');
  await close('y');
  const ended = async () =>
    (await s.nodes()).find((n) => n.id === windowId)?.chromeWindowId === null;
  assert.ok(await waitFor(ended), 'the window closed');
  // A moment in which nothing may open again.
  await sleep(3000);
  assert.ok(await ended(), 'it stays closed');
  assert.deepEqual(
    [(await entry('x'))?.chromeTabId, (await entry('y'))?.chromeTabId, (await entry('y')).startTab],
    [null, null, true],
    'both saved, the mark kept',
  );
  const node = (await s.nodes()).find((n) => n.id === windowId);
  assert.equal(node.archivedAt, undefined, 'not in the archive');
  assert.deepEqual(s.errors, []);
});
