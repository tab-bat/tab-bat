/**
 * Backups of the database that the server writes by itself, on a schedule, into a folder of
 * its own next to the data file (`backups/`, in the Docker image `/data/backups/`). Each is a
 * consistent copy made like `tab-bat-server backup` (`Store.backup`), named by its time in UTC:
 * `tab-bat-2026-12-08-0300.sqlite`. The newest ones are kept; older ones are deleted, and only
 * files with exactly that name in that folder: whatever else lies there stays. A backup named
 * later than now (the clock was ahead when it was written) is neither counted nor deleted, and
 * the schedule says so in the log: the order and the next time come from the backups that are
 * known to be older.
 *
 * A backup that fails is written to the log and tried again an hour later, then after two, four
 * and so on hours, but never later than the time it would have come without the failure (one
 * interval after the first failed try, then every interval); it never stops the server. A
 * backup that was written counts as written, whatever fails after it. The time is passed in
 * (`BackupClock`), so that the tests need not wait.
 */
import { chmodSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Store } from './store.ts';

const HOUR = 60 * 60 * 1000;
/** A backup's name: its time in UTC, to the minute. */
const NAME = /^tab-bat-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})\.sqlite$/;
/** A backup still being written, or one cut short (a stop, a full disk). */
const PARTIAL = /^tab-bat-\d{4}-\d{2}-\d{2}-\d{4}\.sqlite\.partial$/;
/**
 * The first backup comes this long after the start at the earliest, so that starting stays
 * quick and the devices' first rounds come first.
 */
export const FIRST_AFTER_MS = 60 * 1000;
/** The longest a timer waits before it looks again (timers end at about 24.8 days). */
const LONGEST_WAIT_MS = 24 * HOUR;

/**
 * How long to wait after `failures` backups in a row failed: an hour after the first, doubling
 * after each further one, at most one interval. A passing fault (a file held by another program)
 * costs an hour, not a whole interval; a full disk, which every try fills up to the last byte
 * before it fails, is not tried every hour for days.
 */
export function retryAfterMs(failures: number, everyMs: number): number {
  return Math.min(HOUR * 2 ** Math.max(0, failures - 1), everyMs);
}

/** The folder of the automatic backups, next to the data file. */
export function backupFolder(dataFile: string): string {
  return join(dirname(dataFile), 'backups');
}

/** The name of a backup made at a time: `tab-bat-2026-12-08-0300.sqlite` (UTC). */
export function backupName(at: number): string {
  const iso = new Date(at).toISOString(); // 2026-12-08T03:00:00.000Z
  return `tab-bat-${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}.sqlite`;
}

/** When a backup was made, by its name; undefined for any other name. */
export function backupTime(name: string): number | undefined {
  const match = NAME.exec(name);
  if (!match) return undefined;
  const [, year, month, day, hour, minute] = match.map(Number) as number[];
  const at = Date.UTC(year!, month! - 1, day, hour, minute);
  // 2026-02-31 would be March 3rd: not a name the server wrote.
  return backupName(at) === name ? at : undefined;
}

/** The server's backups among the names of a folder, the oldest first. */
export function ownBackups(names: string[]): string[] {
  return names.filter((name) => backupTime(name) !== undefined).sort();
}

/** The server's backups named later than `now` (the clock was ahead), the oldest first. */
export function futureBackups(names: string[], now: number): string[] {
  return ownBackups(names).filter((name) => backupTime(name)! > now);
}

/** The server's backups named `now` or earlier, the oldest first. */
function pastBackups(names: string[], now: number): string[] {
  return ownBackups(names).filter((name) => backupTime(name)! <= now);
}

/**
 * The backups to delete so that the newest `keep` named up to `now` remain. One named later
 * than `now` is not counted and not deleted: it is not known to be older. So a backup just
 * written (named `now`, to the minute) is always among those kept.
 */
export function toPrune(names: string[], keep: number, now: number): string[] {
  const past = pastBackups(names, now);
  return past.slice(0, Math.max(0, past.length - keep));
}

/**
 * When the next backup is due: at once without a backup, else one interval after the newest
 * named up to now. Backups named later than now (the clock was ahead) do not count, and
 * nothing waits longer than one interval from now.
 */
export function nextBackupAt(names: string[], now: number, everyMs: number): number {
  const newest = pastBackups(names, now).at(-1);
  if (newest === undefined) return now;
  const due = backupTime(newest)! + everyMs;
  return Math.min(Math.max(now, due), now + everyMs);
}

