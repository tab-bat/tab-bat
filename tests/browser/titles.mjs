/* global chrome -- code run in the extension pages */
// Getting titles from their pages, as the tests for Chrome and Firefox share it: the pages
// (one with a title a moment late, one that leads to another address, one that never answers)
// and what a user does in the tree and sees there.
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { backupOf, descendants, waitFor } from './lib.mjs';

/**
 * Pages on this computer: `late-…` gets its title from a script after loading, `moved-…` leads
 * to `/login`, `silent-…` never answers, `untitled-…` has no title; any other path has its name as title. `visits`: the
 * paths asked for.
 */
export async function titlePages() {
  const visits = [];
  const server = createServer((request, response) => {
    const name = request.url.slice(1);
    visits.push(name);
    if (name.startsWith('silent')) return;
    if (name.startsWith('moved')) {
      response.writeHead(302, { Location: '/login' }).end();
      return;
    }
    if (name.startsWith('untitled')) {
      response.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>No title');
      return;
    }
    const late = name.startsWith('late');
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(
      `<!doctype html><title>${late ? 'Loading' : `Page ${name}`}</title>` +
        (late ? `<script>setTimeout(() => (document.title = 'Page ${name}'), 500)</script>` : ''),
    );
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    visits,
    url: (name) => `${base}/${name}`,
    close: () => {
      const closed = new Promise((r) => server.close(r));
      server.closeAllConnections();
      return closed;
    },
  };
}

/** Imports a saved window whose tabs show only their addresses; gives its id and its tabs'. */
export async function importBare(s, pages, name, paths) {
  const tabs = paths.map((path) => ({ id: `${name}-${path}`, url: pages.url(path) }));
  await s.send({ type: 'import', data: backupOf([{ id: name, name, tabs }]) });
  return waitFor(async () => {
    const nodes = await s.nodes();
    const window = nodes.find((n) => n.type === 'window' && n.name === name);
    if (!window) return undefined;
    const inside = descendants(nodes, window.id).filter((n) => n.type === 'tab');
    if (inside.length !== paths.length) return undefined;
    return { id: window.id, tabs: inside.map((n) => n.id) };
  });
}

export const titlesOf = async (s, ids) => {
  const nodes = await s.nodes();
  return ids.map((id) => nodes.find((n) => n.id === id)?.title);
};

/** The addresses of the tabs open in the browser that are pages of the test. */
export const openPages = (s, pages) =>
  s.run(
    (base) =>
      chrome.tabs
        .query({})
        .then((tabs) =>
          tabs.map((t) => t.url || t.pendingUrl || '').filter((u) => u.startsWith(base)),
        ),
    pages.base,
  );

/** Right-clicks a row and chooses an entry of its context menu. */
export async function chooseInMenu(tree, id, label) {
  await tree.waitForSelector(`.row[data-id="${id}"] .main`);
  await tree.click(`.row[data-id="${id}"] .main`, { button: 'right' });
  await tree.waitForSelector('.context-menu');
  const chosen = await tree.evaluate((text) => {
    const item = [...document.querySelectorAll('.context-menu [role="menuitem"]')].find(
      (entry) => entry.querySelector('.label')?.textContent.trim() === text,
    );
    item?.click();
    return item !== undefined;
  }, label);
  assert.ok(chosen, `the menu offers "${label}"`);
}

/** The notice at the end of a run; waits for it, and closes it. */
export async function noticeSays(tree, text, timeout = 20000) {
  const seen = () =>
    tree.evaluate(
      () => document.querySelector('.floating [role="status"] span')?.textContent ?? '',
    );
  const said = await waitFor(async () => (await seen()) === text, { timeout, soft: true });
  assert.ok(said, `the notice says "${text}" (it says "${await seen()}")`);
  await tree.evaluate(() =>
    document.querySelector('.floating [role="status"] button[aria-label]')?.click(),
  );
}

const progress = (tree) =>
  tree.evaluate(() => document.querySelector('.titles span')?.textContent ?? '');

/** One tab, several with one that leads elsewhere, stopping, and undo. */
export async function titleSteps(t, s, tree, pages) {
  const trip = await importBare(s, pages, 'Trip', ['late-a', 'b', 'moved', 'c', 'd']);
  const bare = ['late-a', 'b', 'moved', 'c', 'd'].map(pages.url);
  const count = (await s.nodes()).length;

  await t.test('one tab: the title it settles on, and nothing else changes', async () => {
    await chooseInMenu(tree, trip.tabs[0], 'Get title again');
    await noticeSays(tree, 'Title fetched.');
    assert.deepEqual(await titlesOf(s, trip.tabs), ['Page late-a', ...bare.slice(1)]);
    const nodes = await s.nodes();
    assert.equal(nodes.length, count, 'no entry came or went');
    const tab = nodes.find((n) => n.id === trip.tabs[0]);
    assert.equal(tab.chromeTabId, null, 'it is still saved');
    assert.equal(tab.parentId, trip.id);
    assert.deepEqual(await openPages(s, pages), [], 'its tab is closed again');
  });

  await t.test('a window: only the missing ones; another address keeps its title', async () => {
    const visited = pages.visits.length;
    await chooseInMenu(tree, trip.id, 'Get missing titles');
    await waitFor(async () => (await progress(tree)).startsWith('Getting titles: '), { every: 50 });
    const spoken = await tree.evaluate(() =>
      [...document.querySelectorAll('.sr-only[role="status"]')].map((e) => e.textContent.trim()),
    );
    assert.ok(spoken.includes('Getting the titles of 4 tabs'), `for screen readers: ${spoken}`);
    await noticeSays(tree, '3 of 4 titles fetched. 1 page went to another address.');
    const fetched = ['Page late-a', 'Page b', bare[2], 'Page c', 'Page d'];
    assert.deepEqual(await titlesOf(s, trip.tabs), fetched);
    assert.ok(!pages.visits.slice(visited).includes('late-a'), 'one with a title is not visited');
    assert.equal((await s.nodes()).length, count);
    assert.deepEqual(await openPages(s, pages), []);
    assert.equal(await progress(tree), '', 'the progress is gone');

    await s.send({ type: 'undo' });
    await waitFor(async () => (await titlesOf(s, trip.tabs))[1] === bare[1]);
    assert.deepEqual(await titlesOf(s, trip.tabs), ['Page late-a', ...bare.slice(1)]);
  });

  await t.test('stopped: titles already there stay, the tabs close', async () => {
    const slow = await importBare(s, pages, 'Slow', ['e', 'silent-1', 'silent-2', 'silent-3', 'f']);
    await chooseInMenu(tree, slow.id, 'Get missing titles');
    await waitFor(async () => (await titlesOf(s, slow.tabs))[0] === 'Page e');
    await tree.click('.titles .notice-action');
    await noticeSays(tree, 'Stopped. 1 of 5 titles fetched.');
    assert.deepEqual(await titlesOf(s, slow.tabs), [
      'Page e',
      ...['silent-1', 'silent-2', 'silent-3', 'f'].map(pages.url),
    ]);
    await waitFor(async () => (await openPages(s, pages)).length === 0);
    assert.ok(!pages.visits.includes('f'), 'the rest is not opened');
  });

  await t.test('no answer: it gives up after a while and says so', async () => {
    const silent = await importBare(s, pages, 'Silent', ['silent-4']);
    await chooseInMenu(tree, silent.tabs[0], 'Get title again');
    await noticeSays(tree, 'The page gave no title. The tab keeps the one it has.', 30000);
    assert.deepEqual(await titlesOf(s, silent.tabs), [pages.url('silent-4')]);
    assert.deepEqual(await openPages(s, pages), []);
  });
}

/** Goes to the tab opened for a title, as a user who clicks it: it stays, as an ordinary tab. */
export async function takesOver(s, tree, pages) {
  const taken = await importBare(s, pages, 'Taken', ['silent-5', 'other-1', 'other-2']);
  await chooseInMenu(tree, taken.tabs[0], 'Get title again');
  const url = pages.url('silent-5');
  const tabId = await waitFor(() =>
    s.run(
      (u) =>
        chrome.tabs
          .query({})
          .then(
            (all) =>
              all.find((t) => (t.pendingUrl || t.url) === u || t.title.endsWith('silent-5'))?.id,
          ),
      url,
    ),
  );
  assert.ok(!(await s.nodes()).some((n) => n.chromeTabId === tabId), 'not in the tree before');
  await s.run((id) => chrome.tabs.update(id, { active: true }).then(() => true), tabId);
  await waitFor(async () => (await s.nodes()).some((n) => n.chromeTabId === tabId));
  await noticeSays(tree, 'The tab changed in the meantime. It keeps its title.');
  const tab = await s.run((id) => chrome.tabs.get(id), tabId);
  assert.equal(tab.mutedInfo.muted, false, 'with sound again');
  await s.run((id) => chrome.tabs.remove(id).then(() => true), tabId);
}
