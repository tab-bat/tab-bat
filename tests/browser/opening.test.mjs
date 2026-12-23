/* global chrome -- code run in the extension pages */
// A saved window closed while Tab-Bat opens it, in Chrome and in Firefox: closed from
// `tabs.onCreated` of its first tab (at once, and after a `setTimeout` 0), before the
// browser has answered `windows.create` (Firefox then never answers), or of a tab opened into
// it. The background still answers the next message, and the window and its tabs stay saved,
// nothing twice. Firefox is skipped without a test Firefox in
// `.browsers/` on a developer's machine; on CI that fails.
// covers: src/lib/background/browser-actions/opening.ts, src/lib/background/time-limit.ts
// covers: src/lib/background/commit.ts, src/lib/tree/sync.ts
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  descendants,
  launch,
  extensionCopy,
  pageServer,
  removeTempDirs,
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

let pages;
const sessions = [];

after(async () => {
  for (const s of sessions) await s.close().catch(() => undefined);
  await pages?.close();
  removeTempDirs();
});

/** How long the background may take to answer once the window is gone. */
const ANSWER_MS = 30000;

/**
 * Whether the background answers a new view (its snapshot comes from the queue) within
 * `ANSWER_MS`; gives its nodes, or undefined.
 */
async function answered(s) {
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(() => resolve(undefined), ANSWER_MS)));
  try {
    return await Promise.race([s.viewNodes().catch(() => undefined), late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Opens a saved window and closes it from `tabs.onCreated` of the `nth` tab of a window that
 * was not there before (1: the tab it is created with; 2: the first tab opened into it): at
 * once, or after a `setTimeout` 0. Then the background must answer, and the window and its
 * tabs stay saved.
 */
async function closedWhileOpening(s, name, { later = false, nth = 1 } = {}) {
  pages ??= await pageServer();
  const urls = ['a', 'b', 'c'].map((n) => pages.url(`${name}-${n}`));
  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      { id: name, name, tabs: urls.map((url, i) => ({ id: `${name}${i}`, url, title: `T${i}` })) },
    ]),
  });
  const w = await waitFor(async () =>
    (await s.viewNodes()).find((n) => n.type === 'window' && n.name === name),
  );
  await s.run(
    async (laterClose, at) => {
      const known = new Set((await chrome.windows.getAll()).map((window) => window.id));
      globalThis.closer = { closed: false, seen: 0 };
      const close = (tab) => {
        if (globalThis.closer.closed || known.has(tab.windowId)) return;
        if (++globalThis.closer.seen < at) return;
        globalThis.closer.closed = true;
        const remove = () => chrome.windows.remove(tab.windowId).catch(() => undefined);
        if (laterClose) setTimeout(remove, 0);
        else void remove();
      };
      if (globalThis.closerListener)
        chrome.tabs.onCreated.removeListener(globalThis.closerListener);
      globalThis.closerListener = close;
      chrome.tabs.onCreated.addListener(close);
    },
    later,
    nth,
  );
  await s.send({ type: 'restore', nodeId: w.id });
  assert.ok(
    await waitFor(() => s.run(() => globalThis.closer.closed)),
    'the window was closed while it opened',
  );
  const nodes = await answered(s);
  assert.ok(nodes, 'the background answers after the window closed while it opened');
  const node = nodes.find((n) => n.id === w.id);
  assert.ok(node, 'the window stays saved');
  assert.deepEqual(
    descendants(nodes, w.id)
      .filter((n) => n.type === 'tab')
      .map((n) => n.url),
    urls,
    'its tabs stay saved',
  );
  // Nothing twice once the browser is done with it.
  const later2 = await waitFor(
    async () => {
      const all = await s.viewNodes();
      const window = all.find((n) => n.id === w.id);
      return window && window.chromeWindowId === null ? all : undefined;
    },
    { timeout: 15000 },
  );
  assert.equal(
    later2.filter((n) => n.type === 'tab' && urls.includes(n.url)).length,
    urls.length,
    'no entry twice',
  );
}

/** Each way of closing it, in this browser; the window's tabs are named after `prefix`. */
async function eachWay(t, s, prefix) {
  await t.test('closed when its second tab opens', () =>
    closedWhileOpening(s, `${prefix}-second`, { nth: 2 }),
  );
  await t.test('closed when its last tab opens', () =>
    closedWhileOpening(s, `${prefix}-last`, { nth: 3 }),
  );
  await t.test('closed from tabs.onCreated of its first tab', () =>
    closedWhileOpening(s, `${prefix}-at-once`),
  );
  await t.test('closed after a setTimeout 0', () =>
    closedWhileOpening(s, `${prefix}-later`, { later: true }),
  );
}

test('Chrome: a saved window closed while it opens', { timeout: 300000 }, async (t) => {
  const s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  sessions.push(s);
  await eachWay(t, s, 'chrome');
});

test(
  'Firefox: a saved window closed while it opens',
  { timeout: 300000, skip: firefoxSkip() },
  async (t) => {
    requireFirefox();
    const s = await launchFirefox({ profile: firefoxProfile(), extension: firefoxExtensionCopy() });
    sessions.push(s);
    await s.send({ type: 'ping' });
    await eachWay(t, s, 'ff');
  },
);
