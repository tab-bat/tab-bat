/**
 * The lists of this device, as the background keeps them: which there
 * are, which are loaded here, where new windows go, and what the settings page asks of them
 * (the `lists-*` requests). Split out of the tracker; the settings and the keys are
 * passed in, so that it runs in a test without a browser.
 */
import { createBackup, type BackupData } from '../backup';
import { errorKind } from '../diagnostics';
import { inEveryLanguage, t } from '../i18n';
import { firstListStep } from '../lists/empty-first-list';
import { entriesOf, planImportLists } from '../lists/import-lists';
import { arrivalNoted, withoutSeen } from '../lists/arrived';
import { ARRIVED_STATUS, asksStill, keptAfter, type DeletionAsk } from '../lists/registry';
import { recordStore, type RecordStore } from '../lists/record-store';
import { listsAtStart, lostLists, sameLists } from '../lists/lists-at-start';
import { neverRead, parkedChangedHere, rekeyCanGo, type ListRecord } from '../lists/replica';
import { localNode } from '../shared/apply';
import { materialize } from '../shared/crdt';
import { LEAVE_PASSPHRASE_MIN, passphraseFits, type LeaveCopyMade } from '../lists/leave';
import {
  onlyList,
  sealPrivateLists,
  sealWithPassphrase,
  withoutListInClear,
} from '../lists/sealed-backup';
import type { SettingsAnswer, SettingsSyncMessage } from '../messages';
import {
  arrivedListsSetting,
  editValue,
  listDeletionAsksSetting,
  collapsedListsSetting,
  connectedTargets,
  defaultListSetting,
  defaultPrivateListSetting,
  hiddenListsSetting,
  lastArchiveSizeSetting,
  listsRekeyedSetting,
  listsRekeyWaitingSetting,
  lockedListsSetting,
  listsSetting,
  listStatusSetting,
  LIST_STATUSES,
  serverSetting,
  syncSetting,
  syncStatusSetting,
  type ListStatus,
} from '../settings';
import type { ParkedList, TreeStore } from '../storage/db';
import { codeFromBytes, exportRaw, generateKey, keyFromCode } from '../sync/format';
import { keyStore, type KeyStore } from '../sync/keystore';
import {
  editLists as editedLists,
  groupLists,
  listOf,
  parkList,
  shrunkArchives,
  stampAfter,
  topLevelIn,
  unfinishedDeletions,
  validArchiveSize,
  unparkList,
  withoutReserved,
  type ListEdit,
  type ListInfo,
} from '../tree/lists';
import {
  keptPrivate,
  keptPrivateIds,
  listPrivacy,
  neverStored,
  opensPrivately,
  stoppedOpeningPrivately,
  type WindowInList,
  type ListPrivacy,
} from '../tree/private-list';
import {
  DEFAULT_ARCHIVE_SIZE,
  UNLIMITED_ARCHIVE,
  type BrowserWindow,
  type TreeSync,
} from '../tree/sync';
import { Tree } from '../tree/tree';
import {
  MAIN_LIST,
  newListId,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
} from '../tree/types';
import {
  addCleanups,
  cleanedBy,
  NOTHING_COUNTED,
  storedCleanups,
  type BackupCleanup,
  type CleanupCount,
  type StoredCleanups,
} from './backup-cleanup';
import { afterRun, madePublic, waitingFor } from '../lists/backup-cleanups';
import { own } from '../guards';
import { isKnown, unknownOnError } from '../unknown';
import { errorText, type Commit, type Undoable } from './commit';
import type { ListSync } from './list-sync';
import { readOnlyNodes } from './remotes';
import type { RemoteTree } from './sync-engine';

/** A change of the lists as they are at that moment. */
export type ListsChange = (now: ListInfo[]) => ListInfo[];

/** A change of the lists' status as it is at that moment. */
export type StatusChange = (now: Record<ListId, ListStatus>) => Record<ListId, ListStatus>;

/** A change of a set of lists (the folded ones, the ones with a key change to send). */
export type IdsChange = (now: ListId[]) => ListId[];

/** The lists with one more, or as they are if it is among them. */
export const withId =
  (id: ListId): IdsChange =>
  (now) =>
    now.includes(id) ? now : [...now, id];

/** The lists without one, or as they are if it is not among them. */
export const withoutId =
  (id: ListId): IdsChange =>
  (now) =>
    now.includes(id) ? now.filter((other) => other !== id) : now;

/**
 * The settings the lists live in; in a test, plain values. The lists, their status and the
 * marks beside them are changed by edits of the value as it is when the edit runs, never
 * written back whole: a copy read before an await would undo what changed meanwhile (a
 * list arrived, renamed, deleted; another list's key changed).
 */
export interface ListSettings {
  lists(): Promise<ListInfo[]>;
  editLists(change: ListsChange): Promise<void>;
  status(): Promise<Record<ListId, ListStatus>>;
  editStatus(change: StatusChange): Promise<void>;
  defaultList(): Promise<ListId>;
  setDefaultList(id: ListId): Promise<void>;
  collapsed(): Promise<ListId[]>;
  editCollapsed(change: IdsChange): Promise<void>;
  /** Lists whose key changed here, not yet out. */
  rekeyed(): Promise<ListId[]>;
  /** Lists locked here (the sync's); without it, as stored. */
  locked?(): Promise<ListId[]>;
  editRekeyed(change: IdsChange): Promise<void>;
  /** The archive size a list without one gets: the device's of before. */
  archiveSize(): Promise<number>;
  /** Lists that arrived later, for the quiet note (`lists/arrived.ts`). */
  editArrived(change: IdsChange): Promise<void>;
  /** The state of the sync as stored, for whether the setup is past (`arrivalNoted`). */
  syncStatus(): Promise<unknown>;
}

/** The lists in the extension's settings. */
/** How many values of the lists written here wait for their report at most. */
const WRITTEN_KEPT = 20;

export const listSettings: ListSettings = {
  lists: () => listsSetting.getValue(),
  editLists: async (change) => {
    await editValue(listsSetting, change);
  },
  status: () => listStatusSetting.getValue(),
  editStatus: async (change) => {
    await editValue(listStatusSetting, change);
  },
  defaultList: () => defaultListSetting.getValue(),
  setDefaultList: (id) => defaultListSetting.setValue(id),
  collapsed: () => collapsedListsSetting.getValue(),
  editCollapsed: async (change) => {
    await editValue(collapsedListsSetting, change);
  },
  rekeyed: () => listsRekeyedSetting.getValue(),
  editRekeyed: async (change) => {
    await editValue(listsRekeyedSetting, change);
  },
  archiveSize: async () => (await lastArchiveSizeSetting.getValue()) ?? DEFAULT_ARCHIVE_SIZE,
  editArrived: async (change) => {
    await editValue(arrivedListsSetting, change);
  },
  syncStatus: () => syncStatusSetting.getValue(),
};

export interface ListsDeps {
  commit: Commit;
  /** The tree with its sync; there once the start loaded it. */
  sync: () => TreeSync;
  store: () => TreeStore;
  settings?: ListSettings;
  keys?: Pick<KeyStore, 'loadListKey' | 'saveListKey' | 'clearListKey' | 'addPendingListKey'>;
  records?: Pick<RecordStore, 'forget' | 'ids' | 'load' | 'agreed'>;
  log: (kind: string, data?: Record<string, unknown>) => void;
  now?: () => number;
  /** Something for the other devices: the sync takes it soon. */
  changed?: () => void;
  /** The read-only lists changed: the views get them anew. */
  remotesChanged?: () => void;
  /** Closes a browser window (gone already is fine). */
  closeWindow?: (windowId: number) => Promise<void>;
  /** Before windows close for good: keeps the browser from quitting with them (`keepOneOpen`). */
  beforeClosing?: (windowIds: readonly number[]) => Promise<void>;
  /** A window as the browser has it now; undefined when it is gone or cannot be read. */
  readWindow?: (windowId: number) => Promise<BrowserWindow | undefined>;
  /** Whether a browser window is a private one. Without it, none is. */
  isPrivateWindow?: (windowId: number) => boolean;
  /** Saves and closes an open window or tab. */
  saveAndClose?: (nodeId: NodeId) => Promise<void>;
  /** Tells the user (a notice in the views). */
  notify?: (message: string) => void;
  /** Joining private lists, once the sync runs. */
  joins?: () => ListSync | undefined;
  /** A sync round right now. */
  syncNow?: () => Promise<void> | undefined;
  /**
   * The lists to be taken out of older backups, stored on this device; without it, in the
   * extension's storage, waiting for no storage location.
   */
  cleanups?: StoredCleanups;
  /**
   * Runs a list's cleanup job between sync rounds (the browser's backups if they still wait,
   * and this device's daily backups in the storage locations); none while the sync does not
   * run, and the job waits.
   */
  runCleanups?: (listId: ListId) => Promise<Map<ListId, BackupCleanup>>;
  /**
   * What every cleanup run so far did for a list, added up (`SyncEngine.cleaned`): a run of a
   * sync round may take up the job while the request runs, and its work counts too.
   */
  cleaned?: (listId: ListId) => CleanupCount;
}

/**
 * Where imported entries go (see `importTarget`), and the lists the import made here for
 * them.
 */
export type ImportTarget = ((sourceList: ListId) => ListId | null) & {
  made: ListId[];
  /** Those made under their own id, which may be lists deleted before (`ListInfo.restoredFrom`). */
  restored: ListId[];
  /** Lists whose entries stay out as they are not active here, with their names. */
  notActive: ReadonlyMap<ListId, string>;
  /** The same for lists that are active, but not loaded by a round yet. */
  loading: ReadonlyMap<ListId, string>;
};

/** The requests of the settings page about lists. */
export type ListsMessage = Extract<SettingsSyncMessage, { type: `lists-${string}` }>;

export function isListsMessage(message: SettingsSyncMessage): message is ListsMessage {
  return message.type.startsWith('lists-');
}

/**
 * A list's entries as its record holds them, as a tree with a root: its windows marked with
 * the list. None when nothing was read into it (or there is no record); "damaged" when what
 * it holds cannot be read as a tree (too many nodes, say), which an empty copy must not hide.
 */
export function entriesOfRecord(
  record: ListRecord | undefined,
  listId: ListId,
): TreeNode[] | 'damaged' {
  if (!record || neverRead(record)) return [];
  const { nodes, error } = readOnlyNodes([...materialize(record.state).values()].map(localNode));
  if (error) return 'damaged';
  return nodes.map((node) => (node.parentId === ROOT_ID ? { ...node, listId } : node));
}

/**
 * Where the copy taken along when leaving a list not active here comes from: its parked
 * entries, its record, or nothing. The record when it read anything, unless the parked entries
 * hold changes made here that it does not (they went out with no round before the list was
 * parked): what only this device has is never left behind. Else the parked entries are as old
 * as the moment the list was parked, and the record holds that and what it read since.
 */
