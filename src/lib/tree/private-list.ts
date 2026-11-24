/**
 * The private list stays in memory: what the tree changed is stored without it. An
 * entry that goes into the private list leaves the database; one that comes out of it is
 * stored with everything below it, as nothing of it was stored before.
 */
import { listOf } from './lists';
import type { Tree, TreeChanges } from './tree';
import { ROOT_ID, type ListId, type NodeId, type TreeNode } from './types';

export class PrivateFilter {
  /** Nodes kept out of the database, so that they are stored whole once they come out. */
  private readonly held = new Set<NodeId>();

  constructor(private readonly ephemeral: (listId: ListId) => boolean) {}

  /** Nodes that were private before (taken back from the session after a restart). */
  hold(ids: Iterable<NodeId>): void {
    for (const id of ids) this.held.add(id);
  }

  /** Whether a node in the tree belongs to a list that is never stored. */
  isHeld(tree: Tree, id: NodeId): boolean {
    return tree.get(id) !== undefined && this.ephemeral(listOf(tree.map, id));
  }

  /** The changes as they may be stored. */
  storable(tree: Tree, changes: TreeChanges): TreeChanges {
    const upserts = new Map<NodeId, TreeNode>();
    const deletes = new Set(changes.deletes);
    const add = (node: TreeNode) => {
      if (node.id === ROOT_ID) {
        upserts.set(node.id, {
          ...node,
          children: node.children.filter((id) => !this.isHeld(tree, id)),
        });
      } else {
        upserts.set(node.id, node);
      }
    };
    for (const node of changes.upserts) {
      if (node.id !== ROOT_ID && this.isHeld(tree, node.id)) {
        // Gone private just now: everything below it leaves the database too, also what
        // did not change itself (the tabs of an open window of a deleted private list).
        if (!this.held.has(node.id)) {
          for (const below of tree.descendantsOf(node.id)) {
            this.held.add(below.id);
            upserts.delete(below.id);
            deletes.add(below.id);
          }
        }
        this.held.add(node.id);
        upserts.delete(node.id);
        deletes.add(node.id);
        continue;
      }
      add(node);
      if (this.held.delete(node.id)) {
        // Out of the private list: everything below it was never stored.
        for (const below of tree.descendantsOf(node.id)) {
          this.held.delete(below.id);
          if (!upserts.has(below.id)) add(below);
        }
      }
    }
    for (const id of changes.deletes) this.held.delete(id);
    // A node below one that went private: its own change goes nowhere either.
    for (const id of [...upserts.keys()]) {
      if (id !== ROOT_ID && this.isHeld(tree, id)) {
        upserts.delete(id);
        deletes.add(id);
        this.held.add(id);
      }
    }
    return { ...changes, upserts: [...upserts.values()], deletes: [...deletes] };
  }

  /** The nodes of the never-stored lists, to keep them in the session's memory. */
  heldNodes(tree: Tree): TreeNode[] {
    return (tree.get(ROOT_ID)?.children ?? [])
      .filter((id) => this.isHeld(tree, id))
      .flatMap((id) => [tree.require(id), ...tree.descendantsOf(id)]);
  }

  /** The nodes of the tree that may be stored (backups, exports). */
  storableNodes(tree: Tree, nodes: Iterable<TreeNode>): TreeNode[] {
    return [...nodes].flatMap((node) => {
      if (node.id === ROOT_ID) {
        return [{ ...node, children: node.children.filter((id) => !this.isHeld(tree, id)) }];
      }
      return this.isHeld(tree, node.id) ? [] : [node];
    });
  }
}