/** The names in a folder; none if it is not there (yet). */
function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export interface BackupDone {
  /** The new backup's name; undefined if one of the same minute was there already. */
  written?: string;
  bytes?: number;
  /** The older backups deleted. */
  pruned: string[];
  /** What could not be removed (an older backup, a leftover `.partial`), with the reason. */
  notRemoved: { name: string; reason: string }[];
  /** The server's backups named later than the backup's time (the clock was ahead). */
  future: string[];
  /** Why nothing was tidied after the backup (its size or the folder could not be read). */
  notTidied?: string;
}

/**
 * Writes a backup into the folder and deletes the oldest beyond `keep`. It is written under a
 * name of its own first and renamed when complete, so that a backup cut short is never taken
 * for one. Throws when the backup cannot be written; then nothing is deleted. Once it is
 * written, a file that cannot be removed afterwards is named in `notRemoved`, not thrown: the
 * backup is there. Only the server's user can read the folder and the backups (on systems with
 * such rights; a file system that refuses them still gets its backup): with encryption "none" a
 * backup holds everything.
 */
export function backUp(store: Store, folder: string, keep: number, at: number): BackupDone {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const name = backupName(at);
  const target = join(folder, name);
  const before = namesIn(folder);
  let written: string | undefined;
  let bytes: number | undefined;
  if (!before.includes(name)) {
    const partial = `${target}.partial`;
    // `VACUUM INTO` writes into a new file only.
    rmSync(partial, { force: true });
    try {
      store.backup(partial);
    } catch (error) {
      rmSync(partial, { force: true });
      throw error;
    }
    try {
      chmodSync(partial, 0o600);
    } catch {
      // ignore: a file system without such rights (FAT, exFAT, some shares) refuses it; the
      // backup is still written, as readable as the folder lets it be.
    }
    renameSync(partial, target);
    written = name;
  }
  const kept = written === undefined ? {} : { written };
  // From here the backup is there: what fails is said, not thrown.
  let names: string[];
  try {
    if (written !== undefined) bytes = statSync(target).size;
    names = namesIn(folder);
  } catch (cause) {
    return { ...kept, pruned: [], notRemoved: [], future: [], notTidied: message(cause) };
  }
  const notRemoved: BackupDone['notRemoved'] = [];
  const remove = (old: string) => {
    try {
      rmSync(join(folder, old), { force: true });
      return true;
    } catch (cause) {
      notRemoved.push({ name: old, reason: message(cause) });
      return false;
    }
  };
  for (const leftover of names.filter((n) => PARTIAL.test(n))) remove(leftover);
  const pruned = toPrune(names, keep, at).filter(remove);
  const future = futureBackups(names, at);
  return { ...kept, ...(bytes === undefined ? {} : { bytes }), pruned, notRemoved, future };
}

/** The server's backups in a folder, the newest first, for the overview (`stats`). */
export function listBackups(folder: string): { name: string; bytes: number; at: number }[] {
  return ownBackups(namesIn(folder))
    .reverse()
    .flatMap((name) => {
      // Pruned by the running server between the listing and here: gone, not an error.
      const stat = statSync(join(folder, name), { throwIfNoEntry: false });
      return stat ? [{ name, bytes: stat.size, at: backupTime(name)! }] : [];
    });
}

/**
 * The lines `stats` prints about the server's backups in a folder: how many and their size
 * together, then each with its size, the newest first, so that a sudden drop (an emptied
 * database being backed up) shows before the good ones rotate out. A folder that cannot be
 * read is said in the line, as the last part of `stats`.
 */
export function backupSummary(folder: string): string[] {
  let own: ReturnType<typeof listBackups>;
  try {
    own = listBackups(folder);
  } catch (cause) {
    return [`The server's backups: cannot be read (${message(cause)})`];
  }
  if (own.length === 0) return [`The server's backups (0 in ${folder}):`];
  const total = own.reduce((all, b) => all + b.bytes, 0);
  return [
    `The server's backups (${own.length} in ${folder}, all ${kb(total)}, the newest first):`,
    ...own.map((b) => `  ${b.name}  ${kb(b.bytes)}`),
  ];
}

/** The time and a timer, passed in so that the tests need not wait. */
export interface BackupClock {
  now(): number;
  /** Runs `run` after `ms`; the function returned cancels it. */
  wait(ms: number, run: () => void): () => void;
}

const realClock: BackupClock = {
  now: () => Date.now(),
  wait(ms, run) {
    // The server keeps the process running; a pending backup must not.
    const timer = setTimeout(run, ms).unref();
    return () => clearTimeout(timer);
  },
};

