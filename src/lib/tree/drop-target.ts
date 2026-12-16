/**
 * Where dragged entries would land over a row (taken out of the tree row): before or
 * after the row, or into it (a window into a window merges them). The pointer's place over
 * the row decides; where the first dragged entry may not go (see `canMove`), the nearest
 * place it may go counts instead. A whole section shows where it lands, which may be
 * another row.
 */
import { closedToWindows } from './archive-drop';
import { canMove, canPlaceNew, type DropPosition } from './rules';
import { sectionLanding } from './sections';
import { ROOT_ID, type NodeId, type TreeNode } from './types';

export interface DropTarget {
  id: NodeId;
  position: DropPosition;
}

/**
 * How a row is split where "into" is allowed: a quarter for before, half for into, a
 * quarter for after (as always), or a third each (an experiment in Labs).
 */
export type DropZones = 'quarters' | 'thirds';

/** The places in order of preference for the pointer's place over a row. */
function preferredPlaces(ratio: number, inside: boolean, zones: DropZones): DropPosition[] {
  if (!inside) return ratio < 0.5 ? ['before', 'after'] : ['after', 'before'];
  const edge = zones === 'thirds' ? 1 / 3 : 0.25;
  return ratio < edge
    ? ['before', 'inside', 'after']
    : ratio > 1 - edge
      ? ['after', 'inside', 'before']
      : ['inside', ratio < 0.5 ? 'before' : 'after'];
}

/**
 * @param dragged the entries being dragged (the first one decides)
 * @param rowId the row under the pointer
 * @param ratio how far down the row the pointer is, 0 (top) to 1 (bottom)
 * @param alone with Shift: a section heading moves without its windows
 * @param zones how the row is split into before, into and after
 * @returns where they would land, or undefined if nowhere
 */
export function dropTargetFor(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  dragged: readonly NodeId[],
  rowId: NodeId,
  ratio: number,
  { alone = false, zones = 'quarters' }: { alone?: boolean; zones?: DropZones } = {},
): DropTarget | undefined {
  const draggedId = dragged[0];
  if (!nodes.has(rowId)) return undefined;
  if (draggedId === undefined || dragged.includes(rowId)) return undefined;
  if (closedToWindows(nodes, dragged, rowId)) return undefined;
  const allowed = (p: DropPosition) => canMove(nodes, draggedId, rowId, p, { alone });
  const first = nodes.get(draggedId);
  if (first?.type === 'separator' && first.parentId === ROOT_ID && !alone) {
    // A whole section: the mark shows where it lands, which may be another row.
    return allowed('before')
      ? sectionLanding(nodes, first.id, rowId, ratio < 0.5 ? 'before' : 'after')
      : undefined;
  }
  const position = preferredPlaces(ratio, allowed('inside'), zones).find(allowed);
  return position ? { id: rowId, position } : undefined;
}

/**
 * Where links dragged in from outside would land over a row: as saved tabs, so only
 * where a tab may go; into a row in its middle, else before or after it.
 */
export function linkDropTarget(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  rowId: NodeId,
  ratio: number,
): DropTarget | undefined {
  if (!nodes.has(rowId)) return undefined;
  const position = preferredPlaces(ratio, true, 'quarters').find((p) =>
    canPlaceNew(nodes, 'tab', rowId, p),
  );
  return position ? { id: rowId, position } : undefined;
}
