/**
 * The quiet note on lists that arrived later (decision 0008): a list new to this device
 * arrives not loaded, and outside the setup the device keeps its id until the user has seen
 * the note or chosen how to load it. Only ids are kept and only a count is said: a private
 * list's name, readable or not, is never part of the note.
 *
 * Pure: the background keeps the ids, the views read them.
 */
import type { ListInfo } from '../tree/lists';
import { isListId, type ListId } from '../tree/types';
import type { ListStatus } from '../settings';
import { ARRIVED_STATUS } from './registry';

/**
 * Whether a list that arrives now gets the note: not while the device has never read the
 * storage locations to the end (`lastFetch`, set after the first round that read them).
 * That first round is the setup, which says itself that lists arrive not loaded and where to
 * load them. Stored, so checked: anything but a time means no round read them yet.
 */
export function arrivalNoted(syncStatus: unknown): boolean {
  if (typeof syncStatus !== 'object' || syncStatus === null) return false;
  const fetched = Object.hasOwn(syncStatus, 'lastFetch')
    ? (syncStatus as { lastFetch?: unknown }).lastFetch
    : undefined;
  return typeof fetched === 'number' && Number.isFinite(fetched);
}

/**
 * The lists the note is about, in the order of the lists: noted as arrived, still here,
 * still not loaded and not hidden here (a hidden list was set aside by the user already). A
 * list loaded since, or gone, is left out without changing what is stored. Stored, so
 * checked: only list ids count.
 */
export function arrivedHere(
  stored: unknown,
  lists: readonly Pick<ListInfo, 'id'>[],
  status: Readonly<Record<string, ListStatus>>,
  hidden: readonly string[] = [],
): ListId[] {
  if (!Array.isArray(stored)) return [];
  const noted = new Set(stored.filter(isListId));
  return lists
    .map((list) => list.id)
    .filter(
      (id) =>
        noted.has(id) &&
        !hidden.includes(id) &&
        Object.hasOwn(status, id) &&
        status[id] === ARRIVED_STATUS,
    );
}

/**
 * The noted lists without those the user has seen. Gives `now` itself when none of them was
 * among it, so that nothing is written. Ids from a view are checked: anything else is left
 * out of `seen`, and so changes nothing.
 */
export function withoutSeen(now: ListId[], seen: unknown): ListId[] {
  const gone = new Set(Array.isArray(seen) ? seen.filter(isListId) : []);
  if (!now.some((id) => gone.has(id))) return now;
  return now.filter((id) => !gone.has(id));
}
