import {
  openDB,
  type DBSchema,
  type IDBPDatabase,
  type IDBPObjectStore,
  type StoreNames,
} from 'idb';
import { summarize, type BackupData, type BackupSummary } from '../backup';
import { backupsToDrop, PIN_MS } from './backup-rotation';
import type { TreeChanges } from '../tree/tree';
import type { ListInfo } from '../tree/lists';
import type { ListId, NodeId, TreeNode } from '../tree/types';

const DB_NAME = 'tab-bat';

/**
 * Schema version of the database. Raise it together with a migration step in `upgrade`
 * whenever the stored shape changes.
 */
const DB_VERSION = 6;

interface StoredBackup {
  id?: number;
  createdAt: number;
  data: BackupData;
}

export interface BackupInfo extends BackupSummary {
  id: number;
  createdAt: number;
  /** How many entries it holds. */
  nodes: number;
  /** Made before something that deletes: kept until then. */
  pinnedUntil?: number;
  /**
   * Made before an update of Tab-Bat, to this version (empty when the browser did not name
   * one). Stored by this version; read through `updateVersionOf` all the same.
   */
  beforeUpdate?: string;
}

/**
 * The data as an older version left it, copied in the database's upgrade before anything
 * is migrated: a migration that damages data can be undone. The next start makes a pinned
 * backup of it (private lists sealed, as every backup) and only then lets the copy go.
 */
export interface UpgradeCopy {
  id?: number;
  /** The database version it was copied from. */
  fromVersion: number;
  createdAt: number;
  nodes: TreeNode[];
  parked: ParkedList[];
}

/** The entries of a list that is not loaded here (passive or not at all). */
export interface ParkedList {
  listId: ListId;
  /** Its entries on the top level, in order, and everything below them. */
  top: NodeId[];
  nodes: TreeNode[];
  /**
   * The list is being deleted: its entries are out of the tree, the rest of the deletion
   * (the lists, its status, then this record) may not be written yet. A start finishes it.
   */
  deleting?: true;
}

/** Per list, the number of the last agreement with its sync record (`ListRecord.agreed`). */
export type Agreed = ReadonlyMap<ListId, number>;

/**
 * What the tree's database says about the lists beside their entries, for a start after a
 * crash of the computer, when one store may be older than the others (decision 0009).
 */
export interface ListMarks {
  agreed: Map<ListId, number>;
  /** The lists as last written here; undefined: never (a database from before this). */
  lists: ListInfo[] | undefined;
  /** Lists deleted on this device whose deletion may still have to go out. */
  deleted: Set<ListId>;
  /** Of those, the time the deletion went out with, or was about to. */
  deletedAt: Map<ListId, number>;
  /** Restored lists whose copies the tree holds (`Commit.holdCopies`). */
  copies: Set<ListId>;
}

/** Per restored list, whether the tree holds what the restore brought back (`ListMarks.copies`). */
export type CopiesHere = ReadonlyMap<ListId, boolean>;

/**
 * A write that brings a new agreement is on the disk before it counts as done: the sync record
 * is written right after it, into another database, and must not outlive it in a crash of the
 * computer. It costs a few milliseconds, so every other write leaves it to the browser.
 */
const durabilityFor = (agreed: Agreed | undefined): IDBTransactionOptions =>
  agreed ? { durability: 'strict' } : {};

const LISTS_MARK = 'lists';
const AGREED_MARK = 'agreed:';
const DELETED_MARK = 'deleted:';
const COPIES_MARK = 'copies:';

interface TabBatDb extends DBSchema {
  nodes: { key: NodeId; value: TreeNode };
  backups: { key: number; value: StoredBackup };
  parked: { key: ListId; value: ParkedList };
  /** What each backup holds, without its content, for listing and thinning. */
  backupInfo: { key: number; value: BackupInfo };
  /** The data before an upgrade of the database, until a backup holds it. */
  beforeUpgrade: { key: number; value: UpgradeCopy };
  /**
   * `ListMarks`, one record each: `lists`, `agreed:<list>`, `deleted:<list>` (`true`, or the
   * time its deletion went out with), `copies:<list>`.
   */
  marks: { key: string; value: unknown };
}

