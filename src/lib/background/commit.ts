/**
 * The background's queue: tasks run strictly one after another, and what each
 * one changed in the tree is saved and sent to the views before the next one runs. Kept out
 * of the database: the private list. Steps that can be taken back go onto the undo
 * list; a backup is made when one is due.
 */
import type { BackupData } from '../backup';
import type { ToViewMessage } from '../messages';
import { t } from '../i18n';
import { UnsavedChanges } from '../storage/unsaved';
import type { TreeStore } from '../storage/db';
import { topLevelOf } from '../tree/lists';
import { PrivateFilter } from '../tree/private-list';
import type { TreeSync } from '../tree/sync';
import { Tree, type TreeChanges } from '../tree/tree';
import { PRIVATE_LIST, ROOT_ID, type ListId, type TreeNode } from '../tree/types';

/** A step that `undo` can take back, as returned by a task. */
export interface Undoable {
  label: string;
  /** Nodes to open again after undoing, because the step closed them in the browser. */
  reopen?: string[];
  /** Tabs to close again (they stay saved) before undoing, because the step opened them. */
  close?: string[];
  /**
   * Which list the step goes to: a normal step onto the undo list (and redo starts over),
   * an undo onto the redo list, a redo back onto the undo list.
   */
  kind?: 'step' | 'undo' | 'redo';
}

export interface UndoStep extends Undoable {
  previous: TreeChanges['previous'];
  /** The list of each node, so that undo puts nothing into another list. */
  lists: TreeChanges['lists'];
}

export type Task = () => Promise<Undoable | void> | Undoable | void;

export const UNDO_STEPS_KEPT = 30;
/** A failed automatic backup is tried again after this long, not with every change. */
export const BACKUP_RETRY_MS = 10 * 60 * 1000;

export interface CommitDeps {
  /** The database; opened by the first task. */
  store: () => TreeStore;
  /** The tree with its sync; undefined until the start loaded it (or if that failed). */
  sync: () => Pick<TreeSync, 'tree' | 'normalizeLists'> | undefined;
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
  /** Changes were saved: for the sync. */
  saved?: () => void;
  /** The nodes of the private list, for the session's memory; never throws. */
  keepInSession?: (nodes: TreeNode[]) => Promise<void>;
  /** Lists never stored; the private list. */
  ephemeral?: (listId: ListId) => boolean;
  /** A task or the queue failed. */
  onError?: (error: unknown) => void;
}

