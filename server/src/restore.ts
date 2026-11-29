/**
 * Putting a backup back in the place of the data file, while the server is stopped.
 *
 * Copying the backup over the file by hand goes wrong after a hard stop: the `-wal` file of
 * the old database is still there, and SQLite applies it to whatever file has the name. The
 * restored file is then reported as broken, or its content is the old one again. So:
 *
 * 1. the copy is made and checked under another name, with a database id of its own (every
 *    restore is a new database to the devices, also the second from the same backup: by the
 *    id they know that positions start again);
 * 2. the file in place and its `-wal` are moved aside, not deleted: they hold what was written
 *    after the backup, and whoever runs the server decides when they go;
 * 3. the copy gets the name. Stopped in between, running the command again finishes it.
 */
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, openSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** The backup cannot be put back; the message says why and what to do. */
export class RestoreError extends Error {}

export interface Restored {
  /** The restored database's new id. */
  id: string;
  /** Where the file that was in place went (its `-wal` next to it), if there was one. */
  kept?: string;
}

/** SQLite's "database is locked", also with a detail in the higher bits. */
const SQLITE_BUSY = 5;

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Whether another process (the server) has the database open: a connection in WAL mode holds
 * a shared lock on the file for as long as it is open, so the exclusive lock is refused. A
 * file too damaged to be opened says nothing either way; such a file no server has started on.
 *
 * Asking takes a connection that may write (one that only reads is let in next to the
 * server). On a file nobody has open it does what every opening does: what is in the `-wal`
 * is written into its database, the content stays the same.
 */
export function inUse(file: string): boolean {
  if (!existsSync(file)) return false;
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file);
    db.exec('PRAGMA busy_timeout = 0; PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; ROLLBACK');
    return false;
  } catch (error) {
    const code = (error as { errcode?: unknown }).errcode;
    return typeof code === 'number' && (code & 0xff) === SQLITE_BUSY;
  } finally {
    db?.close();
  }
}

/** A name next to the data file that is free, for the file moved aside. */
function asideName(file: string, now: Date): string {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  let name = `${file}.replaced-${stamp}`;
  for (let n = 2; existsSync(name) || existsSync(`${name}-wal`); n++) {
    name = `${file}.replaced-${stamp}-${n}`;
  }
  return name;
}

/**
 * A checked copy of the backup under `target`, with a new id. Read through SQLite (`VACUUM
 * INTO`), not copied as a file: that takes in a `-wal` next to a backup that is a plain copy
 * of the data folder, reads every row (a damaged backup fails here, before anything is
 * moved), and leaves the backup's content as it is.
 */
function copyChecked(backup: string, target: string): string {
  rmSync(target, { force: true });
  let source: DatabaseSync | undefined;
  try {
    source = new DatabaseSync(backup, { readOnly: true });
    const tables = source
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => row.name);
    if (!tables.includes('blobs') || !tables.includes('events')) {
      throw new RestoreError(`${backup} is a database, but not one of a Tab-Bat server.`);
    }
    source.prepare('VACUUM INTO ?').run(target);
  } catch (error) {
    rmSync(target, { force: true });
    if (error instanceof RestoreError) throw error;
    throw new RestoreError(
      `${backup} cannot be read as a database (${reason(error)}). Nothing was changed.`,
    );
  } finally {
    source?.close();
  }
  const id = randomUUID();
  const copy = new DatabaseSync(target);
  try {
    const check = copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (check.integrity_check !== 'ok') {
      throw new RestoreError(
        `${backup} is damaged (${check.integrity_check}). Nothing was changed.`,
      );
    }
    copy.exec('CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
    copy
      .prepare(
        "INSERT INTO meta (name, value) VALUES ('id', ?) " +
          'ON CONFLICT (name) DO UPDATE SET value = excluded.value',
      )
      .run(id);
  } catch (error) {
    copy.close();
    rmSync(target, { force: true });
    throw error;
  }
  copy.close();
  // On the disk before it gets the name: after a power cut the data file is whole or not there.
  const fd = openSync(target, 'r+');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return id;
}

/**
 * Puts `backup` in the place of the data file `file`. Refuses while a server has the file
 * open. The backup stays as it is and can be restored again.
 */
export function restore(file: string, backup: string, now = new Date()): Restored {
  if (!existsSync(backup)) throw new RestoreError(`No file ${backup}.`);
  if (resolve(backup) === resolve(file)) {
    throw new RestoreError(`${backup} is the data file itself. Name the backup.`);
  }
  const copy = `${file}.restoring`;
  // The backup is read and checked before the data file is touched in any way.
  const id = copyChecked(backup, copy);
  if (inUse(file)) {
    rmSync(copy, { force: true });
    throw new RestoreError(
      `${file} is in use: stop the server first, then restore. Nothing was changed.`,
    );
  }
  let kept: string | undefined;
  try {
    // The `-wal` goes with its own database, never to the restored one. The `-shm` is only an
    // index of the `-wal`, made anew when needed.
    const wal = existsSync(`${file}-wal`);
    if (existsSync(file) || wal) kept = asideName(file, now);
    if (kept && existsSync(file)) renameSync(file, kept);
    if (kept && wal) renameSync(`${file}-wal`, `${kept}-wal`);
    rmSync(`${file}-shm`, { force: true });
    renameSync(copy, file);
  } catch (error) {
    // A file that cannot be moved is held by somebody (on Windows, a running server).
    throw new RestoreError(
      `${file} could not be replaced (${reason(error)}). Stop the server and run the command ` +
        `again${kept ? `; the file that was in place is now ${kept}` : ''}.`,
    );
  }
  return { id, ...(kept ? { kept } : {}) };
}

/** The restore as the command line reports it: what to print, and whether it went well. */
export function restoreReport(
  file: string,
  backup: string,
  now = new Date(),
): { ok: boolean; lines: string[] } {
  try {
    const done = restore(file, backup, now);
    return {
      ok: true,
      lines: [
        `Restored: ${backup} to ${file}.`,
        ...(done.kept
          ? [`The data that was in place is kept as ${done.kept}; delete it when it is not needed.`]
          : []),
        'Start the server now. The devices send what they have that the backup lacks.',
      ],
    };
  } catch (error) {
    if (!(error instanceof RestoreError)) throw error;
    return { ok: false, lines: [error.message] };
  }
}
