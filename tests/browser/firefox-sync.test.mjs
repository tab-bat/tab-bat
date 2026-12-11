/* global chrome -- code run in the extension pages */
// Sync in Firefox: two Firefox profiles (two devices) against the Tab-Bat server from
// `server/`, on this computer with a test token and its database in a temp folder. Device A
// has a list with a window; B, set up second, knows A's list but has it not loaded: nothing
// of it in B's tree, not shown read only, no sync warning. Set to read only (as Settings →
// Lists does), B shows it with its window; set active, the window arrives in B's tree.
// The access to the server and the consent to send "browsing activity" are asked for in one
// click, as the settings do when connecting, and granted without the prompt
// (`GRANT_WITHOUT_PROMPT`, see firefox.mjs).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backupOf,
  descendants,
  pageServer,
  removeTempDirs,
  rounds,
  roundsEnded,
  tabBatServer,
  waitFor,
} from './lib.mjs';
import {
  GRANT_WITHOUT_PROMPT,
  firefoxExtensionCopy,
  firefoxProfile,
  firefoxSkip,
  launchFirefox,
  requireFirefox,
} from './firefox.mjs';

let pages;
let server;
let a;
let b;
const skip = firefoxSkip();

async function device(name) {
  const s = await launchFirefox({
    profile: firefoxProfile(),
    extension: firefoxExtensionCopy(),
    prefs: GRANT_WITHOUT_PROMPT,
  });
  s.name = name;
  return s;
}

/** Connects a device to the server, as the settings do: access and consent, then the server. */
async function connect(s) {
  const granted = await s.grant({
    origins: ['http://127.0.0.1/*'],
    data_collection: ['browsingActivity'],
  });
  assert.equal(granted, true, `${s.name}: access and consent granted`);
  await s.setStorage({
    sync: {
      target: 'off',
      url: '',
      user: '',
      password: '',
      folder: 'Tab-Bat',
      machineName: s.name,
      encryption: 'none',
    },
    rooms: { server: { url: server.url, token: server.token, enabled: true } },
  });
}

before(async () => {
  if (skip) return;
  requireFirefox();
  pages = await pageServer();
  server = await tabBatServer();
  a = await device('Device A');
  b = await device('Device B');
});
after(async () => {
  await a?.close();
  await b?.close();
  await server?.stop();
  await pages?.close();
  removeTempDirs();
});

const listsOf = async (s) => (await s.storage('lists')).lists ?? [];
const windowNamed = (nodes, name) => nodes.find((n) => n.type === 'window' && n.name === name);
const tabsBelow = (nodes, id) =>
  descendants(nodes, id)
    .filter((n) => n.type === 'tab')
    .map((n) => n.url);

/**
 * What a view is told when it connects, up to the active tab, which the background sends
 * after everything else it says at the start (the trees shown read only among it): read
 * from a port of its own, not from messages that may never have come.
 */
async function greeting(s) {
  const page = await s.control();
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const got = [];
        const port = chrome.runtime.connect({ name: 'tree-view' });
        const timer = setTimeout(() => {
          port.disconnect();
          reject(new Error(`no 'active-tab' after: ${got.map((m) => m.type).join(', ')}`));
        }, 10000);
        port.onMessage.addListener((m) => {
          got.push(m);
          if (m.type !== 'active-tab') return;
          clearTimeout(timer);
          port.disconnect();
          resolve(got);
        });
      }),
  );
}

/** The list shown read only on a device as a view is told when it connects, if it is. */
async function shownReadOnly(s, listId) {
  const told = await greeting(s);
  assert.equal(told.at(-1)?.type, 'active-tab', 'the greeting came to its end');
  const remotes = told.filter((m) => m.type === 'remotes').flatMap((m) => m.remotes);
  return remotes.find((r) => r.machine.id === `list:${listId}`);
}

