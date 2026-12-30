/**
 * The background's queue: tasks run strictly one after another, and what each
 * one changed in the tree is saved and sent to the views before the next one runs. Kept out
 * of the database: the private list. Steps that can be taken back go onto the undo
 * list; a backup is made when one is due.
 */
import { errorForLog } from '../diagnostics';
import type { BackupData } from '../backup';
import type { Notice, ToViewMessage } from '../messages';
import { t } from '../i18n';
import { UnsavedChanges } from '../storage/unsaved';
import type { Agreed, CopiesHere, ParkedList, TreeStore } from '../storage/db';
import { listOf, topLevelOf } from '../tree/lists';
import { crossings, privateListsUndoLeaves, putBack, PrivateFilter } from '../tree/private-list';
import type { TreeSync } from '../tree/sync';
import { Tree, type TreeChanges } from '../tree/tree';
import { PRIVATE_LIST, ROOT_ID, type ListId, type NodeId, type TreeNode } from '../tree/types';
import { isKnown, UNKNOWN, unknownOnError, type Unknown } from '../unknown';
import { historyOf, PRIVATE_STEPS_KEPT, UNDO_STEPS_KEPT } from '../undo-history';
import {
  alongOut,
  heldBelow,
  joinedParts,
  listsNoted,
  privatePartsOf,
  privateWindowGone,
  trimSteps,
  withoutGoneWindows,
  type HeldEntry,
  type PrivateLabel,
  type PrivateParts,
} from './private-steps';
import type { Timer } from './time-limit';
import { undoForSession, undoFromSession, type StoredUndo } from './undo-session';

/** A step that `undo` can take back, as returned by a task. */
export interface Undoable {
  label: string;
  /**
   * The lists of the entries the label names (`undo-label.ts`): a step naming an entry of a
   * list kept private stays out of the session's memory, also if it changed none of them.
   */
  labelLists?: ListId[];
  /**
   * Set when the label names entries of the private windows: once their window has closed, the
   * label goes on without names (`private-steps.ts`).
   */
  labelPrivate?: PrivateLabel;
  /**
   * No step on its own (moving open tabs within or between private windows): only a part of
   * one, so that it does not keep the rest of the step from being undone.
   */
  onlyInOthers?: true;
  /** Nodes to open again after undoing, because the step closed them in the browser. */
  reopen?: string[];
  /** Tabs to close again (they stay saved) before undoing, because the step opened them. */
  close?: string[];
  /**
   * Open tabs the step moved between open windows: undo (and redo) moves them where the tree
   * has them then, still open, without loading them again (`moveBack`).
   */
  moveBack?: string[];
  /**
   * Next tabs opened before others went, so that their window stays (`openNextFirst`, `goOn`):
   * undo leaves them open, each with its entry, and redo brings the last one to the front.
   * Closed instead, the only one would take the window along, and what was typed in it since
   * would be gone.
   */
  opened?: string[];
  /**
   * A tab the step brought to the front and that was the active one where it came from: undo
   * (and redo) makes it the active tab of the window it is in then, without the focus.
   */
  front?: string;
  /**
   * The tab that was active before the step opened another beside it: undo makes it the active
   * tab again, redo leaves the one it opens in front.
   */
  back?: string;
  /** A part that did not move (refused, taken back): the label of a step of several leaves it out. */
  refused?: boolean;
  /**
   * The step goes on over several tasks: one with the same key joins the one before (with its
   * own label, for the whole), so that all of it is taken back at once. Only in memory.
   */
  joins?: string;
  /**
   * Which list the step goes to: a normal step onto the undo list (and redo starts over),
   * an undo onto the redo list, a redo back onto the undo list.
   */
  kind?: 'step' | 'undo' | 'redo';
}

export interface UndoStep extends Undoable {
  /** Its own name: a view says with it which step it means (`through`). */
  id: string;
  /** When it was made (an undo or redo: when it was taken back), for the history. */
  at: number;
  /** The deleted lists the step restored: undo takes their copies away again (`holdCopies`). */
  restored?: ListId[];
  previous: TreeChanges['previous'];
  /** The list of each node, so that undo puts nothing into another list. */
  lists: TreeChanges['lists'];
  /**
   * The list of each node right after the step: one in another list at undo was moved by
   * something else since, and stays where it is.
   */
  listsAfter: ReadonlyMap<NodeId, ListId>;
  /**
   * Each node right after the step (null: removed by it): undo takes back only the fields
   * the step changed, and keeps what changed since (sync, the browser).
   */
  nodesAfter: ReadonlyMap<NodeId, TreeNode | null>;
  /** The step moved entries between private and normal with leave: taking it back may too. */
  crossing?: CrossingPath;
  /** What it has to do with the private windows: forgotten when they close. */
  privately?: PrivateParts;
  /**
   * What it took into the private windows without changing it (`heldBelow`): undo brings back
   * what of it is gone by then. What is still there is not touched.
   */
  held?: ReadonlyMap<NodeId, HeldEntry>;
  /** What went out of the private windows with what it moved (`alongOut`): goes back with it. */
  along?: ReadonlySet<NodeId>;
}

/**
 * The paths that may move an entry between a private list (or the private windows) and a
 * normal list. Each sets its mark (`Commit.allowCrossing`) in one place; every other change
 * that does so is refused when it is saved.
 */
export type CrossingPath =
  /** The move between private and normal windows the user confirmed (closed, moved, reopened). */
  | 'confirmed-move'
  /** A move by the user between a private list that opens normal windows and a normal list. */
  | 'user-move'
  /** The user moved a tab between windows in the browser: the tree follows. */
  | 'browser-move'
  /** "Take the open windows into this list" on the settings page. */
  | 'take-open'
  /** A list deleted or unloaded here: its open windows go to another list. */
  | 'list-leaves'
  /** Entries brought back after a crash into the list their sync record has them in. */
  | 'crash-recovery'
  /** Undo or redo of a step that crossed with leave itself. */
  | 'undo-of-crossing'
  /**
   * Undo or redo that takes entries out of a list private since the step, after the user's
   * yes to the private lists it leaves (`leavesOf`).
   */
  | 'confirmed-undo';

/** The lists kept private as one value to compare. */
const privateKey = (kept: ReadonlySet<ListId>): string => [...kept].sort().join(' ');

