/**
 * The lists in the places: every round of the sync brings the lists here and in the
 * places together (which lists there are, their names), then each list's events: active
 * lists into the tree and back out, read-only lists into a picture to show, lists not
 * loaded here not at all.
 */
import { t } from '../i18n';
import { RESTORED_FOR_MS } from '../lists/restored';
import { errorForLog, errorKind } from '../diagnostics';
import { readOnlyNodes } from './remotes';
import type { RemoteTree } from './sync-engine';
import { localNode } from '../shared/apply';
import { lastChange, materialize, type Clock, type Hlc, type RoomEvent } from '../shared/crdt';
import { newestRequest, requestEvent } from '../lists/backup-cleanups';
import type { Applied } from '../shared/apply';
import { notFarAhead } from '../limits';
import { listFolder } from '../lists/event-log';
import { recordStore } from '../lists/record-store';
import {
  ARRIVED_STATUS,
  boundedMeta,
  heldUnproven,
  listsAfterRound,
  locksAfterRound,
  mergeLists,
  openedAfterDeletion,
  unopenedLists,
  withHeldLocks,
  type DeletionAsk,
  type HeldLocks,
  type ListMeta,
} from '../lists/registry';
import type { ListActivity } from '../lists/usage';
import {
  editValue,
  lastWriteSetting,
  listJoinsSetting,
  listKeyWrongSetting,
  listRequestsSetting,
  listsRekeyWaitingSetting,
  lockedListsAtSetting,
  lockedListsSetting,
  noteRunItem,
  noteWritersSetting,
  removedDevicesSetting,
} from '../settings';
import {
  approveJoin,
  confirmListJoin,
  dropJoin,
  findRequests,
  followJoin,
  listOfInvite,
  offerJoin,
  requestJoin,
  revealOf,
  type IncomingJoin,
  type OutgoingJoin,
} from './list-join';
import { keyStore } from '../sync/keystore';
import {
  addOwn,
  changedHere,
  clockFor,
  EventsLeftOut,
  exchange,
  fromBeforeKey,
  neverRead,
  startedOver,
  newListRecord,
  pull,
  pruneCovered,
  push,
  rekeyCanGo,
  restart,
  sealOwn,
  snapshotPlaces,
  SNAPSHOT_AFTER_PACKS,
  withoutPlaceState,
  writeSnapshots,
  type Blocked,
  type ListRecord,
  type Place,
  type PlaceId,
  type Seal,
} from '../lists/replica';
import type { ListStatus } from '../settings';
import {
  judgeOwnNotes,
  noteWritten,
  openForNote,
  presenceDue,
  readersOf,
  withRun,
  type NoteRun,
  type Presence,
  type RoomMember,
} from '../shared/presence';
import { openText, sealText, SyncError } from '../sync/format';
import type { SyncStore } from '../sync/store';
import type { ListInfo } from '../tree/lists';
import type { Tree } from '../tree/tree';
import { neverStored } from '../tree/private-list';
import { isListId, MAIN_LIST, newListId, type ListId } from '../tree/types';
import {
  isDeviceId,
  isListMeta,
  isPresence,
  isRecord,
  isRemovedNote,
  parseAs,
  roomEvents,
  type DeviceId,
} from '../guards';
import { UNKNOWN, unknownOnError, type Unknown } from '../unknown';

/** A place as the lists use it: its files (descriptions) and its events. */
export interface ListPlace extends Place {
  store: SyncStore;
}

export interface ListSyncDeps {
  inQueue: <T>(step: (tree: Tree) => T) => Promise<T>;
  /**
   * A step in the queue, waited for until its changes were written; `saved`: they are in the
   * database. A list's record says what the tree has (`known`): it is stored only once the
   * tree is, else after a stop the old tree would meet the new record and differ from it.
   */
  inQueueSaved: <T>(step: (tree: Tree) => T) => Promise<{ value: T; saved: boolean }>;
  /** What came in for open windows and what to close (deleted elsewhere). */
  follow: (applied: Applied) => void;
  lists: () => ListInfo[];
  /**
   * Changes the lists as they are at that moment (never writes back a copy read earlier):
   * what changed here while a round awaited stays.
   */
  editLists: (change: (now: ListInfo[]) => ListInfo[]) => Promise<void>;
  statusOf: (id: ListId) => ListStatus;
  setStatus: (id: ListId, status: ListStatus) => Promise<void>;
  /**
   * Deletes a list here that was deleted elsewhere. Rejects when it could not (the backup
   * before it failed, the last list): the list then stays as it is and is tried again.
   */
  deleteHere: (id: ListId) => Promise<void>;
  /** Lists whose key changed here (made private, new key, public again), not yet out. */
  rekeyed: () => Promise<ListId[]>;
  rekeyDone: (id: ListId) => Promise<void>;
  /**
   * How often the key of a list changed here since the background started (made private, a
   * new key, public again); read in one step with the lists.
   */
  keyChanges: (id: ListId) => number;
  /** Gives a list another id (and name), everywhere here: the first list, once. */
  renameList: (from: ListId, to: ListId, name: string) => Promise<void>;
  log: (kind: string, data?: Record<string, unknown>) => void;
  /** The devices changed. */
  onDevices: (devices: RoomMember[]) => void;
  /** Another device asks to join a private list. */
  onJoinRequest: (name: string, listId: ListId) => void;
  /** Another installation uses this device's id: this one takes a new one. */
  onSharedId: () => void;
  /**
   * Whether a list has open windows here: deleted elsewhere, it is then kept and the
   * user asked. Without it, none.
   */
  hasOpen?: (id: ListId) => boolean;
  /** Lists deleted elsewhere that are in use here, as of this round. */
  onDeletionAsks?: (asks: DeletionAsk[]) => void;
  /** A list was deleted here because it was deleted elsewhere. */
  onDeletedElsewhere?: (name: string, by: string | undefined) => void;
  /**
   * Whether a list with a record here that is missing from the lists was deleted here; any
   * other one was lost (a crash took the settings back) and arrives again. Without it, every
   * one was deleted.
   */
  deletedHere?: (id: ListId) => boolean;
  /** A list's deletion is out, or never goes out: the mark that it was deleted here goes. */
  deletionDone?: (id: ListId) => Promise<void>;
  /**
   * The time the deletion of a list made here went out with, and noting it, right before it
   * goes. Without them, a list kept elsewhere is deleted anew by the next round.
   */
  deletionAt?: (id: ListId) => number | undefined;
  deletionGoesOut?: (id: ListId, at: number) => Promise<void>;
  /**
   * The number of the last agreement the tree has with a list's record (`ListRecord.agreed`),
   * and a new one, saved with the tree: called within a step of `inQueueSaved` only.
   */
  agreed?: { of(id: ListId): number; set(id: ListId, count: number): void };
  /**
   * Whether the tree holds what a restore of the list brought back (`Commit.holdCopies`), asked
   * within a step of `inQueueSaved`. Without it: not known, and nothing is taken out for them.
   */
  copiesHere?: (id: ListId) => boolean;
  /**
   * Lists to be taken out of older backups (`src/lib/lists/backup-cleanups.ts`): the request
   * made here goes out with the list's events, sealed like them; one from elsewhere is taken
   * up here. Without it, requests are neither sent nor taken up (as by an older version).
   */
  cleanups?: {
    /** Asked for here and not out yet: when. */
    toSend(id: ListId): Promise<number | undefined>;
    /** The request asked for at `at` is in the list's packs, stamped `hlc`. */
    sent(id: ListId, at: number, hlc: Hlc): Promise<unknown>;
    /** The newest request in the list's events; `inRound`: the list private in this round. */
    seen(id: ListId, newest: Hlc, inRound: boolean): Promise<unknown>;
  };
  /**
   * The databases for the lists' records and keys, by namespace: several devices in
   * one test each have their own. Without one, this device's.
   */
  namespace?: string;
}

/** This device as the others see it. */
export interface Device {
  id: DeviceId;
  name: string;
  browser: string;
  app: string;
}

export interface ListSync {
  /** `configured`: every place set up, also those not in this round. */
  round(
    places: ListPlace[],
    key: CryptoKey | undefined,
    device: Device,
    configured?: readonly PlaceId[],
  ): Promise<boolean>;
  /** Lists whose packs wait in the last round (a gap, or one that does not open). */
  waiting(): ListId[];
  /**
   * Lists locked here as of the last round that read the lists' descriptions: their key
   * here does not fit, or they were made private elsewhere and no key here opens them.
   * Skipped by every round until the key is entered.
   */
  locked(): ListId[];
  /**
   * Of those, the lists this device still loads: a sync problem only the user gets past.
   * One set to "Not loaded" here (also by hiding it) is not: the user chose to do without
   * it on this device, often the very reason it was made private elsewhere.
   */
  lockedLoaded(): ListId[];
  /** Places that failed in the last round, with why. */
  placeErrors(): ReadonlyMap<string, string>;
  /** Lists that failed in the last round (the others went on), with why. */
  listErrors(): ReadonlyMap<ListId, string>;
  /** The read-only lists as last read. */
  passive(): RemoteTree[];
  /** The devices using the places, as last read. */
  devices(): RoomMember[];
  /** When each list was changed last and by which device, from its events. */
  activity(): Promise<ListActivity[]>;
  /** Takes a device's note out of the places (an old device). */
  removeDevice(id: DeviceId): Promise<void>;
  /** Forgets a list's record (the list left this device), in the database and in memory. */
  forget(id: ListId): Promise<void>;
  /** A list's record as it is now (in memory, else stored). */
  load(id: ListId): Promise<ListRecord | undefined>;
  /**
   * Whether a storage location may describe the list, as the last round found them: one
   * described there, or not read there. Before the first round, every list may.
   */
  described(id: ListId): boolean;
  /**
   * Forgets what is known of storage locations this device forgot (#172): in every list's
   * record, and the device notes, waiting packs and problems found there. Run between rounds.
   */
  forgetPlaces(places: readonly PlaceId[]): Promise<void>;
  /** The lists to listen to, also one this device asked to join. */
  ids(): ListId[];
  /** Joining a private list with an invitation code, and answering such requests. */
  join(code: string): Promise<void>;
  cancelJoin(id: string): Promise<void>;
  /** The new device: the user confirmed that both show the same code. */
  confirmJoin(id: string): Promise<void>;
  checkJoin(id: string): Promise<void>;
  approveJoin(id: string): Promise<void>;
  rejectJoin(id: string): Promise<void>;
}

/** A list changed here within this time counts as in use here. */
export const IN_USE_MS = 30 * 24 * 60 * 60 * 1000;

const metaPath = (id: ListId) => `${listFolder(id)}/meta.json`;
/** A private list's description, sealed with its own key. */
const secretPath = (id: ListId) => `${listFolder(id)}/secret.json`;
const devicePath = (id: DeviceId) => `devices/${id}.json`;

/**
 * The descriptions (`meta.json`) in the storage locations as a round works with them: the text
 * it read there, or wrote there since. Sealed anew with every write, the same text says that
 * nobody wrote the description since.
 */
