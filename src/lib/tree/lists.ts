/**
 * Several lists in one tree: every entry on the top level carries the id of its
 * list; whatever is below it belongs to the same list. The order within a list is the
 * order on the top level, taken for that list only.
 *
 * Everything here is pure.
 */
import { notFarAhead } from '../limits';
import type { NewNode, Tree } from './tree';
import {
  isArchivedWindow,
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
} from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/**
 * The lists without one whose id means something else here (the private windows, the
 * root), however it got into the settings: such an id is never a list. A list with another
 * unusual id stays (with its entries); the sync leaves it out.
 */
export function withoutReserved(lists: readonly ListInfo[]): ListInfo[] {
  return lists.filter((list) => list.id !== PRIVATE_LIST && list.id !== ROOT_ID);
}

/**
 * A list without the mark of its import (`restoredFrom`): as a round leaves it once it decided
 * on it, and as it goes into a backup.
 */
export function settled(list: ListInfo): ListInfo {
  if (list.restoredFrom === undefined) return list;
  const rest = { ...list };
  delete rest.restoredFrom;
  return rest;
}

/** A list: its id and name. What holds per computer (loaded or not) is kept elsewhere. */
export interface ListInfo {
  id: ListId;
  name: string;
  /** When its name (or other properties) last changed, to agree across devices. */
  updatedAt?: number;
  /**
   * Made here by an import (a restore of a backup) and not out yet: the ids its entries had
   * in the file. Device-only, until the next round: a deletion mark found for the list then
   * counts for less than the import, and what the list held under these ids goes
   * (`src/lib/lists/restored.ts`).
   */
  restoredFrom?: NodeId[];
  /** How many closed windows its archive keeps; missing: the setting for all. */
  archiveSize?: number;
  /**
   * Private: its own key, kept on this device; only devices with it see the list. In
   * the places its name and entries are sealed with that key.
   */
  private?: boolean;
  /**
   * A private list whose windows open as private windows: stored and synced like any
   * list (encrypted), but its tabs live in private windows.
   */
  openPrivately?: boolean;
  /**
   * Only its entries were found at a start, not its description (see `lists/lists-at-start.ts`):
   * private until a storage location tells what it is or the user decides. Nothing of it goes out.
   */
  lost?: boolean;
}

/**
 * A change of the lists asked for on the settings page. The background makes it on the lists
 * it has, the only writer of the whole array: the page's copy may lack a list that just
 * arrived, and writing that copy back would read as that list deleted here.
 */
export type ListEdit =
  | { kind: 'create'; id: ListId; name: string; archiveSize: number }
  | { kind: 'rename'; listId: ListId; name: string }
  | { kind: 'archive'; listId: ListId; size: number }
  | { kind: 'open-privately'; listId: ListId; on: boolean }
  | { kind: 'move-up'; listId: ListId };

/**
 * The time of a change made here to something stamped `before` (a list's description, a
 * deletion it answers): newer than it, also when `before` came from a clock ahead of this
 * one. With only this device's now such a change was older than what it changed, and lost
 * to it on every device. A `before` further ahead than the bound counts as now.
 */
export function stampAfter(now: number, before: number | undefined): number {
  return before === undefined ? now : Math.max(now, notFarAhead(before, now) + 1);
}

/**
 * The lists after an edit, with the time of the change on the list it changed (the newest
 * wins across devices; `stampAfter`). A list that is gone, or an edit that does not fit,
 * changes nothing.
 */
export function editLists(lists: readonly ListInfo[], edit: ListEdit, now: number): ListInfo[] {
  if (edit.kind === 'create') {
    const name = edit.name.trim();
    if (!name || !edit.id || lists.some((list) => list.id === edit.id)) return [...lists];
    if (validArchiveSize(edit.archiveSize) === undefined) return [...lists];
    return [...lists, { id: edit.id, name, archiveSize: edit.archiveSize, updatedAt: now }];
  }
  const index = lists.findIndex((list) => list.id === edit.listId);
  if (index < 0) return [...lists];
  const list = lists[index]!;
  let next: ListInfo;
  switch (edit.kind) {
    case 'move-up': {
      if (index === 0) return [...lists];
      const moved = [...lists];
      [moved[index - 1], moved[index]] = [list, moved[index - 1]!];
      return moved;
    }
    case 'rename': {
      const name = edit.name.trim();
      if (!name || name === list.name) return [...lists];
      next = { ...list, name, updatedAt: stampAfter(now, list.updatedAt) };
      break;
    }
    case 'archive':
      // A number of windows, or -1: unlimited.
      if (validArchiveSize(edit.size) === undefined) return [...lists];
      next = { ...list, archiveSize: edit.size, updatedAt: stampAfter(now, list.updatedAt) };
      break;
    case 'open-privately':
      next = { ...list, updatedAt: stampAfter(now, list.updatedAt) };
      // Only a private list opens privately.
      if (edit.on && list.private) next.openPrivately = true;
      else delete next.openPrivately;
      break;
  }
  return lists.map((l, i) => (i === index ? next : l));
}