export type Task = () => Promise<Undoable | void> | Undoable | void;

/** How often the guard of a save puts entries back before it saves what is left as it is. */
const MAX_PUT_BACK_ROUNDS = 10;
/** A failed automatic backup is tried again after this long, not with every change. */
export const BACKUP_RETRY_MS = 10 * 60 * 1000;
/**
 * A failed save is tried again by itself after this long, then after twice as long each
 * time, up to `SAVE_RETRY_MAX_MS`: soon enough to land before the browser stops a quiet
 * background, without filling the log while the disk stays full.
 */
export const SAVE_RETRY_MS = 5 * 1000;
export const SAVE_RETRY_MAX_MS = 5 * 60 * 1000;
/**
 * A task that holds the queue this long is logged (and again when it ends, with how long it
 * took): everything after it waits, the browser's events and the saves too.
 */
export const QUEUE_STUCK_MS = 20 * 1000;

export interface CommitDeps {
  /** The database; opened by the first task. */
  store: () => TreeStore;
  /** The tree with its sync; undefined until the start loaded it (or if that failed). */
  sync: () =>
    | (Pick<TreeSync, 'tree' | 'normalizeLists'> &
        Partial<
          Pick<TreeSync, 'settleReadingMarks' | 'settleArchiveTimes' | 'dropEmptiedArchived'>
        >)
    | undefined;
  broadcast: (message: ToViewMessage) => void;
  now: () => number;
  log: (kind: string, data?: Record<string, unknown>) => void;
  /** Everything as a backup, private lists sealed. */
  backupData: () => Promise<BackupData>;
  /** After a backup is stored (into the download folder, page texts pruned); never throws. */
  afterBackup?: (data: BackupData) => Promise<void>;
  /** How many backups to keep, and how often to make one (from the settings). */
  backupsKept: () => number;
  backupIntervalMs: () => number;
  /**
   * Before what a task changed is saved: private windows leave the lists that do not open
   * privately (`ListsController.leaveOtherKind`).
   */
  beforeSave?: () => void;
  /** Changes were saved: for the sync. */
  saved?: () => void;
  /** The nodes of the private list, for the session's memory; never throws. */
  keepInSession?: (nodes: TreeNode[]) => Promise<void>;
  /**
   * Reads the private list from the session's memory again, after the read at the start
   * failed; throws if it cannot be read.
   */
  readSession?: () => Promise<readonly TreeNode[] | undefined>;
  /**
   * The lists kept private now, the private windows among them (see `keptPrivate`); without
   * it, only the private windows.
   */
  keptPrivate?: () => ReadonlySet<ListId>;
  /**
   * The last undo and redo steps into the session's memory, so that they outlast the
   * background going to sleep (see `undo-session.ts`); throws if that fails.
   */
  keepUndo?: (steps: StoredUndo) => Promise<void>;
  /** A task or the queue failed. */
  onError?: (error: unknown) => void;
  /** Runs `retry` in `ms` (a timer); without it, a failed save waits for the next change. */
  retryLater?: (retry: () => void, ms: number) => void;
  /** For the log of a task that holds the queue too long; without it, none is logged. */
  timer?: Timer;
  /**
   * Saving started failing (with the reason) or works again (undefined): for a mark that
   * outlasts the background and needs no open view. Never throws.
   */
  saveFailing?: (reason: string | undefined) => void;
}

/** A notice for the views; a `transient` one only confirms something. */
export function notice(message: string, { transient = false } = {}): Notice {
  return { type: 'notice', message, ...(transient ? { transient } : {}) };
}

/**
 * The tree as the start loads it: the stored nodes, and the private list from the session's
 * memory under the root again, unless a node of it is stored (then the stored one
 * counts). A damaged tree is healed, nothing thrown away.
 */
export function treeFromStore(
  storedNodes: readonly TreeNode[],
  kept: readonly TreeNode[] | undefined,
): { tree: Tree; privateNodes: TreeNode[]; healed: number } {
  const stored = new Set(storedNodes.map((node) => node.id));
  const privateNodes = (kept ?? []).filter((node) => !stored.has(node.id));
  const privateTop = privateNodes.filter((node) => node.parentId === ROOT_ID).map((n) => n.id);
  const tree = Tree.fromNodes([
    ...storedNodes.map((node) =>
      node.id === ROOT_ID && privateTop.length > 0
        ? { ...node, children: [...node.children, ...privateTop] }
        : node,
    ),
    ...privateNodes,
  ]);
  // Only the never-stored lists are kept in the session: a node of them whose parent is
  // missing stays in its list, never put into a stored one by the repair.
  const keptById = new Map(privateNodes.map((node) => [node.id, node]));
  const healed = tree.heal(
    new Map(
      privateNodes.map((node) => [node.id, topLevelOf(keptById, node.id)?.listId ?? PRIVATE_LIST]),
    ),
  );
  return { tree, privateNodes, healed };
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message || error.name : String(error);
}

/** A step and what it went on with later (`Undoable.joins`), as one. */
function joined(before: UndoStep, later: UndoStep): UndoStep {
  const labelLists = [...new Set([...(before.labelLists ?? []), ...(later.labelLists ?? [])])];
  return {
    ...later,
    id: before.id,
    at: before.at,
    ...(labelLists.length > 0 ? { labelLists } : {}),
    privately: joinedParts(before.privately, later.privately),
    ...(before.held || later.held
      ? { held: new Map([...(later.held ?? []), ...(before.held ?? [])]) }
      : {}),
    ...(before.along || later.along
      ? { along: new Set([...(before.along ?? []), ...(later.along ?? [])]) }
      : {}),
    // As each entry was before all of it, and as it is after all of it.
    previous: new Map([...later.previous, ...before.previous]),
    lists: new Map([...later.lists, ...before.lists]),
    listsAfter: new Map([...before.listsAfter, ...later.listsAfter]),
    nodesAfter: new Map([...before.nodesAfter, ...later.nodesAfter]),
  };
}

/**
 * Whether a step changed nothing after all: an entry dropped where it was, or put back there by
 * the browser. It is no step then, and the steps to redo stay.
 */
