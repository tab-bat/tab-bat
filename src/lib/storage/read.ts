/**
 * Reading the database from a page: the background owns it and writes it; the
 * settings and the tree window only look into it, through these functions, and never hold
 * it open (it would stand in the way of a newer version's upgrade). Nothing here
 * writes, and private windows are never in the database.
 */
import type { BackupData } from '../backup';
import { holdsKept } from '../tree/archive';
import { MAIN_LIST, type ListId, type TreeNode } from '../tree/types';
import { TreeStore, type BackupInfo } from './db';

async function withStore<T>(read: (store: TreeStore) => Promise<T>, name?: string): Promise<T> {
  const store = await TreeStore.open(name);
  try {
    return await read(store);
  } finally {
    store.close();
  }
}

/** The saved entries, as the background last wrote them. */
export function readSavedNodes(name?: string): Promise<TreeNode[]> {
  return withStore((store) => store.loadNodes(), name);
}

/** An automatic backup, to save it as a file. */
export function readBackup(id: number, name?: string): Promise<BackupData | undefined> {
  return withStore((store) => store.getBackup(id), name);
}

/** The automatic backups (their summaries, not their data), newest first. */
export function readBackupInfos(name?: string): Promise<BackupInfo[]> {
  return withStore((store) => store.listBackups(), name);
}

/** How many windows and tabs there are, to say what "start over" deletes. */
export function countWindowsAndTabs(nodes: readonly TreeNode[]): {
  windows: number;
  tabs: number;
} {
  return {
    windows: nodes.filter((n) => n.type === 'window').length,
    tabs: nodes.filter((n) => n.type === 'tab').length,
  };
}

/** The archived windows of a list that a smaller archive may delete: not the kept ones. */
export function countArchived(nodes: readonly TreeNode[], listId: ListId): number {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return nodes.filter(
    (node) =>
      node.type === 'window' &&
      node.archivedAt !== undefined &&
      (node.listId ?? MAIN_LIST) === listId &&
      !holdsKept((id) => byId.get(id), node.id),
  ).length;
}

/**
 * The archived windows of a list in the database, to say what a smaller archive deletes.
 * Throws if the database cannot be read: unknown is not "none", the caller does not go on.
 */
export async function archivedInList(listId: ListId, name?: string): Promise<number> {
  return countArchived(await readSavedNodes(name), listId);
}
