/**
 * Whether an import may take the place of the first list a fresh install made for itself.
 *
 * Moving to another build (the store version) means: install, import the export "each into
 * its list". When the export holds no list with the first list's id (the first list was
 * deleted in the old build), the new install's own first list would stay next to the
 * imported ones, empty. This decides, from the state as it is right after the import,
 * whether the imported list takes its place: the default for new windows goes there, the
 * windows the browser has open and nobody touched go along, and the first list is left out
 * of the lists. Nothing of the first list is deleted: it holds nothing but those windows.
 *
 * In doubt it stays: every condition below has to hold, and each one failing keeps it.
 */
import type { ListStatus } from '../settings';
import type { ListInfo } from '../tree/lists';
import { staysWhenClosed } from '../tree/start-windows';
import { MAIN_LIST, ROOT_ID, type ListId, type NodeId, type TreeNode } from '../tree/types';

export interface FirstListInput {
  /** The lists here, in their order, as they are now. */
  lists: readonly ListInfo[];
  /** A list's status here (`active`: in the tree). */
  statusOf: (id: ListId) => ListStatus;
  /** Whether a list's entries are stored apart from the tree here (not loaded). */
  parked: (id: ListId) => boolean;
  /** Whether a list is private here, or opens private windows. */
  isPrivate: (id: ListId) => boolean;
  /** The names the first list gets at the first start, in every language. */
  defaultNames: readonly string[];
  /** The lists the import made here. */
  made: readonly ListId[];
  /** The whole tree, as it is now. */
  nodes: ReadonlyMap<NodeId, TreeNode>;
  /**
   * Whether this device has or had a storage location (set up, switched off or not, or a
   * list record from one): other devices may then know the first list.
   */
  storageInUse: boolean;
}

/** Why the first list stays; for the diagnostic log. */
export type KeepReason =
  | 'no-first-list'
  | 'not-active'
  | 'private'
  | 'renamed'
  | 'storage'
  | 'not-empty'
  | 'no-imported-list';

export type FirstListStep =
  | { take: false; reason: KeepReason }
  /** The imported list `into` takes its place; the open windows `move` go there. */
  | { take: true; into: ListId; move: NodeId[] };

/** A tab as the browser has it open, with nothing of the user's on it. */
function untouchedOpenTab(node: TreeNode): boolean {
  return (
    node.type === 'tab' &&
    node.chromeTabId !== null &&
    !node.note &&
    node.favoriteAt === undefined &&
    node.keptAt === undefined &&
    !node.collapsed
  );
}

/**
 * A window the browser has open and nobody touched: no name, star, lock or "next on close",
 * not folded, not closing, and nothing in it but open tabs without a note, star or "kept".
 * Every other entry (a saved or archived window, a note, a section, a group) is the user's.
 */
function untouchedOpenWindow(node: TreeNode, nodes: ReadonlyMap<NodeId, TreeNode>): boolean {
  if (node.type !== 'window' || node.chromeWindowId === null) return false;
  if (staysWhenClosed(nodes, node) || node.nextOnClose !== undefined || node.collapsed)
    return false;
  if (node.archivedAt !== undefined || node.closingSince !== undefined) return false;
  const below = [...node.children];
  while (below.length > 0) {
    const child = nodes.get(below.pop()!);
    if (!child || !untouchedOpenTab(child)) return false;
    below.push(...child.children);
  }
  return true;
}

/** The top-level entries of a list. */
function entriesOf(listId: ListId, nodes: ReadonlyMap<NodeId, TreeNode>): TreeNode[] {
  return (nodes.get(ROOT_ID)?.children ?? []).flatMap((id) => {
    const node = nodes.get(id);
    return node && (node.listId ?? MAIN_LIST) === listId ? [node] : [];
  });
}

export function firstListStep(input: FirstListInput): FirstListStep {
  const { lists, statusOf, parked, isPrivate, nodes } = input;
  const keep = (reason: KeepReason): FirstListStep => ({ take: false, reason });
  // The first list as the install made it: its id is given only there, and before a list
  // goes to a storage location the first time it gets an id of its own.
  const first = lists.find((list) => list.id === MAIN_LIST);
  if (!first) return keep('no-first-list');
  if (statusOf(MAIN_LIST) !== 'active' || parked(MAIN_LIST)) return keep('not-active');
  if (isPrivate(MAIN_LIST) || first.private || first.openPrivately) return keep('private');
  if (first.name && !input.defaultNames.includes(first.name)) return keep('renamed');
  if (input.storageInUse) return keep('storage');
  const entries = entriesOf(MAIN_LIST, nodes);
  if (!entries.every((node) => untouchedOpenWindow(node, nodes))) return keep('not-empty');
  // A list the import made, active here, normal, and with what the import brought in it.
  const into = lists.find(
    (list) =>
      list.id !== MAIN_LIST &&
      input.made.includes(list.id) &&
      statusOf(list.id) === 'active' &&
      !parked(list.id) &&
      !isPrivate(list.id) &&
      !list.private &&
      entriesOf(list.id, nodes).length > 0,
  );
  if (!into) return keep('no-imported-list');
  return { take: true, into: into.id, move: entries.map((node) => node.id) };
}