const infoOf = (
  id: number,
  backup: StoredBackup,
  pinnedUntil?: number,
  beforeUpdate?: string,
): BackupInfo => ({
  id,
  createdAt: backup.createdAt,
  ...summarize(backup.data.nodes),
  nodes: backup.data.nodes.length,
  ...(pinnedUntil !== undefined ? { pinnedUntil } : {}),
  ...(beforeUpdate !== undefined ? { beforeUpdate } : {}),
});

/** How a backup is stored: `pinned` before something that deletes, `beforeUpdate` named. */
export interface BackupOptions {
  pinned?: boolean;
  /** The version Tab-Bat is about to be updated to ('' when not known); pins it too. */
  beforeUpdate?: string;
}

/** Opens the database, upgraded to this version; `lost` when the connection must go. */
function connect(name: string, lost: () => void): Promise<IDBPDatabase<TabBatDb>> {
  return openDB<TabBatDb>(name, DB_VERSION, {
    blocking: lost,
    terminated: lost,
    async upgrade(db, oldVersion, _newVersion, transaction) {
      // Before anything is migrated: the data as the older version left it. A migration
      // that fails aborts the whole upgrade (the old data stays as it was); this copy is for
      // one that succeeds and damages data all the same.
      if (oldVersion > 0) {
        const copies = db.objectStoreNames.contains('beforeUpgrade')
          ? transaction.objectStore('beforeUpgrade')
          : db.createObjectStore('beforeUpgrade', { keyPath: 'id', autoIncrement: true });
        const nodes = db.objectStoreNames.contains('nodes')
          ? await transaction.objectStore('nodes').getAll()
          : [];
        const parked = db.objectStoreNames.contains('parked')
          ? await transaction.objectStore('parked').getAll()
          : [];
        await copies.add({ fromVersion: oldVersion, createdAt: Date.now(), nodes, parked });
      }
      if (oldVersion < 1) {
        db.createObjectStore('nodes', { keyPath: 'id' });
      }
      if (oldVersion < 2) {
        db.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
      }
      if (oldVersion < 3) {
        db.createObjectStore('parked', { keyPath: 'listId' });
      }
      if (oldVersion < 4) {
        // What the backups so far hold, read once.
        const infos = db.createObjectStore('backupInfo', { keyPath: 'id' });
        let cursor = await transaction.objectStore('backups').openCursor();
        while (cursor) {
          await infos.put(infoOf(cursor.value.id ?? Number(cursor.key), cursor.value));
          cursor = await cursor.continue();
        }
      }
      if (oldVersion < 5 && !db.objectStoreNames.contains('beforeUpgrade')) {
        db.createObjectStore('beforeUpgrade', { keyPath: 'id', autoIncrement: true });
      }
      if (oldVersion < 6) {
        db.createObjectStore('marks');
      }
    },
  });
}

type BackupStores = IDBPObjectStore<
  TabBatDb,
  ArrayLike<StoreNames<TabBatDb>>,
  'backups',
  'readwrite'
>;
type InfoStores = IDBPObjectStore<
  TabBatDb,
  ArrayLike<StoreNames<TabBatDb>>,
  'backupInfo',
  'readwrite'
>;

/** Stores a backup in a transaction and thins out the older ones (`addBackup`). */
async function storeBackup(
  backups: BackupStores,
  infos: InfoStores,
  data: BackupData,
  keep: number,
  { pinned = false, beforeUpdate }: BackupOptions,
): Promise<void> {
  const stored: StoredBackup = { createdAt: data.createdAt, data };
  const id = await backups.add(stored);
  const pin = pinned || beforeUpdate !== undefined;
  await infos.put(infoOf(id, stored, pin ? data.createdAt + PIN_MS : undefined, beforeUpdate));
  const all = await infos.getAll();
  for (const drop of backupsToDrop(all, data.createdAt, keep)) {
    await backups.delete(drop);
    await infos.delete(drop);
  }
}

