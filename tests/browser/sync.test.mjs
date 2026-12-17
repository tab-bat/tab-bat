/* global chrome -- code run in the extension worker */
// Flow 4: two profiles (two devices) against the Tab-Bat server from `server/`, on
// this computer with a test token and its database in a temp folder. Changes, deleting and
// renaming arrive on the other device; a private list does not reach the device without its
// key nor the server in the clear, and arrives after joining. B reaches the server through a
// line that can be slowed down, to park or leave a list in the middle of a round; A
// gets back an old sync record after sending, as if it had died before saving it.
//
// Not with a local folder: Chrome's folder picker cannot be answered headless.
// covers: src/lib/sync/, src/lib/shared/, src/lib/background/sync-engine.ts
// covers: src/lib/background/sync-round.ts, src/lib/background/list-sync.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import {
  backupOf,
  descendants,
  extensionCopy,
  lastRound,
  launch,
  pageServer,
  readable,
  removeTempDirs,
  rounds,
  roundsEnded,
  slowProxy,
  tabBatServer,
  tempDir,
  viewGreeting,
  waitFor,
} from './lib.mjs';

let pages;
let server;
let line;
let a;
let b;
const secret = `secret${randomBytes(6).toString('hex')}`;

async function device(name, url) {
  // Access to the server without the browser's question (the click in the settings).
  const s = await launch({
    profile: tempDir(`profile-${name}`),
    extension: extensionCopy({ hosts: ['http://127.0.0.1/*'] }),
  });
  await s.setStorage({
    sync: {
      target: 'off',
      url: '',
      user: '',
      password: '',
      folder: 'Tab-Bat',
      machineName: name,
      encryption: 'none',
    },
    rooms: { server: { url, token: server.token, enabled: true } },
  });
  s.name = name;
  return s;
}

before(async () => {
  pages = await pageServer();
  server = await tabBatServer();
  line = await slowProxy(server.url);
  a = await device('Device A', server.url);
  b = await device('Device B', line.url);
});
after(async () => {
  await a?.close();
  await b?.close();
  await line?.close();
  await server?.stop();
  await pages?.close();
  removeTempDirs();
});

/** A round on each device, waited for until both ended. */
const bothRounds = () => rounds([a, b], 'server');

/** Sync rounds on both devices until `check` holds on the given one. */
async function arrives(on, check, timeout = 20000) {
  return waitFor(
    async () => {
      if (!(await bothRounds())) return false;
      return check(await on.nodes());
    },
    { timeout, every: 600 },
  );
}

/**
 * A list from elsewhere arrives not loaded; switched on here as in the settings.
 * Waits until the device knows it.
 */
async function activate(s, listId) {
  const known = await waitFor(
    async () => {
      if (!(await bothRounds())) return false;
      return ((await s.storage('lists')).lists ?? []).some((l) => l.id === listId);
    },
    { timeout: 20000, every: 600 },
  );
  assert.ok(known, `${s.name} knows the list ${listId}`);
  const { listStatus = {} } = await s.storage('listStatus');
  await s.setStorage({ listStatus: { ...listStatus, [listId]: 'active' } });
}

const windowNamed = (nodes, name) => nodes.find((n) => n.type === 'window' && n.name === name);
const tabsBelow = (nodes, id) =>
  descendants(nodes, id)
    .filter((n) => n.type === 'tab')
    .map((n) => n.url);
/** What the server keeps (its SQLite file and the log beside it), unpacked. */
const serverText = () =>
  readable(
    ['', '-wal']
      .filter((end) => existsSync(server.data + end))
      .map((end) => readFileSync(server.data + end).toString('latin1'))
      .join(' '),
  );

