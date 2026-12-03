/**
 * The background's side of the hidden developer menu (decision 0021): it answers the
 * settings page's `DevMenuMessage`s with what the background already has, through the same
 * paths as the rest of Tab-Bat (the queue, the backups, the import, deleting a list).
 * Nothing here shows more than the settings do; the private windows are left out.
 */
import type { BackupData } from '../backup';
import {
  bigTreeBackup,
  countsPerList,
  type BigTreeSize,
  type DevBackupDone,
  type InsideView,
  type PartSize,
} from '../dev-menu';
import type { DiagnosticsFile } from '../diagnostics';
import { t } from '../i18n';
import type { DevMenuMessage, SettingsAnswer } from '../messages';
import type { StoredValue, SyncTarget } from '../settings';
import type { ListInfo } from '../tree/lists';
import { isListId, newListId, type ListId, type TreeNode } from '../tree/types';
import { answer } from './lists-controller';

export interface DevMenuDeps {
  /** Runs a step in the background's queue, after what came before it. */
  inQueue: <T>(step: () => Promise<T>) => Promise<T>;
  /**
   * Waits in the queue until what the steps before changed is written; whether it is in the
   * database now (false while saving fails: it is written with the next save that works).
   */
  savedSoFar: () => Promise<boolean>;
  /** The automatic backup, as every backup is made; undefined for an empty tree. */
  backup: () => Promise<BackupData | undefined>;
  /** The backup before an update, named after this version and pinned. */
  updateBackup: (version: string) => Promise<BackupData | undefined>;
  /** How many backups are stored now. */
  backupCount: () => Promise<number>;
  /** The version running. */
  version: string;
  /** Every entry, those of lists not loaded here included. */
  nodes: () => TreeNode[];
  lists: () => readonly ListInfo[];
  partSizes: () => Promise<PartSize[]>;
  diagnosticsFile: () => DiagnosticsFile;
  /** The next round fails at this place as an unreachable one does. */
  failOnce: (place: SyncTarget | 'server') => void;
  /** Makes a list; the next free archive size is the device's. */
  createList: (id: ListId, name: string) => Promise<void>;
  /** Adds a backup's windows into a list; false when it failed and nothing changed. */
  addInto: (data: BackupData, listId: ListId) => Promise<boolean>;
  /** Deletes a list as the settings do: a pinned backup first. */
  deleteList: (id: ListId) => Promise<void>;
  /** The test list filled here, to take it away again. */
  testList: StoredValue<string | null>;
  log: (kind: string, data?: Record<string, unknown>) => void;
  now: () => number;
}

/**
 * The handler of the developer menu's requests, each checked by `isDevMenuMessage` before
 * (the settings page is outside the background).
 */
export function createDevMenu(
  deps: DevMenuDeps,
): (message: DevMenuMessage) => Promise<SettingsAnswer<unknown>> {
  const { log } = deps;

  /** The stored test list if it is still a list here. */
  async function testListHere(): Promise<ListId | undefined> {
    const stored = await deps.testList.getValue();
    if (!isListId(stored)) return undefined;
    return deps.lists().some((list) => list.id === stored) ? stored : undefined;
  }

  /** A fill is going on: its list is not marked yet, so a second one must not start. */
  let filling = false;

  async function fillBigTree(size: BigTreeSize): Promise<ListId> {
    if (filling) throw new Error(t.devMenu.bigTreeThere);
    filling = true;
    try {
      const id = await deps.inQueue(async () => {
        if (await testListHere()) throw new Error(t.devMenu.bigTreeThere);
        const id = newListId();
        await deps.createList(id, t.devMenu.bigTreeName);
        const added = await deps.addInto(bigTreeBackup(id, size, deps.now()), id);
        if (!added) throw new Error(t.devMenu.bigTreeFailed);
        return id;
      });
      // The work first, the marker last: only a filled list is taken for the test list. A
      // queue step returns before its changes are written, so the marker waits for the save.
      // When saving fails the list is there all the same (written with the next save that
      // works), and "remove" must find it: marked either way.
      const saved = await deps.savedSoFar();
      await deps.testList.setValue(id);
      log('dev-big-tree', { list: id, size, saved });
      return id;
    } finally {
      filling = false;
    }
  }

  async function removeBigTree(): Promise<void> {
    await deps.inQueue(async () => {
      const id = await testListHere();
      if (id) await deps.deleteList(id);
      // Forgotten only once the list is gone (or was already).
      await deps.testList.setValue(null);
      log('dev-big-tree-removed', { list: id ?? null });
    });
  }

  async function backup(kind: 'automatic' | 'update'): Promise<DevBackupDone> {
    const made = kind === 'automatic' ? await deps.backup() : await deps.updateBackup(deps.version);
    log('dev-backup', { kind, stored: made !== undefined });
    return { stored: made !== undefined, count: await deps.backupCount() };
  }

  async function inside(): Promise<InsideView> {
    const lists = deps.lists();
    return deps.inQueue(async () => ({
      lists: countsPerList(deps.nodes(), lists),
      parts: await deps.partSizes(),
      logEntries: deps.diagnosticsFile().entries.length,
    }));
  }

  function handle(message: DevMenuMessage): Promise<SettingsAnswer<unknown>> {
    switch (message.type) {
      case 'dev-inside':
        return answer(inside);
      case 'dev-diagnostics':
        return answer(async () => deps.diagnosticsFile());
      case 'dev-backup':
        return answer(() => backup(message.kind));
      case 'dev-fail-round':
        return answer(async () => {
          // Said in the log, so that a report never takes it for a real problem.
          log('dev-fail-round', { place: message.place });
          deps.failOnce(message.place);
        });
      case 'dev-big-tree':
        return answer(() => fillBigTree(message.size));
      case 'dev-big-tree-remove':
        return answer(removeBigTree);
    }
  }

  return handle;
}
