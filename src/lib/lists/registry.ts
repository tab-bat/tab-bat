/**
 * Which lists there are, across devices: each list has a small description in the
 * place (`lists/<list>/meta.json`); the newest wins, a deleted list leaves a tombstone.
 *
 * Pure: the caller reads and writes the descriptions.
 */
import { settled, stampAfter, type ListInfo } from '../tree/lists';
import { notFarAhead } from '../limits';
import { isListId, type ListId, type NodeId } from '../tree/types';
import type { ListStatus } from '../settings';

/**
 * How a list new to this device is loaded here: not loaded, also when the device is set up
 * and finds the lists of the others. Nothing of it is in the tree and no lock of it warns;
 * it stays whole in the storage locations, and loading it (Settings → Lists) reads it all.
 * Lists already here keep their status.
 */
export const ARRIVED_STATUS: ListStatus = 'unloaded';

export interface ListMeta {
  id: ListId;
  name: string;
  updatedAt: number;
  /** How many closed windows its archive keeps. */
  archiveSize?: number;
  /**
   * Private: `meta.json` then says only that, with an empty name; the whole
   * description lies next to it in `secret.json`, sealed with the list's own key.
   */
  private?: boolean;
  /** Its windows open as private windows. */
  openPrivately?: boolean;
  /**
   * Deleted on some device: everyone deletes it, unless a device still uses it; that one
   * asks.
   */
  deletedAt?: number;
  /** The device that deleted it, as its name shows. */
  deletedBy?: string;
  /**
   * Only in `secret.json` of a list made public: sealed with the key the list had, it shows
   * that someone holding that key made it public. Without it a public description does not
   * turn a private list public.
   */
  madePublicAt?: number;
}

/**
 * A description read from a place, its times bounded: a change or deletion stamped further
 * ahead than `MAX_AHEAD_MS` counts as made now (`notFarAhead`). Else a description from the
 * far future would win every later rename, and a deletion mark from there could never be
 * answered with "keep". Gives `undefined` when nothing was ahead; then the description is
 * taken as it is. A bounded one is written back by the caller, so that the place holds it
 * as it counts here and it does not move on with every round.
 */
export function boundedMeta(meta: ListMeta, now: number): ListMeta | undefined {
  const updatedAt = notFarAhead(meta.updatedAt, now);
  const deletedAt = meta.deletedAt === undefined ? undefined : notFarAhead(meta.deletedAt, now);
  if (updatedAt === meta.updatedAt && deletedAt === meta.deletedAt) return undefined;
  return { ...meta, updatedAt, ...(deletedAt !== undefined ? { deletedAt } : {}) };
}

/**
 * The lists this device cannot open, of those found sealed with a key it does not have
 * (`sealedAt`: per list, the newest such description), given the newest description it
 * opened of each (`opened`). A sealed description counts when nothing opened, or when it is
 * newer than what opened: a place that missed the change (away then, or one this device
 * alone uses) still holds the list as it was, public or sealed with an older key, and taking
 * that would read the list's new events with the wrong key in every round. Locked, the list
 * stays here and nothing of it is read or written until the key is entered. A sealed
 * description as old as what opened, or older, does not count: making a list private or
 * giving it a new key stamps its description newer than the one before (`stampAfter`), also
 * when that came from a clock ahead.
 */
export function unopenedLists(
  opened: ReadonlyMap<ListId, ListMeta>,
  sealedAt: ReadonlyMap<ListId, number>,
): Set<ListId> {
  const ids = new Set<ListId>();
  for (const [id, at] of sealedAt) {
    const meta = opened.get(id);
    if (!meta || at > meta.updatedAt) ids.add(id);
  }
  return ids;
}

/**
 * Of the lists locked here in an earlier round (`held`), those private here whose description
 * that opens now is public without the mark that proves it (`proven`): they stay locked until
 * the key of now proves it public.
 */