export function leaveSource(
  parked: ParkedList | undefined,
  record: ListRecord | undefined,
  /** The last agreement with the record that the parked entries have; without it, its own. */
  agreed: number = record?.agreed ?? 0,
): 'parked' | 'record' | 'none' {
  const hasParked = (parked?.top.length ?? 0) > 0;
  if (!record || neverRead(record)) return hasParked ? 'parked' : 'none';
  if (!parked || !hasParked) return 'record';
  // Gone back to before the record in a crash: what differs is older, not a change made here.
  if (agreed < (record.agreed ?? 0)) return 'record';
  const root = { id: ROOT_ID, type: 'root', parentId: null, children: parked.top } as TreeNode;
  return parkedChangedHere(record, Tree.fromNodes([root, ...parked.nodes])) ? 'parked' : 'record';
}

/** An answer to the settings page: the result, or the error as text. */
export function answer<T>(work: () => Promise<T>): Promise<SettingsAnswer<T>> {
  return work().then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({
      ok: false as const,
      error: error instanceof Error ? error.message : String(error),
    }),
  );
}

export class ListsController {
  lists: ListInfo[] = [{ id: MAIN_LIST, name: '' }];
  status: Record<ListId, ListStatus> = {};
  defaultList: ListId = MAIN_LIST;
  /** Lists not in the tree here (passive or not loaded), as stored. */
  parked = new Map<ListId, ParkedList>();
  /** The list of the window that was in front last: where its new windows go. */
  focusedList: ListId | undefined;
  /** Where new private windows go: the chosen list if it is still one. */
  defaultPrivateList: ListId = PRIVATE_LIST;
  /**
   * Lists whose entries are out of the tree for their deletion, the rest of it not written
   * yet: gone here, and left out of every write of the lists (see `finishDeletion`).
   */
  private readonly deleting = new Set<ListId>();
  /** Lists that have another id, their old one not out of the settings yet (`renameList`). */
  private readonly renamed = new Map<ListId, ListId>();
  /** Lists deleted here whose deletion may still have to go out (`ListMarks.deleted`). */
  private deleted = new Set<ListId>();
  /** The time such a deletion went out with (`ListMarks.deletedAt`). */
  private deletedAt = new Map<ListId, number>();
  /** The lists as the tree's database has them (`ListMarks.lists`); undefined: not written. */
  private listsKept: readonly ListInfo[] | undefined;
  /** Lists whose stored number goes with their mark of a deletion (see `load`). */
  private readonly refilled = new Set<ListId>();
  /**
   * The values of the lists this background wrote and the storage has not reported back yet,
   * oldest first: a report of an older one comes after a newer one is in `lists` already.
   */
  private readonly written: string[] = [];
  /**
   * How often each list's key changed (made private, a new key, made public) while this
   * background runs, and the counts when a round of the sync last read the marks of the
   * key changes to send (`rekeyedForRound`, `rekeyDone`).
   */
  private readonly keyChanges = new Map<ListId, number>();
  private keyChangesSeen = new Map<ListId, number>();

  private readonly settings: ListSettings;
  private readonly keys: NonNullable<ListsDeps['keys']>;
  private readonly records: NonNullable<ListsDeps['records']>;
  private readonly cleanups: StoredCleanups;
  private readonly now: () => number;

  constructor(private readonly deps: ListsDeps) {
    this.settings = deps.settings ?? listSettings;
    this.keys = deps.keys ?? keyStore();
    this.records = deps.records ?? recordStore();
    this.cleanups =
      deps.cleanups ?? storedCleanups({ places: async () => [], lists: () => this.lists });
    this.now = deps.now ?? Date.now;
  }

  private get sync(): TreeSync {
    return this.deps.sync();
  }

  private log(kind: string, data?: Record<string, unknown>): void {
    this.deps.log(kind, data);
  }

  /**
   * Reads the lists at the start; the first list gets a name, every list an archive size.
   * `nodes`: the stored entries of the tree. Gives how many lists were found by their entries
   * only (`ListInfo.lost`).
   */
  async load(nodes: readonly TreeNode[] = []): Promise<{ lost: number }> {
    const store = this.deps.store();
    const parked = await store.loadParked();
    const marks = await store.loadMarks();
    this.deps.commit.holdAgreed(marks.agreed);
    this.deps.commit.loadCopies(marks.copies);
    this.deleted = marks.deleted;
    this.deletedAt = marks.deletedAt;
    this.listsKept = marks.lists;
    const stored = withoutReserved(await this.settings.lists());
    /** The lists with entries on this device, in the tree or parked. */
    const inTree = new Set(
      nodes.flatMap((n) => (n.parentId === ROOT_ID ? [n.listId ?? MAIN_LIST] : [])),
    );
    const withEntries = new Set([
      ...inTree,
      ...parked.flatMap((list) => (list.top.length > 0 ? [list.listId] : [])),
    ]);
    // The settings and the databases each go back on their own in a crash of the computer:
    // the lists are what the settings and the copy beside the tree say together.
    const missing = (marks.lists ?? []).some((list) => !stored.some((l) => l.id === list.id));
    const ids = missing || !marks.lists ? await unknownOnError(this.records.ids()) : [];
    // Records not readable: whether one is there is not known, so nothing counts as gone.
    const isHere = (id: ListId) => withEntries.has(id) || !isKnown(ids) || ids.includes(id);
    const lists = listsAtStart(stored, marks.lists, isHere);
    for (const id of marks.deleted) {
      if (withEntries.has(id)) continue;
      if (lists.some((list) => list.id === id)) {
        // In the settings, marked as deleted, and empty here: one of the two is older, and
        // nothing tells which. Its number goes with the mark, so that its sync record fills it
        // again: empty as it is, it would send every entry as deleted.
        this.deps.commit.forgetAgreed(id);
        this.refilled.add(id);
        continue;
      }
      // Synced again after that deletion, as its record says: it was put back, and then both
      // the tree's database and the settings went back. It was lost, not deleted.
      const agreed = await unknownOnError(this.records.agreed(id));
      if (isKnown(agreed) && (agreed ?? 0) > this.deps.commit.agreedOf(id)) this.deleted.delete(id);
    }
    // Deletions that stopped half way are finished first: their entries never go back into
    // the tree, and the lists never hold them again, not even for a moment.
    const { finish, keep } = unfinishedDeletions(parked, lists);
    for (const id of finish) this.deleting.add(id);
    this.lists = lists.filter((list) => !this.deleting.has(list.id));
    if (!marks.lists) {
      // The first start with the marks: a record without its list is a deletion still to go
      // out, as before them. With entries here it is none.
      const gone = (isKnown(ids) ? ids : []).filter(
        (id) => !withEntries.has(id) && !lists.some((list) => list.id === id),
      );
      if (gone.length > 0) await store.markDeleted(gone);
      for (const id of gone) this.deleted.add(id);
    }
    this.status = await this.settings.status();
    const found = lostLists(withEntries, [...lists.map((l) => l.id), ...this.deleting]);
    const lost: ListInfo[] = [];
    for (const id of found) {
      // With its key here it was a private list of this device: it stays one for the sync too.
      const key = await unknownOnError(this.keys.loadListKey(id));
      lost.push({
        id,
        name: t.background.lostList,
        archiveSize: UNLIMITED_ARCHIVE,
        private: true,
        ...(isKnown(key) && key ? {} : { lost: true }),
      });
    }
    const back = lists.filter((list) => !stored.some((l) => l.id === list.id));
    for (const list of [...back, ...lost]) {
      // Not loaded here, as its entries say: its status comes before the list, as always.
      if (withEntries.has(list.id) && !inTree.has(list.id) && !(list.id in this.status)) {
        await this.writeStatus(list.id, 'unloaded');
      }
    }
    if (back.length + lost.length > 0) {
      this.log('lists-brought-back', { listCount: back.length, lost: lost.length });
    }
    if (lost.length > 0 || !sameLists(lists, stored)) {
      const atStart = [...this.lists, ...lost];
      this.lists = atStart;
      await this.changeLists(() => atStart).catch((error: unknown) => {
        // Not in the settings: known here all the same, put together again at the next start.
        this.log('lists-keep-error', { message: errorKind(error) });
      });
    } else await this.keepLists(this.lists);
    // The first list gets a real name once, in the language of now; from then on it is a
    // list like any other and keeps its name in exports and on other computers.
    if (this.lists.some((list) => !list.name)) {
      const name = t.background.mainList;
      await this.changeLists((now) => now.map((list) => (list.name ? list : { ...list, name })));
    }
    await this.fillArchiveSizes();
    this.defaultList = await this.settings.defaultList();
    this.parked = new Map(
      parked.flatMap((list) => {
        if (this.deleting.has(list.listId)) return [];
        // Kept as the only list: parked as any other, the mark gone (`unfinishedDeletions`).
        if (!keep.includes(list.listId)) return [[list.listId, list] as const];
        const kept = { ...list };
        delete kept.deleting;
        return [[list.listId, kept] as const];
      }),
    );
    for (const id of keep) {
      await this.deps
        .store()
        .putParked(this.parked.get(id)!)
        // ignore: still marked in the database, it is kept again with the next start.
        .catch(() => undefined);
    }
    for (const id of finish) {
      await this.finishDeletion(id, this.activeDefault()).catch((error: unknown) => {
        // Gone here all the same; the next start tries again.
        this.log('list-delete-unfinished', {
          list: id,
          message: errorKind(error),
        });
      });
    }
    return { lost: lost.length };
  }

  /**
   * Whether a list missing here was deleted here. Any other missing one was lost (the settings
   * went back in a crash, say): it comes back, and is deleted nowhere.
   */
  deletedHere(id: ListId): boolean {
    return this.deleting.has(id) || this.deleted.has(id);
  }

  /** The time the deletion of a list made here went out with; undefined: not out yet. */
  deletionAt(id: ListId): number | undefined {
    return this.deleted.has(id) ? this.deletedAt.get(id) : undefined;
  }

  /**
   * The deletion of a list goes out now, with this time. Kept before it does, so that what
   * another device decides afterwards is not taken for older. Not for one that is not deleted
   * here (any more). One whose deletion here is not finished (or failed: the next start
   * finishes it) has no mark yet to keep the time in: it waits, the caller told by the error.
   */
  async deletionGoesOut(id: ListId, at: number): Promise<void> {
    if (this.deleting.has(id)) throw new Error('deletion not finished');
    if (!this.deleted.has(id)) return;
    await this.deps.store().markDeletedAt(id, at);
    this.deletedAt.set(id, at);
  }

