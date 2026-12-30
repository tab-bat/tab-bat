/**
 * A list made private, taken out of this device's older backups: the automatic ones in the
 * browser's database (pinned ones too) and this device's own daily backups in the storage
 * locations. Other devices' backups are not touched, and neither is the download folder. Each
 * backup is read and written with the functions that make and read them (`uploadBackup`,
 * `openLocationBackup`), never as a format of its own here (a backup in parts is read with its
 * parts and written as `uploadBackup` writes it); one that cannot be read, opened or written
 * again stays as it was.
 *
 * The work is a job per list (`src/lib/lists/backup-cleanups.ts`), run until each part is
 * done (`runCleanupJobs`): a storage location's part as soon as its part of a sync round has
 * worked, and what still waits again after every round. Each storage location on its own: one
 * that cannot be reached, or a backup that could not be written, waits for the next round and
 * holds back no other.
 */
import type { BackupData } from '../backup';
import { own, type DeviceId } from '../guards';
import {
  afterRun,
  cleanupJobsOf,
  isPending,
  isNewRequest,
  requested,
  requestNoted,
  requestSent,
  seenRequest,
  tidiedJobs,
  type CleanupJob,
  type CleanupJobs,
} from '../lists/backup-cleanups';
import { backupCleanupsSetting, editValue } from '../settings';
import type { Hlc } from '../shared/crdt';
import { withoutListInClear } from '../lists/sealed-backup';
import type { MachineInfo } from '../sync/format';
import {
  backupFileTime,
  listLocationBackups,
  openLocationBackup,
  type LocationKind,
  type OpenedLocation,
} from '../sync/location-backups';
import { backupOfPart, leftoverParts } from '../sync/backup-envelope';
import type { SyncStore } from '../sync/store';
import type { ListId } from '../tree/types';
import { uploadBackup } from './sync-round';

/**
 * Where backups could not be looked at all, or not all of them could be written yet: the
 * browser's database, a storage location, or the storage locations as a whole (this device's
 * id or its key not readable). Tried again with the next round.
 */
export interface NotReached {
  place: LocationKind | 'browser' | 'locations';
  /** The folder's name, or the host of WebDAV or the server. */
  name?: string;
}

/** What a cleanup did: backups written without the list, and those it could not change. */
export interface BackupCleanup {
  changed: number;
  /** Backups that cannot be changed here (sealed with a key this device does not have). */
  failed: number;
  /** Places not done: their backups may still hold the list; tried again. */
  notReached: NotReached[];
}

export const NOTHING_CLEANED: BackupCleanup = { changed: 0, failed: 0, notReached: [] };

/** Two cleanups as one. */
export function addCleanups(a: BackupCleanup, b: BackupCleanup): BackupCleanup {
  return {
    changed: a.changed + b.changed,
    failed: a.failed + b.failed,
    notReached: [...a.notReached, ...b.notReached],
  };
}

/** The counts of what cleanup runs did, without what waits. */
export interface CleanupCount {
  changed: number;
  failed: number;
}

export const NOTHING_COUNTED: CleanupCount = { changed: 0, failed: 0 };

/** Counts added up; `a` may be none yet. */
export function addCounts(a: CleanupCount | undefined, b: CleanupCount): CleanupCount {
  return { changed: (a?.changed ?? 0) + b.changed, failed: (a?.failed ?? 0) + b.failed };
}

/**
 * What the cleanup runs did for one request, from the counts taken before it (`before`, ahead
 * of storing its job) and after it (`after`): any run counts, also one of a sync round that
 * took up the job while the request ran (its storage location's part worked meanwhile), not
 * only the run the request itself started (`own`), which then found nothing left. Never less
 * than `own`: counts that went back (the sync engine started anew) say nothing.
 */
export function cleanedBy(
  before: CleanupCount,
  after: CleanupCount,
  own: CleanupCount,
): CleanupCount {
  return {
    changed: Math.max(after.changed - before.changed, own.changed),
    failed: Math.max(after.failed - before.failed, own.failed),
  };
}

/**
 * Two runs one after the other, per list: what both did, and what still waits after the
 * later one (a list the later one did not look at had nothing left to do).
 */
