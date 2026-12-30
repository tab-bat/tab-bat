/* global chrome -- code run in the extension pages */
// A saved window closed while Tab-Bat opens it, in Chrome and in Firefox: closed from
// `tabs.onCreated` of its first tab (at once, and after a `setTimeout` 0), before the
// browser has answered `windows.create` (Firefox then never answers), or of a tab opened into
// it. The background still answers the next message, and the window and its tabs stay saved,
// nothing twice. Firefox is skipped without a test Firefox in
// `.browsers/` on a developer's machine; on CI that fails.
// And more tabs at once than the limit, from another device or with a move into a closed window:
// a question first, nothing opens or moves before the yes.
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

/** The limit at two tabs: three of another device, and a tab moved to a closed window's three. */
async function asksBeforeMany(s, prefix) {
  await s.setStorage({ openWarningTabs: 2, moveIntoSaved: 'open-all' });
  const urls = (name) => [1, 2, 3].map((i) => pages.url(`${prefix}-${name}-${i}`));
  const openUrls = () =>
    s.run(() => chrome.tabs.query({}).then((tabs) => tabs.map((tab) => tab.pendingUrl || tab.url)));
  const opened = async (list) => {
    const now = await openUrls();
    return list.filter((url) => now.includes(url)).length;
  };
  const asked = (type) =>
    waitFor(async () =>
      (await s.messages()).find((m) => m.type === 'confirm-open' && m.request.type === type),
    );

  const remote = {
    type: 'remote-open',
    machineId: 'machine-2',
    tabs: urls('remote').map((url) => ({ url, title: url })),
    asWindow: true,
  };
  await s.send(remote);
  const first = await asked('remote-open');
  assert.equal(first.count, 3);
  assert.equal(await opened(urls('remote')), 0, 'nothing before the yes');
  await s.send({ ...first.request, confirmed: true });
  assert.ok(await waitFor(async () => (await opened(urls('remote'))) === 3), 'open after it');

  await s.send({
    type: 'import',
    target: 'keep',
    data: backupOf([
      {
        id: 'many',
        name: `${prefix} many`,
        tabs: urls('saved').map((url, i) => ({ id: `m${i}`, url })),
      },
    ]),
  });
  const target = await waitFor(async () =>
    (await s.nodes()).find((n) => n.name === `${prefix} many`),
  );
  const tab = await waitFor(async () =>
    (await s.nodes()).find((n) => n.url === urls('remote')[0] && n.chromeTabId),
  );
  const move = { type: 'move', nodeId: tab.id, targetId: target.id, position: 'inside' };
  await s.send(move);
  const second = await asked('move');
  assert.equal(second.count, 3);
  assert.equal(await opened(urls('saved')), 0);
  const parent = async () => (await s.nodes()).find((n) => n.id === tab.id)?.parentId;
  assert.equal(await parent(), tab.parentId, 'not moved before the yes');
  await s.send({ ...second.request, confirmed: true });
  assert.ok(await waitFor(async () => (await opened(urls('saved'))) === 3), 'all of them open');
  assert.equal(await parent(), target.id);
}

test('Chrome: a saved window closed while it opens', { timeout: 300000 }, async (t) => {
  const s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  sessions.push(s);
  await eachWay(t, s, 'chrome');
  await t.test('many tabs at once: a question first', () => asksBeforeMany(s, 'chrome'));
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
    await t.test('many tabs at once: a question first', () => asksBeforeMany(s, 'ff'));
  },
);