  /** The number of the last agreement in a list's sync record; undefined: none. */
  recordAgreed(id: ListId): Promise<number | undefined> {
    return this.records.agreed(id);
  }

  /** A list's sync record as it is now. */
  loadRecord(id: ListId): Promise<ListRecord | undefined> {
    return this.records.load(id);
  }

  /**
   * A list's deletion is in every storage location, or never goes out, and its sync record is
   * gone: its mark goes, and the number of its last agreement. Not for a list that is here
   * again: there the number stays, and a higher one than a new record's does no harm.
   */
  async deletionDone(id: ListId): Promise<void> {
    if (!this.deleted.has(id)) return;
    await this.deps.store().dropDeleted(id);
    this.deleted.delete(id);
    this.deps.commit.forgetAgreed(id);
  }

  /** What the tree's sync asks of the lists. */
  treeOptions() {
    return {
      listForNewWindow: (windowId?: number) => this.listForNewWindow(windowId),
      listOrder: () => [...this.lists.map((list) => list.id), PRIVATE_LIST],
      privacy: this.privacy,
      listForPrivateWindow: () => this.listForPrivateWindow(),
      isPrivateWindow: (windowId: number) => this.deps.isPrivateWindow?.(windowId) ?? false,
      archiveSizeOf: (id: ListId) => this.lists.find((list) => list.id === id)?.archiveSize,
      // What is in the tree, not what is wanted: a list on its way out is still here.
      activeLists: () => [
        ...this.lists.filter((l) => !this.parked.has(l.id)).map((l) => l.id),
        PRIVATE_LIST,
      ],
    };
  }

  /**
   * A list's status as the tree has it. A list that should be active but is still parked
   * (loading it failed, or it has not happened yet) is not in the tree: it counts as not
   * loaded, so that nobody (the sync above all) takes its empty place in the tree for a
   * list whose entries were all deleted. What the settings ask for is `wantedStatus`.
   */
  statusOf(id: ListId): ListStatus {
    const wanted = this.wantedStatus(id);
    return wanted === 'active' && this.parked.has(id) ? 'unloaded' : wanted;
  }

  /** A list's status as the settings ask for it; `applyListStatus` brings the tree there. */
  private wantedStatus(id: ListId): ListStatus {
    return this.status[id] ?? 'active';
  }

  /** What is private, for the lists as they are when asked (see `ListPrivacy`). */
  readonly privacy: ListPrivacy = listPrivacy(() => this.lists);

  /** Whether a list's windows are private windows. */
  privately(id: ListId): boolean {
    return opensPrivately(this.lists, id);
  }

  /** Whether what is in a list must never go into a normal one (see `keptPrivate`). */
  keptPrivate(id: ListId): boolean {
    return keptPrivate(this.lists, id);
  }

  /**
   * Whether undo steps kept from before a restart may name this list (see `undo-session.ts`):
   * a list here, loaded, and not private.
   */
  usableForUndo(id: ListId): boolean {
    return (
      this.lists.some((l) => l.id === id) && this.statusOf(id) === 'active' && !this.keptPrivate(id)
    );
  }

  /** The lists kept private now, the private windows among them. */
  keptPrivateIds(): Set<ListId> {
    return keptPrivateIds(this.lists);
  }

  /** Where new private windows go: the chosen list if it is still one, else the private windows. */
  listForPrivateWindow(): ListId {
    const id = this.defaultPrivateList;
    return !neverStored(id) &&
      this.privately(id) &&
      this.statusOf(id) === 'active' &&
      !this.parked.has(id)
      ? id
      : PRIVATE_LIST;
  }

  /**
   * The lists deleted elsewhere that a round found still in use here, stored as the questions
   * to the user: on the asks and lists as they are now, so that a decision made while the
   * round ran is not asked again. Gives the asks that are new.
   */
  async takeDeletionAsks(found: readonly DeletionAsk[]): Promise<DeletionAsk[]> {
    let before: readonly DeletionAsk[] = [];
    const next = await editValue(listDeletionAsksSetting, (now) => {
      before = now;
      return asksStill(found, this.lists, now);
    });
    return next.filter((ask) => !before.some((b) => b.listId === ask.listId));
  }

  /** A list deleted elsewhere was decided on: the question goes. */
  private async dropDeletionAsk(listId: ListId): Promise<void> {
    await editValue(listDeletionAsksSetting, (asks) =>
      asks.some((ask) => ask.listId === listId)
        ? asks.filter((ask) => ask.listId !== listId)
        : asks,
    );
  }

  listName(id: ListId): string {
    return this.lists.find((list) => list.id === id)?.name || t.background.mainList;
  }

  /** The window in front changed: its list is where new windows go. */
  noteFocusedList(windowId: number | undefined): void {
    if (windowId === undefined) return;
    const sync = this.deps.sync() as TreeSync | undefined;
    const node = sync?.tree
      .childrenOf(ROOT_ID)
      .find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    if (node && sync) this.focusedList = listOf(sync.tree.map, node.id);
  }

  /**
   * The list for a window the browser opened: of the window that was in front last (Tab-Bat's
   * own window does not count), else the default. Taken from the tree (`lastFocusedAt`), as
   * the background may have slept since and forgotten what it saw.
   */
  listForNewWindow(windowId?: number): ListId {
    let latest: TreeNode | undefined;
    const sync = this.deps.sync() as TreeSync | undefined;
    for (const node of sync?.tree.childrenOf(ROOT_ID) ?? []) {
      if (node.type !== 'window' || node.chromeWindowId === null) continue;
      if (node.chromeWindowId === windowId || node.lastFocusedAt === undefined) continue;
      // A private window's list is not where normal windows go.
      if (node.listId !== undefined && this.privately(node.listId)) continue;
      if (latest?.type !== 'window' || node.lastFocusedAt > (latest.lastFocusedAt ?? 0)) {
        latest = node;
      }
    }
    const candidate = (latest && latest.listId) ?? this.focusedList ?? this.defaultList;
    return this.statusOf(candidate) === 'active' && this.lists.some((l) => l.id === candidate)
      ? candidate
      : this.activeDefault();
  }

  /** The default list if it is active here, else the first active one. */
  activeDefault(): ListId {
    if (
      this.statusOf(this.defaultList) === 'active' &&
      this.lists.some((l) => l.id === this.defaultList)
    ) {
      return this.defaultList;
    }
    return this.lists.find((l) => this.statusOf(l.id) === 'active')?.id ?? MAIN_LIST;
  }

  /** The tree with the lists parked here, as backups and the sync see it: nothing missing. */
  nodesWithParked(): TreeNode[] {
    // Never the private list.
    const here = this.deps.commit.storableNodes(this.sync.tree.all());
    if (this.parked.size === 0) return here;
    const all = here.filter((node) => node.type !== 'root');
    const root = here.find((node) => node.type === 'root')!;
    const parked = [...this.parked.values()];
    const top = [...root.children, ...parked.flatMap((list) => list.top)];
    return [{ ...root, children: top }, ...all, ...parked.flatMap((l) => l.nodes)];
  }

  /** Everything as a backup, private lists sealed with their keys. */
  backupData(): Promise<BackupData> {
    return this.backupDataOf(this.nodesWithParked(), this.now());
  }

  /**
   * These entries as a backup, made as every backup is: what the private filter holds left
   * out, private lists sealed with their keys. For entries that are not the tree's (the data
   * kept before an upgrade of the database) as for the tree's own.
   */
  backupDataOf(nodes: readonly TreeNode[], createdAt: number): Promise<BackupData> {
    return sealPrivateLists(
      createBackup(this.deps.commit.storableNodes(nodes), createdAt, this.lists),
      this.lists.filter((l) => l.private).map((l) => l.id),
      (id) => this.keys.loadListKey(id),
    );
  }

  /**
   * The lists whose entries are kept on this device while they are not active here: parked
   * with something in them, so backups and exports made here hold them. A list that was never
   * active here is parked empty: only the storage locations hold its entries.
   */
  keptHere(): ListId[] {
    return [...this.parked.values()].filter((list) => list.top.length > 0).map((l) => l.listId);
  }

  /**
   * What a copy taken along when leaving a list would hold: its entries (in the tree, parked
   * here or read into its record), nothing, or nothing because its record cannot be read.
   */
  async leaveCopy(listId: ListId): Promise<'entries' | 'empty' | 'damaged'> {
    const nodes = await this.leavingNodes(listId);
    if (nodes === 'damaged') return 'damaged';
    const root = nodes.find((node) => node.id === ROOT_ID);
    const ofList = root?.children.some(
      (id) => (nodes.find((node) => node.id === id)?.listId ?? MAIN_LIST) === listId,
    );
    return ofList ? 'entries' : 'empty';
  }

  /** The nodes a copy taken along when leaving a list is made from (see `leaveSource`). */
  private async leavingNodes(listId: ListId): Promise<TreeNode[] | 'damaged'> {
    if (this.statusOf(listId) === 'active') return this.nodesWithParked();
    const record = await this.records.load(listId);
    const source = leaveSource(this.parked.get(listId), record, this.deps.commit.agreedOf(listId));
    if (source === 'parked') return this.nodesWithParked();
    if (source === 'none') return [];
    return entriesOfRecord(record, listId);
  }

  /** Passive lists, read only, as the other computers are shown. */
  passiveRemotes(): RemoteTree[] {
    return [...this.parked.values()]
      .filter((list) => this.statusOf(list.listId) === 'passive')
      .map((list) => ({
        folder: `list:${list.listId}`,
        machine: {
          id: `list:${list.listId}`,
          name: this.listName(list.listId),
          browser: t.background.list,
          app: '',
        },
        writtenAt: this.now(),
        nodes: [
          { id: ROOT_ID, type: 'root', parentId: null, children: list.top } as TreeNode,
          ...list.nodes,
        ],
      }));
  }