export function laterRun(
  first: ReadonlyMap<ListId, BackupCleanup>,
  then: ReadonlyMap<ListId, BackupCleanup>,
): Map<ListId, BackupCleanup> {
  const both = new Map<ListId, BackupCleanup>();
  for (const id of new Set([...first.keys(), ...then.keys()])) {
    const a = first.get(id) ?? NOTHING_CLEANED;
    const b = then.get(id);
    both.set(id, {
      changed: a.changed + (b?.changed ?? 0),
      failed: a.failed + (b?.failed ?? 0),
      notReached: b ? b.notReached : [],
    });
  }
  return both;
}

/** A cleanup of the storage locations, with the places that are done. */
export interface LocationCleanup extends BackupCleanup {
  done: LocationKind[];
}

export interface LocationCleanupDeps {
  /** The storage locations this device syncs with, opened (`openLocations`). */
  locations: readonly OpenedLocation[];
  /** Only these of them; all without. */
  only?: readonly LocationKind[];
  /** This device: only its own folder of backups is changed. */
  self: DeviceId;
  /** The storage key the backups are sealed with; undefined without encryption. */
  key: CryptoKey | undefined;
  /**
   * Whether this device uses encryption: then a storage key that is not here now (`key`
   * undefined) is unknown, and every storage location waits for it.
   */
  encrypted: boolean;
  /** This device as it writes its backups. */
  machine: MachineInfo;
  /** The backup without the list, or undefined when it holds nothing of it. */
  edit: (data: BackupData) => BackupData | undefined;
}

/**
 * This device's daily backups in the storage locations, each read, changed and written back
 * under its own name, encrypted if it was. A storage location is done when every backup of this device there was
 * looked at: changed, holding nothing of the list, or one that cannot be changed here at all
 * (sealed with a key this device does not have, counted in `failed`), and no part of an
 * earlier version is left beside one (`removeLeftoverParts`). One that cannot be listed, with
 * a backup that failed to be read or written, or with parts left that could not be deleted,
 * is not done (`notReached`); neither is any while this device uses encryption and its storage
 * key is not here: its backups open once the key is back.
 */
export async function cleanLocationBackups({
  locations,
  only,
  self,
  key,
  encrypted,
  machine,
  edit,
}: LocationCleanupDeps): Promise<LocationCleanup> {
  const result: LocationCleanup = { changed: 0, failed: 0, notReached: [], done: [] };
  const chosen = only ? locations.filter((each) => only.includes(each.place)) : locations;
  // The key not here now: a backup sealed with it would count as one this device cannot
  // open at all, and the place as done, its backups holding the list.
  if (encrypted && !key) {
    for (const each of chosen) {
      result.notReached.push({ place: each.place, ...(each.name ? { name: each.name } : {}) });
    }
    return result;
  }
  const listed = await listLocationBackups(chosen, { self, names: new Map() });
  for (const place of listed) {
    const own = place.devices.find((device) => device.self);
    const location = chosen.find((each) => each.place === place.place);
    const head = { place: place.place, ...(place.name ? { name: place.name } : {}) };
    if (!location || !('store' in location) || (!own && place.error !== undefined)) {
      result.notReached.push(head);
      continue;
    }
    let retry = false;
    // The backups opened or written here: their files are what they say.
    const looked: string[] = [];
    for (const backup of own?.backups ?? []) {
      try {
        // With its parts, if it is in parts: all of them, or it is not opened (tried again).
        const opened = await openLocationBackup(
          chosen,
          { place: place.place, device: self, file: backup.file },
          undefined,
          () => Promise.resolve(key),
        );
        // Sealed with a key this device does not have (any more): cannot be written again.
        if (!('data' in opened)) {
          looked.push(backup.file);
          result.failed++;
          continue;
        }
        looked.push(backup.file);
        const next = edit(opened.data);
        if (!next) continue;
        // Written back under the name it has: a backup whose time does not match its name
        // would be written as a second one beside it, the old one left as it was.
        if (backupFileTime(backup.file) !== next.createdAt) {
          result.failed++;
          continue;
        }
        // One not encrypted stays so: sealed with the key here, one that someone without the key
        // put there could not be told from a real one any more.
        const seal = opened.encrypted ? key : undefined;
        await uploadBackup(location.store, `backups/${self}`, next, machine, seal);
        result.changed++;
      } catch {
        // ignore: tried again with the next round; a backup not written again stays as it was.
        retry = true;
      }
    }
    // Parts of an earlier version of a backup, left beside it (a delete that failed, a stop
    // after the new file): the place is done only once they are gone.
    if (!(await removeLeftoverParts(location.store, `backups/${self}`, looked))) retry = true;
    if (retry) result.notReached.push(head);
    else result.done.push(place.place);
  }
  return result;
}

