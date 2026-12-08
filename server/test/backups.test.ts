/**
 * The automatic backups of the database: their names, which are kept, when the next is due,
 * writing and pruning in a folder, the schedule with the time passed in, the settings, and the
 * newest one in `stats`.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  backupFolder,
  backupName,
  backupSummary,
  backupTime,
  backUp,
  FIRST_AFTER_MS,
  listBackups,
  nextBackupAt,
  scheduleBackups,
  toPrune,
  type BackupClock,
} from '../src/backups.ts';
import { readEnv } from '../src/env.ts';
import { startServer } from '../src/start.ts';
import { Store } from '../src/store.ts';

const TOKEN = 'test-token-0123456789';
const SERVER = join(import.meta.dirname, '..');
const HOUR = 60 * 60 * 1000;
const dir = () => mkdtempSync(join(tmpdir(), 'tbs-backups-'));
const AT = Date.UTC(2026, 11, 8, 3, 0);

/** A clock whose time moves only when told, and whose timers run only when told. */
function fakeClock(start: number) {
  let now = start;
  const waits: { ms: number; run: () => void; cancelled: boolean }[] = [];
  const clock: BackupClock = {
    now: () => now,
    wait(ms, run) {
      const wait = { ms, run, cancelled: false };
      waits.push(wait);
      return () => {
        wait.cancelled = true;
      };
    },
  };
  return {
    clock,
    waits,
    /** Moves the time on by what the last timer waits for, and runs it. */
    fire() {
      const wait = waits.at(-1)!;
      assert.equal(wait.cancelled, false);
      now += wait.ms;
      wait.run();
    },
    set(to: number) {
      now = to;
    },
  };
}

describe('backup names', () => {
  it('name the time in UTC to the minute, and only such names are backups', () => {
    assert.equal(backupName(AT + 59_999), 'tab-bat-2026-12-08-0300.sqlite');
    assert.equal(backupTime('tab-bat-2026-12-08-0300.sqlite'), AT);
    for (const other of [
      'tab-bat.sqlite',
      'tab-bat-2026-12-08.sqlite',
      'tab-bat-2026-02-31-0300.sqlite',
      'tab-bat-2026-12-08-2460.sqlite',
      'tab-bat-2026-12-08-0300.sqlite.partial',
      'tab-bat-2026-12-08-0300.sqlite-wal',
      'my-tab-bat-2026-12-08-0300.sqlite',
      'TAB-BAT-2026-12-08-0300.sqlite',
    ]) {
      assert.equal(backupTime(other), undefined, other);
    }
    assert.equal(backupFolder(join('data', 'tab-bat.sqlite')), join('data', 'backups'));
  });

  it('prunes the oldest beyond the number kept, nothing else', () => {
    const names = [
      'tab-bat-2026-12-07-0300.sqlite',
      'notes.txt',
      'tab-bat-2026-12-08-0300.sqlite',
      'tab-bat-2026-12-05-0300.sqlite',
      'tab-bat-2026-12-06-0300.sqlite',
      'tab-bat-2026-02-31-0300.sqlite',
    ];
    assert.deepEqual(toPrune(names, 2), [
      'tab-bat-2026-12-05-0300.sqlite',
      'tab-bat-2026-12-06-0300.sqlite',
    ]);
    assert.deepEqual(toPrune(names, 4), []);
    assert.deepEqual(toPrune(names, 7), []);
  });

  it('is due at once without a backup, else one interval after the newest', () => {
    const every = 24 * HOUR;
    assert.equal(nextBackupAt([], AT, every), AT);
    assert.equal(nextBackupAt(['notes.txt'], AT, every), AT);
    const newest = backupName(AT - 2 * HOUR);
    assert.equal(nextBackupAt([backupName(AT - 30 * HOUR), newest], AT, every), AT + 22 * HOUR);
    assert.equal(nextBackupAt([backupName(AT - 30 * HOUR)], AT, every), AT, 'overdue');
    // The clock went back: one interval from now, not a day and a half.
    assert.equal(nextBackupAt([backupName(AT + 12 * HOUR)], AT, every), AT + every);
  });
});

