/**
 * Putting a backup back: without the `-wal` of the stopped server, as a new database each
 * time, never while the server runs, and nothing moved before the backup is read and checked.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { inUse, restore, restoreReport, RestoreError } from '../src/restore.ts';
import { Store } from '../src/store.ts';

const SERVER = join(import.meta.dirname, '..');
const dir = () => mkdtempSync(join(tmpdir(), 'tbs-restore-'));
const NO_DATABASE = 'not a database, as long as a page '.repeat(200);

const cli = (args: string[], data: string, input = '') =>
  spawnSync(process.execPath, ['src/cli.ts', ...args], {
    env: { ...process.env, DATA: data },
    cwd: SERVER,
    encoding: 'utf8',
    input,
  });

/**
 * A data folder as a hard stop leaves it: 50 events in the backup, 20 more after it, the
 * `-wal` and `-shm` still next to the file (copied while the store is open).
 */
function stoppedHard(): { file: string; backup: string; liveId: string; backupId: string } {
  const live = join(dir(), 'db.sqlite');
  const folder = dir();
  const file = join(folder, 'tab-bat.sqlite');
  const backup = join(folder, 'backup.sqlite');
  const store = new Store(live);
  try {
    for (let seq = 1; seq <= 50; seq++) store.addEvents('l1', 'a', [{ seq, data: 'x' }]);
    store.put('lists/l1/meta.json', 'at the backup');
    store.backup(backup);
    for (let seq = 51; seq <= 70; seq++) store.addEvents('l1', 'a', [{ seq, data: 'x' }]);
    store.put('lists/l1/meta.json', 'after the backup');
    for (const part of ['', '-wal', '-shm']) copyFileSync(live + part, file + part);
    const copy = new Store(backup);
    const backupId = copy.id;
    copy.close();
    return { file, backup, liveId: store.id, backupId };
  } finally {
    store.close();
  }
}