/**
 * Deletes the parts in this device's folder of backups that their backup's file does not name
 * (`leftoverParts`): of the backups in `looked` (opened or written in this run, so their files
 * are what they say), and of backups whose file is gone. Gives false when the folder, a file
 * or a delete failed: tried again with the next round.
 */
async function removeLeftoverParts(
  store: SyncStore,
  dir: string,
  looked: readonly string[],
): Promise<boolean> {
  try {
    const names = (await store.list(dir))
      .filter((entry) => !entry.folder)
      .map((entry) => entry.name);
    const files = new Set(names.filter((name) => backupOfPart(name) === undefined));
    const heads = new Map<string, string | undefined>();
    for (const name of names) {
      const of = backupOfPart(name);
      if (of === undefined || heads.has(of)) continue;
      if (!files.has(of)) heads.set(of, undefined);
      else if (looked.includes(of)) heads.set(of, await store.get(`${dir}/${of}`));
    }
    for (const name of leftoverParts(names, heads)) await store.delete(`${dir}/${name}`);
    return true;
  } catch {
    // ignore: the place waits, and the next round deletes them.
    return false;
  }
}

/** The jobs as stored on this device, changed only by edits. */
export interface StoredCleanups {
  jobs(): Promise<CleanupJobs>;
  edit(change: (now: CleanupJobs) => CleanupJobs): Promise<unknown>;
  /** Asked for here now: this device's backups, and the request for the other devices. */
  request(listId: ListId, at: number): Promise<unknown>;
  toSend(listId: ListId): Promise<number | undefined>;
  sent(listId: ListId, at: number, hlc: Hlc): Promise<unknown>;
  /**
   * The newest request in a list's events: taken up once, for a list private here and in the
   * round that read it (`inRound`); noted otherwise.
   */
  seen(listId: ListId, newest: Hlc, inRound: boolean): Promise<unknown>;
}

/**
 * The jobs in the extension's storage (`backupCleanupsSetting`). `places` gives the storage
 * locations set up now (switched on or not): a job waits for those.
 */
export function storedCleanups({
  places,
  lists,
}: {
  places: () => Promise<readonly LocationKind[]>;
  lists: () => readonly { id: ListId; private?: boolean }[];
}): StoredCleanups {
  const isPrivate = (listId: ListId) => lists().some((list) => list.id === listId && list.private);
  const isHere = (listId: ListId) => lists().some((list) => list.id === listId);
  const jobs = async () => cleanupJobsOf(await backupCleanupsSetting.getValue());
  // A change that gives the jobs as they were writes nothing.
  const edit = (change: (now: CleanupJobs) => CleanupJobs) =>
    editValue(backupCleanupsSetting, (stored) => {
      const next = change(cleanupJobsOf(stored));
      return JSON.stringify(next) === JSON.stringify(stored) ? stored : next;
    });
  return {
    jobs,
    edit,
    request: async (listId, at) => {
      const on = await places();
      return edit((now) => requested(now, listId, on, at));
    },
    // Only for a list private here: made public again meanwhile, nothing goes out.
    toSend: async (listId) => (isPrivate(listId) ? own(await jobs(), listId)?.send : undefined),
    sent: (listId, at, hlc) => edit((now) => requestSent(now, listId, at, hlc)),
    seen: async (listId, newest, inRound) => {
      if (!isHere(listId)) return;
      // Known already (the common case, in every round): nothing more to read or write.
      if (!isNewRequest(await jobs(), listId, newest)) return;
      // Not private here, in the round that read it or now: noted only, so that it does not
      // clean once the list is private again without being asked to (a plain "Make private"
      // while the round ran included).
      if (!inRound || !isPrivate(listId)) {
        return edit((now) => requestNoted(now, listId, newest));
      }
      const on = await places();
      return edit((now) => seenRequest(now, listId, newest, on));
    },
  };
}

