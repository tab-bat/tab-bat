import type { DropPosition } from './rules';
import type { NodeId, TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** One step of a rearrangement, as the view sends it (a `move` message). */
export interface Move {
  nodeId: NodeId;
  targetId: NodeId;
  position: DropPosition;
}

/**
 * The moves that flatten the hierarchy below a node: in a window or group, every
 * entry nested below a tab or note comes up to the window's (or group's) own level, in list
 * order; groups stay and are flattened inside. Below a tab or note, its descendants come up
 * right after it. Only nested entries move. Empty if there is nothing nested.
 */
export function flattenMoves(nodes: Nodes, id: NodeId): Move[] {
  const node = nodes.get(id);
  if (!node || node.type === 'root') return [];
  const moves: Move[] = [];
  // Everything below a node in list order, without going into groups.
  const below = (parentId: NodeId): NodeId[] =>
    (nodes.get(parentId)?.children ?? []).flatMap((childId) => [
      childId,
      ...(nodes.get(childId)?.type === 'group' ? [] : below(childId)),
    ]);
  // Each nested entry goes right after the one before it, which is in place already.
  const chain = (items: NodeId[], parentId: NodeId) => {
    for (const [index, item] of items.entries()) {
      if (index > 0 && nodes.get(item)?.parentId !== parentId) {
        moves.push({ nodeId: item, targetId: items[index - 1]!, position: 'after' });
      }
    }
  };
  if (node.type === 'window' || node.type === 'group') {
    const items = below(id);
    chain(items, id);
    for (const item of items) {
      if (nodes.get(item)?.type === 'group') moves.push(...flattenMoves(nodes, item));
    }
  } else if (node.parentId !== null) {
    chain([id, ...below(id)], node.parentId);
  }
  return moves;
}

/**
 * Where entries go to be first or last among their siblings: before the first or
 * after the last sibling that is not moving itself. On the top level, archived windows do
 * not count, so "last" is the end of the main list. Undefined if they are there already.
 */
export function edgeTarget(
  nodes: Nodes,
  ids: NodeId[],
  edge: 'start' | 'end',
): { targetId: NodeId; position: DropPosition } | undefined {
  const parentId = nodes.get(ids[0] ?? '')?.parentId;
  if (parentId === null || parentId === undefined) return undefined;
  const siblings = (nodes.get(parentId)?.children ?? []).filter((id) => {
    const node = nodes.get(id);
    return node && !(node.type === 'window' && node.archivedAt !== undefined);
  });
  const moving = new Set(ids);
  const others = siblings.filter((id) => !moving.has(id));
  const target = edge === 'start' ? others[0] : others.at(-1);
  if (target === undefined) return undefined;
  // Already there: the moving entries are the first (or last) ones.
  const index = siblings.indexOf(target);
  const already =
    edge === 'start'
      ? siblings.slice(0, index).every((id) => moving.has(id)) && index === moving.size
      : siblings.slice(index + 1).every((id) => moving.has(id)) &&
        siblings.length - 1 - index === moving.size;
  if (already) return undefined;
  return { targetId: target, position: edge === 'start' ? 'before' : 'after' };
}
