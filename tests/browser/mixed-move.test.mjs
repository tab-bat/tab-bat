/* global chrome -- code run in the extension pages and its worker */
// A mixed selection into a normal list, in the real browser: a normal window and a private
// window go together to the end of another list ("Move to list ›", `move-to-list` with the
// user's yes). Only the private window closes and opens again, in a normal window; the normal
// one stays open, the same window. Undo is one step: the normal window goes back and stays
// open, the other closes and opens again in a private window, and nothing of it is stored.
// "Move to new window" on a tab of a private window opens a second private window with it.
// covers: src/lib/background/browser-actions/move.ts, src/lib/background/browser-actions/undo.ts
// covers: src/lib/tree/private-list.ts, src/entrypoints/tree/ConfirmAcross.svelte
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { extensionCopy, launch, pageServer, removeTempDirs, tempDir, waitFor } from './lib.mjs';

let pages;
let s;

before(async () => {
  pages = await pageServer();
  s = await launch({ profile: tempDir('profile'), extension: extensionCopy() });
  await s.ask({
    type: 'lists-edit',
    edit: { kind: 'create', id: 'work', name: 'Work', archiveSize: 50 },
  });
});
after(async () => {
  await s?.close();
  await pages?.close();
  removeTempDirs();
});

/** The windows of the browser by id: whether private, and their addresses. */
async function browserWindows() {
  const all = await s.windows();
  return new Map(
    all.map((w) => [w.id, { incognito: w.incognito, urls: w.tabs.map((tab) => tab.url) }]),
  );
}

/** The browser window that holds an address, or undefined. */
async function windowWith(url) {
  for (const [id, w] of await browserWindows()) if (w.urls.includes(url)) return { id, ...w };
  return undefined;
}

test('a normal and a private window into another list, and undo', { timeout: 120000 }, async () => {
  const normalUrl = pages.url('mixed-normal');
  const privateUrl = pages.url('mixed-private');
  const normalId = await s.run(
    (url) => chrome.windows.create({ url, focused: false }).then((w) => w.id),
    normalUrl,
  );
  const privateId = await s.run(
    (url) => chrome.windows.create({ url, incognito: true, focused: false }).then((w) => w.id),
    privateUrl,
  );
  const nodeOf = async (windowId) =>
    (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId);
  assert.ok(await waitFor(() => nodeOf(normalId)), 'the normal window in the tree');
  assert.ok(await waitFor(() => nodeOf(privateId)), 'the private window in the tree');
  const normal = await nodeOf(normalId);
  const secret = await nodeOf(privateId);
  const home = normal.listId;
  assert.equal(secret.listId, 'private');

  await s.send({
    type: 'move-to-list',
    nodeIds: [normal.id, secret.id],
    listId: 'work',
    reopen: true,
    leave: true,
  });
  const moved = await waitFor(async () => {
    const there = await windowWith(privateUrl);
    return there && !there.incognito ? there : undefined;
  });
  assert.ok(moved, 'the private page opened again in a normal window');
  const windows = await browserWindows();
  assert.ok(!windows.has(privateId), 'the private window closed');
  assert.deepEqual(windows.get(normalId)?.urls, [normalUrl], 'the normal window stayed open');
  let nodes = await waitFor(async () => {
    const all = await s.nodes();
    const n = all.find((x) => x.id === normal.id);
    const p = all.find((x) => x.id === secret.id);
    return n?.listId === 'work' && p?.listId === 'work' ? all : undefined;
  });
  assert.ok(nodes, 'both stored in the other list');
  assert.equal(nodes.find((n) => n.id === normal.id).chromeWindowId, normalId);

  await s.send({ type: 'undo' });
  const back = await waitFor(async () => {
    const there = await windowWith(privateUrl);
    return there?.incognito ? there : undefined;
  });
  assert.ok(back, 'open again in a private window');
  assert.ok(!(await browserWindows()).has(moved.id), 'the normal window it was in closed');
  assert.deepEqual(
    (await browserWindows()).get(normalId)?.urls,
    [normalUrl],
    'the normal window is still the same, open',
  );
  const view = await waitFor(async () => {
    const all = await s.viewNodes();
    return all.find((n) => n.id === secret.id)?.listId === 'private' ? all : undefined;
  });
  assert.ok(view, 'back in the private windows');
  assert.equal(view.find((n) => n.id === secret.id).chromeWindowId, back.id);
  assert.equal(view.find((n) => n.id === normal.id).listId, home);
  nodes = await waitFor(async () => {
    const all = await s.nodes();
    return all.some((n) => n.id === secret.id) ? undefined : all;
  });
  assert.ok(nodes, 'the private window is stored nowhere again');
  assert.ok(!JSON.stringify(nodes).includes('mixed-private'), 'nor its address');
  assert.equal(nodes.find((n) => n.id === normal.id).listId, home);
  // The step was in memory only: not in the session's memory.
  const session = await s.run(() => chrome.storage.session.get(null));
  assert.ok(!JSON.stringify(session.undoSteps ?? null).includes(secret.id));
  assert.deepEqual(s.errors, []);
});

