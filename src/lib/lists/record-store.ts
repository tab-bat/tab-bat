/**
 * What this device keeps of each list's sync, in a database of its own: the state of
 * the events, what was last agreed, how far each place was read, packs not sent everywhere.
 * With it, a list comes back after a restart without reading everything again, and nothing
 * written while offline is lost.
 *
 * A round works on a list's record in memory and stores it between its steps. There is no
 * way to write a record back whole: a record is changed by an edit of the record as it is at
 * that moment (`edit`), and forgotten in one place for every copy (`forget`). So a record
 * forgotten while a round awaited (the list left this device) does not come back from the
 * round's copy, in memory or in the database.
 */
import { openDB, type IDBPDatabase } from 'idb';
import type { ListId } from '../tree/types';
import type { ListRecord } from './replica';

const DB = 'tab-bat-lists';
const STORE = 'records';

/** The database of the records, without the copies in memory. */
export interface RecordDb {
  load(listId: ListId): Promise<ListRecord | undefined>;
  save(record: ListRecord): Promise<void>;
  forget(listId: ListId): Promise<void>;
  ids(): Promise<ListId[]>;
}

/** A change of a record as it is now (`undefined`: none, or forgotten); `undefined` writes nothing. */
export type RecordChange = (now: ListRecord | undefined) => ListRecord | undefined;

export interface RecordStore {
  /** A list's record as it is: the copy in memory, else the stored one. */
  load(listId: ListId): Promise<ListRecord | undefined>;
  /**
   * The record a round works on: the copy in memory, else the stored one, else `make`'s.
   * Held in memory from then on, unless the record was forgotten while it was read or made:
   * then the round gets it to work on, but it is held nowhere, and its edits write nothing.
   */
  take(listId: ListId, make: () => Promise<ListRecord>): Promise<ListRecord>;
  /**
   * Changes a record as it is at that moment, in memory and in the database, one edit after
   * the other. Gives the record as it is afterwards.
   */
  edit(listId: ListId, change: RecordChange): Promise<ListRecord | undefined>;
  /** Lets go of the copy in memory only: the next round takes the record again as stored. */
  drop(listId: ListId): void;
  /** Forgets a list's record everywhere: in memory at once, and in the database. */
  forget(listId: ListId): Promise<void>;
  /** The lists with a record in the database. */
  ids(): Promise<ListId[]>;
}

const opened = new Map<string, Promise<IDBPDatabase>>();
function db(name: string): Promise<IDBPDatabase> {
  let database = opened.get(name);
  if (!database) {
    database = openDB(name, 1, {
      upgrade(database) {
        database.createObjectStore(STORE);
      },
    });
    opened.set(name, database);
  }
  return database;
}

/** The database of the records per namespace: several devices in one test each have theirs. */
export function recordDb(namespace = ''): RecordDb {
  const name = namespace ? `${DB}-${namespace}` : DB;
  return {
    load: async (listId) => (await (await db(name)).get(STORE, listId)) as ListRecord | undefined,
    save: async (record) => {
      await (await db(name)).put(STORE, record, record.listId);
    },
    forget: async (listId) => {
      await (await db(name)).delete(STORE, listId);
    },
    ids: async () => (await (await db(name)).getAllKeys(STORE)) as ListId[],
  };
}

/**
 * The records with their copies in memory, over a database. Each call has its own memory:
 * a background started anew (or a test's new device) begins with none.
 */
export function keptRecords(database: RecordDb): RecordStore {
  const memory = new Map<ListId, ListRecord>();
  /** How often each record was forgotten: a take that spans a forget holds nothing. */
  const forgotten = new Map<ListId, number>();
  /** The writes to the database, one after the other: an edit never meets a half-done one. */
  let writes: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const step = writes.then(work);
    // ignore: A failed write fails its caller, not the next one.
    writes = step.catch(() => undefined);
    return step;
  };
  return {
    load: async (listId) => memory.get(listId) ?? (await database.load(listId)),
    take: async (listId, make) => {
      const held = memory.get(listId);
      if (held) return held;
      const times = forgotten.get(listId) ?? 0;
      const found = (await database.load(listId)) ?? (await make());
      const now = memory.get(listId);
      if (now) return now;
      if ((forgotten.get(listId) ?? 0) === times) memory.set(listId, found);
      return found;
    },
    edit: (listId, change) =>
      inTurn(async () => {
        const now = memory.get(listId) ?? (await database.load(listId));
        const next = change(now);
        if (next === undefined) return now;
        memory.set(listId, next);
        await database.save(next);
        return next;
      }),
    drop: (listId) => {
      memory.delete(listId);
    },
    forget: (listId) => {
      memory.delete(listId);
      forgotten.set(listId, (forgotten.get(listId) ?? 0) + 1);
      return inTurn(() => database.forget(listId));
    },
    ids: () => database.ids(),
  };
}

/** This device's records, with copies in memory of their own. */
export function recordStore(namespace = ''): RecordStore {
  return keptRecords(recordDb(namespace));
}
