/* global chrome -- code run in the extension pages and its worker */
// Tab by tab: closing the last open tab of a window takes the browser window along, and the
// window opens again with the next saved tab. Meanwhile its row in the tree says so with a
// turning ring, which goes once the window is open again.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let s;
let tree;
/** The ids the import gave the window and its two tabs. */
const ids = {};

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.setStorage({ language: 'en' });
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'work',
        name: 'Work through',
        tabs: [
          { id: 'first', url: pages.url('next-first') },
          { id: 'second', url: pages.url('next-second') },
        ],
      },
    ]),
  });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === 'Work through'));
  const nodes = await s.nodes();
  ids.work = nodes.find((n) => n.name === 'Work through').id;
  ids.first = nodes.find((n) => n.url === pages.url('next-first')).id;
  ids.second = nodes.find((n) => n.url === pages.url('next-second')).id;
  tree = await s.browser.newPage();
  tree.on('pageerror', (error) => s.errors.push(`tree: ${error.message}`));
  await tree.goto(`${s.base}/tree.html`);
  await tree.waitForSelector(`.row[data-id="${ids.work}"]`);
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const node = async (id) => (await s.nodes()).find((n) => n.id === id);

test('tab by tab: the row shows that the window opens again with the next tab', async () => {
  // The window open with its first tab only; the second stays saved.
  await s.send({ type: 'restore', nodeId: ids.first });
  assert.ok(await waitFor(async () => (await node(ids.first))?.chromeTabId != null));
  await s.send({ type: 'set-next-on-close', nodeId: ids.work, mode: 'order' });
  assert.ok(await waitFor(async () => (await node(ids.work))?.nextOnClose === 'order'));
  const closedWindow = (await node(ids.work)).chromeWindowId;

  // The mark shows only for a moment: the tree page notes when it comes and goes.
  await tree.evaluate((workId) => {
    const seen = { shown: false, label: null, gone: false };
    window.__nextMark = seen;
    const check = () => {
      const mark = document.querySelector(`.row[data-id="${workId}"] .next-opening`);
      if (mark && !seen.shown) {
        seen.shown = true;
        seen.label = mark.getAttribute('aria-label');
      }
      if (!mark && seen.shown) seen.gone = true;
    };
    new MutationObserver(check).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
    });
  }, ids.work);
  assert.equal(await tree.$('.next-opening'), null);

  // The user closes the last open tab in the browser: the window goes with it.
  await s.run(async (id) => chrome.tabs.remove(id), (await node(ids.first)).chromeTabId);

  assert.ok(
    await waitFor(
      async () => {
        const work = await node(ids.work);
        return (
          work?.chromeWindowId != null &&
          work.chromeWindowId !== closedWindow &&
          (await node(ids.second))?.chromeTabId != null
        );
      },
      { timeout: 15000 },
    ),
    'the window is open again with the next tab',
  );
  assert.ok(await waitFor(() => tree.evaluate(() => window.__nextMark.gone)), 'the mark went');
  const seen = await tree.evaluate(() => window.__nextMark);
  assert.equal(seen.shown, true);
  assert.equal(seen.label, 'Opening the next tab …');
  assert.equal(await tree.$('.next-opening'), null);
  assert.deepEqual(s.errors, []);
});
