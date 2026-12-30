/**
 * The sync key on this computer, the keys of private lists and of open joins,
 * and the local sync folder, in a database of its own. Since 0.29.0 the sync and list
 * keys can be read out (to hand them on with a setup code or a join); they never go into a
 * place in the clear.
 */
import { parseKeyCheck } from './connect';
import { keyMatches } from './format';

const DB_NAME = 'tab-bat-sync';
const STORE = 'keys';
const KEY = 'current';

/**
 * The key check that belongs to the key (0.28.1): a new target gets the same one, so that
 * every target uses the one key, and a passphrase keeps its salt.
 */
const CHECK = 'keycheck';

/** Which storage locations still have to follow the key here (`KeyFollow`). */
const FOLLOW = 'follow';

/** The key check of a key made here that nobody has been shown yet. */
const UNSEEN = 'unseen';

/** The local folder chosen as sync target, kept like the key. */
const FOLDER = 'folder';

/** How long an entered key waits for its list to show up. */
const PENDING_KEY_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * How a storage location follows the key here: `rule`, as after any other key (one with only
 * this device's files takes it, one with other devices' files keeps its own), or, for a new
 * key for all devices, the text its key check had when the user asked for that (`null`: none).
 * Only that very key check is replaced: another one there was written by another device since.
 */
export type FollowHow = 'rule' | { was: string | null };
export type FollowPlace = 'webdav' | 'local' | 'server';
export type KeyFollow = Partial<Record<FollowPlace, FollowHow>>;

/** The key here with what belongs to it, read in one step. */
export interface KeptKey {
  key?: CryptoKey;
  check?: string;
  /** The storage locations that have not followed this key yet. */
  follow: KeyFollow;
  /** Made here and not shown to anybody yet (the settings were closed too early). */
  unseen: boolean;
}

