/**
 * Backups of the database that the server writes by itself, on a schedule, into a folder of
 * its own next to the data file (`backups/`, in the Docker image `/data/backups/`). Each is a
 * consistent copy made like `tab-bat-server backup` (`Store.backup`), named by its time in UTC:
 * `tab-bat-2026-12-08-0300.sqlite`. The newest ones are kept; older ones are deleted, and only
 * files with exactly that name in that folder: whatever else lies there stays.
 *
 * A backup that fails is written to the log and tried again at the next time; it never stops
 * the server. The time is passed in (`BackupClock`), so that the tests need not wait.
 */
import { mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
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

/** The backups to delete so that the newest `keep` remain. */
export function toPrune(names: string[], keep: number): string[] {
  const own = ownBackups(names);
  return own.slice(0, Math.max(0, own.length - keep));
}

/**
 * When the next backup is due: at once without a backup, else one interval after the newest.
 * A newest one in the future (the clock went back) waits one interval from now, not longer.
 */
export function nextBackupAt(names: string[], now: number, everyMs: number): number {
  const newest = ownBackups(names).at(-1);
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
}

/**
 * Writes a backup into the folder and deletes the oldest beyond `keep`. It is written under a
 * name of its own first and renamed when complete, so that a backup cut short is never taken
 * for one. Throws when the backup cannot be written; then nothing is deleted.
 */
export function backUp(store: Store, folder: string, keep: number, at: number): BackupDone {
  mkdirSync(folder, { recursive: true });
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
    renameSync(partial, target);
    written = name;
    bytes = statSync(target).size;
  }
  const names = namesIn(folder);
  for (const leftover of names.filter((n) => PARTIAL.test(n))) {
    rmSync(join(folder, leftover), { force: true });
  }
  const pruned = toPrune(names, keep);
  for (const old of pruned) rmSync(join(folder, old), { force: true });
  return { ...(written === undefined ? {} : { written, bytes }), pruned };
}

/** The server's backups in a folder, the newest first, for the overview (`stats`). */
export function listBackups(folder: string): { name: string; bytes: number; at: number }[] {
  return ownBackups(namesIn(folder))
    .reverse()
    .map((name) => ({ name, bytes: statSync(join(folder, name)).size, at: backupTime(name)! }));
}

/** The lines `stats` prints about the server's backups in a folder: how many, the newest. */
export function backupSummary(folder: string): string[] {
  const own = listBackups(folder);
  const lines = [`The server's backups (${own.length} in ${folder}):`];
  if (own[0]) {
    const total = own.reduce((all, b) => all + b.bytes, 0);
    lines.push(`  newest ${own[0].name} (${kb(own[0].bytes)}), all ${kb(total)}`);
  }
  return lines;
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

  const plan = () => {
    if (stopped) return;
    const wait = Math.min(Math.max(0, due - clock.now()), LONGEST_WAIT_MS);
    cancel = clock.wait(wait, tick);
  };
  const tick = () => {
    if (stopped) return;
    const at = clock.now();
    if (at >= due) {
      try {
        const done = backUp(store, folder, keep, at);
        const removed = done.pruned.length > 0 ? `, ${done.pruned.length} older removed` : '';
        if (done.written) {
          log(`Backup: ${join(folder, done.written)} (${kb(done.bytes!)})${removed}`);
        } else if (removed) {
          log(`Backup: ${done.pruned.length} older removed`);
        }
      } catch (cause) {
        // The next time tries again; the server goes on.
        error(`Backup failed, next try in ${options.everyHours} h: ${message(cause)}`);
      }
      due = at + everyMs;
    }
    plan();
  };
  plan();
  return {
    get due() {
      return due;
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
