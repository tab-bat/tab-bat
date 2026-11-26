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
  // A fixed wait: what the first rendering leaves to do is not counted; nothing marks its end.
  await sleep(2000);
  await longTasks();

  await t.test('tabs opening, loading and closing', async () => {
    const windowId = await s.run(
      (urls) => chrome.windows.create({ url: urls, focused: false }).then((window) => window.id),
      Array.from({ length: 10 }, (_, i) => pages.url(`large-${i}`)),
    );
    // A fixed wait: the tabs open and load, and long tasks are counted meanwhile.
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
      // At the pace of a user: long tasks are counted meanwhile.
      await sleep(500);
    }
    await s.run(async (id) => {
      const tabs = await chrome.tabs.query({ windowId: id });
      for (const tab of tabs.slice(1)) await chrome.tabs.remove(tab.id);
    }, windowId);
    // A fixed wait: the closing tabs may make no long tasks in this time either.
    await sleep(3000);
    const long = await longTasks();
    // On the shared CI machines the times swing by seconds from run to run (a single task of
    // 2.8 s in one run, none in the next), so there they are only written down; on the
    // maintainer's machine the budget holds by their time in all, not their number: a busy
    // machine splits the same work into a few more short tasks (before the fix: 13 to 22 long
    // tasks, 2 to 4 s in all; after it: none, or a few of 50 to 120 ms under load).
    const total = long.reduce((sum, ms) => sum + ms, 0);
    const said = `long tasks: ${long.join(', ')} (${Math.round(total)} ms)`;
    if (process.env.CI) console.log(said);
    else assert.ok(total <= 1000, said);
  });
});
