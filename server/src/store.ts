/**
 * What the Tab-Bat server keeps, in one SQLite file. With a key set in Tab-Bat,
 * events and files arrive encrypted by the installations; without one they are stored as
 * they come, titles and addresses readable.
 *
 * - blobs: small files by path (list descriptions, key checks, requests to join, snapshots)
 * - events: the changes of the lists, in the order they arrived (`pos`); each installation
 *   numbers its own (`seq`), so that sending twice stores once
 * - meta: the database's own id, made with it; positions count from the start in a new one
 *
 * A list is a "room" in the protocol and in the table (`room`): the name of the column and
 * of the server's paths stays, so that existing data files and installations keep working.
 */
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/** The highest number of an event a member may use; beyond it is a broken client. */
export const MAX_SEQ = 2 ** 31;

/** The data file cannot be opened: broken, or not a Tab-Bat database. */
export class StoreError extends Error {}

/** A member's number is already there with other content (see `Store.addEvents`). */
export class NumberTaken extends Error {
  readonly seq: number;
  constructor(seq: number) {
    super('taken');
    this.seq = seq;
  }
}

export interface Entry {
  name: string;
  folder: boolean;
  modified?: number;
  etag?: string;
}

export interface StoredEvent {
  pos: number;
  member: string;
  seq: number;
  data: string;
}

export class Store {
  private readonly db: DatabaseSync;
  /**
   * This database's id, random, made with it. Positions (`pos`) count from the start in a new
   * or restored one; by a changed id an installation knows to read from the start again.
   */
  readonly id: string;

  constructor(file: string) {
    try {
      this.db = new DatabaseSync(file);
      this.id = this.setUp();
    } catch (error) {
      throw new StoreError(
        `The file ${file} cannot be opened as a database ` +
          `(${error instanceof Error ? error.message : String(error)}). ` +
          'If it is damaged, stop the server and put the last backup in its place with ' +
          '`tab-bat-server restore <backup>` (see README, "Backing up"); copying the backup ' +
          'over the file by hand leaves the old `-wal` file next to it.',
      );
    }
  }