/** A notice for the views; a `transient` one only confirms something. */
export function notice(message: string, { transient = false } = {}): ToViewMessage {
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

export class Commit {
  private queue: Promise<void> = Promise.resolve();
  private readonly undoSteps: UndoStep[] = [];
  private readonly redoSteps: UndoStep[] = [];
  /** Changes a write could not save: they go with the next one. */
  private readonly unsaved = new UnsavedChanges();
  private saveFailing = false;
  /** When a failed automatic backup may be tried again. */
  private backupRetryAt = 0;
  /** When the last backup was made; undefined: none yet, one is due. */
  lastBackupAt: number | undefined;
  /** The private list: never in the database, kept in the session's memory only. */
  readonly privateFilter: PrivateFilter;
  private sessionPrivate = '[]';

  constructor(private readonly deps: CommitDeps) {
    this.privateFilter = new PrivateFilter(deps.ephemeral ?? ((id) => id === PRIVATE_LIST));
  }

  private get sync(): Pick<TreeSync, 'tree' | 'normalizeLists'> {
    const sync = this.deps.sync();
    if (!sync) throw new Error('Tab-Bat: the tree is not loaded');
    return sync;
  }

  private notify(message: string, options?: { transient?: boolean }): void {
    this.deps.broadcast(notice(message, options));
  }

  private failed(error: unknown): void {
    if (this.deps.onError) this.deps.onError(error);
    else console.error('Tab-Bat:', error);
  }

  /**
   * Runs tasks strictly one after another, then saves and broadcasts their changes.
   * A task that returns an `Undoable` becomes a step that `undo` can take back.
   */
  enqueue(task: Task): void {
    this.queue = this.queue
      .then(async () => {
        const undoable = await Promise.resolve()
          .then(task)
          .catch((error: unknown) => {
            // What the task changed before it threw is saved all the same, but as no step
            // (and not as part of the next task's step either).
            this.failed(error);
            this.deps.log('task-error', { message: error instanceof Error ? error.name : 'error' });
            return undefined;
          });
        await this.flush(undoable ?? undefined);
      })
      .catch((error: unknown) => this.failed(error));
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

  /** The changes as they may be stored: nothing of the private list. */
  storable(changes: TreeChanges): TreeChanges {
    return this.privateFilter.storable(this.sync.tree, changes);
  }

  /** Nodes as backups, the sync and the diagnostics may see them: nothing private. */
  storableNodes(nodes: Iterable<TreeNode>): TreeNode[] {
    return this.privateFilter.storableNodes(this.sync.tree, nodes);
  }

  /** The private list taken back from the session's memory after a restart. */
  holdPrivate(nodes: readonly TreeNode[]): void {
    this.privateFilter.hold(nodes.map((node) => node.id));
    this.sessionPrivate = JSON.stringify(nodes);
  }

  private async saveChanges(changes: TreeChanges): Promise<void> {
    await this.deps.store().save(this.storable(changes));
    await this.keepPrivateInSession();
  }

  private async keepPrivateInSession(): Promise<void> {
    const text = JSON.stringify(this.privateFilter.heldNodes(this.sync.tree));
    if (text === this.sessionPrivate) return;
    this.sessionPrivate = text;
    await this.deps.keepInSession?.(JSON.parse(text) as TreeNode[]);
  }

  /** Takes the tree's changes and tells the views; for steps that save on their own. */
  takeAndShow(): TreeChanges {
    const sync = this.sync;
    sync.normalizeLists();
    const changes = sync.tree.takeChanges();
    this.deps.broadcast({ type: 'patch', upserts: changes.upserts, deletes: changes.deletes });
    return changes;
  }

  /** Saves what the last task changed, as a step if it is one, and makes a backup when due. */
  async flush(undoable?: Undoable): Promise<void> {
    const sync = this.sync;
    // Every entry on the top level in its list, the lists together.
    sync.normalizeLists();
    const changes = this.unsaved.withEarlier(sync.tree.takeChanges(), sync.tree);
    if (changes.upserts.length === 0 && changes.deletes.length === 0) return;
    if (undoable) {
      const { kind = 'step', ...rest } = undoable;
      const steps = kind === 'undo' ? this.redoSteps : this.undoSteps;
      steps.push({ ...rest, previous: changes.previous, lists: changes.lists });
      if (steps.length > UNDO_STEPS_KEPT) steps.shift();
      if (kind === 'step') this.redoSteps.length = 0;
      this.deps.broadcast(this.undoState());
    }
    try {
      await this.saveChanges(changes);
      this.unsaved.clear();
      if (this.saveFailing) {
        this.saveFailing = false;
        this.notify(t.background.saveRecovered, { transient: true });
      }
    } catch (error) {
      // Kept, and written with the next change; said once, until it works again.
      this.unsaved.keep(changes);
      this.deps.log('save-error', { message: error instanceof Error ? error.name : 'error' });
      if (!this.saveFailing) this.notify(t.background.saveFailed(errorText(error)));
      this.saveFailing = true;
    }
    this.deps.broadcast({ type: 'patch', upserts: changes.upserts, deletes: changes.deletes });
    if (this.saveFailing) return;
    this.deps.saved?.();
    if (this.backupDue()) {
      try {
        await this.backup();
      } catch (error) {
        // Not again with every change: in a while.
        this.backupRetryAt = this.deps.now() + BACKUP_RETRY_MS;
        this.deps.log('backup-error', { message: error instanceof Error ? error.name : 'error' });
        this.notify(t.background.backupFailed(errorText(error)));
      }
    }
  }

  /** Whether an automatic backup is due (and not waiting after a failed one). */
  backupDue(): boolean {
    const now = this.deps.now();
    const due =
      this.lastBackupAt === undefined || now - this.lastBackupAt >= this.deps.backupIntervalMs();
    return due && now >= this.backupRetryAt;
  }

  /** `pinned`: before something that deletes, kept for a month whatever comes. */
  async backup({ pinned = false } = {}): Promise<void> {
    // An empty tree is not worth keeping; the next change makes the first real backup.
    if (this.sync.tree.root.children.length === 0) return;
    const data = await this.deps.backupData();
    await this.deps.store().addBackup(data, this.deps.backupsKept(), { pinned });
    this.lastBackupAt = data.createdAt;
    await this.deps.afterBackup?.(data);
  }

  /** What `undo` would take back next and `redo` would do again. */
  undoState(): ToViewMessage {
    return {
      type: 'undo-state',
      label: this.undoSteps.at(-1)?.label,
      redoLabel: this.redoSteps.at(-1)?.label,
    };
  }

  /** The step `undo` (or `redo`) would take back next. */
  latest(kind: 'undo' | 'redo'): UndoStep | undefined {
    return (kind === 'undo' ? this.undoSteps : this.redoSteps).at(-1);
  }

  /** The step is taken back in the tree: off its list (if it is still the latest). */
  taken(kind: 'undo' | 'redo', step: UndoStep): void {
    const steps = kind === 'undo' ? this.undoSteps : this.redoSteps;
    if (steps.at(-1) === step) steps.pop();
    this.deps.broadcast(this.undoState());
  }

  /**
   * A list leaves this device (parked, left, deleted): undo and redo forget their steps, so
   * that none brings its entries back into another list.
   */
  forgetSteps(): void {
    if (this.undoSteps.length === 0 && this.redoSteps.length === 0) return;
    this.undoSteps.length = 0;
    this.redoSteps.length = 0;
    this.deps.broadcast(this.undoState());
  }
}
