/**
 * Chrome's split view: two tabs shown side by side. In the tree they stand as a
 * pair of neighbours on one level, never one below the other.
 */
import type { Tree } from './tree';
import type { NodeId, TreeNode } from './types';

/**
 * Puts the two tabs of a split view next to each other when one is the first child of the
 * other (Chrome opens the second from the first): the child comes up right after its
 * parent and takes the parent's other children along, so the order stays the same.
 * Whether anything changed.
 */
export function pairSplit(tree: Tree, oneId: NodeId, otherId: NodeId): boolean {
  const one = tree.get(oneId);
  const other = tree.get(otherId);
  if (!one || !other) return false;
  const [parent, child] =
    other.parentId === oneId ? [one, other] : one.parentId === otherId ? [other, one] : [];
  if (!parent || !child || parent.children[0] !== child.id || parent.parentId === null) {
    return false;
  }
  const grand = tree.require(parent.parentId);
  tree.move(child.id, grand.id, grand.children.indexOf(parent.id) + 1);
  for (const rest of [...tree.require(parent.id).children]) tree.move(rest, child.id);
  return true;
}

/** The other tab of a split view, when the two stand next to each other on one level. */
export function splitNeighbour(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  id: NodeId,
  partnerId: NodeId | undefined,
): 'next' | 'previous' | undefined {
  const node = nodes.get(id);
  if (partnerId === undefined || node?.parentId == null) return undefined;
  const siblings = nodes.get(node.parentId)?.children ?? [];
  const at = siblings.indexOf(id);
  if (siblings[at + 1] === partnerId) return 'next';
  if (siblings[at - 1] === partnerId) return 'previous';
  return undefined;
}
