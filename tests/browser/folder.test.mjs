// Flow 4, second place: two profiles against one folder in the temp directory, as two
// computers with a sync program. Chrome's folder picker cannot be answered headless, so the
// folder is reached over WebDAV (a small server in lib.mjs); the files are the same as in a
// local folder. Changes, renaming and deleting arrive; a device that dies after writing a
// pack and before saving its record does not overwrite that pack with the next; a
// list parked in the middle of a round deletes nothing elsewhere.
// covers: src/lib/sync/store.ts, src/lib/sync/webdav.ts, src/lib/sync/local-folder.ts
// covers: src/lib/sync/format.ts, src/lib/background/sync-round.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  backupOf,
  davFolder,
  descendants,
  extensionCopy,
  filesBelow,
  lastRound,
  launch,
  pageServer,
  readable,
  removeTempDirs,
  rounds,
  roundsEnded,
  tempDir,
  waitFor,
} from './lib.mjs';

let pages;
let dav;
let a;
let b;

async function device(name) {
  const s = await launch({
    profile: tempDir(`profile-${name}`),
    extension: extensionCopy({ hosts: ['http://127.0.0.1/*'] }),
  });
  await s.setStorage({
    sync: {
      webdav: true,
      target: 'webdav',
      connected: ['webdav'],
      url: dav.url,
      user: 'test',
      password: 'test',
      folder: 'Tab-Bat',
      machineName: name,
      encryption: 'none',
    },
  });
  s.name = name;
  return s;
}

before(async () => {
  pages = await pageServer();
  dav = await davFolder();
  a = await device('Computer A');
  b = await device('Computer B');
});
after(async () => {
  await a?.close();
  await b?.close();
  await dav?.close();
  await pages?.close();
  removeTempDirs();
});

/** A round on each profile, waited for until both ended. */
const bothRounds = () => rounds([a, b], 'webdav');
async function arrives(on, check, timeout = 30000) {
  return waitFor(
    async () => {
      await bothRounds();
      return check(await on.nodes());
    },
    { timeout, every: 500 },
  );
}
const windowNamed = (nodes, name) => nodes.find((n) => n.type === 'window' && n.name === name);
const notes = (nodes) => nodes.filter((n) => n.type === 'note').map((n) => n.text);
const folderText = () =>
  readable(
    filesBelow(dav.folder)
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n'),
  );

