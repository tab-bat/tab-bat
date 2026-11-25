/* global chrome -- code run in the extension pages and its worker */
// Flow 8: the tree view with a tree of real size (450 windows, 11,250 tabs, all expanded).
// Tabs opening, loading and closing must not hold the view up: each change used to make
// every row of the view run again and the browser lay out and draw all of them, a long task
// (over 50 ms) for nearly every change. The bound leaves room for a slow machine, not for
// that.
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

const WINDOWS = 450;
const TABS = 25;

let pages;
let s;
let view;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** The tasks of the view longer than 50 ms (the browser's "long tasks") since the last call. */
const longTasks = () => view.evaluate(() => window.__long.splice(0));

test('a large tree in the view', { timeout: 600000 }, async (t) => {
  const windows = Array.from({ length: WINDOWS }, (_, w) => ({
    id: `w${w}`,
    name: w % 5 === 0 ? `Project ${w}` : undefined,
    tabs: Array.from({ length: TABS }, (_, i) => ({
      id: `w${w}t${i}`,
      url: `https://site${i}.example.com/article/${w}-${i}`,
      title: `Story ${w}-${i} about something`,
    })),
  }));
  await s.send({ type: 'import', data: backupOf(windows) });
  await waitFor(async () => (await s.nodes()).length > WINDOWS * (TABS + 1), {
    timeout: 120000,
    every: 1000,
  });
  view = await s.browser.newPage();
  await view.setViewport({ width: 500, height: 1000 });
  await view.evaluateOnNewDocument(() => {
    window.__long = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__long.push(Math.round(entry.duration));
    }).observe({ type: 'longtask' });
  });
  await view.goto(`${s.base}/tree.html`);
  await waitFor(
    async () =>
      (await view.evaluate(() => document.querySelectorAll('[data-id]').length)) >=
      WINDOWS * (TABS + 1),
    { timeout: 120000, every: 500 },
  );
  await sleep(2000);
  await longTasks();

  await t.test('tabs opening, loading and closing', async () => {
    const windowId = await s.run(
      (urls) => chrome.windows.create({ url: urls, focused: false }).then((window) => window.id),
      Array.from({ length: 10 }, (_, i) => pages.url(`large-${i}`)),
    );
    await sleep(3000);
    for (let i = 0; i < 5; i++) {
      await s.run(
        async (id, url) => {
          const [tab] = await chrome.tabs.query({ windowId: id });
          await chrome.tabs.update(tab.id, { url });
        },
        windowId,
        pages.url(`large-next-${i}`),
      );
      await sleep(500);
    }
    await s.run(async (id) => {
      const tabs = await chrome.tabs.query({ windowId: id });
      for (const tab of tabs.slice(1)) await chrome.tabs.remove(tab.id);
    }, windowId);
    await sleep(3000);
    const long = await longTasks();
    // Their time in all, not their number: a slower machine (CI) splits the same work into a
    // few more tasks of 100 ms. Before the fix it was 2 to 4 s here, after it 0 locally and
    // under 1 s in CI.
    const total = long.reduce((sum, ms) => sum + ms, 0);
    assert.ok(total <= 1500, `long tasks: ${long.join(', ')} (${Math.round(total)} ms)`);
  });
});