function changedNothing(
  { reopen = [], close = [] }: Undoable,
  taken: TreeChanges,
  now: ReadonlyMap<NodeId, TreeNode>,
): boolean {
  if (reopen.length + close.length > 0) return false;
  return [...taken.previous].every(
    ([id, before]) => JSON.stringify(before) === JSON.stringify(now.get(id) ?? null),
  );
}

export class Commit {
  private queue: Promise<void> = Promise.resolve();
  private readonly undoSteps: UndoStep[] = [];
  private readonly redoSteps: UndoStep[] = [];
  /** Changes a write could not save: they go with the next one. */
  private readonly unsaved = new UnsavedChanges();
  private saveFailing = false;
  /** What the views were told when saving started failing; for a view that opens later. */
  private saveFailedNotice: string | undefined;
  /** A retry of a failed save waits on its timer; and how long the next one waits. */
  private retryWaiting = false;
  private retryMs = SAVE_RETRY_MS;
  /** When a failed automatic backup may be tried again. */
  private backupRetryAt = 0;
  /** When the last backup was made; undefined: none yet, one is due. */
  lastBackupAt: number | undefined;
  /** The private list: never in the database, kept in the session's memory only. */
  readonly privateFilter: PrivateFilter;
  /** The private list's `version` the session's memory has; behind it, it is written again. */
  private sessionVersion = 0;
  /**
   * The session's memory must be written again although the private list's `version` did
   * not move: what it held from before was read again, or some of it is in the tree now.
   */
  private sessionStale = false;
  /** Writing the private list into the session's memory failed, and that was said. */
  private sessionFailing = false;
  /**
   * The session's private list could not be read at the start: until a read succeeds,
   * nothing is written over it (what it keeps for windows closed meanwhile would be lost).
   */
  private sessionUnread = false;
  /** Nodes the session held that the tree does not have: written along until the next start. */
  private sessionExtra: TreeNode[] = [];
  /** The undo and redo steps changed since the session's memory got them (`keepUndo`). */
  private undoBehind = false;
  /** The lists kept private when the steps went into the session's memory last. */
  private undoPrivateSeen = '';
  /** The lists kept private when the views were told about undo and redo last. */
  private undoStatePrivateSeen: string | undefined;
  /** Waiting for the next successful save (`whenSaved`). */
  private savedWaiters: (() => Promise<void> | void)[] = [];
  /** What runs after backups (the download folder), one after another, outside the queue. */
  private afterBackups: Promise<void> = Promise.resolve();

  /** The mark of the task running now: it may move entries between private and normal. */
  private crossingAllowed: CrossingPath | undefined;
  /**
   * The lists kept private when the tree was last saved: a list deleted or made public since
   * still counts as private for the entries that were in it then.
   */
  private privateAtSave: ReadonlySet<ListId> | undefined;
  /**
   * Per list, the number of the last agreement between the tree and its sync record
   * (`ListRecord.agreed`), as the tree here has it, and those not in the database yet.
   */
  private readonly agreed = new Map<ListId, number>();
  private readonly agreedUnsaved = new Set<ListId>();
  /** Restored lists whose copies the tree holds (`holdCopies`), and what is not saved of that. */
  private readonly copies = new Set<ListId>();
  private readonly copiesUnsaved = new Map<ListId, boolean>();
  /** The restored lists the task running now is about, for its step. */
  private copiesOfTask = new Set<ListId>();

  constructor(private readonly deps: CommitDeps) {
    this.privateFilter = new PrivateFilter();
  }

  /**
   * Lets the task running now move entries between private and normal (see `CrossingPath`);
   * it holds until its changes are saved.
   */
  allowCrossing(path: CrossingPath): void {
    this.crossingAllowed = path;
  }

  /** The agreements as the database has them, at the start. */
  holdAgreed(agreed: ReadonlyMap<ListId, number>): void {
    for (const [id, count] of agreed) this.agreed.set(id, count);
  }

  /** The last agreement with a list's sync record that the tree has; 0: none. */
  agreedOf(listId: ListId): number {
    return this.agreed.get(listId) ?? 0;
  }

  /**
   * The tree as it is now agrees with a list's sync record: written with the changes of the
   * task running now, in one transaction, so that the number never says more than the tree
   * beside it holds.
   */
  agree(listId: ListId, count: number): void {
    if (this.agreed.get(listId) === count) return;
    this.agreed.set(listId, count);
    this.agreedUnsaved.add(listId);
  }

  /** A list deleted here whose sync record is gone agrees with nothing any more. */
  forgetAgreed(listId: ListId): void {
    this.agreed.delete(listId);
    this.agreedUnsaved.delete(listId);
  }

  /** The restored lists as the database has them, at the start. */
  loadCopies(lists: Iterable<ListId>): void {
    for (const id of lists) this.copies.add(id);
  }

  /**
   * Whether the tree holds what a restore of a deleted list brought back: said by the import,
   * its undo and its redo, and saved with their changes. Only then do the copies stand for the
   * entries the list had before (`goneWithList`), also once the user deletes them on purpose.
   */
  holdCopies(listId: ListId, here: boolean): void {
    if (here) this.copies.add(listId);
    else this.copies.delete(listId);
    this.copiesUnsaved.set(listId, here);
    this.copiesOfTask.add(listId);
  }

  /** See `holdCopies`; no for a list never restored here, and when it is not known. */
  copiesHere(listId: ListId): boolean {
    return this.copies.has(listId);
  }

  /** A list deleted here: the database forgets its copies with its entries. */
  forgetCopies(listId: ListId): void {
    this.copies.delete(listId);
    this.copiesUnsaved.delete(listId);
  }

  private copiesToSave(): CopiesHere | undefined {
    return this.copiesUnsaved.size > 0 ? new Map(this.copiesUnsaved) : undefined;
  }

  private agreedToSave(): Agreed | undefined {
    if (this.agreedUnsaved.size === 0) return undefined;
    return new Map([...this.agreedUnsaved].map((id) => [id, this.agreedOf(id)]));
  }

  private keptPrivateNow(): ReadonlySet<ListId> {
    return this.deps.keptPrivate?.() ?? new Set([PRIVATE_LIST]);
  }

