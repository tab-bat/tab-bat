// Making a list private and taking it out of this device's older backups: one device with a
// list "Plans" in the clear in its automatic backups and in its daily backup in a WebDAV
// folder (without a key, so that the test can read the file). Made private and cleaned, no
// backup in the browser and no daily backup holds its address or name any more; the other
// list's window is still in every one of them, and the daily backup keeps its file name.
// A second list is made private while the WebDAV server is away: the automatic backups lose
// it at once, the daily backup once the server is back, with a later round; until then the job
// waits for WebDAV. A third list is made private while a Tab-Bat server is set up that takes
// connections and never answers: WebDAV is cleaned and leaves the job at once, without waiting
// for the server, which alone waits.
//
// The access to the address is in the manifest of the test copy: headless Chrome cannot
// answer the browser's question.
// covers: src/lib/background/backup-cleanup.ts, src/lib/lists/backup-cleanups.ts
// covers: src/lib/sync/location-backups.ts
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { gunzipSync } from 'node:zlib';
import {
  backupOf,
  davFolder,
  extensionCopy,
  filesBelow,
  launch,
  removeTempDirs,
  rounds,
  tempDir,
  waitFor,
} from './lib.mjs';

const TRIP = 'https://trip.example.com/';
const DIARY = 'https://diary.example.com/';
const KEPT = 'https://kept.example.com/';
const NOTES = 'https://notes.example.com/';

/**
 * Whether a stored text still names an address. Not a check of an address before it is used
 * (which a substring could not be): the test asks what a backup or the log kept.
 */
const mentions = (text, address) => text.split(address).length > 1;

let dav;
let s;

/** The daily backups in the WebDAV folder, as their text inside the envelope. */
function dailyBackups() {
  return filesBelow(dav.folder)
    .filter((file) => /backups[\\/][^\\/]+[\\/][\d-]+T[\d-]+Z\.json$/.test(file))
    .map((file) => {
      const envelope = JSON.parse(readFileSync(file, 'utf8'));
      return { file, text: gunzipSync(Buffer.from(envelope.data, 'base64')).toString('utf8') };
    });
}

/**
 * The daily backups once there is one and every one holds `address` in the clear: each test
 * sets up its own start, whatever ran before it. Fails when there is none (a loop over none
 * asserts nothing).
 */
async function dailyHolding(address) {
  assert.ok(await rounds([s], 'webdav', 30000), 'a round with WebDAV');
  return waitFor(async () => {
    const found = dailyBackups();
    return found.length > 0 && found.every(({ text }) => mentions(text, address))
      ? found
      : undefined;
  });
}

/** Asserts `check` for each daily backup, after making sure there is at least one. */
function eachDaily(check) {
  const found = dailyBackups();
  assert.ok(found.length > 0, 'a daily backup is there to look at');
  for (const backup of found) check(backup);
}

before(async () => {
  dav = await davFolder();
  s = await launch({
    profile: tempDir('profile'),
    extension: extensionCopy({ hosts: ['http://127.0.0.1/*'] }),
  });
  await s.ask({
    type: 'lists-edit',
    edit: { kind: 'create', id: 'plans', name: 'Holiday plans', archiveSize: 50 },
  });
  await s.ask({
    type: 'lists-edit',
    edit: { kind: 'create', id: 'diary', name: 'Dear diary', archiveSize: 50 },
  });
  await s.ask({
    type: 'lists-edit',
    edit: { kind: 'create', id: 'notes', name: 'Loose notes', archiveSize: 50 },
  });
  await s.send({
    type: 'import',
    target: 'keep',
    data: {
      ...backupOf([
        { id: 'k', name: 'Kept', tabs: [{ id: 'k1', url: KEPT }] },
        { id: 'p', name: 'Trip', listId: 'plans', tabs: [{ id: 'p1', url: TRIP }] },
        { id: 'd', name: 'Diary', listId: 'diary', tabs: [{ id: 'd1', url: DIARY }] },
        { id: 'n', name: 'Notes', listId: 'notes', tabs: [{ id: 'n1', url: NOTES }] },
      ]),
      lists: [
        { id: 'plans', name: 'Holiday plans' },
        { id: 'diary', name: 'Dear diary' },
        { id: 'notes', name: 'Loose notes' },
      ],
    },
  });
  assert.ok(
    await waitFor(async () => (await s.nodes()).some((n) => n.url === TRIP)),
    'both windows are there',
  );
  await s.send({ type: 'backup-now' });
  await s.setStorage({
    language: 'en',
    sync: {
      target: 'webdav',
      connected: ['webdav'],
      url: dav.url,
      user: '',
      password: '',
      folder: 'Tab-Bat',
      machineName: 'Laptop',
      encryption: 'none',
    },
  });
  await s.closeViews();
});
after(async () => {
  await s?.close();
  await dav?.close();
  removeTempDirs();
});

