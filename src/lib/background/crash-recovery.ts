/**
 * The start after a crash of the computer, when the tree's database may have gone back to
 * before the lists' sync records: what the tree lost comes back from the records, before the
 * tree is matched with the browser's windows and before any change is made here. Nothing is
 * read from a storage location, and the records stay as they are.
 */
import { errorKind } from '../diagnostics';
import { bringBackAll } from '../lists/bring-back';
import type { ListRecord } from '../lists/replica';
import type { TreeSync } from '../tree/sync';
import type { NodeId } from '../tree/types';
import type { Commit } from './commit';
import type { ListsController } from './lists-controller';

export interface CrashRecoveryDeps {
  commit: Pick<Commit, 'agree' | 'agreedOf' | 'allowCrossing' | 'flush'>;
  lists: Pick<ListsController, 'lists' | 'parked' | 'keptPrivate' | 'loadRecord'>;
  sync: Pick<TreeSync, 'tree'>;
  log(kind: string, data?: Record<string, unknown>): void;
}

/**
 * Gives the entries that are back. Run in a task of the queue. A list whose record cannot be
 * read now is left to the sync: no round compares a tree that is behind as it is (`exchange`).
 */
export async function bringBackAfterCrash(deps: CrashRecoveryDeps): Promise<ReadonlySet<NodeId>> {
  const { commit, lists, sync, log } = deps;
  const behind: ListRecord[] = [];
  for (const { id } of lists.lists) {
    // Not in the tree: it is brought up to its record once it is loaded.
    if (lists.parked.has(id)) continue;
    try {
      const record = await lists.loadRecord(id);
      if (record && commit.agreedOf(id) < (record.agreed ?? 0)) behind.push(record);
    } catch (error) {
      log('crash-record-unread', { list: id, message: errorKind(error) });
    }
  }
  if (behind.length === 0) return new Set();
  const back = new Set(bringBackAll(sync.tree, behind, (id) => lists.keptPrivate(id)));
  for (const { listId, agreed } of behind) commit.agree(listId, agreed!);
  // Entries that had moved into a private list go there again.
  commit.allowCrossing('crash-recovery');
  await commit.flush(undefined, { fromElsewhere: true });
  log('crash-brought-back', { listCount: behind.length, nodeCount: back.size });
  return back;
}
