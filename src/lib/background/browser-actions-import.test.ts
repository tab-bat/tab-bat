/**
 * Importing with "replace": nothing is deleted before everything that can fail on the way
 * in has worked. Through the real actions, queue and lists, against a real database.
 */
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { createBackup, parseBackup } from '../backup';
import { t as i18n } from '../i18n';
import { generateKey, keyFromPassphrase, sealText, toBase64 } from '../sync/format';
import type { ToViewMessage } from '../messages';
import { TreeStore } from '../storage/db';
import type { ListInfo } from '../tree/lists';
import { TreeSync } from '../tree/sync';
import { Tree } from '../tree/tree';
import { MAIN_LIST, ROOT_ID, type TreeNode, type WindowNode, type ListId } from '../tree/types';
import { createBrowserActions } from './browser-actions';
import { Commit } from './commit';
import { newState, type Background } from './context';
import { ListsController, type ListSettings } from './lists-controller';
import { listId } from '../tree/test-tree';

let run = 0;

async function setup(initial: ListInfo[] = [{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }]) {
  run++;
  const store = await TreeStore.open(`browser-actions-import-${run}`);
  const views: ToViewMessage[] = [];
  const state = newState({ moveIntoSaved: 'open-moved', openWarning: 0 });
  let lists: ListInfo[] = initial;
  const settings: ListSettings = {
    lists: () => Promise.resolve(lists),
    editLists: (change) => {
      lists = change(lists);
      return Promise.resolve();
    },
    status: () => Promise.resolve({}),
    editStatus: () => Promise.resolve(),
    defaultList: () => Promise.resolve(MAIN_LIST),
    setDefaultList: () => Promise.resolve(),
    collapsed: () => Promise.resolve([]),
    editCollapsed: () => Promise.resolve(),
    rekeyed: () => Promise.resolve([]),
    editRekeyed: () => Promise.resolve(),
    archiveSize: () => Promise.resolve(50),
    editArrived: () => Promise.resolve(),
    syncStatus: () => Promise.resolve({}),
  };
  const log = () => undefined;
  const commit: Commit = new Commit({
    store: () => state.store,
    sync: () => state.sync,
    broadcast: (message) => views.push(message),
    now: Date.now,
    log,
    backupData: () => listsCtl.backupData(),
    keptPrivate: () => listsCtl.keptPrivateIds(),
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
    endTitles: () => Promise.resolve(),
    lists: listsCtl,
    read: {
      window: () => Promise.resolve(undefined),
      allWindows: () => Promise.resolve([]),
    },
    log,
    notify: (message) => views.push({ type: 'notice', message }),
    broadcast: (message) => views.push(message),
    toTreeWindow: (message) => views.push(message),
    toPanel: () => undefined,
    showTreeWindow: () => Promise.resolve(),
    allRemotes: () => [],
    windowLinks: () => [],
    dropPrivateTexts: () => Promise.resolve(),
    keepSavedAtQuit: () => Promise.resolve(),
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

describe('archived windows in an imported file', () => {
  /** A file with archived windows a1 (oldest) to aN in a list, each with a tab. */
  function fileWithArchive(listId: ListId, count: number, archiveSize?: number) {
    const nodes: TreeNode[] = [{ id: ROOT_ID, type: 'root', parentId: null, children: [] }];
    for (let i = 1; i <= count; i++) {
      nodes[0]!.children.push(`a${i}`);
      nodes.push(
        {
          id: `a${i}`,
          type: 'window',
          parentId: ROOT_ID,
          children: [`a${i}-tab`],
          chromeWindowId: null,
          createdAt: 0,
          listId,
          archivedAt: i,
        },
        {
          id: `a${i}-tab`,
          type: 'tab',
          parentId: `a${i}`,
          children: [],
          chromeTabId: null,
          url: `https://example.com/archived/${i}`,
          title: '',
          pinned: false,
          active: false,
        },
      );
    }
    const file = createBackup(nodes, 1);
    return archiveSize === undefined
      ? file
      : { ...file, lists: [{ id: listId, name: 'Trip', archiveSize }] };
  }

  const windowsByUrl = (t: Awaited<ReturnType<typeof setup>>) =>
    new Map(
      t.state.sync.tree
        .childrenOf(ROOT_ID)
        .map((w) => [
          (t.state.sync.tree.childrenOf(w.id)[0] as { url: string }).url.split('/').at(-1),
          w as WindowNode,
        ]),
    );

  it('more than the archive keeps: the oldest come in as saved windows, and that is said', async () => {
    const t = await setup([{ id: MAIN_LIST, name: 'Main', archiveSize: 2 }]);
    await t.commit.inQueueAsync(() => t.actions.addFromBackup(() => fileWithArchive(MAIN_LIST, 5)));
    const byUrl = windowsByUrl(t);
    expect(byUrl.size).toBe(5);
    expect(['1', '2', '3'].map((i) => byUrl.get(i)!.archivedAt)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(byUrl.get('4')!.archivedAt).toBe(4);
    expect(byUrl.get('5')!.archivedAt).toBe(5);
    expect(
      t.views.some((m) => m.type === 'notice' && m.message.includes('3 archived windows')),
    ).toBe(true);
    // The next closed window turns the archive over by one, no more.
    await t.commit.inQueueAsync(async () => {
      t.state.sync.syncWindow({
        id: 9,
        tabs: [
          { id: 90, windowId: 9, url: 'https://x.test/', title: '', pinned: false, active: true },
        ],
      });
      t.state.sync.windowRemoved(9);
      t.state.sync.finishPendingClosings();
    });
    expect(t.state.sync.tree.root.children).toHaveLength(5);
  });

  it('a list made from the file takes its archive size from the file', async () => {
    const t = await setup();
    await t.commit.inQueueAsync(() =>
      t.actions.addFromBackup(() => fileWithArchive(listId('trip'), 4, 10), 'keep'),
    );
    expect(t.listsCtl.lists.find((l) => l.id === 'trip')?.archiveSize).toBe(10);
    const byUrl = windowsByUrl(t);
    expect([...byUrl.values()].every((w) => w.archivedAt !== undefined)).toBe(true);
  });
});

describe('a backup made before 0.48.12', () => {
  const file = async (seal: (key: CryptoKey, text: string) => Promise<string>) => {
    const { code, key } = await generateKey();
    const content = {
      list: { id: 'diary', name: 'Diary', private: true },
      nodes: [
        {
          id: 'p',
          type: 'window',
          parentId: ROOT_ID,
          children: [],
          chromeWindowId: null,
          createdAt: 0,
        },
      ],
    };
    const backup = {
      ...createBackup(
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
        ] as TreeNode[],
        1,
        [{ id: MAIN_LIST, name: 'Main' }],
      ),
      sealed: [{ listId: listId('diary'), data: await seal(key, JSON.stringify(content)) }],
    };
    // As read from the file.
    return { code, backup: parseBackup(JSON.stringify(backup)) };
  };

  it('a private list sealed in format 1 refuses the whole file with a clear message; nothing changes', async () => {
    const t = await setup();
    await t.commit.inQueue((tree) => {
      tree.insert(
        { id: 'mine', type: 'window', chromeWindowId: null, createdAt: 0, listId: MAIN_LIST },
        ROOT_ID,
      );
    });
    const before = JSON.stringify([...t.state.sync.tree.all()]);
    // Format 1: sealed without a context, as before 0.41.
    const { code, backup } = await file((key, text) => sealText(key, text));
    for (const replace of [false, true]) {
      const done = await t.commit.inQueueAsync(() =>
        t.actions.addFromBackup(() => backup, 'keep', [code], { replace }),
      );
      expect(done).toBe(false);
    }
    expect(JSON.stringify([...t.state.sync.tree.all()])).toBe(before);
    const notices = t.views.flatMap((m) => (m.type === 'notice' ? [m.message] : []));
    expect(notices).toEqual([i18n.background.oldBackup, i18n.background.oldBackup]);
    // The import dialog says the same when it opens the file.
    await expect(t.actions.unsealForImport(backup, [code])).rejects.toThrow(
      i18n.background.oldBackup,
    );
    // With a key that does not fit, it cannot tell: the list stays locked, as ever.
    const other = (await generateKey()).code;
    expect((await t.actions.unsealForImport(backup, [other])).locked).toBe(1);
  });

  it('a copy taken along with a passphrase, sealed in format 1, is refused the same way', async () => {
    const t = await setup();
    const salt = new Uint8Array(16).fill(3);
    const key = await keyFromPassphrase('correct horse', salt, 100_000);
    const content = { list: { id: 'diary', name: 'Diary', private: true }, nodes: [] };
    const backup = parseBackup(
      JSON.stringify({
        ...createBackup([{ id: ROOT_ID, type: 'root', parentId: null, children: [] }], 1, []),
        sealed: [
          {
            listId: 'diary',
            data: await sealText(key, JSON.stringify(content)),
            passphrase: { salt: toBase64(salt), rounds: 100_000 },
          },
        ],
      }),
    );
    // A wrong passphrase first: tried on, the right one then says it is too old.
    await expect(
      t.actions.unsealForImport(backup, ['wrong horse', 'correct horse']),
    ).rejects.toThrow(i18n.background.oldBackup);
    expect((await t.actions.unsealForImport(backup, ['wrong horse'])).locked).toBe(1);
  });

  it('one as 0.48.12 writes it (format 2, bound to the list) restores', async () => {
    const t = await setup();
    const { code, backup } = await file((key, text) => sealText(key, text, 'backup|diary'));
    const done = await t.commit.inQueueAsync(() =>
      t.actions.addFromBackup(() => backup, 'keep', [code]),
    );
    expect(done).toBe(true);
    expect(t.state.sync.tree.root.children).toHaveLength(2);
    expect(t.listsCtl.lists.find((l) => l.id === 'diary')?.private).toBe(true);
  });
});
