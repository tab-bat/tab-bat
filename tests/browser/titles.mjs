/* global chrome -- code run in the extension pages */
// Getting titles from their pages, as the tests for Chrome and Firefox share it: the pages
// (one with a title a moment late, one that leads to another address, one that never answers)
// and what a user does in the tree and sees there.
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import assert from 'node:assert/strict';
import { backupOf, descendants, waitFor } from './lib.mjs';

/**
 * Pages on this computer: `late-…` gets its title from a script after loading, `moved-…` leads
 * to `/login`, `silent-…` never answers, `untitled-…` has no title, `check-…` shows a check for
 * bots for two seconds, `missing-…` is a 404; any other path has its name as title. `visits`:
 * the paths asked for. `distrusted`: a page with a certificate no browser trusts.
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
    if (name.startsWith('missing')) {
      response.writeHead(404, { 'Content-Type': 'text/html' }).end('<title>404 Not Found</title>');
      return;
    }
    const check = name.startsWith('check');
    const late = check || name.startsWith('late');
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(
      `<!doctype html><title>${check ? 'Just a moment...' : late ? 'Loading' : `Page ${name}`}</title>` +
        (late
          ? `<script>setTimeout(() => (document.title = 'Page ${name}'), ${check ? 2000 : 500})</script>`
          : ''),
    );
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const secure = createSecureServer(selfSigned(), (_, response) => response.end('never seen'));
  await new Promise((r) => secure.listen(0, '127.0.0.1', r));
  return {
    base,
    visits,
    distrusted: `https://127.0.0.1:${secure.address().port}/secret`,
    /** The address of one of them; a whole address stays. */
    url: (name) => (name.includes('://') ? name : `${base}/${name}`),
    close: () =>
      Promise.all(
        [server, secure].map((one) => {
          const closed = new Promise((r) => one.close(r));
          one.closeAllConnections();
          return closed;
        }),
      ),
  };
}