test(
  'a private window merged into a closed window opens it, and undo',
  { timeout: 120000 },
  async () => {
    const keptUrl = pages.url('merge-kept');
    const urls = [pages.url('merge-private-1'), pages.url('merge-private-2')];
    const entry = async (id) => (await s.viewNodes()).find((n) => n.id === id);
    const opened = async (url, incognito) => {
      const id = await s.run(
        (url, incognito) =>
          chrome.windows.create({ url, incognito, focused: false }).then((w) => w.id),
        url,
        incognito,
      );
      const node = await waitFor(async () =>
        (await s.viewNodes()).find((n) => n.type === 'window' && n.chromeWindowId === id),
      );
      assert.ok(node, 'in the tree');
      return node;
    };
    const target = await opened(keptUrl, false);
    await s.send({ type: 'save-close', nodeId: target.id });
    assert.ok(await waitFor(async () => (await entry(target.id))?.chromeWindowId === null));
    const secret = await opened(urls, true);
    assert.ok(
      await waitFor(async () => {
        const all = await s.viewNodes();
        return urls.every((url) => all.some((n) => n.url === url));
      }),
    );

    await s.send({
      type: 'move',
      nodeId: secret.id,
      targetId: target.id,
      position: 'inside',
      reopen: true,
      leave: true,
    });
    const there = await waitFor(async () => {
      const window = await windowWith(urls[0]);
      return window && !window.incognito && window.urls.length === 2 ? window : undefined;
    });
    assert.ok(there, 'the closed window opened with the tabs, as a normal window');
    // The default, "Open the window with these tabs": its own tab stays closed.
    assert.deepEqual(there.urls, urls);
    assert.equal((await entry(target.id)).chromeWindowId, there.id);

    await s.send({ type: 'undo' });
    const back = await waitFor(async () => {
      const window = await windowWith(urls[0]);
      return window?.incognito && window.urls.length === 2 ? window : undefined;
    });
    assert.ok(back, 'open again as a private window');
    assert.ok(await waitFor(async () => (await entry(target.id))?.chromeWindowId === null));
    assert.equal((await entry(secret.id)).chromeWindowId, back.id);
    const stored = await waitFor(async () => {
      const all = await s.nodes();
      return all.some((n) => n.id === secret.id) ? undefined : all;
    });
    assert.ok(stored, 'the private window is stored nowhere again');
    assert.ok(!JSON.stringify(stored).includes('merge-private'), 'nor its addresses');
    assert.deepEqual(s.errors, []);
  },
);

test(
  'a tab of a private window into a new window: a private one, the tab still open',
  { timeout: 120000 },
  async () => {
    const urls = [pages.url('new-private-1'), pages.url('new-private-2')];
    const from = await s.run(
      (url) => chrome.windows.create({ url, incognito: true, focused: false }).then((w) => w.id),
      urls,
    );
    const entryOf = async (url) => (await s.viewNodes()).find((n) => n.url === url);
    assert.ok(await waitFor(async () => (await entryOf(urls[0])) && (await entryOf(urls[1]))));
    const tab = await entryOf(urls[1]);
    await s.send({ type: 'new-window', nodeIds: [tab.id] });
    const made = await waitFor(async () => {
      const there = await windowWith(urls[1]);
      return there && there.id !== from ? there : undefined;
    });
    assert.ok(made, 'the tab is in another window');
    assert.equal(made.incognito, true);
    assert.deepEqual(made.urls, [urls[1]]);
    assert.deepEqual((await browserWindows()).get(from)?.urls, [urls[0]]);
    const moved = await waitFor(async () => {
      const nodes = await s.viewNodes();
      const now = nodes.find((n) => n.id === tab.id);
      const window = nodes.find((n) => n.id === now?.parentId);
      return window?.chromeWindowId === made.id ? { now, window } : undefined;
    });
    assert.ok(moved, 'its entry is in the entry of the new window');
    // The same tab, moved and not loaded again.
    assert.equal(moved.now.chromeTabId, tab.chromeTabId);
    assert.equal(moved.window.listId, 'private');
    assert.ok(!JSON.stringify(await s.nodes()).includes('new-private'), 'stored nowhere');
    assert.deepEqual(s.errors, []);
  },
);