export function heldUnproven(
  opened: ReadonlyMap<ListId, ListMeta>,
  held: HeldLocks,
  privateHere: ReadonlySet<ListId>,
  proven: ReadonlySet<ListId>,
): ListId[] {
  return Object.keys(held).filter((id): id is ListId => {
    if (!isListId(id) || !privateHere.has(id) || proven.has(id)) return false;
    const meta = opened.get(id);
    return meta !== undefined && !meta.private;
  });
}

/**
 * The lists locked here, kept from round to round: per list, the time of the sealed
 * description that locked it.
 */
export type HeldLocks = Readonly<Record<string, number>>;

/**
 * The sealed descriptions this round found (`found`), with those that locked a list here in
 * an earlier round (`held`), for the lists still here (`here`: also one deleted here whose
 * record is still here): the newer time of each. A
 * round that does not reach the place holding the sealed description (it did not answer, or
 * the round goes only to some places) reads only what is left elsewhere, the list as it was
 * before; without the held time it would unlock the list, read its events with the wrong key
 * and write it there with the storage key only, until a round reached that place again. Held,
 * the lock goes only when a description that opens here is newer than it (`unopenedLists`):
 * the list made public again, or its key entered.
 */
export function withHeldLocks(
  found: ReadonlyMap<ListId, number>,
  held: HeldLocks,
  here: ReadonlySet<ListId>,
): Map<ListId, number> {
  const sealedAt = new Map(found);
  for (const [id, at] of Object.entries(held)) {
    if (!isListId(id) || !here.has(id) || !Number.isFinite(at)) continue;
    sealedAt.set(id, Math.max(at, sealedAt.get(id) ?? at));
  }
  return sealedAt;
}

/**
 * The lists deleted here while they were locked (a held lock, `held`; the list not here, its
 * record still here, `synced`) that open here now (no longer locked, `stillLocked`): their key
 * entered, or made public again. Such a deletion never goes out: the caller forgets their
 * record and lock, and the list arrives here again like any list from another device. Sent
 * late, it would delete the list on every device, newer than all that was done with it since.
 */
export function openedAfterDeletion(
  held: HeldLocks,
  stillLocked: ReadonlyMap<ListId, number>,
  here: ReadonlySet<ListId>,
  synced: ReadonlySet<ListId>,
): ListId[] {
  return Object.keys(held).filter(
    (id): id is ListId => isListId(id) && !stillLocked.has(id) && !here.has(id) && synced.has(id),
  );
}

/**
 * The locks to hold after a round: each list the round locked (`locked`), with the time of the
 * sealed description that locked it (`sealedAt`), and each held before that the round could
 * not decide (`unsure`: its description not read) and that is still here.
 */
export function locksAfterRound(
  locked: readonly ListId[],
  sealedAt: ReadonlyMap<ListId, number>,
  unsure: ReadonlySet<ListId>,
  held: HeldLocks,
  here: ReadonlySet<ListId>,
): Record<string, number> {
  const after: Record<string, number> = {};
  for (const id of locked) {
    const at = sealedAt.get(id);
    if (at !== undefined) after[id] = at;
  }
  for (const [id, at] of Object.entries(held)) {
    if (!isListId(id) || !Number.isFinite(at)) continue;
    if (unsure.has(id) && here.has(id) && after[id] === undefined) after[id] = at;
  }
  return after;
}

/** A list deleted elsewhere that this device still uses: kept until the user decides. */
export interface DeletionAsk {
  listId: ListId;
  deletedAt: number;
  deletedBy?: string;
}

export interface Merged {
  /** The lists here afterwards. */
  lists: ListInfo[];
  /** Descriptions to write to the place. */
  write: ListMeta[];
  /** Lists deleted elsewhere, to delete here. */
  deleteHere: ListId[];
  /**
   * Private lists whose key here no longer opens them (a new key elsewhere, or a damaged
   * file): kept here, but locked until the right key is entered or the list is left.
   */
  locked: ListId[];
  /** Lists that came from elsewhere, new here. */
  arrived: ListId[];
  /** Deleted elsewhere, but in use here: kept, and the user is asked. */
  asked: DeletionAsk[];
  /**
   * Private here, public in the places without proof of the list's key: kept private, and
   * the private description goes out again.
   */
  keptPrivate: ListId[];
  /**
   * Lists imported here after their deletion, with its time and the ids their entries had in
   * the file (`ListInfo.restoredFrom`): their description goes out again.
   */
  back: { listId: ListId; deletedAt: number; ids: NodeId[] }[];
}