describe('restoring a backup', () => {
  it('the old -wal undoes a backup copied over the file by hand', () => {
    // What `restore` is for: copied by hand, the content is the old one again (or the file
    // is reported as broken, when the -wal holds only a part of the pages).
    const { file, backup, liveId } = stoppedHard();
    copyFileSync(backup, file);
    const store = new Store(file);
    try {
      assert.equal(store.lastSeq('l1', 'a'), 70);
      assert.equal(store.id, liveId);
    } finally {
      store.close();
    }
  });

  it('puts the backup in place, without the old -wal, as a new database each time', () => {
    const { file, backup, liveId, backupId } = stoppedHard();
    const at = new Date('2026-01-02T03:04:05Z');
    const first = restore(file, backup, at);
    assert.equal(existsSync(`${file}-wal`), false);
    assert.equal(existsSync(`${file}-shm`), false);
    assert.equal(existsSync(`${file}.restoring`), false);
    const store = new Store(file);
    assert.equal(store.lastSeq('l1', 'a'), 50);
    assert.equal(store.get('lists/l1/meta.json')?.data, 'at the backup');
    assert.equal(store.id, first.id);
    assert.ok(![liveId, backupId].includes(store.id), 'an id no device has seen');
    store.close();
    const check = new DatabaseSync(file);
    const result = check.prepare('PRAGMA integrity_check').get();
    assert.equal(result?.integrity_check, 'ok');
    check.close();

    // What was in place is kept with its -wal, and opens as it was.
    assert.equal(first.kept, `${file}.replaced-20260102-030405`);
    const kept = new Store(first.kept);
    assert.equal(kept.lastSeq('l1', 'a'), 70);
    assert.equal(kept.id, liveId);
    kept.close();

    // The backup is as it was, and the second restore from it is another database again;
    // within the same second, the file moved aside gets a name of its own.
    const second = restore(file, backup, at);
    assert.ok(![liveId, backupId, first.id].includes(second.id));
    assert.equal(second.kept, `${file}.replaced-20260102-030405-2`);
    const again = new Store(file);
    assert.equal(again.id, second.id);
    assert.equal(again.lastSeq('l1', 'a'), 50);
    again.close();
    const source = new Store(backup);
    assert.equal(source.id, backupId);
    source.close();
  });

  it('restores over a broken file, and where there is no file', () => {
    const { file, backup } = stoppedHard();
    writeFileSync(file, NO_DATABASE);
    const done = restore(file, backup);
    assert.ok(done.kept);
    assert.equal(existsSync(`${file}-wal`), false);
    const store = new Store(file);
    assert.equal(store.lastSeq('l1', 'a'), 50);
    store.close();

    // A -wal left without its file is moved aside as well, never applied to the backup.
    const fresh = join(dir(), 'data', 'tab-bat.sqlite');
    mkdirSync(dirname(fresh));
    writeFileSync(`${fresh}-wal`, 'left over');
    const alone = restore(fresh, backup);
    assert.equal(readFileSync(`${alone.kept}-wal`, 'utf8'), 'left over');
    const moved = new Store(fresh);
    assert.equal(moved.lastSeq('l1', 'a'), 50);
    moved.close();

    assert.equal(restore(join(dir(), 'tab-bat.sqlite'), backup).kept, undefined);
  });

  it('refuses while the server has the file open, and changes nothing', () => {
    const { backup } = stoppedHard();
    const file = join(dir(), 'tab-bat.sqlite');
    const store = new Store(file);
    try {
      store.put('lists/l1/meta.json', 'running');
      assert.equal(inUse(file), true);
      assert.throws(() => restore(file, backup), RestoreError);
      const run = cli(['restore', backup, '--yes'], file);
      assert.equal(run.status, 1);
      assert.match(run.stderr, /in use: stop the server first/);
      assert.equal(store.get('lists/l1/meta.json')?.data, 'running');
      assert.equal(existsSync(`${file}.restoring`), false);
    } finally {
      store.close();
    }
    assert.equal(inUse(file), false);
    assert.equal(inUse(join(dir(), 'none.sqlite')), false);
  });

  it('refuses what is no backup of a Tab-Bat server, before anything is moved', () => {
    const { file, backup } = stoppedHard();
    const before = readFileSync(file);
    const folder = dir();
    const text = join(folder, 'text.sqlite');
    writeFileSync(text, NO_DATABASE);
    const other = join(folder, 'other.sqlite');
    const db = new DatabaseSync(other);
    db.exec('CREATE TABLE notes (text TEXT)');
    db.close();
    // A backup with a page overwritten: found when it is read, not after it is in place.
    const torn = join(folder, 'torn.sqlite');
    const bytes = readFileSync(backup);
    bytes.fill(0xff, 4096 + 8, 4096 * 2);
    writeFileSync(torn, bytes);
    for (const [bad, message] of [
      [join(folder, 'missing.sqlite'), /No file/],
      [file, /the data file itself/],
      [text, /cannot be read as a database/],
      [other, /not one of a Tab-Bat server/],
      [torn, /cannot be read as a database|is damaged/],
    ] as const) {
      assert.throws(
        () => restore(file, bad),
        (error) => error instanceof RestoreError && message.test(error.message),
        bad,
      );
      assert.deepEqual(readFileSync(file), before, bad);
      assert.equal(existsSync(`${file}-wal`), true, bad);
      assert.equal(existsSync(`${file}.restoring`), false, bad);
    }
  });

  it('a backup from before the database had an id gets one', () => {
    const folder = dir();
    const old = join(folder, 'old.sqlite');
    const store = new Store(old);
    store.addEvents('l1', 'a', [{ seq: 1, data: 'x' }]);
    store.close();
    const db = new DatabaseSync(old);
    db.exec('DROP TABLE meta');
    db.close();
    const file = join(folder, 'tab-bat.sqlite');
    const done = restore(file, old);
    const restored = new Store(file);
    assert.equal(restored.id, done.id);
    assert.equal(restored.lastSeq('l1', 'a'), 1);
    restored.close();
  });

  it('on the command line: asks first, restores, and says where the old data went', () => {
    const { file, backup } = stoppedHard();
    assert.equal(cli(['restore'], file).status, 1, 'restore needs a file');
    const no = cli(['restore', backup], file, 'n\n');
    assert.equal(no.status, 0, no.stderr);
    assert.doesNotMatch(no.stdout, /Restored/);
    assert.equal(existsSync(`${file}-wal`), true);

    const yes = cli(['restore', backup], file, 'y\n');
    assert.equal(yes.status, 0, yes.stderr);
    assert.match(yes.stdout, /Restored: .*backup\.sqlite to .*tab-bat\.sqlite/);
    assert.match(yes.stdout, /kept as .*tab-bat\.sqlite\.replaced-\d{8}-\d{6}/);
    const store = new Store(file);
    assert.equal(store.lastSeq('l1', 'a'), 50);
    store.close();

    const missing = cli(['restore', join(dir(), 'none.sqlite'), '--yes'], file);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /No file/);
    // No data file yet (a new volume): the other commands stop there, restoring does not.
    const first = cli(['restore', backup, '--yes'], join(dir(), 'tab-bat.sqlite'));
    assert.equal(first.status, 0, first.stderr);
    assert.doesNotMatch(first.stdout, /kept as/);
  });

  it('what the command line prints: where the old data went, or why nothing was done', () => {
    const { file, backup } = stoppedHard();
    const done = restoreReport(file, backup, new Date('2026-01-02T03:04:05Z'));
    assert.equal(done.ok, true);
    assert.equal(done.lines.length, 3);
    assert.match(done.lines[0] ?? '', /^Restored: .* to /);
    assert.match(done.lines[1] ?? '', /kept as .*replaced-20260102-030405;/);
    const fresh = restoreReport(join(dir(), 'tab-bat.sqlite'), backup);
    assert.equal(fresh.lines.length, 2);
    const missing = restoreReport(file, join(dir(), 'none.sqlite'));
    assert.deepEqual([missing.ok, missing.lines.length], [false, 1]);
    assert.match(missing.lines[0] ?? '', /No file/);
  });

  it('the message of a broken data file names the command', () => {
    const file = join(dir(), 'tab-bat.sqlite');
    writeFileSync(file, NO_DATABASE);
    assert.throws(() => new Store(file), /tab-bat-server restore <backup>/);
  });
});
