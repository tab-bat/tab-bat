import { listTop, segmentOf } from './lists';
import {
  MAIN_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type SeparatorNode,
  type TreeNode,
} from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

const isArchived = (node: TreeNode | undefined) =>
  node?.type === 'window' && node.archivedAt !== undefined;

/**
 * The entries of the main list (top level, without archived windows) that belong to a
 * section: everything after its separator up to the next separator on the top level.
 */
export function sectionMembers(nodes: Nodes, separatorId: NodeId): NodeId[] {
  // Sections never reach into another list.
  const top = listTop(nodes, separatorId);
  const start = top.indexOf(separatorId);
  if (start === -1) return [];
  const members: NodeId[] = [];
  for (const id of top.slice(start + 1)) {
    const node = nodes.get(id);
    if (node?.type === 'separator') break;
    if (node && !isArchived(node)) members.push(id);
  }
  return members;
}

/** The section separator a top-level entry belongs to, if any. */
export function sectionOf(nodes: Nodes, id: NodeId): SeparatorNode | undefined {
  const top = listTop(nodes, id);
  for (let i = top.indexOf(id) - 1; i >= 0; i--) {
    const node = nodes.get(top[i]!);
    if (node?.type === 'separator') return node;
  }
  return undefined;
}

/** Top-level entries hidden because their section is collapsed. */
export function hiddenBySections(nodes: Nodes): Set<NodeId> {
  const hidden = new Set<NodeId>();
  let collapsed = false;
  let list: ListId | undefined;
  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    const node = nodes.get(id);
    // A new list starts outside any section.
    const nodeList = node?.listId ?? MAIN_LIST;
    if (nodeList !== list) collapsed = false;
    list = nodeList;
    if (node?.type === 'separator') collapsed = Boolean(node.collapsed);
    else if (collapsed) hidden.add(id);
  }
  return hidden;
}

/**
 * Where new windows of a list go on the top level: at the end of the list's entries before
 * its first section, so that they do not land in a section; an index into the whole top
 * level (the entries of a list stand together).
 */
export function newWindowIndex(
  nodes: Nodes,
  listId: ListId = MAIN_LIST,
  order: readonly ListId[] = [],
): number {
  const { start, end } = segmentOf(nodes, listId, order);
  const top = (nodes.get(ROOT_ID)?.children ?? []).slice(start, end);
  const first = top.findIndex((id) => nodes.get(id)?.type === 'separator');
  return first === -1 ? end : start + first;
}

/**
 * A section as one block of the top level: its separator and everything up to the next
 * separator, archived windows included, so that a moved section keeps all of it.
 */
export function sectionBlock(nodes: Nodes, separatorId: NodeId): NodeId[] {
  const top = listTop(nodes, separatorId);
  const start = top.indexOf(separatorId);
  if (start === -1) return [];
  const end = top.findIndex((id, i) => i > start && nodes.get(id)?.type === 'separator');
  return top.slice(start, end === -1 ? undefined : end);
}

/**
 * Where a dragged section would land, as a row of the main list to show the drop mark at:
 * before the next section's separator, or after the last entry. Undefined if it would not
 * move or there is nowhere to put it.
 */
export function sectionLanding(
  nodes: Nodes,
  separatorId: NodeId,
  targetId: NodeId,
  position: 'before' | 'after' | 'inside',
): { id: NodeId; position: 'before' | 'after' } | undefined {
  const index = sectionDropIndex(nodes, separatorId, targetId, position);
  if (index === undefined) return undefined;
  const block = new Set(sectionBlock(nodes, separatorId));
  const top = listTop(nodes, separatorId).filter((id) => !block.has(id));
  // Where the section is now: dropping it there changes nothing.
  const all = listTop(nodes, separatorId);
  if (index === all.indexOf(separatorId)) return undefined;
  const next = top[index];
  if (next !== undefined) return { id: next, position: 'before' };
  const last = top.findLast((id) => !isArchived(nodes.get(id)));
  return last === undefined ? undefined : { id: last, position: 'after' };
}

/**
 * Where a section goes when it is dropped on a row, as an index into the top level without
 * the section itself. Sections stay whole: a section dropped before another section's
 * separator goes before that section, dropped anywhere else in a section it goes after the
 * whole section, and dropped on an entry outside any section it becomes the first section.
 * Rows inside windows count as their window. Returns undefined for a drop on itself.
 */
export function sectionDropIndex(
  nodes: Nodes,
  separatorId: NodeId,
  targetId: NodeId,
  position: 'before' | 'after' | 'inside',
): number | undefined {
  const block = new Set(sectionBlock(nodes, separatorId));
  let topId: NodeId | undefined = targetId;
  for (let node = nodes.get(targetId); node && node.parentId !== ROOT_ID;) {
    topId = node.parentId ?? undefined;
    node = topId === undefined ? undefined : nodes.get(topId);
  }
  if (topId === undefined || block.has(topId)) return undefined;
  // Within its own list only; the index counts in that list.
  const top = listTop(nodes, separatorId).filter((id) => !block.has(id));
  const index = top.indexOf(topId);
  if (index === -1) return undefined;
  const isSeparator = (id: NodeId) => nodes.get(id)?.type === 'separator';
  if (isSeparator(topId) && position === 'before') return index;
  // After the section the row belongs to; for a row outside any section, that is before
  // the first section.
  const nextSeparator = top.findIndex((id, i) => i > index && isSeparator(id));
  return nextSeparator === -1 ? top.length : nextSeparator;
}
