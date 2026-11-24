import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { summarize, type BackupData, type BackupSummary } from '../backup';
import { backupsToDrop, PIN_MS } from './backup-rotation';
import type { TreeChanges } from '../tree/tree';
import type { ListId, NodeId, TreeNode } from '../tree/types';

const DB_NAME = 'tab-bat';

/**
 * Schema version of the database. Raise it together with a migration step in `upgrade`
 * whenever the stored shape changes.
 */
const DB_VERSION = 4;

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

interface TabBatDb extends DBSchema {
  nodes: { key: NodeId; value: TreeNode };
  backups: { key: number; value: StoredBackup };
  parked: { key: ListId; value: ParkedList };
  /** What each backup holds, without its content, for listing and thinning. */
  backupInfo: { key: number; value: BackupInfo };
}

const infoOf = (id: number, backup: StoredBackup, pinnedUntil?: number): BackupInfo => ({
  id,
  createdAt: backup.createdAt,
  ...summarize(backup.data.nodes),
  nodes: backup.data.nodes.length,
  ...(pinnedUntil !== undefined ? { pinnedUntil } : {}),
});

export class TreeStore {
  private constructor(private readonly db: IDBPDatabase<TabBatDb>) {}

  /**
   * Opens the database. A newer version (from a newer Tab-Bat) is refused with a clear
   * error; a connection that holds up a newer Tab-Bat's upgrade closes itself.
   */
  static async open(name = DB_NAME): Promise<TreeStore> {
    const db: IDBPDatabase<TabBatDb> = await openDB<TabBatDb>(name, DB_VERSION, {
      blocking() {
        db.close();
      },
      async upgrade(db, oldVersion, _newVersion, transaction) {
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
      },
    });
    return new TreeStore(db);
  }

  /** Whether the error from `open` means the data comes from a newer Tab-Bat. */
  static isNewer(error: unknown): boolean {
    return error instanceof DOMException && error.name === 'VersionError';
  }

  loadNodes(): Promise<TreeNode[]> {
    return this.db.getAll('nodes');
  }

  /** Writes all changes in one transaction, so that a crash never leaves half a change. */
  async save(changes: TreeChanges): Promise<void> {
    if (changes.upserts.length === 0 && changes.deletes.length === 0) return;
    const tx = this.db.transaction('nodes', 'readwrite');
    for (const node of changes.upserts) void tx.store.put(node);
    for (const id of changes.deletes) void tx.store.delete(id);
    await tx.done;
  }

  /** Lists not loaded here. */
  loadParked(): Promise<ParkedList[]> {
    return this.db.getAll('parked');
  }

  /**
   * Moves a list out of the tree into its own store, or back: the tree's changes and the
   * parked list in one transaction, so that nothing is ever in neither place.
   */
  async saveWithParked(
    changes: TreeChanges,
    park: ParkedList | undefined,
    unpark: ListId | undefined,
  ): Promise<void> {
    const tx = this.db.transaction(['nodes', 'parked'], 'readwrite');
    const nodes = tx.objectStore('nodes');
    const parked = tx.objectStore('parked');
    for (const node of changes.upserts) void nodes.put(node);
    for (const id of changes.deletes) void nodes.delete(id);
    if (park) void parked.put(park);
    if (unpark !== undefined) void parked.delete(unpark);
    await tx.done;
  }

  /** Changes the parked lists alone: one stored (`put`), one taken out (`drop`), in one write. */
  async editParked(put: ParkedList | undefined, drop: ListId | undefined): Promise<void> {
    const tx = this.db.transaction('parked', 'readwrite');
    if (put) void tx.store.put(put);
    if (drop !== undefined) void tx.store.delete(drop);
    await tx.done;
  }

  /**
   * Stores a backup and thins out the older ones by age (`backupsToDrop`): the newest
   * `keep`, one a day and one a week further back. A pinned one (before something that
   * deletes) is kept for a month.
   */
  async addBackup(data: BackupData, keep: number, { pinned = false } = {}): Promise<void> {
    const tx = this.db.transaction(['backups', 'backupInfo'], 'readwrite');
    const backups = tx.objectStore('backups');
    const infos = tx.objectStore('backupInfo');
    const stored: StoredBackup = { createdAt: data.createdAt, data };
    const id = await backups.add(stored);
    await infos.put(infoOf(id, stored, pinned ? data.createdAt + PIN_MS : undefined));
    const all = await infos.getAll();
    for (const drop of backupsToDrop(all, data.createdAt, keep)) {
      await backups.delete(drop);
      await infos.delete(drop);
    }
    await tx.done;
  }

  /** All stored backups, newest first, without reading their content. */
  async listBackups(): Promise<BackupInfo[]> {
    return (await this.db.getAll('backupInfo')).sort((a, b) => b.createdAt - a.createdAt);
  }

  async getBackup(id: number): Promise<BackupData | undefined> {
    return (await this.db.get('backups', id))?.data;
  }

  /** When the newest backup was made, or undefined if there is none. */
  async latestBackupTime(): Promise<number | undefined> {
    const cursor = await this.db.transaction('backups').store.openCursor(null, 'prev');
    return cursor?.value.createdAt;
  }

  close(): void {
    this.db.close();
  }
}