  /**
   * Loads and unloads lists as this computer wants them: active ones into the tree, the
   * others out of it into their own store. Open windows of a list that goes are first moved
   * to the default list, so that nothing open is ever parked (the settings page asks before).
   */
  async applyListStatus(): Promise<void> {
    const { commit } = this.deps;
    const sync = this.sync;
    const order = this.lists.map((list) => list.id);
    let changed = false;
    for (const list of this.lists) {
      const wanted = this.wantedStatus(list.id);
      const isParked = this.parked.has(list.id);
      if (wanted === 'active' && isParked) {
        const parked = this.parked.get(list.id)!;
        unparkList(sync.tree, parked, order);
        this.parked.delete(list.id);
        const saved = await commit
          .saveWithParked(undefined, list.id, () => {
            // Still parked in the database: parked here too, tried again with the next start
            // or status change.
            parkList(sync.tree, list.id);
            this.parked.set(list.id, parked);
          })
          .then(
            () => true,
            () => false,
          );
        if (!saved) continue;
        changed = true;
        this.log('list-loaded', { list: list.id });
      } else if (wanted !== 'active' && !isParked) {
        const target = this.activeDefault();
        if (target === list.id) continue;
        const closing: number[] = [];
        for (const id of topLevelIn(sync.tree.map, list.id)) {
          if (!sync.tree.hasOpen(id)) continue;
          const node = sync.tree.require(id);
          // A private list's open windows close and go along, saved: never into a normal
          // list.
          if (this.keptPrivate(list.id) && node.type === 'window' && node.chromeWindowId !== null) {
            closing.push(node.chromeWindowId);
            sync.saveWindow(id);
          } else if (!this.keptPrivate(list.id)) {
            // Into the default list, which may be a private one.
            commit.allowCrossing('list-leaves');
            sync.tree.update(id, { listId: target });
          }
        }
        this.closeWindows(closing);
        groupLists(sync.tree, order);
        commit.forgetSteps();
        const out = parkList(sync.tree, list.id);
        this.parked.set(list.id, out);
        const saved = await commit
          .saveWithParked(out, undefined, () => {
            // Not parked in the database: back in the tree, so that its entries are written
            // as they are and nothing lives only in memory.
            this.parked.delete(list.id);
            unparkList(sync.tree, out, order);
          })
          .then(
            () => true,
            () => false,
          );
        if (!saved) continue;
        changed = true;
        this.log('list-parked', { list: list.id, entries: out.top.length });
      }
    }
    if (changed) {
      this.deps.remotesChanged?.();
      this.deps.changed?.();
    }
    // What the storage locations have of a list just made active, at once: until then it may
    // look empty here.
    const activated = [...this.activated].filter((id) => this.statusOf(id) === 'active');
    for (const id of activated) this.activated.delete(id);
    this.loadNow(activated);
  }

  /** The open windows of a list in the tree. */
  openWindowsOf(listId: ListId): string[] {
    return topLevelIn(this.sync.tree.map, listId).filter((id) => {
      const node = this.sync.tree.get(id);
      return node?.type === 'window' && node.chromeWindowId !== null;
    });
  }

  /**
   * Leaves a private list: this device forgets its key first, so that the sync takes
   * it for a list it cannot read (not for one deleted here), then it goes from here. The
   * other devices keep it; back only with a new invitation or the key.
   */
  async leaveList(listId: ListId): Promise<void> {
    if (!this.lists.find((list) => list.id === listId)?.private) return;
    if (this.lists.length <= 1) throw new Error(t.background.lastList);
    // Kept sealed in the backup, for whoever has the key.
    await this.deps.commit.backup({ pinned: true });
    // Forgotten before the list goes: without it no round can send the list as deleted.
    const key = await this.keys.loadListKey(listId);
    await this.keys.clearListKey(listId);
    const closing: number[] = [];
    try {
      await this.takeOut(listId, closing);
    } catch (error) {
      // Not begun (its backup or first write failed): the list stays as it was, with its
      // key, so that it still syncs and goes into backups. Begun: it completes (decision 0008).
      if (key && !this.deleting.has(listId) && this.lists.some((l) => l.id === listId)) {
        await this.keys.saveListKey(listId, key);
      }
      this.closeWindows(closing);
      throw error;
    }
    try {
      await this.records.forget(listId);
    } finally {
      this.closeWindows(closing);
    }
    this.log('list-left', { list: listId });
  }

  /**
   * The copy of a private list a device takes along when it leaves it: only that list,
   * under a new id, sealed with the passphrase, or in the clear when the user chose that.
   * Importing it makes a new private list with a key of its own. The clear copy only when
   * asked for by name: anything else that is not a fitting passphrase is refused.
   */
  async exportLeaving(listId: ListId, copy: LeaveCopyMade): Promise<BackupData> {
    if (!this.lists.find((list) => list.id === listId)?.private) {
      throw new Error(t.background.damaged);
    }
    const sealed = copy.mode !== 'plain';
    const passphrase = copy.mode === 'passphrase' ? copy.passphrase : undefined;
    if (sealed && (typeof passphrase !== 'string' || !passphraseFits(passphrase))) {
      throw new Error(t.background.passphraseTooShort(LEAVE_PASSPHRASE_MIN));
    }
    const newId = newListId();
    // Not active here: the newer of what is parked and what its record read (a private list
    // read while not loaded, or read only here), so that the copy is neither empty nor old
    // while this device holds its entries. A record that cannot be read gives no copy.
    const nodes = await this.leavingNodes(listId);
    if (nodes === 'damaged') throw new Error(t.background.damaged);
    const data = onlyList(createBackup(nodes, this.now(), this.lists), listId, newId);
    this.log('list-export-leaving', { list: listId, sealed });
    return passphrase !== undefined ? sealWithPassphrase(data, newId, passphrase) : data;
  }

  /**
   * Deletes a list with all its entries, after a backup (no data loss without a way back).
   * The open windows of a normal list stay open and go to the default list; those of a private
   * list close (`takeOut`). The last list stays, unless
   * `replaceLast`: a deletion made on another device, which this device follows without
   * asking (it was decided there, and the backup is here). A device needs a list, so a new,
   * empty one takes the last one's place.
   *
   * The entries leave the tree first, parked and marked as deleting in the same write; the
   * lists change after that (`finishDeletion`). A stop at any point leaves either the list
   * as it was, or a deletion the next start finishes: never entries in the tree without
   * their list (they would be taken into another one, a private list's into a normal one),
   * and never the list there without its entries (a round would send them as deleted).
   */
  async deleteList(listId: ListId, { replaceLast = false } = {}): Promise<void> {
    const closing: number[] = [];
    try {
      await this.takeOut(listId, closing, { replaceLast });
    } finally {
      this.closeWindows(closing);
    }
  }

  /**
   * Closes browser windows whose entries are saved, or gone with their list. Not awaited: what
   * opens and closes is followed in the queue this runs in.
   */
  private closeWindows(windowIds: readonly number[]): void {
    if (windowIds.length === 0) return;
    const close = () => {
      for (const windowId of windowIds) void this.deps.closeWindow?.(windowId);
    };
    if (!this.deps.beforeClosing) return close();
    void this.deps
      .beforeClosing(windowIds)
      .catch((error: unknown) => {
        // ignore: logged: they close all the same.
        this.log('list-window-kept-open-failed', { message: errorKind(error) });
      })
      .then(close);
  }

  /** The browser windows open in a private list that are normal windows. */
  private normalWindowsOf(listId: ListId): number[] {
    if (!this.keptPrivate(listId)) return [];
    const { tree } = this.sync;
    return topLevelIn(tree.map, listId)
      .flatMap((id) => [tree.require(id), ...tree.descendantsOf(id)])
      .flatMap((node) =>
        node.type === 'window' &&
        node.chromeWindowId !== null &&
        !this.deps.isPrivateWindow?.(node.chromeWindowId)
          ? [node.chromeWindowId]
          : [],
      );
  }

  /**
   * The work of `deleteList`. `closing` gets the windows the caller closes once everything is
   * written (with the last window the browser may quit, and the background with it): the
   * normal windows of a private list. That they belonged to one is known only as long as the
   * browser session's memory lasts; after an update of the extension or a start of the browser
   * they would be new windows, and go into a normal list. One that does not close (its page
   * asks first) stays in the private windows until it does.
   */
  private async takeOut(
    listId: ListId,
    closing: number[],
    { replaceLast = false } = {},
  ): Promise<void> {
    const { commit } = this.deps;
    const sync = this.sync;
    const others = () => this.lists.filter((list) => list.id !== listId);
    if (others().length === 0 && !replaceLast) throw new Error(t.background.lastList);
    // The list itself may be missing from it: a list left here has no key any more.
    await commit.backup({ pinned: true, without: listId });
    // Deleted elsewhere, and opened here since the round looked whether it is in use: kept, and
    // the next round asks. A window never closes without the user's yes to it.
    if (replaceLast && this.normalWindowsOf(listId).length > 0) throw new Error('list-in-use');
    // Asked again after the awaits: a list may have arrived (or gone) meanwhile.
    if (others().length === 0) {
      const archiveSize = await this.settings.archiveSize();
      const fresh: ListInfo = {
        id: newListId(),
        name: '',
        archiveSize,
        updatedAt: this.now(),
      };
      // Known at once, so that what moves into it is not taken for a stray.
      await this.changeLists((now) => [...now, fresh]);
      this.log('list-replaced', { list: listId });
    }
    const rest = others();
    const target =
      rest.find((l) => l.id === this.defaultList && this.statusOf(l.id) === 'active')?.id ??
      rest.find((l) => this.statusOf(l.id) === 'active')?.id ??
      rest[0]!.id;
    commit.forgetSteps();
    const order = this.lists.map((list) => list.id);
    // What is open of a private list goes to the private windows, never into a normal list:
    // shown as long as it is open, saved nowhere. Its normal windows close after that.
    const normalWindows = this.normalWindowsOf(listId);
    const openInto = this.keptPrivate(listId) ? PRIVATE_LIST : target;
    const moved: NodeId[] = [];
    for (const id of topLevelIn(sync.tree.map, listId)) {
      if (!sync.tree.hasOpen(id)) continue;
      // A normal list's open windows into the default list, which may be a private one.
      commit.allowCrossing('list-leaves');
      sync.tree.update(id, { listId: openInto });
      moved.push(id);
    }
    const wasParked = this.parked.get(listId);
    const out = wasParked ?? parkList(sync.tree, listId);
    // Thrown if this fails: the list stays as it was, here as in the database.
    await commit.saveWithParked({ ...out, deleting: true }, undefined, () => {
      if (!wasParked) unparkList(sync.tree, out, order);
      // The open windows back as well, by the path that moved them.
      if (moved.length > 0) commit.allowCrossing('list-leaves');
      for (const id of moved) sync.tree.update(id, { listId });
    });
    closing.push(...normalWindows);
    this.parked.delete(listId);
    await this.finishDeletion(listId, target);
    this.log('list-deleted', { list: listId });
  }

  /**
   * The rest of a deletion whose entries are out of the tree, marked as deleting: the list
   * leaves the lists, its status and the default, and only then its entries the database.
   * Until all of it is written, the list is gone here and left out of every write of the
   * lists (`deleting`), so that no round finds it empty and sends its entries as deleted;
   * a write that fails leaves the mark, and the next start finishes it (see `load`).
   */
  private async finishDeletion(listId: ListId, target: ListId): Promise<void> {
    this.deleting.add(listId);
    // Known at once, not only when the storage reports it: a sync step waiting in the queue
    // checks whether the list is still here, and must not find it.
    await this.changeLists((now) => now.filter((list) => list.id !== listId));
    await this.changeStatus((now) => {
      if (!(listId in now)) return now;
      const status = { ...now };
      delete status[listId];
      return status;
    });
    if (this.defaultList === listId) {
      await this.settings.setDefaultList(target);
      this.defaultList = target;
    }
    await this.deps.store().dropDeletedList(listId);
    this.deps.commit.forgetCopies(listId);
    this.deleted.add(listId);
    this.deletedAt.delete(listId);
    this.deleting.delete(listId);
  }