/** A key and a certificate signed with it, made anew for each run: none is kept in the repository. */
function selfSigned() {
  const der = (tag, ...parts) => {
    const body = Buffer.concat(parts);
    const size = body.length;
    const length = size < 128 ? [size] : size < 256 ? [0x81, size] : [0x82, size >> 8, size & 0xff];
    return Buffer.concat([Buffer.from([tag, ...length]), body]);
  };
  const oid = (hex) => der(0x06, Buffer.from(hex, 'hex'));
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecdsaWithSha256 = der(0x30, oid('2a8648ce3d040302'));
  const commonName = der(0x30, oid('550403'), der(0x0c, Buffer.from('localhost')));
  const name = der(0x30, der(0x31, commonName));
  const time = (text) => der(0x17, Buffer.from(text));
  const content = der(
    0x30,
    der(0x02, Buffer.from([1])),
    ecdsaWithSha256,
    name,
    der(0x30, time('250101000000Z'), time('450101000000Z')),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
  );
  const signature = der(0x03, Buffer.from([0]), sign('sha256', content, privateKey));
  const lines = der(0x30, content, ecdsaWithSha256, signature)
    .toString('base64')
    .match(/.{1,64}/g);
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: ['-----BEGIN CERTIFICATE-----', ...lines, '-----END CERTIFICATE-----', ''].join('\n'),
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
    await noticeSays(tree, 'Title fetched: “Page late-a”');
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

/**
 * Pages that are not the one asked for: the browser's warning about a certificate and its page
 * about a host it does not find, a 404, and a check for bots before the real one. Then many at
 * once, and the keyboard on "Stop" as a run ends by itself.
 */
export async function wrongPageSteps(t, s, tree, pages) {
  await t.test('the test browser looks up no name: every one is unknown to it', async () => {
    const reached = (url) =>
      s.run(
        (u) =>
          fetch(u, { mode: 'no-cors' }).then(
            () => true,
            () => false,
          ),
        url,
      );
    assert.ok(await reached(pages.url('reached')), 'a page on this computer is there');
    // A name that exists: with a lookup, the page would come.
    assert.equal(await reached('https://example.com/'), false);
  });

  await t.test('a warning, an error and an interim page give no title', async () => {
    const unknown = 'http://xn--mnchen-3ya.invalid/';
    const paths = [pages.distrusted, unknown, 'missing-1', 'check-1'];
    const odd = await importBare(s, pages, 'Odd', paths);
    await chooseInMenu(tree, odd.id, 'Get missing titles');
    await noticeSays(tree, '1 of 4 titles fetched. 3 pages gave no title.', 30000);
    assert.deepEqual(await titlesOf(s, odd.tabs), [
      ...paths.slice(0, 3).map(pages.url),
      'Page check-1',
    ]);
  });

  await t.test('many at once, with "parallel": asked first, with how many', async () => {
    // One tab for all pages leaves one closed tab: only several at once are asked about.
    await s.setStorage({ labs: { titlesParallel: true } });
    const paths = Array.from({ length: 25 }, (_, n) => `silent-many-${n}`);
    const many = await importBare(s, pages, 'Many', paths);
    const visited = pages.visits.length;
    const dialog = () =>
      tree.evaluate(() => document.querySelector('#confirmopen-title')?.textContent.trim());
    await chooseInMenu(tree, many.id, 'Get missing titles');
    await waitFor(async () => (await dialog()) === 'Get the titles of 25 tabs?');
    await tree.keyboard.press('Escape');
    await waitFor(async () => !(await dialog()));
    assert.equal(pages.visits.length, visited, 'nothing opened');
    await chooseInMenu(tree, many.id, 'Get missing titles');
    await waitFor(async () => (await dialog()) === 'Get the titles of 25 tabs?');
    await tree.evaluate(() =>
      [...document.querySelectorAll('dialog[open] button')]
        .find((button) => button.textContent.trim() === 'Get titles')
        .click(),
    );
    await waitFor(async () => pages.visits.length === visited + 3);
    await tree.click('.titles .notice-action');
    await noticeSays(tree, 'Stopped. 0 of 25 titles fetched.');
    await s.setStorage({ labs: {} });
  });

  await t.test('the run ends with the keyboard on "Stop": it goes on in the tree', async () => {
    const end = await importBare(s, pages, 'End', ['late-end']);
    await chooseInMenu(tree, end.tabs[0], 'Get title again');
    await tree.waitForSelector('.titles .notice-action');
    await tree.focus('.titles .notice-action');
    await waitFor(async () => (await progress(tree)) === '');
    const inTree = () => tree.evaluate(() => document.activeElement.closest('.tree') !== null);
    assert.ok(await inTree(), 'the focus is in the tree');
    await noticeSays(tree, 'Title fetched: “Page late-end”');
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

/** The tabs open in the browser that show pages of the test, by window, with each window's kind. */
const testWindows = (s, pages) =>
  s.run(
    (base) =>
      chrome.windows.getAll({ populate: true }).then((all) =>
        all
          .map((w) => ({
            incognito: w.incognito,
            state: w.state,
            id: w.id,
            pages: w.tabs
              .map((tab) => tab.url || tab.pendingUrl || '')
              .filter((u) => u.startsWith(base)),
          }))
          .filter((w) => w.pages.length > 0),
      ),
    pages.base,
  );

/**
 * One tab goes through all pages of a run, one after another; and with the experiment
 * "private window", the pages open in a minimized private window that never reaches the tree.
 */
export async function oneTabSteps(t, s, tree, pages, { firefox = false } = {}) {
  await t.test('one tab for all pages: never more than one open at a time', async () => {
    const names = ['one-a', 'late-one-b', 'one-c'];
    const run = await importBare(s, pages, 'One', names);
    await chooseInMenu(tree, run.id, 'Get missing titles');
    let most = 0;
    const done = waitFor(
      async () => (await titlesOf(s, run.tabs)).every((x) => x.startsWith('Page')),
      {
        timeout: 20000,
        every: 100,
        soft: true,
      },
    );
    for (let n = 0; n < 60 && most <= 1; n++) {
      most = Math.max(most, (await openPages(s, pages)).length);
      if ((await titlesOf(s, run.tabs)).every((x) => x.startsWith('Page'))) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(await done, 'all titles fetched');
    assert.ok(most <= 1, `at most one page open at a time (${most})`);
    assert.deepEqual(
      await titlesOf(s, run.tabs),
      names.map((name) => `Page ${name}`),
    );
    await noticeSays(tree, '3 of 3 titles fetched.');
    assert.deepEqual(await openPages(s, pages), []);
  });

  await t.test('in a private window: minimized, never in the tree, closed at the end', async () => {
    await s.setStorage({ labs: { titlesPrivate: true } });
    const names = ['secret-a', 'untitled-private', 'secret-c'];
    const run = await importBare(s, pages, 'Secret', names);
    const count = (await s.nodes()).length;
    await chooseInMenu(tree, run.id, 'Get missing titles');
    const seen = await waitFor(async () => (await testWindows(s, pages)).find((w) => w.incognito), {
      timeout: 10000,
    });
    // Headless Firefox reports the window state as it likes: checked in Chrome.
    if (!firefox) assert.equal(seen.state, 'minimized', 'the private window is minimized');
    const inTree = await s.nodes();
    assert.equal(inTree.length, count, 'no entry came for it');
    assert.ok(
      !inTree.some((n) => n.chromeWindowId === seen.id),
      'the private window is not in the tree',
    );
    await noticeSays(tree, '2 of 3 titles fetched. 1 page gave no title.', 30000);
    assert.deepEqual(await titlesOf(s, run.tabs), [
      'Page secret-a',
      pages.url('untitled-private'),
      'Page secret-c',
    ]);
    const gone = await waitFor(async () => (await testWindows(s, pages)).length === 0, {
      soft: true,
    });
    assert.ok(gone, 'the private window is closed');
    assert.equal((await s.nodes()).length, count, 'no entry came or went');
    await s.setStorage({ labs: {} });
  });
}

/**
 * A window worked tab by tab, with the tab of a title run in it (it opens in the window used
 * last): closing its last open tab still brings the next. The browser closes the window only
 * once the title tab is gone too, later than the next tab used to wait for.
 */
export async function nextTabStep(s, pages) {
  const work = await importBare(s, pages, 'Tab by tab', ['next-1', 'next-2']);
  const node = async (id) => (await s.nodes()).find((n) => n.id === id);
  await s.send({ type: 'restore', nodeId: work.tabs[0] });
  await waitFor(async () => (await node(work.tabs[0]))?.chromeTabId != null);
  await s.send({ type: 'set-next-on-close', nodeId: work.id, mode: 'order' });
  await waitFor(async () => (await node(work.id))?.nextOnClose === 'order');
  const browserWindow = (await node(work.id)).chromeWindowId;
  await s.run((id) => chrome.windows.update(id, { focused: true }).then(() => true), browserWindow);
  const slow = await importBare(s, pages, 'Slow titles', ['silent-next-1', 'silent-next-2']);
  await s.send({ type: 'get-titles', nodeIds: [slow.id], missing: true });
  // The title tab is in the window being worked through.
  const inWindow = () =>
    s.run((id) => chrome.tabs.query({ windowId: id }).then((tabs) => tabs.length), browserWindow);
  assert.ok(await waitFor(async () => (await inWindow()) === 2), 'the title tab is in the window');
  const skipsBefore = (await s.diagnostics()).filter((e) => e.kind === 'next-tab-skip').length;
  await s.run(
    (id) => chrome.tabs.remove(id).then(() => true),
    (await node(work.tabs[0])).chromeTabId,
  );
  const opened = await waitFor(async () => (await node(work.tabs[1]))?.chromeTabId != null, {
    timeout: 15000,
    soft: true,
  });
  const skips = (await s.diagnostics()).filter((e) => e.kind === 'next-tab-skip').length;
  assert.ok(opened, 'the next tab opened');
  assert.equal(skips, skipsBefore, 'no next tab was skipped');
  await s.send({ type: 'stop-titles' });
  await waitFor(async () => (await openPages(s, pages)).every((u) => !u.includes('silent-next')));
}