test('two profiles against the Tab-Bat server', { timeout: 240000 }, async (t) => {
  const urls = [1, 2, 3].map((i) => pages.url(`shared-${i}`));
  await a.send({
    type: 'import',
    data: backupOf([
      { id: 'w', name: 'Shared', tabs: urls.map((url, i) => ({ id: `t${i}`, url })) },
    ]),
  });
  await waitFor(async () => windowNamed(await a.nodes(), 'Shared'));

  await t.test('B, set up second, finds A’s list not loaded and loads it', async () => {
    const listOfA = await waitFor(async () => {
      if (!(await rounds([a], 'server'))) return false;
      const now = (await a.storage('lists')).lists;
      return now && !now.some((l) => l.id === 'main') ? now[0].id : undefined;
    });
    assert.ok(listOfA, 'the first list of A has an id of its own');
    const known = await waitFor(
      async () => {
        if (!(await bothRounds())) return false;
        return ((await b.storage('lists')).lists ?? []).some((l) => l.id === listOfA);
      },
      { timeout: 20000, every: 600 },
    );
    assert.ok(known, 'B knows the list of A');
    // Not loaded: nothing of it in B's tree, not even as a read-only list, and B's own list
    // stays active.
    const { listStatus = {} } = await b.storage('listStatus');
    assert.equal(listStatus[listOfA], 'unloaded');
    const ownOfB = ((await b.storage('lists')).lists ?? []).find((l) => l.id !== listOfA);
    assert.ok(ownOfB && !(ownOfB.id in listStatus), 'B’s own list stays active');
    // Rounds that ended on both devices after that: a later round would have loaded it by
    // then, or shown it read only.
    await roundsEnded([a, b], 'server', 2);
    assert.equal(windowNamed(await b.nodes(), 'Shared'), undefined, 'not in B’s tree');
    // As a view is told when it connects: read now, not a message that may never have come.
    const shownOnB = async () => {
      const told = await viewGreeting(b);
      assert.equal(told.at(-1)?.type, 'active-tab', 'the greeting came to its end');
      const remotes = told.filter((m) => m.type === 'remotes').flatMap((m) => m.remotes);
      return remotes.find((r) => r.machine.id === `list:${listOfA}`);
    };
    assert.equal(await shownOnB(), undefined, 'not shown read only on B');
    // No sync warning for it.
    const { syncStatus } = await b.storage('syncStatus');
    assert.equal(syncStatus?.errors?.locked, undefined);
    // Set to read only as in Settings → Lists: everything of it shows.
    await b.ask({ type: 'lists-status', listId: listOfA, status: 'passive' });
    const shown = await waitFor(
      async () => {
        if (!(await rounds([b], 'server'))) return false;
        const list = await shownOnB();
        return list && windowNamed(list.nodes, 'Shared') ? list : undefined;
      },
      { timeout: 30000, every: 600 },
    );
    assert.ok(shown, 'B shows it read only, with its window');
    assert.deepEqual(tabsBelow(shown.nodes, windowNamed(shown.nodes, 'Shared').id), urls);
  });

  await t.test('a new window arrives on the other device', async () => {
    // A's first list gets an id of its own at the first round.
    const lists = await waitFor(async () => {
      if (!(await rounds([a], 'server'))) return false;
      const now = (await a.storage('lists')).lists;
      return now && !now.some((l) => l.id === 'main') ? now : undefined;
    });
    assert.ok(lists, 'the first list of A has an id of its own');
    await activate(b, lists[0].id);
    const got = await arrives(b, (nodes) => windowNamed(nodes, 'Shared'));
    assert.ok(
      got,
      `arrived (status B: ${JSON.stringify((await b.storage('syncStatus')).syncStatus)})`,
    );
    assert.deepEqual(tabsBelow(await b.nodes(), got.id), urls);
  });

  await t.test('a change arrives: note inserted, tab moved', async () => {
    const nodes = await a.nodes();
    const win = windowNamed(nodes, 'Shared');
    await a.send({
      type: 'insert',
      node: { id: crypto.randomUUID(), type: 'note', text: 'Note from A' },
      parentId: win.id,
      index: 0,
    });
    const first = nodes.find((n) => n.type === 'tab' && n.url === urls[0]);
    const last = nodes.find((n) => n.type === 'tab' && n.url === urls[2]);
    await a.send({ type: 'move', nodeId: first.id, targetId: last.id, position: 'after' });
    const got = await arrives(b, (nodes) => {
      const w = windowNamed(nodes, 'Shared');
      return w &&
        descendants(nodes, w.id).some((n) => n.type === 'note' && n.text === 'Note from A') &&
        tabsBelow(nodes, w.id).join() === [urls[1], urls[2], urls[0]].join()
        ? w
        : undefined;
    });
    assert.ok(got, 'note and new order on B');
  });

  await t.test('renaming arrives', async () => {
    const win = windowNamed(await a.nodes(), 'Shared');
    await a.send({ type: 'rename', nodeId: win.id, name: 'Renamed' });
    assert.ok(
      await arrives(b, (nodes) => windowNamed(nodes, 'Renamed') && !windowNamed(nodes, 'Shared')),
    );
  });

  await t.test('deleting arrives (from B to A)', async () => {
    const nodes = await b.nodes();
    const tab = nodes.find((n) => n.type === 'tab' && n.url === urls[1]);
    await b.send({ type: 'delete', nodeId: tab.id });
    const got = await arrives(a, (nodes) => {
      const w = windowNamed(nodes, 'Renamed');
      return w && !tabsBelow(nodes, w.id).includes(urls[1]) ? w : undefined;
    });
    assert.ok(got, 'the tab is gone on A, too');
    assert.deepEqual(tabsBelow(await a.nodes(), got.id), [urls[2], urls[0]]);
  });

  await t.test('renaming a list arrives', async () => {
    const lists = (await a.storage('lists')).lists;
    const own = lists[0];
    await a.setStorage({
      lists: lists.map((l) =>
        l.id === own.id ? { ...l, name: 'List of A', updatedAt: Date.now() } : l,
      ),
    });
    const got = await waitFor(
      async () => {
        if (!(await bothRounds())) return false;
        return ((await b.storage('lists')).lists ?? []).find(
          (l) => l.id === own.id && l.name === 'List of A',
        );
      },
      { timeout: 20000, every: 600 },
    );
    assert.ok(
      got,
      `on B the list has that name (B: ${JSON.stringify((await b.storage('lists')).lists)})`,
    );
  });

  const listOfA = (await a.storage('lists')).lists[0].id;
  /** A's window as it is now: its tabs and the note; it must stay so on A. */
  const contentOnA = async () => {
    const nodes = await a.nodes();
    const w = windowNamed(nodes, 'Renamed');
    return w ? descendants(nodes, w.id).map((n) => n.url ?? n.text) : [];
  };

  await t.test('list unloaded on B in the middle of a round deletes nothing on A', async () => {
    const before = await contentOnA();
    assert.ok(before.length >= 3, `A has the window with content (${before.join(', ')})`);
    // Unloaded at B's first, second and third request of a round, each one slowed down.
    for (const requests of [1, 2, 3]) {
      line.state.delay = 1200;
      const start = line.state.requests;
      const roundBefore = await lastRound(b, 'server');
      await b.send({ type: 'sync-now' });
      assert.ok(
        await waitFor(async () => line.state.requests >= start + requests, { every: 20 }),
        `B's round reached request ${requests}`,
      );
      const { listStatus = {} } = await b.storage('listStatus');
      await b.setStorage({ listStatus: { ...listStatus, [listOfA]: 'unloaded' } });
      assert.ok(
        await waitFor(async () => (await lastRound(b, 'server')) > roundBefore, {
          timeout: 60000,
        }),
        "B's slow round ended",
      );
      line.state.delay = 0;
      t.diagnostic(`unloaded at request ${requests}: ${line.state.requests - start} requests`);
      // Rounds on both that ended, counted: nothing may go from A meanwhile.
      await roundsEnded([a, b], 'server');
      assert.deepEqual(
        await contentOnA(),
        before,
        `after unloading at request ${requests} everything is there on A`,
      );
      assert.ok(!windowNamed(await b.nodes(), 'Renamed'), 'unloaded on B');
      await activate(b, listOfA);
      assert.ok(await arrives(b, (nodes) => windowNamed(nodes, 'Renamed')), 'loaded again on B');
    }
  });

  await t.test('A dies after sending, before saving: the next change arrives', async () => {
    const quiet = await a.quiet();
    // The record of A's list as it is now: the state "before saving".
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
              resolve(Boolean(q.result));
            };
          };
        }),
      listOfA,
    );
    assert.ok(kept, 'A has a record of the list');
    const win = windowNamed(await a.nodes(), 'Renamed');
    await a.send({
      type: 'insert',
      node: { id: crypto.randomUUID(), type: 'note', text: 'note one' },
      parentId: win.id,
    });
    const one = await arrives(b, (nodes) =>
      nodes.some((n) => n.type === 'note' && n.text === 'note one'),
    );
    assert.ok(one, '"note one" is on B');
    // The worker dies; on disk the record from before the pack it sent.
    await a.closeViews();
    assert.ok(await a.stopWorker(), 'background of A stopped');
    const restored = await quiet.evaluate(
      (id) =>
        new Promise((resolve, reject) => {
          const r = indexedDB.open('tab-bat-lists');
          r.onerror = () => reject(r.error);
          r.onsuccess = () => {
            const tx = r.result.transaction('records', 'readwrite');
            tx.objectStore('records').put(window.__old, id);
            tx.oncomplete = () => {
              r.result.close();
              resolve(true);
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      listOfA,
    );
    assert.ok(restored);
    await a.send({
      type: 'insert',
      node: { id: crypto.randomUUID(), type: 'note', text: 'note two' },
      parentId: win.id,
    });
    const two = await arrives(
      b,
      (nodes) => nodes.some((n) => n.type === 'note' && n.text === 'note two'),
      30000,
    );
    assert.ok(two, '"note two" arrives on B');
    const onA = await a.nodes();
    assert.ok(
      ['note one', 'note two'].every((text) =>
        onA.some((n) => n.type === 'note' && n.text === text),
      ),
      'A has both',
    );
    assert.ok(
      (await b.nodes()).some((n) => n.type === 'note' && n.text === 'note one'),
      'B still has "note one"',
    );
  });

  const list = crypto.randomUUID();
  const secretUrls = [1, 2].map((i) => pages.url(`${secret}-${i}`));

  await t.test(
    'private list: B does not see its content, the server does not have it in the clear',
    async () => {
      await a.ask({
        type: 'lists-edit',
        edit: { kind: 'create', id: list, name: 'Secret list', archiveSize: 50 },
      });
      await a.ask({ type: 'lists-private', listId: list, private: true });
      await a.send({
        type: 'import',
        target: list,
        data: backupOf([
          {
            id: 'p',
            name: 'Secret window',
            tabs: secretUrls.map((url, i) => ({ id: `p${i}`, url })),
          },
        ]),
      });
      await waitFor(async () => windowNamed(await a.nodes(), 'Secret window'));
      // B is not told of a private list it has no key for (not even its name), so "B has
      // nothing of it" needs a sign that B could have had it: the list is on the server
      // (sealed, under its id), and after that both devices ended a round with the server.
      // Without this the checks below would also hold for a B whose rounds failed.
      const sent = await waitFor(
        async () => {
          if (!(await bothRounds())) return false;
          return serverText().includes(list);
        },
        { timeout: 20000, every: 600 },
      );
      assert.ok(sent, 'the private list is on the server (B could read it there)');
      assert.ok(await bothRounds(), 'B ended a round with the server after that');
      assert.ok(
        !((await b.storage('lists')).lists ?? []).some((l) => l.id === list),
        'B is not told of the list',
      );
      assert.ok(!JSON.stringify(await b.nodes()).includes(secret), "not in B's tree");
      assert.ok(
        !Object.values(await b.allIndexedDb()).some((v) => readable(v).includes(secret)),
        "nowhere in B's databases",
      );
      assert.ok(
        serverText().includes('shared-1'),
        'the server has the public list readable (without a key)',
      );
      assert.ok(!serverText().includes(secret), 'the private list not');
    },
  );

  await t.test('joining: B asks, A checks and approves, then B has the list', async () => {
    await b.ask({ type: 'lists-join', code: `TBL-${list}` });
    const request = await waitFor(
      async () => {
        if (!(await bothRounds())) return false;
        return ((await a.storage('listRequests')).listRequests ?? []).find(
          (r) => r.listId === list,
        );
      },
      { timeout: 20000, every: 600 },
    );
    assert.ok(request, 'A sees the request');
    await a.ask({ type: 'lists-join-check', id: request.id });
    const codes = await waitFor(
      async () => {
        if (!(await bothRounds())) return false;
        const mine = ((await a.storage('listRequests')).listRequests ?? []).find(
          (r) => r.id === request.id,
        );
        const theirs = ((await b.storage('listJoins')).listJoins ?? []).find(
          (j) => j.listId === list,
        );
        return mine?.code && theirs?.code
          ? { mine: mine.code, theirs: theirs.code, joinId: theirs.id }
          : undefined;
      },
      { timeout: 20000, every: 600 },
    );
    assert.ok(codes, 'both show a code');
    assert.equal(codes.mine, codes.theirs, 'the same code on both devices');
    // Both sides confirm the same code: B, then A hands out the key.
    await b.ask({ type: 'lists-join-confirm', id: codes.joinId });
    await a.ask({ type: 'lists-join-approve', id: request.id });
    await activate(b, list);
    const got = await arrives(b, (nodes) => windowNamed(nodes, 'Secret window'), 30000);
    assert.ok(got, 'B has the window of the private list');
    assert.deepEqual(tabsBelow(await b.nodes(), got.id), secretUrls);
    assert.ok(!serverText().includes(secret), 'still not in the clear on the server');
  });

  await t.test('a change in the private list arrives after joining (from B to A)', async () => {
    const win = windowNamed(await b.nodes(), 'Secret window');
    await b.send({ type: 'rename', nodeId: win.id, name: 'Secret renamed' });
    assert.ok(await arrives(a, (nodes) => windowNamed(nodes, 'Secret renamed')));
  });

  await t.test('private list left on B in the middle of a round deletes nothing on A', async () => {
    const content = async (s) => {
      const nodes = await s.nodes();
      const w = windowNamed(nodes, 'Secret renamed');
      return w ? descendants(nodes, w.id).map((n) => n.url) : [];
    };
    const before = await content(a);
    assert.deepEqual(before, secretUrls);
    line.state.delay = 1200;
    const start = line.state.requests;
    const roundBefore = await lastRound(b, 'server');
    await b.send({ type: 'sync-now' });
    // Left at B's second request of the round.
    assert.ok(await waitFor(async () => line.state.requests >= start + 2, { every: 20 }));
    await b.ask({ type: 'lists-leave', listId: list });
    assert.ok(
      await waitFor(async () => (await lastRound(b, 'server')) > roundBefore, { timeout: 60000 }),
      "B's slow round ended",
    );
    line.state.delay = 0;
    // Rounds on both that ended, counted: nothing may go from A meanwhile.
    await roundsEnded([a, b], 'server');
    assert.deepEqual(await content(a), before, 'everything is there on A');
    assert.ok(
      !((await b.storage('lists')).lists ?? []).some((l) => l.id === list),
      'B has left the list',
    );
    const records = await b.run(
      () =>
        new Promise((resolve) => {
          const r = indexedDB.open('tab-bat-lists');
          r.onsuccess = () => {
            const q = r.result.transaction('records').objectStore('records').getAllKeys();
            q.onsuccess = () => {
              r.result.close();
              resolve(q.result);
            };
          };
        }),
    );
    assert.ok(!records.includes(list), 'no record of the left list on B');
    assert.ok(
      !Object.values(await b.allIndexedDb()).some((v) => readable(v).includes(secret)),
      "nothing of it in B's databases",
    );
  });

  await t.test(
    'the status: syncing, then its time; a problem with its time, gone after a good round',
    async () => {
      const page = await b.extensionPage('options.html#server');
      const head = () =>
        page.evaluate(() => document.querySelector('#server > .head > .status')?.textContent ?? '');
      const problem = () =>
        page.evaluate(() => document.querySelector('#server .message.error')?.textContent ?? '');
      const synced = /last synced|zuletzt abgeglichen/i;
      assert.ok(await waitFor(async () => synced.test(await head())), `a time (${await head()})`);
      // A slow line: the round takes long enough to be seen running.
      line.state.delay = 1500;
      const before = await lastRound(b, 'server');
      await b.send({ type: 'sync-now' });
      assert.ok(
        await waitFor(async () => /syncing|wird abgeglichen/i.test(await head()), { every: 50 }),
        `shown as syncing (${await head()})`,
      );
      assert.ok(
        await waitFor(async () => (await lastRound(b, 'server')) > before, { timeout: 60000 }),
        "B's slow round ended",
      );
      line.state.delay = 0;
      assert.ok(
        await waitFor(async () => synced.test(await head())),
        `then its time (${await head()})`,
      );

      // A wrong token: the change starts a round at once, and the problem shows with its time.
      const { rooms } = await b.storage('rooms');
      await b.setStorage({ rooms: { server: { ...rooms.server, token: 'wrong-token' } } });
      assert.ok(
        await waitFor(async () => /failed at|um .+ fehlgeschlagen/i.test(await problem()), {
          timeout: 20000,
        }),
        `the problem with its time (${await problem()}; ${JSON.stringify((await b.storage('syncStatus')).syncStatus)})`,
      );
      // The right token again: a round at once, and the problem goes.
      await b.setStorage({ rooms });
      assert.ok(
        await waitFor(async () => (await problem()) === '' && synced.test(await head()), {
          timeout: 20000,
        }),
        `the problem went (${await problem()})`,
      );
      await page.close();
    },
  );

  await t.test('the reading mark of a window worked tab by tab arrives, and moves on', async () => {
    const marks = (nodes) =>
      nodes.filter((n) => n.type === 'tab' && n.readingMark === true).map((n) => n.url);
    const nodes = await a.nodes();
    const win = windowNamed(nodes, 'Renamed');
    await a.send({ type: 'set-next-on-close', nodeId: win.id, mode: 'order' });
    // urls[2] comes first and opens next anyway: the mark goes on urls[0].
    const second = nodes.find((n) => n.type === 'tab' && n.url === urls[0]);
    await a.send({ type: 'queue', nodeIds: [second.id], move: 'next' });
    assert.ok(
      await waitFor(async () => marks(await a.nodes()).join() === urls[0]),
      'the mark on A',
    );
    assert.ok(await arrives(b, (n) => marks(n).join() === urls[0]), 'the mark arrived on B');
    // B deletes the marked tab and moves the mark on itself (from the top: urls[2]); A takes
    // that in as it is.
    const onB = (await b.nodes()).find((n) => n.type === 'tab' && n.url === urls[0]);
    await b.send({ type: 'delete', nodeId: onB.id });
    assert.ok(
      await arrives(
        a,
        (n) => marks(n).join() === urls[2] && !n.some((x) => x.type === 'tab' && x.url === urls[0]),
      ),
      'the mark moved on, on A too',
    );
  });

  await t.test('deleting a whole window arrives', async () => {
    const win = windowNamed(await a.nodes(), 'Renamed');
    await a.send({ type: 'delete', nodeId: win.id });
    assert.ok(
      await arrives(
        b,
        (nodes) =>
          !windowNamed(nodes, 'Renamed') &&
          !nodes.some((n) => n.type === 'tab' && n.url === urls[0]),
      ),
    );
  });

  // Last: the lock stays on B.
  await t.test(
    'a list made private on A is locked on B, and B says so outside the settings',
    async () => {
      await b.setStorage({ language: 'en' });
      const work = crypto.randomUUID();
      await a.ask({
        type: 'lists-edit',
        edit: { kind: 'create', id: work, name: 'Work list', archiveSize: 50 },
      });
      await a.send({
        type: 'import',
        target: work,
        data: backupOf([
          { id: 'wk', name: 'Work window', tabs: [{ id: 'wk0', url: pages.url('work-1') }] },
        ]),
      });
      await waitFor(async () => windowNamed(await a.nodes(), 'Work window'));
      const seen = await waitFor(
        async () => {
          if (!(await bothRounds())) return false;
          return ((await b.storage('lists')).lists ?? []).some((l) => l.id === work);
        },
        { timeout: 30000, every: 600 },
      );
      assert.ok(seen, 'B has the list');
      // Arrived not loaded, long after B was set up: noted for the quiet note, by its id.
      assert.equal((await b.storage('listStatus')).listStatus?.[work], 'unloaded');
      assert.ok(
        ((await b.storage('arrivedLists')).arrivedLists ?? []).includes(work),
        'B notes the list that arrived later',
      );
      // Set to read only on B as in the settings: the note goes for it.
      await b.ask({ type: 'lists-status', listId: work, status: 'passive' });
      assert.ok(
        !((await b.storage('arrivedLists')).arrivedLists ?? []).includes(work),
        'a status chosen ends the note for the list',
      );
      // Read only on B: shown with its window, as the rounds send it to the views.
      const shownOnB = async () => {
        if (!(await rounds([b], 'server'))) return false;
        const sent = (await b.messages()).filter((m) => m.type === 'remotes');
        const shown = sent.at(-1)?.remotes.find((r) => r.machine.id === `list:${work}`);
        return Boolean(shown && windowNamed(shown.nodes, 'Work window'));
      };
      assert.ok(await waitFor(shownOnB, { timeout: 30000, every: 600 }), 'B shows it read only');
      await a.ask({ type: 'lists-private', listId: work, private: true });
      const status = async () => (await b.storage('syncStatus')).syncStatus;
      const locked = await waitFor(
        async () => {
          if (!(await bothRounds())) return false;
          return (await status())?.errors?.locked === 'list-locked';
        },
        { timeout: 30000, every: 600 },
      );
      assert.ok(locked, `B says a list is locked (${JSON.stringify(await status())})`);
      assert.deepEqual((await b.storage('lockedLists')).lockedLists, [work]);
      // The toolbar icon: "!" and the line, never the list's name.
      const title = await waitFor(async () => {
        const text = await b.inWorker(() => chrome.action.getTitle({}));
        return text.includes('Lists: A list is locked on this device') ? text : undefined;
      });
      assert.ok(title, 'the tooltip says it');
      assert.ok(!title.includes('Work list'), 'without the name of the list');
      assert.equal(await b.inWorker(() => chrome.action.getBadgeText({})), '!');
      // Locked, it stays shown on B as last read, also once B's background started anew (it
      // was shown from memory only, which a round refills only for a list it reads).
      assert.ok(await waitFor(shownOnB, { timeout: 20000, every: 600 }), 'B still shows it');
      await b.closeViews();
      assert.ok(await b.stopWorker(), 'background of B stopped');
      assert.ok(
        await waitFor(shownOnB, { timeout: 30000, every: 600 }),
        'B still shows it read only after its background started anew',
      );
      assert.deepEqual((await b.storage('lockedLists')).lockedLists, [work]);
    },
  );

  assert.deepEqual([...a.errors, ...b.errors], []);
});