  /**
   * Whether a list is active, but no round has brought into the tree what the storage locations
   * have of it: its record is there (it came from them, or was read only here), and never took
   * part as active. A backup's windows would be there twice once the round comes. Not one a
   * round has tried to load in vain: the location is away or gone, or the list is locked, and
   * the user must still get at the backup. Not known counts as loaded, for the same reason.
   */
  private async stillLoading(id: ListId): Promise<boolean> {
    if (this.statusOf(id) !== 'active' || this.triedToLoad.has(id)) return false;
    const record = await unknownOnError(this.records.load(id));
    return isKnown(record) && record !== undefined && !record.active;
  }

  /** Active lists the round asked for did not load (in memory only: asked again after a start). */
  private readonly triedToLoad = new Set<ListId>();
  /** Lists made active whose entries here are not back in the tree yet (`applyListStatus`). */
  private readonly activated = new Set<ListId>();
  /** Lists a round was asked for that has not ended yet. */
  private readonly loadingNow = new Set<ListId>();

  /** A round now, for lists just made active. Not awaited: it needs the queue this may run in. */
  private loadNow(ids: readonly ListId[]): void {
    const due = ids.filter((id) => !this.loadingNow.has(id));
    const round = due.length > 0 ? this.deps.syncNow?.() : undefined;
    if (!round) return;
    for (const id of due) this.loadingNow.add(id);
    void round
      // ignore: a round that fails says so itself; here it only counts as tried.
      .catch(() => undefined)
      .then(async () => {
        for (const id of due) {
          if (await this.stillLoading(id)) this.triedToLoad.add(id);
          this.loadingNow.delete(id);
        }
      });
  }

  /**
   * Where imported entries go: into one list, or each into its list from the backup
   * (`keep`), with lists made that are not here yet. Without a target, where new windows go.
   */
  async importTarget(
    data: BackupData,
    target: ListId | 'keep' | undefined,
    keys: ReadonlyMap<ListId, CryptoKey> = new Map(),
  ): Promise<ImportTarget> {
    const used = new Set(
      data.nodes.flatMap((n) => (n.parentId === ROOT_ID ? [n.listId ?? MAIN_LIST] : [])),
    );
    const loading = new Set<ListId>();
    for (const { id } of this.lists) {
      if (used.has(id) && (await this.stillLoading(id))) loading.add(id);
    }
    this.loadNow([...loading]);
    const plan = planImportLists({
      loading,
      used,
      // Opened from the sealed part: private lists, only ever into themselves.
      sealed: new Set(keys.keys()),
      privateHere: new Set(this.lists.filter((l) => this.keptPrivate(l.id)).map((l) => l.id)),
      known: new Set(this.lists.map((l) => l.id)),
      // Also one that just arrived and is not parked yet: only its status says so.
      parked: new Set([
        ...this.parked.keys(),
        ...this.lists.flatMap(({ id }) => (this.statusOf(id) === 'active' ? [] : [id])),
      ]),
      target,
      fallback: this.activeDefault(),
    });
    if (plan.create.length > 0) {
      const named = new Map((data.lists ?? []).map((l) => [l.id, l]));
      // A private list comes in as private, with its key.
      for (const { id, from } of plan.create) {
        const key = keys.get(from);
        if (key) await this.keys.saveListKey(id, key);
      }
      // Known here at once, so that their entries are not taken for strays.
      const made: ListInfo[] = plan.create.map(({ id, from }) => ({
        id,
        name: named.get(from)?.name || t.background.importedList,
        // Its archive size along: with this device's, the next closed window could delete
        // most of its archived windows.
        ...(validArchiveSize(named.get(from)?.archiveSize) !== undefined
          ? { archiveSize: named.get(from)!.archiveSize }
          : {}),
        ...(keys.has(from) ? { private: true } : {}),
        ...(keys.has(from) && named.get(from)?.openPrivately ? { openPrivately: true } : {}),
        // Under its own id: it may be a list deleted before (`ListInfo.restoredFrom`).
        ...(id === from ? { restoredFrom: entriesOf(data.nodes, from) } : {}),
      }));
      await this.changeLists((now) => [
        ...now,
        ...made.filter((l) => !now.some((n) => n.id === l.id)),
      ]);
    }
    const into = (sourceList: ListId) => {
      const list = plan.into.get(sourceList);
      return list === undefined ? this.activeDefault() : list;
    };
    return Object.assign(into, {
      made: plan.create.map(({ id }) => id),
      restored: plan.create.flatMap(({ id, from }) => (id === from ? [id] : [])),
      notActive: new Map(plan.notActive.map((id) => [id, this.listName(id)])),
      loading: new Map(plan.loading.map((id) => [id, this.listName(id)])),
    });
  }

  /**
   * After an import that made lists here: the first list a fresh install made for itself
   * gives its place to one of them, if it is still as the install made it and holds nothing
   * but the windows the browser has open (see `firstListStep`; moving to the store version
   * with an export whose first list was deleted). Those windows and the default for new
   * windows go to the imported list, and the first list leaves the lists. In doubt it stays.
   * Run in the import's task, after its entries are in and its windows linked.
   */
  async giveFirstListPlace(made: readonly ListId[]): Promise<void> {
    if (made.length === 0 || !this.lists.some((list) => list.id === MAIN_LIST)) return;
    const storageInUse = await this.storageInUse();
    // Decided on the state after the last await, and done before the next one.
    const step = firstListStep({
      lists: this.lists,
      statusOf: (id) => this.statusOf(id),
      parked: (id) => this.parked.has(id) || this.deleting.has(id),
      isPrivate: (id) => this.keptPrivate(id) || this.privately(id),
      defaultNames: inEveryLanguage((texts) => texts.background.mainList),
      made,
      nodes: this.sync.tree.map,
      storageInUse,
    });
    if (!step.take) {
      this.log('first-list-kept', { reason: step.reason });
      return;
    }
    for (const id of step.move) this.sync.tree.update(id, { listId: step.into });
    const wasDefault = this.defaultList === MAIN_LIST;
    if (wasDefault) this.defaultList = step.into;
    if (this.focusedList === MAIN_LIST) this.focusedList = undefined;
    await this.changeLists((now) => now.filter((list) => list.id !== MAIN_LIST));
    await this.changeStatus((now) => {
      if (!(MAIN_LIST in now)) return now;
      const status = { ...now };
      delete status[MAIN_LIST];
      return status;
    });
    if (wasDefault) await this.settings.setDefaultList(step.into);
    await this.settings.editCollapsed(withoutId(MAIN_LIST));
    this.log('first-list-given-up', { moved: step.move.length });
  }

  /** Whether a storage location is set up here (on or off), the server too. Not readable: yes. */
  private async storageSetUp(): Promise<boolean> {
    try {
      const sync = await syncSetting.getValue();
      const { server } = await serverSetting.getValue();
      return connectedTargets(sync).length > 0 || server !== undefined;
    } catch {
      // ignore: not known counts as set up; the round decides.
      return true;
    }
  }

  /**
   * Whether this device has or had a storage location: one set up (on or off), the server,
   * or a list record from one. Then other devices may know the first list. Not readable:
   * counted as yes.
   */
  private async storageInUse(): Promise<boolean> {
    try {
      const sync = await syncSetting.getValue();
      const { server } = await serverSetting.getValue();
      if (connectedTargets(sync).length > 0 || server !== undefined) return true;
      return (await this.records.ids()).length > 0;
    } catch {
      // ignore: not known counts as in use; the first list stays.
      return true;
    }
  }

  /**
   * Gives a list another id: the first list, before it goes into the places the first
   * time, so that devices do not mix their first lists. A list still called by its default
   * name takes the given one (the device's). Everything else of the list stays, and all that
   * is kept by its id follows.
   *
   * What the new id needs is there before anything is under it, and what the old one had goes
   * last: the key and the marks, then the list beside the old one, then its entries, saved,
   * and only then the old id. So a stop between any two steps leaves every entry in a list as
   * private as before, its key here. Thrown before the entries are saved under the new id,
   * the list is as it was: a private one whose key is not here (or cannot be stored) keeps
   * its id. Once they are, it does not throw: what else follows is written as far as it can
   * be, and if the old id could not go, the next try goes on with the same new one.
   */
  async renameList(from: ListId, newId: ListId, name: string): Promise<void> {
    const { commit } = this.deps;
    const sync = this.sync;
    const list = this.lists.find((l) => l.id === from);
    if (!list) return;
    const key = await this.keys.loadListKey(from);
    const begun = this.renamed.get(from);
    const goesOn = begun !== undefined && this.lists.some((l) => l.id === begun);
    const to = goesOn ? begun : newId;
    if (list.private && !key && !goesOn) throw new Error('list-key-missing');
    const plain = (current: string) => !current || current === t.background.mainList;
    const at = this.now();
    try {
      // Also a public list's: with it, a list made public proves that it was.
      // Going on, the new id has its own by now, maybe newer: a new key, another status.
      if (key && !goesOn) await this.keys.saveListKey(to, key);
      if (!goesOn && (await this.settings.rekeyed()).includes(from)) {
        await this.settings.editRekeyed(withId(to));
      }
      const changes = this.keyChanges.get(from);
      if (changes !== undefined && !goesOn) this.keyChanges.set(to, changes);
      await this.changeStatus((now) =>
        from in now && !goesOn ? { ...now, [to]: now[from]! } : now,
      );
      await this.changeLists((now) =>
        now.flatMap((l) =>
          l.id === from && !now.some((one) => one.id === to)
            ? [
                l,
                {
                  ...l,
                  id: to,
                  name: plain(l.name) ? name : l.name,
                  updatedAt: stampAfter(at, l.updatedAt),
                },
              ]
            : [l],
        ),
      );
      const away = this.parked.get(from);
      const moved = away && { ...away, listId: to };
      if (moved) {
        this.parked.delete(from);
        this.parked.set(to, moved);
      }
      const entries = topLevelIn(sync.tree.map, from);
      for (const id of entries) sync.tree.update(id, { listId: to });
      await commit.saveWithParked(moved, away && from, () => {
        for (const id of entries) sync.tree.update(id, { listId: from });
        if (!away) return;
        this.parked.delete(to);
        this.parked.set(from, away);
      });
    } catch (error) {
      if (!goesOn) await this.dropNewId(to);
      throw error;
    }
    this.renamed.set(from, to);
    // A step from before names the old id: undone, its entries would have no list any more,
    // and go into another one.
    if (list.private) commit.forgetSteps();
    if (this.defaultList === from) {
      this.defaultList = to;
      await this.follows(() => this.settings.setDefaultList(to));
    }
    if (this.focusedList === from) this.focusedList = to;
    if (this.defaultPrivateList === from) this.defaultPrivateList = to;
    await this.follows(() => editValue(defaultPrivateListSetting, (id) => (id === from ? to : id)));
    const renamed = (now: ListId[]) =>
      now.includes(from) ? now.map((id) => (id === from ? to : id)) : now;
    await this.follows(() => this.settings.editCollapsed(renamed));
    await this.follows(() => editValue(hiddenListsSetting, renamed));
    await this.follows(() => this.settings.editArrived(renamed));
    await this.follows(async () => {
      await this.changeLists((now) => now.filter((l) => l.id !== from));
      await this.forgetId(from);
    });
    this.log('list-renamed', {});
  }

