/**
 * Changes a write could not save: kept by id, and written with the next changes, as
 * the tree has them then. So a failed write loses nothing, and the database never points
 * to a node it does not have.
 */
import type { Tree, TreeChanges } from '../tree/tree';
import type { NodeId } from '../tree/types';

export class UnsavedChanges {
  private readonly ids = new Set<NodeId>();

  get size(): number {
    return this.ids.size;
  }

  /** These changes did not get saved. */
  keep(changes: TreeChanges): void {
    for (const node of changes.upserts) this.ids.add(node.id);
    for (const id of changes.deletes) this.ids.add(id);
  }

  /** The new changes together with the earlier unsaved ones, as the tree has them now. */
  withEarlier(changes: TreeChanges, tree: Tree): TreeChanges {
    if (this.ids.size === 0) return changes;
    const upserts = new Map(changes.upserts.map((node) => [node.id, node]));
    const deletes = new Set(changes.deletes);
    for (const id of this.ids) {
      const node = tree.get(id);
      if (node) {
        upserts.set(id, node);
        deletes.delete(id);
      } else {
        upserts.delete(id);
        deletes.add(id);
      }
    }
    return { upserts: [...upserts.values()], deletes: [...deletes], previous: changes.previous };
  }

  /** Saved after all. */
  clear(): void {
    this.ids.clear();
  }
}