export class TreeStore {
  /** Undefined while given up for another version's change: opened again on use. */
  private db: IDBPDatabase<TabBatDb> | undefined;
  private opening: Promise<IDBPDatabase<TabBatDb>> | undefined;
  private closed = false;

  private constructor(private readonly name: string) {}

  /**
   * Opens the database. A newer version (from a newer Tab-Bat) is refused with a clear
   * error. A connection that holds up another version's change (a newer Tab-Bat's upgrade,
   * the database deleted) closes itself, and the next read or write opens it again: until
   * the background restarts, every save would fail otherwise. Once the newer version is
   * there, opening again is refused as at the start, and the save says so.
   */
  static async open(name = DB_NAME): Promise<TreeStore> {
    const store = new TreeStore(name);
    await store.conn();
    return store;
  }

  /** The connection, opened again if it was given up. */
  private async conn(): Promise<IDBPDatabase<TabBatDb>> {
    if (this.closed) throw new Error('Tab-Bat: the database is closed');
    if (this.db) return this.db;
    this.opening ??= connect(this.name, () => this.lost()).finally(() => {
      this.opening = undefined;
    });
    const db = await this.opening;
    this.db = db;
    return db;
  }

  /** The connection was given up for another version's change, or closed by the browser. */
  private lost(): void {
    const db = this.db;
    this.db = undefined;
    db?.close();
  }

  /** Whether the error from `open` means the data comes from a newer Tab-Bat. */
  static isNewer(error: unknown): boolean {
    return error instanceof DOMException && error.name === 'VersionError';
  }

  async loadNodes(): Promise<TreeNode[]> {
    return (await this.conn()).getAll('nodes');
  }

  /**
   * Writes all changes in one transaction, so that a crash never leaves half a change.
   * `agreed`: the agreements with the sync records these changes bring, in the same write;
   * `copies` likewise.
   */
  async save(changes: TreeChanges, agreed?: Agreed, copies?: CopiesHere): Promise<void> {
    if (changes.upserts.length === 0 && changes.deletes.length === 0 && !agreed && !copies) return;
    const tx = (await this.conn()).transaction(
      agreed || copies ? ['nodes', 'marks'] : ['nodes'],
      'readwrite',
      durabilityFor(agreed),
    );
    const nodes = tx.objectStore('nodes');
    for (const node of changes.upserts) void nodes.put(node);
    for (const id of changes.deletes) void nodes.delete(id);
    for (const [id, count] of agreed ?? []) {
      void tx.objectStore('marks').put(count, AGREED_MARK + id);
    }
    for (const [id, here] of copies ?? []) {
      if (here) void tx.objectStore('marks').put(true, COPIES_MARK + id);
      else void tx.objectStore('marks').delete(COPIES_MARK + id);
    }
    await tx.done;
  }

  /** The marks about the lists (see `ListMarks`). */
  async loadMarks(): Promise<ListMarks> {
    const { store } = (await this.conn()).transaction('marks');
    const [keys, values] = await Promise.all([store.getAllKeys(), store.getAll()]);
    const marks: ListMarks = {
      agreed: new Map(),
      lists: undefined,
      deleted: new Set(),
      deletedAt: new Map(),
      copies: new Set(),
    };
    keys.forEach((key, i) => {
      if (key === LISTS_MARK) marks.lists = values[i] as ListInfo[];
      else if (key.startsWith(AGREED_MARK)) {
        marks.agreed.set(key.slice(AGREED_MARK.length) as ListId, Number(values[i]));
      } else if (key.startsWith(DELETED_MARK)) {
        const id = key.slice(DELETED_MARK.length) as ListId;
        marks.deleted.add(id);
        const at = values[i];
        if (typeof at === 'number' && Number.isFinite(at)) marks.deletedAt.set(id, at);
      } else if (key.startsWith(COPIES_MARK)) {
        marks.copies.add(key.slice(COPIES_MARK.length) as ListId);
      }
    });
    return marks;
  }