  /** A write that follows a list to its new id: one that fails is logged, the others go on. */
  private async follows(write: () => Promise<unknown>): Promise<void> {
    try {
      await write();
    } catch (error) {
      // ignore: logged: the list and its entries have the new id already.
      this.log('list-rename-left', { message: errorKind(error) });
    }
  }

  /** The new id of a list that keeps its old one: the list first, what is kept by it after. */
  private async dropNewId(id: ListId): Promise<void> {
    try {
      await this.changeLists((now) => now.filter((list) => list.id !== id));
      await this.forgetId(id);
    } catch (error) {
      // ignore: an empty list, as private as the other one, stays beside it; the caller
      // passes on why the list kept its id.
      this.log('list-rename-left', { message: errorKind(error) });
    }
  }

  /** Forgets what is kept by the id of a list that has another one: its key last. */
  private async forgetId(id: ListId): Promise<void> {
    await this.changeStatus((now) => {
      if (!(id in now)) return now;
      const status = { ...now };
      delete status[id];
      return status;
    });
    await this.settings.editRekeyed(withoutId(id));
    this.keyChanges.delete(id);
    await this.keys.clearListKey(id);
  }

  /**
   * Every list carries its archive size: a list without one (older, from
   * elsewhere) gets the size set here, once, and it goes along to the other devices. So
   * every device trims a list's archive by the same number, and its deletions agree.
   */
  async fillArchiveSizes(): Promise<void> {
    if (this.lists.every((list) => list.archiveSize !== undefined)) return;
    const size = await this.settings.archiveSize();
    const at = this.now();
    await this.changeLists((now) =>
      now.map((list) =>
        list.archiveSize !== undefined
          ? list
          : { ...list, archiveSize: size, updatedAt: stampAfter(at, list.updatedAt) },
      ),
    );
    this.deps.changed?.();
    this.log('archive-sizes-filled', {});
  }

  /**
   * Changes the lists as they are at that moment, here (at once, before any await) and in
   * the settings. Gives them before and after the change; unchanged, nothing is written.
   * The one way the lists change here: there is no setter that could write back a copy
   * read before an await.
   */
  private async changeLists(
    change: ListsChange,
  ): Promise<{ before: ListInfo[]; after: ListInfo[] }> {
    // Unchanged gives `now` itself back: nothing is written. What is stored is edited too
    // when the lists here stay as they are: it may hold what never belongs there (a
    // reserved id written by another tool).
    // A list being deleted stays out, also of a value stored before its deletion.
    const edit = (now: ListInfo[]) => {
      const next = withoutReserved(change(now)).filter((list) => !this.deleting.has(list.id));
      return JSON.stringify(next) === JSON.stringify(now) ? now : next;
    };
    const before = this.lists;
    const after = edit(before);
    this.lists = after;
    // Also when a write below fails: the lists here say already how their windows open.
    const stopped = stoppedOpeningPrivately(before, after);
    if (stopped.length > 0) this.deps.commit.enqueue(() => this.closeStoppedPrivately(stopped));
    await this.keepLists(after);
    await this.settings.editLists((now) => {
      const next = edit(now);
      if (next !== now) this.noteWritten(JSON.stringify(next));
      return next;
    });
    // Made public here or elsewhere: a job to take it out of older backups goes now, not only
    // with the next cleanup run, which would take a list deleted meanwhile for one that went
    // while private.
    const madePublicNow = before
      .filter((list) => list.private && after.some((l) => l.id === list.id && !l.private))
      .map((list) => list.id);
    if (madePublicNow.length > 0) {
      await this.cleanups
        .edit((now) => madePublic(now, madePublicNow))
        .catch((error: unknown) => {
          // ignore: logged; the next cleanup run drops the job, as for a list public then.
          this.log('backups-clean-public-error', { message: errorKind(error) });
        });
    }
    // Lists gone here (deleted here or elsewhere): the note on them goes too, after the lists
    // are written. Only those that went: a list noted in this round may not be here yet.
    const gone = before.filter((list) => !after.some((l) => l.id === list.id)).map((l) => l.id);
    if (gone.length > 0) {
      try {
        await this.arrivedSeen(gone);
      } catch (error) {
        // ignore: an id left over names no list here; the views show only lists that are here.
        this.log('lists-arrived-note-failed', { message: errorKind(error) });
      }
    }
    return { before, after };
  }

  /**
   * The lists beside the tree, before the settings have them: entries of a new list are saved
   * only after it is there, so a list that went with the settings is found here. A failed
   * write is tried again with the next change; the settings have the lists all the same.
   */
  private async keepLists(lists: readonly ListInfo[]): Promise<void> {
    if (this.listsKept && sameLists(lists, this.listsKept)) return;
    try {
      // Not one that agreed with its record again since: that number counts.
      const refilled = [...this.refilled].filter((id) => this.deps.commit.agreedOf(id) === 0);
      await this.deps.store().saveLists(lists, refilled);
      this.refilled.clear();
      this.listsKept = lists;
      for (const list of lists) this.deleted.delete(list.id);
    } catch (error) {
      // ignore: logged; the copy is only for a start after a crash.
      this.listsKept = undefined;
      this.log('lists-keep-error', { message: errorKind(error) });
    }
  }

  /** Changes the lists' status as it is at that moment, here and in the settings. */
  private async changeStatus(change: StatusChange): Promise<void> {
    const next = change(this.status);
    if (next === this.status) return;
    this.status = next;
    await this.settings.editStatus(change);
  }

  /**
   * Changes the lists as they are at that moment (the sync's result, a list kept): what
   * changed here while the caller awaited stays. What the change does is worked out against
   * the lists right before it.
   */
  async editLists(change: ListsChange): Promise<void> {
    const { before, after } = await this.changeLists(change);
    if (after === before) return;
    // A smaller archive from another device goes the same way as one made here. Compared
    // here: once the storage reports the lists, they are these already.
    const shrunk = shrunkArchives(before, after);
    if (shrunk.length > 0) {
      this.deps.commit.enqueue(() => this.shrinkArchives(shrunk, before));
    }
  }

  /**
   * Lists that no longer open privately: their private windows close, saved in the list as
   * they are. Left open, every page opened in them later would go into the list as if
   * opened in a normal window, and for a list made public, unsealed.
   */
  private closeStoppedPrivately(listIds: readonly ListId[]): void {
    for (const listId of listIds) {
      // Asked again in the queue: it may open privately again by now.
      if (this.privately(listId) || this.openWindowsOf(listId).length === 0) continue;
      this.closePrivateWindowsSaved(listId, this.deps.notify);
      // Without the list: the log names no private list.
      this.log('private-windows-closed');
    }
  }

  /**
   * A list's status as the sync wants it: a list new here arrives not loaded. Past the
   * device's setup, the arrival is noted for the quiet note (decision 0008), after the status
   * is stored (the work first, the marker last).
   */
  async setStatus(id: ListId, value: ListStatus): Promise<void> {
    await this.writeStatus(id, value);
    if (value === ARRIVED_STATUS) await this.noteArrived(id);
  }

  /** Active is the default and not kept. */
  private async writeStatus(id: ListId, value: ListStatus): Promise<void> {
    await this.changeStatus((now) => {
      if (value === 'active' ? !(id in now) : now[id] === value) return now;
      const status: Record<ListId, ListStatus> = { ...now, [id]: value };
      if (value === 'active') delete status[id];
      return status;
    });
  }

  /** Only the id: the note says how many, never which. */
  private async noteArrived(id: ListId): Promise<void> {
    try {
      if (!arrivalNoted(await this.settings.syncStatus())) return;
      await this.settings.editArrived(withId(id));
    } catch (error) {
      // ignore: the list is there and not loaded all the same; only the note on it is missing.
      this.log('lists-arrived-note-failed', { message: errorKind(error) });
    }
  }

  /** The note on these lists was seen, or their status chosen: it goes for them. */
  private async arrivedSeen(seen: unknown): Promise<void> {
    await this.settings.editArrived((now) => withoutSeen(now, seen));
  }

  /**
   * A list's status as chosen on the settings page. When the list that takes new windows
   * stops being active, another active one takes them.
   */
  async chooseStatus(id: ListId, value: ListStatus): Promise<void> {
    // Not one of the three: a page of another version; nothing is stored.
    if (!LIST_STATUSES.includes(value)) throw new TypeError('list status');
    if (!this.lists.some((list) => list.id === id)) throw new Error(t.background.listGone);
    if (value === 'active' && this.wantedStatus(id) !== 'active') {
      this.activated.add(id);
      this.triedToLoad.delete(id);
    }
    await this.writeStatus(id, value);
    // Chosen: the note on it as a list that arrived has done its work.
    try {
      await this.arrivedSeen([id]);
    } catch (error) {
      // ignore: the status is stored; the note on the list stays until it is closed.
      this.log('lists-arrived-note-failed', { message: errorKind(error) });
    }
    if (value === 'active' || this.defaultList !== id) return;
    const other = this.lists.find((l) => l.id !== id && this.statusOf(l.id) === 'active');
    if (!other) return;
    await this.settings.setDefaultList(other.id);
    this.defaultList = other.id;
  }

  /**
   * How often a list's key changed while this background runs: a round compares it with
   * what it read together with the lists before it sends anything of the list (#295).
   */
  keyChangeCount(id: ListId): number {
    return this.keyChanges.get(id) ?? 0;
  }

  /**
   * The lists whose key change is still to go out, for a round of the sync. The key changes
   * are counted before the read: one that ends after this is not this round's to mark done.
   */
  async rekeyedForRound(): Promise<ListId[]> {
    this.keyChangesSeen = new Map(this.keyChanges);
    return this.settings.rekeyed();
  }

