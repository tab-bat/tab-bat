// Making a list private and taking it out of this device's older backups: one device with a
// list "Plans" in the clear in its automatic backups and in its daily backup in a WebDAV
// folder (without a key, so that the test can read the file). Made private and cleaned, no
// backup in the browser and no daily backup holds its address or name any more; the other
// list's window is still in every one of them, and the daily backup keeps its file name.
// A second list is made private while the WebDAV server is away: the automatic backups lose
// it at once, the daily backup once the server is back, with a later round; until then the job
// waits for WebDAV.
//
// The access to the address is in the manifest of the test copy: headless Chrome cannot
// answer the browser's question.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  await s.send({
    type: 'import',
    target: 'keep',
    data: {
      ...backupOf([
        { id: 'k', name: 'Kept', tabs: [{ id: 'k1', url: KEPT }] },
        { id: 'p', name: 'Trip', listId: 'plans', tabs: [{ id: 'p1', url: TRIP }] },
        { id: 'd', name: 'Diary', listId: 'diary', tabs: [{ id: 'd1', url: DIARY }] },
      ]),
      lists: [
        { id: 'plans', name: 'Holiday plans' },
        { id: 'diary', name: 'Dear diary' },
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
    assert.ok(await rounds([s], 'webdav', 30000), 'a round with WebDAV');
    const before = await waitFor(async () => {
      const found = dailyBackups();
      return found.length > 0 ? found : undefined;
    });
    assert.ok(before, 'WebDAV holds the daily backup');
    assert.ok(
      before.every(({ text }) => text.includes(TRIP)),
      'with the list in the clear',
    );
    assert.ok(
      await waitFor(async () => (await s.allIndexedDb())['tab-bat/backups'].includes(TRIP)),
      'the automatic backups hold it in the clear',
    );

    await s.ask({ type: 'lists-private', listId: 'plans', private: true });
    const done = await s.ask({ type: 'lists-clean-backups', listId: 'plans' });
    assert.equal(done.failed, 0, 'nothing failed');
    assert.deepEqual(done.notReached, [], 'every place reached');
    assert.ok(done.changed >= 2, `changed ${done.changed}`);

    const internal = (await s.allIndexedDb())['tab-bat/backups'];
    assert.ok(!internal.includes(TRIP), 'no automatic backup holds its address');
    assert.ok(!internal.includes('Holiday plans'), 'nor its name');
    assert.ok(internal.includes(KEPT), 'the other list is still there');

    const after = dailyBackups();
    assert.deepEqual(
      after.map(({ file }) => file).sort(),
      before.map(({ file }) => file).sort(),
      'the same files, under their names',
    );
    for (const { text } of after) {
      assert.ok(!text.includes(TRIP), 'the daily backup no longer holds its address');
      assert.ok(!text.includes('Holiday plans'), 'nor its name');
      assert.ok(text.includes(KEPT), 'the other list is still in it');
    }
    // Nothing of the list in the diagnostic log.
    const log = JSON.stringify(await s.diagnostics());
    assert.ok(log.includes('backups-cleaned'), 'the cleanup is logged');
    assert.ok(!log.includes(TRIP) && !log.includes('Holiday plans'), 'without the list');
    assert.deepEqual(s.errors, []);
  },
);

test(
  'a storage location away: it waits, and is cleaned with a round once it is back',
  { timeout: 180000 },
  async () => {
    assert.ok(
      dailyBackups().every(({ text }) => text.includes(DIARY)),
      'the daily backup holds the second list in the clear',
    );
    dav.state.down = true;
    await s.ask({ type: 'lists-private', listId: 'diary', private: true });
    const done = await s.ask({ type: 'lists-clean-backups', listId: 'diary' });
    assert.deepEqual(
      done.notReached.map((where) => where.place),
      ['webdav'],
      'WebDAV waits',
    );
    const internal = (await s.allIndexedDb())['tab-bat/backups'];
    assert.ok(!internal.includes(DIARY), 'the automatic backups lost it at once');
    assert.ok(
      dailyBackups().every(({ text }) => text.includes(DIARY)),
      'the daily backup still holds it',
    );
    const { backupCleanups } = await s.storage('backupCleanups');
    assert.deepEqual(backupCleanups.diary.waiting, ['webdav'], 'the job waits for WebDAV');
    assert.ok(!JSON.stringify(backupCleanups).includes('Dear diary'), 'ids only');

    // Back: a round, and the job after it.
    dav.state.down = false;
    assert.ok(await rounds([s], 'webdav', 30000), 'a round with WebDAV');
    assert.ok(
      await waitFor(
        async () => (await s.storage('backupCleanups')).backupCleanups.diary?.waiting === undefined,
        { timeout: 30000 },
      ),
      'the job is done',
    );
    for (const { text } of dailyBackups()) {
      assert.ok(!text.includes(DIARY), 'the daily backup no longer holds its address');
      assert.ok(!text.includes('Dear diary'), 'nor its name');
      assert.ok(text.includes(KEPT), 'the other list is still in it');
    }
    const log = JSON.stringify(await s.diagnostics());
    assert.ok(!log.includes(DIARY) && !log.includes('Dear diary'), 'nothing of it in the log');
  },
);