describe('writing a backup', () => {
  it('writes a copy that opens, keeps the newest and leaves other files alone', () => {
    const data = dir();
    const store = new Store(join(data, 'tab-bat.sqlite'));
    try {
      store.addEvents('l1', 'a', [{ seq: 1, data: 'x' }]);
      const folder = backupFolder(join(data, 'tab-bat.sqlite'));
      mkdirSync(folder);
      const others = ['notes.txt', 'tab-bat-2026-12-01.sqlite', 'tab-bat.sqlite', 'old.sqlite'];
      for (const name of others) writeFileSync(join(folder, name), 'mine');
      for (const days of [3, 2, 1])
        writeFileSync(join(folder, backupName(AT - days * 24 * HOUR)), '');
      // Left over from a backup cut short.
      writeFileSync(join(folder, `${backupName(AT - 4 * 24 * HOUR)}.partial`), 'half');

      const done = backUp(store, folder, 2, AT);
      assert.equal(done.written, 'tab-bat-2026-12-08-0300.sqlite');
      assert.ok(done.bytes! > 0);
      assert.deepEqual(done.pruned, [
        'tab-bat-2026-12-05-0300.sqlite',
        'tab-bat-2026-12-06-0300.sqlite',
      ]);
      assert.deepEqual(
        readdirSync(folder).sort(),
        [...others, 'tab-bat-2026-12-07-0300.sqlite', 'tab-bat-2026-12-08-0300.sqlite'].sort(),
      );
      const copy = new Store(join(folder, done.written!));
      assert.equal(copy.lastSeq('l1', 'a'), 1);
      assert.notEqual(copy.id, store.id);
      copy.close();

      // The same minute again: the one there stays, nothing is written over it.
      assert.deepEqual(backUp(store, folder, 2, AT + 30_000), { pruned: [] });
      assert.deepEqual(
        listBackups(folder).map((b) => b.name),
        ['tab-bat-2026-12-08-0300.sqlite', 'tab-bat-2026-12-07-0300.sqlite'],
      );
    } finally {
      store.close();
    }
  });

  it('makes its folder, and deletes nothing when the backup cannot be written', () => {
    const data = dir();
    const folder = join(data, 'backups');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    assert.deepEqual(listBackups(folder), []);
    assert.equal(backUp(store, folder, 1, AT - HOUR).written, 'tab-bat-2026-12-08-0200.sqlite');
    store.close();
    assert.throws(() => backUp(store, folder, 1, AT));
    assert.deepEqual(readdirSync(folder), ['tab-bat-2026-12-08-0200.sqlite']);
  });
});

