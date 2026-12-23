// After a crash of the computer one store may be older than the others. Here, between two
// browser starts with a storage location: `storage.local` (the settings, with the lists) is set
// back by its files in the profile, to before a list was made; then the tree's database is set
// back to before a window. The list and the window are there again, and the server still has
// both, as a new device sees. All IndexedDB databases of an extension share one folder in this
// Chrome, so the tree is set back by a page right before the browser closes, not by files.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  backupOf,
  descendants,
  extensionCopy,
  launch,
  removeTempDirs,
  rounds,
  roundsEnded,
  tabBatServer,
  tempDir,
  waitFor,
} from './lib.mjs';

let server;
let s;
let b;
const profile = tempDir('profile');
const extension = extensionCopy({ hosts: ['http://127.0.0.1/*'] });

before(async () => {
  server = await tabBatServer();
});
after(async () => {
  await s?.close();
  await b?.close();
  await server?.stop();
  removeTempDirs();
});

const connect = (session, name) =>
  session.setStorage({
    language: 'en',
    sync: {
      target: 'off',
      url: '',
      user: '',
      password: '',
      folder: 'Tab-Bat',
      machineName: name,
      encryption: 'none',
    },
    rooms: { server: { url: server.url, token: server.token, enabled: true } },
  });
const importWindow = (session, name) =>
  session.send({
    type: 'import',
    data: backupOf([
      { id: `w-${name}`, name, tabs: [{ id: `t-${name}`, url: `https://${name}.example.com/` }] },
    ]),
  });
const windowOf = (nodes, name) => nodes.find((n) => n.type === 'window' && n.name === name);
const tabsOf = (nodes, name) =>
  descendants(nodes, windowOf(nodes, name).id).filter((n) => n.type === 'tab').length;
const listsOf = async (session) => (await session.storage('lists')).lists ?? [];

/** Every row of the tree's database. */
const readTree = (session) =>
  session.run(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('tab-bat');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['nodes', 'marks']);
          const nodes = tx.objectStore('nodes').getAll();
          const keys = tx.objectStore('marks').getAllKeys();
          const marks = tx.objectStore('marks').getAll();
          tx.oncomplete = () => {
            db.close();
            resolve({
              nodes: nodes.result,
              marks: keys.result.map((k, i) => [k, marks.result[i]]),
            });
          };
        };
      }),
  );
const writeTree = (session, rows) =>
  session.run(
    ({ nodes, marks }) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('tab-bat');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(['nodes', 'marks'], 'readwrite');
          tx.objectStore('nodes').clear();
          tx.objectStore('marks').clear();
          for (const node of nodes) tx.objectStore('nodes').put(node);
          for (const [key, value] of marks) tx.objectStore('marks').put(value, key);
          tx.oncomplete = () => {
            db.close();
            resolve(true);
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
    rows,
  );

test('one store older than the others at the start', { timeout: 240000 }, async (t) => {
  let settings;
  const before = join(tempDir('before'), 'settings');

  await t.test('a window in the first list is on the server', async () => {
    s = await launch({ profile, extension });
    await importWindow(s, 'one');
    await connect(s, 'A');
    assert.ok(await waitFor(async () => windowOf(await s.nodes(), 'one')));
    assert.ok(await rounds([s], 'server', 30000));
    await waitFor(async () => !(await listsOf(s)).some((l) => l.id === 'main'), {
      timeout: 30000,
    });
    await roundsEnded([s], 'server', 1);
    settings = join(profile, 'Default', 'Local Extension Settings', s.id);
    await s.close();
    assert.ok(existsSync(settings), 'the files of storage.local');
    cpSync(settings, before, { recursive: true });
  });

  let made;
  await t.test('the settings back to before a list: list and window are there', async () => {
    s = await launch({ profile, extension });
    const lists = await listsOf(s);
    made = { id: 'made-later', name: 'Later', archiveSize: 50, updatedAt: Date.now() };
    await s.setStorage({ lists: [...lists, made], defaultList: made.id });
    await importWindow(s, 'two');
    const inList = async () => windowOf(await s.nodes(), 'two')?.listId;
    assert.ok(await waitFor(inList));
    const { id } = windowOf(await s.nodes(), 'two');
    await s.send({ type: 'move-to-list', nodeIds: [id], listId: made.id });
    assert.ok(await waitFor(async () => (await inList()) === made.id), 'in the new list');
    await roundsEnded([s], 'server', 2);
    await s.close();
    rmSync(settings, { recursive: true });
    cpSync(before, settings, { recursive: true });

    s = await launch({ profile, extension });
    const again = await waitFor(async () => (await listsOf(s)).find((l) => l.id === made.id));
    assert.equal(again.name, 'Later');
    assert.equal(await inList(), made.id, 'the window is in its list');
    assert.equal(windowOf(await s.nodes(), 'one').listId, lists[0].id);
  });

  await t.test('the tree back to before a window: it is there with its tab', async () => {
    await roundsEnded([s], 'server', 1);
    const rows = await readTree(s);
    await importWindow(s, 'three');
    assert.ok(await waitFor(async () => windowOf(await s.nodes(), 'three')));
    await roundsEnded([s], 'server', 2);
    await writeTree(s, rows);
    assert.equal(windowOf(await s.nodes(), 'three'), undefined, 'not in the database');
    await s.close();

    s = await launch({ profile, extension });
    assert.ok(await waitFor(async () => windowOf(await s.nodes(), 'three')), 'brought back');
    assert.equal(tabsOf(await s.nodes(), 'three'), 1);
    await roundsEnded([s], 'server', 2);
    for (const name of ['one', 'two', 'three']) {
      assert.equal(tabsOf(await s.nodes(), name), 1, `${name} with its tab`);
    }
  });

  await t.test('a new device gets all of it from the server', async () => {
    const known = (await listsOf(s)).map((l) => l.id);
    b = await launch({ profile: tempDir('profile-b'), extension });
    await connect(b, 'B');
    await waitFor(
      async () => {
        const there = (await listsOf(b)).map((l) => l.id);
        return known.every((id) => there.includes(id));
      },
      { timeout: 30000 },
    );
    for (const id of known) {
      await b.ask({ type: 'lists-status', listId: id, status: 'active' });
    }
    await waitFor(
      async () => {
        const nodes = await b.nodes();
        return ['one', 'two', 'three'].every((name) => windowOf(nodes, name));
      },
      { timeout: 30000 },
    );
    assert.equal(windowOf(await b.nodes(), 'two').listId, made.id);
    assert.deepEqual(s.errors, []);
  });
});
