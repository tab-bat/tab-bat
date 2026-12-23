/**
 * The sync key on this computer, the keys of private lists and of open joins,
 * and the local sync folder, in a database of its own. Since 0.29.0 the sync and list
 * keys can be read out (to hand them on with a setup code or a join); they never go into a
 * place in the clear.
 */
const DB_NAME = 'tab-bat-sync';
const STORE = 'keys';
const KEY = 'current';

/**
 * The key check that belongs to the key (0.28.1): a new target gets the same one, so that
 * every target uses the one key, and a passphrase keeps its salt.
 */
const CHECK = 'keycheck';

/** The local folder chosen as sync target, kept like the key. */
const FOLDER = 'folder';

/** How long an entered key waits for its list to show up. */
const PENDING_KEY_MS = 7 * 24 * 60 * 60 * 1000;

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

  /** With its key check in one step: a page closed in between leaves both or neither. */
  async function saveSyncKey(key: CryptoKey, checkText?: string): Promise<void> {
    await run('readwrite', (store) => {
      const saved = store.put(key, KEY);
      return checkText ? store.put(checkText, CHECK) : saved;
    });
  }

  async function clearSyncKey(): Promise<void> {
    await run('readwrite', (store) => store.delete(KEY));
    await run('readwrite', (store) => store.delete(CHECK));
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
    clearSyncKey,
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
export const clearSyncKey = own.clearSyncKey;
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