describe('the schedule', () => {
  const quiet = () => {
    const lines: string[] = [];
    return {
      lines,
      log: (line: string) => lines.push(line),
      error: (line: string) => lines.push(`! ${line}`),
    };
  };

  it('backs up a minute after the start, then every interval, keeping the newest', () => {
    const data = dir();
    const folder = join(data, 'backups');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    const time = fakeClock(AT);
    const out = quiet();
    const schedule = scheduleBackups({
      store,
      folder,
      everyHours: 6,
      keep: 2,
      clock: time.clock,
      ...out,
    });
    try {
      assert.equal(schedule.due, AT + FIRST_AFTER_MS);
      assert.equal(time.waits[0]!.ms, FIRST_AFTER_MS);
      time.fire();
      assert.deepEqual(readdirSync(folder), ['tab-bat-2026-12-08-0301.sqlite']);
      assert.equal(schedule.due, AT + FIRST_AFTER_MS + 6 * HOUR);
      assert.equal(time.waits.at(-1)!.ms, 6 * HOUR);
      time.fire();
      time.fire();
      assert.deepEqual(readdirSync(folder).sort(), [
        'tab-bat-2026-12-08-0901.sqlite',
        'tab-bat-2026-12-08-1501.sqlite',
      ]);
      assert.match(out.lines[0]!, /^Backup: .*tab-bat-2026-12-08-0301\.sqlite \(\d+\.\d KB\)$/);
      assert.match(out.lines[2]!, /1501\.sqlite .*, 1 older removed$/);
    } finally {
      schedule.stop();
      store.close();
    }
    assert.equal(time.waits.at(-1)!.cancelled, true, 'stopped, no timer left');
  });

  it('goes on from the newest backup after a restart, and waits a day at most per timer', () => {
    const data = dir();
    const folder = join(data, 'backups');
    mkdirSync(folder);
    writeFileSync(join(folder, backupName(AT - HOUR)), '');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    const time = fakeClock(AT);
    const schedule = scheduleBackups({
      store,
      folder,
      everyHours: 72,
      keep: 7,
      clock: time.clock,
      ...quiet(),
    });
    try {
      assert.equal(schedule.due, AT + 71 * HOUR);
      assert.equal(time.waits[0]!.ms, 24 * HOUR);
      time.fire();
      time.fire();
      assert.equal(readdirSync(folder).length, 1, 'not due yet: only looked again');
      assert.equal(time.waits.at(-1)!.ms, 23 * HOUR);
      time.fire();
      assert.equal(readdirSync(folder).length, 2);
    } finally {
      schedule.stop();
      store.close();
    }
  });

  it('a backup that fails is logged and tried again at the next time', () => {
    const data = dir();
    const folder = join(data, 'backups');
    // A file where the folder should be: the backup cannot be written.
    writeFileSync(folder, 'in the way');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    const time = fakeClock(AT);
    const out = quiet();
    const schedule = scheduleBackups({
      store,
      folder,
      everyHours: 24,
      keep: 7,
      clock: time.clock,
      ...out,
    });
    try {
      assert.doesNotThrow(() => time.fire());
      assert.ok(out.lines.some((line) => /^! Backup failed, next try in 24 h: /.test(line)));
      assert.equal(time.waits.at(-1)!.ms, 24 * HOUR);
      rmSync(folder);
      time.fire();
      assert.deepEqual(readdirSync(folder), ['tab-bat-2026-12-09-0301.sqlite']);
    } finally {
      schedule.stop();
      store.close();
    }
  });

  it('runs nothing once stopped, also from a timer already started', () => {
    const data = dir();
    const store = new Store(join(data, 'tab-bat.sqlite'));
    const time = fakeClock(AT);
    const schedule = scheduleBackups({
      store,
      folder: join(data, 'backups'),
      everyHours: 1,
      keep: 1,
      clock: time.clock,
      ...quiet(),
    });
    const pending = time.waits[0]!;
    schedule.stop();
    time.set(AT + HOUR);
    pending.run();
    assert.equal(existsSync(join(data, 'backups')), false);
    assert.equal(time.waits.length, 1);
    store.close();
  });

  it('waits with a real timer that does not keep the process running', () => {
    const data = dir();
    const store = new Store(join(data, 'tab-bat.sqlite'));
    const schedule = scheduleBackups({
      store,
      folder: join(data, 'backups'),
      everyHours: 1,
      keep: 1,
      ...quiet(),
    });
    assert.ok(schedule.due > Date.now());
    schedule.stop();
    store.close();
  });
});

