/* global chrome -- code run in the extension pages and its worker */
// Findings of reviews where browser events meet: a tab that showed the Tab-Bat window's page
// and goes back to a page, a tab that goes to a blank page while the background sleeps, "New tab below" in a private window that was open when the
// background woke, and a window set to "Open tabs one by one only" opened privately or from
// a read-only list (its pinned tabs pinned, its next tab in front).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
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

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

const tabsOf = (windowId) => s.run((id) => chrome.tabs.query({ windowId: id }), windowId);

test(
  'a tab back from the Tab-Bat window page to a page is in the tree again at once',
  { timeout: 60000 },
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

test(
  'a tab that goes to a blank page while the background sleeps is blank in the tree too',
  { timeout: 60000 },
  async () => {
    const url = pages.url('then-blank');
    const windowId = await s.run(
      (urls) => chrome.windows.create({ url: urls, focused: false }).then((w) => w.id),
      [pages.url('stays'), url],
    );
    const tab = await waitFor(async () => (await tabsOf(windowId)).find((t) => t.url === url));
    const entry = await waitFor(async () =>
      (await s.viewNodes()).find((n) => n.chromeTabId === tab.id && n.url === url),
    );
    assert.ok(entry, 'the tab in the tree');
    const page = (await s.browser.pages()).find((p) => p.url() === url);
    await s.closeViews();
    // A fixed wait: the background takes in that the views went before it stops.
    await sleep(300);
    assert.ok(await s.stopWorker(), 'the background is stopped');
    // The navigation wakes it.
    await page.goto('about:blank');
    assert.ok(await waitFor(() => s.workerRunning(), { timeout: 20000 }), 'awake again');
    const followed = await waitFor(
      async () =>
        (await s.viewNodes()).find((n) => n.id === entry.id && n.url === 'about:blank') !==
        undefined,
      { timeout: 10000 },
    );
    assert.ok(followed, 'the entry follows its tab');
    await s.run((id) => chrome.windows.remove(id), windowId);
  },
);

test(
  'new tab below in a private window open when the background woke',
  { timeout: 60000 },
  async () => {
    await s.setStorage({ newTabBelow: true });
    const priv = await s.run(
      (urls) =>
        chrome.windows.create({ url: urls, incognito: true, focused: false }).then((w) => w.id),
      [pages.url('private-a'), pages.url('private-b'), pages.url('private-c')],
    );
    const [first] = await tabsOf(priv);
    await s.run((id) => chrome.tabs.update(id, { active: true }), first.id);
    await waitFor(async () => (await s.viewNodes()).some((n) => n.chromeTabId === first.id));
    await s.closeViews();
    // A fixed wait: the background takes in that the views went before it stops.
    await sleep(300);
    assert.ok(await s.stopWorker(), 'the background is stopped');
    await sleep(500);
    // Woken by something else: its start asks the browser for the tabs in front.
    await s.send({ type: 'ping' });
    assert.ok(await waitFor(() => s.workerRunning(), { timeout: 20000 }), 'awake again');
    await sleep(500);
    const created = await s.run(
      (w) => chrome.tabs.create({ windowId: w, active: true }).then((tab) => tab.id),
      priv,
    );
    const below = await waitFor(async () => {
      const tabs = await tabsOf(priv);
      return tabs.findIndex((tab) => tab.id === created) === 1 ? tabs : undefined;
    });
    assert.ok(below, 'the new tab right after the tab in front');
    const kept = JSON.stringify(await s.inWorker(() => chrome.storage.session.get('tabsInFront')));
    assert.ok(!kept.includes(String(priv)), 'the private window is not kept');
    await s.run((id) => chrome.windows.remove(id), priv);
    await s.setStorage({ newTabBelow: false });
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
  'a one-by-one window opened privately: its pinned tab pinned, its next tab in front',
  { timeout: 60000 },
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
  'a one-by-one window of a read-only list: its pinned tab pinned, its next tab in front',
  { timeout: 60000 },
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
