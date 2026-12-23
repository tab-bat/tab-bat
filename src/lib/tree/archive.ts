/**
 * What goes into the archive by hand ("Move to the archive") and what the archive may delete.
 * The archive keeps the last N closed windows of each list
 * and deletes older ones by itself, so it must never take what the user chose to keep:
 * a window with a name, a star, "open tabs one by one only", a note inside, a tab
 * with a note or a star, one marked "Open with the window" where that counts, or a group with
 * a star. Pure, over a node lookup.
 */
import { neverStored } from './private-list';
import { opensWithWindow } from './start-tabs';
import {
  isArchivedWindow,
  isKeptInArchive,
  isOpen,
  MAIN_LIST,
  ROOT_ID,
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

/**
 * Whether a window, or something in it, was chosen to be kept: the archive never deletes it.
 * By marks every device knows only, as each device prunes the archive (`isKeptInArchive`).
 */
export function holdsKept(get: Lookup, windowId: NodeId): boolean {
  const window = get(windowId);
  if (window?.type !== 'window') return false;
  if (isKeptInArchive(window)) return true;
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

/** Whether a window, or a tab in it, is open in this browser (a group is by its tabs). */
function holdsOpen(get: Lookup, id: NodeId): boolean {
  const stack = [id];
  while (stack.length > 0) {
    const node = get(stack.pop()!);
    if (!node) continue;
    if (node.type !== 'group' && isOpen(node)) return true;
    stack.push(...node.children);
  }
  return false;
}

/**
 * The archived windows beyond the size of their list, which pruning deletes: in each list
 * (or each of `lists`), the oldest beyond its size. Kept windows neither count nor go, nor
 * does one that is open or holds something open: it should not have the mark, and deleted, its
 * entries would be gone while the browser still shows them.
 * A negative size keeps all. `first`: windows that count as the newest whatever their time
 * says (just moved there by hand, while the clock of another device runs ahead).
 */
export function archiveSurplus(
  nodes: Iterable<TreeNode>,
  get: Lookup,
  sizeOf: (listId: ListId) => number,
  lists?: ReadonlySet<ListId>,
  first: ReadonlySet<NodeId> = new Set(),
): NodeId[] {
  const archived = [...nodes]
    .filter(
      (n): n is WindowNode & { archivedAt: number } =>
        n.type === 'window' &&
        n.archivedAt !== undefined &&
        (lists === undefined || lists.has(n.listId ?? MAIN_LIST)) &&
        !holdsOpen(get, n.id) &&
        !holdsKept(get, n.id),
    )
    .sort(
      (a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || b.archivedAt - a.archivedAt,
    );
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

/**
 * Whether "Move to the archive" is offered for an entry: a window of the list, open or saved,
 * that is not in the archive yet. Not a private window (nothing of it is kept), nor one
 * without entries (an empty window does not stay in the archive, so its name would be gone),
 * nor one of a list whose archive is switched off: it would delete the window.
 */
export function canArchive(get: Lookup, id: NodeId, sizeOf: (listId: ListId) => number): boolean {
  const node = get(id);
  if (node?.type !== 'window' || node.parentId !== ROOT_ID) return false;
  if (node.archivedAt !== undefined || node.children.length === 0) return false;
  const listId = node.listId ?? MAIN_LIST;
  return !neverStored(listId) && sizeOf(listId) !== 0;
}

/**
 * Which of these windows go into the archive by hand, and which stay because the archive of
 * their list keeps fewer than were chosen (`full`): the ones beyond its size would be deleted
 * right there. Windows the archive never deletes do not count. The order given decides, so the
 * last ones stay. Anything that cannot go there (`canArchive`) is in neither.
 */
export function intoArchive(
  get: Lookup,
  ids: readonly NodeId[],
  sizeOf: (listId: ListId) => number,
): { go: NodeId[]; full: NodeId[] } {
  const go: NodeId[] = [];
  const full: NodeId[] = [];
  const counted = new Map<ListId, number>();
  for (const id of new Set(ids)) {
    if (!canArchive(get, id, sizeOf)) continue;
    if (holdsKept(get, id)) {
      go.push(id);
      continue;
    }
    const listId = get(id)?.listId ?? MAIN_LIST;
    const size = sizeOf(listId);
    const count = (counted.get(listId) ?? 0) + 1;
    if (size >= 0 && count > Math.floor(size)) {
      full.push(id);
      continue;
    }
    counted.set(listId, count);
    go.push(id);
  }
  return { go, full };
}

/**
 * Whether a step's change of a window can be what left it removable: new, it had entries, it
 * was not in the archive, or something kept it there. Not a change of a window that was empty
 * in the archive before (folded, moved): that can be one waiting for its entries from elsewhere.
 */
function madeRemovable(before: TreeNode | null): boolean {
  if (before === null) return true;
  if (before.type !== 'window') return false;
  return before.children.length > 0 || before.archivedAt === undefined || isKeptInArchive(before);
}

/**
 * The archived windows that a step emptied: in the archive, nothing left in them, not kept by
 * themselves (`isKeptInArchive`), and the step took something out of it or made it so
 * (`madeRemovable`).
 * They would only stand there empty. One that is empty because of what another device sent
 * (its entries deleted there, or not readable yet) is not among them: removed here, its
 * deletion would go out newer than everything and outlast that device taking its own back.
 * `step`: the changed entries as they were before it.
 */
export function emptiedArchived(
  step: ReadonlyMap<NodeId, TreeNode | null>,
  nodes: ReadonlyMap<NodeId, TreeNode>,
): NodeId[] {
  const touched = new Set<NodeId>();
  for (const [id, before] of step) {
    if (madeRemovable(before)) touched.add(id);
    if (before?.parentId) touched.add(before.parentId);
  }
  return [...touched].filter((id) => {
    const node = nodes.get(id);
    return (
      isArchivedWindow(node) &&
      node.parentId === ROOT_ID &&
      node.children.length === 0 &&
      !isKeptInArchive(node)
    );
  });
}

/**
 * The archived windows that a step took the last thing from which had kept them (a name, a mark,
 * the note of a tab): they count as archived now. By the time they went there they could be
 * the oldest, and the next window closed would push them out right after a name was cleared.
 * `step`: the changed entries as they were before it.
 */
export function keptNoLonger(
  step: ReadonlyMap<NodeId, TreeNode | null>,
  nodes: ReadonlyMap<NodeId, TreeNode>,
): NodeId[] {
  const before: Lookup = (id) => (step.has(id) ? (step.get(id) ?? undefined) : nodes.get(id));
  const after: Lookup = (id) => nodes.get(id);
  const windows = new Set<NodeId>();
  for (const id of step.keys()) {
    for (const get of [before, after]) {
      let top = get(id);
      while (top?.parentId && top.parentId !== ROOT_ID) top = get(top.parentId);
      if (top?.type === 'window') windows.add(top.id);
    }
  }
  return [...windows].filter((id) => {
    const then = before(id);
    const now = after(id);
    if (then?.type !== 'window' || now?.type !== 'window') return false;
    if (then.archivedAt === undefined || now.archivedAt !== then.archivedAt) return false;
    return holdsKept(before, id) && !holdsKept(after, id);
  });
}
