/**
 * The developer menu's requests through the real queue, lists, import, backups and database
 * (see `test-background.ts`), wired as the tracker wires them.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BIG_TREE_SIZES, type DevBackupDone, type InsideView } from '../dev-menu';
import type { DiagnosticsFile } from '../diagnostics';
import { t as i18n } from '../i18n';
import type { DevMenuMessage, SettingsAnswer } from '../messages';
import type { StoredValue } from '../settings';
import { topLevelIn } from '../tree/lists';
import { MAIN_LIST, PRIVATE_LIST } from '../tree/types';
import { createDevMenu, type DevMenuDeps } from './dev-menu';
import { testBackground, type TestBackground } from './test-background';
import { backupBeforeUpdate } from './update-backup';

afterEach(() => vi.restoreAllMocks());

/** A stored value in memory, as `storage.defineItem` gives one. */
function stored<T>(value: T): StoredValue<T> & { value: T } {
  const item = {
    value,
    getValue: () => Promise.resolve(item.value),
    setValue: (next: T) => {
      item.value = next;
      return Promise.resolve();
    },
  };
  return item;
}

/** The menu as the tracker wires it, on a test background; `change` swaps a dependency. */
function menuOf(t: TestBackground, change: Partial<DevMenuDeps> = {}) {
  const testList = stored<string | null>(null);
  const failOnce = vi.fn<DevMenuDeps['failOnce']>();
  const deps: DevMenuDeps = {
    inQueue: (step) => t.commit.inQueueAsync(step),
    savedSoFar: async () => (await t.commit.inQueueSaved(() => undefined)).saved,
    backup: () => t.commit.inQueueAsync(() => t.commit.backup()),
    updateBackup: backupBeforeUpdate(t.commit),
    backupCount: async () => (await t.store.listBackups()).length,
    version: '1.1.0',
    nodes: () => t.lists.nodesWithParked(),
    lists: () => t.lists.lists,
    partSizes: () => t.store.partSizes(),
    diagnosticsFile: () => t.diagnostics(),
    failOnce,
    createList: (id, name) => t.lists.applyEdit({ kind: 'create', id, name, archiveSize: 50 }),
    addInto: (data, id) => t.actions.addFromBackup(() => data, id),
    deleteList: (id) => t.lists.deleteList(id),
    testList,
    log: t.log,
    now: () => 1000,
    ...change,
  };
  const handle = createDevMenu(deps);
  /** A request, and its value; a refusal throws its message. */
  const ask = async <T>(message: DevMenuMessage): Promise<T> => {
    const reply: SettingsAnswer<unknown> = await handle(message);
    await t.settle();
    if (!reply.ok) throw new Error(reply.error);
    return reply.value as T;
  };
  return { ask, testList, failOnce };
}

/** A normal window with a tab, so that the tree is not empty. */
async function withWindow(t: TestBackground) {
  t.browserModel.open(1, false);
  const tab = t.browserModel.addTab(1, 10, 'https://example.com/a');
  t.events.windowCreated({ id: 1, incognito: false });
  t.events.tabCreated(tab);
  await t.settle();
}