describe('the backup settings', () => {
  const base = { TAB_BAT_TOKEN: TOKEN };

  it('are a day and seven kept by default, set by BACKUP_EVERY_HOURS and BACKUP_KEEP', () => {
    const plain = readEnv(base);
    assert.ok(plain.ok);
    assert.equal(plain.env.backupEveryHours, 24);
    assert.equal(plain.env.backupKeep, 7);
    const set = readEnv({ ...base, BACKUP_EVERY_HOURS: ' 6 ', BACKUP_KEEP: '30' });
    assert.ok(set.ok && set.env.backupEveryHours === 6 && set.env.backupKeep === 30);
    const off = readEnv({ ...base, BACKUP_EVERY_HOURS: '0', BACKUP_KEEP: '' });
    assert.ok(off.ok && off.env.backupEveryHours === 0 && off.env.backupKeep === 7);
  });

  it('stop the start when they do not fit', () => {
    for (const wrong of ['-1', '1.5', 'daily', '24h', '8761']) {
      const read = readEnv({ ...base, BACKUP_EVERY_HOURS: wrong });
      assert.ok(!read.ok && /BACKUP_EVERY_HOURS/.test(read.errors.join()), wrong);
    }
    for (const wrong of ['0', '-3', 'all', '2.5', '1001']) {
      const read = readEnv({ ...base, BACKUP_KEEP: wrong });
      assert.ok(!read.ok && /BACKUP_KEEP/.test(read.errors.join()), wrong);
    }
    const run = spawnSync(process.execPath, ['src/main.ts'], {
      env: {
        ...process.env,
        TAB_BAT_TOKEN: TOKEN,
        DATA: join(dir(), 'x.sqlite'),
        PORT: '0',
        BACKUP_KEEP: '0',
      },
      cwd: SERVER,
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /BACKUP_KEEP must be a whole number from 1 to 1000/);
  });
});

describe('the backups of a started server', () => {
  const start = async (env: Record<string, string>) => {
    const read = readEnv({
      TAB_BAT_TOKEN: TOKEN,
      DATA: join(dir(), 'db.sqlite'),
      PORT: '0',
      ...env,
    });
    assert.ok(read.ok);
    const lines: string[] = [];
    const { log } = console;
    console.log = (...args: unknown[]) => lines.push(args.map(String).join(' '));
    try {
      const started = startServer(read.env, () => undefined);
      assert.ok(started);
      await new Promise((done) => started.server.once('listening', done));
      await started.stop();
      return { started, lines };
    } finally {
      console.log = log;
    }
  };

  it('are scheduled by default and say so; BACKUP_EVERY_HOURS=0 switches them off', async () => {
    const on = await start({});
    assert.ok(on.started.backups);
    assert.match(on.lines.join('\n'), /Backups every 24 h into .*backups, the newest 7 kept/);
    const off = await start({ BACKUP_EVERY_HOURS: '0' });
    assert.equal(off.started.backups, undefined);
    assert.match(off.lines.join('\n'), /Automatic backups are off/);
  });

  it('the summary for stats: how many, the newest and all together', () => {
    const data = dir();
    const file = join(data, 'tab-bat.sqlite');
    const store = new Store(file);
    try {
      const folder = backupFolder(file);
      assert.deepEqual(backupSummary(folder), [`The server's backups (0 in ${folder}):`]);
      backUp(store, folder, 7, AT - HOUR);
      backUp(store, folder, 7, AT);
      const [head, newest, ...rest] = backupSummary(folder);
      assert.equal(head, `The server's backups (2 in ${folder}):`);
      assert.match(
        newest!,
        /^ {2}newest tab-bat-2026-12-08-0300\.sqlite \(\d+\.\d KB\), all \d+\.\d KB$/,
      );
      assert.deepEqual(rest, []);
    } finally {
      store.close();
    }
  });

  it('stats names the newest', () => {
    const data = dir();
    const file = join(data, 'tab-bat.sqlite');
    const store = new Store(file);
    const stats = () =>
      spawnSync(process.execPath, ['src/cli.ts', 'stats'], {
        env: { ...process.env, DATA: file },
        cwd: SERVER,
        encoding: 'utf8',
      });
    try {
      assert.match(stats().stdout, /The server's backups \(0 in .*backups\):\n*$/);
      // A list, a device and a device's backup, so that every part of the overview runs.
      store.addEvents('l1', 'a', [{ seq: 1, data: 'x' }]);
      store.put('devices/d1.json', '{}');
      store.put('backups/d1/one.json', '{}');
      backUp(store, backupFolder(file), 7, AT - HOUR);
      backUp(store, backupFolder(file), 7, AT);
      const run = stats();
      assert.equal(run.status, 0, run.stderr);
      assert.match(
        run.stdout,
        /Lists \(1\):\n {2}l1 .*\n\nDevices \(1\):\n {2}d1 .*\n\nThe devices' backups \(1 devices\):\n {2}d1 {2}1 files/,
      );
      assert.match(
        run.stdout,
        /The server's backups \(2 in .*\):\n {2}newest tab-bat-2026-12-08-0300\.sqlite \(\d+\.\d KB\), all \d+\.\d KB/,
      );
    } finally {
      store.close();
    }
  });
});
