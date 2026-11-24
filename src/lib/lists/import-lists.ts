/**
 * Where imported entries go, by the list they were in. Pure, so that the rule
 * "private never into a normal list" is tested apart from the background.
 */
import type { ListId } from '../tree/types';

export interface ImportListInput {
  /** The lists of the backup's top-level entries. */
  used: Iterable<ListId>;
  /** Lists opened from the backup's sealed part: private, they go only into themselves. */
  sealed: ReadonlySet<ListId>;
  /** The lists here, and those of them not loaded on this device. */
  known: ReadonlySet<ListId>;
  parked: ReadonlySet<ListId>;
  /** A list chosen in the dialog, `keep` for each into its own, or nothing. */
  target: string | undefined;
  /** Where new windows go here. */
  fallback: ListId;
}

export interface ImportListPlan {
  /** Lists to make here first (missing ones the entries go back into). */
  create: ListId[];
  /** Per list of the backup: the list here, or null to leave its entries out. */
  into: Map<ListId, ListId | null>;
}

export function planImportLists(input: ImportListInput): ImportListPlan {
  const { sealed, known, parked, target, fallback } = input;
  const create: ListId[] = [];
  const into = new Map<ListId, ListId | null>();
  const chosen =
    target !== undefined && target !== 'keep' && known.has(target) && !parked.has(target);
  for (const source of new Set(input.used)) {
    if (sealed.has(source)) {
      // A private list's entries go back into it, or nowhere: never into another list.
      if (parked.has(source)) into.set(source, null);
      else {
        if (!known.has(source)) create.push(source);
        into.set(source, source);
      }
    } else if (chosen) {
      into.set(source, target);
    } else if (target === 'keep' && !parked.has(source)) {
      if (!known.has(source)) create.push(source);
      into.set(source, source);
    } else {
      into.set(source, fallback);
    }
  }
  return { create, into };
}