function open(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function runIn<T>(
  name: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open(name);
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export type KeyStore = ReturnType<typeof keyStore>;

/**
 * The keys in a database of their own per namespace: several devices in one test each
 * have theirs. Without one, the device's database.
 */
export function keyStore(namespace = '') {
  const name = namespace ? `${DB_NAME}-${namespace}` : DB_NAME;
  const run = <T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) =>
    runIn(name, mode, action);

  async function loadSyncKey(): Promise<CryptoKey | undefined> {
    return (await run('readonly', (store) => store.get(KEY))) as CryptoKey | undefined;
  }

  /** Several steps on the store in one transaction: all of them or none. */
  async function inOne(steps: (store: IDBObjectStore) => void): Promise<void> {
    const db = await open(name);
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readwrite');
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
        try {
          steps(transaction.objectStore(STORE));
        } catch (error) {
          // What was written before it must not stay alone.
          transaction.abort();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    } finally {
      db.close();
    }
  }

  /**
   * The key here, with all that belongs to it in one step: its key check (without one, the
   * check of the key before goes), the storage locations that have to follow it, and whether
   * it was made here and is still to be shown. A page closed in between leaves the key before
   * with its own, or this one with its own.
   */
  async function saveSyncKey(
    key: CryptoKey,
    checkText?: string,
    { follow = {}, unseen = false }: { follow?: KeyFollow; unseen?: boolean } = {},
  ): Promise<void> {
    await inOne((store) => putKey(store, { key, check: checkText, follow, unseen }));
  }

  /** The steps of keeping a key with what belongs to it (none: nothing is left). */
  function putKey(
    store: IDBObjectStore,
    { key, check, follow, unseen }: Omit<KeptKey, 'check'> & { check?: string | undefined },
  ): void {
    if (key) store.put(key, KEY);
    else store.delete(KEY);
    if (check) store.put(check, CHECK);
    else store.delete(CHECK);
    // Both name the key check they belong to: an older version replaces only the key.
    if (check && Object.keys(follow).length > 0) store.put({ check, places: follow }, FOLLOW);
    else store.delete(FOLLOW);
    if (check && unseen) store.put(check, UNSEEN);
    else store.delete(UNSEEN);
  }

  /**
   * The key kept with this check is used nowhere: what was here `before` it comes back, in
   * one step, and only if no other key was kept since.
   */
  async function takeBackKey(checkText: string, before: KeptKey): Promise<void> {
    await inOne((store) => {
      const reading = store.get(CHECK) as IDBRequest<string | undefined>;
      reading.onsuccess = () => {
        if (reading.result === checkText) putKey(store, before);
      };
    });
  }

  /**
   * The key here once more (typed again, from a settings file): only the key itself is stored
   * anew, as one from before 0.29.0 could not be shown until then. Its check, the storage
   * locations that have to follow it and whether it was shown stay. Gives what is kept, or
   * undefined if it is another key than the one here: then nothing is stored.
   */
  async function saveSameKey(key: CryptoKey): Promise<(KeptKey & { check: string }) | undefined> {
    const kept = await loadKeptKey();
    const { check: text } = kept;
    const check = parseKeyCheck(text);
    if (!kept.key || !text || !check) return undefined;
    if (!(await keyMatches(kept.key, check)) || !(await keyMatches(key, check))) return undefined;
    let still = false;
    await inOne((store) => {
      const reading = store.get(CHECK) as IDBRequest<string | undefined>;
      reading.onsuccess = () => {
        // Another key was kept meanwhile: that one stays.
        still = reading.result === text;
        if (still) store.put(key, KEY);
      };
    });
    return still ? { ...kept, check: text } : undefined;
  }

  /** The key, its check and what is still to be done for it: in one step, or half is left. */
  async function clearSyncKey(): Promise<void> {
    await inOne((store) => {
      for (const entry of [KEY, CHECK, FOLLOW, UNSEEN]) store.delete(entry);
    });
  }

  /** The key here and what belongs to it, as of one moment. */
  async function loadKeptKey(): Promise<KeptKey> {
    let reads: IDBRequest<unknown>[] = [];
    await inOne((store) => {
      reads = [KEY, CHECK, FOLLOW, UNSEEN].map((entry) => store.get(entry));
    });
    const [key, check, kept, unseen] = reads.map((read) => read.result) as [
      CryptoKey | undefined,
      string | undefined,
      { check: string; places: KeyFollow } | undefined,
      string | undefined,
    ];
    return {
      ...(key ? { key } : {}),
      ...(check ? { check } : {}),
      follow: check !== undefined && kept?.check === check ? kept.places : {},
      unseen: check !== undefined && unseen === check,
    };
  }

  /** A storage location followed the key with this check (or keeps its own for good). */
  async function keyFollowed(place: FollowPlace, checkText: string): Promise<void> {
    await inOne((store) => {
      const reading = store.get(FOLLOW) as IDBRequest<
        { check: string; places: KeyFollow } | undefined
      >;
      reading.onsuccess = () => {
        const kept = reading.result;
        if (kept?.check !== checkText) return;
        const places = { ...kept.places };
        delete places[place];
        if (Object.keys(places).length > 0) store.put({ check: checkText, places }, FOLLOW);
        else store.delete(FOLLOW);
      };
    });
  }

  /** The key made here was shown: the user could keep it. */
  async function keySeen(): Promise<void> {
    await run('readwrite', (store) => store.delete(UNSEEN));
  }

  async function loadKeyCheck(): Promise<string | undefined> {
    return (await run('readonly', (store) => store.get(CHECK))) as string | undefined;
  }

  async function saveKeyCheck(text: string): Promise<void> {
    await run('readwrite', (store) => store.put(text, CHECK));
  }

  async function loadSyncFolder(): Promise<FileSystemDirectoryHandle | undefined> {
    return (await run('readonly', (store) => store.get(FOLDER))) as
      FileSystemDirectoryHandle | undefined;
  }

  async function saveSyncFolder(handle: FileSystemDirectoryHandle): Promise<void> {
    await run('readwrite', (store) => store.put(handle, FOLDER));
  }

  /** The local folder forgotten (#172): the browser's access to it goes with the handle. */
  async function clearSyncFolder(): Promise<void> {
    await run('readwrite', (store) => store.delete(FOLDER));
  }

  /** The own key of a private list, by the list's id. */
  async function loadListKey(list: string): Promise<CryptoKey | undefined> {
    return (await run('readonly', (store) => store.get(`list:${list}`))) as CryptoKey | undefined;
  }

  async function saveListKey(list: string, key: CryptoKey): Promise<void> {
    await run('readwrite', (store) => store.put(key, `list:${list}`));
  }

  async function clearListKey(list: string): Promise<void> {
    await run('readwrite', (store) => store.delete(`list:${list}`));
  }

  /**
   * Keys entered for a private list that is not known here yet: each round tries them
   * on the private lists in the places; the one that opens a list becomes its key.
   */
  async function pendingListKeys(now = Date.now()): Promise<{ id: string; key: CryptoKey }[]> {
    const ids = (await run('readonly', (store) => store.getAllKeys())) as string[];
    const found: { id: string; key: CryptoKey }[] = [];
    for (const id of ids.filter((k) => typeof k === 'string' && k.startsWith('pending:'))) {
      // Entered more than a week ago and still no list for it: given up.
      const at = Number(id.split(':')[1]);
      if (Number.isFinite(at) && now - at > PENDING_KEY_MS) {
        await dropPendingListKey(id);
        continue;
      }
      const key = (await run('readonly', (store) => store.get(id))) as CryptoKey | undefined;
      if (key) found.push({ id, key });
    }
    return found;
  }

  async function addPendingListKey(key: CryptoKey): Promise<void> {
    await run('readwrite', (store) =>
      store.put(key, `pending:${Date.now()}:${crypto.randomUUID()}`),
    );
  }

  async function dropPendingListKey(id: string): Promise<void> {
    await run('readwrite', (store) => store.delete(id));
  }

  /** The keys of a request to join a private list, while it is open. */
  async function loadJoinKeys(id: string): Promise<CryptoKeyPair | undefined> {
    return (await run('readonly', (store) => store.get(`join:${id}`))) as CryptoKeyPair | undefined;
  }

  async function saveJoinKeys(id: string, keys: CryptoKeyPair): Promise<void> {
    await run('readwrite', (store) => store.put(keys, `join:${id}`));
  }

  async function clearJoinKeys(id: string): Promise<void> {
    await run('readwrite', (store) => store.delete(`join:${id}`));
  }

  return {
    loadSyncKey,
    saveSyncKey,
    saveSameKey,
    takeBackKey,
    clearSyncKey,
    loadKeptKey,
    keyFollowed,
    keySeen,
    loadKeyCheck,
    saveKeyCheck,
    loadSyncFolder,
    saveSyncFolder,
    clearSyncFolder,
    loadListKey,
    saveListKey,
    clearListKey,
    pendingListKeys,
    addPendingListKey,
    dropPendingListKey,
    loadJoinKeys,
    saveJoinKeys,
    clearJoinKeys,
  };
}

const own = keyStore();
export const loadSyncKey = own.loadSyncKey;
export const saveSyncKey = own.saveSyncKey;
export const saveSameKey = own.saveSameKey;
export const takeBackKey = own.takeBackKey;
export const clearSyncKey = own.clearSyncKey;
export const loadKeptKey = own.loadKeptKey;
export const keyFollowed = own.keyFollowed;
export const keySeen = own.keySeen;
export const loadKeyCheck = own.loadKeyCheck;
export const saveKeyCheck = own.saveKeyCheck;
export const loadSyncFolder = own.loadSyncFolder;
export const saveSyncFolder = own.saveSyncFolder;
export const clearSyncFolder = own.clearSyncFolder;
export const loadListKey = own.loadListKey;
export const saveListKey = own.saveListKey;
export const clearListKey = own.clearListKey;
export const pendingListKeys = own.pendingListKeys;
export const addPendingListKey = own.addPendingListKey;
export const dropPendingListKey = own.dropPendingListKey;
export const loadJoinKeys = own.loadJoinKeys;
export const saveJoinKeys = own.saveJoinKeys;
export const clearJoinKeys = own.clearJoinKeys;