/** An archive size as a list may hold it (a number of windows, or -1: all), or undefined. */
export function validArchiveSize(size: unknown): number | undefined {
  return Number.isSafeInteger(size) && (size as number) >= -1 ? (size as number) : undefined;
}

/** How many windows an archive size keeps: a negative or missing size keeps all. */
const archiveKeeps = (size: number | undefined) =>
  size === undefined || size < 0 ? Infinity : size;

/** The lists whose archive keeps fewer windows after than before (a new list shrinks none). */
export function shrunkArchives(before: readonly ListInfo[], after: readonly ListInfo[]): ListId[] {
  return after.flatMap((list) => {
    const old = before.find((l) => l.id === list.id);
    return old !== undefined && archiveKeeps(list.archiveSize) < archiveKeeps(old.archiveSize)
      ? [list.id]
      : [];
  });
}

/** The entry on the top level that a node is in (or itself). */
export function topLevelOf(nodes: Nodes, id: NodeId): TreeNode | undefined {
  let node = nodes.get(id);
  while (node && node.parentId !== ROOT_ID) {
    if (node.parentId === null) return undefined;
    node = nodes.get(node.parentId);
  }
  return node;
}

/** The list a node belongs to. */
export function listOf(nodes: Nodes, id: NodeId): ListId {
  return topLevelOf(nodes, id)?.listId ?? MAIN_LIST;
}

/** The entries on the top level of a list, in their order. */
export function topLevelIn(nodes: Nodes, listId: ListId): NodeId[] {
  return (nodes.get(ROOT_ID)?.children ?? []).filter(
    (id) => (nodes.get(id)?.listId ?? MAIN_LIST) === listId,
  );
}

/**
 * What "Move all windows to ›" and "Copy all windows to ›" take: the list's entries on the
 * top level outside the archive (saved and open windows, section headings, notes), in their
 * order, as a selection of them all dragged onto a list's head. The archive stays with its
 * list: its size there decides how long the windows are kept, and another list's smaller
 * archive would delete the oldest at the next window that closes.
 */
export function wholeList(nodes: Nodes, listId: ListId): NodeId[] {
  return topLevelIn(nodes, listId).filter((id) => !isArchivedWindow(nodes.get(id)));
}

/**
 * The lists that entries can be moved or copied into from a menu, as onto a list's head: the
 * active lists (`active`, without the read-only ones and the private windows) other than the
 * one all of them are in. Only entries on the top level go to another list, and not from
 * the archive; for anything else there is none.
 */
export function listTargets(
  nodes: Nodes,
  ids: readonly NodeId[],
  active: readonly ListInfo[],
): ListInfo[] {
  if (ids.length === 0) return [];
  const top = ids.map((id) => nodes.get(id));
  if (top.some((node) => node?.parentId !== ROOT_ID || isArchivedWindow(node))) return [];
  const from = new Set(top.map((node) => node?.listId ?? MAIN_LIST));
  const [only] = from;
  return active.filter(
    (list) => list.id !== PRIVATE_LIST && !(from.size === 1 && list.id === only),
  );
}

/**
 * Makes the list of every entry explicit: entries on the top level get their list (the
 * first one if they had none), entries below drop theirs. Gives the number changed. Run on
 * start and after moves, so that `listId` always tells the truth on the top level.
 */
export function settleLists(
  tree: Tree,
  fallback: ListId = MAIN_LIST,
  /** The lists that may be in the tree; an entry of another one goes to the fallback. */
  known?: ReadonlySet<ListId>,
): number {
  let changed = 0;
  for (const node of tree.all()) {
    if (node.type === 'root') continue;
    if (node.parentId === ROOT_ID) {
      if (node.listId === undefined || (known !== undefined && !known.has(node.listId))) {
        tree.update(node.id, { listId: fallback });
        changed++;
      }
    } else if (node.listId !== undefined) {
      tree.update(node.id, { listId: undefined });
      changed++;
    }
  }
  return changed;
}

/**
 * The list a node lands in when it goes next to or into a target: next to an entry on the
 * top level, that entry's list; else the list of what it lands in.
 */
export function listAt(nodes: Nodes, targetId: NodeId): ListId {
  return listOf(nodes, targetId);
}

/**
 * Where a list's entries stand among the top level: they stand together (see
 * `groupLists`), from `start` up to (not including) `end`. An empty list sits where it
 * would go by the order of the lists.
 */
