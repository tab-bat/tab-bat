/* global chrome -- code run in the extension pages */
// A saved window opened in a private window, then "Update the entry" once that closes: only
// what opened there and was closed there goes. A window one by one, of which only the pinned
// and the next tab open, and an entry no private window opens; the next tab goes on to another
// page. Of a window opened whole, one tab moves into another private window. Rests on the tabs the browser names for the window it creates. In Chrome (its
// background stopped in between) and in Firefox (skipped without a test Firefox on a
// developer's machine; on CI that fails).
// covers: src/lib/tree/opened-privately.ts, src/lib/background/private-windows-controller.ts
import { after, test } from 'node:test';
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
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

const sessions = [];
let pages;

after(async () => {
  for (const s of sessions) await s.close();
  await pages?.close();
  removeTempDirs();
});

/** The flow; `pause` runs while a private window is open. */
async function updateFromPrivate(s, pause) {
  sessions.push(s);
  pages ??= await pageServer();
  await s.setStorage({ language: 'en' });
  const url = (name) => pages.url(name);
  const tab = (name, extra = {}) => ({ id: `r-${name}`, url: url(name), ...extra });
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'r',
        name: 'Reading',
        locked: true,
        nextOnClose: 'order',
        tabs: [
          tab('start', { pinned: true }),
          tab('next'),
          { id: 'r-own', url: 'about:config' },
          tab('waits-1'),
          tab('waits-2'),
        ],
      },
      { id: 'w', name: 'Whole', tabs: [tab('one'), tab('two'), tab('three')] },
    ]),
  });
  const windowNamed = async (name) =>
    (await s.nodes()).find((n) => n.type === 'window' && n.name === name);
  const urlsOf = async (name) => {
    const window = await windowNamed(name);
    const nodes = await s.nodes();
    return window.children.map((id) => nodes.find((n) => n.id === id).url);
  };
  assert.ok(await waitFor(() => windowNamed('Whole')));
  // Before a private window is in front: Firefox would open it there.
  let tree = await s.extensionPage('tree.html');

  /** Opens a saved window privately; its private window once all its tabs are in the tree. */
  const openPrivately = async (name, count) => {
    await s.send({ type: 'open-private', nodeIds: [(await windowNamed(name)).id] });
    return waitFor(async () => {
      const nodes = await s.viewNodes();
      const window = nodes.find((n) => n.type === 'window' && n.listId === 'private');
      // Below the window, or below another of its tabs.
      const inside = new Set([window?.id]);
      const tabs = nodes.filter(
        (n) => inside.has(n.parentId) && inside.add(n.id) && n.url.startsWith(pages.url('')),
      );
      return tabs.length === count && { id: window.chromeWindowId, tabs };
    });
  };
  const closeAndUpdate = async (windowId, name) => {
    await s.run((id) => chrome.windows.remove(id).then(() => undefined), windowId);
    await waitFor(() =>
      tree.evaluate(
        (n) => document.querySelector('.notice span')?.textContent.includes(`“${n}”`),
        name,
      ),
    );
    const before = JSON.stringify(await urlsOf(name));
    await tree.evaluate(() => document.querySelector('.notice .notice-action').click());
    await waitFor(async () => JSON.stringify(await urlsOf(name)) !== before);
  };

  // One by one: the tab in front goes on to another page, nothing is closed.
  const reading = await openPrivately('Reading', 2);
  const next = reading.tabs.find((n) => n.url === url('next'));
  await s.run(
    (id, to) => chrome.tabs.update(id, { url: to }).then(() => undefined),
    next.chromeTabId,
    url('went-on'),
  );
  await waitFor(async () => (await s.viewNodes()).some((n) => n.url === url('went-on')));
  const entry = (await s.nodes()).find((n) => n.url === url('next')).id;
  assert.ok(!JSON.stringify(await s.nodes()).includes('went-on'), 'not stored before the yes');
  if (pause) {
    await pause();
    tree = await s.extensionPage('tree.html');
  }
  await closeAndUpdate(reading.id, 'Reading');
  assert.deepEqual(await urlsOf('Reading'), [
    url('start'),
    url('went-on'),
    'about:config',
    url('waits-1'),
    url('waits-2'),
  ]);
  assert.equal((await s.nodes()).find((n) => n.url === url('went-on')).id, entry, 'its entry');

  // Opened whole: the tab closed there goes, the one moved out of it stays.
  const whole = await openPrivately('Whole', 3);
  const two = whole.tabs.find((n) => n.url === url('two'));
  await s.run((id) => chrome.tabs.remove(id).then(() => undefined), two.chromeTabId);
  await waitFor(async () => !(await s.viewNodes()).some((n) => n.id === two.id));
  // Another one goes into a second private window, which closes first: it was not closed here.
  const three = whole.tabs.find((n) => n.url === url('three'));
  const second = await s.run(
    (page) => chrome.windows.create({ url: page, incognito: true }).then((w) => w.id),
    url('second'),
  );
  const secondInTree = async () =>
    (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === second);
  await waitFor(secondInTree);
  await s.run(
    (id, windowId) => chrome.tabs.move(id, { windowId, index: -1 }).then(() => undefined),
    three.chromeTabId,
    second,
  );
  await waitFor(async () => {
    const window = (await s.viewNodes()).find((n) => n.chromeWindowId === whole.id);
    return !(await s.viewNodes()).some(
      (n) => n.chromeTabId === three.chromeTabId && n.parentId === window.id,
    );
  });
  await s.run((id) => chrome.windows.remove(id).then(() => undefined), second);
  await waitFor(async () => !(await secondInTree()));
  await closeAndUpdate(whole.id, 'Whole');
  assert.deepEqual(await urlsOf('Whole'), [url('one'), url('three')]);
}

test('Chrome: the entry is updated from its private window', { timeout: 120000 }, async () => {
  const s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await updateFromPrivate(s, async () => {
    await s.closeViews();
    // A fixed wait: the background takes in that the views went before it stops.
    await sleep(300);
    assert.ok(await s.stopWorker(), 'the background is stopped');
    // Woken a moment later: at once, headless Chrome is still tearing the worker down.
    await sleep(500);
  });
});

test(
  'Firefox: the entry is updated from its private window',
  { timeout: 180000, skip: firefoxSkip() },
  async () => {
    requireFirefox();
    await updateFromPrivate(
      await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() }),
    );
  },
);
