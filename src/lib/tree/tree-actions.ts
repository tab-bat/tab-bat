/**
 * What the tree view's actions send to the background: pure functions from the
 * nodes and the ids an action applies to, so that they can be tested without a view. The
 * view (`TreeClient`) asks for the messages and only sends them.
 */
import type { ConfirmableMessage, FromViewMessage } from '../messages';
import { confirmed } from '../messages';
import type { PartialWindowMode } from '../settings';
import { tabsOf } from './labels';
import { listOf } from './lists';
import { neverStored } from './private-list';
import { canMove, windowOf, type DropPosition } from './rules';
import { canBeFavorite, isOpen, type NodeId, type TreeNode, type WindowNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** Whether a node counts as open; a window the browser is just closing does not. */
export function countsAsOpen(node: TreeNode): boolean {
  if (node.type === 'window' && node.closingSince !== undefined) return false;
  return isOpen(node);
}

/**
 * Whether an entry may be closed and kept: it is open, and not in the private windows,
 * which are never kept (closing one of them deletes it). The menu, the hover buttons and
 * the keys all ask this.
 */
export function closesKept(nodes: Nodes, id: NodeId): boolean {
  const node = nodes.get(id);
  return node !== undefined && countsAsOpen(node) && !neverStored(listOf(nodes, id));
}

/** What "close the other tabs and keep them" does, worked out from the tree. */
export interface OthersClosedKept {
  /** The open tabs that close and stay saved, in tree order per window. */
  close: NodeId[];
  /**
   * A kept tab per window whose tab in front is among those that close: it comes to the
   * front first, so that the browser does not bring each closing tab forward in turn.
   */
  front: NodeId[];
}

/**
 * "Close the other tabs and keep them": the given entries that are open tabs stay open; every
 * other open tab of their windows closes and stays saved in its place, pinned or not, in a
 * tab group or not. Only open tabs that may be kept count (`closesKept`): nothing is offered
 * in the private windows, which are never kept. Entries that are no open tab (a window, a
 * group, a saved tab, a note) keep nothing open and choose no window.
 */
export function othersClosedKept(nodes: Nodes, ids: readonly NodeId[]): OthersClosedKept {
  const kept = new Set(ids.filter((id) => nodes.get(id)?.type === 'tab' && closesKept(nodes, id)));
  const windows = new Map<NodeId, WindowNode>();
  for (const id of kept) {
    const window = windowOf(nodes, id);
    // A window the browser is just closing is left to that.
    if (window && countsAsOpen(window)) windows.set(window.id, window);
  }
  const close: NodeId[] = [];
  const front: NodeId[] = [];
  for (const window of windows.values()) {
    const open = tabsOf(nodes, window.id).filter((tab) => tab.chromeTabId !== null);
    const closing = open.filter((tab) => !kept.has(tab.id));
    close.push(...closing.map((tab) => tab.id));
    const keptHere = open.filter((tab) => kept.has(tab.id));
    // A window has one tab in front, so the second test holds whenever the first does; it
    // stays as a guard, so that a tab kept in front is never put behind another one.
    if (closing.some((tab) => tab.active) && !keptHere.some((tab) => tab.active)) {
      front.push(keptHere[0]!.id);
    }
  }
  return { close, front };
}

/** Saved tabs of an open window, which is then only partly open. */
export function savedTabCount(nodes: Nodes, id: NodeId): number {
  const node = nodes.get(id);
  if (node?.type !== 'window' || !countsAsOpen(node)) return 0;
  return tabsOf(nodes, id).filter((tab) => tab.chromeTabId === null).length;
}

/** Whether an open tab is in a window that works through its tabs. */
export function worksThrough(nodes: Nodes, id: NodeId): boolean {
  const node = nodes.get(id);
  if (node?.type !== 'tab' || node.chromeTabId === null) return false;
  return Boolean(windowOf(nodes, id)?.nextOnClose);
}

/**
 * Opening a node: open nodes come to the front, saved ones are opened again. A partly
 * open window also opens its saved tabs, unless the settings say otherwise. Notes and
 * separators send nothing (they are edited instead, see the view).
 */
export function openMessages(
  nodes: Nodes,
  id: NodeId,
  { partialWindow }: { partialWindow: PartialWindowMode },
): FromViewMessage[] {
  const node = nodes.get(id);
  if (!node || node.type === 'note' || node.type === 'separator' || node.type === 'root') {
    return [];
  }
  if (node.type === 'group') {
    // A group with saved tabs opens them; an open one shows its first tab.
    const tabs = tabsOf(nodes, id);
    const firstOpen = tabs.find((tab) => tab.chromeTabId !== null);
    if (tabs.some((tab) => tab.chromeTabId === null)) return [{ type: 'restore', nodeId: id }];
    return firstOpen ? [{ type: 'activate', nodeId: firstOpen.id }] : [];
  }
  if (
    savedTabCount(nodes, id) > 0 &&
    partialWindow === 'open-all' &&
    !(node.type === 'window' && node.locked)
  ) {
    return [{ type: 'open-all-tabs', nodeId: id }];
  }
  return [{ type: countsAsOpen(node) ? 'activate' : 'restore', nodeId: id }];
}

/**
 * Opening several nodes: the saved windows, tabs and groups among them open again; with
 * `unloaded`, without loading their tabs where they can.
 */
export function openManyMessages(
  nodes: Nodes,
  ids: NodeId[],
  { unloaded }: { unloaded?: boolean } = {},
): FromViewMessage[] {
  const opening = ids.filter((id) => {
    const node = nodes.get(id);
    return (
      (node?.type === 'window' || node?.type === 'tab' || node?.type === 'group') &&
      !countsAsOpen(node)
    );
  });
  // Several at once (the tabs open last, a selection): none of them is a step of reading
  // tab by tab, so the reading mark stays where it is.
  return opening.map((nodeId) => ({
    type: 'restore',
    nodeId,
    ...(unloaded === undefined ? {} : { unloaded }),
    ...(opening.length > 1 ? { together: true } : {}),
  }));
}

/** Closes the open ones among the nodes that may be kept (see `closesKept`); they stay saved. */
export function saveAndCloseMessages(nodes: Nodes, ids: NodeId[]): FromViewMessage[] {
  return ids
    .filter((id) => closesKept(nodes, id))
    .map((nodeId) => ({ type: 'save-close', nodeId }));
}

export function deleteMessages(
  ids: NodeId[],
  { withChildren = false, skipNext = false }: { withChildren?: boolean; skipNext?: boolean } = {},
): FromViewMessage[] {
  return ids.map((nodeId) => ({
    type: 'delete',
    nodeId,
    withChildren,
    ...(skipNext ? { skipNext } : {}),
  }));
}

/**
 * The Delete key: open nodes are closed (and stay saved), saved ones are deleted, and so
 * are the private windows, which are never kept.
 */
export function closeOrDeleteMessages(nodes: Nodes, ids: NodeId[]): FromViewMessage[] {
  return ids.map((nodeId) =>
    closesKept(nodes, nodeId) ? { type: 'save-close', nodeId } : { type: 'delete', nodeId },
  );
}

/** The windows among the nodes: the first, into which the others merge. */
export function mergeParts(
  nodes: Nodes,
  ids: NodeId[],
): { target: NodeId; sources: NodeId[] } | undefined {
  const [target, ...sources] = ids.filter((id) => nodes.get(id)?.type === 'window');
  return target === undefined ? undefined : { target, sources };
}

/** Merges the windows among the nodes into the first of them; see moveMessages. */
export function mergeMessages(
  nodes: Nodes,
  ids: NodeId[],
  { leave = false }: { leave?: boolean } = {},
): FromViewMessage[] {
  const parts = mergeParts(nodes, ids);
  if (!parts) return [];
  return moveMessages(parts.sources, parts.target, 'inside', { leave });
}

/**
 * The nodes that may move next to or into a target (see `canMove`), in the order to send
 * them: each node placed after the target pushes the earlier ones down, so backwards then.
 */
export function movingIds(
  nodes: Nodes,
  ids: NodeId[],
  targetId: NodeId,
  position: DropPosition,
  { alone = false }: { alone?: boolean } = {},
): NodeId[] {
  const moving = ids.filter((id) => canMove(nodes, id, targetId, position, { alone }));
  return position === 'after' ? [...moving].reverse() : moving;
}

/**
 * The moves for `movingIds`; `reopen` when they go between private and normal windows,
 * `leave` when the user agreed that they leave a private list.
 */
export function moveMessages(
  ordered: NodeId[],
  targetId: NodeId,
  position: DropPosition,
  {
    alone = false,
    reopen = false,
    leave = false,
  }: { alone?: boolean; reopen?: boolean; leave?: boolean } = {},
): FromViewMessage[] {
  return ordered.map((nodeId) => ({
    type: 'move',
    nodeId,
    targetId,
    position,
    ...(alone ? { alone } : {}),
    ...(reopen ? { reopen } : {}),
    ...(leave ? { leave } : {}),
  }));
}

/** Copies nodes next to or into a target as saved entries (Ctrl+drag). */
export function copyMessages(
  nodes: Nodes,
  ids: NodeId[],
  targetId: NodeId,
  position: DropPosition,
  { leave = false }: { leave?: boolean } = {},
): FromViewMessage[] {
  return movingIds(nodes, ids, targetId, position).map((nodeId) => ({
    type: 'copy',
    nodeId,
    targetId,
    position,
    ...(leave ? { leave } : {}),
  }));
}

/**
 * Locks the windows among the nodes, or unlocks them if all of them are locked
 * already. Undefined if there is no window among them; `suggestNext` is a single window
 * just locked that does not work through its tabs yet.
 */
export function lockChange(
  nodes: Nodes,
  ids: NodeId[],
): { message: FromViewMessage; suggestNext?: NodeId } | undefined {
  const windows = ids.map((id) => nodes.get(id)).filter((node) => node?.type === 'window');
  if (windows.length === 0) return undefined;
  const locked = windows.some((w) => !w.locked);
  const single = windows.length === 1 ? windows[0] : undefined;
  return {
    message: { type: 'set-locked', nodeIds: windows.map((w) => w.id), locked },
    ...(locked && single && !single.nextOnClose ? { suggestNext: single.id } : {}),
  };
}

/**
 * Marks the entries among the nodes that can be favourites, or takes the mark away if all
 * of them are favourites already. Empty if there is none among them.
 */
export function favoriteMessages(nodes: Nodes, ids: NodeId[]): FromViewMessage[] {
  const marked = ids
    .map((id) => nodes.get(id))
    .filter((node) => node !== undefined && canBeFavorite(node));
  if (marked.length === 0) return [];
  const favorite = marked.some((n) => n.favoriteAt === undefined);
  return [{ type: 'set-favorite', nodeIds: marked.map((n) => n.id), favorite }];
}

/** The answer to "open this many?": the request again, confirmed, or nothing. */
export function confirmOpenMessages(
  request: ConfirmableMessage | undefined,
  open: boolean,
): FromViewMessage[] {
  return open && request ? [confirmed(request)] : [];
}