export function segmentOf(
  nodes: Nodes,
  listId: ListId,
  order: readonly ListId[] = [],
): { start: number; end: number } {
  const top = nodes.get(ROOT_ID)?.children ?? [];
  const listOfTop = (id: NodeId) => nodes.get(id)?.listId ?? MAIN_LIST;
  const first = top.findIndex((id) => listOfTop(id) === listId);
  if (first !== -1) {
    let end = first;
    while (end < top.length && listOfTop(top[end]!) === listId) end++;
    return { start: first, end };
  }
  // Empty: before the first entry of a list that comes later.
  const rank = (id: ListId) => {
    const at = order.indexOf(id);
    return at === -1 ? order.length : at;
  };
  const after = top.findIndex((id) => rank(listOfTop(id)) > rank(listId));
  const at = after === -1 ? top.length : after;
  return { start: at, end: at };
}

/** The top level of the list a node is in: the entries of that list, in order. */
export function listTop(nodes: Nodes, id: NodeId): NodeId[] {
  return topLevelIn(nodes, listOf(nodes, id));
}

/**
 * Keeps the entries of each list together on the top level, lists in the given order
 * (unknown lists after them), the order within each list unchanged. Gives whether it changed.
 */
export function groupLists(tree: Tree, order: readonly ListId[] = []): boolean {
  const top = tree.root.children;
  const rank = (id: NodeId) => {
    const listId = tree.get(id)?.listId ?? MAIN_LIST;
    const at = order.indexOf(listId);
    return at === -1 ? order.length : at;
  };
  // Lists not in the order keep the order of their first entry among themselves.
  const firstSeen = new Map<ListId, number>();
  top.forEach((id, i) => {
    const listId = tree.get(id)?.listId ?? MAIN_LIST;
    if (!firstSeen.has(listId)) firstSeen.set(listId, i);
  });
  const sorted = top
    .map((id, i) => ({ id, i }))
    .sort(
      (a, b) =>
        rank(a.id) - rank(b.id) ||
        firstSeen.get(tree.get(a.id)?.listId ?? MAIN_LIST)! -
          firstSeen.get(tree.get(b.id)?.listId ?? MAIN_LIST)! ||
        a.i - b.i,
    )
    .map(({ id }) => id);
  if (sorted.every((id, i) => id === top[i])) return false;
  tree.reorderChildren(ROOT_ID, sorted);
  return true;
}

/** A list taken out of the tree: its top level in order and all its nodes. */
export interface Parked {
  listId: ListId;
  top: NodeId[];
  nodes: TreeNode[];
}

/**
 * Takes a list out of the tree (a list that is not loaded here). The caller makes
 * sure nothing of it is open in the browser.
 */
export function parkList(tree: Tree, listId: ListId): Parked {
  const top = topLevelIn(tree.map, listId);
  const nodes: TreeNode[] = [];
  for (const id of top) {
    const node = tree.require(id);
    nodes.push(structuredClone(node), ...tree.descendantsOf(id).map((n) => structuredClone(n)));
  }
  for (const id of top) tree.remove(id);
  return { listId, top, nodes };
}

/** Puts a parked list back into the tree, where the list belongs on the top level. */
export function unparkList(tree: Tree, parked: Parked, order: readonly ListId[] = []): void {
  const byId = new Map(parked.nodes.map((node) => [node.id, node]));
  const put = (id: NodeId, parentId: NodeId, index?: number) => {
    const node = byId.get(id);
    if (!node || tree.get(id)) return;
    const fields: Record<string, unknown> = { ...node };
    delete fields.parentId;
    delete fields.children;
    tree.insert(fields as unknown as NewNode, parentId, index);
    for (const child of node.children) put(child, id);
  };
  let at = segmentOf(tree.map, parked.listId, order).end;
  for (const id of parked.top) {
    const before = tree.root.children.length;
    put(id, ROOT_ID, at);
    if (tree.root.children.length > before) at++;
  }
}

/**
 * Deletions a start finds unfinished: the list's entries are out of the tree and marked as
 * deleting (`deleting`), what came after may not be written. Each is finished (`finish`): its
 * entries never go back into the tree, where they would be without their list and taken
 * into another one. Only if that left no list at all do the marked lists still in the lists
 * stay, with their entries (`keep`): a device needs a list.
 */
export function unfinishedDeletions(
  parked: readonly { listId: ListId; deleting?: boolean }[],
  lists: readonly ListInfo[],
): { finish: ListId[]; keep: ListId[] } {
  const marked = new Set(parked.filter((list) => list.deleting === true).map((l) => l.listId));
  if (marked.size === 0 || lists.some((list) => !marked.has(list.id))) {
    return { finish: [...marked], keep: [] };
  }
  const listed = new Set(lists.map((list) => list.id));
  return {
    finish: [...marked].filter((id) => !listed.has(id)),
    keep: [...marked].filter((id) => listed.has(id)),
  };
}
