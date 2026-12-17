/* global chrome -- code run in the extension pages and its worker */
// "Close the other tabs and keep them": the other tabs of the window close in the browser and
// stay saved in their places, a pinned one comes back pinned when it is opened, and one undo
// brings them all back open.
// covers: src/lib/background/browser-actions/closing.ts, src/lib/tree/tree-actions.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  descendants,
  extensionCopy,
  launch,
  pageServer,
  removeTempDirs,
  settled,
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

/** The window in the tree as text: entries with their depth, open tabs marked with "*". */
function shape(nodes, windowNodeId, prefix) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depth = (n) => {
    let d = 0;
    for (let p = byId.get(n.parentId); p && p.id !== windowNodeId; p = byId.get(p.parentId)) d++;
    return d;
  };
  return descendants(nodes, windowNodeId).map((n) => {
    const label =
      n.type === 'tab'
        ? `${n.url.slice(`${pages.base}/${prefix}-`.length)}${n.chromeTabId === null ? '' : '*'}`
        : n.type === 'group'
          ? `[${n.title}/${n.color}]`
          : n.type;
    return `${'  '.repeat(depth(n))}${label}`;
  });
}

/** The window in the browser as text: tabs in order, pinned ones marked, with their group. */
async function strip(windowId, prefix) {
  if (!windowId) return [];
  return s.run(
    async (id, start) => {
      const tabs = await chrome.tabs.query({ windowId: id }).catch(() => []);
      const groups = new Map(
        (await chrome.tabGroups.query({ windowId: id }).catch(() => [])).map((g) => [g.id, g]),
      );
      return tabs.map((tab) => {
        const g = groups.get(tab.groupId);
        const name = (tab.pendingUrl || tab.url).replace(start, '');
        return `${name}${tab.pinned ? ' (pinned)' : ''}${g ? ` [${g.title}/${g.color}]` : ''}`;
      });
    },
    windowId,
    `${pages.base}/${prefix}-`,
  );
}

/**
 * A tab opened in the background into a window, once the tree has it: the tabs come into the
 * tree one by one, in the order they opened, as a user opens them.
 */
async function openTabIn(windowId, url) {
  const id = await s.run(
    async (windowId, url) => (await chrome.tabs.create({ windowId, url, active: false })).id,
    windowId,
    url,
  );
  await waitFor(async () => (await s.nodes()).some((n) => n.chromeTabId === id));
  return id;
}

/** A named window: p (pinned), a, a green group "Group" with g1 and g2, c. */
async function makeWindow(prefix) {
  const urls = ['p', 'a', 'g1', 'g2', 'c'].map((n) => pages.url(`${prefix}-${n}`));
  const { windowId, firstId } = await s.run(async (url) => {
    const w = await chrome.windows.create({ url, focused: false });
    const [first] = await chrome.tabs.query({ windowId: w.id });
    await chrome.tabs.update(first.id, { pinned: true });
    return { windowId: w.id, firstId: first.id };
  }, urls[0]);
  const ids = [firstId];
  for (const url of urls.slice(1)) {
    ids.push(await openTabIn(windowId, url));
  }
  await s.run(
    async (windowId, tabIds) => {
      const group = await chrome.tabs.group({ tabIds, createProperties: { windowId } });
      await chrome.tabGroups.update(group, { title: 'Group', color: 'green' });
    },
    windowId,
    [ids[2], ids[3]],
  );
  assert.deepEqual(await settled(s, 15000), []);
  const win = (await s.nodes()).find((n) => n.type === 'window' && n.chromeWindowId === windowId);
  await s.send({ type: 'rename', nodeId: win.id, name: prefix });
  await waitFor(async () => (await s.nodes()).some((n) => n.name === prefix));
  const nodes = await s.nodes();
  const w = {
    id: win.id,
    tab: (name) => nodes.find((n) => n.type === 'tab' && n.url === pages.url(`${prefix}-${name}`)),
    open: async () => (await s.nodes()).find((n) => n.id === win.id)?.chromeWindowId ?? null,
    treeNow: async () => shape(await s.nodes(), win.id, prefix),
    stripNow: async () => strip(await w.open(), prefix),
  };
  assert.deepEqual(await w.treeNow(), ['p*', 'a*', '[Group/green]', '  g1*', '  g2*', 'c*']);
  assert.deepEqual(await w.stripNow(), [
    'p (pinned)',
    'a',
    'g1 [Group/green]',
    'g2 [Group/green]',
    'c',
  ]);
  return w;
}

test('close the other tabs and keep them', { timeout: 180000 }, async (t) => {
  await t.test('saved in their places; one undo opens them all again', async () => {
    const w = await makeWindow('undo');
    await s.send({ type: 'save-close-others', nodeIds: [w.tab('c').id] });
    assert.ok(
      await waitFor(async () => (await w.stripNow()).join() === 'c'),
      `only c open: ${(await w.stripNow()).join()}`,
    );
    assert.deepEqual(await settled(s), []);
    assert.deepEqual(await w.treeNow(), ['p', 'a', '[Group/green]', '  g1', '  g2', 'c*']);
    assert.equal((await s.nodes()).find((n) => n.id === w.tab('p').id).pinned, true);
    await s.send({ type: 'undo' });
    assert.ok(
      await waitFor(async () => (await w.stripNow()).length === 5),
      `all open again: ${(await w.stripNow()).join()}`,
    );
    assert.deepEqual(await settled(s), []);
    assert.deepEqual(await w.treeNow(), ['p*', 'a*', '[Group/green]', '  g1*', '  g2*', 'c*']);
    assert.deepEqual(await w.stripNow(), [
      'p (pinned)',
      'a',
      'g1 [Group/green]',
      'g2 [Group/green]',
      'c',
    ]);
  });

  await t.test('a pinned tab closed with the others opens pinned again', async () => {
    const w = await makeWindow('pinned');
    await s.send({ type: 'save-close-others', nodeIds: [w.tab('a').id, w.tab('g2').id] });
    assert.ok(
      await waitFor(async () => (await w.stripNow()).join() === 'a,g2 [Group/green]'),
      `a and g2 open: ${(await w.stripNow()).join()}`,
    );
    assert.deepEqual(await settled(s), []);
    assert.deepEqual(await w.treeNow(), ['p', 'a*', '[Group/green]', '  g1', '  g2*', 'c']);
    await s.send({ type: 'restore', nodeId: w.tab('p').id });
    assert.ok(
      await waitFor(async () => (await w.stripNow()).includes('p (pinned)')),
      `p open and pinned: ${(await w.stripNow()).join()}`,
    );
    assert.deepEqual(await settled(s), []);
    assert.deepEqual(await w.stripNow(), ['p (pinned)', 'a', 'g2 [Group/green]']);
    assert.deepEqual(await w.treeNow(), ['p*', 'a*', '[Group/green]', '  g1', '  g2*', 'c']);
  });
});