  /**
   * Keeps the lists as they are now; one of them marked as deleted before is not any more.
   * `withoutNumber`: lists whose number of the last agreement goes in the same write.
   */
  async saveLists(lists: readonly ListInfo[], withoutNumber: Iterable<ListId> = []): Promise<void> {
    const tx = (await this.conn()).transaction('marks', 'readwrite');
    void tx.store.put([...lists], LISTS_MARK);
    for (const list of lists) void tx.store.delete(DELETED_MARK + list.id);
    for (const id of withoutNumber) void tx.store.delete(AGREED_MARK + id);
    await tx.done;
  }

  /** Marks lists as deleted on this device. */
  async markDeleted(ids: readonly ListId[]): Promise<void> {
    const tx = (await this.conn()).transaction('marks', 'readwrite');
    for (const id of ids) void tx.store.put(true, DELETED_MARK + id);
    await tx.done;
  }

  /** Marks a list as deleted on this device, its deletion going out with this time. */
  async markDeletedAt(id: ListId, at: number): Promise<void> {
    await (await this.conn()).put('marks', at, DELETED_MARK + id);
  }

  /**
   * A list's deletion is out (or never goes out), and its sync record is gone: its mark goes,
   * and the number of its last agreement, which must not go before the record (a record with a
   * number the tree lacks looks like a crash).
   */
  async dropDeleted(id: ListId): Promise<void> {
    const tx = (await this.conn()).transaction('marks', 'readwrite');
    void tx.store.delete(DELETED_MARK + id);
    void tx.store.delete(AGREED_MARK + id);
    await tx.done;
  }

  /** Lists not loaded here. */
  async loadParked(): Promise<ParkedList[]> {
    return (await this.conn()).getAll('parked');
  }

  /**
   * Moves a list out of the tree into its own store, or back: the tree's changes and the
   * parked list in one transaction, so that nothing is ever in neither place.
   */
  async saveWithParked(
    changes: TreeChanges,
    park: ParkedList | undefined,
    unpark: ListId | undefined,
    agreed?: Agreed,
    copies?: CopiesHere,
  ): Promise<void> {
    const tx = (await this.conn()).transaction(
      ['nodes', 'parked', 'marks'],
      'readwrite',
      durabilityFor(agreed),
    );
    const nodes = tx.objectStore('nodes');
    const parked = tx.objectStore('parked');
    for (const node of changes.upserts) void nodes.put(node);
    for (const id of changes.deletes) void nodes.delete(id);
    if (park) void parked.put(park);
    if (unpark !== undefined) void parked.delete(unpark);
    for (const [id, count] of agreed ?? []) {
      void tx.objectStore('marks').put(count, AGREED_MARK + id);
    }
    for (const [id, here] of copies ?? []) {
      if (here) void tx.objectStore('marks').put(true, COPIES_MARK + id);
      else void tx.objectStore('marks').delete(COPIES_MARK + id);
    }
    await tx.done;
  }

  /** Changes a parked list alone. */
  async putParked(list: ParkedList): Promise<void> {
    await (await this.conn()).put('parked', list);
  }

  /**
   * The last step of a list's deletion: its entries go, and in the same write it is marked as
   * deleted here. From then on only the mark says that the list was deleted and not lost. The
   * number of its last agreement stays as long as its sync record does (`dropDeleted`).
   */
  async dropDeletedList(id: ListId): Promise<void> {
    const tx = (await this.conn()).transaction(['parked', 'marks'], 'readwrite');
    void tx.objectStore('parked').delete(id);
    // What a restore brought back goes with the list.
    void tx.objectStore('marks').delete(COPIES_MARK + id);
    void tx.objectStore('marks').put(true, DELETED_MARK + id);
    await tx.done;
  }

  /**
   * Stores a backup and thins out the older ones by age (`backupsToDrop`): the newest
   * `keep`, one a day and one a week further back. A pinned one (before something that
   * deletes, or before an update) is kept for a month.
   */
  async addBackup(data: BackupData, keep: number, options: BackupOptions = {}): Promise<void> {
    const tx = (await this.conn()).transaction(['backups', 'backupInfo'], 'readwrite');
    await storeBackup(tx.objectStore('backups'), tx.objectStore('backupInfo'), data, keep, options);
    await tx.done;
  }