export interface BackupSchedule {
  /** When the next backup is due. */
  readonly due: number;
  /** Whether `stop` was called. */
  readonly stopped: boolean;
  /** No more backups; one running ends first (it runs at once, without waiting). */
  stop(): void;
}

/** Writes a backup every `everyHours` and keeps the newest `keep`, until stopped. */
export function scheduleBackups(options: {
  store: Store;
  folder: string;
  everyHours: number;
  keep: number;
  clock?: BackupClock;
  log?: (line: string) => void;
  error?: (line: string) => void;
}): BackupSchedule {
  const { store, folder, keep } = options;
  const clock = options.clock ?? realClock;
  const log = options.log ?? console.log;
  const error = options.error ?? console.error;
  const everyMs = options.everyHours * HOUR;
  const start = clock.now();
  let names: string[] = [];
  try {
    names = namesIn(folder);
  } catch (cause) {
    error(`Backup: cannot read ${folder}: ${message(cause)}`);
  }
  let due = Math.max(nextBackupAt(names, start, everyMs), start + FIRST_AFTER_MS);
  let cancel: (() => void) | undefined;
  let stopped = false;
  // Backups that failed in a row, for the wait before the next try.
  let failures = 0;
  // After a failure: when the next backup would have come without it, the latest next try.
  let regular: number | undefined;
  // The future names already said, so that the log names them once, not at every backup.
  const saidFuture = new Set<string>();
  const sayFuture = (future: string[]) => {
    if (future.every((name) => saidFuture.has(name))) return;
    for (const name of future) saidFuture.add(name);
    const count = future.length === 1 ? '1 backup is' : `${future.length} backups are`;
    error(
      `Backup: ${count} named in the future (the clock was ahead?), ${future[0]} to ` +
        `${future.at(-1)}. Until that time they are not counted among the ${keep} kept and ` +
        `not removed; remove them from ${folder} if they are not wanted.`,
    );
  };
  sayFuture(futureBackups(names, start));
  const say = (done: BackupDone) => {
    const removed = done.pruned.length > 0 ? `, ${done.pruned.length} older removed` : '';
    if (done.written) {
      const size = done.bytes === undefined ? '' : ` (${kb(done.bytes)})`;
      log(`Backup: ${join(folder, done.written)}${size}${removed}`);
    } else if (removed) {
      log(`Backup: ${done.pruned.length} older removed`);
    }
    for (const { name, reason } of done.notRemoved) {
      error(`Backup: could not remove ${join(folder, name)}: ${reason}`);
    }
    if (done.notTidied !== undefined) {
      const lead = done.written ? 'Backup: written, but older ones' : 'Backup: older ones';
      error(`${lead} not looked at: ${done.notTidied}`);
    }
    sayFuture(done.future);
  };

  // What the clock should say when the timer runs.
  let expected = start;
  const plan = () => {
    if (stopped) return;
    const now = clock.now();
    const wait = Math.min(Math.max(0, due - now), LONGEST_WAIT_MS);
    expected = now + wait;
    cancel = clock.wait(wait, tick);
  };
  const tick = () => {
    if (stopped) return;
    const at = clock.now();
    // The clock went back while the timer ran: the next backup moves back with it, so that it
    // still comes one interval after the last one, not when the clock reaches its old time.
    if (at < expected) {
      due -= expected - at;
      if (regular !== undefined) regular -= expected - at;
    }
    if (at >= due) {
      let done: BackupDone | undefined;
      try {
        done = backUp(store, folder, keep, at);
      } catch (cause) {
        // Tried again sooner than the next time; the server goes on.
        failures += 1;
        // The time the backup would have come without the failures: never tried later.
        if (regular === undefined || regular <= at) regular = at + everyMs;
        due = Math.min(at + retryAfterMs(failures, everyMs), regular);
        const hours = Math.round((due - at) / (HOUR / 10)) / 10;
        error(`Backup failed, next try in ${hours} h: ${message(cause)}`);
      }
      if (done) {
        // Written: whatever goes wrong in saying so does not make it a failure.
        failures = 0;
        regular = undefined;
        due = at + everyMs;
        try {
          say(done);
        } catch (cause) {
          error(`Backup written, but not all of it said: ${message(cause)}`);
        }
      }
    }
    plan();
  };
  plan();
  return {
    get due() {
      return due;
    },
    get stopped() {
      return stopped;
    },
    stop() {
      stopped = true;
      cancel?.();
    },
  };
}

function kb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
