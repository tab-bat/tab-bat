import { isRecord } from '../guards';
import { neverStored } from '../tree/private-list';
import { MAIN_LIST, ROOT_ID, type ListId, type NodeId, type TreeNode } from '../tree/types';

/**
 * The entries of a copy the database's upgrade kept (`UpgradeCopy` in `db.ts`), as one tree
 * for a backup: the stored tree with the lists not loaded here (parked) put back on its top
 * level, as every backup holds them (`nodesWithParked`).
 *
 * What an older version stored comes from outside (rule 4): what is no record with an id
 * and children is left out here, and the backup's own checks (`soundBackup` on restoring)
 * make the rest sound. Entries of a list that is never stored (the private windows) never
 * were in the database; should one be, it is left out all the same.
 */
export function nodesOfCopy(copy: { nodes?: unknown; parked?: unknown }): TreeNode[] {
  const nodes = (Array.isArray(copy.nodes) ? copy.nodes : []).filter(isNodeLike);
  const parked = (Array.isArray(copy.parked) ? copy.parked : []).filter(isParkedLike);
  const root = nodes.find((node) => node.id === ROOT_ID);
  const top: NodeId[] = [...(root?.children ?? []), ...parked.flatMap((list) => list.top)];
  const all: TreeNode[] = [
    ...nodes.filter((node) => node.id !== ROOT_ID),
    ...parked.flatMap((list) => list.nodes.filter(isNodeLike)),
  ];
  const byId = new Map(all.map((node) => [node.id, node]));
  // Every entry of a never-stored list and everything below it, without recursion.
  const dropped = new Set<NodeId>();
  const stack = all.filter(left).map((node) => node.id);
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (dropped.has(id)) continue;
    dropped.add(id);
    stack.push(...(byId.get(id)?.children ?? []));
  }
  const kept = all.filter((node) => !dropped.has(node.id));
  const rootNode = {
    ...(root ?? { id: ROOT_ID, type: 'root', parentId: null }),
    children: top.filter((id) => !dropped.has(id)),
  } as TreeNode;
  return [rootNode, ...kept];
}

/** Whether an entry belongs to a list that is never stored, by its own list. */
function left(node: TreeNode): boolean {
  return neverStored((node.listId ?? MAIN_LIST) as ListId);
}

function isNodeLike(value: unknown): value is TreeNode {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    Array.isArray(value.children) &&
    value.children.every((id) => typeof id === 'string')
  );
}

function isParkedLike(value: unknown): value is { top: NodeId[]; nodes: unknown[] } {
  return (
    isRecord(value) &&
    Array.isArray(value.top) &&
    value.top.every((id) => typeof id === 'string') &&
    Array.isArray(value.nodes)
  );
}
