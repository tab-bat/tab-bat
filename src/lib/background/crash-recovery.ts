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
import type { ListId, NodeId } from '../tree/types';
import type { Commit } from './commit';
import type { ListsController } from './lists-controller';

export interface CrashRecoveryDeps {
  commit: Pick<Commit, 'agree' | 'agreedOf' | 'allowCrossing' | 'flush'>;
  lists: Pick<ListsController, 'lists' | 'parked' | 'keptPrivate' | 'loadRecord' | 'recordAgreed'>;
  sync: Pick<TreeSync, 'tree'>;
  log(kind: string, data?: Record<string, unknown>): void;
}

/**
 * Gives the entries that are back. Run in a task of the queue. A list whose record cannot be
 * read or used now is left to the sync: no round compares a tree that is behind as it is
 * (`exchange`), and the start goes on.
 */
export async function bringBackAfterCrash(deps: CrashRecoveryDeps): Promise<ReadonlySet<NodeId>> {
  const { commit, lists, sync, log } = deps;
  const behind: ListRecord[] = [];
  for (const { id } of lists.lists) {
    // Not in the tree: it is brought up to its record once it is loaded.
    if (lists.parked.has(id)) continue;
    try {
      // The whole record only when the numbers differ: it can be large, and they rarely do.
      const agreed = (await lists.recordAgreed(id)) ?? 0;
      if (commit.agreedOf(id) >= agreed) continue;
      const record = await lists.loadRecord(id);
      if (record && commit.agreedOf(id) < (record.agreed ?? 0)) behind.push(record);
    } catch (error) {
      log('crash-record-unread', { list: id, message: errorKind(error) });
    }
  }
  if (behind.length === 0) return new Set();
  const failed = new Set<ListId>();
  const back = new Set(
    bringBackAll(
      sync.tree,
      behind,
      (id) => lists.keptPrivate(id),
      (id, error) => {
        failed.add(id);
        log('crash-record-unread', { list: id, message: errorKind(error) });
      },
    ),
  );
  const done = behind.filter((record) => !failed.has(record.listId));
  for (const { listId, agreed } of done) commit.agree(listId, agreed!);
  // Entries that had moved into a private list go there again.
  commit.allowCrossing('crash-recovery');
  await commit.flush(undefined, { fromElsewhere: true });
  if (done.length > 0) log('crash-brought-back', { listCount: done.length, nodeCount: back.size });
  return back;
}
