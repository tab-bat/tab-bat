/**
 * Which lists there are at a start. The lists live in the extension's settings, their entries
 * in the tree's database; a crash of the computer can take each back on its own. So the
 * database keeps a copy of the lists, written before every change of the settings, and a
 * start puts the two together: a list is never gone because one of them lacks it.
 *
 * Pure.
 */
import type { ListInfo } from '../tree/lists';
import { MAIN_LIST, PRIVATE_LIST, ROOT_ID, type ListId } from '../tree/types';

export const sameLists = (a: readonly ListInfo[], b: readonly ListInfo[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * The lists of the settings (`stored`) and of the copy beside the tree (`kept`; undefined
 * before the first one) together. A list only the copy has comes back if anything of it is
 * here (`isHere`: entries, a sync record); one made right before a stop with nothing in it
 * does not. Of a list in both, the newer description counts, and as new as each other, the
 * private one: what is private never goes out as public because the settings went back.
 * A list only the settings have stays, unless it was deleted here and nothing of it is left
 * (`wasDeleted`): there the settings went back to before the deletion, and the empty list
 * would send every entry as deleted while the list itself came back.
 */
export function listsAtStart(
  stored: readonly ListInfo[],
  kept: readonly ListInfo[] | undefined,
  isHere: (id: ListId) => boolean,
  wasDeleted: (id: ListId) => boolean,
): ListInfo[] {
  if (!kept) return [...stored];
  const still = stored.filter((l) => kept.some((k) => k.id === l.id) || !wasDeleted(l.id));
  // Never without any list.
  const newest = (still.length + kept.length > 0 ? still : stored).map((list) => {
    const copy = kept.find((l) => l.id === list.id);
    if (!copy) return list;
    const age = (copy.updatedAt ?? 0) - (list.updatedAt ?? 0);
    return age > 0 || (age === 0 && copy.private && !list.private) ? copy : list;
  });
  const back = kept.filter((list) => !stored.some((l) => l.id === list.id) && isHere(list.id));
  const lists = [...newest, ...back];
  // The first list is what settings without any lists show: once it got an id of its own
  // (the copy lacks it) and nothing of it is here, it is not a list of its own.
  const first = lists.find((list) => list.id === MAIN_LIST);
  const settingsLost =
    first !== undefined &&
    !isHere(MAIN_LIST) &&
    kept.length > 0 &&
    !kept.some((list) => list.id === MAIN_LIST);
  return settingsLost && lists.length > 1 ? lists.filter((list) => list !== first) : lists;
}

/**
 * The lists with entries here (`withEntries`) that nothing describes. Not the first list: its
 * entries are without a list for a moment when it gets an id of its own, and go where the
 * tree puts entries without one.
 */
export function lostLists(withEntries: Iterable<ListId>, known: readonly ListId[]): ListId[] {
  return [...withEntries].filter(
    (id) => !known.includes(id) && ![MAIN_LIST, PRIVATE_LIST, ROOT_ID].includes(id),
  );
}