  /**
   * The guard of every save: an entry whose list changed between private and normal without
   * the mark of one of the paths allowed to (`allowCrossing`) goes back into the list it
   * came from, with what is below it, and the log says so with the kind of step only. This
   * holds for undo, repair, import, restore, the sync and every path to come alike.
   * Gives the mark the changes were saved with.
   */
  private guardCrossings(tree: Tree, kind: string): CrossingPath | undefined {
    const allowed = this.crossingAllowed;
    this.crossingAllowed = undefined;
    const now = this.keptPrivateNow();
    const before = this.privateAtSave ?? now;
    this.privateAtSave = now;
    if (allowed) return allowed;
    const isPrivate = (id: ListId) => before.has(id) || now.has(id);
    let refused = false;
    // Putting one back can take along what moved below it from the other kind of list:
    // asked again until nothing crosses. Every round puts entries one level further down
    // back, so a few rounds are enough for any tree a step makes. An entry whose list is no
    // longer in the tree goes where `normalizeLists` puts entries of unknown lists, as
    // before: there is no place to keep it in.
    let last = '';
    for (let round = 0; round < MAX_PUT_BACK_ROUNDS; round++) {
      const pending = tree.pendingChanges();
      const found = crossings(pending, tree.map, isPrivate);
      const seen = JSON.stringify(found);
      if (found.length === 0 || seen === last) break;
      last = seen;
      refused = true;
      putBack(tree, found, pending.previous, {
        id: () => crypto.randomUUID(),
        now: this.deps.now(),
      });
      this.sync.normalizeLists();
    }
    if (refused) this.deps.log('crossing-refused', { kind });
    return undefined;
  }

  private get sync(): Pick<TreeSync, 'tree' | 'normalizeLists'> &
    Partial<Pick<TreeSync, 'settleReadingMarks' | 'settleArchiveTimes' | 'dropEmptiedArchived'>> {
    const sync = this.deps.sync();
    if (!sync) throw new Error('Tab-Bat: the tree is not loaded');
    return sync;
  }

  /**
   * Tells the views. A view that cannot be told (a port closing) never stops a save: the
   * changes are taken from the tree by then and would be lost.
   */
  private tell(message: ToViewMessage): void {
    try {
      this.deps.broadcast(message);
    } catch (error) {
      this.deps.log('broadcast-error', { message: errorForLog(error) });
    }
  }

  private notify(message: string, options?: { transient?: boolean }): void {
    this.tell(notice(message, options));
  }

  private failed(error: unknown): void {
    if (this.deps.onError) this.deps.onError(error);
    else console.error('Tab-Bat:', errorForLog(error));
  }

  /**
   * Runs tasks strictly one after another, then saves and broadcasts their changes.
   * A task that returns an `Undoable` becomes a step that `undo` can take back.
   */
  enqueue(task: Task, answers?: string): void {
    this.queue = this.queue
      .then(
        this.watched(async () => {
          const made = await Promise.resolve()
            .then(task)
            .catch((error: unknown) => {
              // What the task changed before it threw is saved all the same, but as no step
              // (and not as part of the next task's step either).
              this.failed(error);
              this.deps.log('task-error', { message: errorForLog(error) });
              return undefined;
            });
          const undoable = made?.onlyInOthers ? undefined : made;
          await this.flush(undoable ?? undefined, { answers });
        }),
      )
      .catch((error: unknown) => this.failed(error));
  }

  /**
   * A turn of the queue, watched: one that holds it longer than `QUEUE_STUCK_MS` is logged,
   * and again when it ends. Only times: nothing of the entries or the browser's tabs.
   */
  private watched(turn: () => Promise<void>): () => Promise<void> {
    return async () => {
      const timer = this.deps.timer;
      if (!timer) return turn();
      const started = this.deps.now();
      let stuck = false;
      const stop = timer(() => {
        stuck = true;
        this.deps.log('queue-stuck', { ms: QUEUE_STUCK_MS });
      }, QUEUE_STUCK_MS);
      try {
        await turn();
      } finally {
        stop();
        if (stuck) this.deps.log('queue-moving', { ms: this.deps.now() - started });
      }
    };
  }

  /** Waits until everything queued so far is done (for tests and the start). */
  async settled(): Promise<void> {
    let seen: Promise<void> | undefined;
    while (seen !== this.queue) {
      seen = this.queue;
      await seen;
    }
  }