/** Private lists in the places this device cannot open. */
export interface Unopened {
  /**
   * Read, and none of the keys here opens them: not for this device (any more). With the
   * time of the description; a list given a new key here is written anew.
   */
  invisible?: ReadonlyMap<ListId, number>;
  /** Not read this time (the place did not answer): left as they are. */
  unsure?: ReadonlySet<ListId>;
  /**
   * Lists in use here (changed here lately, or open): deleted elsewhere, they are kept and
   * the user is asked.
   */
  inUse?: (id: ListId) => boolean;
  /** This device's name, written with a deletion made here. */
  device?: string;
  /**
   * Of the lists deleted here whose deletion is not in every place yet, the time it went out
   * with (or was about to).
   */
  deletedAt?: ReadonlyMap<ListId, number>;
  /**
   * Lists private here whose public description is proven: the places hold a mark sealed
   * with the list's key saying it was made public. Only these become public here.
   */
  proven?: ReadonlySet<ListId>;
  /**
   * Lists whose key changed here, not yet out: of the lists locked here, only one of these,
   * private here, is written anew.
   */
  rekeyedHere?: ReadonlySet<ListId>;
  /**
   * Lists locked here up to this round, or opened in it by an entered key: whether they are
   * private is not this device's to say, only what opened them says it.
   */
  openedNow?: ReadonlySet<ListId>;
}

/**
 * The time a list kept after its deletion elsewhere ("keep for all devices") gets: newer than
 * the deletion mark, also when the deleting device's clock was ahead of this one. With only
 * this device's now, such a list stayed older than the mark, was asked about again and, once
 * no longer in use here, deleted despite the choice.
 */
export function keptAfter(now: number, deletedAt: number | undefined): number {
  return stampAfter(now, deletedAt);
}

/**
 * The deletion asks a round found, without those decided since it read the lists: the list
 * deleted here, or kept after the deletion (newer than it). Gives `stored` itself when that
 * is what they come to, so that nothing is written.
 */
export function asksStill(
  found: readonly DeletionAsk[],
  lists: readonly ListInfo[],
  stored: DeletionAsk[],
): DeletionAsk[] {
  const asks = found.filter((ask) => {
    const list = lists.find((l) => l.id === ask.listId);
    return list !== undefined && (list.updatedAt ?? 0) <= ask.deletedAt;
  });
  return JSON.stringify(asks) === JSON.stringify(stored) ? stored : asks;
}

/**
 * Whether a list deleted here, and described as alive in a place, was decided on after that
 * deletion went out (`deletedAt`; not given: it never did): kept for all devices, restored or
 * changed. Told by the times, as on the device that kept it (`mergeLists`). A deletion stamped
 * further ahead than the bound (a clock set right since) says nothing: in doubt, keep.
 */
function decidedSince(there: ListMeta, deletedAt: number | undefined, now: number): boolean {
  if (deletedAt === undefined) return false;
  return there.updatedAt >= deletedAt || notFarAhead(deletedAt, now) !== deletedAt;
}

/** The properties that travel with a list besides its name. */
function extras(meta: { archiveSize?: number; private?: boolean; openPrivately?: boolean }) {
  return {
    ...(meta.archiveSize === undefined ? {} : { archiveSize: meta.archiveSize }),
    ...(meta.private ? { private: true } : {}),
    ...(meta.private && meta.openPrivately ? { openPrivately: true } : {}),
  };
}

const askOf = (listId: ListId, deletedAt: number, { deletedBy }: ListMeta): DeletionAsk => ({
  listId,
  deletedAt,
  ...(deletedBy ? { deletedBy } : {}),
});

/**
 * Brings the lists here and the descriptions in the place together. `synced` are the lists
 * this device had in the place before and did not lose: one of those missing here was deleted
 * here (the caller leaves out a list that is missing without having been deleted). It arrives
 * again when it was decided on after that deletion went out (`Unopened.deletedAt`).
 */
