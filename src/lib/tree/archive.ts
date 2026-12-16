/**
 * What the archive may delete. The archive keeps the last N closed windows of each list
 * and deletes older ones by itself, so it must never take what the user chose to keep:
 * a window with a name, a star, "open tabs one by one only", a note inside, a tab
 * with a note or a star, one marked "Open with the window" where that counts, or a group with
 * a star. Pure, over a node lookup.
 */
import { opensWithWindow } from './start-tabs';
import {
  isKeptWindow,
  MAIN_LIST,
  type ListId,
  type NodeId,
  type TreeNode,
  type WindowNode,
} from './types';

type Lookup = (id: NodeId) => TreeNode | undefined;

/**
 * Whether an entry inside a window was chosen to be kept: a note or a separator (an
 * archived window holds only the tabs and groups that were open), or a tab with a note
 * or a star. Such an entry stays saved when its tab or window is closed in the browser.
 */
export function isKeptEntry(node: TreeNode): boolean {
  if (node.type === 'note' || node.type === 'separator') return true;
  if (isFavoriteGroup(node)) return true;
  return node.type === 'tab' && (Boolean(node.note) || node.favoriteAt !== undefined);
}

/**
 * Whether an entry stays saved when it or its window is closed, also by the mark "Open with
 * the window" (`opensWithWindow`): a marked tab closed by mistake would be missing from its
 * window for good. `window`: the window it is in, whose modes decide whether the mark counts.
 */
export function isKeptIn(node: TreeNode, window: WindowNode | undefined): boolean {
  return isKeptEntry(node) || (node.type === 'tab' && opensWithWindow(node, window));
}

/** A tab group marked as a favourite: its window is kept whole when it is closed. */
export function isFavoriteGroup(node: TreeNode): boolean {
  return node.type === 'group' && node.favoriteAt !== undefined;
}

/** Whether a window, or something in it, was chosen to be kept: the archive never deletes it. */
export function holdsKept(get: Lookup, windowId: NodeId): boolean {
  const window = get(windowId);
  if (window?.type !== 'window') return false;
  if (isKeptWindow(window)) return true;
  // One step after another (no recursion), so that a deep window does not overflow the stack.
  const stack = [...window.children];
  while (stack.length > 0) {
    const node = get(stack.pop()!);
    if (!node) continue;
    if (isKeptIn(node, window)) return true;
    stack.push(...node.children);
  }
  return false;
}

/**
 * The archived windows beyond the size of their list, which pruning deletes: in each list
 * (or each of `lists`), the oldest beyond its size. Kept windows neither count nor go.
 * A negative size keeps all.
 */
export function archiveSurplus(
  nodes: Iterable<TreeNode>,
  get: Lookup,
  sizeOf: (listId: ListId) => number,
  lists?: ReadonlySet<ListId>,
): NodeId[] {
  const archived = [...nodes]
    .filter(
      (n): n is WindowNode & { archivedAt: number } =>
        n.type === 'window' &&
        n.archivedAt !== undefined &&
        (lists === undefined || lists.has(n.listId ?? MAIN_LIST)) &&
        !holdsKept(get, n.id),
    )
    .sort((a, b) => b.archivedAt - a.archivedAt);
  const counted = new Map<ListId, number>();
  const surplus: NodeId[] = [];
  for (const node of archived) {
    const listId = node.listId ?? MAIN_LIST;
    const count = (counted.get(listId) ?? 0) + 1;
    counted.set(listId, count);
    const size = sizeOf(listId);
    if (size >= 0 && count > Math.floor(size)) surplus.push(node.id);
  }
  return surplus;
}
