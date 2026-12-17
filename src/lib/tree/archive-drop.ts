/**
 * What the archive does with dragged entries (and those on the move with Ctrl+X). It is one place
 * for windows, its heading and everything below it: they go to its top, as it is sorted by time,
 * the same as with "Move to the archive". Tabs, notes and sections are not taken by the archive
 * itself; a tab or a note goes into a window there as into any other. Pure, over a node lookup.
 */
import { intoArchive } from './archive';
import { inArchive } from './selection';
import type { ListId, NodeId, TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** Whether windows are among the dragged entries: then the archive is one place (or none). */
export function dragsWindow(nodes: Nodes, dragged: readonly NodeId[]): boolean {
  return dragged.some((id) => nodes.get(id)?.type === 'window');
}

/**
 * The dragged windows that go to the archive when dropped on it, as the menu picks them among
 * several selected entries and as many as find room (`intoArchive`), so that the label promises
 * what happens; the others stay where they are. Empty: it takes nothing (private or
 * archived windows, a list without an archive, or a copy, which would be one more window that
 * nobody closed). Undefined: no window is dragged, so each row there decides for itself.
 */
export function archiveDrop(
  nodes: Nodes,
  dragged: readonly NodeId[],
  sizeOf: (listId: ListId) => number,
  { copy = false }: { copy?: boolean } = {},
): NodeId[] | undefined {
  if (!dragsWindow(nodes, dragged)) return undefined;
  return copy ? [] : intoArchive((id) => nodes.get(id), dragged, sizeOf).go;
}

/**
 * Whether a row is no place of its own for the dragged entries because it is in the archive and a
 * window is dragged: dropped into a window there, it would be merged into one the archive deletes
 * some day.
 */
export function closedToWindows(nodes: Nodes, dragged: readonly NodeId[], rowId: NodeId): boolean {
  return dragsWindow(nodes, dragged) && inArchive(nodes, rowId);
}