/** What the job runner needs. */
export interface CleanupRunDeps {
  jobs(): Promise<CleanupJobs>;
  /** Changes the stored jobs as they are then. */
  editJobs(change: (now: CleanupJobs) => CleanupJobs): Promise<unknown>;
  /** The lists here now: a list public here drops its job; one gone keeps what waits. */
  lists(): readonly { id: ListId; private?: boolean }[];
  /** The storage locations switched on here now: only those are cleaned. */
  places: readonly LocationKind[];
  /** The storage locations set up here now (switched on or not): the others leave the jobs. */
  setUp: readonly LocationKind[];
  /** The browser's automatic backups changed by `edit`; rejects when they cannot be read. */
  browser(edit: (data: BackupData) => BackupData | undefined): Promise<{
    changed: number;
    failed: number;
  }>;
  /** This device's daily backups in `places` changed by `edit`. */
  locations(
    edit: (data: BackupData) => BackupData | undefined,
    places: readonly LocationKind[],
  ): Promise<LocationCleanup>;
  log(kind: string, data?: Record<string, unknown>): void;
  /** Only this list's job; all without. */
  only?: ListId;
  /**
   * Only these storage locations (those whose part of a sync round just worked); all that
   * wait without. The browser's backups are cleaned in any run while they wait.
   */
  at?: readonly LocationKind[];
}

/**
 * The jobs that wait, each list's backups once: the browser's (when they wait) and those in
 * the storage locations that wait. What is done leaves the job; what is not stays for the next
 * round. Each storage location on its own, and what it did is stored at once: one that is
 * slow or cannot be reached never holds back the others. A job of a list no longer private
 * goes, and a storage location no longer set up drops out (`tidiedJobs`); one switched off
 * waits. Gives what each list's run did; the diagnostic log gets counts only.
 */
export async function runCleanupJobs(deps: CleanupRunDeps): Promise<Map<ListId, BackupCleanup>> {
  const results = new Map<ListId, BackupCleanup>();
  await deps.editJobs((now) => tidiedJobs(now, deps.lists(), deps.setUp));
  const jobs = await deps.jobs();
  for (const [listId, job] of Object.entries(jobs) as [ListId, CleanupJob][]) {
    if (deps.only !== undefined && listId !== deps.only) continue;
    if (!isPending(job)) continue;
    const waiting = (job.waiting ?? []).filter(
      (place) => deps.places.includes(place) && (!deps.at || deps.at.includes(place)),
    );
    // Nothing of this list's job is for this run.
    if (!job.browser && waiting.length === 0) continue;
    const edit = (data: BackupData) => withoutListInClear(data, listId);
    // Made public here while the run awaits (#295): the backups not cleaned yet keep the list,
    // and the next run drops its job (`tidiedJobs`). A list gone from here is still cleaned.
    const madePublic = () => deps.lists().some((l) => l.id === listId && !l.private);
    let result: BackupCleanup = NOTHING_CLEANED;
    if (job.browser && !madePublic()) {
      const inBrowser = await deps.browser(edit).then(
        (done) => done,
        () => undefined,
      );
      const browserDone = inBrowser !== undefined && inBrowser.failed === 0;
      result = addCleanups(result, {
        changed: inBrowser?.changed ?? 0,
        failed: 0,
        notReached: browserDone ? [] : [{ place: 'browser' }],
      });
      if (browserDone) {
        await deps.editJobs((now) => afterRun(now, listId, { browser: true, places: [] }));
      }
    }
    for (const place of waiting) {
      if (madePublic()) break;
      // Not able to look at all (this device's id or the key not readable): it waits.
      const inLocation = await deps.locations(edit, [place]).catch((): LocationCleanup => ({
        ...NOTHING_CLEANED,
        notReached: [{ place }],
        done: [],
      }));
      result = addCleanups(result, inLocation);
      if (inLocation.done.length > 0) {
        await deps.editJobs((now) =>
          afterRun(now, listId, { browser: false, places: inLocation.done }),
        );
      }
    }
    results.set(listId, result);
    deps.log('backups-clean-run', {
      changed: result.changed,
      failed: result.failed,
      waiting: result.notReached.length,
    });
  }
  return results;
}
