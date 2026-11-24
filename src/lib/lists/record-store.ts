/**
 * What this device keeps of each list's sync, in a database of its own: the state of
 * the events, what was last agreed, how far each place was read, packs not sent everywhere.
 * With it, a list comes back after a restart without reading everything again, and nothing
 * written while offline is lost.
 */
import { openDB, type IDBPDatabase } from 'idb';
import type { ListId } from '../tree/types';
import type { ListRecord } from './replica';

const DB = 'tab-bat-lists';
const STORE = 'records';

export interface RecordStore {
  load(listId: ListId): Promise<ListRecord | undefined>;
  save(record: ListRecord): Promise<void>;
  forget(listId: ListId): Promise<void>;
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

/**
 * The records in a database of their own per namespace: several devices in one test
 * each have theirs. Without one, the device's database.
 */
export function recordStore(namespace = ''): RecordStore {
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

const own = recordStore();

export function loadRecord(listId: ListId): Promise<ListRecord | undefined> {
  return own.load(listId);
}

export function saveRecord(record: ListRecord): Promise<void> {
  return own.save(record);
}

export function forgetRecord(listId: ListId): Promise<void> {
  return own.forget(listId);
}

export function recordIds(): Promise<ListId[]> {
  return own.ids();
}
