/**
 * Importing with "replace": nothing is deleted before everything that can fail on the way
 * in has worked. Through the real actions, queue and lists, against a real database.
 */
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { createBackup } from '../backup';
import type { ToViewMessage } from '../messages';
import { TreeStore } from '../storage/db';
import type { ListInfo } from '../tree/lists';
import { TreeSync } from '../tree/sync';
import { Tree } from '../tree/tree';
import { MAIN_LIST, ROOT_ID } from '../tree/types';
import { createBrowserActions } from './browser-actions';
import { Commit } from './commit';
import { newState, type Background } from './context';
import { ListsController, type ListSettings } from './lists-controller';

let run = 0;

async function setup() {
  run++;
  const store = await TreeStore.open(`browser-actions-import-${run}`);
  const views: ToViewMessage[] = [];
  const state = newState({ moveIntoSaved: 'open-moved', openWarning: 0 });
  let lists: ListInfo[] = [{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }];
  const settings: ListSettings = {
    lists: () => Promise.resolve(lists),
    setLists: (next) => {
      lists = next;
      return Promise.resolve();
    },
    status: () => Promise.resolve({}),
    setStatus: () => Promise.resolve(),
    defaultList: () => Promise.resolve(MAIN_LIST),
    setDefaultList: () => Promise.resolve(),
    collapsed: () => Promise.resolve([]),
    setCollapsed: () => Promise.resolve(),
    rekeyed: () => Promise.resolve([]),
    setRekeyed: () => Promise.resolve(),
    archiveSize: () => Promise.resolve(50),
  };
  const log = () => undefined;
  const commit: Commit = new Commit({
    store: () => state.store,
    sync: () => state.sync,
    broadcast: (message) => views.push(message),
    now: Date.now,
    log,
    backupData: () => listsCtl.backupData(),
    backupsKept: () => 20,
    backupIntervalMs: () => 60 * 60 * 1000,
    onError: (error) => {
      throw error;
    },
  });
  const listsCtl: ListsController = new ListsController({
    commit,
    sync: () => state.sync,
    store: () => state.store,
    settings,
    log,
  });
  const bg: Background = {
    state,
    commit,
    lists: listsCtl,
    read: {
      window: () => Promise.resolve(undefined),
      allWindows: () => Promise.resolve([]),
    },
    log,
    notify: (message) => views.push({ type: 'notice', message }),
    broadcast: (message) => views.push(message),
    toTreeWindow: (message) => views.push(message),
    showTreeWindow: () => Promise.resolve(),
    allRemotes: () => [],
    windowLinks: () => ({}),
  };
  const actions = createBrowserActions(bg);
  state.store = store;
  await listsCtl.load();
  state.sync = new TreeSync(Tree.empty(), listsCtl.treeOptions());
  return { state, commit, listsCtl, actions, views };
}

describe('replace on import', () => {
  it('deletes nothing when choosing the lists for the file fails', async () => {
    const t = await setup();
    await t.commit.inQueue((tree) => {
      tree.insert(
        { id: 'mine', type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST },
        ROOT_ID,
      );
    });
    const file = createBackup(
      [
        { id: ROOT_ID, type: 'root', parentId: null, children: ['other'] },
        {
          id: 'other',
          type: 'window',
          parentId: ROOT_ID,
          children: [],
          chromeWindowId: null,
          createdAt: 0,
          listId: MAIN_LIST,
        },
      ],
      1,
    );
    vi.spyOn(t.listsCtl, 'importTarget').mockRejectedValueOnce(new Error('no key store'));
    await t.commit.inQueueAsync(() =>
      t.actions.addFromBackup(() => file, undefined, [], { replace: true }),
    );
    expect(t.state.sync.tree.get('mine')).toBeDefined();
    expect(t.views.some((m) => m.type === 'notice' && m.message === 'no key store')).toBe(true);
    // Without the failure, the file takes the tree's place.
    await t.commit.inQueueAsync(() =>
      t.actions.addFromBackup(() => file, undefined, [], { replace: true }),
    );
    expect(t.state.sync.tree.get('mine')).toBeUndefined();
    expect(t.state.sync.tree.root.children).toHaveLength(1);
  });

  it('deletes nothing for a broken file', async () => {
    const t = await setup();
    await t.commit.inQueue((tree) => {
      tree.insert(
        { id: 'mine', type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST },
        ROOT_ID,
      );
    });
    await t.commit.inQueueAsync(() =>
      t.actions.addFromBackup(
        () => {
          throw new Error('not a backup');
        },
        undefined,
        [],
        { replace: true },
      ),
    );
    expect(t.state.sync.tree.get('mine')).toBeDefined();
  });
});