test(
  'a list made private leaves this device older backups, the rest stays',
  { timeout: 180000 },
  async () => {
    const before = await dailyHolding(TRIP);
    assert.ok(before.length > 0, 'WebDAV holds the daily backup, with the list in the clear');
    assert.ok(
      await waitFor(async () => mentions((await s.allIndexedDb())['tab-bat/backups'], TRIP)),
      'the automatic backups hold it in the clear',
    );

    await s.ask({ type: 'lists-private', listId: 'plans', private: true });
    const done = await s.ask({ type: 'lists-clean-backups', listId: 'plans' });
    assert.equal(done.failed, 0, 'nothing failed');
    assert.deepEqual(done.notReached, [], 'every place reached');
    assert.ok(done.changed >= 2, `changed ${done.changed}`);

    const internal = (await s.allIndexedDb())['tab-bat/backups'];
    assert.ok(!mentions(internal, TRIP), 'no automatic backup holds its address');
    assert.ok(!internal.includes('Holiday plans'), 'nor its name');
    assert.ok(mentions(internal, KEPT), 'the other list is still there');

    const after = dailyBackups();
    assert.deepEqual(
      after.map(({ file }) => file).sort(),
      before.map(({ file }) => file).sort(),
      'the same files, under their names',
    );
    assert.ok(after.length > 0, 'the daily backup is still there');
    for (const { text } of after) {
      assert.ok(!mentions(text, TRIP), 'the daily backup no longer holds its address');
      assert.ok(!text.includes('Holiday plans'), 'nor its name');
      assert.ok(mentions(text, KEPT), 'the other list is still in it');
    }
    // Nothing of the list in the diagnostic log.
    const log = JSON.stringify(await s.diagnostics());
    assert.ok(log.includes('backups-cleaned'), 'the cleanup is logged');
    assert.ok(!mentions(log, TRIP) && !log.includes('Holiday plans'), 'without the list');
    assert.deepEqual(s.errors, []);
  },
);

test(
  'a storage location away: it waits, and is cleaned with a round once it is back',
  { timeout: 180000 },
  async () => {
    // The second list in the clear in a daily backup, before the server goes away.
    await dailyHolding(DIARY);
    dav.state.down = true;
    try {
      await s.ask({ type: 'lists-private', listId: 'diary', private: true });
      const done = await s.ask({ type: 'lists-clean-backups', listId: 'diary' });
      assert.deepEqual(
        done.notReached.map((where) => where.place),
        ['webdav'],
        'WebDAV waits',
      );
      const internal = (await s.allIndexedDb())['tab-bat/backups'];
      assert.ok(!mentions(internal, DIARY), 'the automatic backups lost it at once');
      eachDaily(({ text }) => assert.ok(mentions(text, DIARY), 'the daily backup still holds it'));
      const { backupCleanups } = await s.storage('backupCleanups');
      assert.deepEqual(backupCleanups.diary.waiting, ['webdav'], 'the job waits for WebDAV');
      assert.ok(!JSON.stringify(backupCleanups).includes('Dear diary'), 'ids only');
    } finally {
      // Back (also when an assertion above failed: the folder is shared with the next test).
      dav.state.down = false;
    }

    // A round, and the job after it.
    assert.ok(await rounds([s], 'webdav', 30000), 'a round with WebDAV');
    assert.ok(
      await waitFor(
        async () => (await s.storage('backupCleanups')).backupCleanups.diary?.waiting === undefined,
        { timeout: 30000 },
      ),
      'the job is done',
    );
    eachDaily(({ text }) => {
      assert.ok(!mentions(text, DIARY), 'the daily backup no longer holds its address');
      assert.ok(!text.includes('Dear diary'), 'nor its name');
      assert.ok(mentions(text, KEPT), 'the other list is still in it');
    });
    const log = JSON.stringify(await s.diagnostics());
    assert.ok(!mentions(log, DIARY) && !log.includes('Dear diary'), 'nothing of it in the log');
  },
);

test(
  'one storage location that does not answer: the others are cleaned at once, only it waits',
  { timeout: 180000 },
  async () => {
    // A Tab-Bat server that takes connections and never answers, until it goes away.
    const sockets = new Set();
    const silent = createNetServer((socket) => sockets.add(socket));
    await new Promise((r) => silent.listen(0, '127.0.0.1', r));
    const away = () => {
      for (const socket of sockets) socket.destroy();
      return new Promise((r) => silent.close(r));
    };
    try {
      await dailyHolding(NOTES);
      await s.setStorage({
        rooms: {
          server: {
            url: `http://127.0.0.1:${silent.address().port}`,
            token: 'token',
            enabled: true,
          },
        },
      });
      await s.ask({ type: 'lists-private', listId: 'notes', private: true });
      // Not waited for: the server's part hangs until the request gives up.
      const asked = s.ask({ type: 'lists-clean-backups', listId: 'notes' });
      // Awaited at the end: a failure before that must not leave an unhandled rejection.
      asked.catch(() => undefined);
      assert.ok(
        await waitFor(
          async () => {
            const job = (await s.storage('backupCleanups')).backupCleanups.notes;
            return job?.waiting?.join() === 'server';
          },
          { timeout: 20000 },
        ),
        'WebDAV left the job while the server still did not answer',
      );
      eachDaily(({ text }) => {
        assert.ok(!mentions(text, NOTES), 'the daily backup in WebDAV lost the list');
        assert.ok(mentions(text, KEPT), 'the other list is still in it');
      });
      // Away for good: the server's part fails and waits, WebDAV stays done.
      await away();
      const done = await asked;
      assert.deepEqual(
        done.notReached.map((where) => where.place),
        ['server'],
        'only the server waits',
      );
      assert.deepEqual(
        (await s.storage('backupCleanups')).backupCleanups.notes.waiting,
        ['server'],
        'the job waits for the server alone',
      );
    } finally {
      await away();
    }
  },
);