  private setUp(): string {
    // FULL: an event the server confirmed is on the disk, also after a power cut.
    // busy_timeout: the command line and the server may write at the same time.
    // case_sensitive_like: folders are found by `LIKE 'folder/%'`, which otherwise ignores the
    // case of ASCII letters, and `lists/ABC` would delete or move `lists/abc` as well.
    this.db.exec(`
      PRAGMA case_sensitive_like = ON;
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS blobs (
        path TEXT PRIMARY KEY,
        data TEXT NOT NULL,
        modified INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        pos INTEGER PRIMARY KEY AUTOINCREMENT,
        room TEXT NOT NULL,
        member TEXT NOT NULL,
        seq INTEGER NOT NULL,
        data TEXT NOT NULL,
        created INTEGER NOT NULL,
        UNIQUE (room, member, seq)
      );
      CREATE INDEX IF NOT EXISTS events_room ON events (room, pos);
      CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    this.db
      .prepare("INSERT INTO meta (name, value) VALUES ('id', ?) ON CONFLICT (name) DO NOTHING")
      .run(randomUUID());
    const row = this.db.prepare("SELECT value FROM meta WHERE name = 'id'").get() as {
      value: string;
    };
    return row.value;
  }

  /** Runs `work` as one transaction: all of it is stored, or nothing. */
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }

  /**
   * How much of the data file is in use, roughly (for the optional limit, MAX_DATA_MB). Pages
   * freed by deleting stay in the file until it is compacted; they are not counted, so that
   * deleting makes room again at once instead of the limit refusing every write for good.
   */
  size(): number {
    const pages = this.db.prepare('PRAGMA page_count').get() as { page_count: number };
    const free = this.db.prepare('PRAGMA freelist_count').get() as { freelist_count: number };
    const size = this.db.prepare('PRAGMA page_size').get() as { page_size: number };
    return (pages.page_count - free.freelist_count) * size.page_size;
  }

  /** Whether there is a file at a path, or a folder (files below it). */
  exists(path: string): boolean {
    return (
      this.db
        .prepare('SELECT 1 FROM blobs WHERE path = ? OR path LIKE ? ESCAPE ? LIMIT 1')
        .get(path, `${escapeLike(path)}/%`, '\\') !== undefined
    );
  }

  // --- Files ------------------------------------------------------------------------------

  get(path: string): { data: string; modified: number } | undefined {
    return this.db.prepare('SELECT data, modified FROM blobs WHERE path = ?').get(path) as
      { data: string; modified: number } | undefined;
  }

  put(path: string, data: string): void {
    this.db
      .prepare(
        'INSERT INTO blobs (path, data, modified) VALUES (?, ?, ?) ' +
          'ON CONFLICT (path) DO UPDATE SET data = excluded.data, modified = excluded.modified',
      )
      .run(path, data, Date.now());
  }

  /** Removes one file, and nothing below a folder of the same name. */
  deleteFile(path: string): void {
    this.db.prepare('DELETE FROM blobs WHERE path = ?').run(path);
  }

  /** Removes a file, or a folder with everything in it. */
  delete(path: string): void {
    this.db
      .prepare('DELETE FROM blobs WHERE path = ? OR path LIKE ? ESCAPE ?')
      .run(path, `${escapeLike(path)}/%`, '\\');
  }

  /** The files and folders right inside a folder (folders are made of the paths below). */
  list(folder: string): Entry[] {
    const prefix = folder ? `${folder}/` : '';
    const rows = this.db
      .prepare('SELECT path, modified FROM blobs WHERE path LIKE ? ESCAPE ?')
      .all(`${escapeLike(prefix)}%`, '\\') as { path: string; modified: number }[];
    const entries = new Map<string, Entry>();
    for (const { path, modified } of rows) {
      const rest = path.slice(prefix.length);
      const [name, ...below] = rest.split('/');
      if (!name) continue;
      if (below.length > 0) {
        const known = entries.get(name);
        entries.set(name, {
          name,
          folder: true,
          modified: Math.max(known?.modified ?? 0, modified),
        });
      } else {
        entries.set(name, { name, folder: false, modified, etag: `${modified}-${rest.length}` });
      }
    }
    return [...entries.values()];
  }

  /** Moves a folder to a path that is free. */
  move(from: string, to: string): void {
    // The rest is cut in SQL: SQLite counts characters, JavaScript's `length` UTF-16 units,
    // which differ for characters outside the BMP (an emoji in a folder's name).
    this.db
      .prepare(
        'UPDATE blobs SET path = ? || substr(path, length(?) + 1) ' +
          'WHERE path = ? OR path LIKE ? ESCAPE ?',
      )
      .run(to, from, from, `${escapeLike(from)}/%`, '\\');
  }

  // --- Events -----------------------------------------------------------------------------

  /**
   * Stores events; ones already there with the same content (same member and number, sent
   * again) are left as they are. A number already there with other content is taken: then
   * nothing of the batch is stored (`NumberTaken`), so that the sender sends again under new
   * numbers instead of losing what it sent. Anything else wrong is an error.
   */
  addEvents(room: string, member: string, batch: { seq: number; data: string }[]): number {
    const insert = this.db.prepare(
      'INSERT INTO events (room, member, seq, data, created) VALUES (?, ?, ?, ?, ?) ' +
        'ON CONFLICT (room, member, seq) DO NOTHING',
    );
    const stored = this.db.prepare(
      'SELECT data FROM events WHERE room = ? AND member = ? AND seq = ?',
    );
    this.transaction(() => {
      for (const { seq, data } of batch) {
        if (Number(insert.run(room, member, seq, data, Date.now()).changes) > 0) continue;
        const there = stored.get(room, member, seq) as { data: string } | undefined;
        if (there && there.data !== data) throw new NumberTaken(seq);
      }
    });
    return this.lastPos(room);
  }

  /**
   * A page of a room's events after a position: at most `limit` of them, and no more once
   * their data reach `maxChars` (the first always comes, however large). Read row by row, so
   * that a room of large events is never in memory at once.
   */
  events(room: string, after: number, limit: number, maxChars = Infinity): StoredEvent[] {
    const rows = this.db
      .prepare(
        'SELECT pos, member, seq, data FROM events WHERE room = ? AND pos > ? ' +
          // Numbers no client uses (taken by an older server) would break the reading.
          'AND seq BETWEEN 1 AND ? ORDER BY pos LIMIT ?',
      )
      .iterate(room, after, MAX_SEQ, limit) as unknown as Iterable<StoredEvent>;
    const page: StoredEvent[] = [];
    let chars = 0;
    for (const row of rows) {
      if (page.length > 0 && chars + row.data.length > maxChars) break;
      chars += row.data.length;
      page.push(row);
    }
    return page;
  }

  lastPos(room: string): number {
    const row = this.db.prepare('SELECT max(pos) AS pos FROM events WHERE room = ?').get(room) as {
      pos: number | null;
    };
    return row.pos ?? 0;
  }

  /**
   * A list (room) with everything in it: its events and its files, and its lists' snapshots (made
   * with the old key).
   */
  deleteRoom(room: string): void {
    // At once: stopped halfway, snapshots would be left without the events they cover.
    this.transaction(() => {
      this.db.prepare('DELETE FROM events WHERE room = ?').run(room);
      this.delete(`rooms/${room}`);
      this.delete(`lists/${room}/snapshots`);
    });
  }

  // --- Looking after it -----------------------------------------------------------

  /** Files below a folder (or all), with their size in bytes, for the overview. */
  files(prefix = ''): { path: string; size: number; modified: number }[] {
    return this.db
      .prepare(
        'SELECT path, length(CAST(data AS BLOB)) AS size, modified FROM blobs WHERE path LIKE ? ESCAPE ? ORDER BY path',
      )
      .all(`${escapeLike(prefix)}%`, '\\') as { path: string; size: number; modified: number }[];
  }

  /** Per room (a list since 0.35): how many events, how big in bytes, the last one. */
  eventRooms(): { room: string; count: number; size: number; last: number }[] {
    return this.db
      .prepare(
        'SELECT room, count(*) AS count, sum(length(CAST(data AS BLOB))) AS size, max(created) AS last FROM events GROUP BY room ORDER BY room',
      )
      .all() as { room: string; count: number; size: number; last: number }[];
  }

  /**
   * Events covered by the snapshots of all devices: per member up to a number, but
   * never a member's newest one (by it, a device sees what the server still has of it).
   */
  pruneEvents(room: string, upTo: Record<string, number>): number {
    const remove = this.db.prepare(
      'DELETE FROM events WHERE room = ? AND member = ? AND seq <= ? AND seq < ' +
        '(SELECT max(seq) FROM events WHERE room = ? AND member = ?)',
    );
    let removed = 0;
    for (const [member, seq] of Object.entries(upTo)) {
      if (!Number.isSafeInteger(seq)) continue;
      removed += Number(remove.run(room, member, seq, room, member).changes);
    }
    return removed;
  }

  /** Only the events of a room, its files stay. */
  deleteEvents(room: string): number {
    return Number(this.db.prepare('DELETE FROM events WHERE room = ?').run(room).changes);
  }

  /**
   * A copy of the database in a new file, consistent while the server writes (`VACUUM INTO`):
   * copying the file alone would miss what is still in its `-wal` file. The copy gets an id of
   * its own: put back in place, its positions are behind what the devices have read, and by
   * the new id they know to read from the start. Putting it back (`restore.ts`) gives it yet
   * another, so that the same backup restored twice is two databases as well.
   */
  backup(file: string): void {
    this.db.prepare('VACUUM INTO ?').run(file);
    const copy = new DatabaseSync(file);
    try {
      copy.prepare("UPDATE meta SET value = ? WHERE name = 'id'").run(randomUUID());
    } finally {
      copy.close();
    }
  }

  /** Gives the space of deleted data back to the disk. */
  compact(): void {
    this.db.exec('VACUUM');
  }

  /** The highest number a member stored in a room, to go on from after a reinstall. */
  lastSeq(room: string, member: string): number {
    const row = this.db
      .prepare(
        'SELECT max(seq) AS seq FROM events WHERE room = ? AND member = ? AND seq BETWEEN 1 AND ?',
      )
      .get(room, member, MAX_SEQ) as { seq: number | null };
    return row.seq ?? 0;
  }
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}
