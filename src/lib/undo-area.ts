/**
 * Which of the two histories undo and redo mean in a tree view: the private one while the
 * entries chosen are in the private windows, else the normal one. Right after an action it is the
 * history that has it, wherever the user is, until the user chooses something else. Which browser
 * window is in front does not count.
 */
import { listOf } from './tree/lists';
import { neverStored } from './tree/private-list';
import { ROOT_ID, type NodeId, type TreeNode } from './tree/types';
import type { HistoryArea } from './undo-history';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

export interface UndoPlace {
  /** Where the entries are that the user chose last. */
  readonly chosen: HistoryArea;
  /** The history of the latest action, until the user chooses something else. */
  readonly acted?: HistoryArea;
}

export const UNDO_PLACE_AT_START: UndoPlace = { chosen: 'normal' };

/**
 * What happened: the user chose entries, the place changed without a choice (the view followed the
 * active tab, or the user cleared the selection), or an action was done.
 */
export type UndoPlaceEvent =
  | { type: 'chose'; area: HistoryArea }
  | { type: 'followed'; area: HistoryArea }
  | { type: 'acted'; area: HistoryArea };

export function nextUndoPlace(place: UndoPlace, event: UndoPlaceEvent): UndoPlace {
  switch (event.type) {
    case 'chose':
      return { chosen: event.area };
    case 'followed':
      // Nothing else was chosen: Ctrl+Z still means what was done just now.
      return { ...place, chosen: event.area };
    case 'acted':
      return { ...place, acted: event.area };
  }
}

/** The history in use; without private windows and private steps there is only the normal one. */
export const areaInUse = (place: UndoPlace, anyPrivate: boolean): HistoryArea =>
  anyPrivate ? (place.acted ?? place.chosen) : 'normal';

/** Where entries are: private only if all of them are in the private windows. */
export function areaOfEntries(nodes: Nodes, ids: Iterable<NodeId>): HistoryArea {
  const here = [...ids].filter((id) => nodes.has(id));
  return here.length > 0 && here.every((id) => neverStored(listOf(nodes, id)))
    ? 'private'
    : 'normal';
}

/** Whether a private window is in the tree. */
export const anyPrivateWindow = (nodes: Nodes): boolean =>
  (nodes.get(ROOT_ID)?.children ?? []).some((id) => {
    const node = nodes.get(id);
    return node?.type === 'window' && neverStored(node.listId);
  });