  /**
   * The key change of a list went out. Its mark goes only if the key did not change again
   * since the round read the marks: the round may have sealed with the key of before, and
   * the next one sends the list anew with the key of now.
   */
  async rekeyDone(id: ListId): Promise<void> {
    if ((this.keyChanges.get(id) ?? 0) !== (this.keyChangesSeen.get(id) ?? 0)) return;
    await this.settings.editRekeyed(withoutId(id));
  }

  /** A value of the lists written to the storage, to tell its report from another's write. */
  private noteWritten(text: string): void {
    this.written.push(text);
    // Reports that never come (the storage did not change after all) do not pile up.
    if (this.written.length > WRITTEN_KEPT) this.written.shift();
  }

  /** The lists locked here, as the last sync round found them. */
  private lockedHere(): Promise<ListId[]> {
    return this.settings.locked?.() ?? (lockedListsSetting.getValue() as Promise<ListId[]>);
  }

  /** The lists changed in the settings (renamed, archive size) or by the background. */
  listsChanged(changed: ListInfo[]): void {
    // A value this background wrote: if a newer one followed it, the lists here are newer
    // already, and taking it would bring back the older one for a moment.
    const at = this.written.indexOf(JSON.stringify(changed));
    if (at >= 0) {
      const older = at < this.written.length - 1;
      this.written.splice(0, at + 1);
      if (older) return;
    }
    // A list being deleted stays gone, even if a value with it is reported.
    const reported = withoutReserved(changed).filter((list) => !this.deleting.has(list.id));
    // One with entries here that the value lacks was not deleted (that takes its entries out
    // first): it stays, or its entries would be taken into another list.
    const sync = this.deps.sync() as TreeSync | undefined;
    const stays = this.lists.filter(
      (list) =>
        !reported.some((l) => l.id === list.id) &&
        ((this.parked.get(list.id)?.top.length ?? 0) > 0 ||
          (sync !== undefined && topLevelIn(sync.tree.map, list.id).length > 0)),
    );
    const value = stays.length > 0 ? [...reported, ...stays] : reported;
    // Changed from outside the background (an older settings page, another tool): out to
    // the other devices soon. What the background wrote itself is already in `lists`.
    const fromOptions = JSON.stringify(value) !== JSON.stringify(this.lists);
    const before = this.lists;
    this.lists = value;
    if (stays.length > 0) {
      this.log('lists-kept', { listCount: stays.length });
      // Into the settings again.
      void this.changeLists((now) => [
        ...now,
        ...stays.filter((list) => !now.some((l) => l.id === list.id)),
      ]).catch((error: unknown) => this.log('lists-keep-error', { message: errorKind(error) }));
    } else void this.keepLists(value);
    this.followListChange(before, value, fromOptions);
  }

  /**
   * A change of the lists asked for on the settings page, made on the lists the background
   * has: the page's copy may be older (a list that just arrived missing from it), and
   * writing it back whole would delete that list here and so everywhere.
   */
  async applyEdit(edit: ListEdit): Promise<void> {
    const at = this.now();
    const preview = editedLists(this.lists, edit, at);
    if (JSON.stringify(preview) === JSON.stringify(this.lists)) return;
    const shrinks = shrunkArchives(this.lists, preview).length > 0;
    if (shrinks) {
      // A smaller archive deletes: the backup first. If it fails, nothing changes, and the
      // settings page says why.
      try {
        await this.deps.commit.backup({ pinned: true });
      } catch (error) {
        throw new Error(t.background.backupFailedNothingDeleted(errorText(error)), {
          cause: error,
        });
      }
    }
    // Made on the lists as they are after the backup: one that arrived meanwhile stays.
    const { before, after } = await this.changeLists((now) => editedLists(now, edit, at));
    if (after === before) return;
    this.followListChange(before, after, true, shrinks);
  }

  /**
   * What follows a change of the lists: out soon, archive sizes, a smaller archive.
   * `backedUp`: the backup before a smaller archive is stored already.
   */
  private followListChange(
    before: ListInfo[],
    value: ListInfo[],
    tell: boolean,
    backedUp = false,
  ): void {
    if (tell) this.deps.changed?.();
    void this.fillArchiveSizes();
    const shrunk = shrunkArchives(before, value);
    const stopped = stoppedOpeningPrivately(before, value);
    this.deps.commit.enqueue(async () => {
      this.closeStoppedPrivately(stopped);
      await this.applyListStatus();
      if (shrunk.length > 0) return this.shrinkArchives(shrunk, before, backedUp);
    });
  }

  /**
   * Archives got smaller (here, on another device or by another tool): what is beyond the
   * new sizes goes, after a pinned backup, as one step to undo. Only a smaller archive
   * deletes more than the window that just closed. If the backup fails, nothing goes and the
   * lists keep the size they had, so that the next closed window does not delete what the
   * backup should hold; that size goes out to the other devices as the newer one.
   */
  private async shrinkArchives(
    ids: ListId[],
    before: ListInfo[],
    backedUp = false,
  ): Promise<Undoable | undefined> {
    const prune = () => {
      this.sync.pruneArchive(ids);
      return { label: t.background.archiveShrunk };
    };
    if (backedUp) return prune();
    const done = await this.deps.commit.afterPinnedBackup(prune);
    if (done) return done;
    await this.keepArchiveSizes(ids, before);
    return undefined;
  }

  /** Puts back the archive sizes of before, where they are still smaller now. */
  private async keepArchiveSizes(ids: ListId[], before: ListInfo[]): Promise<void> {
    const at = this.now();
    const still = new Set(shrunkArchives(before, this.lists).filter((id) => ids.includes(id)));
    if (still.size === 0) return;
    await this.changeLists((now) =>
      now.map((list) => {
        if (!still.has(list.id)) return list;
        const old = before.find((l) => l.id === list.id);
        return {
          ...list,
          archiveSize: old?.archiveSize ?? UNLIMITED_ARCHIVE,
          // Newer than the change it answers, also when that came from a clock ahead.
          updatedAt: stampAfter(at, list.updatedAt),
        };
      }),
    );
    this.deps.changed?.();
    this.log('archive-size-kept', { listCount: still.size });
  }

  /** Which lists are loaded here changed in the settings. */
  statusChanged(value: Record<ListId, ListStatus>): void {
    this.status = value;
    this.deps.commit.enqueue(() => this.applyListStatus());
  }

  /**
   * Makes a list private with a new key (also to change the key) or public again.
   * Its old events leave the places with the next round; devices without the new key lose
   * the list there. Gives the new key as a code, to write down.
   */
  async makePrivate(listId: ListId, on: boolean): Promise<string | undefined> {
    const list = this.lists.find((l) => l.id === listId);
    if (!list) throw new Error(t.background.listGone);
    // Locked here: what this device has of the list is not what the storage locations hold,
    // and the key of now is elsewhere. Entering that key is the way out, not a key of its own.
    if ((await this.lockedHere()).includes(listId)) throw new Error(t.background.listKeyLocked);
    // Only for a list read here: the next round empties every storage location of it and
    // sends it anew from what this device read of it. Not loaded here (or loaded and not read
    // by a round yet), that is nothing, and the list would be lost. Without a record, only a
    // list active here that no storage location describes (made here, never sent) counts as
    // complete: none set up, or the last round found none describing it.
    const status = this.statusOf(listId);
    const newHere =
      status === 'active' &&
      (!(await this.storageSetUp()) || !(this.deps.joins?.()?.described(listId) ?? true));
    if (status === 'unloaded' || !rekeyCanGo(await this.records.load(listId), newHere)) {
      throw new Error(t.background.listKeyNotLoaded);
    }
    let code: string | undefined;
    // The mark that the places are to be emptied and the list sent anew comes first: a stop
    // after the new key is saved would else leave the places sealed with the old one for
    // good. Marked and not changed (a stop, a failure) only sends the list once more.
    await this.settings.editRekeyed(withId(listId));
    // Counted before the key is saved, too: a round that read the lists before sees the
    // change at once, not only once the lists are written (#295).
    this.keyChanges.set(listId, (this.keyChanges.get(listId) ?? 0) + 1);
    try {
      if (on) {
        const generated = await generateKey();
        await this.keys.saveListKey(listId, generated.key);
        code = generated.code;
      }
      // Made public: its private windows close first, saved in it as they are. Left open, every
      // page opened in them later would go into a public list.
      if (!on && this.privately(listId)) this.closePrivateWindowsSaved(listId);
      // Made public: the key stays here. The places get a mark sealed with it, the proof that
      // a device holding the key made the list public; devices with the key accept nothing less.
      // Made on the list as it is after the awaits: renamed meanwhile, it keeps its new name.
      const at = this.now();
      await this.changeLists((now) =>
        now.map((l) => {
          if (l.id !== listId) return l;
          // Newer than the description before, also one from a clock ahead: else a place that
          // missed this change would not lock the list on a device without the new key, and
          // the older private description would take a list made public back.
          const next: ListInfo = { ...l, updatedAt: stampAfter(at, l.updatedAt) };
          // Decided by the user: no longer a list of which only the entries are known.
          delete next.lost;
          if (on) next.private = true;
          else {
            delete next.private;
            // Only a private list opens privately.
            delete next.openPrivately;
          }
          return next;
        }),
      );
    } finally {
      // A round that read the marks before here may have sealed with the key of before, or
      // sent the list as it was: it does not take the mark away (`rekeyDone`), and one it
      // took away meanwhile is set again.
      this.keyChanges.set(listId, (this.keyChanges.get(listId) ?? 0) + 1);
      await this.settings.editRekeyed(withId(listId));
    }
    this.log('list-private', { on });
    this.deps.changed?.();
    return code;
  }

  /**
   * Cancels a key change that waits (`listsRekeyWaitingSetting`): this device had not read the
   * list, so the change never went out. The mark goes, and the list here becomes private or
   * public as the storage locations hold it. Private there with a key that is not the one here
   * (a new key made here), it is locked then, and its key of before opens it again.
   */
  async cancelKeyChange(listId: ListId): Promise<void> {
    const waits = await this.waitingKeyChanges();
    const privateThere = waits[listId];
    if (privateThere === undefined) throw new Error(t.background.listKeyChangeNotWaiting);
    this.keyChanges.set(listId, (this.keyChanges.get(listId) ?? 0) + 1);
    if (!privateThere && this.privately(listId)) this.closePrivateWindowsSaved(listId);
    await this.changeLists((now) =>
      now.map((l) => {
        if (l.id !== listId) return l;
        if (privateThere) return { ...l, private: true };
        const next: ListInfo = { ...l };
        delete next.private;
        delete next.openPrivately;
        return next;
      }),
    );
    await this.settings.editRekeyed(withoutId(listId));
    await editValue(listsRekeyWaitingSetting, (now) => {
      if (!(listId in now)) return now;
      const next = { ...now };
      delete next[listId];
      return next;
    });
    this.log('list-key-change-cancelled', {});
    this.deps.changed?.();
  }

