/* global chrome -- code run in the extension pages and its worker */
// Flow 8: the tree view with a tree of real size (450 windows, 11,250 tabs, all expanded).
// The view opens at once (it is a virtual list: only the rows near the view are in the
// page; the nested tree before it took 6 to 9 s here), and tabs opening, loading and closing,
// the keys and typing in the search must not hold it up: each change used to make every row
// of the view run again and the browser lay out and draw all of them, a long task (over 50
// ms) for nearly every change. The bounds leave room for a slow machine, not for that.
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
  const opening = Date.now();
  await view.goto(`${s.base}/tree.html`);
  // The rows in view are drawn, and the list is as tall as the whole tree.
  await view.waitForFunction(
    (rows) =>
      document.querySelector('.tree .row[data-id]') !== null &&
      document.documentElement.scrollHeight > rows * 20,
    { timeout: 120000, polling: 50 },
    WINDOWS * (TABS + 1),
  );
  const opened = Date.now() - opening;
  const openSaid = `the view opened in ${opened} ms`;
  console.log(openSaid);
  // On the shared CI machines only written down (see below). Measured at about 0.35 s with
  // the virtual list on a machine under other load; 6.5 s with the nested tree.
  if (!process.env.CI) assert.ok(opened <= 2000, openSaid);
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

  // Moving the focus and opening the context menu used to run every row of the view again
  // (each row read the view's focus, tab stop and menu entry in its own markup): 95 to 120
  // ms of script for each arrow key, about 400 ms for the menu opening and closing. Each
  // row now has its own answer, and only the rows whose answer changed run.
  await t.test('arrow keys and the context menu', async () => {
    const cdp = await view.createCDPSession();
    await cdp.send('Performance.enable');
    /** The script time of the view so far, in ms (the page's own counter). */
    const scriptTime = async () => {
      const { metrics } = await cdp.send('Performance.getMetrics');
      return metrics.find((metric) => metric.name === 'ScriptDuration').value * 1000;
    };
    const focused = () =>
      view.evaluate(() => document.activeElement?.closest('.row')?.dataset.id ?? null);
    await view.evaluate(() => window.scrollTo(0, 0));
    await view.click('.tree .row .main');
    const first = await focused();
    assert.ok(first, 'a row has the focus after a click');
    // A fixed wait: what the click leaves to do is not counted.
    await sleep(1000);
    await longTasks();

    const KEYS = 20;
    const before = await scriptTime();
    for (let i = 0; i < KEYS; i++) {
      await view.keyboard.press('ArrowDown');
      // At the pace of a held key: long tasks are counted meanwhile.
      await sleep(100);
    }
    const perKey = ((await scriptTime()) - before) / KEYS;
    const longKeys = await longTasks();
    assert.notEqual(await focused(), first, 'the focus moved');

    const beforeMenu = await scriptTime();
    await view.keyboard.press('ContextMenu');
    await view.waitForSelector('.row.menu-target');
    await sleep(300);
    await view.keyboard.press('Escape');
    await waitFor(async () => (await view.$('.row.menu-target')) === null);
    await sleep(300);
    const menu = (await scriptTime()) - beforeMenu;
    const longMenu = await longTasks();
    await cdp.detach();

    const said =
      `script per arrow key: ${perKey.toFixed(1)} ms (long tasks: ${longKeys.join(', ') || 'none'}); ` +
      `context menu open and close: ${menu.toFixed(0)} ms (long tasks: ${longMenu.join(', ') || 'none'})`;
    console.log(said);
    // As above: on the shared CI machines the times are only written down. Before the fix
    // every key was a long task of 100 to 170 ms and the menu two of about 200 ms; the bound
    // leaves room for a busy machine, not for that.
    if (!process.env.CI) {
      assert.ok(perKey <= 30, said);
      assert.ok(longKeys.length <= 2, said);
      assert.ok(menu <= 150, said);
    }
  });

  // Ctrl+A widens the selection step by step (up to six steps, the private ones passed over
  // here as there are none), the last steps to every row of the tree; each
  // press must stay short, and Esc must clear it as fast.
  await t.test('Ctrl+A step by step, up to everything', async () => {
    await view.evaluate(() => window.scrollTo(0, 0));
    await view.click('.tree .row .main');
    // A fixed wait: what the click leaves to do is not counted.
    await sleep(500);
    await longTasks();
    /** The selected rows among those in the page, and those in the page. */
    const selectedInPage = () =>
      view.evaluate(() => [
        document.querySelectorAll('.tree [role="treeitem"][aria-selected="true"]').length,
        document.querySelectorAll('.tree [role="treeitem"]').length,
      ]);
    const times = [];
    for (let i = 0; i < 6; i++) {
      const start = Date.now();
      await view.keyboard.down('Control');
      await view.keyboard.press('a');
      await view.keyboard.up('Control');
      // The drawing after the key is counted too: the next frame comes after it.
      await view.evaluate(() => new Promise((done) => requestAnimationFrame(() => done())));
      times.push(Date.now() - start);
    }
    const [selected, inPage] = await selectedInPage();
    assert.equal(selected, inPage, 'every row in the page is selected after six presses');
    const long = await longTasks();
    const escape = Date.now();
    await view.keyboard.press('Escape');
    await view.waitForFunction(
      () => document.querySelector('.tree [aria-selected="true"]') === null,
      { polling: 20 },
    );
    const cleared = Date.now() - escape;
    const said =
      `Ctrl+A presses: ${times.join(', ')} ms (long tasks: ${long.join(', ') || 'none'}); ` +
      `Esc: ${cleared} ms`;
    console.log(said);
    // As above: on the shared CI machines the times are only written down.
    if (!process.env.CI) {
      assert.ok(Math.max(...times) <= 500, said);
      assert.ok(cleared <= 500, said);
    }
  });

  // Typing in the search used to cost 110 to 360 ms of main thread per key, once 1.8 s, with
  // every row in the page; with the virtual list 15 keys typed fast took 0.1 to 0.3 s in all.
  await t.test('typing in the search', async () => {
    await view.focus('.search input');
    // A fixed wait: what the focus leaves to do is not counted.
    await sleep(500);
    await longTasks();
    const typing = Date.now();
    await view.keyboard.type('Story 12', { delay: 30 });
    // The search runs once typing pauses: until it counts its matches.
    await view.waitForFunction(() => document.querySelector('.search .matches') !== null, {
      timeout: 30000,
      polling: 50,
    });
    const typed = Date.now() - typing;
    // A fixed wait: the drawing of the matches is counted too.
    await sleep(500);
    const long = await longTasks();
    const said = `typing 8 keys and the search: ${typed} ms (long tasks: ${long.join(', ') || 'none'})`;
    console.log(said);
    if (!process.env.CI) {
      assert.ok(Math.max(0, ...long) <= 200, said);
    }
    await view.click('.clear-search');
  });
});
