/* global chrome, gBrowser -- code run in the extension pages and in Firefox's own windows */
// Firefox: tabs taken out into a window of their own, by Firefox's own function behind "Move to
// New Window" and dragging a tab out of the strip (`gBrowser.replaceTabsWithWindow`) and by
// `windows.create({ tabId })`, in normal and private windows. Firefox reports the tab in the new
// window some 30 ms before a read of that window shows it, so each way is tried several times.
// Looked at after each: the focus of the next step would bring the tree in line by itself.
// The same in Chrome: events.test.mjs.
// covers: src/lib/background/, src/lib/tree/sync.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pageServer, removeTempDirs, sleep, waitFor } from './lib.mjs';
import {
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

const ROUNDS = 5;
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

const tabIdsOf = (windowId) =>
  s.run(
    (id) => chrome.tabs.query({ windowId: id }).then((tabs) => tabs.map((t) => t.id)),
    windowId,
  );
const windowOfTab = (tabId) =>
  s.run((id) => chrome.tabs.get(id).then((tab) => tab.windowId), tabId);

/** The open tabs of a browser window's entry, in order; undefined without an entry. */
async function entryTabs(windowId) {
  const nodes = await s.viewNodes();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const window = nodes.find((n) => n.type === 'window' && n.chromeWindowId === windowId);
  const below = (id) => {
    const node = byId.get(id);
    return [
      ...(node.type === 'tab' && node.chromeTabId !== null ? [node.chromeTabId] : []),
      ...node.children.flatMap(below),
    ];
  };
  return window && below(window.id);
}

/** A window with `count` pages, once the tree has it. */
async function openWindow(name, count, incognito) {
  const windowId = await s.run(
    (url, i) => chrome.windows.create({ url, incognito: i }).then((w) => w.id),
    Array.from({ length: count }, (_, i) => pages.url(`${name}-${i}`)),
    incognito,
  );
  await waitFor(async () => (await entryTabs(windowId))?.length === count);
  return windowId;
}

/** Firefox's own window with this page among its tabs. */
async function chromeWindowWith(url) {
  for (const context of await s.chromeWindows()) {
    const has = await s.inChrome(
      context,
      (u) => gBrowser.tabs.some((tab) => tab.linkedBrowser.currentURI.spec === u),
      url,
    );
    if (has) return context;
  }
  throw new Error(`no window with ${url}`);
}

/** Takes the tabs with these pages out as Firefox's menu and its tab strip do. */
async function takeOutByFirefox(urls) {
  await s.inChrome(
    await chromeWindowWith(urls[0]),
    (list) => {
      const tabs = gBrowser.tabs.filter((tab) => list.includes(tab.linkedBrowser.currentURI.spec));
      if (tabs.length > 1) gBrowser.selectedTabs = tabs;
      gBrowser.replaceTabsWithWindow(tabs[0]);
    },
    urls,
  );
}

/** Waits until the tabs are in a window of their own, then for the tree to say the same. */
async function expectTakenOut(tabIds, oldId, what) {
  const newId = await waitFor(async () => {
    const id = await windowOfTab(tabIds[0]);
    return id !== oldId && (await tabIdsOf(id)).length === tabIds.length ? id : undefined;
  });
  const left = await tabIdsOf(oldId);
  const seen = async () => ({ old: await entryTabs(oldId), new: await entryTabs(newId) });
  const right = { old: left, new: tabIds };
  await waitFor(async () => JSON.stringify(await seen()) === JSON.stringify(right), {
    timeout: 4000,
    soft: true,
  });
  assert.deepEqual(await seen(), right, what);
  return newId;
}

for (const incognito of [false, true]) {
  const kind = incognito ? 'private' : 'normal';

  test(
    `Firefox: tabs of a ${kind} window taken out one by one into windows of their own`,
    { timeout: 180000, skip },
    async (t) => {
      const ways = {
        "Firefox's own function": (_, url) => takeOutByFirefox([url]),
        'windows.create': (tabId) =>
          s.run((id) => chrome.windows.create({ tabId: id }).then(() => undefined), tabId),
      };
      for (const [way, takeOut] of Object.entries(ways)) {
        await t.test(way, async () => {
          const name = `${kind}-${way === 'windows.create' ? 'api' : 'own'}`;
          const oldId = await openWindow(name, ROUNDS + 1, incognito);
          const tabIds = await tabIdsOf(oldId);
          const opened = [];
          // The first is the tab in front, the others are in the background.
          for (let i = 0; i < ROUNDS; i++) {
            await takeOut(tabIds[i], pages.url(`${name}-${i}`));
            opened.push(await expectTakenOut([tabIds[i]], oldId, `tab ${i + 1}`));
          }
          for (const id of [...opened, oldId]) await s.run((w) => chrome.windows.remove(w), id);
        });
      }
    },
  );

  test(
    `Firefox: three tabs of a ${kind} window taken out together`,
    { timeout: 120000, skip },
    async () => {
      for (let round = 1; round <= 3; round++) {
        const name = `${kind}-three-${round}`;
        const oldId = await openWindow(name, 5, incognito);
        const tabIds = (await tabIdsOf(oldId)).slice(1, 4);
        await takeOutByFirefox([1, 2, 3].map((i) => pages.url(`${name}-${i}`)));
        const newId = await expectTakenOut(tabIds, oldId, `round ${round}`);
        for (const id of [newId, oldId]) await s.run((w) => chrome.windows.remove(w), id);
      }
    },
  );
}

test(
  'Firefox: the old window closed in Tab-Bat right after a tab was taken out: that tab stays open',
  { timeout: 120000, skip },
  async () => {
    for (const type of ['save-close', 'delete']) {
      const oldId = await openWindow(`gone-${type}`, 3, false);
      const [, tabId] = await tabIdsOf(oldId);
      const entry = (await s.viewNodes()).find((n) => n.chromeWindowId === oldId);
      await s.run((id) => chrome.windows.create({ tabId: id }).then(() => undefined), tabId);
      await s.send({ type, nodeId: entry.id });
      assert.ok(
        await waitFor(async () => !(await s.windows()).some((w) => w.id === oldId)),
        `${type}: the old window closed`,
      );
      const newId = await windowOfTab(tabId);
      await waitFor(async () => (await entryTabs(newId))?.includes(tabId), { soft: true });
      assert.deepEqual(await entryTabs(newId), [tabId], type);
      await s.run((w) => chrome.windows.remove(w), newId);
    }
  },
);

test(
  'Firefox: the new window closed as the tab comes into it: the page is kept, not shown as open',
  { timeout: 90000, skip },
  async () => {
    for (let round = 1; round <= 3; round++) {
      const oldId = await openWindow(`at-once-${round}`, 3, false);
      const [first, second, last] = await tabIdsOf(oldId);
      // Not earlier: closed before the tab is in it, Firefox leaves the tab in the old window,
      // though it reports it as closed.
      await s.run(
        (id, old) => {
          chrome.tabs.onActivated.addListener(function close({ tabId, windowId }) {
            if (tabId !== id || windowId === old) return;
            chrome.tabs.onActivated.removeListener(close);
            void chrome.windows.remove(windowId);
          });
          // ignore: the window closes while it opens.
          void chrome.windows.create({ tabId: id }).catch(() => undefined);
        },
        last,
        oldId,
      );
      await waitFor(
        async () => !(await s.windows()).some((w) => w.tabs.some((tab) => tab.id === last)),
      );
      const isOpen = async () => (await s.viewNodes()).some((n) => n.chromeTabId === last);
      await waitFor(async () => !(await isOpen()), { soft: true });
      // Asserting that nothing changes any more: a close is finished after two seconds.
      await sleep(3000);
      assert.equal(await isOpen(), false, `round ${round}: not open`);
      assert.deepEqual(await entryTabs(oldId), [first, second]);
      const url = pages.url(`at-once-${round}-2`);
      const kept = (await s.viewNodes()).filter((n) => n.type === 'tab' && n.url === url);
      assert.equal(kept.length, 1, `round ${round}: the page is kept once`);
    }
    assert.deepEqual(await s.pageErrors(), []);
  },
);

test(
  'Firefox: the new window closed before the tab is in it: the tab is still in the old one, in the tree once',
  { timeout: 90000, skip },
  async () => {
    for (let round = 1; round <= 3; round++) {
      const oldId = await openWindow(`before-${round}`, 3, false);
      const tabIds = await tabIdsOf(oldId);
      const last = tabIds[2];
      await s.run((id) => {
        window.reported = undefined;
        chrome.tabs.onRemoved.addListener(function removed(tabId) {
          if (tabId !== id) return;
          chrome.tabs.onRemoved.removeListener(removed);
          window.reported = true;
        });
        chrome.tabs.onAttached.addListener(function close(tabId, { newWindowId }) {
          chrome.tabs.onAttached.removeListener(close);
          void chrome.windows.remove(newWindowId);
        });
        // Not waited for: Firefox does not answer when the window closes while it opens.
        void chrome.windows.create({ tabId: id }).catch(() => undefined);
      }, last);
      await waitFor(() => s.run(() => window.reported));
      // Whatever Firefox made of it: the tree says the same, with the page there once.
      // Asserting that nothing changes any more: a close is finished after two seconds.
      await sleep(3000);
      assert.deepEqual(await entryTabs(oldId), await tabIdsOf(oldId), `round ${round}`);
      // A read of the old window (its place, when the focus leaves it) adds none.
      const otherId = await openWindow(`before-other-${round}`, 1, false);
      await s.run((id) => chrome.windows.update(id, { focused: true }), oldId);
      await s.run((id) => chrome.windows.update(id, { focused: true }), otherId);
      await sleep(1000);
      assert.deepEqual(await entryTabs(oldId), await tabIdsOf(oldId), `round ${round}, read again`);
      const url = pages.url(`before-${round}-2`);
      const kept = (await s.viewNodes()).filter((n) => n.type === 'tab' && n.url === url);
      assert.equal(kept.length, 1, `round ${round}: one entry`);
      for (const id of [otherId, oldId]) await s.run((w) => chrome.windows.remove(w), id);
    }
    assert.deepEqual(await s.pageErrors(), []);
  },
);