test('Firefox: two profiles against the Tab-Bat server', { timeout: 240000, skip }, async (t) => {
  const urls = [1, 2, 3].map((i) => pages.url(`shared-${i}`));
  let listOfA;

  await t.test('A has a list with a window on the server', async () => {
    await connect(a);
    await a.send({
      type: 'import',
      data: backupOf([
        { id: 'w', name: 'Shared', tabs: urls.map((url, i) => ({ id: `t${i}`, url })) },
      ]),
    });
    assert.ok(await waitFor(async () => windowNamed(await a.nodes(), 'Shared')));
    // The first list gets an id of its own at the first round, which then sends it.
    listOfA = await waitFor(
      async () => {
        if (!(await rounds([a], 'server'))) return undefined;
        const now = await listsOf(a);
        return now.length > 0 && !now.some((l) => l.id === 'main') ? now[0].id : undefined;
      },
      { timeout: 30000, every: 500 },
    );
    // Sent in a round that ended after the id was given.
    await roundsEnded([a], 'server', 1);
  });

  await t.test('B, set up second, knows A’s list but has it not loaded', async () => {
    assert.ok(listOfA, 'A’s list is there (the step before)');
    await connect(b);
    const known = await waitFor(
      async () => {
        await rounds([a, b], 'server');
        return (await listsOf(b)).some((l) => l.id === listOfA);
      },
      { timeout: 30000, every: 500 },
    );
    assert.ok(known, 'B knows the list of A');
    // The positive sign before "nothing of it": rounds that ended on both devices, in which
    // a list loaded by mistake would have arrived.
    await roundsEnded([a, b], 'server');
    assert.equal(windowNamed(await b.nodes(), 'Shared'), undefined, 'not in B’s tree');
    assert.equal(await shownReadOnly(b, listOfA), undefined, 'not shown read only on B');
    const { syncStatus } = await b.storage('syncStatus');
    assert.deepEqual(syncStatus?.errors ?? {}, {}, 'no sync warning on B');
    const { listStatus = {} } = await b.storage('listStatus');
    assert.equal(listStatus[listOfA], 'unloaded', 'its status: not loaded');
    const ownOfB = (await listsOf(b)).find((l) => l.id !== listOfA);
    assert.ok(ownOfB && !(ownOfB.id in listStatus), 'B’s own list stays active');
  });

  await t.test('set to read only, B shows it with its window', async () => {
    assert.ok(listOfA, 'A’s list is there (the first step)');
    // As Settings → Lists does.
    await b.ask({ type: 'lists-status', listId: listOfA, status: 'passive' });
    const shown = await waitFor(
      async () => {
        await rounds([b], 'server');
        const list = await shownReadOnly(b, listOfA);
        return list && windowNamed(list.nodes, 'Shared') ? list : undefined;
      },
      { timeout: 30000, every: 500 },
    );
    assert.deepEqual(tabsBelow(shown.nodes, windowNamed(shown.nodes, 'Shared').id), urls);
    assert.equal(windowNamed(await b.nodes(), 'Shared'), undefined, 'still not in B’s tree');
  });

  await t.test('set active, the window arrives in B’s tree', async () => {
    assert.ok(listOfA, 'A’s list is there (the first step)');
    await b.ask({ type: 'lists-status', listId: listOfA, status: 'active' });
    const got = await waitFor(
      async () => {
        await rounds([b], 'server');
        return windowNamed(await b.nodes(), 'Shared');
      },
      { timeout: 30000, every: 500 },
    );
    assert.deepEqual(tabsBelow(await b.nodes(), got.id), urls);
    const { listStatus = {} } = await b.storage('listStatus');
    assert.ok(!(listOfA in listStatus) || listStatus[listOfA] === 'active', 'active on B');
  });

  assert.deepEqual(await a.pageErrors(), [], 'no errors in the pages of A');
  assert.deepEqual(await b.pageErrors(), [], 'no errors in the pages of B');
});
