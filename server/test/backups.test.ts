/**
 * The automatic backups of the database: their names, which are kept, when the next is due,
 * writing and pruning in a folder, the schedule with the time passed in, the settings, and the
 * newest one in `stats`.
 */
import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import {
  backupFolder,
  backupName,
  backupSummary,
  backupTime,
  backUp,
  FIRST_AFTER_MS,
  futureBackups,
  listBackups,
  nextBackupAt,
  retryAfterMs,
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

/**
 * Lets the folder be listed `times` times, then makes listing it fail (not "not there"): what
 * happens when it becomes unreadable after the backup was written. Returns what undoes it.
 */
function failListingAfter(folder: string, times: number): () => void {
  let left = times;
  const real = fs.readdirSync;
  const spy = mock.method(fs, 'readdirSync', ((path: string, ...rest: unknown[]) => {
    if (path === folder && left-- <= 0) {
      throw Object.assign(new Error('listing refused'), { code: 'EACCES' });
    }
    return (real as (...args: unknown[]) => unknown)(path, ...rest);
  }) as typeof fs.readdirSync);
  syncBuiltinESMExports();
  return () => {
    spy.mock.restore();
    syncBuiltinESMExports();
  };
}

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
    assert.deepEqual(toPrune(names, 2, AT), [
      'tab-bat-2026-12-05-0300.sqlite',
      'tab-bat-2026-12-06-0300.sqlite',
    ]);
    assert.deepEqual(toPrune(names, 4, AT), []);
    assert.deepEqual(toPrune(names, 7, AT), []);
  });

  it('is due at once without a backup, else one interval after the newest', () => {
    const every = 24 * HOUR;
    assert.equal(nextBackupAt([], AT, every), AT);
    assert.equal(nextBackupAt(['notes.txt'], AT, every), AT);
    const newest = backupName(AT - 2 * HOUR);
    assert.equal(nextBackupAt([backupName(AT - 30 * HOUR), newest], AT, every), AT + 22 * HOUR);
    assert.equal(nextBackupAt([backupName(AT - 30 * HOUR)], AT, every), AT, 'overdue');
    // The clock went back: a name in the future does not count, the newest before it does.
    assert.equal(nextBackupAt([backupName(AT + 12 * HOUR)], AT, every), AT);
    const before = backupName(AT - 2 * HOUR);
    const ahead = [backupName(AT + 365 * 24 * HOUR), backupName(AT + 12 * HOUR)];
    assert.equal(nextBackupAt([...ahead, before], AT, every), AT + 22 * HOUR);
  });

  it('after a failure waits an hour, doubling with each further one, at most an interval', () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5, 6].map((failures) => retryAfterMs(failures, 24 * HOUR) / HOUR),
      [1, 2, 4, 8, 16, 24],
    );
    assert.equal(retryAfterMs(1, 1 * HOUR), HOUR);
    assert.equal(retryAfterMs(2000, 8760 * HOUR), 8760 * HOUR);
  });

  it('names in the future are neither counted nor pruned', () => {
    const ahead = [1, 2, 3].map((days) => backupName(AT + days * 365 * 24 * HOUR));
    const past = [3, 2, 1].map((days) => backupName(AT - days * 24 * HOUR));
    const now = backupName(AT);
    const names = [...ahead, ...past, now, 'notes.txt'];
    assert.deepEqual(futureBackups(names, AT), ahead);
    assert.deepEqual(futureBackups(past, AT), []);
    assert.deepEqual(toPrune(names, 1, AT), past);
    assert.deepEqual(toPrune(names, 2, AT), past.slice(0, 2));
    // Once the clock passes them, they count like any other.
    const later = AT + 4 * 365 * 24 * HOUR;
    assert.deepEqual(toPrune(names, 3, later), [...past, now]);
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
      assert.deepEqual(backUp(store, folder, 2, AT + 30_000), {
        pruned: [],
        notRemoved: [],
        future: [],
      });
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

  it('never prunes the backup just written, also among backups named in the future', () => {
    const data = dir();
    const folder = join(data, 'backups');
    mkdirSync(folder);
    const ahead = [1, 2, 3, 4, 5, 6, 7].map((days) => backupName(AT + (365 + days) * 24 * HOUR));
    for (const name of ahead) writeFileSync(join(folder, name), '');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    try {
      const done = backUp(store, folder, 7, AT);
      assert.equal(done.written, 'tab-bat-2026-12-08-0300.sqlite');
      assert.deepEqual(done.pruned, []);
      assert.deepEqual(done.future, ahead);
      assert.ok(existsSync(join(folder, done.written)));
      // The next ones are kept too, and pruned among themselves only.
      const next = backUp(store, folder, 1, AT + 24 * HOUR);
      assert.deepEqual(next.pruned, ['tab-bat-2026-12-08-0300.sqlite']);
      assert.deepEqual(readdirSync(folder).sort(), [...ahead, next.written!].sort());
    } finally {
      store.close();
    }
  });

  it('writes over a .partial of the same minute left by a stop', () => {
    const data = dir();
    const folder = join(data, 'backups');
    mkdirSync(folder);
    writeFileSync(join(folder, `${backupName(AT)}.partial`), 'half');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    try {
      assert.equal(backUp(store, folder, 7, AT).written, backupName(AT));
      assert.deepEqual(readdirSync(folder), [backupName(AT)]);
    } finally {
      store.close();
    }
  });

  it('leaves no .partial behind when the backup fails halfway', () => {
    const folder = join(dir(), 'backups');
    const failing = {
      backup(file: string) {
        writeFileSync(file, 'half');
        throw new Error('disk full');
      },
    } as unknown as Store;
    assert.throws(() => backUp(failing, folder, 7, AT), /disk full/);
    assert.deepEqual(readdirSync(folder), []);
  });

  it('a file it cannot remove afterwards is named, and the backup counts as written', () => {
    const data = dir();
    const folder = join(data, 'backups');
    // A folder under a backup's name: removing it as a file fails.
    const held = backupName(AT - 2 * 24 * HOUR);
    mkdirSync(join(folder, held), { recursive: true });
    writeFileSync(join(folder, backupName(AT - 24 * HOUR)), '');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    try {
      const done = backUp(store, folder, 1, AT);
      assert.equal(done.written, backupName(AT));
      assert.deepEqual(done.pruned, [backupName(AT - 24 * HOUR)]);
      assert.deepEqual(
        done.notRemoved.map((n) => n.name),
        [held],
      );
      assert.ok(done.notRemoved[0]!.reason.length > 0);
      assert.deepEqual(readdirSync(folder).sort(), [held, backupName(AT)].sort());
    } finally {
      store.close();
    }
  });

  it(
    'only the server user can read the folder and the backups',
    { skip: process.platform === 'win32' },
    () => {
      const data = dir();
      const folder = join(data, 'backups');
      const store = new Store(join(data, 'tab-bat.sqlite'));
      try {
        const done = backUp(store, folder, 7, AT);
        assert.equal(statSync(folder).mode & 0o777, 0o700);
        assert.equal(statSync(join(folder, done.written!)).mode & 0o777, 0o600);
      } finally {
        store.close();
      }
    },
  );

  it(
    'a backup gone between the listing and its size is left out',
    // A link to nothing stands for a backup pruned meanwhile; Windows makes links only for some.
    { skip: process.platform === 'win32' },
    () => {
      const folder = join(dir(), 'backups');
      mkdirSync(folder);
      writeFileSync(join(folder, backupName(AT)), 'x');
      symlinkSync(join(folder, 'gone'), join(folder, backupName(AT - HOUR)));
      assert.deepEqual(
        listBackups(folder).map((b) => b.name),
        [backupName(AT)],
      );
    },
  );

  it('a backup written whose folder cannot be listed afterwards is said, not thrown', () => {
    const data = dir();
    const folder = join(data, 'backups');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    // The first listing (before writing) works, the second (to tidy up) fails.
    const undo = failListingAfter(folder, 1);
    try {
      const done = backUp(store, folder, 1, AT);
      assert.equal(done.written, backupName(AT));
      assert.deepEqual(done.pruned, []);
      assert.deepEqual(done.notRemoved, []);
      assert.deepEqual(done.future, []);
      assert.match(done.notTidied ?? '', /listing refused/);
    } finally {
      undo();
      store.close();
    }
    assert.deepEqual(readdirSync(folder), [backupName(AT)]);
  });

  it('a folder that cannot be listed is an error, not "no backups"', () => {
    const file = join(dir(), 'backups');
    writeFileSync(file, 'in the way');
    assert.throws(() => listBackups(file));
    assert.match(backupSummary(file)[0]!, /^The server's backups: cannot be read \(.+\)$/);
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

  it('a backup that fails is tried again an hour later, then after two, four, … hours', () => {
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
      assert.ok(out.lines.at(-1)!.startsWith('! Backup failed, next try in 1 h: '));
      assert.equal(time.waits.at(-1)!.ms, HOUR);
      time.fire();
      assert.ok(out.lines.at(-1)!.startsWith('! Backup failed, next try in 2 h: '));
      assert.equal(time.waits.at(-1)!.ms, 2 * HOUR);
      rmSync(folder);
      time.fire();
      // 03:01, failed; 04:01, failed; 06:01 written. The next comes one interval later.
      assert.deepEqual(readdirSync(folder), ['tab-bat-2026-12-08-0601.sqlite']);
      assert.equal(time.waits.at(-1)!.ms, 24 * HOUR);
      // A failure after a written backup starts again at an hour.
      rmSync(folder, { recursive: true });
      writeFileSync(folder, 'in the way');
      time.fire();
      assert.ok(out.lines.at(-1)!.startsWith('! Backup failed, next try in 1 h: '));
      assert.equal(time.waits.at(-1)!.ms, HOUR);
    } finally {
      schedule.stop();
      store.close();
    }
  });

  it('the tries after a failure never come later than the backup would have come', () => {
    const data = dir();
    const folder = join(data, 'backups');
    writeFileSync(folder, 'in the way');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    const time = fakeClock(AT);
    const schedule = scheduleBackups({
      store,
      folder,
      everyHours: 24,
      keep: 7,
      clock: time.clock,
      ...quiet(),
    });
    try {
      const first = AT + FIRST_AFTER_MS;
      const tries: number[] = [];
      for (let i = 0; i < 7; i++) {
        time.fire();
        tries.push((schedule.due - first) / HOUR);
      }
      // 1, 3, 7, 15 hours after the first failed try, then the time it would have come
      // anyway (24), then every interval.
      assert.deepEqual(tries, [1, 3, 7, 15, 24, 48, 72]);
    } finally {
      schedule.stop();
      store.close();
    }
  });

  it('a backup written whose folder cannot be listed afterwards is no failed backup', () => {
    const data = dir();
    const folder = join(data, 'backups');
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
    // Listings so far: the schedule's at the start (1); then the backup's own before writing
    // (1 more) works, the one after it fails.
    const undo = failListingAfter(folder, 1);
    try {
      time.fire();
      assert.equal(out.lines.length, 2);
      assert.match(out.lines[0]!, /^Backup: .*tab-bat-2026-12-08-0301\.sqlite$/);
      assert.equal(
        out.lines[1],
        '! Backup: written, but older ones not looked at: listing refused',
      );
      assert.equal(time.waits.at(-1)!.ms, 24 * HOUR);
      assert.equal(schedule.due, AT + FIRST_AFTER_MS + 24 * HOUR);
    } finally {
      undo();
      schedule.stop();
      store.close();
    }
    assert.deepEqual(readdirSync(folder), ['tab-bat-2026-12-08-0301.sqlite']);
  });

  it('a listing that fails after a backup of the same minute was there is not called a write', () => {
    const data = dir();
    const folder = join(data, 'backups');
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
    // A backup of the minute it will be tried at appears meanwhile.
    mkdirSync(folder);
    writeFileSync(join(folder, 'tab-bat-2026-12-08-0301.sqlite'), '');
    const undo = failListingAfter(folder, 1);
    try {
      time.fire();
      assert.deepEqual(out.lines, ['! Backup: older ones not looked at: listing refused']);
    } finally {
      undo();
      schedule.stop();
      store.close();
    }
  });

  it('a backup written counts as written, also when saying so fails', () => {
    const data = dir();
    const folder = join(data, 'backups');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    const time = fakeClock(AT);
    const errors: string[] = [];
    const schedule = scheduleBackups({
      store,
      folder,
      everyHours: 24,
      keep: 7,
      clock: time.clock,
      log: () => {
        throw new Error('log is gone');
      },
      error: (line) => errors.push(line),
    });
    try {
      time.fire();
      assert.deepEqual(readdirSync(folder), ['tab-bat-2026-12-08-0301.sqlite']);
      assert.deepEqual(errors, ['Backup written, but not all of it said: log is gone']);
      assert.equal(time.waits.at(-1)!.ms, 24 * HOUR);
    } finally {
      schedule.stop();
      store.close();
    }
  });

  it('a file it cannot remove is logged, not taken for a failed backup', () => {
    const data = dir();
    const folder = join(data, 'backups');
    mkdirSync(join(folder, backupName(AT - 24 * HOUR)), { recursive: true });
    const store = new Store(join(data, 'tab-bat.sqlite'));
    const time = fakeClock(AT);
    const out = quiet();
    const schedule = scheduleBackups({
      store,
      folder,
      everyHours: 24,
      keep: 1,
      clock: time.clock,
      ...out,
    });
    try {
      time.fire();
      assert.match(out.lines[0]!, /^Backup: .*tab-bat-2026-12-08-0301\.sqlite \(\d+\.\d KB\)$/);
      assert.match(
        out.lines[1]!,
        /^! Backup: could not remove .*tab-bat-2026-12-07-0300\.sqlite: /,
      );
      assert.equal(out.lines.length, 2);
    } finally {
      schedule.stop();
      store.close();
    }
  });

  it('backups named in the future are said once, and the new ones are kept', () => {
    const data = dir();
    const folder = join(data, 'backups');
    mkdirSync(folder);
    const ahead = [1, 2, 3, 4, 5, 6, 7].map((days) => backupName(AT + (365 + days) * 24 * HOUR));
    for (const name of ahead) writeFileSync(join(folder, name), '');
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
      // Not a year from now: the names in the future do not count.
      assert.equal(schedule.due, AT + FIRST_AFTER_MS);
      assert.equal(out.lines.length, 1);
      assert.match(
        out.lines[0]!,
        /^! Backup: 7 backups are named in the future \(the clock was ahead\?\), tab-bat-2027-12-09-0300\.sqlite to tab-bat-2027-12-15-0300\.sqlite\. .* not removed; remove them from .*backups if they are not wanted\.$/,
      );
      time.fire();
      time.fire();
      assert.deepEqual(
        readdirSync(folder).sort(),
        [...ahead, 'tab-bat-2026-12-08-0301.sqlite', 'tab-bat-2026-12-09-0301.sqlite'].sort(),
      );
      assert.equal(out.lines.filter((line) => line.startsWith('!')).length, 1, 'said once');
      // A new one in the future (the clock ahead again) is said again.
      writeFileSync(join(folder, backupName(AT + 400 * 24 * HOUR)), '');
      time.fire();
      assert.match(out.lines.at(-1)!, /^! Backup: 8 backups are named in the future/);
    } finally {
      schedule.stop();
      store.close();
    }
  });

  it('a clock set back while running: the next backup still comes one interval later', () => {
    const data = dir();
    const folder = join(data, 'backups');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    const ahead = AT + 365 * 24 * HOUR;
    const time = fakeClock(ahead);
    const out = quiet();
    const schedule = scheduleBackups({
      store,
      folder,
      everyHours: 24,
      keep: 1,
      clock: time.clock,
      ...out,
    });
    try {
      time.fire();
      assert.deepEqual(readdirSync(folder), ['tab-bat-2027-12-08-0301.sqlite']);
      // The clock is set right a year back while the timer waits.
      time.set(AT + FIRST_AFTER_MS);
      time.fire();
      assert.deepEqual(readdirSync(folder).sort(), [
        'tab-bat-2026-12-09-0301.sqlite',
        'tab-bat-2027-12-08-0301.sqlite',
      ]);
      assert.equal(schedule.due, AT + FIRST_AFTER_MS + 48 * HOUR);
      assert.equal(time.waits.at(-1)!.ms, 24 * HOUR);
      assert.match(out.lines.at(-1)!, /^! Backup: 1 backup is named in the future/);
      // A timer late by an hour (a machine asleep) does not move the next one forward.
      const wait = time.waits.at(-1)!;
      time.set(AT + FIRST_AFTER_MS + 49 * HOUR - wait.ms);
      time.fire();
      assert.equal(schedule.due, AT + FIRST_AFTER_MS + 73 * HOUR);
    } finally {
      schedule.stop();
      store.close();
    }
  });

  it('a clock set back between failed tries moves the next try and the latest one back', () => {
    const data = dir();
    const folder = join(data, 'backups');
    writeFileSync(folder, 'in the way');
    const store = new Store(join(data, 'tab-bat.sqlite'));
    const time = fakeClock(AT);
    const schedule = scheduleBackups({
      store,
      folder,
      everyHours: 24,
      keep: 7,
      clock: time.clock,
      ...quiet(),
    });
    try {
      time.fire();
      // Failed at 03:01 (first), next try 04:01; the latest next try is 03:01 a day later.
      const first = AT + FIRST_AFTER_MS;
      assert.equal(schedule.due, first + HOUR);
      // The clock is set back six hours while the timer waits: the try is due at once, as
      // the hour has passed on the clock's old time, not on its new one.
      time.set(first + HOUR - 6 * HOUR);
      time.waits.at(-1)!.run();
      const second = first - 5 * HOUR;
      assert.equal(schedule.due, second + 2 * HOUR);
      // The latest next try moved back with the clock: 18 h after the first, 23 h after this
      // one, and not 29 h.
      const after: number[] = [];
      for (let i = 0; i < 3; i++) {
        time.fire();
        after.push((schedule.due - time.clock.now()) / HOUR);
      }
      assert.deepEqual(after, [4, 8, 9]);
      assert.equal(schedule.due, first + 18 * HOUR);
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
    // A process with a schedule never stopped ends by itself: its timer holds nothing.
    const script = [
      `import { scheduleBackups } from ${JSON.stringify(pathToFileURL(join(SERVER, 'src/backups.ts')).href)};`,
      `import { Store } from ${JSON.stringify(pathToFileURL(join(SERVER, 'src/store.ts')).href)};`,
      `const store = new Store(process.env.DATA);`,
      `scheduleBackups({ store, folder: process.env.FOLDER, everyHours: 1, keep: 1 });`,
    ].join('\n');
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, DATA: join(data, 'other.sqlite'), FOLDER: join(data, 'backups') },
      encoding: 'utf8',
      timeout: 15_000,
    });
    assert.equal(run.status, 0, run.stderr || 'still running at the timeout');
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

  it('the summary for stats: how many, all together, and each with its size', () => {
    const data = dir();
    const file = join(data, 'tab-bat.sqlite');
    const store = new Store(file);
    try {
      const folder = backupFolder(file);
      assert.deepEqual(backupSummary(folder), [`The server's backups (0 in ${folder}):`]);
      backUp(store, folder, 7, AT - HOUR);
      // A smaller one, as after an emptied database: its size shows beside the older one.
      writeFileSync(join(folder, backupName(AT)), 'x'.repeat(2048));
      const older = statSync(join(folder, backupName(AT - HOUR))).size;
      const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;
      assert.deepEqual(backupSummary(folder), [
        `The server's backups (2 in ${folder}, all ${kb(older + 2048)}, the newest first):`,
        '  tab-bat-2026-12-08-0300.sqlite  2.0 KB',
        `  tab-bat-2026-12-08-0200.sqlite  ${kb(older)}`,
      ]);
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
      store.put('backups/d1/one.part1-0123456789ab.json', '{}');
      store.put('backups/d2/two.json', '{}');
      backUp(store, backupFolder(file), 7, AT - HOUR);
      backUp(store, backupFolder(file), 7, AT);
      const run = stats();
      assert.equal(run.status, 0, run.stderr);
      assert.match(
        run.stdout,
        /Lists \(1\):\n {2}l1 .*\n\nDevices \(1\):\n {2}d1 .*\n\nThe devices' backups \(2 devices\):\n {2}d1 {2}1 backups in 2 files \(/,
      );
      // A device whose backups are one file each: no "in … files".
      assert.match(run.stdout, /\n {2}d2 {2}1 backups \(\d+\.\d KB\), last /);
      assert.match(
        run.stdout,
        /The server's backups \(2 in .*, all \d+\.\d KB, the newest first\):\n {2}tab-bat-2026-12-08-0300\.sqlite {2}\d+\.\d KB\n {2}tab-bat-2026-12-08-0200\.sqlite {2}\d+\.\d KB\n/,
      );
      // A backup folder that cannot be read: said in the last line, not an error.
      rmSync(backupFolder(file), { recursive: true });
      writeFileSync(backupFolder(file), 'in the way');
      const blocked = stats();
      assert.equal(blocked.status, 0, blocked.stderr);
      assert.match(blocked.stdout, /\nThe server's backups: cannot be read \(.+\)\n*$/);
    } finally {
      store.close();
    }
  });

  it('stop with the server, also when it cannot listen', async () => {
    const on = await start({});
    assert.equal(on.started.backups!.stopped, true);
    const taken = createServer();
    await new Promise<void>((done) => taken.listen(0, '127.0.0.1', done));
    const { error } = console;
    console.error = () => undefined;
    try {
      const read = readEnv({
        TAB_BAT_TOKEN: TOKEN,
        DATA: join(dir(), 'db.sqlite'),
        PORT: String((taken.address() as AddressInfo).port),
        HOST: '127.0.0.1',
      });
      assert.ok(read.ok);
      let started: ReturnType<typeof startServer>;
      const code = await new Promise<number>((done) => {
        started = startServer(read.env, done);
      });
      assert.equal(code, 1);
      assert.equal(started!.backups!.stopped, true);
    } finally {
      console.error = error;
      taken.close();
    }
  });
});