describe('the developer menu in the background', () => {
  it('fills a test list with saved windows and tabs, and removes it again after a backup', async () => {
    const t = await testBackground();
    await withWindow(t);
    const { ask, testList } = menuOf(t);
    const id = await ask<string>({ type: 'dev-big-tree', size: 'small' });
    const list = t.lists.lists.find((candidate) => candidate.id === id);
    expect(list?.name).toBe(i18n.devMenu.bigTreeName);
    expect(testList.value).toBe(id);
    const windows = topLevelIn(t.state.sync.tree.map, list!.id);
    expect(windows).toHaveLength(BIG_TREE_SIZES.small.windows);
    expect(windows.every((w) => !t.state.sync.tree.hasOpen(w))).toBe(true);
    // Stored, not only in memory.
    const saved = await t.store.loadNodes();
    expect(saved.filter((node) => node.listId === id)).toHaveLength(BIG_TREE_SIZES.small.windows);

    // A second one only after the first is gone.
    await expect(ask({ type: 'dev-big-tree', size: 'small' })).rejects.toThrow(
      i18n.devMenu.bigTreeThere,
    );

    const pinned = async () =>
      (await t.store.listBackups()).filter((b) => b.pinnedUntil !== undefined).length;
    const pinnedBefore = await pinned();
    await ask({ type: 'dev-big-tree-remove' });
    expect(t.lists.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    expect(topLevelIn(t.state.sync.tree.map, list!.id)).toEqual([]);
    expect(testList.value).toBeNull();
    // Deleted as any list is: a pinned backup first, which still holds the test list.
    expect(await pinned()).toBe(pinnedBefore + 1);
    // The window that was there stays.
    expect(topLevelIn(t.state.sync.tree.map, MAIN_LIST)).toHaveLength(1);
  });

  it('marks the test list only once its entries are in the database, and forgets it once they are gone', async () => {
    const t = await testBackground();
    const { ask, testList } = menuOf(t);
    // What the database holds of the list at the moment the marker is stored.
    let storedThen = -1;
    const setValue = testList.setValue;
    testList.setValue = async (next) => {
      const listId = next ?? testList.value;
      storedThen = (await t.store.loadNodes()).filter((node) => node.listId === listId).length;
      await setValue(next);
    };
    const id = await ask<string>({ type: 'dev-big-tree', size: 'small' });
    expect(testList.value).toBe(id);
    expect(storedThen).toBe(BIG_TREE_SIZES.small.windows);
    // And forgotten only once the list is gone from the database too.
    await ask({ type: 'dev-big-tree-remove' });
    expect(testList.value).toBeNull();
    expect(storedThen).toBe(0);
  });

  it('starts no second fill while one is going on', async () => {
    const t = await testBackground();
    const { ask } = menuOf(t);
    const first = ask<string>({ type: 'dev-big-tree', size: 'small' });
    await expect(ask({ type: 'dev-big-tree', size: 'small' })).rejects.toThrow(
      i18n.devMenu.bigTreeThere,
    );
    await first;
    expect(t.lists.lists.filter((list) => list.name === i18n.devMenu.bigTreeName)).toHaveLength(1);
  });

  it('a fill that fails leaves no test list marked; removing without one only forgets it', async () => {
    const t = await testBackground();
    const failing = menuOf(t, { addInto: () => Promise.resolve(false) });
    await expect(failing.ask({ type: 'dev-big-tree', size: 'small' })).rejects.toThrow(
      i18n.devMenu.bigTreeFailed,
    );
    expect(failing.testList.value).toBeNull();

    // A test list deleted meanwhile in the settings, or a stored id that is no list id.
    const deleteList = vi.fn<DevMenuDeps['deleteList']>();
    for (const value of ['gone-list', '../x']) {
      const { ask, testList } = menuOf(t, { deleteList });
      testList.value = value;
      await ask({ type: 'dev-big-tree-remove' });
      expect(testList.value).toBeNull();
    }
    expect(deleteList).not.toHaveBeenCalled();
  });

  it('makes the automatic backup and the one before an update, named and pinned', async () => {
    const t = await testBackground();
    const { ask } = menuOf(t);
    // An empty tree: nothing to keep.
    expect(await ask<DevBackupDone>({ type: 'dev-backup', kind: 'automatic' })).toEqual({
      stored: false,
      count: 0,
    });
    await withWindow(t);
    const before = (await t.store.listBackups()).length;
    expect(await ask<DevBackupDone>({ type: 'dev-backup', kind: 'automatic' })).toEqual({
      stored: true,
      count: before + 1,
    });
    const update = await ask<DevBackupDone>({ type: 'dev-backup', kind: 'update' });
    expect(update).toEqual({ stored: true, count: before + 2 });
    const named = (await t.store.listBackups()).filter((b) => b.beforeUpdate !== undefined);
    expect(named.map((b) => b.beforeUpdate)).toEqual(['1.1.0']);
    expect(named[0]!.pinnedUntil).toBeDefined();
  });

  it('looks inside: the counts per list without the private windows, the parts, the log', async () => {
    const t = await testBackground();
    await withWindow(t);
    t.browserModel.open(2, true);
    t.events.windowCreated({ id: 2, incognito: true });
    const secret = t.browserModel.addTab(2, 20, 'https://secret.example/');
    t.events.tabCreated(secret);
    await t.settle();
    expect(topLevelIn(t.state.sync.tree.map, PRIVATE_LIST)).toHaveLength(1);
    const { ask } = menuOf(t);
    const inside = await ask<InsideView>({ type: 'dev-inside' });
    expect(inside.lists).toEqual([{ listId: MAIN_LIST, windows: 1, tabs: 1, entries: 2 }]);
    expect(inside.parts.map((part) => part.part)).toEqual([
      'backupInfo',
      'backups',
      'beforeUpgrade',
      'marks',
      'nodes',
      'parked',
    ]);
    const nodes = inside.parts.find((part) => part.part === 'nodes')!;
    expect(nodes.records).toBeGreaterThanOrEqual(3);
    expect(nodes.bytes).toBeGreaterThan(0);
    expect(inside.logEntries).toBe(t.diagnostics().entries.length);
    expect(JSON.stringify(inside)).not.toContain('secret');

    const file = await ask<DiagnosticsFile>({ type: 'dev-diagnostics' });
    expect(file.format).toBe('tab-bat-diagnostics');
    expect(JSON.stringify(file)).not.toContain('secret');
  });

  it('makes a storage location fail once, and says so in the log', async () => {
    const t = await testBackground();
    const { ask, failOnce } = menuOf(t);
    await ask({ type: 'dev-fail-round', place: 'webdav' });
    expect(failOnce).toHaveBeenCalledWith('webdav');
    expect(t.logged).toContainEqual({ kind: 'dev-fail-round', data: { place: 'webdav' } });
  });
});
