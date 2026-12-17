/**
 * The tree gone back to before its lists' sync records, as a crash of the computer leaves it
 * (the numbers of the last agreement say so, `ListRecord.agreed`): what the records agreed to
 * goes into the tree again. A record agreed to everything the tree had then, so what the tree
 * lacks was lost, never deleted, and what differs is older here.
 *
 * Pure, and the record stays as it is: what it read and did not take into the tree yet is the
 * next `exchange`'s.
 */
import { applyShared } from '../shared/apply';
import { materialize, memberOf, projections, sharedOf, type SharedNode } from '../shared/crdt';
import { listOf } from '../tree/lists';
import type { Tree } from '../tree/tree';
import { neverStored } from '../tree/private-list';
import { ROOT_ID, type ListId, type NodeId } from '../tree/types';
import { listTree, mergeList, withoutForeign } from './list-tree';
import type { ListRecord } from './replica';

/**
 * Brings one list of the tree to what its record agreed to last. Gives the entries that are
 * back. An entry the tree has and the record did not agree to goes only if another device
 * deleted it. Deleted here, it stays: it may as well have moved into a list whose record was
 * lost, and then this is all that is left of it. Nothing that is open, or holds something
 * open, goes.
 */
export function bringBack(tree: Tree, record: ListRecord): NodeId[] {
  const { listId, known, state } = record;
  const shared = sharedOf(known);
  withoutForeign(shared, tree, listId);
  const sub = listTree(tree, listId);
  const here = projections(sub.map as unknown as ReadonlyMap<NodeId, SharedNode>);
  for (const id of [...here.keys()]) {
    if (shared.has(id)) continue;
    const entry = state.get(id);
    const deletedElsewhere =
      entry?.deleted !== undefined &&
      (entry.changed === undefined || entry.deleted >= entry.changed) &&
      memberOf(entry.deleted) !== record.member;
    // Not among what the two had in common: `applyShared` takes it for new here.
    if (!deletedElsewhere || sub.hasOpen(id)) here.delete(id);
  }
  const { mirror } = applyShared(sub, shared, here);
  mergeList(tree, listId, sub);
  return mirror.added.filter((id) => tree.get(id) !== undefined);
}

/**
 * The same for every list that is behind its record. First the entries one of these records
 * has in its list while the tree still has them in another: they had moved, and go there with
 * all that only this device knows of them. Never out of the private windows, nor out of a
 * private list into a normal one: those stay where they are.
 *
 * A record that cannot be used (damaged) is told to `failed` and left out: the tree has its
 * list as it was, and the others come back all the same.
 */
export function bringBackAll(
  tree: Tree,
  behind: readonly ListRecord[],
  isPrivate: (listId: ListId) => boolean,
  failed: (listId: ListId, error: unknown) => void,
): NodeId[] {
  const mayLeave = (from: ListId, to: ListId) =>
    from !== to && !neverStored(from) && (!isPrivate(from) || isPrivate(to));
  // Twice: what hangs below an entry goes along with it, and may belong to a list that had
  // its turn already.
  const usable = behind.filter((record) => {
    try {
      // Read through once, before anything moves because of it.
      materialize(record.state);
      sharedOf(record.known);
      return true;
    } catch (error) {
      failed(record.listId, error);
      return false;
    }
  });
  for (let turn = 0; turn < 2; turn++) {
    for (const { listId, known } of usable) {
      for (const id of known.keys()) {
        if (!tree.get(id) || !mayLeave(listOf(tree.map, id), listId)) continue;
        if (tree.require(id).parentId !== ROOT_ID) tree.move(id, ROOT_ID);
        tree.update(id, { listId });
      }
    }
  }
  return usable.flatMap((record) => {
    try {
      return bringBack(tree, record);
    } catch (error) {
      failed(record.listId, error);
      return [];
    }
  });
}
