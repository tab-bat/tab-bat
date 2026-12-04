/**
 * How the tree view takes in changes of its nodes. Its map is a `SvelteMap`: a change of an
 * entry is told to everything that read that entry, at once. Svelte walks the whole graph
 * behind it for each change, along every path (the order of the rows, the rows, their
 * parts), which took about 1 ms per changed entry with a big tree; a patch that changed
 * 1,000 windows (collapse all, "Move all windows to ›", their undo) or deleted 21,000
 * entries held up the view for one to four seconds. Many changes therefore make a new map:
 * that is told once, as the view's map is replaced.
 */
import { SvelteMap } from 'svelte/reactivity';
import type { NodeId, TreeNode } from '@/lib/tree/types';

/**
 * From this many changed or deleted entries on, the changes make a new map. Below it only
 * the readers of the entries that changed run again; above it everything that read the map,
 * which costs about as much as a few changes told one by one.
 */
export const BULK_FROM = 20;

/**
 * The view's map after the changes: the same map, changed entry by entry, or a new one if
 * many entries that it has change or go (see `BULK_FROM`). New entries do not count: a new
 * key is told to the few readers of the keys only.
 */
export function withChanges(
  nodes: SvelteMap<NodeId, TreeNode>,
  upserts: readonly TreeNode[],
  deletes: readonly NodeId[],
): SvelteMap<NodeId, TreeNode> {
  // The plain map's own methods: they neither track nor make signals for the keys.
  const had = (id: NodeId): TreeNode | undefined =>
    Map.prototype.get.call(nodes, id) as TreeNode | undefined;
  let told = 0;
  for (const node of upserts) {
    const before = had(node.id);
    if (before !== undefined && before !== node) told++;
  }
  for (const id of deletes) if (had(id) !== undefined) told++;
  if (told < BULK_FROM) {
    for (const node of upserts) nodes.set(node.id, node);
    for (const id of deletes) nodes.delete(id);
    return nodes;
  }
  const next = new Map<NodeId, TreeNode>(
    Map.prototype.entries.call(nodes) as MapIterator<[NodeId, TreeNode]>,
  );
  for (const node of upserts) next.set(node.id, node);
  for (const id of deletes) next.delete(id);
  return new SvelteMap(next);
}