  /** The key changes that wait, as the last sync round found them. */
  private waitingKeyChanges(): Promise<Record<string, boolean>> {
    return listsRekeyWaitingSetting.getValue();
  }

  /**
   * Takes a list made private out of older backups, on the user's request: a job (ids only)
   * for this device's automatic backups in the browser (pinned ones too) and its daily backups
   * in the storage locations set up, with the request for the other devices, which goes
   * out with the list's events. The browser's backups at once; the storage locations between
   * sync rounds, and again after every round until each one is done. Only a list private now:
   * the backups made since hold it sealed with its key, the older ones in the clear. Gives
   * what was done now; what waits is in the stored job. The diagnostic log gets counts only.
   */
  async cleanBackups(listId: ListId): Promise<BackupCleanup> {
    const list = this.lists.find((l) => l.id === listId);
    if (!list) throw new Error(t.background.listGone);
    if (!list.private) throw new Error(t.background.listNotPrivate);
    // Taken before the job exists: every run that cleans for it after this counts.
    const before = this.deps.cleaned?.(listId) ?? NOTHING_COUNTED;
    // The job first: a stop or a failure after it only does the work later.
    await this.cleanups.request(listId, this.now());
    const edit = (data: BackupData) => withoutListInClear(data, listId);
    const inBrowser = await this.deps
      .store()
      .editBackups(edit)
      .then(
        (done) => done,
        () => undefined,
      );
    // A backup that failed: the browser's wait too, and are tried again.
    if (inBrowser?.failed === 0) {
      await this.cleanups.edit((now) => afterRun(now, listId, { browser: true, places: [] }));
    }
    const inLocations = this.deps.runCleanups
      ? await this.deps.runCleanups(listId).then((done) => done.get(listId))
      : undefined;
    const waiting = own(await this.cleanups.jobs(), listId);
    // A round's run that took up the job meanwhile (a storage location's part of it worked)
    // did the work this request's own run then found done: it counts too.
    const byRuns = cleanedBy(
      before,
      this.deps.cleaned?.(listId) ?? NOTHING_COUNTED,
      inLocations ?? NOTHING_COUNTED,
    );
    const done = addCleanups(
      { changed: inBrowser?.changed ?? 0, failed: 0, notReached: [] },
      {
        ...byRuns,
        notReached: (inLocations?.notReached ?? []).filter((n) => n.place !== 'browser'),
      },
    );
    // What still waits, as the job has it now.
    const notReached = waitingFor(waiting).map(
      (place) => done.notReached.find((n) => n.place === place) ?? { place },
    );
    this.log('backups-cleaned', {
      changed: done.changed,
      failed: done.failed,
      waiting: notReached.length,
    });
    return { ...done, notReached };
  }

  /**
   * Private windows leave the lists that do not open privately, saved in them (see
   * `TreeSync.checkKinds`), and close once that is stored, as when a list stops opening privately
   * (decision 0002). Run before every save, and at the start with its own way to `say` it.
   */
  leaveOtherKind(say = this.deps.notify): void {
    this.sync.checkKinds();
    const left = this.sync.takeLetGo();
    if (left.length === 0) return;
    // Without the list: the log names no private list.
    this.log('private-windows-closed');
    this.closeOnceSaved(left, say);
  }

  /**
   * Closes windows whose entries became saved ones in the task running now: only once those are
   * in the database.
   */
  private closeOnceSaved(windows: readonly WindowInList[], say?: (message: string) => void): void {
    const { commit } = this.deps;
    if (windows.length === 0) return;
    commit.enqueue(() =>
      commit.whenSaved(() => commit.enqueue(() => this.closeSaved(windows, say))),
    );
  }

  /**
   * A window that went on to a page its saved entries do not have stays open: closed, that page
   * would be gone. A private one is then one of the private windows, a normal one its entry's
   * again. One that cannot be read may have such a page: it is looked at again later.
   */
  private async closeSaved(
    windows: readonly WindowInList[],
    say?: (message: string) => void,
  ): Promise<void> {
    const closing: number[] = [];
    const open = new Set<ListId>();
    for (const { windowId, listId } of windows) {
      const read = await this.deps.readWindow?.(windowId);
      if (!this.sync.isClosing(windowId)) {
        // In the tree again by its own kind (a save that took long), or closed meanwhile.
        if (read) open.add(listId);
        continue;
      }
      if (read && this.sync.savedAsOpen(read)) closing.push(windowId);
      else {
        open.add(listId);
        if (read) this.sync.leaveOpen(read);
        else this.sync.lookAgain(windowId);
      }
    }
    this.sync.closingNow(closing);
    this.closeWindows(closing);
    // The look that came with saving them may be too early by now.
    for (const windowId of closing) this.sync.lookAgain(windowId);
    for (const listId of new Set(windows.map((window) => window.listId))) {
      const name = this.listName(listId);
      // Said also where the closing itself was agreed to before: this one did not close.
      if (open.has(listId)) (say ?? this.deps.notify)?.(t.background.privateWindowsLeft(name));
      else say?.(t.background.privateWindowsClosed(name));
    }
  }

  /** Saves a list's open windows in it and closes them in the browser once they are stored. */
  private closePrivateWindowsSaved(listId: ListId, say?: (message: string) => void): void {
    const closing: WindowInList[] = [];
    for (const id of this.openWindowsOf(listId)) {
      const node = this.sync.tree.require(id);
      if (node.type !== 'window' || node.chromeWindowId === null) continue;
      closing.push({ nodeId: id, windowId: node.chromeWindowId, listId });
      this.sync.keepApart(node.chromeWindowId);
      this.sync.saveWindow(id);
    }
    this.closeOnceSaved(closing, say);
  }

  /**
   * Takes the open windows of normal lists into a list (a new one). The private windows and
   * the windows of private lists stay where they are: one private list's entries never go
   * into another one (other key, other members), and the private windows are not stored.
   */
  takeOpen(listId: ListId): void {
    const sync = this.sync;
    for (const node of sync.tree.childrenOf(ROOT_ID)) {
      if (node.type !== 'window' || node.chromeWindowId === null) continue;
      const from = node.listId ?? MAIN_LIST;
      if (from === listId || this.keptPrivate(from)) continue;
      if (this.privately(from) !== this.privately(listId)) continue;
      // Asked for on the settings page: normal windows may go into a private list.
      this.deps.commit.allowCrossing('take-open');
      sync.tree.update(node.id, { listId });
    }
  }

  /** A request of the settings page about lists, answered. */
  handleMessage(message: ListsMessage): Promise<SettingsAnswer<unknown>> {
    const { commit } = this.deps;
    switch (message.type) {
      case 'lists-open-windows':
        return answer(async () => this.openWindowsOf(message.listId).length);
      case 'lists-close-open':
        return answer(() =>
          commit.inQueueAsync(async () => {
            for (const id of this.openWindowsOf(message.listId)) await this.deps.saveAndClose?.(id);
          }),
        );
      case 'lists-take-open':
        return answer(() => commit.inQueueAsync(async () => this.takeOpen(message.listId)));
      case 'lists-delete':
        return answer(async () => {
          await commit.inQueueAsync(() => this.deleteList(message.listId));
          await this.dropDeletionAsk(message.listId);
        });
      case 'lists-leave':
        return answer(() => commit.inQueueAsync(() => this.leaveList(message.listId)));
      case 'lists-export-leaving':
        return answer(() => this.exportLeaving(message.listId, message.copy));
      case 'lists-edit':
        return answer(() => commit.inQueueAsync(() => this.applyEdit(message.edit)));
      case 'lists-status':
        return answer(() => this.chooseStatus(message.listId, message.status));
      case 'lists-kept-here':
        return answer(async () => this.keptHere());
      case 'lists-leave-copy':
        return answer(() => this.leaveCopy(message.listId));
      case 'lists-arrived-seen':
        // From a view: `withoutSeen` takes only list ids, and only takes some away.
        return answer(() => this.arrivedSeen(message.listIds));
      case 'lists-keep-deleted':
        // Newer than the deletion: the next round brings it back everywhere.
        return answer(async () => {
          const ask = (await listDeletionAsksSetting.getValue()).find(
            (a) => a.listId === message.listId,
          );
          const at = keptAfter(this.now(), ask?.deletedAt);
          await this.editLists((now) =>
            now.map((list) =>
              list.id === message.listId
                ? { ...list, updatedAt: stampAfter(at, list.updatedAt) }
                : list,
            ),
          );
          await this.dropDeletionAsk(message.listId);
          void this.deps.syncNow?.();
        });
      case 'lists-private':
        // In the queue: making a list public closes its private windows in the tree.
        return answer(() =>
          commit.inQueueAsync(() => this.makePrivate(message.listId, message.private)),
        );
      case 'lists-key-change-cancel':
        // In the queue: a list made public again here closes its private windows in the tree.
        return answer(() => commit.inQueueAsync(() => this.cancelKeyChange(message.listId)));
      case 'lists-clean-backups':
        // Outside the queue: it reads and writes many backups, the storage locations too.
        return answer(() => this.cleanBackups(message.listId));
      case 'lists-key':
        return answer(async () => {
          const raw = await this.keys
            .loadListKey(message.listId)
            .then((key) => key && exportRaw(key));
          if (!raw) throw new Error(t.background.listNoKey);
          return codeFromBytes(raw);
        });
      case 'lists-join':
        return answer(async () => {
          const joins = this.deps.joins?.();
          if (!joins) throw new Error(t.background.listJoinNoPlace);
          await joins.join(message.code).catch((error: unknown) => {
            const why = error instanceof Error ? error.message : '';
            throw new Error(
              why === 'not-an-invite' ? t.background.listNotInvite : t.background.listJoinNoPlace,
            );
          });
          void this.deps.syncNow?.();
        });
      case 'lists-join-cancel':
        return answer(async () => this.deps.joins?.()?.cancelJoin(message.id));
      case 'lists-join-confirm':
        return answer(async () => {
          await this.deps.joins?.()?.confirmJoin(message.id);
          void this.deps.syncNow?.();
        });
      case 'lists-join-check':
        return answer(async () => this.deps.joins?.()?.checkJoin(message.id));
      case 'lists-join-approve':
        return answer(async () => this.deps.joins?.()?.approveJoin(message.id));
      case 'lists-join-reject':
        return answer(async () => this.deps.joins?.()?.rejectJoin(message.id));
      case 'lists-enter-key':
        return answer(async () => {
          const key = await keyFromCode(message.code);
          if (!key) throw new Error(t.background.listBadKey);
          await this.keys.addPendingListKey(key);
          void this.deps.syncNow?.();
        });
    }
  }
}
