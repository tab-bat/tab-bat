/* global chrome -- code run in the extension pages */
// Findings of review 6 in Firefox (see tree-events.test.mjs for Chrome): a tab that showed the
// Tab-Bat window's page and goes back to a page, and a window set to "Open tabs one by one
// only" opened privately or from a read-only list (its pinned tabs pinned, its next tab in
// front). "New tab below" in a private window after the background woke is tested in Chrome
// only: the harness cannot stop Firefox's background on demand.
// covers: src/lib/background/, src/lib/tree/sync.ts, src/lib/tree/next-tab.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pageServer, removeTempDirs, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
let s;
const skip = firefoxSkip();

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
  await s.setStorage({ language: 'en' });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const tabsOf = (windowId) => s.run((id) => chrome.tabs.query({ windowId: id }), windowId);

test(
  'Firefox: a tab back from the Tab-Bat window page to a page is in the tree again at once',
  { timeout: 90000, skip },
  async () => {
    const windowId = await s.run(
      (urls) => chrome.windows.create({ url: urls, focused: false }).then((w) => w.id),
      [pages.url('stay'), pages.url('away')],
    );
    const [, tab] = await tabsOf(windowId);
    assert.ok(
      await waitFor(async () => (await s.viewNodes()).some((n) => n.chromeTabId === tab.id)),
      'the tab in the tree',
    );
    await s.run((id, url) => chrome.tabs.update(id, { url }), tab.id, `${s.base}/tree.html`);
    assert.ok(
      await waitFor(async () => !(await s.viewNodes()).some((n) => n.chromeTabId === tab.id)),
      'out of the tree while it shows the Tab-Bat window page',
    );
    const back = pages.url('back');
    await s.run((id, url) => chrome.tabs.update(id, { url }), tab.id, back);
    // Well within the 15 seconds a closed tab is kept out.
    const node = await waitFor(
      async () => (await s.viewNodes()).find((n) => n.chromeTabId === tab.id && n.url === back),
      { timeout: 6000 },
    );
    assert.ok(node, 'in the tree again within seconds');
    await s.run((id) => chrome.windows.remove(id), windowId);
  },
);

/** A saved window set to one by one only, tab by tab in order: p pinned, then a and b. */
async function savedOneByOne() {
  const urls = [pages.url('one-p'), pages.url('one-a'), pages.url('one-b')];
  const windowId = await s.run(
    (list) => chrome.windows.create({ url: list, focused: false }).then((w) => w.id),
    urls,
  );
  const [p] = await tabsOf(windowId);
  await s.run((id) => chrome.tabs.update(id, { pinned: true }), p.id);
  const window = await waitFor(async () => {
    const nodes = await s.viewNodes();
    const node = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    const pinned = nodes.some((n) => n.chromeTabId === p.id && n.pinned);
    return node && pinned ? node : undefined;
  });
  assert.ok(window, 'the window in the tree');
  await s.send({ type: 'set-locked', nodeIds: [window.id], locked: true });
  await s.send({ type: 'set-next-on-close', nodeId: window.id, mode: 'order' });
  await s.send({ type: 'save-close', nodeId: window.id });
  assert.ok(
    await waitFor(async () =>
      (await s.viewNodes()).some((n) => n.id === window.id && n.chromeWindowId === null),
    ),
    'closed and kept',
  );
  return { id: window.id, urls };
}

/** The new window holding `url`: its tabs, the pinned ones and the one in front. */
async function windowWith(url, incognito) {
  return waitFor(async () => {
    const windows = await s.windows();
    const found = windows.find(
      (w) => w.incognito === incognito && w.tabs.some((tab) => tab.url === url),
    );
    if (!found || found.tabs.some((tab) => tab.status === 'loading' && !tab.url)) return;
    return {
      id: found.id,
      urls: found.tabs.map((tab) => tab.url),
      pinned: found.tabs.filter((tab) => tab.pinned).map((tab) => tab.url),
      front: found.tabs.find((tab) => tab.active)?.url,
    };
  });
}

test(
  'Firefox: a one-by-one window opened privately: its pinned tab pinned, its next tab in front',
  { timeout: 90000, skip },
  async () => {
    const { id, urls } = await savedOneByOne();
    await s.send({ type: 'open-private', nodeIds: [id] });
    const opened = await waitFor(async () => {
      const now = await windowWith(urls[1], true);
      return now?.pinned.length === 1 && now.front === urls[1] ? now : undefined;
    });
    assert.ok(opened, 'opened privately, pinned and in front as asked');
    assert.deepEqual(opened.urls, urls.slice(0, 2));
    assert.deepEqual(opened.pinned, [urls[0]]);
    await s.run((w) => chrome.windows.remove(w), opened.id);
  },
);

test(
  'Firefox: a one-by-one window of a read-only list: its pinned tab pinned, its next tab in front',
  { timeout: 90000, skip },
  async () => {
    const urls = [pages.url('remote-p'), pages.url('remote-a')];
    // As the Tab-Bat window sends it for such a window (`readOnlyOpening`).
    await s.send({
      type: 'remote-open',
      machineId: 'machine-2',
      tabs: [
        { url: urls[0], title: 'P', pinned: true },
        { url: urls[1], title: 'A' },
      ],
      asWindow: true,
      front: 1,
    });
    const opened = await waitFor(async () => {
      const now = await windowWith(urls[1], false);
      return now?.pinned.length === 1 && now.front === urls[1] ? now : undefined;
    });
    assert.ok(opened, 'opened, pinned and in front as asked');
    assert.deepEqual(opened.urls, urls);
    assert.deepEqual(opened.pinned, [urls[0]]);
    await s.run((w) => chrome.windows.remove(w), opened.id);
  },
);
