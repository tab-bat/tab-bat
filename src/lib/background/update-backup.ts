import type { BackupData } from '../backup';
import { errorForLog } from '../diagnostics';
import { isStamp, isVersion } from '../guards';
import type { TreeStore, UpgradeCopy } from '../storage/db';
import { nodesOfCopy } from '../storage/upgrade-copy';
import type { TreeNode } from '../tree/types';
import type { Commit } from './commit';
import type { ListsController } from './lists-controller';
import type { UpdateHold, WaitReason } from './update-wait';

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
  /** What holds the update back while the reload would do harm (`updateHold`). */
  hold?: UpdateHold;
}

/** What `beforeUpdate` gives. */
export interface UpdateSteps {
  /** An update to this version is there. */
  update: (version: unknown) => Promise<void>;
  /** Looks again whether an update that waits can come in now; nothing if none waits. */
  lookAgain: () => Promise<void>;
}

/**
 * What runs when an update is there (the browser's `onUpdateAvailable`, or a new local
 * build): a pinned backup named after the coming version, then the reload that lets the
 * update in, with a note whether the tree window was open. One reload, however often it is
 * asked. A backup that fails, or takes longer than the limit, still leads to the reload; the
 * diagnostic log says what happened. The version
 * comes from outside: one `isVersion` does not take is named as unknown ('').
 *
 * With a `hold` (Firefox) the update waits while no window would stay open past the reload,
 * which would end the browser, and while tabs are still on their way, which the start after
 * the reload could not find again. Which version waits is noted in the session, so that
 * `lookAgain` goes on after the background slept. If the browser ends while waiting, it
 * installs the update itself at its next start, without asking: so a backup is made when the
 * waiting begins, and another right before the reload, with the changes since.
 */
export function beforeUpdate(deps: BeforeUpdateDeps): UpdateSteps {
  const { hold } = deps;
  const later = deps.later ?? ((callback, ms) => void setTimeout(callback, ms));
  /** The version that waits, once `noted` is there: from before the background slept, too. */
  let waiting: string | undefined;
  const noted = hold?.waiting.getValue().then(
    (version) => void (waiting ??= version ?? undefined),
    // ignore: not readable: the browser's next start still installs what waits.
    () => undefined,
  );

  const makeBackup = async (version: string) => {
    const limitMs = deps.limitMs ?? UPDATE_BACKUP_MS;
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
  };

  /** Why the reload must not come now; undefined if it can. */
  const holdsBack = async (): Promise<WaitReason | undefined> => {
    // ignore: not readable is unknown: the update waits, and the next window asks again.
    const reason = await hold?.reason().catch(() => 'no-window-would-stay' as const);
    // No event need come once the tabs are at rest, or for one that never is.
    if (reason === 'windows-not-settled') hold?.lookLater();
    return reason;
  };

  /** Notes that the update waits, once per version: said in the log, with a backup. */
  const wait = async (version: string, reason: WaitReason, backedUp: boolean) => {
    await noted;
    if (waiting === version) return;
    waiting = version;
    // ignore: not noted: this run still knows it, and the browser's next start installs it.
    await hold?.waiting.setValue(version).catch(() => undefined);
    deps.log('update-waits', { version, reason });
    if (!backedUp) await makeBackup(version);
    // ignore: a log not written is only that.
    await deps.flushLog().catch(() => undefined);
  };

  /** One try: true once the extension reloads. */
  const run = async (version: string): Promise<boolean> => {
    const early = await holdsBack();
    if (early) {
      await wait(version, early, false);
      return false;
    }
    await makeBackup(version);
    // Just before the reload: the tree window may have closed during the backup.
    // ignore: a log or note not written is only that; the update must come all the same.
    const lastWrites = [deps.flushLog(), deps.markTreeWindow()].map((write) =>
      write.catch(() => undefined),
    );
    const lastWritesMs = deps.lastWritesMs ?? LAST_WRITES_MS;
    const writesTimedOut = new Promise<void>((resolve) => later(resolve, lastWritesMs));
    await Promise.race([Promise.all(lastWrites), writesTimedOut]);
    // The window that stays may have closed meanwhile, or another be opening: looked at last.
    const late = await holdsBack();
    if (late) {
      await wait(version, late, true);
      return false;
    }
    deps.reload();
    return true;
  };

  let running: Promise<void> | undefined;
  /** The version asked for while a try ran: that try may have looked too early. */
  let askedMeanwhile: string | undefined;
  const update = (version: string): Promise<void> => {
    if (running) {
      askedMeanwhile = version;
      return running;
    }
    running = (async () => {
      let next: string | undefined = version;
      while (next !== undefined) {
        askedMeanwhile = undefined;
        // Reloading: nothing more is started (`running` stays).
        if (await run(next)) return;
        next = askedMeanwhile;
      }
      running = undefined;
    })();
    return running;
  };

  return {
    update: (version) => update(isVersion(version) ? version : ''),
    lookAgain: async () => {
      await noted;
      if (waiting !== undefined) await update(waiting);
    },
  };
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