test('two profiles against one folder', { timeout: 240000 }, async (t) => {
  const urls = [1, 2, 3].map((i) => pages.url(`folder-${i}`));
  await a.send({
    type: 'import',
    data: backupOf([
      { id: 'w', name: 'In the folder', tabs: urls.map((url, i) => ({ id: `t${i}`, url })) },
    ]),
  });
  await waitFor(async () => windowNamed(await a.nodes(), 'In the folder'));
  let listOfA;

  await t.test('a new window arrives', async () => {
    const lists = await waitFor(async () => {
      await bothRounds();
      const now = (await a.storage('lists')).lists;
      return now && !now.some((l) => l.id === 'main') ? now : undefined;
    });
    assert.ok(
      lists,
      `A has synced (status: ${JSON.stringify((await a.storage('syncStatus')).syncStatus)})`,
    );
    listOfA = lists[0].id;
    assert.ok(
      await waitFor(async () => {
        await bothRounds();
        return ((await b.storage('lists')).lists ?? []).some((l) => l.id === listOfA);
      }),
      'B knows the list of A',
    );
    const { listStatus = {} } = await b.storage('listStatus');
    await b.setStorage({ listStatus: { ...listStatus, [listOfA]: 'active' } });
    const got = await arrives(b, (nodes) => windowNamed(nodes, 'In the folder'));
    assert.ok(
      got,
      `arrived (status B: ${JSON.stringify((await b.storage('syncStatus')).syncStatus)})`,
    );
    assert.deepEqual(
      descendants(await b.nodes(), got.id).map((n) => n.url),
      urls,
    );
    assert.ok(
      folderText().includes(urls[0]),
      'the files in the folder hold the window (readable without a key)',
    );
  });

  await t.test('renaming arrives', async () => {
    await a.send({
      type: 'rename',
      nodeId: windowNamed(await a.nodes(), 'In the folder').id,
      name: 'Folder renamed',
    });
    assert.ok(await arrives(b, (nodes) => windowNamed(nodes, 'Folder renamed')));
  });

  await t.test('deleting arrives (from B to A)', async () => {
    const tab = (await b.nodes()).find((n) => n.type === 'tab' && n.url === urls[1]);
    await b.send({ type: 'delete', nodeId: tab.id });
    assert.ok(
      await arrives(a, (nodes) => !nodes.some((n) => n.type === 'tab' && n.url === urls[1])),
    );
  });

  await t.test(
    'A dies after writing a pack, before saving: the next one does not overwrite it',
    async () => {
      const quiet = await a.quiet();
      const kept = await quiet.evaluate(
        (id) =>
          new Promise((resolve, reject) => {
            const r = indexedDB.open('tab-bat-lists');
            r.onerror = () => reject(r.error);
            r.onsuccess = () => {
              const q = r.result.transaction('records').objectStore('records').get(id);
              q.onsuccess = () => {
                window.__old = q.result;
                r.result.close();
                resolve(q.result ? (q.result.seq ?? true) : false);
              };
            };
          }),
        listOfA,
      );
      assert.ok(kept, 'A has a record of the list');
      const win = windowNamed(await a.nodes(), 'Folder renamed');
      const packs = () => filesBelow(dav.folder).filter((f) => /[\\/]events[\\/]/.test(f));
      const before = packs().length;
      await a.send({
        type: 'insert',
        node: { id: crypto.randomUUID(), type: 'note', text: 'note one' },
        parentId: win.id,
      });
      assert.ok(
        await arrives(b, (nodes) => notes(nodes).includes('note one')),
        '"note one" is on B',
      );
      t.diagnostic(`packs in the folder: before ${before}, after "note one" ${packs().length}`);
      await a.closeViews();
      assert.ok(await a.stopWorker(), 'background of A stopped');
      await quiet.evaluate(
        (id) =>
          new Promise((resolve, reject) => {
            const r = indexedDB.open('tab-bat-lists');
            r.onsuccess = () => {
              const tx = r.result.transaction('records', 'readwrite');
              tx.objectStore('records').put(window.__old, id);
              tx.oncomplete = () => {
                r.result.close();
                resolve();
              };
              tx.onerror = () => reject(tx.error);
            };
          }),
        listOfA,
      );
      await a.send({
        type: 'insert',
        node: { id: crypto.randomUUID(), type: 'note', text: 'note two' },
        parentId: win.id,
      });
      assert.ok(
        await arrives(b, (nodes) => notes(nodes).includes('note two')),
        '"note two" arrives on B',
      );
      assert.ok(notes(await b.nodes()).includes('note one'), 'B still has "note one"');
      assert.ok(
        folderText().includes('note one') && folderText().includes('note two'),
        'both packs in the folder',
      );
    },
  );

  await t.test(
    'list unloaded on B in the middle of a (slow) round deletes nothing on A',
    async () => {
      const content = async () => {
        const nodes = await a.nodes();
        const w = windowNamed(nodes, 'Folder renamed');
        return w ? descendants(nodes, w.id).map((n) => n.url ?? n.text) : [];
      };
      const before = await content();
      assert.ok(before.length >= 4);
      // Unloaded early in B's round (at its first request to the folder) and later (at its
      // fourth), each request slowed down.
      for (const requests of [1, 4]) {
        dav.state.delay = 600;
        const started = dav.state.requests;
        const roundBefore = await lastRound(b, 'webdav');
        await b.send({ type: 'sync-now' });
        assert.ok(
          await waitFor(async () => dav.state.requests >= started + requests, { every: 20 }),
          `B's round reached request ${requests}`,
        );
        const { listStatus = {} } = await b.storage('listStatus');
        await b.setStorage({ listStatus: { ...listStatus, [listOfA]: 'unloaded' } });
        assert.ok(
          await waitFor(async () => (await lastRound(b, 'webdav')) > roundBefore, {
            timeout: 60000,
          }),
          "B's slow round ended",
        );
        dav.state.delay = 0;
        // Rounds on both that ended, counted: nothing may go from A meanwhile.
        await roundsEnded([a, b], 'webdav');
        assert.deepEqual(
          await content(),
          before,
          `after unloading at request ${requests} everything is there on A`,
        );
        await b.setStorage({ listStatus: { ...listStatus, [listOfA]: 'active' } });
        assert.ok(
          await arrives(b, (nodes) => windowNamed(nodes, 'Folder renamed')),
          'loaded again on B',
        );
      }
    },
  );

  assert.deepEqual([...a.errors, ...b.errors], []);
});