export function mergeLists(
  local: readonly ListInfo[],
  remote: ReadonlyMap<ListId, ListMeta>,
  synced: ReadonlySet<ListId>,
  now: number,
  unopened: Unopened = {},
): Merged {
  const lists: ListInfo[] = [];
  const write: ListMeta[] = [];
  const deleteHere: ListId[] = [];
  const locked: ListId[] = [];
  const arrived: ListId[] = [];
  const asked: DeletionAsk[] = [];
  const keptPrivate: ListId[] = [];
  const back: Merged['back'] = [];
  const localIds = new Set(local.map((list) => list.id));
  for (const list of local) {
    // Unsure, or an id that is no list id (it never goes out): kept as it is.
    if (unopened.unsure?.has(list.id) || !isListId(list.id)) {
      lists.push(list);
      continue;
    }
    const there = remote.get(list.id);
    const lockedAt = unopened.invisible?.get(list.id);
    const here = list.updatedAt ?? 0;
    // Its description was lost here: the one there is what it is again, also a public one (no
    // key for it is here, so it was no private list of this device). Deleted there, the user
    // is asked; without one there it waits, and nothing of it goes out.
    if (list.lost && lockedAt === undefined) {
      if (there && there.deletedAt === undefined) {
        lists.push({ id: list.id, name: there.name, updatedAt: there.updatedAt, ...extras(there) });
        continue;
      }
      lists.push(list);
      if (there?.deletedAt !== undefined) asked.push(askOf(list.id, there.deletedAt, there));
      continue;
    }
    // Private here, public there: only someone holding the list's key can make it public
    // (or delete it as a public list). Without that proof, whatever the times say, the
    // list stays private and its private description goes out again; its content never
    // goes out with only the storage key.
    if (list.private && there && !there.private && !unopened.proven?.has(list.id)) {
      write.push({ id: list.id, name: list.name, updatedAt: here || now, ...extras(list) });
      lists.push(here ? settled(list) : { ...settled(list), updatedAt: now });
      keptPrivate.push(list.id);
      continue;
    }
    if (there?.deletedAt !== undefined) {
      const { restoredFrom } = list;
      if (restoredFrom !== undefined) {
        // Imported here after the deletion: the user wants it back, whatever the clocks say.
        const before = Math.max(there.deletedAt, there.updatedAt, list.updatedAt ?? 0);
        const kept = { ...settled(list), updatedAt: keptAfter(now, before) };
        write.push({ id: list.id, name: list.name, updatedAt: kept.updatedAt, ...extras(list) });
        lists.push(kept);
        back.push({ listId: list.id, deletedAt: there.deletedAt, ids: restoredFrom });
      } else if ((list.updatedAt ?? 0) > there.deletedAt) {
        // Kept here after the deletion: the list comes back, for everyone.
        write.push({ id: list.id, name: list.name, updatedAt: list.updatedAt!, ...extras(list) });
        lists.push(list);
      } else if (unopened.inUse?.(list.id)) {
        // In doubt, keep: still used here, so the user decides.
        lists.push(list);
        asked.push(askOf(list.id, there.deletedAt, there));
      } else deleteHere.push(list.id);
      continue;
    }
    // In doubt, keep: a list the key here no longer opens is locked, not deleted. Only a
    // private list given a new key here after it is written anew; any other change made here
    // waits until the list opens here. A public description never goes over a private one,
    // however new it is here.
    const newKeyHere = list.private && unopened.rekeyedHere?.has(list.id);
    if (lockedAt !== undefined && !newKeyHere) {
      // Decided on all the same: an imported list gets the time of now, as a list made here,
      // so that a deletion read once it opens here does not count as newer.
      lists.push(
        list.restoredFrom !== undefined && !here
          ? { ...settled(list), updatedAt: now }
          : settled(list),
      );
      locked.push(list.id);
      continue;
    }
    if (lockedAt !== undefined && lockedAt >= here) {
      // Another device gave it a new key too, later, but out before this one: this one goes
      // over it now, and must be newer. Else the devices that saw the other stay locked, also
      // with this key entered.
      const updatedAt = stampAfter(now, lockedAt);
      write.push({ id: list.id, name: list.name, updatedAt, ...extras(list) });
      lists.push({ ...settled(list), updatedAt });
      continue;
    }
    // Public here, made private elsewhere, and only now opened by its key: a change made here
    // meanwhile (a new name) is newer, but it is no wish to make the list public again.
    const privateThere = there?.private && !list.private && unopened.openedNow?.has(list.id);
    if (privateThere && here > there.updatedAt && !unopened.rekeyedHere?.has(list.id)) {
      const kept: ListInfo = { ...settled(list), private: true };
      if (there.openPrivately) kept.openPrivately = true;
      write.push({ id: list.id, name: list.name, updatedAt: here, ...extras(kept) });
      lists.push(kept);
      continue;
    }
    if (!there || here > there.updatedAt) {
      write.push({ id: list.id, name: list.name, updatedAt: here || now, ...extras(list) });
      lists.push(here ? settled(list) : { ...settled(list), updatedAt: now });
    } else if (
      there.updatedAt > here ||
      there.name !== list.name ||
      there.archiveSize !== list.archiveSize ||
      Boolean(there.private) !== Boolean(list.private) ||
      Boolean(there.openPrivately) !== Boolean(list.openPrivately)
    ) {
      lists.push({ id: list.id, name: there.name, updatedAt: there.updatedAt, ...extras(there) });
    } else {
      lists.push(settled(list));
    }
  }
  for (const [id, there] of remote) {
    // A description whose id is no list id never becomes a list here.
    if (localIds.has(id) || there.deletedAt !== undefined || !isListId(id)) continue;
    if (synced.has(id) && !decidedSince(there, unopened.deletedAt?.get(id), now)) {
      // It was here and is gone: deleted here. The first time newer than the description it
      // deletes, also one stamped by a clock ahead of this one. After that always the same
      // deletion: a newer one would also go over a decision to keep the list that is in a
      // place not read in this round.
      const deletedAt = unopened.deletedAt?.get(id) ?? stampAfter(now, there.updatedAt);
      write.push({
        ...there,
        deletedAt,
        updatedAt: deletedAt,
        ...(unopened.device ? { deletedBy: unopened.device } : {}),
      });
      continue;
    }
    lists.push({ id, name: there.name, updatedAt: there.updatedAt, ...extras(there) });
    arrived.push(id);
  }
  return { lists, write, deleteHere, locked, arrived, asked, keptPrivate, back };
}