  /** A step on the tree in the queue, waited for; with a label, it can be undone. */
  inQueue<T>(step: (tree: Tree) => T, label?: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.enqueue(() => {
        try {
          resolve(step(this.sync.tree));
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
        return label ? { label } : undefined;
      });
    });
  }

  /**
   * A step on the tree in the queue, waited for until its changes were written: `saved` says
   * whether they are in the database now (with everything before them). For markers kept
   * elsewhere that say "the tree has this": they may be stored only once the tree is.
   */
  inQueueSaved<T>(step: (tree: Tree) => T): Promise<{ value: T; saved: boolean }> {
    return new Promise((resolve, reject) => {
      this.queue = this.queue
        .then(
          this.watched(async () => {
            let value: T;
            try {
              value = step(this.sync.tree);
            } catch (error) {
              // What it changed before it threw is saved all the same, as with `enqueue`.
              reject(error instanceof Error ? error : new Error(String(error)));
              await this.flush();
              return;
            }
            let saved = false;
            try {
              // What came from elsewhere: the device that made it moved its reading marks.
              await this.flush(undefined, { fromElsewhere: true });
              saved =
                !this.saveFailing &&
                this.unsaved.size === 0 &&
                this.agreedUnsaved.size === 0 &&
                this.copiesUnsaved.size === 0;
            } finally {
              resolve({ value, saved });
            }
          }),
        )
        .catch((error: unknown) => this.failed(error));
    });
  }

  /** Runs an async step in the queue and waits for it (the step's changes are saved). */
  inQueueAsync<T>(step: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.enqueue(async () => {
        try {
          resolve(await step());
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    });
  }

  /**
   * Writes the changes as they may be stored (nothing of the private list) with `write`; what
   * the filter holds moves only once the write went through. A write that fails leaves it as
   * the database has it: the changes, kept for the next write, are worked out the same way
   * again then, with everything below an entry that moved into or out of the private list.
   */
  private async writeStorable(
    changes: TreeChanges,
    write: (storable: TreeChanges) => Promise<void>,
  ): Promise<void> {
    const storable = this.privateFilter.storable(this.sync.tree, changes);
    // Into the private list: in the session's memory before the database lets go of it, so
    // that a stop in between finds it in one of them (the database's copy wins at the start).
    if (this.privateFilter.letsGo(storable)) await this.keepPrivateInSession();
    await write(storable.changes);
    this.privateFilter.stored(storable);
  }

  /** Nodes as backups, the sync and the diagnostics may see them: nothing private. */
  storableNodes(nodes: Iterable<TreeNode>): TreeNode[] {
    return this.privateFilter.storableNodes(this.sync.tree, nodes);
  }

  /**
   * The private list taken back from the session's memory after a restart. `UNKNOWN`: the
   * session could not be read; it is not written until it can be (`readSession`).
   */
  holdPrivate(nodes: readonly TreeNode[] | Unknown): void {
    if (!isKnown(nodes)) {
      this.sessionUnread = true;
      this.deps.log('private-session-unread', {});
      return;
    }
    this.privateFilter.hold(nodes.map((node) => node.id));
    // The session's memory has them already.
    this.sessionVersion = this.privateFilter.version;
  }

  private async saveChanges(changes: TreeChanges): Promise<void> {
    try {
      await this.writeStorable(changes, (storable) =>
        this.deps.store().save(storable, this.agreedToSave(), this.copiesToSave()),
      );
    } finally {
      // The private list does not wait for the database: it is never in it.
      await this.keepPrivateInSession();
    }
  }

  /**
   * Writes what the running task changed so far, in the middle of it: the entries of a move
   * between private and normal windows, before their old tabs close. A stop after that finds
   * them in the database. The changes stay the task's own: its step, the views and its save
   * come as always. Only with the mark of a confirmed move (`allowCrossing`), as nothing else
   * may take entries out of a private list. A write that fails is only logged: the task's own
   * save tries again and says so.
   */
  async saveConfirmedMove(): Promise<boolean> {
    if (this.crossingAllowed !== 'confirmed-move') return false;
    const sync = this.sync;
    sync.normalizeLists();
    try {
      await this.saveChanges(this.unsaved.withEarlier(sync.tree.changesSoFar(), sync.tree));
      return true;
    } catch (error) {
      this.deps.log('save-error', { message: errorForLog(error) });
      return false;
    }
  }

  /** Whether the session's memory is behind the private list in the tree. */
  private get sessionBehind(): boolean {
    return this.sessionStale || this.privateFilter.version !== this.sessionVersion;
  }

  /**
   * The private list into the session's memory, so that it outlasts the background going
   * to sleep: only when it changed, and counted as kept only once the write went through.
   * A failed write is said once and tried again with the next save or by itself; never
   * thrown, as the database has what it may have.
   */
  private async keepPrivateInSession(): Promise<void> {
    const keep = this.deps.keepInSession;
    if (!keep) return;
    const tree = this.sync.tree;
    if (this.sessionUnread) {
      const read = this.deps.readSession ? await unknownOnError(this.deps.readSession()) : UNKNOWN;
      // Still unknown: what the session keeps stays as it is.
      if (!isKnown(read)) return;
      this.sessionUnread = false;
      this.sessionExtra = (read ?? []).filter((node) => tree.get(node.id) === undefined);
      this.sessionStale = true;
    }
    const extra = this.sessionExtra.filter((node) => tree.get(node.id) === undefined);
    if (extra.length !== this.sessionExtra.length) {
      this.sessionExtra = extra;
      this.sessionStale = true;
    }
    if (!this.sessionBehind) return;
    const version = this.privateFilter.version;
    try {
      await keep(structuredClone([...this.privateFilter.heldNodes(tree), ...extra]));
    } catch (error) {
      this.deps.log('session-private-error', { message: errorForLog(error) });
      if (!this.sessionFailing) this.notify(t.background.privateNotKept);
      this.sessionFailing = true;
      this.retrySoon();
      return;
    }
    this.sessionStale = false;
    this.sessionVersion = version;
    this.sessionFailing = false;
  }

  /**
   * Saves the tree's changes together with a list going into (`park`) or out of (`unpark`)
   * its own store, in one write. If that write fails, the changes are kept for the next
   * write as with every save, `revert` puts the tree back as the database still has it (so
   * that nothing is parked in memory only, or written without its parked list), and the
   * error is said and thrown.
   */
  async saveWithParked(
    park: ParkedList | undefined,
    unpark: ListId | undefined,
    revert: () => void = () => undefined,
  ): Promise<void> {
    const sync = this.sync;
    this.deps.beforeSave?.();
    sync.normalizeLists();
    this.guardCrossings(sync.tree, 'parked');
    const changes = this.unsaved.withEarlier(sync.tree.takeChanges(), sync.tree);
    try {
      await this.writeStorable(changes, (storable) =>
        this.deps
          .store()
          .saveWithParked(storable, park, unpark, this.agreedToSave(), this.copiesToSave()),
      );
    } catch (error) {
      this.unsaved.keep(changes);
      revert();
      this.saveFailed(error);
      this.tell({ type: 'patch', upserts: changes.upserts, deletes: changes.deletes });
      throw error;
    }
    this.tell({ type: 'patch', upserts: changes.upserts, deletes: changes.deletes });
    await this.keepPrivateInSession();
    await this.savedOk();
    await this.keepUndoInSession();
  }

  /**
   * The undo and redo steps into the session's memory (see `undo-session.ts`) when they
   * changed, or when the lists kept private did (a step of a list made private since leaves
   * it). A failed write is logged and tried again with the next save: undo itself works on
   * from memory, and the session's memory is only for after a restart.
   */
  private async keepUndoInSession(): Promise<void> {
    const kept = this.keptPrivateNow();
    const seen = privateKey(kept);
    this.tellUndoIfPrivateChanged(seen);
    const keep = this.deps.keepUndo;
    if (!keep) return;
    if (!this.undoBehind && seen === this.undoPrivateSeen) return;
    const stored = undoForSession(this.undoSteps, this.redoSteps, (id) => kept.has(id));
    this.undoBehind = false;
    this.undoPrivateSeen = seen;
    try {
      await keep(stored);
      this.toForget = false;
    } catch (error) {
      this.deps.log('undo-session-error', { message: errorForLog(error) });
      this.undoBehind = true;
    }
  }

  /** The steps were forgotten, but the session's memory still holds them (see `forgetSteps`). */
  private toForget = false;

  /** Empties the steps in the session's memory; failed, it is tried again with the next save. */
  private async forgetInSession(): Promise<void> {
    try {
      await this.deps.keepUndo?.(undoForSession([], [], () => false));
      this.toForget = false;
    } catch (error) {
      this.deps.log('undo-session-error', { message: errorForLog(error) });
    }
  }

  /**
   * The lists kept private changed since the views were told what undo and redo leave: a
   * step may leave a list made private since, and the view asks on what it was told (so
   * that the first undo asks instead of doing nothing).
   */
  private tellUndoIfPrivateChanged(seen: string): void {
    if (this.undoStatePrivateSeen === undefined || seen === this.undoStatePrivateSeen) return;
    if (this.undoSteps.length === 0 && this.redoSteps.length === 0) return;
    this.tell(this.undoState());
  }

  /**
   * The steps the session's memory kept from before the background slept (see
   * `undo-session.ts`), each stack cut where a step names a list not `usable` here now.
   * Only at the start, before any step of this run.
   */
  restoreSteps(value: unknown, usable: (listId: ListId) => boolean): void {
    if (this.undoSteps.length > 0 || this.redoSteps.length > 0) return;
    const { undo, redo } = undoFromSession(value, usable, UNDO_STEPS_KEPT);
    this.undoSteps.push(...undo);
    this.redoSteps.push(...redo);
    // Written again with the next save: what was left out goes from there too.
    this.undoBehind = true;
    if (undo.length + redo.length === 0) return;
    this.deps.log('undo-restored', { undo: undo.length, redo: redo.length });
    this.tell(this.undoState());
  }

  /** A save went through: what waited for it runs, and a failure before is over. */
  private async savedOk(): Promise<void> {
    this.unsaved.clear();
    this.agreedUnsaved.clear();
    this.copiesUnsaved.clear();
    this.retryMs = SAVE_RETRY_MS;
    if (this.saveFailing) {
      this.saveFailing = false;
      this.saveFailedNotice = undefined;
      this.notify(t.background.saveRecovered, { transient: true });
      this.deps.saveFailing?.(undefined);
    }
    const waiting = this.savedWaiters;
    this.savedWaiters = [];
    for (const work of waiting) {
      await Promise.resolve()
        .then(work)
        .catch((error: unknown) => this.failed(error));
    }
  }

  /**
   * Kept, and written with the next change or by itself a moment later; said once, until it
   * works again.
   */
  private saveFailed(error: unknown): void {
    this.deps.log('save-error', { message: errorForLog(error) });
    if (!this.saveFailing) {
      this.saveFailedNotice = t.background.saveFailed(errorText(error));
      this.notify(this.saveFailedNotice);
      this.deps.saveFailing?.(errorText(error));
    }
    this.saveFailing = true;
    this.retrySoon();
  }

  /** Writes what is unsaved by itself after a while: no change may come to carry it. */
  private retrySoon(): void {
    const later = this.deps.retryLater;
    if (!later || this.retryWaiting) return;
    this.retryWaiting = true;
    const ms = this.retryMs;
    this.retryMs = Math.min(ms * 2, SAVE_RETRY_MAX_MS);
    later(() => {
      this.retryWaiting = false;
      // A task that changes nothing: its flush writes what is still unsaved.
      if (
        this.saveFailing ||
        this.unsaved.size > 0 ||
        this.agreedUnsaved.size > 0 ||
        this.copiesUnsaved.size > 0 ||
        this.sessionBehind
      ) {
        this.enqueue(() => undefined);
      }
    }, ms);
  }

  /** While saving fails: what the views were told, for a view that opens now. */
  get failingNotice(): string | undefined {
    return this.saveFailing ? this.saveFailedNotice : undefined;
  }

  /**
   * Runs `work` once everything changed so far is in the database: now, or after the next
   * write that succeeds. For markers that say something is saved.
   */
  async whenSaved(work: () => Promise<void> | void): Promise<void> {
    if (this.saveFailing || this.unsaved.size > 0) this.savedWaiters.push(work);
    else await work();
  }

  /**
   * Saves what the last task changed, as a step if it is one, and makes a backup when due.
   * `fromElsewhere`: the changes came from another device (`inQueueSaved`). `answers`: they
   * were asked for by this message of a view, which the patch names (`SentByView`).
   */
  async flush(
    undoable?: Undoable,
    { fromElsewhere = false, answers }: { fromElsewhere?: boolean; answers?: string } = {},
  ): Promise<void> {
    const sync = this.sync;
    this.deps.beforeSave?.();
    // Tab by tab: a reading mark this step took away moves on, in the same step. Not for
    // what came from elsewhere, nor for undo and redo, which put the marks back themselves.
    const kind = undoable?.kind ?? 'step';
    const restored = [...this.copiesOfTask];
    this.copiesOfTask.clear();
    if (!fromElsewhere && kind === 'step') sync.settleReadingMarks?.();
    // A window in the archive that nothing keeps any more is the newest there, the same way.
    if (!fromElsewhere && kind === 'step') sync.settleArchiveTimes?.();
    // Every entry on the top level in its list, the lists together.
    sync.normalizeLists();
    const crossing = this.guardCrossings(
      sync.tree,
      undoable ? (undoable.kind ?? 'step') : 'change',
    );
    // A window in the archive that this step left empty goes in it, the same way. After a
    // crossing was put back, which can bring its last tab back into it.
    if (!fromElsewhere && kind === 'step') sync.dropEmptiedArchived?.();
    // What this task changed; saved together with what an earlier save left unsaved.
    const taken = sync.tree.takeChanges();
    const changes = this.unsaved.withEarlier(taken, sync.tree);
    if (changes.upserts.length === 0 && changes.deletes.length === 0) {
      // Only that the tree agrees with a sync record: a write of its own, nothing to tell.
      const agreed = this.agreedToSave();
      const copies = this.copiesToSave();
      if (agreed || copies) {
        try {
          await this.deps.store().save(changes, agreed, copies);
          await this.savedOk();
        } catch (error) {
          this.saveFailed(error);
        }
      }
      // Nothing to save; the private list and the steps may still wait for the session's memory.
      await this.keepPrivateInSession();
      await this.keepUndoInSession();
      return;
    }
    // Steps about private windows that are gone now go too, also in every open view.
    // From here to the save nothing may throw: the changes are taken, and noted nowhere yet.
    let forgot: boolean;
    try {
      forgot = this.forgetGoneWindows(taken);
    } catch (error) {
      this.deps.log('undo-step-error', { message: errorForLog(error) });
      // What a step still holds of a private window is not known: none is kept.
      this.forgetSteps();
      forgot = true;
    }
    try {
      if (undoable && !(kind === 'step' && changedNothing(undoable, taken, sync.tree.map))) {
        const { kind = 'step', ...rest } = undoable;
        const steps = kind === 'undo' ? this.redoSteps : this.undoSteps;
        const noted = (of: TreeChanges) =>
          listsNoted(of, sync.tree.map, (listId) => this.keptPrivateNow().has(listId));
        const lists = noted(changes);
        // What came and went within the step (an entry made for a moment) is nothing to take back.
        const lasting = new Map(
          [...changes.previous].filter(([id, node]) => node !== null || sync.tree.get(id)),
        );
        const made: UndoStep = {
          ...rest,
          ...(restored.length > 0 ? { restored } : {}),
          id: crypto.randomUUID(),
          at: this.deps.now(),
          previous: lasting,
          lists,
          listsAfter: new Map(
            [...lasting.keys()].flatMap((id) =>
              sync.tree.get(id) ? [[id, listOf(sync.tree.map, id)] as const] : [],
            ),
          ),
          // Only what this step changed: the entries of an earlier change still unsaved (of
          // another list, a private one perhaps) are not part of it.
          nodesAfter: new Map<NodeId, TreeNode | null>([
            ...taken.deletes.flatMap((id) => (lasting.has(id) ? [[id, null] as const] : [])),
            ...taken.upserts.map((node) => [node.id, node] as const),
          ]),
          ...(crossing ? { crossing } : {}),
          held: heldBelow(lists, sync.tree.map),
          along: alongOut(lists, sync.tree.map),
          privately: privatePartsOf(
            { ...taken, lists: noted(taken) },
            sync.tree.map,
            rest.labelPrivate?.entries,
          ),
        };
        // Of a private window that closed with this step, nothing is kept, not even for undo.
        const step = this.withoutGone(made);
        if (step) {
          const before =
            kind === 'step' && rest.joins !== undefined
              ? steps.findIndex((one) => one.joins === rest.joins && one.crossing === crossing)
              : -1;
          if (before < 0) steps.push(step);
          else steps[before] = joined(steps[before]!, step);
          trimSteps(steps, UNDO_STEPS_KEPT, PRIVATE_STEPS_KEPT);
          if (kind === 'step') this.redoSteps.length = 0;
          this.undoBehind = true;
        }
      }
    } catch (error) {
      // Only the step is lost. What could be done again stood on the state before it.
      this.deps.log('undo-step-error', { message: errorForLog(error) });
      if (kind === 'step') this.redoSteps.length = 0;
      this.undoBehind = true;
    }
    // Saved first, then the views are told: nothing between taking the changes and saving
    // them may throw them away.
    let ok = true;
    try {
      await this.saveChanges(changes);
    } catch (error) {
      ok = false;
      this.unsaved.keep(changes);
      this.saveFailed(error);
    }
    if (undoable || forgot) this.tell(this.undoState());
    this.tell({
      type: 'patch',
      upserts: changes.upserts,
      deletes: changes.deletes,
      ...(answers !== undefined ? { answers } : {}),
    });
    if (!ok) {
      // A cleared history is forgotten there whether saving works or not.
      if (this.toForget) await this.forgetInSession();
      return;
    }
    await this.savedOk();
    // After the save: a step goes there only once its changes are in the database.
    await this.keepUndoInSession();
    this.deps.saved?.();
    if (this.backupDue()) {
      try {
        await this.backup();
      } catch (error) {
        // Not again with every change: in a while.
        this.backupRetryAt = this.deps.now() + BACKUP_RETRY_MS;
        this.deps.log('backup-error', { message: errorForLog(error) });
        this.notify(t.background.backupFailed(errorText(error)));
      }
    }
  }

  /** Whether an automatic backup is due (and not waiting after a failed one). */
  backupDue(): boolean {
    const now = this.deps.now();
    // A last backup dated after now (made while the clock was ahead) says nothing about
    // when the next is due: due now, not only once the clock catches up.
    const due =
      this.lastBackupAt === undefined ||
      this.lastBackupAt > now ||
      now - this.lastBackupAt >= this.deps.backupIntervalMs();
    return due && now >= this.backupRetryAt;
  }

  /**
   * `pinned`: before something that deletes, kept for a month whatever comes. What follows
   * a backup (the download folder, which may wait for the browser for minutes) runs outside
   * the queue, so that browser events and actions do not wait for it. Gives what was
   * stored, or undefined for an empty tree (nothing stored).
   *
   * A private list whose key is not here is not in the backup (never in the clear): said
   * once, and a pinned backup without it is stored but throws, so that nothing is deleted
   * on its strength. `without`: the list the deletion is about, which may be missing.
   * `beforeUpdate`: made before an update to this version, named so in the list and pinned.
   */
  async backup({
    pinned = false,
    without,
    beforeUpdate,
  }: { pinned?: boolean; without?: ListId; beforeUpdate?: string } = {}): Promise<
    BackupData | undefined
  > {
    const data = await this.deps.backupData();
    // An empty tree is not worth keeping; the next change makes the first real backup. Not
    // empty if the backup has something: lists not loaded here are in it too.
    const empty =
      this.sync.tree.root.children.length === 0 &&
      !data.nodes.some((node) => node.type !== 'root') &&
      (data.sealed ?? []).length === 0;
    if (empty) return undefined;
    await this.deps.store().addBackup(data, this.deps.backupsKept(), {
      pinned,
      ...(beforeUpdate !== undefined ? { beforeUpdate } : {}),
    });
    this.lastBackupAt = data.createdAt;
    const after = this.deps.afterBackup;
    if (after) {
      this.afterBackups = this.afterBackups
        .then(() => after(data))
        .catch((error: unknown) => this.failed(error));
    }
    this.sayMissing(data.missing ?? []);
    const missing = (data.missing ?? []).filter((id) => id !== without);
    if (pinned && missing.length > 0) throw new Error(t.background.backupMissing(missing.length));
    return data;
  }

  /** The private lists the backups miss, as said last (sorted ids). */
  private missingSaid = '';

  /** Says once which private lists the backups miss, again only when that changes. */
  private sayMissing(missing: readonly ListId[]): void {
    const now = [...missing].sort().join(' ');
    if (now === this.missingSaid) return;
    this.missingSaid = now;
    if (missing.length === 0) return;
    this.deps.log('backup-missing', { listCount: missing.length });
    this.notify(t.background.backupMissingLists(missing.length));
  }

  /**
   * Runs `work` (something that deletes) only once a pinned backup for it is stored: if the
   * backup fails, nothing is deleted, and that is said (`failed` gets it too).
   */
  async afterPinnedBackup<T>(
    work: () => Promise<T> | T,
    failed?: (reason: string) => void,
  ): Promise<T | undefined> {
    try {
      await this.backup({ pinned: true });
    } catch (error) {
      this.deps.log('backup-error', { message: errorForLog(error) });
      const reason = t.background.backupFailedNothingDeleted(errorText(error));
      this.notify(reason);
      failed?.(reason);
      return undefined;
    }
    return work();
  }

  /** Waits for what runs after the backups made so far (for tests). */
  afterBackupsDone(): Promise<void> {
    return this.afterBackups;
  }

  /**
   * What `undo` would take back next and `redo` would do again, with the steps behind them:
   * labels, times and the private lists each would take entries out of.
   */
  /** Whether the steps to undo hold the one with this key (`Undoable.joins`). */
  holdsStep(key: string): boolean {
    return this.undoSteps.some((step) => step.joins === key);
  }

  undoState(): Extract<ToViewMessage, { type: 'undo-state' }> {
    const kept = this.keptPrivateNow();
    this.undoStatePrivateSeen = privateKey(kept);
    const sync = this.deps.sync();
    const leaves = (step: UndoStep) =>
      sync ? privateListsUndoLeaves((id) => kept.has(id), step, sync.tree.map) : [];
    return {
      type: 'undo-state',
      undo: historyOf(this.undoSteps, leaves),
      redo: historyOf(this.redoSteps, leaves),
    };
  }

  /**
   * The private lists that taking back the latest step of a stack would take entries out of,
   * on the tree and the lists as they are now: only with the user's yes (see `takeBack`).
   */
  leavesOf(kind: 'undo' | 'redo'): ListId[] {
    const step = this.latest(kind);
    const sync = this.deps.sync();
    if (!step || !sync) return [];
    const kept = this.keptPrivateNow();
    return privateListsUndoLeaves((id) => kept.has(id), step, sync.tree.map);
  }

  /** A step without what it holds of private windows that are gone; undefined: nothing left. */
  private withoutGone(
    step: UndoStep,
    gone = privateWindowGone(this.sync.tree.map),
  ): UndoStep | undefined {
    return withoutGoneWindows(step, gone, t.background.changeStep);
  }

  /**
   * Nothing of a private window stays once it has closed (decision 0002): undo and redo forget
   * it, however it went (closed in the browser or here, deleted, merged). `taken`: what the task
   * running now changed. Gives whether a step changed or went.
   */
  private forgetGoneWindows(taken: TreeChanges): boolean {
    const stacks = [this.undoSteps, this.redoSteps];
    if (!stacks.some((steps) => steps.some((step) => step.privately))) return false;
    const now = this.sync.tree.map;
    // An entry that goes belongs to the window it went from, wherever a step knew it.
    const went = privatePartsOf(
      {
        previous: new Map(taken.deletes.map((id) => [id, taken.previous.get(id) ?? null])),
        lists: taken.lists,
      },
      now,
    );
    const gone = privateWindowGone(now);
    let changed = false;
    for (const steps of stacks) {
      for (const step of [...steps]) {
        step.privately = joinedParts(step.privately, went, { only: true });
        const left = this.withoutGone(step, gone);
        if (left === step) continue;
        changed = true;
        // The same step still, for a run of undo on its way through the history.
        if (left) Object.assign(step, left);
        else steps.splice(steps.indexOf(step), 1);
      }
    }
    if (changed) this.undoBehind = true;
    return changed;
  }

  /**
   * The steps from the latest of a stack to the one with this id, as they are now; undefined
   * when it is not there any more.
   */
  through(kind: 'undo' | 'redo', id: string): ReadonlySet<UndoStep> | undefined {
    const steps = this.stepsOf(kind);
    const at = steps.findIndex((step) => step.id === id);
    return at < 0 ? undefined : new Set(steps.slice(at));
  }

  /** The steps of a stack, the oldest first. */
  stepsOf(kind: 'undo' | 'redo'): readonly UndoStep[] {
    return kind === 'undo' ? this.undoSteps : this.redoSteps;
  }

  /** The step `undo` (or `redo`) would take back next. */
  latest(kind: 'undo' | 'redo'): UndoStep | undefined {
    return (kind === 'undo' ? this.undoSteps : this.redoSteps).at(-1);
  }

  /** The step is taken back in the tree: off its list (if it is still the latest). */
  taken(kind: 'undo' | 'redo', step: UndoStep): void {
    const steps = kind === 'undo' ? this.undoSteps : this.redoSteps;
    if (steps.at(-1) === step) steps.pop();
    this.undoBehind = true;
    this.tell(this.undoState());
  }

  /**
   * Undo and redo forget their steps: a list leaves this device (parked, left, deleted), so
   * that none brings its entries back into another list, or the user clears the history.
   */
  forgetSteps(): void {
    if (this.undoSteps.length === 0 && this.redoSteps.length === 0) return;
    this.undoSteps.length = 0;
    this.redoSteps.length = 0;
    // Forgotten in the session's memory too, at once: a restart must not bring them back.
    this.undoBehind = true;
    this.toForget = true;
    void this.keepUndoInSession();
    this.tell(this.undoState());
  }
}
