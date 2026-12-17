import { isArchivedWindow, ROOT_ID, type NodeId, type TreeNode, type WindowNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** Where a node goes relative to a target: as its sibling before or after, or into it. */
export type DropPosition = 'before' | 'after' | 'inside';

/**
 * The window a node belongs to (the node itself for a window), following parents upwards.
 * A damaged tree whose parents go round in a circle has none: no more steps than nodes.
 */
export function windowOf(nodes: Nodes, id: NodeId): WindowNode | undefined {
  let node = nodes.get(id);
  for (let steps = 0; node && steps <= nodes.size; steps++) {
    if (node.type === 'window') return node;
    node = node.parentId === null ? undefined : nodes.get(node.parentId);
  }
  return undefined;
}

function isInside(nodes: Nodes, id: NodeId, ancestorId: NodeId): boolean {
  for (let node = nodes.get(id); node && node.parentId !== null;) {
    if (node.parentId === ancestorId) return true;
    node = nodes.get(node.parentId);
  }
  return false;
}

/** Whether a node is, or holds, something that only exists in a window: tabs and groups. */
function holdsTab(nodes: Nodes, node: TreeNode): boolean {
  return (
    node.type === 'tab' ||
    node.type === 'group' ||
    node.children.some((id) => {
      const child = nodes.get(id);
      return child !== undefined && holdsTab(nodes, child);
    })
  );
}

/**
 * Whether a node may be a child of the given parent:
 * - windows only on the top level,
 * - tab groups only directly in a window,
 * - tabs only somewhere inside a window (also below tabs, groups or notes there),
 * - notes and separators anywhere, except that separators hold nothing.
 * Groups do not nest.
 */
export function canContain(nodes: Nodes, parentId: NodeId, node: TreeNode): boolean {
  const parent = nodes.get(parentId);
  if (!parent || parent.type === 'separator') return false;
  if (node.type === 'root') return false;
  if (node.type === 'window') return parent.type === 'root';
  if (node.type === 'group') return parent.type === 'window';
  if (holdsTab(nodes, node))
    return parent.type !== 'root' && windowOf(nodes, parentId) !== undefined;
  return true;
}

/**
 * Whether a new tab or window may go next to or into a target (dragging from the private
 * windows). A window dropped into a window adds its tabs to it.
 */
export function canPlaceNew(
  nodes: Nodes,
  type: 'tab' | 'window',
  targetId: NodeId,
  position: DropPosition,
): boolean {
  const target = nodes.get(targetId);
  if (!target || target.type === 'root') return false;
  if (type === 'window') {
    if (position === 'inside') return target.type === 'window';
    return target.parentId === ROOT_ID;
  }
  const parentId = position === 'inside' ? targetId : target.parentId;
  const probe = { id: '', type: 'tab', parentId, children: [] } as unknown as TreeNode;
  return parentId !== null && canContain(nodes, parentId, probe);
}

/**
 * Whether moving a node next to or into a target is allowed. A window moved into another
 * window is a merge. A section heading moves its whole section, unless it moves `alone`:
 * then it is a separator like any other and may go into windows, too. Nothing goes next to a
 * window in the archive: the archive is sorted by time, so a place there would be one in the
 * list, out of sight. Windows go there with "Move to the archive" (see `archive-drop.ts`).
 */
export function canMove(
  nodes: Nodes,
  nodeId: NodeId,
  targetId: NodeId,
  position: DropPosition,
  { alone = false }: { alone?: boolean } = {},
): boolean {
  const node = nodes.get(nodeId);
  const target = nodes.get(targetId);
  if (!node || !target || node.type === 'root' || target.type === 'root') return false;
  if (nodeId === targetId || isInside(nodes, targetId, nodeId)) return false;
  if (position !== 'inside' && isArchivedWindow(target)) return false;
  if (node.type === 'window' && target.type === 'window' && position === 'inside') return true;
  // A section moves as a whole and stays on the top level (see `sectionDropIndex`).
  if (node.type === 'separator' && node.parentId === ROOT_ID && !alone) {
    return target.parentId === ROOT_ID && position !== 'inside';
  }
  const parentId = position === 'inside' ? targetId : target.parentId;
  return parentId !== null && canContain(nodes, parentId, node);
}

/**
 * Where something new goes that is dropped at a mark: before or after the target,
 * or at the end inside it. Undefined for the root.
 */
export function placeAt(
  nodes: Nodes,
  targetId: NodeId,
  position: DropPosition,
): { parentId: NodeId; index: number } | undefined {
  const target = nodes.get(targetId);
  if (!target || target.parentId === null) return undefined;
  if (position === 'inside') return { parentId: targetId, index: target.children.length };
  const index = nodes.get(target.parentId)?.children.indexOf(targetId) ?? -1;
  if (index < 0) return undefined;
  return { parentId: target.parentId, index: position === 'before' ? index : index + 1 };
}

/**
 * Where a new note or separator goes when it is added below a row: into an expanded row
 * with children as its first child, otherwise right after the row. Without a row, at the
 * very top. Returns the parent and the index in its children.
 */
export function placeBelow(
  nodes: Nodes,
  rowId: NodeId | undefined,
): { parentId: NodeId; index: number } {
  const row = rowId === undefined ? undefined : nodes.get(rowId);
  if (!row || row.type === 'root' || row.parentId === null) return { parentId: ROOT_ID, index: 0 };
  if (row.children.length > 0 && !row.collapsed && row.type !== 'separator') {
    return { parentId: row.id, index: 0 };
  }
  const parent = nodes.get(row.parentId);
  return { parentId: row.parentId, index: (parent?.children.indexOf(row.id) ?? -1) + 1 };
}
