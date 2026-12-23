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
 *
 * An edit that leaves a record as it was last stored writes nothing: a round with nothing to
 * do stores nothing. Whether it changed is told without comparing its entries (see
 * `signature`), so that the check costs next to nothing also for a list of thousands.
 */
import { openDB, type IDBPDatabase } from 'idb';
import type { ListId } from '../tree/types';
import { changesInPlace, type ListRecord } from './replica';

const DB = 'tab-bat-lists';
const STORE = 'records';
/**
 * Per list, the number of the last agreement in its record, written with the record: read at
 * every browser start, where reading the whole record of a large list takes too long.
 */
const AGREED = 'agreed';

/** The database of the records, without the copies in memory. */
export interface RecordDb {
  load(listId: ListId): Promise<ListRecord | undefined>;
  save(record: ListRecord): Promise<void>;
  forget(listId: ListId): Promise<void>;
  ids(): Promise<ListId[]>;
  /** The number of the last agreement in the stored record (`ListRecord.agreed`), on its own. */
  agreed(listId: ListId): Promise<number | undefined>;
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
  /** The number of the last agreement in the stored record (`ListRecord.agreed`), on its own. */
  agreed(listId: ListId): Promise<number | undefined>;
}

/**
 * What tells whether a record changed since it was stored. Its `state` and `known` (every
 * entry: megabytes for a large list) by their `Map` and how often they changed in place;
 * its packs (sealed, never changed once made) by the objects; the rest, small (numbers,
 * cursors, held events), by its text.
 */
interface Signature {
  state: ListRecord['state'];
  known: ListRecord['known'];
  inPlace: number;
  packs: readonly ListRecord['packs'][number][];
  rest: string;
}

function signature(record: ListRecord): Signature {
  const { state, known, packs, ...rest } = record;
  return {
    state,
    known,
    inPlace: changesInPlace(record),
    packs: [...packs],
    rest: JSON.stringify(rest),
  };
}

function sameSignature(a: Signature, b: Signature): boolean {
  return (
    a.state === b.state &&
    a.known === b.known &&
    a.inPlace === b.inPlace &&
    a.rest === b.rest &&
    a.packs.length === b.packs.length &&
    a.packs.every((pack, i) => pack === b.packs[i])
  );
}

/**
 * For tests: called instead of writing when an edit leaves a record as it was stored, with
 * the database, to check that the stored record really is the same.
 */
let unchangedCheck: ((record: ListRecord, database: RecordDb) => Promise<void>) | undefined;

/** Sets the check for edits that write nothing (tests only). */
export function checkUnchanged(
  check: ((record: ListRecord, database: RecordDb) => Promise<void>) | undefined,
): void {
  unchangedCheck = check;
}

const opened = new Map<string, Promise<IDBPDatabase>>();
function db(name: string): Promise<IDBPDatabase> {
  let database = opened.get(name);
  if (!database) {
    const gone = () => opened.delete(name);
    database = openDB(name, 2, {
      upgrade(database, oldVersion) {
        if (oldVersion < 1) database.createObjectStore(STORE);
        if (oldVersion < 2) database.createObjectStore(AGREED);
      },
      // Another version wants to change it: this connection gives way, the next use opens anew.
      blocking(_current, _blocked, event) {
        gone();
        (event.target as IDBDatabase).close();
      },
      terminated: gone,
    });
    opened.set(name, database);
    // Not opened this time: the next use tries again, not only the next start.
    database.catch(gone);
  }
  return database;
}

/** The database of the records per namespace: several devices in one test each have theirs. */
export function recordDb(namespace = ''): RecordDb {
  const name = namespace ? `${DB}-${namespace}` : DB;
  return {
    load: async (listId) => (await (await db(name)).get(STORE, listId)) as ListRecord | undefined,
    save: async (record) => {
      const tx = (await db(name)).transaction([STORE, AGREED], 'readwrite');
      void tx.objectStore(STORE).put(record, record.listId);
      if (record.agreed === undefined) void tx.objectStore(AGREED).delete(record.listId);
      else void tx.objectStore(AGREED).put(record.agreed, record.listId);
      await tx.done;
    },
    forget: async (listId) => {
      const tx = (await db(name)).transaction([STORE, AGREED], 'readwrite');
      void tx.objectStore(STORE).delete(listId);
      void tx.objectStore(AGREED).delete(listId);
      await tx.done;
    },
    ids: async () => (await (await db(name)).getAllKeys(STORE)) as ListId[],
    agreed: async (listId) => (await (await db(name)).get(AGREED, listId)) as number | undefined,
  };
}

/**
 * The records with their copies in memory, over a database. Each call has its own memory:
 * a background started anew (or a test's new device) begins with none.
 */
export function keptRecords(database: RecordDb): RecordStore {
  const memory = new Map<ListId, ListRecord>();
  /**
   * Per list, the record object that is as stored, with its signature from then: taken from
   * the database, or written to it. Only that object, unchanged since, is left unwritten.
   */
  const stored = new Map<ListId, { record: ListRecord; signature: Signature }>();
  const asStored = (record: ListRecord) =>
    stored.set(record.listId, { record, signature: signature(record) });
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
      const loaded = await database.load(listId);
      const found = loaded ?? (await make());
      const now = memory.get(listId);
      if (now) return now;
      if ((forgotten.get(listId) ?? 0) === times) {
        memory.set(listId, found);
        if (loaded) asStored(loaded);
      }
      return found;
    },
    edit: (listId, change) =>
      inTurn(async () => {
        const held = memory.get(listId);
        const now = held ?? (await database.load(listId));
        if (!held && now) asStored(now);
        const next = change(now);
        if (next === undefined) return now;
        memory.set(listId, next);
        // Taken before the write: a change made while it is written is not taken as stored.
        const mark = signature(next);
        const last = stored.get(listId);
        if (last?.record === next && sameSignature(last.signature, mark)) {
          await unchangedCheck?.(next, database);
          return next;
        }
        // Not as stored until the write succeeded: a failed one is tried again next time.
        stored.delete(listId);
        await database.save(next);
        stored.set(listId, { record: next, signature: mark });
        return next;
      }),
    drop: (listId) => {
      memory.delete(listId);
      stored.delete(listId);
    },
    forget: (listId) => {
      memory.delete(listId);
      stored.delete(listId);
      forgotten.set(listId, (forgotten.get(listId) ?? 0) + 1);
      return inTurn(() => database.forget(listId));
    },
    ids: () => database.ids(),
    agreed: (listId) => database.agreed(listId),
  };
}

/** This device's records, with copies in memory of their own. */
export function recordStore(namespace = ''): RecordStore {
  return keptRecords(recordDb(namespace));
}
