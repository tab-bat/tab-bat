import type { BackupData } from '../backup';
import { errorForLog } from '../diagnostics';
import { isStamp, isVersion } from '../guards';
import type { TreeStore, UpgradeCopy } from '../storage/db';
import { nodesOfCopy } from '../storage/upgrade-copy';
import type { TreeNode } from '../tree/types';
import type { Commit } from './commit';
import type { ListsController } from './lists-controller';

/**
 * How long the backup before an update may take. Then the update comes all the same: it is
 * never held up for good (the start backup of the new version and the copy kept by the
 * database's upgrade are still there).
 */
export const UPDATE_BACKUP_MS = 30_000;

/**
 * How long the last writes before the reload (the diagnostic log, the note of the tree window)
 * may take, counted after the backup step: a backup that used up its own time still leaves
 * them theirs.
 */
export const LAST_WRITES_MS = 2000;

type Log = (kind: string, data?: Record<string, unknown>) => void;

export interface BeforeUpdateDeps {
  /**
   * The pinned backup named after the coming version, through the queue: what was stored,
   * or undefined for an empty tree (nothing to keep).
   */
  backup: (version: string) => Promise<BackupData | undefined>;
  /** Lets the update in: `runtime.reload()`. */
  reload: () => void;
  log: Log;
  /** Writes the diagnostic log now, so that what was noted outlasts the reload. */
  flushLog: () => Promise<void>;
  /**
   * Notes whether the tree window is open, so that it comes back after the reload, also with
   * "Open at start" off (`markTreeWindowForUpdate`).
   */
  markTreeWindow: () => Promise<void>;
  /** Calls back after `ms` (a timer). */
  later?: (callback: () => void, ms: number) => void;
  limitMs?: number;
  /** The limit of the last writes (`LAST_WRITES_MS`). */
  lastWritesMs?: number;
}

/**
 * What runs when an update is waiting (the browser's `onUpdateAvailable`, or a new local
 * build): a pinned backup named after the coming version, then the reload that lets the
 * update in, with a note whether the tree window was open. Once, however often it is asked. A
 * backup that fails, or takes longer than the limit, still leads to the reload; the
 * diagnostic log says what happened. The version
 * comes from outside: one `isVersion` does not take is named as unknown ('').
 */
export function beforeUpdate(deps: BeforeUpdateDeps): (version: unknown) => Promise<void> {
  let running: Promise<void> | undefined;
  const run = async (version: string) => {
    const limitMs = deps.limitMs ?? UPDATE_BACKUP_MS;
    const later = deps.later ?? ((callback, ms) => void setTimeout(callback, ms));
    const timedOut = new Promise<'timeout'>((resolve) => later(() => resolve('timeout'), limitMs));
    const backup = Promise.resolve()
      .then(() => deps.backup(version))
      .then(
        (data) => (data ? ('stored' as const) : ('empty' as const)),
        (error: unknown) => ({ error }),
      );
    const outcome = await Promise.race([backup, timedOut]);
    if (outcome === 'timeout') deps.log('update-backup-timeout', { version, ms: limitMs });
    else if (typeof outcome === 'object') {
      deps.log('update-backup-error', { version, message: errorForLog(outcome.error) });
    } else deps.log('update-backup', { version, stored: outcome === 'stored' });
    // Just before the reload: the tree window may have closed during the backup.
    // ignore: a log or note not written is only that; the update must come all the same.
    const lastWrites = [deps.flushLog(), deps.markTreeWindow()].map((write) =>
      write.catch(() => undefined),
    );
    const lastWritesMs = deps.lastWritesMs ?? LAST_WRITES_MS;
    const writesTimedOut = new Promise<void>((resolve) => later(resolve, lastWritesMs));
    await Promise.race([Promise.all(lastWrites), writesTimedOut]);
    deps.reload();
  };
  return (version) => (running ??= run(isVersion(version) ? version : ''));
}

export interface UpgradeCopiesDeps {
  /** The copies the database's upgrade kept. */
  copies: () => Promise<UpgradeCopy[]>;
  /** A backup of these entries, as every backup is made (private lists sealed). */
  backupOf: (nodes: TreeNode[], createdAt: number) => Promise<BackupData>;
  /** Stores the backup, named, pinned, and lets the copy go in the same write. */
  keep: (copyId: number, data: BackupData) => Promise<void>;
  log: Log;
  now: () => number;
}

/**
 * At the start after an upgrade of the database: each copy of the data from before it
 * becomes a pinned backup named like the one before an update, which the backups list
 * restores as any other; the copy goes in the same write. One that fails stays and is
 * tried again with the next start; the others go on.
 */
export async function backupUpgradeCopies(deps: UpgradeCopiesDeps): Promise<void> {
  for (const copy of await deps.copies()) {
    const id = copy.id;
    if (typeof id !== 'number') continue;
    try {
      const createdAt = isStamp(copy.createdAt) ? copy.createdAt : deps.now();
      const data = await deps.backupOf(nodesOfCopy(copy), createdAt);
      await deps.keep(id, data);
      deps.log('upgrade-backup', { from: Number(copy.fromVersion), nodeCount: data.nodes.length });
    } catch (error) {
      // The copy stays: tried again with the next start.
      deps.log('upgrade-backup-error', { message: errorForLog(error) });
    }
  }
}

/**
 * The backup before an update as the background makes it: in the queue, after what came
 * before it, as every backup (the private filter, private lists sealed), named and pinned.
 */
export function backupBeforeUpdate(
  commit: Pick<Commit, 'inQueueAsync' | 'backup'>,
): (version: string) => Promise<BackupData | undefined> {
  return (version) => commit.inQueueAsync(() => commit.backup({ beforeUpdate: version }));
}

/** What `backupUpgradeCopies` works with, as the background gives it. */
export function upgradeCopiesOf(
  store: Pick<TreeStore, 'upgradeCopies' | 'backupUpgradeCopy'>,
  lists: Pick<ListsController, 'backupDataOf'>,
  kept: () => number,
  version: string,
  log: Log,
): UpgradeCopiesDeps {
  return {
    copies: () => store.upgradeCopies(),
    backupOf: (nodes, createdAt) => lists.backupDataOf(nodes, createdAt),
    keep: (id, data) => store.backupUpgradeCopy(id, data, kept(), version),
    log,
    now: Date.now,
  };
}