/**
 * The lists after a round, as an edit of the lists as they are now (`current`), not as the
 * round read them (`read`): the round awaits (deletions with their backups), and what the
 * user did meanwhile stays. A list changed, deleted or made here since it was read stays as
 * the user left it; of the others, the round's version (`merged`) counts; a list the round
 * deleted here (`deleted`) goes. A deletion from elsewhere that failed here leaves its list
 * as it is, at its place, so that its entries keep their list (never moved into another one,
 * a private list's into a normal one) and the deletion is tried again.
 */
export function listsAfterRound(
  current: readonly ListInfo[],
  read: readonly ListInfo[],
  merged: readonly ListInfo[],
  deleted: ReadonlySet<ListId>,
): ListInfo[] {
  const readById = new Map(read.map((list) => [list.id, list]));
  const mergedById = new Map(merged.map((list) => [list.id, list]));
  const lists: ListInfo[] = [];
  for (const list of current) {
    if (deleted.has(list.id)) continue;
    const before = readById.get(list.id);
    const after = mergedById.get(list.id);
    const untouched = before !== undefined && JSON.stringify(before) === JSON.stringify(list);
    lists.push(untouched && after ? after : list);
  }
  // Arrived from elsewhere; not one that was here when read and is gone now (deleted here).
  const currentIds = new Set(current.map((list) => list.id));
  for (const list of merged) {
    if (!readById.has(list.id) && !currentIds.has(list.id)) lists.push(list);
  }
  return lists;
}