interface SeenMetas {
  /** The text there, `undefined` if there was none. */
  note(place: PlaceId, id: ListId, text: string | undefined): void;
  /** The place's lists were read: one that is not noted has no description there. */
  listed(place: PlaceId): void;
  /** Not known what is there: it could not be read, or writing it failed half way. */
  unknown(place: PlaceId, id: ListId): void;
  /** Whether the description there is still the one the round knows, read again now. */
  still(place: ListPlace, id: ListId): Promise<boolean>;
}

/** A list's privacy and key here, as a round read them with the lists. */
interface KeyState {
  private: boolean;
  keyChanges: number;
}

/** A private list's description sealed with its key here, in the form before 0.41 (`openMeta`). */
const OLD_FORMAT = 'old-format';

export function createListSync(deps: ListSyncDeps): ListSync {
  // The lists' records, in memory and in the database: changed only by edits, forgotten in
  // one step for both.
  const records = recordStore(deps.namespace);
  const vault = keyStore(deps.namespace);
  /** A list's privacy and key here now (#295). */
  const keyStateOf = (id: ListId): KeyState => ({
    private: Boolean(deps.lists().find((l) => l.id === id)?.private),
    keyChanges: deps.keyChanges(id),
  });
  /**
   * Whether a list is still as private, and with the key, as the round read it. Made private
   * or public, or given a new key, since: what the round would send of it is sealed with the
   * key of before (in the clear if the places are not encrypted), or its description says
   * what is no longer so. The round leaves it, and the next one sends it with the key of now.
   */
  const keyStateHolds = (id: ListId, read: KeyState | undefined): boolean => {
    if (!read) return false;
    const now = keyStateOf(id);
    return now.private === read.private && now.keyChanges === read.keyChanges;
  };
  /** Places that failed in the last round, with why: the others went on. */
  let placeErrors = new Map<string, string>();
  /** Lists that failed in the last round, with why. */
  let listErrors = new Map<ListId, string>();
  /** The lists a storage location may describe, as the last round found them (`described`). */
  let lastDescribed: Set<ListId> | undefined;
  const placeError = (place: string, error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    if (!placeErrors.has(place)) {
      deps.log('list-place-error', { place, message: errorForLog(error) });
    }
    placeErrors.set(place, message);
  };
  /** Lists with packs that wait, from the last round. */
  // Per place: a round with only some places (the quick one with the server) keeps
  // what the others last found.
  const waiting = new Map<string, Set<ListId>>();
  const allWaiting = () => new Set([...waiting.values()].flatMap((lists) => [...lists]));
  /** Private lists locked here, from the last round. */
  let lockedIds = new Set<ListId>();
  const passive = new Map<ListId, RemoteTree>();
  let devices: RoomMember[] = [];
  let written:
    { open: string[]; seenAt: number; name: string; lists: ListId[]; reads: ListId[] } | undefined;
  /**
   * Every place set up, as last given: a round with only some of them (the quick one
   * with the server) does not make the others disappear for removing a device or joining.
   */
  const knownPlaces = new Map<PlaceId, ListPlace>();
  let lastPlaces: ListPlace[] = [];
  /** The device notes found in each place, from the last round that read it. */
  const notesByPlace = new Map<PlaceId, Map<DeviceId, Presence>>();
  let lastSelf: Device | undefined;
  /** The storage key of the last round, for removing a device between rounds. */
  let lastKey: CryptoKey | undefined;

  /**
   * Forgets a list's record here, in the database and in memory: one kept in memory would
   * come back with the list (joined again, or arrived again in the same lifetime of the
   * background), and its `known` would send every entry as deleted here.
   */
  async function forget(id: ListId): Promise<void> {
    await records.forget(id);
    await deps.deletionDone?.(id);
  }

  /** A read-only list as shown, from what its record holds (as last read here). */
  const readOnlyTree = (list: ListInfo, current: ListRecord): RemoteTree => ({
    folder: `list:${list.id}`,
    machine: { id: `list:${list.id}`, name: list.name, browser: '', app: '' },
    writtenAt: Date.now(),
    // Outside: bounded in depth as a loaded list is by its lift.
    ...readOnlyNodes([...materialize(current.state).values()].map(localNode)),
  });
  /** Renamed (here or elsewhere): the read-only list shows its new name (0.35.4). */
  const renamedShown = (list: ListInfo): boolean => {
    const shown = passive.get(list.id);
    if (!shown || shown.machine.name === list.name) return false;
    passive.set(list.id, { ...shown, machine: { ...shown.machine, name: list.name } });
    return true;
  };
  /**
   * A list a round does not read (locked here, its description not sure, its key not here,
   * or no place opened at all): read only here, it stays shown as last read, from its stored
   * record, also after the background started anew, when nothing of it is in memory. Nothing
   * is read from the places for it, opened with a key or written. Loaded or not loaded here,
   * it is not shown as a read-only list. A record last read while the list was active here
   * is not shown either: what was changed in the tree since (while it was locked) is parked
   * with the list, and the lists controller shows that, newer than the record. Gives whether
   * what is shown changed.
   */
  const showAsStored = async (list: ListInfo): Promise<boolean> => {
    if (deps.statusOf(list.id) !== 'passive') return passive.delete(list.id);
    if (passive.has(list.id)) return renamedShown(list);
    const stored = await records.load(list.id);
    // Never read here (no record, or the empty one a list not loaded gets), or last read as
    // active: nothing from the record. Asked again after the await: set to another status
    // meanwhile, it is not shown.
    if (!stored || neverRead(stored) || stored.active || deps.statusOf(list.id) !== 'passive') {
      return false;
    }
    passive.set(list.id, readOnlyTree(list, stored));
    return true;
  };

  function record(id: ListId, member: DeviceId, places: ListPlace[]): Promise<ListRecord> {
    return records.take(id, async () => {
      const made = newListRecord(id, member);
      // Back on a device that wrote to this list before: going on with its numbers. What
      // those packs hold is not in this new record's state: they are read like any others.
      // Not read in a place: the record is not made now (the list waits for the next round),
      // as with 0 the next pack would take a number this device used there before.
      for (const place of places) {
        made.seq = Math.max(made.seq, await place.log.lastSeq(id, member));
      }
      if (made.seq > 0) made.ownBefore = made.seq;
      return made;
    });
  }

  /**
   * Stores what a round did to a list's record, as long as it is still the record held for
   * the list: forgotten meanwhile (the list left), it stays forgotten.
   */
  function store(worked: ListRecord): Promise<unknown> {
    return records.edit(worked.listId, (now) => (now === worked ? worked : undefined));
  }

  /**
   * The descriptions in the places. A private one is opened with the list's key here,
   * or with a key entered for it (which then becomes its key); one no key here opens is
   * invisible for this device, one that could not be read this time is unsure.
   */
  async function readMetas(places: ListPlace[], key: CryptoKey | undefined, seen: SeenMetas) {
    const metas = new Map<ListId, ListMeta>();
    /** Per list, the places that hold its description and how new it is there. */
    const seenIn = new Map<ListId, Map<string, number>>();
    const invisible = new Map<ListId, number>();
    /** Per list, the places whose description no key here opens, and how new it is there. */
    const sealedIn = new Map<ListId, Map<PlaceId, number>>();
    const unsure = new Set<ListId>();
    /** Lists private here whose public description carries a mark sealed with their key. */
    const proven = new Set<ListId>();
    /** Private lists an entered key opened: theirs from now on. */
    const keyFound = new Set<ListId>();
    /** Per list, the newest private description a key here opened (no deletion). */
    const openedPrivate = new Map<ListId, ListMeta>();
    /** Per list, the places whose description says that it is public. */
    const publicIn = new Map<ListId, ListPlace[]>();
    const privateHere = new Set(
      deps
        .lists()
        .filter((l) => l.private)
        .map((l) => l.id),
    );
    let pending: { id: string; key: CryptoKey }[] | undefined;
    const now = Date.now();
    /** Times far ahead counted as now: the description goes back there as it counts here. */
    const bound = (meta: ListMeta, place: ListPlace): ListMeta => {
      const bounded = boundedMeta(meta, now);
      if (!bounded) return meta;
      deps.log('list-meta-ahead', { list: meta.id, place: place.id });
      seenIn.get(meta.id)?.set(place.id, -1);
      return bounded;
    };
    const held = await lockedListsAtSetting.getValue();
    /** Lists here that an entered key opens in this round, noted like a lock (`noteOpening`). */
    const noted: Record<string, number> = {};
    /**
     * Noted before the entered key is kept: a stop right after that leaves a list that opens by
     * itself, and the next round must know that its privacy comes from what opened it.
     */
    const noteOpening = async (meta: ListMeta): Promise<void> => {
      if (Object.hasOwn(held, meta.id) || !deps.lists().some((l) => l.id === meta.id)) return;
      noted[meta.id] = meta.updatedAt;
      await lockedListsAtSetting.setValue({ ...held, ...noted });
    };
    /**
     * Whether the key here is newer than a description there that it does not open: a new key
     * made here that is not out yet, or a description from before the list got its key
     * (`fromBeforeKey`). An entered key that opens that one is a key of before, still waiting as
     * it was entered once too often: it would take the place of the newer one. The mark is asked
     * for anew each time, as it is set before the new key is saved.
     */
    const keyHereNewer = async (id: ListId, place: PlaceId, there: number): Promise<boolean> => {
      if ((await deps.rekeyed()).includes(id)) return true;
      const list = deps.lists().find((l) => l.id === id);
      if (!list?.private || !(await vault.loadListKey(id))) return false;
      const record = await records.load(id);
      if (!fromBeforeKey(record, place, there, list.updatedAt ?? 0)) return false;
      // Locked here, the key entered is the answer to that, also for an older description (a
      // place emptied from outside, filled again by a device with the key of before). Not
      // where a place is still to be emptied: that one gets the key from here.
      return !Object.hasOwn(held, id) || Boolean(record?.clearPending?.includes(place));
    };
    /** The entered keys that may open a description there; read once per round. */
    const enteredFor = async (id: ListId, place: PlaceId, there: number) => {
      pending ??= await vault.pendingListKeys();
      return pending.length > 0 && !(await keyHereNewer(id, place, there)) ? pending : [];
    };
    /** Entered keys tried on a list they did not open. */
    const triedIn = new Set<string>();
    let opener = false;
    /**
     * Places not read this time, as a whole or for one list's description: what is there is
     * unknown, so nothing is written over it and nothing concluded from its absence.
     */
    const placesUnread = new Set<string>();
    const unreadFor = new Map<ListId, Set<string>>();
    const notRead = (id: ListId, place: ListPlace) => {
      if (!unreadFor.has(id)) unreadFor.set(id, new Set());
      unreadFor.get(id)!.add(place.id);
    };
    for (const place of places) {
      const entries = await unknownOnError(place.store.list('lists'));
      if (entries === UNKNOWN) {
        placesUnread.add(place.id);
        continue;
      }
      // Not there at all: known too, unless its folder is listed and read below. Also of a list
      // that is not here any more: its deletion mark goes there.
      seen.listed(place.id);
      for (const entry of entries) {
        // A folder whose name is no list id (the private windows', say) is no list.
        if (!entry.folder || !isListId(entry.name)) continue;
        const text = await unknownOnError(place.store.get(metaPath(entry.name)));
        if (text === UNKNOWN) {
          notRead(entry.name, place);
          seen.unknown(place.id, entry.name);
          continue;
        }
        seen.note(place.id, entry.name, text);
        if (!text) continue;
        let meta: ListMeta | undefined;
        try {
          meta = parseAs(await openText(key, text, { context: `meta|${entry.name}` }), isListMeta);
        } catch {
          // ignore: another key or damaged: the list stays unknown here.
          continue;
        }
        // Not a list's description, or one for another folder.
        if (!meta || meta.id !== entry.name) continue;
        if (!seenIn.has(meta.id)) seenIn.set(meta.id, new Map());
        seenIn.get(meta.id)!.set(place.id, meta.updatedAt);
        meta = bound(meta, place);
        if (!meta.private && privateHere.has(meta.id)) {
          let mark = await madePublic(place, meta.id);
          if (mark === false) {
            // An entered key that proves the mark is the list's key of now (given elsewhere):
            // it becomes its key here, and the list follows to public.
            for (const entered of await enteredFor(meta.id, place.id, meta.updatedAt)) {
              if ((await madePublic(place, meta.id, entered.key)) !== true) continue;
              mark = true;
              opener = true;
              await vault.saveListKey(meta.id, entered.key);
              await vault.dropPendingListKey(entered.id);
              pending = pending?.filter((p) => p !== entered);
              deps.log('list-key-found', {});
              break;
            }
          }
          if (mark === UNKNOWN) {
            // Not read: neither proven nor disproven here; unsure unless another place says.
            notRead(meta.id, place);
            unsure.add(meta.id);
            continue;
          }
          if (mark) proven.add(meta.id);
        }
        if (meta.private) {
          const sealed = await unknownOnError(place.store.get(secretPath(meta.id)));
          if (sealed === UNKNOWN) {
            notRead(meta.id, place);
            unsure.add(meta.id);
            continue;
          }
          const own = await vault.loadListKey(meta.id);
          let opened = own ? await openMeta(own, sealed, meta.id) : undefined;
          if (opened === OLD_FORMAT) {
            // Sealed with its key here, in the form before 0.41, which is no longer read: as
            // if this place had no description of it, so that it is written anew here.
            seenIn.get(meta.id)?.set(place.id, -1);
            continue;
          }
          if (!opened && sealed) {
            for (const entered of await enteredFor(meta.id, place.id, meta.updatedAt)) {
              const found = await openMeta(entered.key, sealed, meta.id);
              // The key fits, the form is old: not wrong, it waits until it is written anew.
              if (found === OLD_FORMAT) continue;
              opened = found;
              if (!opened) {
                triedIn.add(entered.id);
                continue;
              }
              opener = true;
              await noteOpening(meta);
              await vault.saveListKey(meta.id, entered.key);
              await vault.dropPendingListKey(entered.id);
              pending = pending?.filter((p) => p !== entered);
              keyFound.add(meta.id);
              deps.log('list-key-found', {});
              break;
            }
          }
          // The mark of a list made public, but the description says private: written in
          // between, or not by the list's devices. Unsure until the pair fits.
          if (opened?.madePublicAt !== undefined) {
            unsure.add(meta.id);
            continue;
          }
          if (!opened) {
            // Sealed, but with another key: locked here. Missing or damaged: unsure; neither
            // deletes anything.
            if (sealed && looksSealed(sealed)) {
              invisible.set(meta.id, Math.max(meta.updatedAt, invisible.get(meta.id) ?? 0));
              if (!sealedIn.has(meta.id)) sealedIn.set(meta.id, new Map());
              sealedIn.get(meta.id)!.set(place.id, meta.updatedAt);
            } else unsure.add(meta.id);
            continue;
          }
          // Deleted only if the deletion is sealed with the list's own key.
          meta =
            opened.deletedAt !== undefined
              ? {
                  id: meta.id,
                  name: '',
                  updatedAt: meta.updatedAt,
                  private: true,
                  deletedAt: opened.deletedAt,
                  ...(opened.deletedBy ? { deletedBy: opened.deletedBy } : {}),
                }
              : { ...opened, id: meta.id, updatedAt: meta.updatedAt, private: true };
        }
        meta = bound(meta, place);
        if (!meta.private) publicIn.set(meta.id, [...(publicIn.get(meta.id) ?? []), place]);
        else if (
          meta.deletedAt === undefined &&
          meta.updatedAt > (openedPrivate.get(meta.id)?.updatedAt ?? -1)
        ) {
          openedPrivate.set(meta.id, meta);
        }
        const known = metas.get(meta.id);
        if (!known || meta.updatedAt > known.updatedAt) metas.set(meta.id, meta);
      }
    }
    // Opened by an entered key, and public in another place that missed that it was made private
    // (a new name went out there since, say): however new, that counts only with the mark
    // sealed with the key. The mark not readable now: the list waits for the next round. So it
    // is for a list still noted from a round before, opened by what locked it or newer.
    const heldNow: HeldLocks = { ...held, ...noted };
    for (const [id, opened] of openedPrivate) {
      if (!keyFound.has(id) && !(opened.updatedAt >= (heldNow[id] ?? Infinity))) continue;
      if (metas.get(id)?.private) continue;
      const marks: (boolean | Unknown)[] = [];
      for (const place of publicIn.get(id) ?? []) marks.push(await madePublic(place, id));
      if (marks.includes(true)) continue;
      if (marks.includes(UNKNOWN)) {
        metas.delete(id);
        unsure.add(id);
      } else metas.set(id, opened);
    }
    // Opened in one place: not unsure because another place differs, and not invisible either,
    // unless what no key here opens is newer than everything that opened (made private or
    // given a new key elsewhere, a place still holding it as it was): then it is locked here,
    // as if no place had opened it. A list locked in an earlier round stays locked until what
    // opens is newer than what locked it, also when the place holding that is not read now.
    for (const id of metas.keys()) unsure.delete(id);
    // Also of a list deleted here whose record is still here: unlocked, its deletion would go
    // out as a public one, and the next round would put it over the private description.
    const kept = new Set([...deps.lists().map((l) => l.id), ...(await records.ids())]);
    const sealedAt = withHeldLocks(invisible, heldNow, kept);
    const locked = unopenedLists(metas, sealedAt);
    for (const id of heldUnproven(metas, heldNow, privateHere, proven)) locked.add(id);
    invisible.clear();
    for (const [id, at] of sealedAt) {
      if (!locked.has(id)) continue;
      metas.delete(id);
      invisible.set(id, at);
    }
    // An entered key that opened none of the private lists there: mistyped, most likely.
    // Said once, and dropped.
    const wrong = (pending ?? []).filter((entered) => triedIn.has(entered.id));
    if (wrong.length > 0 && !opener && unsure.size === 0) {
      for (const entered of wrong) await vault.dropPendingListKey(entered.id);
      await listKeyWrongSetting.setValue(Date.now());
      deps.log('list-key-wrong', {});
    }
    const unread = (id: ListId) => new Set([...placesUnread, ...(unreadFor.get(id) ?? [])]);
    return {
      ...{ metas, invisible, sealedIn, unsure, seenIn, proven, unread, keyFound },
      held: heldNow,
    };
  }

  /**
   * Whether the place holds the mark that a list was made public, sealed with the list's
   * key here: only someone holding the key can have written it.
   */
  async function madePublic(
    place: ListPlace,
    id: ListId,
    key?: CryptoKey,
  ): Promise<boolean | Unknown> {
    const own = key ?? (await vault.loadListKey(id));
    if (!own) return false;
    const sealed = await unknownOnError(place.store.get(secretPath(id)));
    if (sealed === UNKNOWN) return UNKNOWN;
    // A mark in the form before 0.41 proves nothing (marks came later; its content is not read).
    const opened = await openMeta(own, sealed, id);
    return opened !== OLD_FORMAT && opened?.madePublicAt !== undefined;
  }

  /**
   * The mark that a list was made public, sealed with the key it had (kept on the devices
   * that hold it). No name: the list is public, its name is in its description.
   */
  async function publicMark(own: CryptoKey, id: ListId, updatedAt: number): Promise<string> {
    const mark: ListMeta = { id, name: '', updatedAt, madePublicAt: updatedAt };
    return sealText(own, JSON.stringify(mark), `secret|${id}`);
  }

  /** What a round knows of the descriptions in the places; nothing yet. */
  function seenMetas(): SeenMetas {
    const texts = new Map<string, string | undefined>();
    const listed = new Set<PlaceId>();
    const notKnown = new Set<string>();
    const at = (place: PlaceId, id: ListId) => `${place}|${id}`;
    return {
      note: (place, id, text) => {
        texts.set(at(place, id), text);
        notKnown.delete(at(place, id));
      },
      listed: (place) => void listed.add(place),
      unknown: (place, id) => void notKnown.add(at(place, id)),
      still: async (place, id) => {
        const known = listed.has(place.id) && !notKnown.has(at(place.id, id));
        try {
          const now = await place.store.get(metaPath(id));
          if (known && now === texts.get(at(place.id, id))) return true;
        } catch (error) {
          placeError(place.id, error);
        }
        deps.log('list-place-left', { list: id, place: place.id, known });
        return false;
      },
    };
  }

  /** Writes a list's description into a place, and notes it as the one there now. */
  async function putMeta(place: ListPlace, id: ListId, text: string, seen: SeenMetas) {
    seen.unknown(place.id, id);
    await place.store.put(metaPath(id), text);
    seen.note(place.id, id, text);
  }

  /**
   * Empties the places of this round that are still due after a new key, and puts
   * the list's description there anew, sealed with the key of now.
   */
  async function clearWhatIsDue(
    current: ListRecord,
    places: ListPlace[],
    list: ListInfo,
    key: CryptoKey | undefined,
    asRead: () => boolean,
    seen: SeenMetas,
  ): Promise<void> {
    const due = places.filter((place) => current.clearPending?.includes(place.id));
    if (due.length === 0) return;
    const meta: ListMeta = {
      id: list.id,
      name: list.name,
      updatedAt: list.updatedAt ?? Date.now(),
      ...(list.archiveSize !== undefined ? { archiveSize: list.archiveSize } : {}),
      ...(list.private ? { private: true } : {}),
      ...(list.private && list.openPrivately ? { openPrivately: true } : {}),
    };
    // Public again: the key it had, kept for the mark that proves it.
    const own = await vault.loadListKey(list.id);
    const metaSeal = `meta|${list.id}`;
    for (const place of due) {
      // Made private or public, or a new key, meanwhile: the description below would say what
      // is no longer so. The places left stay due, for the next round.
      if (!asRead()) break;
      try {
        await place.log.clear(list.id);
        await place.store.makeFolders(listFolder(list.id));
        if (list.private && own) {
          await place.store.put(
            secretPath(list.id),
            await sealText(own, JSON.stringify(meta), `secret|${list.id}`),
          );
          const open = { id: list.id, name: '', updatedAt: meta.updatedAt, private: true };
          await putMeta(place, list.id, await sealText(key, JSON.stringify(open), metaSeal), seen);
        } else if (!list.private) {
          // Without the key here the old secret stays: removing it proves nothing, and a
          // device holding the key keeps the list private until the mark is there.
          if (own) {
            const mark = await publicMark(own, list.id, meta.updatedAt);
            await place.store.put(secretPath(list.id), mark);
          }
          await putMeta(place, list.id, await sealText(key, JSON.stringify(meta), metaSeal), seen);
        }
        current.cursors[place.id] = {};
        current.sent[place.id] = 0;
        current.clearPending = current.clearPending?.filter((id) => id !== place.id);
        deps.log('list-place-cleared', { list: list.id });
      } catch (error) {
        // Not now: the place stays due (neither read nor written for this list) and the next
        // round tries again; said, so that a place that never empties does not go unnoticed.
        deps.log('list-place-clear-error', {
          list: list.id,
          message: errorKind(error),
        });
        placeError(place.id, error);
      }
    }
    await store(current);
  }

  /** Whether a text has the form of a sealed file (as opposed to a damaged one). */
  function looksSealed(text: string): boolean {
    try {
      const box: unknown = JSON.parse(text);
      // Both formats (v2 since 0.41.0): else a list sealed with another key would
      // count as damaged instead of locked.
      return (
        isRecord(box) &&
        (box.v === 1 || box.v === 2) &&
        typeof box.iv === 'string' &&
        typeof box.d === 'string'
      );
    } catch {
      // ignore: not JSON: damaged, not sealed.
      return false;
    }
  }

  /**
   * A private list's sealed description, opened with a key; `OLD_FORMAT` if the key fits but
   * the form is from before 0.41 (no longer read, its content not taken).
   */
  async function openMeta(
    key: CryptoKey,
    sealed: string | undefined,
    listId: ListId,
  ): Promise<ListMeta | typeof OLD_FORMAT | undefined> {
    if (!sealed) return undefined;
    try {
      return parseAs(await openText(key, sealed, { context: `secret|${listId}` }), isListMeta);
    } catch (error) {
      if (error instanceof SyncError && error.reason === 'old-format') return OLD_FORMAT;
      // ignore: another key or damaged: not opened; the caller takes it as locked or unsure.
      return undefined;
    }
  }

  /** The key a list's files and events are sealed with: its own if private. */
  async function keyOf(list: { id: ListId; private?: boolean }, key: CryptoKey | undefined) {
    return list.private ? await vault.loadListKey(list.id) : key;
  }

  /** Events left out this round because they do not fit, for the log. */
  let droppedEvents = 0;

  const sealWith = (key: CryptoKey | undefined): Seal => ({
    seal: async (events: RoomEvent[], context?: string) =>
      sealText(key, JSON.stringify(events), context),
    open: async (data: string, context?: string) => {
      // Events that do not fit are left out, said once per round; the pack then does not
      // count as read (`EventsLeftOut`), so that nothing claims what was left out.
      const { events, dropped } = roomEvents(JSON.parse(await openText(key, data, { context })));
      if (dropped > 0) {
        droppedEvents += dropped;
        throw new EventsLeftOut(events, dropped);
      }
      return events;
    },
  });

  /**
   * A list's turn, after its events were read: the newest request to take it out of older
   * backups in its state is taken up (or noted, for a list not private here), and one asked
   * for here goes out, sealed with the list's key like its other events (which lists may ask
   * is the jobs' to say: private ones). Looked for in every round, not only one that read
   * something: the stored jobs not readable or writable now are logged, and the next round
   * looks again, also when nothing new arrives for the list.
   */
  async function cleanupRequests(
    list: ListInfo,
    current: ListRecord,
    clock: Clock,
    seal: Seal,
    ready: ListPlace[],
    configured: readonly PlaceId[],
    asRead: () => boolean,
    mayWrite: (place: PlaceId) => Promise<boolean>,
  ): Promise<void> {
    const cleanups = deps.cleanups;
    if (!cleanups) return;
    const logged = (error: unknown) => {
      deps.log('backups-clean-request-error', { message: errorForLog(error) });
      return undefined;
    };
    const newest = newestRequest(current.state);
    if (newest !== undefined) {
      await cleanups.seen(list.id, newest, Boolean(list.private)).catch(logged);
    }
    // Made private or public, or a new key, since this round read the lists: `seal` is the
    // key of before. The next round sends it, sealed with the key of now.
    if (!asRead()) return;
    const asked = await cleanups.toSend(list.id).catch(logged);
    if (asked === undefined) return;
    const event = requestEvent(crypto.randomUUID(), clock.tick(), asked);
    // Into a pack first, and the record stored with it: a stop after it only sends it once more.
    await addOwn(current, [event], seal);
    await store(current);
    try {
      await push(current, ready, seal, [], configured, placeError, mayWrite);
    } finally {
      await store(current);
    }
    // ignore: logged; still marked, it goes out once more with the next round (harmless).
    await cleanups.sent(list.id, asked, event.hlc).catch(logged);
  }

  async function round(
    places: ListPlace[],
    key: CryptoKey | undefined,
    self: Device,
    configured: readonly PlaceId[] = places.map((place) => place.id),
  ): Promise<boolean> {
    for (const id of [...knownPlaces.keys()]) {
      if (!configured.includes(id)) knownPlaces.delete(id);
    }
    for (const id of [...notesByPlace.keys()]) {
      if (!configured.includes(id)) notesByPlace.delete(id);
    }
    // Packs waiting at a place no longer set up are not waited for any more.
    for (const id of [...waiting.keys()]) {
      if (!configured.includes(id as PlaceId)) waiting.delete(id);
    }
    for (const place of places) knownPlaces.set(place.id, place);
    lastPlaces = [...knownPlaces.values()];
    // Errors of this round only, from its first write on.
    placeErrors = new Map();
    listErrors = new Map();
    lastSelf = self;
    lastKey = key;
    if (places.length === 0) {
      // No place opened (all away, right after a start too): the read-only lists stay shown
      // as last read, from their records once the background started anew.
      let shown = false;
      for (const list of deps.lists()) {
        if (!isListId(list.id)) continue;
        shown = (await showAsStored(list)) || shown;
      }
      return shown;
    }
    const member = self.id;
    const device = self.name;

    // The first list has the same id on every device: before it goes out the first time, it
    // gets one of its own and the device's name, so that devices do not mix their lists.
    if (
      deps.lists().some((l) => l.id === MAIN_LIST) &&
      !(await records.ids()).includes(MAIN_LIST)
    ) {
      const to = newListId();
      try {
        await deps.renameList(MAIN_LIST, to, device);
        deps.log('lists-first-renamed', {});
      } catch (error) {
        // It keeps its id and stays here (`unsure` below): nothing of it goes out in this round,
        // the other lists go on, and the next round tries again.
        listErrors.set(MAIN_LIST, t.background.firstListNotSent);
        deps.log('list-error', { list: MAIN_LIST, message: errorKind(error) });
      }
    }

    // Which lists there are.
    const seen = seenMetas();
    const { metas, invisible, sealedIn, unsure, seenIn, proven, unread, held, keyFound } =
      await readMetas(places, key, seen);
    /**
     * Asked right before anything of a list is written into a place: whether its description
     * there is still the one this round decided on. Made private or given a new key by another
     * device since, everything sealed here would lie there for whoever holds the key of before.
     * Changed or not readable: the list waits in that place for the next round.
     */
    const mayWriteOf = (id: ListId) => async (placeId: PlaceId) => {
      const place = places.find((p) => p.id === placeId);
      return place !== undefined && (await seen.still(place, id));
    };
    // The first list without an id of its own yet: neither sent nor read, nor described.
    if (listErrors.has(MAIN_LIST)) unsure.add(MAIN_LIST);
    const recorded = await records.ids();
    // Missing here without having been deleted here: not one this device had and gave up.
    const synced = new Set(
      recorded.filter(
        (id) => deps.lists().some((l) => l.id === id) || (deps.deletedHere?.(id) ?? true),
      ),
    );
    lastDescribed = new Set([
      ...seenIn.keys(),
      ...deps.lists().flatMap((l) => (unread(l.id).size > 0 ? [l.id] : [])),
    ]);
    // Deleted here while locked, open here now: that deletion never goes out. Its record goes,
    // and the list arrives again like one from another device.
    const here = new Set(deps.lists().map((l) => l.id));
    for (const id of openedAfterDeletion(held, invisible, here, synced)) {
      await forget(id);
      synced.delete(id);
      passive.delete(id);
      deps.log('list-locked-deletion-dropped', { list: id });
    }
    const before = new Map(deps.lists().map((l) => [l.id, Boolean(l.private)]));
    // In use here: changed here lately, or with open windows. Deleted elsewhere, such
    // a list is kept and the user asked. Only asked of lists with a deletion mark.
    const now = Date.now();
    const inUse = new Set<ListId>();
    for (const list of deps.lists()) {
      if (deps.statusOf(list.id) !== 'active') continue;
      if (metas.get(list.id)?.deletedAt === undefined) continue;
      const record = await records.load(list.id);
      const own = record ? lastChange(record.state, record.member) : undefined;
      // Changes made since the last round are not in the record yet: they count too.
      const pending = async () =>
        record !== undefined && (await deps.inQueue((tree) => changedHere(record, tree)));
      if ((own && now - own.at < IN_USE_MS) || deps.hasOpen?.(list.id) || (await pending())) {
        inUse.add(list.id);
      }
    }
    // Key changed here: read before the lists, so that a change made after it is not taken
    // for one this round sends (its mark stays for the next round).
    const rekeyed = new Set(await deps.rekeyed());
    // The lists as this round read them: what changes here while it awaits is kept.
    const local = deps.lists();
    const localStates = new Map(local.map((l) => [l.id, keyStateOf(l.id)]));
    // Key changed here, its record not holding what the places hold (nothing read into it, or
    // none while a place describes the list): the change would empty them and send nothing
    // back. Nothing of such a list goes out, its description neither, and it is not read with
    // the new key; the mark waits, and the settings offer to cancel it.
    const rekeyWaits = new Map<ListId, boolean>();
    for (const list of local) {
      if (!rekeyed.has(list.id) || !isListId(list.id)) continue;
      const newHere =
        deps.statusOf(list.id) === 'active' && !seenIn.has(list.id) && unread(list.id).size === 0;
      if (rekeyCanGo(await records.load(list.id), newHere)) continue;
      // What the places hold of it: private (sealed with a key here or not), or public.
      const there = metas.get(list.id);
      rekeyWaits.set(
        list.id,
        there ? Boolean(there.private) : invisible.has(list.id) || Boolean(list.private),
      );
      deps.log('list-rekey-waits', { list: list.id });
    }
    // Given a new key here before, with a place not emptied since: a description from before
    // that key locks nothing here. Newer than the key, it has the key of another device, also
    // when the list here got a new name since. A record that does not say when the list got its
    // key: only if every description that locks it was found in a place still to be emptied.
    const newKeyOwed = new Set(rekeyed);
    for (const list of local) {
      const lockedAt = invisible.get(list.id);
      const updatedAt = list.updatedAt ?? 0;
      if (lockedAt === undefined || lockedAt >= updatedAt) continue;
      const current = await records.load(list.id);
      if (!current?.clearPending?.length) continue;
      const found = [...(sealedIn.get(list.id) ?? [])];
      const allBefore =
        current.keyAt !== undefined
          ? lockedAt < current.keyAt
          : found.some(([, at]) => at === lockedAt) &&
            found.every(([place, at]) => fromBeforeKey(current, place, at, updatedAt));
      if (allBefore) newKeyOwed.add(list.id);
    }
    const waitingKeys = Object.fromEntries(rekeyWaits);
    if (JSON.stringify(waitingKeys) !== JSON.stringify(await listsRekeyWaitingSetting.getValue())) {
      await listsRekeyWaitingSetting.setValue(waitingKeys);
    }
    const unsureHere = rekeyWaits.size > 0 ? new Set([...unsure, ...rekeyWaits.keys()]) : unsure;
    const deletedAt = new Map(
      [...synced].flatMap((id) => {
        const at = deps.deletionAt?.(id);
        return at === undefined ? [] : [[id, at] as const];
      }),
    );
    const merged = mergeLists(local, metas, synced, now, {
      deletedAt,
      invisible,
      unsure: unsureHere,
      inUse: (id) => inUse.has(id),
      device: `${self.name} · ${self.browser}`,
      proven,
      rekeyedHere: newKeyOwed,
      openedNow: new Set([...keyFound, ...Object.keys(held).filter(isListId)]),
    });
    if (merged.keptPrivate.length > 0) {
      deps.log('list-public-unproven', { count: merged.keptPrivate.length });
    }
    deps.onDeletionAsks?.(merged.asked);
    // Restored or imported after its deletion: noted before anything says that it is back, so
    // that a stop in between does not bring the entries of before beside the restored ones.
    for (const { listId, deletedAt, ids } of merged.back) {
      const list = local.find((l) => l.id === listId)!;
      try {
        const restored = await record(listId, member, places);
        restored.restored = {
          before: deletedAt,
          stamp: Math.min(deletedAt, now),
          ids,
          until: now + RESTORED_FOR_MS,
        };
        await store(restored);
        deps.log('list-restored', { list: listId });
      } catch (error) {
        // Not noted (a place not read, say): the list waits as it is, for the next round.
        records.drop(listId);
        unsure.add(listId);
        merged.write = merged.write.filter((meta) => meta.id !== listId);
        merged.lists = merged.lists.map((l) => (l.id === listId ? list : l));
        deps.log('list-error', { list: listId, message: errorKind(error) });
      }
    }
    // Held with the time that locked each, before the list of them the settings show. A list
    // deleted here while locked stays locked while its record is here: its deletion waits until
    // the list opens here (made public again), and is never written over the private description.
    const localIds = new Set(local.map((l) => l.id));
    const goneLocked = [...invisible.keys()].filter((id) => !localIds.has(id) && synced.has(id));
    const locks = locksAfterRound(
      [...merged.locked, ...goneLocked],
      invisible,
      unsureHere,
      held,
      new Set([...localIds, ...synced]),
    );
    // Rounds are the only writer of `lockedListsAt` and run one at a time: what `held` read in
    // `readMetas` is still what is stored.
    // One that opened stays among them until what waits here with the key of before is sealed
    // anew (below): a stop in between leaves that to the next round.
    const opening = Object.entries(held).filter(
      ([id]) => !Object.hasOwn(locks, id) && localIds.has(id as ListId),
    );
    const heldOn: Record<string, number> = { ...locks, ...Object.fromEntries(opening) };
    if (JSON.stringify(heldOn) !== JSON.stringify(held)) {
      await lockedListsAtSetting.setValue(heldOn);
    }
    // Shown only for the lists here.
    const lockedNow = (Object.keys(locks) as ListId[]).filter((id) => localIds.has(id));
    lockedIds = new Set(lockedNow);
    if (JSON.stringify(lockedNow) !== JSON.stringify(await lockedListsSetting.getValue())) {
      await lockedListsSetting.setValue(lockedNow);
    }
    const notDeleted = new Set<ListId>();
    for (const id of merged.deleteHere) {
      const name = deps.lists().find((list) => list.id === id)?.name ?? '';
      try {
        await deps.deleteHere(id);
      } catch (error) {
        // Not deleted here: the list, its record and its entries stay as they are, and the
        // next round tries again. Dropping it anyway would leave its entries without a list,
        // and they would be taken into another one (a private list's into a normal one).
        notDeleted.add(id);
        deps.log('list-delete-failed', {
          list: id,
          message: errorKind(error),
        });
        continue;
      }
      deps.onDeletedElsewhere?.(name, metas.get(id)?.deletedBy);
      await forget(id);
      passive.delete(id);
    }
    // Applied to the lists as they are now, with no await in between: a list renamed, made
    // private, deleted or made here while the round awaited stays as the user left it (a
    // new one in place of the last, too).
    const deletedHere = new Set(merged.deleteHere.filter((id) => !notDeleted.has(id)));
    // A list new here is not loaded until the user loads it (Settings → Lists). Its status
    // comes before the list itself: a list without one counts as active, and a round or a
    // stop in between would load it. New here, it has no stored record; a copy still in
    // memory is from before it left and goes, or loading it later would take the empty
    // tree for every entry deleted (a list read only here once cleared that by reading it).
    for (const id of merged.arrived) {
      const before = deletedAt.has(id) ? await records.load(id) : undefined;
      await forget(id);
      if (before?.member === member) await records.edit(id, (now) => now ?? startedOver(before));
      await deps.setStatus(id, ARRIVED_STATUS);
    }
    await deps.editLists((current) => listsAfterRound(current, local, merged.lists, deletedHere));
    // What the rest of the round works on: the lists it merged, as they are here now.
    const mergedIds = new Set(merged.lists.map((list) => list.id));
    const roundLists = deps.lists().filter((list) => mergedIds.has(list.id));
    const readStates = new Map(roundLists.map((l) => [l.id, keyStateOf(l.id)]));
    /** Whether a list of the round is still as private, and with the key, as read here. */
    const asRead = (id: ListId) => keyStateHolds(id, readStates.get(id));
    /**
     * Writes a list's description into some places (its secret too, if private). Gives the
     * places it went into, or `null` if it cannot go out at all (private, no key here).
     */
    const writeMeta = async (
      meta: ListMeta,
      targets: readonly ListPlace[],
    ): Promise<PlaceId[] | null> => {
      let secret: string | undefined;
      let open: ListMeta = meta;
      if (meta.private) {
        // In the clear only that it is private (and whether it was deleted), no name.
        open = { id: meta.id, name: '', updatedAt: meta.updatedAt, private: true };
        const own = await vault.loadListKey(meta.id);
        // Private without its key here: nothing goes out, not even a deletion.
        if (!own) return null;
        if (meta.deletedAt !== undefined) {
          open.deletedAt = meta.deletedAt;
          // The deletion counts only sealed with the list's key.
          secret = await sealText(
            own,
            JSON.stringify({
              id: meta.id,
              name: '',
              updatedAt: meta.updatedAt,
              deletedAt: meta.deletedAt,
              ...(meta.deletedBy ? { deletedBy: meta.deletedBy } : {}),
            }),
            `secret|${meta.id}`,
          );
        } else secret = await sealText(own, JSON.stringify(meta), `secret|${meta.id}`);
      } else {
        // Public, and the key it had is here: the mark that it was made public goes along.
        // Without the key, `secret.json` is left as it is (a mark written before stays).
        const own = await vault.loadListKey(meta.id);
        if (own) secret = await publicMark(own, meta.id, meta.updatedAt);
      }
      const text = await sealText(key, JSON.stringify(open), `meta|${meta.id}`);
      const done: PlaceId[] = [];
      // A list here, made private or public or given a new key since the round read it: the
      // description says what is no longer so (a list made private, its name in the clear).
      const read = localStates.get(meta.id);
      for (const place of targets) {
        if (read && !keyStateHolds(meta.id, read)) break;
        // Nor over one written there since: a public one would go over a private one.
        if (!(await seen.still(place, meta.id))) continue;
        try {
          // WebDAV wants the folder first (409 otherwise).
          await place.store.makeFolders(listFolder(meta.id));
          // The secret first: a device reading in between finds the new pair or the old one.
          if (secret) await place.store.put(secretPath(meta.id), secret);
          await putMeta(place, meta.id, text, seen);
          done.push(place.id);
        } catch (error) {
          placeError(place.id, error);
        }
      }
      return done;
    };
    /** Every place set up is in this round: what all of them took is everywhere. */
    const allPlacesHere = configured.every((id) => places.some((place) => place.id === id));
    /**
     * A list deleted here keeps its record until its mark is in every place set up: without
     * the record, its description still alive in a place would make it arrive again, and the
     * deletion would never go out. Kept, the next round writes the mark again.
     */
    const markedEverywhere = (id: ListId, wrote: PlaceId[] | null, targets: readonly ListPlace[]) =>
      wrote === null || (allPlacesHere && unread(id).size === 0 && wrote.length === targets.length);
    /** The places whose description of a list was read: only there is one written. */
    const readFor = (id: ListId, targets: readonly ListPlace[]) =>
      targets.filter((place) => !unread(id).has(place.id));
    for (const meta of merged.write) {
      if (meta.deletedAt !== undefined && deletedAt.get(meta.id) !== meta.deletedAt) {
        try {
          await deps.deletionGoesOut?.(meta.id, meta.deletedAt);
        } catch (error) {
          // Not noted: the deletion waits for the next round. Out without its time here, it
          // would go out anew over a decision to keep the list.
          deps.log('list-error', { list: meta.id, message: errorKind(error) });
          continue;
        }
      }
      const targets = readFor(meta.id, places);
      const wrote = await writeMeta(meta, targets);
      if (meta.deletedAt !== undefined && markedEverywhere(meta.id, wrote, targets)) {
        await forget(meta.id);
      }
    }
    // A place that missed a description (away then, or set up later) gets the newest one,
    // as it gets the events: else a device using only that place never sees the list.
    const written = new Set(merged.write.map((meta) => meta.id));
    for (const meta of metas.values()) {
      if (written.has(meta.id)) continue;
      const there = seenIn.get(meta.id);
      const missing = readFor(meta.id, places).filter(
        (place) => (there?.get(place.id) ?? -1) < meta.updatedAt,
      );
      const wrote = missing.length > 0 ? await writeMeta(meta, missing) : [];
      // Deleted here, its mark not everywhere then: its record goes once the mark is.
      const deletedHere =
        meta.deletedAt !== undefined &&
        synced.has(meta.id) &&
        !deps.lists().some((list) => list.id === meta.id);
      if (deletedHere && markedEverywhere(meta.id, wrote, missing)) await forget(meta.id);
    }

    // Only lists whose id is a list id go out: never the private windows, never a path,
    // whatever got into the lists here (an older import, say). Such a list stays here.
    const sendable = roundLists.filter((list) => isListId(list.id));

    /** Lists of this round in which nothing waits any more with the key of before. */
    const sealedAnew = new Set<string>();
    /** Lists in which something may still wait with it: nothing of them goes out now. */
    const notSealedAnew = new Set<ListId>();
    // Key changed here: its old events leave the places, and it goes out anew.
    for (const list of sendable) {
      // Made private or public elsewhere: what this device sent with the other key is gone.
      // So is what waits here sealed with the key a private list had before it got a new one:
      // locked here until its key was entered, or opened by an entered key in this round.
      const opened =
        keyFound.has(list.id) || (Object.hasOwn(held, list.id) && !lockedIds.has(list.id));
      const there =
        before.has(list.id) && (opened || before.get(list.id) !== Boolean(list.private));
      if (!rekeyed.has(list.id) && !there) continue;
      // Locked here, or its description not read: nothing in or out, as for its events. The
      // mark stays until the list opens here.
      if (lockedIds.has(list.id) || unsure.has(list.id)) continue;
      // Its key change waits (see above): nothing goes, the mark stays.
      if (rekeyWaits.has(list.id)) continue;
      // Changed since this round read the lists: it would go out anew with the key of before,
      // and its mark go as if it went out with the new one. The mark stays, and the next round
      // sends it with the key of now.
      if (!asRead(list.id)) continue;
      const listKey = await keyOf(list, key);
      if (list.private && !listKey) continue;
      try {
        const current = await record(list.id, member, places);
        // Opened by the key it has now: that key is as new as the description it opened.
        const by = metas.get(list.id);
        if (opened && by?.private && !newKeyOwed.has(list.id)) current.keyAt = by.updatedAt;
        // Only opened here, with nothing read into its record yet and nothing waiting in it (made
        // anew, the databases were lost): nothing is sealed with a key of before. Started anew,
        // it would take this device's own packs there for known, and they would be lost.
        const asBefore = before.get(list.id) === Boolean(list.private);
        const nothingHeld = neverRead(current) && current.packs.length === 0;
        if (!rekeyed.has(list.id) && asBefore && nothingHeld) {
          await store(current);
          sealedAnew.add(list.id);
          continue;
        }
        if (rekeyed.has(list.id)) {
          // Every place set up is emptied, also one not in this round.
          current.clearPending = [...new Set([...configured, ...places.map((p) => p.id)])];
          current.keyAt = list.updatedAt;
          await clearWhatIsDue(current, places, list, key, () => asRead(list.id), seen);
        }
        await restart(current, sealWith(listKey));
        await store(current);
        sealedAnew.add(list.id);
        // Asked again: the awaits since gave room for another change.
        if (rekeyed.has(list.id) && asRead(list.id)) await deps.rekeyDone(list.id);
        deps.log('list-rekeyed', { list: list.id, here: rekeyed.has(list.id) });
      } catch (error) {
        // Not done (a place not read, the record not stored): nothing of the list goes out in
        // this round, its record is as it was before; the other lists go on. Its key changed
        // here, or opened by a key: still noted, tried again next round. Made public elsewhere:
        // nothing notes it, and what waits sealed with the key of before goes out as it is.
        notSealedAnew.add(list.id);
        records.drop(list.id);
        if (deps.statusOf(list.id) !== 'unloaded') {
          listErrors.set(list.id, error instanceof Error ? error.message : String(error));
        }
        deps.log('list-error', {
          list: list.id,
          message: errorKind(error),
        });
      }
    }
    if (opening.some(([id]) => sealedAnew.has(id))) {
      const still = Object.entries(heldOn).filter(([id]) => !sealedAnew.has(id));
      await lockedListsAtSetting.setValue(Object.fromEntries(still));
    }

    // Each list's events.
    let changed = false;
    const waitingNow = new Map<string, Set<ListId>>();
    const loggedWaits = new Set<string>();
    const reading = new Set<ListId>();
    /**
     * Where a list's packs wait, and why: in the log once per round and device (ids and
     * numbers only, nothing of the content), and among the lists said to wait, unless `quiet`
     * (a list not loaded here: the sync names no list the user did not load).
     */
    const blockedIn =
      (list: ListInfo, quiet = false) =>
      (place: string, blocked: Blocked) => {
        if (!quiet) {
          if (!waitingNow.has(place)) waitingNow.set(place, new Set());
          waitingNow.get(place)!.add(list.id);
        }
        const key = `${list.id}|${place}|${blocked.member}`;
        if (loggedWaits.has(key)) return;
        loggedWaits.add(key);
        deps.log('list-pack-waiting', {
          list: list.id,
          place,
          member: blocked.member,
          own: blocked.member === member,
          why: blocked.why,
          at: blocked.at,
          found: blocked.found,
          ...(blocked.reason ? { reason: blocked.reason } : {}),
          private: Boolean(list.private),
        });
      };
    /**
     * A private list not loaded here, its key here: its events are read into its record as a
     * read-only list's are, so that a removal from older backups asked for on another device
     * is taken up here, and one asked for here goes out. Nothing of it goes into the tree or
     * is shown, and nothing new of it is written but the request (packs of its own that wait
     * in the record go out with it, sealed with its key). A record of another device id is
     * left to the list's loading; places still to be emptied are left out of reading and
     * writing, the others are read and get the request. One that cannot be read is said in the
     * log only, and tried again next round.
     */
    const requestsOfUnloaded = async (list: ListInfo, seal: Seal) => {
      try {
        const current = await record(list.id, member, places);
        if (current.member !== member) return;
        const ready = places.filter((place) => !current.clearPending?.includes(place.id));
        const clock = clockFor(current);
        const gone = new Set(Object.keys(await removedDevicesSetting.getValue()));
        await pull(current, ready, seal, clock, blockedIn(list, true), placeError, gone);
        await cleanupRequests(
          list,
          current,
          clock,
          seal,
          ready,
          configured,
          () => asRead(list.id),
          mayWriteOf(list.id),
        );
        // Left or deleted meanwhile: its record goes, it is not written back.
        if (!deps.lists().some((l) => l.id === list.id)) {
          await forget(list.id);
          return;
        }
        await store(current);
      } catch (error) {
        records.drop(list.id);
        deps.log('list-error', { list: list.id, message: errorKind(error) });
      }
    };
    for (const list of sendable) {
      try {
        if (unsure.has(list.id) || notSealedAnew.has(list.id)) {
          changed = (await showAsStored(list)) || changed;
          continue;
        }
        // Locked here: its key no longer fits; nothing in or out until it does.
        if (lockedIds.has(list.id)) {
          changed = (await showAsStored(list)) || changed;
          continue;
        }
        const listKey = await keyOf(list, key);
        // Private, and its key not here (yet): it waits.
        if (list.private && !listKey) {
          changed = (await showAsStored(list)) || changed;
          continue;
        }
        const seal = sealWith(listKey);
        const status = deps.statusOf(list.id);
        if (status === 'unloaded') {
          passive.delete(list.id);
          // Never read here (new here and not loaded): a record all the same, with nothing
          // read into it. Without one, deleting the list here would not count as deleted
          // here (it would arrive again), and loading it later goes from a record that says
          // it was not in the tree, so the empty tree is not taken for entries deleted.
          // It failing is said in the log only: the sync warning names no list the user did
          // not load. The next round tries again.
          try {
            if (!(await records.load(list.id))) await store(await record(list.id, member, places));
          } catch (error) {
            records.drop(list.id);
            deps.log('list-error', { list: list.id, message: errorKind(error) });
          }
          // Private with its key here: a removal from older backups asked for elsewhere is
          // taken up, and one asked for here goes out, also while it is not loaded. Its events
          // are read into its record only: nothing goes into the tree or is shown, and no
          // snapshot is written. Its key change waiting: not read with the new key.
          if (list.private && deps.cleanups && !rekeyWaits.has(list.id)) {
            await requestsOfUnloaded(list, seal);
          }
          continue;
        }
        // Its key changed here before anything of it was read: read with the new key, the
        // events in the places would not open, and the record would count as read, so that
        // the next round emptied the places and sent nothing back. Kept as it is instead.
        if (rekeyWaits.has(list.id)) {
          changed = (await showAsStored(list)) || changed;
          continue;
        }
        // Read here (active or read only): said in the note, for tidying up.
        reading.add(list.id);
        const current = await record(list.id, member, places);
        if (current.member !== member) {
          current.member = member;
          current.seq = 0;
          // Not read in a place: the list waits for the next round (see `record`).
          for (const place of places) {
            current.seq = Math.max(current.seq, await place.log.lastSeq(list.id, member));
          }
          const before = current.seq;
          await restart(current, seal);
          // Packs this device wrote under this id before: not in the state, so read.
          if (before > 0) current.ownBefore = before;
        }
        // Once after 0.42.1: a snapshot right away, so that gaps before whole-state packs of
        // 0.41/0.42 get covered on the devices that wait at them.
        if ((current.snapshotFix ?? 0) < 1) {
          current.packsSince = Math.max(current.packsSince ?? 0, SNAPSHOT_AFTER_PACKS);
          current.snapshotFix = 1;
        }
        // A place back after a key change elsewhere is emptied first; one still to be
        // emptied is left out of reading and writing.
        if (current.clearPending?.length) {
          await clearWhatIsDue(current, places, list, key, () => asRead(list.id), seen);
        }
        const ready = places.filter((place) => !current.clearPending?.includes(place.id));
        const active = status === 'active';
        // Loaded again: what came in meanwhile goes into the tree.
        const loadedNow = active && !current.active;
        if (loadedNow) current.fresh = true;
        if (!active) current.active = false;
        // Looked at long enough: the copies stay as they are now.
        if (current.restored && current.restored.until < Date.now()) delete current.restored;
        const clock = clockFor(current);
        const gone = new Set(Object.keys(await removedDevicesSetting.getValue()));
        const heldBefore = current.ahead?.length ?? 0;
        const pulled = await pull(current, ready, seal, clock, blockedIn(list), placeError, gone);
        if (Object.values(current.emptied ?? {}).includes('new')) {
          deps.log('list-place-emptied', { list: list.id });
        }
        // Stamped too far ahead of this device's clock: held, said (how many, not what).
        const heldNow = (current.ahead?.length ?? 0) - heldBefore;
        if (heldNow > 0) {
          deps.log('list-events-ahead', { list: list.id, count: heldNow });
        }
        // Still loaded and still here, checked in the queue itself: hidden, unloaded or left
        // while reading, the list would look emptied, and that would go out as deleted. Made
        // private or public, or given a new key, while reading: `seal` is the key of before,
        // and what was added since would go out with it (#295).
        const stillHere = () =>
          deps.statusOf(list.id) === 'active' &&
          deps.lists().some((l) => l.id === list.id) &&
          asRead(list.id);
        if (active) {
          passive.delete(list.id);
          const { value: result, saved } = await deps.inQueueSaved((tree) => {
            if (!stillHere()) return undefined;
            const agreed = deps.agreed?.of(list.id);
            const copies = deps.copiesHere?.(list.id) ?? false;
            const done = exchange(current, tree, clock, pulled, loadedNow, agreed, copies);
            // Only now: the tree has it. Said while it is still being read, an import would
            // take the list for loaded.
            current.active = true;
            deps.agreed?.set(list.id, current.agreed!);
            return done;
          });
          if (!result) {
            deps.log('list-round-skipped', { list: list.id });
            if (!deps.lists().some((l) => l.id === list.id)) await forget(list.id);
            continue;
          }
          const { applied, events, foreign } = result;
          if (applied) deps.follow(applied);
          // Named entries of another list here: left where they are, said (a count only).
          if (foreign) {
            deps.log('list-foreign-skipped', { list: list.id, count: foreign });
          }
          if (!saved) {
            // The tree is not in the database: the record goes back to the one stored before
            // this round, and nothing goes out. Stored with the new `known`, a stop now would
            // leave the old tree beside it, and the next round would send what came from
            // elsewhere as deleted here. The round stores the record first after the exchange
            // (before it only when emptying a place, before reading), so the stored one is from
            // before it; what was read since is read again, as after a stop. It is taken into
            // the tree again (`fresh`). Read back, not copied up front: a copy of a large list
            // in every round would cost more than the whole round.
            records.drop(list.id);
            await records.edit(list.id, (now) =>
              now && !now.fresh ? { ...now, fresh: true } : undefined,
            );
            deps.log('list-round-unsaved', { list: list.id });
            continue;
          }
          // Sealed into the record's packs before the record is stored: its `known` holds the
          // change from now on, so only a pack kept beside it still carries it out. Should
          // sealing fail, nothing is stored and the record is taken again as it was.
          await sealOwn(current, events, seal);
          // Noted before it goes out, and again after: a stop in between loses no number and
          // no change (the pack waits in the record and goes out with the next round).
          await store(current);
          try {
            await push(current, ready, seal, [], configured, placeError, mayWriteOf(list.id));
          } finally {
            await store(current);
          }
          changed ||= pulled || events.length > 0;
        } else if (pulled || !passive.has(list.id)) {
          passive.set(list.id, readOnlyTree(list, current));
          changed = true;
        } else {
          changed = renamedShown(list) || changed;
        }
        await cleanupRequests(
          list,
          current,
          clock,
          seal,
          ready,
          configured,
          () => asRead(list.id),
          mayWriteOf(list.id),
        );
        // Now and then the whole state as a snapshot; what all devices have then goes. Each
        // place on its own: one that fails is said and left out, the others still get the
        // snapshot, and tidying up follows only where it was written.
        // Made private or public, or given a new key, since this round read the lists: `seal`
        // is the key of before, and the snapshot would go out with it. The next round
        // writes it with the key of now.
        const snapshotTo = asRead(list.id) ? snapshotPlaces(current, ready, Date.now()) : [];
        if (snapshotTo.length > 0) {
          const written = await writeSnapshots(
            current,
            snapshotTo,
            seal,
            Date.now(),
            (place, error) => {
              deps.log('list-snapshot-error', {
                list: list.id,
                place,
                message: errorKind(error),
              });
              placeError(place, error);
            },
            mayWriteOf(list.id),
          );
          if (written.length > 0) {
            await pruneCovered(list.id, written, readersOf(devices, list.id, member), seal);
          }
        }
        // Left or deleted meanwhile: its record goes, it is not written back.
        if (!deps.lists().some((l) => l.id === list.id)) {
          await forget(list.id);
          continue;
        }
        await store(current);
      } catch (error) {
        // One list that cannot be synced (something in its state or a step that throws) stops
        // only itself: the other lists, the device notes and the joins go on. Its record is
        // taken again as saved, so that the next round tries it from there.
        records.drop(list.id);
        listErrors.set(list.id, error instanceof Error ? error.message : String(error));
        deps.log('list-error', {
          list: list.id,
          message: errorKind(error),
        });
      }
    }
    for (const id of [...passive.keys()]) {
      if (!roundLists.some((l) => l.id === id)) passive.delete(id);
    }
    if (droppedEvents > 0) {
      deps.log('list-events-dropped', { count: droppedEvents });
      droppedEvents = 0;
    }
    const waitedBefore = allWaiting().size;
    for (const place of places) waiting.set(place.id, waitingNow.get(place.id) ?? new Set());
    const after = allWaiting().size;
    if (after > 0 && after !== waitedBefore) deps.log('list-packs-waiting', { listCount: after });
    await presence(places, key, self, sendable, reading);
    changed = (await joins(places, sendable)) || changed;
    return changed;
  }

  /** Joining private lists: this device's requests, and those of others. */
  let joinIds: ListId[] = [];
  async function joins(places: ListPlace[], lists: ListInfo[]): Promise<boolean> {
    const stores = places.map((place) => place.store);
    let changed = false;
    /** What this round made of each join it followed: the join as it stands, or gone. */
    const followed = new Map<string, OutgoingJoin | null>();
    for (const join of await listJoinsSetting.getValue()) {
      // The key is kept only if it opens the list's description.
      const fits = async (key: CryptoKey) => {
        for (const place of places) {
          // ignore: not read there: the key is not kept on its word; the join waits a round.
          const sealed = await place.store.get(secretPath(join.listId)).catch(() => undefined);
          if (await openMeta(key, sealed, join.listId)) return true;
        }
        return false;
      };
      // The offer noted is saved before this device shows its key.
      const remember = async (noted: OutgoingJoin) => {
        await editValue(listJoinsSetting, (all) => all.map((j) => (j.id === noted.id ? noted : j)));
      };
      // ignore: the join stays as it is and is followed again next round.
      const next = await followJoin(stores, join, { fits, remember, vault }).catch(() => join);
      if (next === 'done') {
        deps.log('list-joined', {});
        changed = true;
        followed.set(join.id, null);
        continue;
      }
      if (next === 'expired') {
        followed.set(join.id, null);
        continue;
      }
      followed.set(join.id, next);
    }
    // Applied to the joins as they are now: one asked for, cancelled or confirmed by the user
    // while this round ran stays as the user left it.
    const kept = await editValue(listJoinsSetting, (now) => {
      const next = now.flatMap((join) => {
        if (!followed.has(join.id)) return [join];
        const done = followed.get(join.id);
        if (!done) return [];
        return [join.confirmed ? confirmListJoin(done) : done];
      });
      return JSON.stringify(next) === JSON.stringify(now) ? now : next;
    });
    joinIds = kept.map((join) => join.listId);
    const own = lists.filter((list) => list.private).map((list) => list.id);
    const { found, unread } = await findRequests(stores, own, vault);
    const before = await listRequestsSetting.getValue();
    /** Codes shown by the devices this one offered to, read this round. */
    const revealed = new Map<string, Partial<IncomingJoin>>();
    for (const join of found) {
      const known = before.find((b) => b.id === join.id);
      if (!known) deps.onJoinRequest(`${join.name} · ${join.browser}`, join.listId);
      const now: IncomingJoin = known ? { ...join, ...known } : join;
      if (now.offered && !now.code) {
        // ignore: no code yet: read again next round.
        const shown = await revealOf(stores, now, vault).catch(() => undefined);
        if (shown) revealed.set(join.id, shown);
      }
    }
    // Applied to the requests as they are now: one offered to, approved or rejected while
    // this round read stays as the user left it.
    await editValue(listRequestsSetting, (current) => {
      // Of a list whose requests were not all read now, those not found stay as they are:
      // unknown is not gone, and what this device noted of them first must not be lost.
      const kept = current.filter(
        (join) => unread.has(join.listId) && !found.some((f) => f.id === join.id),
      );
      const next = [...kept, ...found].flatMap((join) => {
        if (kept.includes(join)) return [join];
        const known = current.find((b) => b.id === join.id);
        // Answered meanwhile: not taken in again from the place.
        if (!known && before.some((b) => b.id === join.id)) return [];
        // What this device noted first counts, not what the place says now.
        let value: IncomingJoin = known ? { ...join, ...known } : join;
        const shown = revealed.get(join.id);
        if (shown && value.offered && !value.code) value = { ...value, ...shown };
        return [value];
      });
      return JSON.stringify(next) === JSON.stringify(current) ? current : next;
    });
    return changed;
  }

  const stores = () => lastPlaces.map((place) => place.store);
  async function incoming(id: string) {
    const join = (await listRequestsSetting.getValue()).find((j) => j.id === id);
    if (!join) throw new Error('gone');
    return join;
  }

  /** This browser session as its notes name it, made once. */
  async function noteRun(): Promise<NoteRun> {
    const known = await noteRunItem.getValue();
    if (known) return known;
    const run: NoteRun = { id: crypto.randomUUID(), lasted: 0, wrote: {} };
    await noteRunItem.setValue(run);
    return run;
  }

  /**
   * Whether another installation writes notes with this device's id (a copied browser
   * profile): this one then takes a new id. A single note it does not know is only noted and
   * written over: it may be its own, from right before a crash of the computer.
   */
  async function sharedId(
    places: ListPlace[],
    key: CryptoKey | undefined,
    id: DeviceId,
    run: NoteRun,
    now: number,
  ): Promise<boolean> {
    const lastOwn = await lastWriteSetting.getValue();
    if (lastOwn === null) return false;
    const notes: { place: PlaceId; note: Presence }[] = [];
    for (const place of places) {
      // ignore: not read there: no other installation is concluded from it.
      const text = await place.store.get(devicePath(id)).catch(() => undefined);
      if (!text) continue;
      const note = await openText(key, text, { context: `presence|${id}` })
        .then((plain) => parseAs(plain, isPresence))
        // ignore: not opened: no other installation is concluded from it.
        .catch(() => undefined);
      if (note) notes.push({ place: place.id, note });
    }
    const writers = await noteWritersSetting.getValue();
    const judged = judgeOwnNotes(notes, lastOwn, run, writers, now);
    if (judged.verdict === 'own') return false;
    if (judged.verdict === 'shared') {
      await noteWritersSetting.setValue({ runs: writers.runs });
      return true;
    }
    await noteWritersSetting.setValue({ ...writers, stranger: judged.stranger });
    // Written over in this round, not only when due: another installation that still writes
    // notices it, or writes again and is noticed here.
    written = undefined;
    deps.log('device-note-unknown', {});
    return false;
  }

  /**
   * This device's note in the places: name, browser, when it was last there, its open
   * windows and active lists; written when that changes, else every few minutes. The others'
   * notes are read every round.
   */
  async function presence(
    places: ListPlace[],
    key: CryptoKey | undefined,
    self: Device,
    lists: ListInfo[],
    reading: ReadonlySet<ListId>,
  ) {
    // Private windows and windows of private lists never go out, not even as an id. Which
    // lists are private is read in the queue, with the tree: one made private just before
    // has its windows left out.
    const open = await deps.inQueue((tree) => {
      const kept = new Set(
        deps
          .lists()
          .filter((list) => list.private)
          .map((list) => list.id),
      );
      return openForNote(
        tree.root.children.map((id) => tree.get(id)),
        (listId) => neverStored(listId) || kept.has(listId),
      );
    });
    const now = Date.now();
    const run = await noteRun();
    if (await sharedId(places, key, self.id, run, now)) {
      await lastWriteSetting.setValue(null);
      // The places this session wrote to hold the other one's note from now on.
      await noteRunItem.setValue(null);
      deps.onSharedId();
      return;
    }
    const active = lists.filter((l) => deps.statusOf(l.id) === 'active').map((l) => l.id);
    const reads = [...reading];
    if (presenceDue(written, { open, name: self.name, lists: active, reads }, now)) {
      const session = noteWritten(run, now);
      const note: Presence = {
        name: self.name,
        browser: self.browser,
        app: self.app,
        seenAt: now,
        open,
        lists: active,
        reads,
        run: run.id,
        lasted: session.lasted,
      };
      const text = await sealText(key, JSON.stringify(note), `presence|${self.id}`);
      // Noted before it is written: stopped in between (an update, a place that
      // fails), the note there is never newer than what this device knows it wrote. Only a
      // crash of the computer can take that memory back (`judgeOwnNotes`).
      const writers = await noteWritersSetting.getValue();
      const withThis = withRun(writers, run.id);
      if (withThis !== writers) await noteWritersSetting.setValue(withThis);
      await lastWriteSetting.setValue(now);
      const wrote = { ...run.wrote };
      let stored = false;
      for (const place of places) {
        // A place that refuses it is noted; the round goes on.
        try {
          await place.store.makeFolders('devices');
          await place.store.put(devicePath(self.id), text);
          wrote[place.id] = now;
          stored = true;
        } catch (error) {
          placeError(place.id, error);
        }
      }
      await noteRunItem.setValue({ ...session, wrote });
      // Refused everywhere: not counted as written, so the next round tries again instead of
      // waiting for the interval.
      if (stored) written = { open, seenAt: now, name: self.name, lists: active, reads };
    }
    /** Removed devices: up to which of its notes (their own time) each counts as removed. */
    const removed = { ...(await removedDevicesSetting.getValue()) };
    let learned = false;
    for (const place of places) {
      let entries;
      try {
        entries = await place.store.list('devices');
      } catch {
        // ignore: not reachable now: what it showed last time stays.
        continue;
      }
      const notes = new Map<DeviceId, Presence>();
      const before = notesByPlace.get(place.id);
      for (const entry of entries) {
        if (entry.folder || !entry.name.endsWith('.json')) continue;
        const id = entry.name.slice(0, -'.json'.length);
        // Only devices' notes: the name is a device's id, used as a key and in paths.
        if (!isDeviceId(id)) continue;
        const text = await unknownOnError(place.store.get(devicePath(id)));
        if (text === UNKNOWN) {
          // Not read now: the note read before stays (a device left out would not be waited
          // for when tidying up).
          const known = before?.get(id);
          if (known) notes.set(id, known);
          continue;
        }
        if (!text) continue;
        let plain: string;
        try {
          plain = await openText(key, text, { context: `presence|${id}` });
        } catch {
          // ignore: another key: a device that has not got this one yet.
          continue;
        }
        const note = parseAs(plain, isPresence);
        const gone = removed[id];
        if (note && id !== self.id && gone !== undefined && note.seenAt <= gone) {
          // A note from before its removal, in a place the removal did not reach (away
          // then, failing, or not known yet): the removal is finished here now.
          await finishRemoval(place, id, gone, key);
          continue;
        }
        if (note) {
          notes.set(id, note);
          continue;
        }
        // Removed on another device: not waited for here either, and not shown.
        const mark = parseAs(plain, isRemovedNote);
        if (!mark || id === self.id) continue;
        // A mark from far ahead counts as made now, and goes back there so: else it would
        // hide the device for good, and the others would pass over its gaps.
        const upTo = notFarAhead(mark.removed, now);
        if (upTo !== mark.removed) {
          deps.log('device-mark-ahead', { place: place.id });
          await finishRemoval(place, id, upTo, key);
        }
        if (upTo > (removed[id] ?? -Infinity)) {
          removed[id] = upTo;
          learned = true;
        }
      }
      notesByPlace.set(place.id, notes);
    }
    // Every place set up, also those not read in this round; with where each note is.
    const found = new Map<DeviceId, RoomMember>();
    for (const [placeId, notes] of notesByPlace) {
      for (const [id, note] of notes) {
        // From before its removal (read in an earlier round, or the removal was learned
        // from another place just now): not shown.
        if (id !== self.id && note.seenAt <= (removed[id] ?? -Infinity)) continue;
        const known = found.get(id);
        const where = [...(known?.places ?? []), placeId];
        found.set(
          id,
          !known || note.seenAt > known.seenAt
            ? { ...note, member: id, self: id === self.id, places: where }
            : { ...known, places: where },
        );
      }
    }
    // Its own note is gone (an emptied place): written again next round.
    if (!found.has(self.id)) written = undefined;
    // A removed device that is there again (written after it was removed): waited for
    // again like any other.
    const back = Object.keys(removed)
      .filter(isDeviceId)
      .filter((id) => found.has(id));
    if (back.length > 0 || learned) {
      // Merged with the setting as it is now: a removal clicked while the notes were read
      // stays.
      await editValue(removedDevicesSetting, (now) => {
        const current = { ...now };
        for (const [id, upTo] of Object.entries(removed)) {
          if (isDeviceId(id) && upTo > (current[id] ?? -Infinity)) current[id] = upTo;
        }
        for (const id of back) {
          if (found.get(id)!.seenAt > (current[id] ?? -Infinity)) delete current[id];
        }
        return current;
      });
    }
    devices = [...found.values()].sort(
      (a, b) => Number(b.self) - Number(a.self) || b.seenAt - a.seenAt,
    );
    deps.onDevices(devices);
  }

  /**
   * A removed device's note in a place gives way to a mark saying up to which of its notes it
   * is removed: the other devices learn it from there, stop waiting for its packs and do not
   * show it. A note it writes later is newer and takes the mark's place: it is back. Its
   * snapshots stay: tidying up may have left one of them the only cover of events that are
   * gone, for a device that loads the list later. A place that fails is tried again in a
   * later round.
   */
  async function finishRemoval(
    place: ListPlace,
    id: DeviceId,
    upTo: number,
    key: CryptoKey | undefined,
  ): Promise<void> {
    try {
      const mark = await sealText(key, JSON.stringify({ removed: upTo }), `presence|${id}`);
      await place.store.makeFolders('devices');
      await place.store.put(devicePath(id), mark);
    } catch (error) {
      deps.log('device-remove-failed', {
        place: place.id,
        message: errorKind(error),
      });
    }
  }

  async function removeDevice(id: DeviceId) {
    // Up to its last note, in its own time: a note it writes later is newer, whatever the
    // clock here says.
    const upTo = devices.find((device) => device.member === id)?.seenAt ?? Date.now();
    // Nothing more comes from it: its packs are no longer waited for.
    await editValue(removedDevicesSetting, (removed) => ({
      ...removed,
      [id]: Math.max(removed[id] ?? -Infinity, upTo),
    }));
    // Each place on its own: one that fails does not keep the others from it.
    for (const place of lastPlaces) await finishRemoval(place, id, upTo, lastKey);
    for (const notes of notesByPlace.values()) notes.delete(id);
    devices = devices.filter((device) => device.member !== id);
    deps.onDevices(devices);
    deps.log('device-removed', {});
  }

  async function forgetPlaces(forgotten: readonly PlaceId[]): Promise<void> {
    for (const id of forgotten) {
      knownPlaces.delete(id);
      notesByPlace.delete(id);
      waiting.delete(id);
      placeErrors.delete(id);
    }
    lastPlaces = [...knownPlaces.values()];
    for (const id of await records.ids()) {
      await records.edit(id, (now) => now && withoutPlaceState(now, forgotten));
    }
  }

  return {
    round,
    forgetPlaces,
    waiting: () => [...allWaiting()],
    locked: () => [...lockedIds],
    lockedLoaded: () => [...lockedIds].filter((id) => deps.statusOf(id) !== 'unloaded'),
    placeErrors: () => placeErrors,
    listErrors: () => listErrors,
    passive: () => [...passive.values()],
    devices: () => devices,
    activity: async () =>
      Promise.all(
        deps.lists().map(async (list) => {
          const record = await records.load(list.id);
          const last = record
            ? lastChange(record.state, undefined, [record.member, ...devices.map((d) => d.member)])
            : undefined;
          return {
            listId: list.id,
            ...(last ? { changedAt: last.at, changedBy: last.member } : {}),
            self: last !== undefined && last.member === record?.member,
          };
        }),
      ),
    removeDevice,
    forget,
    load: (id) => records.load(id),
    described: (id) => lastDescribed?.has(id) ?? true,
    ids: () => [...new Set([...deps.lists().map((list) => list.id), ...joinIds])],
    join: async (code) => {
      const listId = listOfInvite(code);
      if (!listId) throw new Error('not-an-invite');
      const self = lastSelf;
      if (lastPlaces.length === 0 || !self) throw new Error('no-place');
      const join = await requestJoin(stores(), listId, self, vault);
      joinIds = [...joinIds, listId];
      await editValue(listJoinsSetting, (joins) => [...joins, join]);
    },
    cancelJoin: async (id) => {
      const join = (await listJoinsSetting.getValue()).find((j) => j.id === id);
      if (join) await dropJoin(stores(), join.listId, id, vault);
      // The joins as they are after dropping it: a round may have changed them meanwhile.
      await editValue(listJoinsSetting, (joins) => joins.filter((j) => j.id !== id));
    },
    confirmJoin: async (id) => {
      await editValue(listJoinsSetting, (joins) => {
        if (!joins.find((j) => j.id === id)?.code) throw new Error('not-ready');
        return joins.map((j) => (j.id === id ? confirmListJoin(j) : j));
      });
    },
    checkJoin: async (id) => {
      const join = await incoming(id);
      await offerJoin(stores(), join, lastSelf?.name ?? '', vault);
      // The code follows once the new device showed its key (next rounds).
      await editValue(listRequestsSetting, (all) =>
        all.map((j) => (j.id === id ? { ...j, offered: true } : j)),
      );
    },
    approveJoin: async (id) => {
      await approveJoin(stores(), await incoming(id), vault);
      await editValue(listRequestsSetting, (all) => all.filter((j) => j.id !== id));
      deps.log('list-join-approved', {});
    },
    rejectJoin: async (id) => {
      const join = await incoming(id);
      await dropJoin(stores(), join.listId, id, vault);
      await editValue(listRequestsSetting, (all) => all.filter((j) => j.id !== id));
    },
  };
}
