/**
 * Where imported entries go, by the list they were in. Pure, so that the rule
 * "private never into a normal list" is tested apart from the background.
 */
import { isListId, MAIN_LIST, newListId, ROOT_ID, type ListId, type NodeId } from '../tree/types';

/**
 * A list id as a backup file names it. In a file it is only a label for the entries that
 * belong together; it becomes a list here only through `planImportLists`, which checks it
 * (`isListId`) and gives one that fails a new id. Until then it is typed as a list id
 * without having been checked: this is the one place that does so.
 */
export const fileListId = (id: string): ListId => id as ListId;

export interface ImportListInput {
  /** The lists of the backup's top-level entries. */
  used: Iterable<ListId>;
  /** Lists opened from the backup's sealed part: private, they go only into themselves. */
  sealed: ReadonlySet<ListId>;
  /**
   * The lists kept private here: entries of one of them in the clear (from before it was
   * private) are private all the same, and go only into it too.
   */
  privateHere: ReadonlySet<ListId>;
  /** The lists here, and those of them not loaded on this device. */
  known: ReadonlySet<ListId>;
  parked: ReadonlySet<ListId>;
  /** Lists active here whose entries in the storage locations are not in the tree yet. */
  loading?: ReadonlySet<ListId>;
  /** A list chosen in the dialog, `keep` for each into its own, or nothing. */
  target: ListId | 'keep' | undefined;
  /** Where new windows go here. */
  fallback: ListId;
  /** A new list id, for a list of the file whose id cannot be taken. */
  newId?: () => ListId;
}

export interface ImportListPlan {
  /**
   * Lists to make here first (missing ones the entries go back into): the id here, and the
   * list of the file it is made for (the same id, unless that one could not be taken).
   */
  create: { id: ListId; from: ListId }[];
  /** Per list of the backup: the list here, or null to leave its entries out. */
  into: Map<ListId, ListId | null>;
  /** Of those left out, the normal ones: only not active here, to be named to the user. */
  notActive: ListId[];
  /** The same for those still being loaded. */
  loading: ListId[];
}

export function planImportLists(input: ImportListInput): ImportListPlan {
  const { sealed, privateHere, known, parked, target, fallback } = input;
  const newId = input.newId ?? newListId;
  const create: { id: ListId; from: ListId }[] = [];
  const into = new Map<ListId, ListId | null>();
  const notActive: ListId[] = [];
  const loading: ListId[] = [];
  const awaited = (id: ListId) => input.loading?.has(id) ?? false;
  /**
   * The list a list of the file goes back into. An id from a file can be anything: one
   * that is not a list id (the private windows', a path) never becomes a list here; its
   * entries come in as a new list instead, nothing left out.
   */
  const own = (source: ListId) => {
    if (!isListId(source)) {
      const id = newId();
      create.push({ id, from: source });
      return id;
    }
    if (!known.has(source)) create.push({ id: source, from: source });
    return source;
  };
  const chosen =
    target !== undefined && target !== 'keep' && known.has(target) && !parked.has(target);
  for (const source of new Set(input.used)) {
    if (sealed.has(source) || privateHere.has(source)) {
      // A private list's entries go back into it, or nowhere: never into another list.
      into.set(source, parked.has(source) || awaited(source) ? null : own(source));
    } else if (chosen) {
      into.set(source, target);
    } else if (target === 'keep' && parked.has(source)) {
      // Its entries are on this device or in the storage locations. In another list they would
      // be copies, sent to every device that has that one.
      into.set(source, null);
      notActive.push(source);
    } else if (target === 'keep' && awaited(source)) {
      // What it has comes with the next round: added now, each window would be there twice.
      into.set(source, null);
      loading.push(source);
    } else if (target === 'keep') {
      into.set(source, own(source));
    } else {
      into.set(source, fallback);
    }
  }
  return { create, into, notActive, loading };
}

/** The ids of a file's entries in one of its lists, at every level. */
export function entriesOf(
  nodes: readonly { id: NodeId; parentId: NodeId | null; listId?: ListId; children: NodeId[] }[],
  list: ListId,
): NodeId[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const ids = nodes
    .filter((node) => node.parentId === ROOT_ID && (node.listId ?? MAIN_LIST) === list)
    .map((node) => node.id);
  // Grows while it is walked: any depth, without recursion; each id once.
  const seen = new Set(ids);
  for (const id of ids) {
    for (const child of byId.get(id)?.children ?? []) {
      if (seen.has(child)) continue;
      seen.add(child);
      ids.push(child);
    }
  }
  return ids;
}