  /** The copies of the data made before upgrades of the database, oldest first. */
  async upgradeCopies(): Promise<UpgradeCopy[]> {
    return (await this.conn()).getAll('beforeUpgrade');
  }

  /**
   * Stores the backup made of an upgrade copy, pinned and named like one before an update,
   * and lets the copy go, in one transaction: never the copy gone without its backup.
   */
  async backupUpgradeCopy(
    copyId: number,
    data: BackupData,
    keep: number,
    beforeUpdate: string,
  ): Promise<void> {
    const tx = (await this.conn()).transaction(
      ['backups', 'backupInfo', 'beforeUpgrade'],
      'readwrite',
    );
    await storeBackup(tx.objectStore('backups'), tx.objectStore('backupInfo'), data, keep, {
      beforeUpdate,
    });
    await tx.objectStore('beforeUpgrade').delete(copyId);
    await tx.done;
  }

  /** All stored backups, newest first, without reading their content. */
  async listBackups(): Promise<BackupInfo[]> {
    return (await (await this.conn()).getAll('backupInfo')).sort(
      (a, b) => b.createdAt - a.createdAt,
    );
  }

  /**
   * Changes the stored backups one by one, each in its own transaction (read and written
   * together, so that one thinned out meanwhile does not come back). `edit` gives the new
   * content, or undefined to leave a backup as it is; its time, pin and name stay. A backup
   * whose edit throws or whose write fails stays as it was and is counted in `failed`.
   */
  async editBackups(
    edit: (data: BackupData) => BackupData | undefined,
  ): Promise<{ changed: number; failed: number }> {
    const db = await this.conn();
    let changed = 0;
    let failed = 0;
    for (const id of await db.getAllKeys('backups')) {
      const tx = db.transaction(['backups', 'backupInfo'], 'readwrite');
      try {
        const stored = await tx.objectStore('backups').get(id);
        const next = stored && edit(stored.data);
        if (stored && next) {
          const info = await tx.objectStore('backupInfo').get(id);
          const written: StoredBackup = { ...stored, data: next };
          await tx.objectStore('backups').put(written);
          await tx
            .objectStore('backupInfo')
            .put(infoOf(id, written, info?.pinnedUntil, info?.beforeUpdate));
        }
        await tx.done;
        if (stored && next) changed++;
      } catch {
        // ignore: counted; the transaction is undone, the backup stays as it was.
        try {
          tx.abort();
        } catch {
          // ignore: ended already (it failed by itself).
        }
        // ignore: undone, as said above; counted below.
        await tx.done.catch(() => undefined);
        failed++;
      }
    }
    return { changed, failed };
  }

  async getBackup(id: number): Promise<BackupData | undefined> {
    return (await (await this.conn()).get('backups', id))?.data;
  }

  /** When the newest backup was made, or undefined if there is none. */
  async latestBackupTime(): Promise<number | undefined> {
    const cursor = await (await this.conn()).transaction('backups').store.openCursor(null, 'prev');
    return cursor?.value.createdAt;
  }

  /**
   * Each part of the database: how many records, and about how many bytes they take as JSON
   * (the developer menu's "Look inside"). Reads one record after the other, keeping none.
   */
  async partSizes(): Promise<{ part: string; records: number; bytes: number }[]> {
    const db = await this.conn();
    const sizes: { part: string; records: number; bytes: number }[] = [];
    for (const part of [...db.objectStoreNames].sort()) {
      let records = 0;
      let bytes = 0;
      let cursor = await db.transaction(part).store.openCursor();
      while (cursor) {
        records++;
        bytes += JSON.stringify(cursor.value).length;
        cursor = await cursor.continue();
      }
      sizes.push({ part, records, bytes });
    }
    return sizes;
  }

  close(): void {
    this.closed = true;
    this.db?.close();
    this.db = undefined;
  }
}
