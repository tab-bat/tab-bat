import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FileLog, MemoryStore } from '../lists/event-log';
import { recordStore } from '../lists/record-store';
import { openedWith } from '../test/opened-with';
import { newListRecord } from '../lists/replica';
import type { ToViewMessage } from '../messages';
import { applyEvents, Clock, diffEvents, type RoomEvent } from '../shared/crdt';
import {
  backupCleanupsSetting,
  collapsedListsSetting,
  defaultPrivateListSetting,
  hiddenListsSetting,
  listDeletionAsksSetting,
  listsRekeyedSetting,
  listsRekeyWaitingSetting,
  lockedListsSetting,
  syncSetting,
  type ListStatus,
} from '../settings';
import { TreeStore } from '../storage/db';
import { codeFromBytes, exportRaw, generateKey, openText, sealText } from '../sync/format';
import { keyStore } from '../sync/keystore';
import type { ListInfo } from '../tree/lists';
import { TreeSync } from '../tree/sync';
import { Tree } from '../tree/tree';
import {
  isListId,
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
  type WindowNode,
} from '../tree/types';
import { BACKUP_FORMAT, BACKUP_VERSION } from '../backup';
import { storedCleanups } from './backup-cleanup';
import { afterRun } from '../lists/backup-cleanups';
import { Commit } from './commit';
import { createListSync, type ListPlace, type ListSync } from './list-sync';
import {
  listSettings,
  ListsController,
  type ListsDeps,
  withId,
  withoutId,
  type ListSettings,
} from './lists-controller';
import { listId, deviceId, placeId } from '../tree/test-tree';

const SECRET = listId('list-secret');
let run = 0;

/** A window in a list, open (with a browser window) or saved, with one tab. */
function addWindow(tree: Tree, id: string, listId: ListId, open: number | null) {
  tree.insert(
    { id, type: 'window', chromeWindowId: open, createdAt: 0, listId, name: id },
    ROOT_ID,
  );
  tree.insert(
    {
      id: `${id}-tab`,
      type: 'tab',
      chromeTabId: open === null ? null : open * 10,
      url: `https://example.com/${id}`,
      title: `Tab of ${id}`,
      pinned: false,
      active: true,
    },
    id,
  );
}

/**
 * The lists controller around a real tree, queue and database, with the settings in memory.
 * Writing a setting tells the controller a moment later, as the browser's storage does.
 */
async function setup(lists: ListInfo[], extra: Partial<ListsDeps> = {}) {
  run++;
  const namespace = `lists-${run}`;
  const store = await TreeStore.open(`lists-controller-${run}`);
  const values = {
    lists,
    status: {} as Record<ListId, ListStatus>,
    defaultList: MAIN_LIST as ListId,
    collapsed: [] as ListId[],
    rekeyed: [] as ListId[],
    /** Lists that arrived later, for the quiet note. */
    arrived: [] as ListId[],
    /** The sync's state as stored; set up before by default (it has read the places). */
    syncStatus: { lastFetch: 1 } as unknown,
    /** On: the next write of the arrived lists fails. */
    failArrived: false,
    /** Off: the storage does not report written lists (or only much later). */
    reportLists: true,
    /** On: the next write of the lists fails. */
    failLists: false,
  };
  const later = (step: () => void) => void Promise.resolve().then(step);
  const settings: ListSettings = {
    lists: () => Promise.resolve(values.lists),
    editLists: (change) => {
      if (values.failLists) {
        values.failLists = false;
        return Promise.reject(new Error('quota'));
      }
      const next = change(values.lists);
      // As the storage: a value given back unchanged is not written, and not reported.
      if (next === values.lists) return Promise.resolve();
      values.lists = next;
      if (values.reportLists) later(() => ctl.listsChanged(next));
      return Promise.resolve();
    },
    status: () => Promise.resolve(values.status),
    editStatus: (change) => {
      const next = change(values.status);
      if (next === values.status) return Promise.resolve();
      values.status = next;
      later(() => ctl.statusChanged(next));
      return Promise.resolve();
    },
    defaultList: () => Promise.resolve(values.defaultList),
    setDefaultList: (id) => {
      values.defaultList = id;
      later(() => (ctl.defaultList = id));
      return Promise.resolve();
    },
    collapsed: () => Promise.resolve(values.collapsed),
    editCollapsed: (change) => {
      values.collapsed = change(values.collapsed);
      return Promise.resolve();
    },
    rekeyed: () => Promise.resolve(values.rekeyed),
    editRekeyed: (change) => {
      values.rekeyed = change(values.rekeyed);
      return Promise.resolve();
    },
    archiveSize: () => Promise.resolve(50),
    editArrived: (change) => {
      if (values.failArrived) {
        values.failArrived = false;
        return Promise.reject(new Error('quota'));
      }
      values.arrived = change(values.arrived);
      return Promise.resolve();
    },
    syncStatus: () => Promise.resolve(values.syncStatus),
  };
  const messages: ToViewMessage[] = [];
  /** What the queue logged (the kinds). */
  const logged: string[] = [];
  const closed: number[] = [];
  const keys = keyStore(namespace);
  // A private list has its key here, as it has after making or joining it: without it, no
  // backup could hold it, and nothing that deletes would go ahead.
  for (const list of lists) {
    if (list.private) await keys.saveListKey(list.id, (await generateKey()).key);
  }
  const records = recordStore(namespace);
  // eslint-disable-next-line prefer-const
  let sync: TreeSync;
  const commit: Commit = new Commit({
    store: () => store,
    sync: () => sync,
    broadcast: (message) => messages.push(message),
    now: () => 1_000_000,
    log: (kind) => logged.push(kind),
    backupData: () => ctl.backupData(),
    keptPrivate: () => ctl.keptPrivateIds(),
    backupsKept: () => 20,
    backupIntervalMs: () => 60 * 60 * 1000,
    onError: (error) => {
      throw error;
    },
  });
  const ctl: ListsController = new ListsController({
    commit,
    sync: () => sync,
    store: () => store,
    settings,
    keys,
    records,
    log: () => undefined,
    closeWindow: (windowId) => {
      closed.push(windowId);
      return Promise.resolve();
    },
    // There, with nothing open that is not saved.
    readWindow: (id) => Promise.resolve({ id, tabs: [] }),
    ...extra,
  });
  await ctl.load();
  sync = new TreeSync(Tree.empty(), ctl.treeOptions());
  const stored = async () => new Map((await store.loadNodes()).map((n) => [n.id, n]));
  /** Runs a step in the queue and waits until everything it set off is done. */
  const step = async <T>(work: () => Promise<T>) => {
    const result = await commit.inQueueAsync(work);
    await settle();
    return result;
  };
  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await commit.settled();
    }
  };
  return {
    settings,
    ctl,
    commit,
    sync: () => sync,
    store,
    stored,
    values,
    closed,
    messages,
    logged,
    keys,
    records,
    step,
    settle,
    namespace,
  };
}

const listOfNode = (sync: TreeSync, id: string): ListId | undefined => {
  let node: TreeNode | undefined = sync.tree.get(id);
  while (node && node.parentId !== ROOT_ID) node = sync.tree.get(node.parentId ?? '');
  return node?.listId;
};

describe('lists controller: private windows never into a normal list', () => {
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: SECRET, name: 'Secret', private: true, openPrivately: true, archiveSize: 50 },
  ];

  it('unloading a private list closes its open windows, saved with it, not into the default list', async () => {
    const t = await setup(lists);
    await t.step(async () => {
      addWindow(t.sync().tree, 'open', SECRET, 5);
      addWindow(t.sync().tree, 'mine', MAIN_LIST, 6);
    });
    t.values.status = { [SECRET]: 'unloaded' };
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    expect(t.closed).toEqual([5]);
    // Out of the tree, into the parked list, saved.
    expect(t.sync().tree.get('open')).toBeUndefined();
    const parked = await t.store.loadParked();
    expect(parked.map((p) => p.listId)).toEqual([SECRET]);
    expect(parked[0]!.nodes.find((n) => n.id === 'open')).toMatchObject({ chromeWindowId: null });
    // The normal list has nothing of it.
    const nodes = await t.stored();
    expect(nodes.has('open')).toBe(false);
    expect(nodes.get(ROOT_ID)!.children).toEqual(['mine']);
  });

  it('unloading a normal list moves its open windows to the default list', async () => {
    const t = await setup([...lists, { id: listId('work'), name: 'Work', archiveSize: 50 }]);
    await t.step(async () => addWindow(t.sync().tree, 'work-open', listId('work'), 7));
    t.ctl.statusChanged({ [listId('work')]: 'unloaded' });
    await t.settle();
    expect(t.closed).toEqual([]);
    expect(listOfNode(t.sync(), 'work-open')).toBe(MAIN_LIST);
  });

  it('deleting a private list puts its open private windows into the private windows, stored nowhere', async () => {
    const t = await setup(lists, { isPrivateWindow: (id) => id === 5 });
    await t.step(async () => {
      addWindow(t.sync().tree, 'open', SECRET, 5);
      addWindow(t.sync().tree, 'saved', SECRET, null);
      addWindow(t.sync().tree, 'mine', MAIN_LIST, 6);
    });
    expect((await t.stored()).has('open')).toBe(true);
    await t.step(() => t.ctl.deleteList(SECRET));
    expect(listOfNode(t.sync(), 'open')).toBe(PRIVATE_LIST);
    expect(t.sync().tree.get('saved')).toBeUndefined();
    const nodes = await t.stored();
    expect(nodes.has('open')).toBe(false);
    expect(nodes.get(ROOT_ID)!.children).toEqual(['mine']);
    expect(nodes.has('saved')).toBe(false);
    expect([...nodes.values()].some((n) => n.listId === SECRET)).toBe(false);
    expect(t.values.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    expect(t.closed).toEqual([]);
  });

  // Only the browser session's memory says that a window belonged to the list: after an update
  // or a browser start it would be a new window, and go into a normal list.
  it.each(['deleted', 'left'])(
    'the normal windows of a private list close once it is %s, also nested ones',
    async (how) => {
      const vault: ListInfo = {
        id: listId('vault'),
        name: 'Vault',
        private: true,
        archiveSize: 50,
      };
      const closedWith: { lists: ListId[]; parked: number }[] = [];
      const closed: number[] = [];
      const t = await setup([lists[0]!, vault], {
        isPrivateWindow: (id) => id === 9,
        closeWindow: async (windowId) => {
          closed.push(windowId);
          closedWith.push({
            lists: t.values.lists.map((l) => l.id),
            parked: (await t.store.loadParked()).length,
          });
        },
      });
      await t.step(async () => {
        const { tree } = t.sync();
        addWindow(tree, 'normal', vault.id, 5);
        addWindow(tree, 'nested', vault.id, 7);
        tree.move('nested', 'normal', 0);
        addWindow(tree, 'incognito', vault.id, 9);
        addWindow(tree, 'saved', vault.id, null);
        addWindow(tree, 'mine', MAIN_LIST, 6);
      });
      await t.step(() => (how === 'left' ? t.ctl.leaveList(vault.id) : t.ctl.deleteList(vault.id)));
      expect(closed.sort()).toEqual([5, 7]);
      // Only after everything is written: with the last window the browser may quit.
      expect(closedWith[0]).toEqual({ lists: [MAIN_LIST], parked: 0 });
      // One that does not close (its page asks first) is never in a normal list.
      expect(listOfNode(t.sync(), 'normal')).toBe(PRIVATE_LIST);
      expect([...(await t.stored()).keys()].sort()).toEqual(['mine', 'mine-tab', ROOT_ID].sort());
    },
  );

  it('a deletion that fails closes no window', async () => {
    const vault: ListInfo = { id: listId('vault'), name: 'Vault', private: true, archiveSize: 50 };
    const t = await setup([lists[0]!, vault]);
    await t.step(async () => addWindow(t.sync().tree, 'open', vault.id, 5));
    vi.spyOn(t.store, 'saveWithParked').mockRejectedValueOnce(new Error('blocked'));
    await expect(t.step(() => t.ctl.deleteList(vault.id))).rejects.toThrow('blocked');
    expect(t.closed).toEqual([]);
    expect(listOfNode(t.sync(), 'open')).toBe(vault.id);
  });

  it('deleted elsewhere, a private list with a normal window open here is kept: the user is asked', async () => {
    const vault: ListInfo = { id: listId('vault'), name: 'Vault', private: true, archiveSize: 50 };
    const t = await setup([lists[0]!, vault]);
    await t.step(async () => addWindow(t.sync().tree, 'open', vault.id, 5));
    const elsewhere = () => t.step(() => t.ctl.deleteList(vault.id, { replaceLast: true }));
    await expect(elsewhere()).rejects.toThrow('list-in-use');
    expect(t.closed).toEqual([]);
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST, vault.id]);
  });

  // Found while splitting the tracker: the window left the database, but its tab (unchanged by
  // the move) stayed there, without its parent, and after a browser start `heal` put it back
  // into a normal list. Descendants of a node that goes private leave the database too.
  it('deleting a private list leaves no tab of its open windows in the database', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'open', SECRET, 5));
    await t.step(() => t.ctl.deleteList(SECRET));
    expect((await t.stored()).has('open-tab')).toBe(false);
  });

  it('deleting a normal list moves its open windows to the default list and drops the rest', async () => {
    const t = await setup([...lists, { id: listId('work'), name: 'Work', archiveSize: 50 }]);
    await t.step(async () => {
      addWindow(t.sync().tree, 'work-open', listId('work'), 7);
      addWindow(t.sync().tree, 'work-saved', listId('work'), null);
    });
    await t.step(() => t.ctl.deleteList(listId('work')));
    expect(listOfNode(t.sync(), 'work-open')).toBe(MAIN_LIST);
    expect(t.sync().tree.get('work-saved')).toBeUndefined();
    // A backup first, kept: no data loss without a way back.
    const [backup] = await t.store.listBackups();
    expect(backup).toBeDefined();
    expect(JSON.stringify(await t.store.getBackup(backup!.id))).toContain('work-saved');
  });

  it('deleting or unloading a normal list puts its open windows into the default list, also a private one', async () => {
    const vault: ListInfo = { id: listId('vault'), name: 'Vault', private: true, archiveSize: 50 };
    const work = (id: ListId): ListInfo => ({ id, name: id, archiveSize: 50 });
    const t = await setup([...lists, vault, work(listId('work')), work(listId('play'))]);
    t.ctl.defaultList = listId('vault');
    await t.step(async () => {
      addWindow(t.sync().tree, 'work-open', listId('work'), 6);
      addWindow(t.sync().tree, 'play-open', listId('play'), 7);
    });
    await t.step(() => t.ctl.deleteList(listId('work')));
    expect(listOfNode(t.sync(), 'work-open')).toBe('vault');
    await t.step(() => t.ctl.setStatus(listId('play'), 'unloaded'));
    await t.step(() => t.ctl.applyListStatus());
    expect(listOfNode(t.sync(), 'play-open')).toBe('vault');
    expect((await t.stored()).get('play-open')?.listId).toBe('vault');
    expect(t.logged).not.toContain('crossing-refused');
  });

  it('taking the open windows into a new list leaves private windows and private lists', async () => {
    const t = await setup([...lists, { id: listId('new'), name: 'New', archiveSize: 50 }]);
    await t.step(async () => {
      addWindow(t.sync().tree, 'incognito', PRIVATE_LIST, 4);
      addWindow(t.sync().tree, 'secret-open', SECRET, 5);
      addWindow(t.sync().tree, 'mine', MAIN_LIST, 6);
    });
    await t.step(async () => t.ctl.takeOpen(listId('new')));
    expect(listOfNode(t.sync(), 'mine')).toBe('new');
    expect(listOfNode(t.sync(), 'incognito')).toBe(PRIVATE_LIST);
    expect(listOfNode(t.sync(), 'secret-open')).toBe(SECRET);
    expect((await t.stored()).has('incognito')).toBe(false);
  });

  it('taking the open windows into a private list leaves another private list and the private windows', async () => {
    const diary = {
      id: listId('diary'),
      name: 'Diary',
      private: true,
      openPrivately: true,
      archiveSize: 50,
    };
    const vault = { id: listId('vault'), name: 'Vault', private: true, archiveSize: 50 };
    const other = { id: listId('other'), name: 'Other', private: true, archiveSize: 50 };
    const t = await setup([...lists, diary, vault, other]);
    await t.step(async () => {
      addWindow(t.sync().tree, 'incognito', PRIVATE_LIST, 4);
      addWindow(t.sync().tree, 'secret-open', SECRET, 5);
      addWindow(t.sync().tree, 'other-open', listId('other'), 7);
      addWindow(t.sync().tree, 'mine', MAIN_LIST, 6);
    });
    // Into a list that opens privately: the private windows and another such list stay.
    await t.step(async () => t.ctl.takeOpen(listId('diary')));
    expect(listOfNode(t.sync(), 'incognito')).toBe(PRIVATE_LIST);
    expect(listOfNode(t.sync(), 'secret-open')).toBe(SECRET);
    // Into a private list with normal windows: another private list stays, a normal one comes.
    await t.step(async () => t.ctl.takeOpen(listId('vault')));
    expect(listOfNode(t.sync(), 'other-open')).toBe('other');
    expect(listOfNode(t.sync(), 'mine')).toBe('vault');
  });

  it('a deletion that fails leaves the list as it was, entries included', async () => {
    const t = await setup(lists);
    await t.step(async () => {
      addWindow(t.sync().tree, 'open', SECRET, 5);
      addWindow(t.sync().tree, 'saved', SECRET, null);
    });
    vi.spyOn(t.store, 'addBackup').mockRejectedValueOnce(new Error('quota'));
    await expect(t.step(() => t.ctl.deleteList(SECRET))).rejects.toThrow('quota');
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST, SECRET]);
    expect(listOfNode(t.sync(), 'open')).toBe(SECRET);
    expect(listOfNode(t.sync(), 'saved')).toBe(SECRET);
  });

  it('a parked list whose deletion failed is still taken out of the database when tried again', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'saved', SECRET, null));
    t.values.status = { [SECRET]: 'unloaded' };
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    expect((await t.store.loadParked()).map((p) => p.listId)).toEqual([SECRET]);
    vi.spyOn(t.store, 'saveWithParked').mockRejectedValueOnce(new Error('blocked'));
    await expect(t.step(() => t.ctl.deleteList(SECRET))).rejects.toThrow('blocked');
    await t.step(() => t.ctl.deleteList(SECRET));
    expect(await t.store.loadParked()).toEqual([]);
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
  });

  it('the last list is never deleted', async () => {
    const t = await setup([{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }]);
    await expect(t.ctl.deleteList(MAIN_LIST)).rejects.toThrow();
  });

  it('deleted elsewhere, the last list here: a new, empty list takes its place', async () => {
    const t = await setup([{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }]);
    await t.step(async () => {
      addWindow(t.sync().tree, 'open', MAIN_LIST, 5);
      addWindow(t.sync().tree, 'saved', MAIN_LIST, null);
    });
    await t.step(() => t.ctl.deleteList(MAIN_LIST, { replaceLast: true }));
    expect(t.ctl.lists).toHaveLength(1);
    const fresh = t.ctl.lists[0]!;
    expect(fresh.id).not.toBe(MAIN_LIST);
    expect(fresh.name).toBe('');
    // The open window stays open, in the new list; the saved one goes (the backup has it).
    expect(listOfNode(t.sync(), 'open')).toBe(fresh.id);
    expect(t.sync().tree.get('saved')).toBeUndefined();
  });

  it('a deleted list is gone from the lists at once, before the storage reports it', async () => {
    const t = await setup(lists);
    t.values.reportLists = false;
    await t.step(() => t.ctl.deleteList(SECRET));
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
  });
});

describe('lists controller: the lists written only by the background', () => {
  const two: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50, updatedAt: 1 },
    { id: listId('other'), name: 'Other', archiveSize: 50, updatedAt: 1 },
  ];

  it('an edit from the settings page keeps a list that arrived after the page read the lists', async () => {
    const t = await setup(two);
    // A list arrives from elsewhere; the page still shows only the two before.
    const arrived: ListInfo = { id: listId('arrived'), name: 'From elsewhere', updatedAt: 5 };
    await t.ctl.editLists((now) => [...now, arrived]);
    await t.settle();
    const reply = await t.ctl.handleMessage({
      type: 'lists-edit',
      edit: { kind: 'rename', listId: listId('other'), name: 'Renamed' },
    });
    expect(reply.ok).toBe(true);
    await t.settle();
    expect(t.values.lists.map((l) => [l.id, l.name])).toEqual([
      [MAIN_LIST, 'Main'],
      ['other', 'Renamed'],
      ['arrived', 'From elsewhere'],
    ]);
  });

  it('"keep (for all devices)" is newer than the deletion, also from a clock that is ahead', async () => {
    const t = await setup(two);
    const deletedAt = Date.now() + 24 * 60 * 60 * 1000;
    await listDeletionAsksSetting.setValue([{ listId: listId('other'), deletedAt }]);
    const reply = await t.ctl.handleMessage({
      type: 'lists-keep-deleted',
      listId: listId('other'),
    });
    expect(reply.ok).toBe(true);
    const kept = t.ctl.lists.find((l) => l.id === 'other')!;
    expect(kept.updatedAt).toBeGreaterThan(deletedAt);
    expect(await listDeletionAsksSetting.getValue()).toEqual([]);
  });

  it('a deletion ask decided while the round ran is not asked again by it', async () => {
    const t = await setup(two);
    const deletedAt = 5;
    const ask = { listId: listId('other'), deletedAt };
    await listDeletionAsksSetting.setValue([ask]);
    // The round found the ask; meanwhile the user keeps the list for all devices.
    await t.ctl.handleMessage({ type: 'lists-keep-deleted', listId: listId('other') });
    expect(await t.ctl.takeDeletionAsks([ask])).toEqual([]);
    expect(await listDeletionAsksSetting.getValue()).toEqual([]);
    // A list deleted elsewhere that is new: stored and given back to tell the user.
    const fresh = { listId: MAIN_LIST, deletedAt: 1 };
    expect(await t.ctl.takeDeletionAsks([ask, fresh])).toEqual([fresh]);
    expect(await t.ctl.takeDeletionAsks([fresh])).toEqual([]);
    expect(await listDeletionAsksSetting.getValue()).toEqual([fresh]);
    await listDeletionAsksSetting.setValue([]);
  });

  it('a list given another id keeps its status under the new one', async () => {
    const t = await setup(two);
    t.values.status = { [listId('other')]: 'passive' };
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    await t.step(() => t.ctl.renameList(listId('other'), listId('fresh'), 'Device'));
    await t.settle();
    expect(t.values.status).toEqual({ fresh: 'passive' });
    expect(t.values.lists.map((l) => l.id)).toEqual([MAIN_LIST, 'fresh']);
  });
});

describe('lists controller: changes made on the lists as they are, not as read before an await', () => {
  const two: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50, updatedAt: 1 },
    { id: listId('other'), name: 'Other', archiveSize: 50, updatedAt: 1 },
  ];
  const arrived: ListInfo = {
    id: listId('arrived'),
    name: 'From elsewhere',
    archiveSize: 50,
    updatedAt: 5,
  };

  /** Runs `meanwhile` once, while the next backup is taken, then takes it. */
  function duringBackup(t: Awaited<ReturnType<typeof setup>>, meanwhile: () => Promise<void>) {
    const backup = t.commit.backup.bind(t.commit);
    vi.spyOn(t.commit, 'backup').mockImplementationOnce(async (options) => {
      await meanwhile();
      return backup(options);
    });
  }

  it('a list that arrives while a deletion takes its backup stays', async () => {
    const t = await setup(two);
    duringBackup(t, () => t.ctl.editLists((now) => [...now, arrived]));
    await t.step(() => t.ctl.deleteList(listId('other')));
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST, 'arrived']);
    expect(t.values.lists.map((l) => l.id)).toEqual([MAIN_LIST, 'arrived']);
  });

  it('the last list deleted while another arrives: no empty list in its place', async () => {
    const t = await setup([two[0]!]);
    duringBackup(t, () => t.ctl.editLists((now) => [...now, arrived]));
    await t.step(() => t.ctl.deleteList(MAIN_LIST, { replaceLast: true }));
    expect(t.values.lists.map((l) => l.id)).toEqual(['arrived']);
  });

  it('a list renamed while it is made private keeps its new name', async () => {
    const t = await setup(two);
    const save = t.keys.saveListKey.bind(t.keys);
    vi.spyOn(t.keys, 'saveListKey').mockImplementationOnce(async (id, key) => {
      await t.ctl.editLists((now) =>
        now.map((l) => (l.id === 'other' ? { ...l, name: 'Renamed', updatedAt: 2 } : l)),
      );
      return save(id, key);
    });
    await t.step(() => t.ctl.makePrivate(listId('other'), true));
    expect(t.values.lists.find((l) => l.id === 'other')).toMatchObject({
      name: 'Renamed',
      private: true,
    });
  });

  it('a list that arrives while a smaller archive from the settings page takes its backup stays', async () => {
    const t = await setup(two);
    duringBackup(t, () => t.ctl.editLists((now) => [...now, arrived]));
    const reply = await t.ctl.handleMessage({
      type: 'lists-edit',
      edit: { kind: 'archive', listId: listId('other'), size: 10 },
    });
    expect(reply.ok).toBe(true);
    await t.settle();
    expect(t.values.lists.map((l) => [l.id, l.archiveSize])).toEqual([
      [MAIN_LIST, 50],
      ['other', 10],
      ['arrived', 50],
    ]);
  });
});

describe('lists controller: the lists as the storage reports them', () => {
  const two: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50, updatedAt: 1 },
    { id: listId('other'), name: 'Other', archiveSize: 50, updatedAt: 1 },
  ];
  const rename = (name: string) => (now: ListInfo[]) =>
    now.map((l) => (l.id === 'other' ? { ...l, name, updatedAt: 2 } : l));

  it('a report of an older value written here does not bring it back over a newer one', async () => {
    const t = await setup(two);
    t.values.reportLists = false;
    await t.ctl.editLists(rename('First'));
    const first = structuredClone(t.values.lists);
    await t.ctl.editLists(rename('Second'));
    const second = structuredClone(t.values.lists);
    // The storage reports both, late: the first one must not count as now.
    t.ctl.listsChanged(first);
    expect(t.ctl.lists.find((l) => l.id === 'other')?.name).toBe('Second');
    t.ctl.listsChanged(second);
    expect(t.ctl.lists.find((l) => l.id === 'other')?.name).toBe('Second');
  });

  it('a value written elsewhere is taken, also one like an older value written here', async () => {
    const t = await setup(two);
    t.values.reportLists = false;
    await t.ctl.editLists(rename('First'));
    const first = structuredClone(t.values.lists);
    t.ctl.listsChanged(first);
    // The settings page or another tool writes something else.
    const outside = rename('Outside')(t.values.lists);
    t.ctl.listsChanged(outside);
    expect(t.ctl.lists.find((l) => l.id === 'other')?.name).toBe('Outside');
    // ... and later the first name again: its own write was reported long ago.
    t.ctl.listsChanged(first);
    expect(t.ctl.lists.find((l) => l.id === 'other')?.name).toBe('First');
  });
});

describe('lists controller: undo after leaving a private list', () => {
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: SECRET, name: 'Secret', private: true, archiveSize: 50 },
  ];

  it('a leave whose deletion fails keeps the key: the list still syncs and is backed up', async () => {
    const t = await setup(lists);
    const key = (await generateKey()).key;
    await t.keys.saveListKey(SECRET, key);
    await t.step(async () => addWindow(t.sync().tree, 'saved', SECRET, null));
    // The backup before leaving is stored; the one of the deletion fails.
    const backup = t.commit.backup.bind(t.commit);
    vi.spyOn(t.commit, 'backup')
      .mockImplementationOnce((options) => backup(options))
      .mockRejectedValueOnce(new Error('no space'));
    await expect(t.step(() => t.ctl.leaveList(SECRET))).rejects.toThrow('no space');
    expect(t.ctl.lists.map((l) => l.id)).toContain(SECRET);
    expect(await t.keys.loadListKey(SECRET)).toBeDefined();
    // Its backups still hold the list, sealed.
    expect((await t.ctl.backupData()).sealed?.map((s) => s.listId)).toContain(SECRET);
  });

  it('a leave whose deletion began completes without the key', async () => {
    const t = await setup(lists);
    await t.keys.saveListKey(SECRET, (await generateKey()).key);
    await t.step(async () => addWindow(t.sync().tree, 'saved', SECRET, null));
    t.values.failLists = true;
    await expect(t.step(() => t.ctl.leaveList(SECRET))).rejects.toThrow('quota');
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    expect(await t.keys.loadListKey(SECRET)).toBeUndefined();
  });

  it('forgets the steps, so that undo brings nothing of the list into another one', async () => {
    const t = await setup(lists);
    await t.keys.saveListKey(SECRET, (await generateKey()).key);
    await t.step(async () => {
      addWindow(t.sync().tree, 'saved', SECRET, null);
      addWindow(t.sync().tree, 'mine', MAIN_LIST, null);
    });
    // The user deletes a saved window of the private list, as a step to undo.
    t.commit.enqueue(() => {
      t.sync().deleteNode('saved', { withChildren: true });
      return { label: 'deleted' };
    });
    await t.settle();
    expect(t.commit.latest('undo')?.label).toBe('deleted');
    await t.step(() => t.ctl.leaveList(SECRET));
    expect(t.commit.latest('undo')).toBeUndefined();
    expect(t.commit.latest('redo')).toBeUndefined();
    expect(t.messages.at(-1)).toBeDefined();
    expect(t.messages.filter((m) => m.type === 'undo-state').at(-1)).toEqual({
      type: 'undo-state',
      undo: [],
      redo: [],
    });
    // Nothing of the list anywhere in the tree or the database.
    expect(t.sync().tree.get('saved')).toBeUndefined();
    expect(JSON.stringify(await t.store.loadNodes())).not.toContain('example.com/saved');
    // Its key is gone from here.
    expect(await t.keys.loadListKey(SECRET)).toBeUndefined();
  });

  it('also when the list is unloaded or deleted', async () => {
    for (const leave of ['unload', 'delete'] as const) {
      const t = await setup(lists);
      await t.step(async () => addWindow(t.sync().tree, 'saved', SECRET, null));
      t.commit.enqueue(() => {
        t.sync().tree.update<WindowNode>('saved', { name: 'renamed' });
        return { label: 'renamed' };
      });
      await t.settle();
      expect(t.commit.latest('undo')).toBeDefined();
      if (leave === 'unload') t.ctl.statusChanged({ [SECRET]: 'unloaded' });
      else await t.step(() => t.ctl.deleteList(SECRET));
      await t.settle();
      expect(t.commit.latest('undo')).toBeUndefined();
    }
  });
});

describe('lists controller: leaving a list during a sync round', () => {
  it('sends no deletions, and keeps no record or key of the list', async () => {
    const lists: ListInfo[] = [
      { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
      { id: SECRET, name: 'Secret', private: true, archiveSize: 50 },
    ];
    const t = await setup(lists);
    const { key } = await generateKey();
    await t.keys.saveListKey(SECRET, key);
    await t.step(async () => addWindow(t.sync().tree, 'saved', SECRET, null));
    const files = new MemoryStore();
    const log = new FileLog(files);
    let whileReading: (() => void) | undefined;
    const place: ListPlace = {
      id: placeId('folder'),
      store: files,
      log: {
        read: async (listId, cursor) => {
          const read = await log.read(listId, cursor);
          whileReading?.();
          whileReading = undefined;
          return read;
        },
        append: (...args) => log.append(...args),
        lastSeq: (...args) => log.lastSeq(...args),
        clear: (...args) => log.clear(...args),
        writeSnapshot: (...args) => log.writeSnapshot(...args),
        readSnapshots: (...args) => log.readSnapshots(...args),
        prune: (...args) => log.prune(...args),
      },
    };
    const listSync = createListSync({
      inQueue: (step) => t.commit.inQueue(step),
      inQueueSaved: (step) => t.commit.inQueueSaved(step),
      follow: () => undefined,
      lists: () => t.ctl.lists,
      editLists: (change) => t.ctl.editLists(change),
      statusOf: (id) => t.ctl.statusOf(id),
      setStatus: (id, value) => t.ctl.setStatus(id, value),
      deleteHere: (id) => t.commit.inQueueAsync(() => t.ctl.deleteList(id)),
      rekeyed: () => Promise.resolve([]),
      rekeyDone: (id) => t.ctl.rekeyDone(id),
      keyChanges: (id) => t.ctl.keyChangeCount(id),
      renameList: (from, to, name) => t.commit.inQueueAsync(() => t.ctl.renameList(from, to, name)),
      log: () => undefined,
      onDevices: () => undefined,
      onJoinRequest: () => undefined,
      onSharedId: () => undefined,
      namespace: t.namespace,
    });
    const device = { id: deviceId('dev-a'), name: 'A', browser: 'Chrome', app: '' };
    await listSync.round([place], undefined, device);
    expect(await t.records.load(SECRET)).toBeDefined();
    // The user leaves the list while the next round reads the place.
    let left: Promise<unknown> | undefined;
    whileReading = () => {
      left = t.ctl.handleMessage({ type: 'lists-leave', listId: SECRET });
    };
    await listSync.round([place], undefined, device);
    expect(await left).toEqual({ ok: true, value: undefined });
    await t.settle();
    // Every pack in the place, opened with the list's key (gone here now, kept by the test).
    const sent: RoomEvent[] = [];
    const packs = [...files.files].filter(([path]) => path.includes('/events/'));
    expect(packs.length).toBeGreaterThan(0);
    for (const [path, text] of packs) {
      const [member, file] = path.split('/').slice(-2);
      const context = `pack|${SECRET}|${member}|${Number(file!.slice(0, -5))}`;
      sent.push(...(JSON.parse(await openText(key, text, { context })) as RoomEvent[]));
    }
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.some((e) => 'deleted' in e && e.deleted)).toBe(false);
    expect(await t.records.load(SECRET)).toBeUndefined();
    expect(await t.keys.loadListKey(SECRET)).toBeUndefined();
    expect(t.ctl.lists.map((l) => l.id)).not.toContain(SECRET);
  });
});

describe('lists controller: making a private list public again', () => {
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: SECRET, name: 'Secret', private: true, openPrivately: true, archiveSize: 50 },
  ];

  it('closes its open private windows first, saved in it, so that nothing later goes public', async () => {
    const t = await setup(lists);
    await t.keys.saveListKey(SECRET, (await generateKey()).key);
    await t.step(async () => {
      addWindow(t.sync().tree, 'incognito', SECRET, 5);
      addWindow(t.sync().tree, 'mine', MAIN_LIST, 6);
    });
    const answer = await t.ctl.handleMessage({
      type: 'lists-private',
      listId: SECRET,
      private: false,
    });
    await t.settle();
    expect(answer.ok).toBe(true);
    expect(t.closed).toEqual([5]);
    // Still in the list, saved: nothing lost, nothing open any more.
    expect(t.sync().tree.get('incognito')).toMatchObject({ chromeWindowId: null, listId: SECRET });
    expect(t.sync().tree.get('incognito-tab')).toMatchObject({ chromeTabId: null });
    expect(t.ctl.privately(SECRET)).toBe(false);
    expect(t.ctl.lists.find((l) => l.id === SECRET)?.openPrivately).toBeUndefined();
  });

  /** The private window of the list is closed, saved in it; the normal window stays open. */
  const expectClosedSaved = (t: Awaited<ReturnType<typeof setup>>) => {
    expect(t.closed).toEqual([5]);
    expect(t.sync().tree.get('incognito')).toMatchObject({ chromeWindowId: null, listId: SECRET });
    expect(t.sync().tree.get('incognito-tab')).toMatchObject({ chromeTabId: null });
    expect(t.sync().tree.get('mine')).toMatchObject({ chromeWindowId: 6 });
  };

  it('"open privately" switched off closes its private windows, saved, also before making it public', async () => {
    const t = await setup(lists);
    await t.keys.saveListKey(SECRET, (await generateKey()).key);
    await t.step(async () => {
      addWindow(t.sync().tree, 'incognito', SECRET, 5);
      addWindow(t.sync().tree, 'mine', MAIN_LIST, 6);
    });
    const off = await t.ctl.handleMessage({
      type: 'lists-edit',
      edit: { kind: 'open-privately', listId: SECRET, on: false },
    });
    await t.settle();
    expect(off.ok).toBe(true);
    expectClosedSaved(t);
    // Then public: nothing of a private window left in it.
    await t.ctl.handleMessage({ type: 'lists-private', listId: SECRET, private: false });
    await t.settle();
    expect(t.closed).toEqual([5]);
    expect(t.ctl.openWindowsOf(SECRET)).toEqual([]);
  });

  for (const [name, change] of [
    ['made public', (list: ListInfo): ListInfo => ({ id: list.id, name: list.name })],
    [
      'set to open in normal windows',
      (list: ListInfo): ListInfo => ({ ...list, openPrivately: undefined }),
    ],
  ] as const) {
    it(`on another device (${name}): the change arriving here closes its private windows, saved`, async () => {
      const t = await setup(lists);
      await t.step(async () => {
        addWindow(t.sync().tree, 'incognito', SECRET, 5);
        addWindow(t.sync().tree, 'mine', MAIN_LIST, 6);
      });
      // As the sync hands the lists over after a round.
      await t.ctl.editLists((now) => now.map((l) => (l.id === SECRET ? change(l) : l)));
      await t.settle();
      expectClosedSaved(t);
    });
  }

  // Was a bug: made private or public, the list got this device's now, older than a
  // description from a clock ahead. A place that missed the change then did not lock the list
  // on a device without the new key, and the private description took the public list back.
  it('made private, given a new key and made public: each newer than the description before, also one from a clock ahead', async () => {
    const ahead = Date.now() + 10 * 60 * 1000;
    const t = await setup([
      { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
      { id: listId('other'), name: 'Other', archiveSize: 50, updatedAt: ahead },
    ]);
    let before = ahead;
    for (const on of [true, true, false]) {
      await t.ctl.makePrivate(listId('other'), on);
      const list = t.ctl.lists.find((l) => l.id === listId('other'))!;
      expect(Boolean(list.private)).toBe(on);
      expect(list.updatedAt).toBeGreaterThan(before);
      before = list.updatedAt!;
    }
    expect(before).toBeLessThan(ahead + 10);
  });

  it('a list that keeps opening privately keeps its windows open', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'incognito', SECRET, 5));
    await t.ctl.editLists((now) =>
      now.map((l) => (l.id === SECRET ? { ...l, name: 'Renamed', updatedAt: 5 } : l)),
    );
    await t.ctl.handleMessage({
      type: 'lists-edit',
      edit: { kind: 'rename', listId: SECRET, name: 'Again' },
    });
    await t.settle();
    expect(t.closed).toEqual([]);
    expect(t.sync().tree.get('incognito')).toMatchObject({ chromeWindowId: 5 });
  });
});

describe('lists controller: the copy taken along when leaving', () => {
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: SECRET, name: 'Secret', private: true, archiveSize: 50 },
  ];

  it('is in the clear only when asked for by name; a missing or short passphrase is refused', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'saved', SECRET, null));
    await expect(
      t.ctl.exportLeaving(SECRET, { mode: 'passphrase', passphrase: '' }),
    ).rejects.toThrow();
    await expect(
      t.ctl.exportLeaving(SECRET, { mode: 'passphrase', passphrase: 'short' }),
    ).rejects.toThrow();
    const sealed = await t.ctl.exportLeaving(SECRET, {
      mode: 'passphrase',
      passphrase: 'long enough',
    });
    expect(JSON.stringify(sealed)).not.toContain('example.com/saved');
    const plain = await t.ctl.exportLeaving(SECRET, { mode: 'plain' });
    expect(JSON.stringify(plain)).toContain('example.com/saved');
  });

  it('of a list never active here is made from what its record read; with nothing read, none', async () => {
    const t = await setup(lists);
    await t.ctl.setStatus(SECRET, 'unloaded');
    await t.settle();
    // Nothing in the tree, parked empty, its record holds nothing: a copy would be empty.
    await t.records.edit(SECRET, () => newListRecord(SECRET, deviceId('dev-a')));
    expect(await t.ctl.leaveCopy(SECRET)).toBe('empty');
    // Read while not loaded: the record holds its window and tab.
    const read = newListRecord(SECRET, deviceId('dev-a'));
    const window = {
      id: 'w',
      type: 'window',
      chromeWindowId: null,
      createdAt: 0,
      parentId: ROOT_ID,
      children: ['w-tab'],
      name: 'Read',
    } as TreeNode;
    const tab = {
      id: 'w-tab',
      type: 'tab',
      chromeTabId: null,
      url: 'https://example.com/read',
      title: 'Read tab',
      pinned: false,
      active: false,
      parentId: 'w',
      children: [],
    } as TreeNode;
    const nodes = new Map<NodeId, TreeNode>([
      [ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: ['w'] } as TreeNode],
      ['w', window],
      ['w-tab', tab],
    ]);
    applyEvents(read.state, diffEvents(nodes, new Map(), new Clock('dev-b'), read.state));
    await t.records.edit(SECRET, () => read);
    expect(await t.ctl.leaveCopy(SECRET)).toBe('entries');
    const plain = await t.ctl.exportLeaving(SECRET, { mode: 'plain' });
    expect(JSON.stringify(plain)).toContain('example.com/read');
    expect(plain.lists).toHaveLength(1);
    expect(plain.nodes.find((n) => n.id === 'w')?.listId).toBe(plain.lists![0]!.id);
  });

  /**
   * A list unloaded by hand: parked here as it was then, its record read since (a private
   * list not loaded with its key here is read every round).
   */
  async function unloadedWithRecord(changeBefore?: (tree: Tree) => void) {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'saved', SECRET, null));
    const tree = t.sync().tree;
    // The record as the last exchange left it: it knows the window as it is in the tree.
    const record = newListRecord(SECRET, deviceId('dev-a'));
    const view = new Map<NodeId, TreeNode>([
      [ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: ['saved'] } as TreeNode],
      ['saved', tree.require('saved')],
      ['saved-tab', tree.require('saved-tab')],
    ]);
    applyEvents(record.state, diffEvents(view, record.known, new Clock('dev-a'), record.state));
    // Read since: a tab another device added.
    const other = new Clock('dev-b');
    applyEvents(record.state, [
      {
        node: 'remote-tab',
        hlc: other.tick(),
        fields: {
          type: 'tab',
          url: 'https://example.com/remote',
          title: 'Remote',
          pinned: false,
        },
        place: { parent: 'saved', after: 'saved-tab' },
      },
    ]);
    await t.records.edit(SECRET, () => record);
    if (changeBefore) await t.step(async () => changeBefore(t.sync().tree));
    await t.ctl.setStatus(SECRET, 'unloaded');
    await t.settle();
    expect(t.ctl.keptHere()).toEqual([SECRET]);
    return t;
  }

  it('of a list unloaded by hand is made from its record when that is newer', async () => {
    const t = await unloadedWithRecord();
    expect(await t.ctl.leaveCopy(SECRET)).toBe('entries');
    const plain = JSON.stringify(await t.ctl.exportLeaving(SECRET, { mode: 'plain' }));
    expect(plain).toContain('example.com/remote');
    expect(plain).toContain('example.com/saved');
  });

  it('of a list unloaded by hand with changes made here not sent yet keeps those', async () => {
    const t = await unloadedWithRecord((tree) =>
      tree.update<WindowNode>('saved', { name: 'Renamed here' }),
    );
    const plain = JSON.stringify(await t.ctl.exportLeaving(SECRET, { mode: 'plain' }));
    expect(plain).toContain('Renamed here');
  });
});

describe('lists controller: a deletion that stops half way', () => {
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: listId('work'), name: 'Work', archiveSize: 50 },
  ];

  /** A controller started anew on what `t` stored, with the settings as they are now. */
  async function restart(
    t: Awaited<ReturnType<typeof setup>>,
    during?: (ctl: ListsController) => void,
  ) {
    const values = t.values;
    const settings: ListSettings = {
      lists: () => Promise.resolve(values.lists),
      editLists: (change) => {
        if (values.failLists) {
          values.failLists = false;
          return Promise.reject(new Error('quota'));
        }
        values.lists = change(values.lists);
        return Promise.resolve();
      },
      status: () => {
        during?.(ctl);
        return Promise.resolve(values.status);
      },
      editStatus: (change) => {
        values.status = change(values.status);
        return Promise.resolve();
      },
      defaultList: () => Promise.resolve(values.defaultList),
      setDefaultList: (id) => {
        values.defaultList = id;
        return Promise.resolve();
      },
      collapsed: () => Promise.resolve([]),
      editCollapsed: () => Promise.resolve(),
      rekeyed: () => Promise.resolve([]),
      editRekeyed: () => Promise.resolve(),
      archiveSize: () => Promise.resolve(50),
      editArrived: (change) => {
        values.arrived = change(values.arrived);
        return Promise.resolve();
      },
      syncStatus: () => Promise.resolve(values.syncStatus),
    };
    const logged: string[] = [];
    const ctl = new ListsController({
      commit: t.commit,
      sync: t.sync,
      store: () => t.store,
      settings,
      keys: t.keys,
      records: t.records,
      log: (kind) => logged.push(kind),
    });
    await ctl.load();
    return { ctl, logged };
  }

  it('the entries leave the tree marked, before the lists change', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'work-saved', listId('work'), null));
    // The lists' write fails: the deletion is saved as begun, the list gone here.
    t.values.failLists = true;
    await expect(t.step(() => t.ctl.deleteList(listId('work')))).rejects.toThrow('quota');
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    expect(t.values.lists.map((l) => l.id)).toEqual([MAIN_LIST, 'work']);
    expect(t.sync().tree.get('work-saved')).toBeUndefined();
    expect((await t.stored()).has('work-saved')).toBe(false);
    expect(await t.store.loadParked()).toEqual([
      expect.objectContaining({ listId: 'work', deleting: true }),
    ]);
    // A value with the list, as the storage reports it, does not bring it back here.
    t.ctl.listsChanged(t.values.lists);
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    // The next start finishes it: out of the lists and of the database.
    const { ctl } = await restart(t);
    expect(ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    expect(t.values.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    expect(await t.store.loadParked()).toEqual([]);
    expect(ctl.parked.size).toBe(0);
  });

  it('a later write of the lists leaves out a list being deleted', async () => {
    const t = await setup(lists);
    t.values.reportLists = false;
    await t.step(async () => addWindow(t.sync().tree, 'work-saved', listId('work'), null));
    vi.spyOn(t.store, 'dropDeletedList').mockRejectedValueOnce(new Error('blocked'));
    await expect(t.step(() => t.ctl.deleteList(listId('work')))).rejects.toThrow('blocked');
    // Written back as stored before, the list in it: it stays out.
    t.values.lists = [...t.values.lists, lists[1]!];
    await t.ctl.editLists((now) => now.map((l) => (l.id === MAIN_LIST ? { ...l, name: 'M' } : l)));
    expect(t.values.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    const { ctl } = await restart(t);
    expect(ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    expect(await t.store.loadParked()).toEqual([]);
  });

  it('a start that cannot finish it keeps the list gone here and tries again', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'work-saved', listId('work'), null));
    vi.spyOn(t.store, 'dropDeletedList').mockRejectedValueOnce(new Error('blocked'));
    await expect(t.step(() => t.ctl.deleteList(listId('work')))).rejects.toThrow('blocked');
    t.values.lists = [...t.values.lists, lists[1]!];
    vi.spyOn(t.store, 'dropDeletedList').mockRejectedValueOnce(new Error('blocked'));
    const first = await restart(t);
    expect(first.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    expect(first.logged).toContain('list-delete-unfinished');
    expect(first.ctl.parked.size).toBe(0);
    await restart(t);
    expect(await t.store.loadParked()).toEqual([]);
  });

  it('a start whose write of the lists fails holds the list gone all the same', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'work-saved', listId('work'), null));
    t.values.failLists = true;
    await expect(t.step(() => t.ctl.deleteList(listId('work')))).rejects.toThrow('quota');
    // The start cannot write the lists either: the list is not taken back for that.
    t.values.failLists = true;
    const { ctl, logged } = await restart(t);
    expect(logged).toContain('list-delete-unfinished');
    expect(ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    expect(t.values.lists.map((l) => l.id)).toEqual([MAIN_LIST, 'work']);
  });

  it('a deletion the start finishes is never among the lists, not even while it starts', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'work-saved', listId('work'), null));
    t.values.failLists = true;
    await expect(t.step(() => t.ctl.deleteList(listId('work')))).rejects.toThrow('quota');
    const seen: string[][] = [];
    await restart(t, (ctl) => seen.push(ctl.lists.map((l) => l.id)));
    expect(seen).toEqual([[MAIN_LIST]]);
  });

  it('a marked list that is the only one left stays, with its entries', async () => {
    const t = await setup([{ id: listId('work'), name: 'Work', archiveSize: 50 }]);
    await t.store.putParked({ listId: listId('work'), top: ['w'], nodes: [], deleting: true });
    const { ctl } = await restart(t);
    expect(ctl.lists.map((l) => l.id)).toEqual(['work']);
    expect(ctl.parked.get(listId('work'))).toEqual({ listId: 'work', top: ['w'], nodes: [] });
    expect(await t.store.loadParked()).toEqual([{ listId: 'work', top: ['w'], nodes: [] }]);
  });

  it('a failed first write leaves the list as it was, its open windows in it', async () => {
    const t = await setup(lists);
    await t.step(async () => {
      addWindow(t.sync().tree, 'work-open', listId('work'), 5);
      addWindow(t.sync().tree, 'work-saved', listId('work'), null);
    });
    vi.spyOn(t.store, 'saveWithParked').mockRejectedValueOnce(new Error('blocked'));
    await expect(t.step(() => t.ctl.deleteList(listId('work')))).rejects.toThrow('blocked');
    await t.settle();
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST, 'work']);
    expect(listOfNode(t.sync(), 'work-open')).toBe('work');
    expect(listOfNode(t.sync(), 'work-saved')).toBe('work');
    const stored = await t.stored();
    expect(stored.get('work-open')?.listId).toBe('work');
    expect(stored.has('work-saved')).toBe(true);
    expect(await t.store.loadParked()).toEqual([]);
  });
});

describe('lists controller: a failed write of a list going in or out of the tree', () => {
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: listId('work'), name: 'Work', archiveSize: 50 },
  ];

  it('unloading: the list stays in the tree and the database, said, and goes with the next try', async () => {
    const t = await setup(lists);
    await t.step(async () => {
      addWindow(t.sync().tree, 'work-saved', listId('work'), null);
      addWindow(t.sync().tree, 'mine', MAIN_LIST, null);
    });
    vi.spyOn(t.store, 'saveWithParked').mockRejectedValueOnce(new Error('blocked'));
    t.values.status = { [listId('work')]: 'unloaded' };
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    // Not parked in memory only: in the tree as in the database.
    expect(t.ctl.parked.has(listId('work'))).toBe(false);
    expect(t.sync().tree.get('work-saved')).toBeDefined();
    expect(await t.store.loadParked()).toEqual([]);
    expect((await t.stored()).has('work-saved')).toBe(true);
    expect(t.messages.some((m) => m.type === 'notice')).toBe(true);
    // Tried again: parked, out of the nodes, nothing lost.
    t.ctl.statusChanged({ ...t.values.status });
    await t.settle();
    expect(t.ctl.parked.has(listId('work'))).toBe(true);
    expect((await t.store.loadParked()).map((p) => p.listId)).toEqual(['work']);
    expect((await t.stored()).has('work-saved')).toBe(false);
  });

  it('loading: the list stays parked here as in the database', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'work-saved', listId('work'), null));
    t.values.status = { [listId('work')]: 'unloaded' };
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    vi.spyOn(t.store, 'saveWithParked').mockRejectedValueOnce(new Error('blocked'));
    t.values.status = {};
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    expect(t.ctl.parked.has(listId('work'))).toBe(true);
    expect(t.sync().tree.get('work-saved')).toBeUndefined();
    expect((await t.store.loadParked()).map((p) => p.listId)).toEqual(['work']);
    t.ctl.statusChanged({});
    await t.settle();
    expect(t.sync().tree.get('work-saved')).toBeDefined();
    expect((await t.stored()).has('work-saved')).toBe(true);
    expect(await t.store.loadParked()).toEqual([]);
  });

  it('loading that fails: the list counts as not loaded, and a round sends nothing as deleted', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'work-saved', listId('work'), null));
    const files = new MemoryStore();
    const log = new FileLog(files);
    const place: ListPlace = { id: placeId('folder'), store: files, log };
    // Wired as the background wires it.
    const listSync = createListSync({
      inQueue: (step) => t.commit.inQueue(step),
      inQueueSaved: (step) => t.commit.inQueueSaved(step),
      follow: () => undefined,
      lists: () => t.ctl.lists,
      editLists: (change) => t.ctl.editLists(change),
      statusOf: (id) => t.ctl.statusOf(id),
      setStatus: (id, value) => t.ctl.setStatus(id, value),
      deleteHere: (id) => t.commit.inQueueAsync(() => t.ctl.deleteList(id)),
      rekeyed: () => Promise.resolve([]),
      rekeyDone: (id) => t.ctl.rekeyDone(id),
      keyChanges: (id) => t.ctl.keyChangeCount(id),
      renameList: (from, to, name) => t.commit.inQueueAsync(() => t.ctl.renameList(from, to, name)),
      log: () => undefined,
      onDevices: () => undefined,
      onJoinRequest: () => undefined,
      onSharedId: () => undefined,
      namespace: t.namespace,
    });
    const device = { id: deviceId('dev-a'), name: 'A', browser: 'Chrome', app: '' };
    await listSync.round([place], undefined, device);
    const sent = async () => {
      const events: RoomEvent[] = [];
      for (const [path, text] of files.files) {
        if (!path.includes('/events/')) continue;
        events.push(...(JSON.parse(await openText(undefined, text)) as RoomEvent[]));
      }
      return events;
    };
    expect((await sent()).map((e) => e.node)).toContain('work-saved');
    // Unloaded, and switched on again before the next round; loading it fails.
    t.values.status = { [listId('work')]: 'unloaded' };
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    vi.spyOn(t.store, 'saveWithParked').mockRejectedValueOnce(new Error('blocked'));
    t.values.status = {};
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    expect(t.sync().tree.get('work-saved')).toBeUndefined();
    expect(t.ctl.statusOf(listId('work'))).not.toBe('active');
    await listSync.round([place], undefined, device);
    expect((await sent()).some((e) => 'deleted' in e && e.deleted)).toBe(false);
    // Loaded with the next try: synced as before, still nothing deleted.
    t.ctl.statusChanged({});
    await t.settle();
    expect(t.ctl.statusOf(listId('work'))).toBe('active');
    await listSync.round([place], undefined, device);
    expect((await sent()).some((e) => 'deleted' in e && e.deleted)).toBe(false);
  });

  it('deleting a list that is not loaded takes a backup, also when the tree here is empty', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'work-saved', listId('work'), null));
    t.values.status = { [listId('work')]: 'unloaded' };
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    expect(t.sync().tree.root.children).toEqual([]);
    const before = (await t.store.listBackups()).length;
    await t.step(() => t.ctl.deleteList(listId('work')));
    const backups = await t.store.listBackups();
    expect(backups.length).toBe(before + 1);
    expect(JSON.stringify(await t.store.getBackup(backups[0]!.id))).toContain('work-saved');
  });
});

describe('lists controller: list ids from a file, the settings or a storage location', () => {
  it('the private windows are never a list here, whatever the settings say', async () => {
    const t = await setup([
      { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
      { id: PRIVATE_LIST, name: 'Reading list', archiveSize: 50 },
    ]);
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    t.ctl.listsChanged([
      { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
      { id: PRIVATE_LIST, name: 'Reading list', archiveSize: 50 },
    ]);
    expect(t.ctl.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
    await t.ctl.editLists(() => [
      { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
      { id: PRIVATE_LIST, name: 'Reading list', archiveSize: 50 },
    ]);
    expect(t.values.lists.map((l) => l.id)).toEqual([MAIN_LIST]);
  });

  it('keep: a list of the file with an id that is no list id comes in under a new one', async () => {
    const t = await setup([{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }]);
    const window = (id: string, listId: ListId): TreeNode => ({
      id,
      type: 'window',
      parentId: ROOT_ID,
      children: [],
      chromeWindowId: null,
      createdAt: 0,
      listId,
    });
    const into = await t.ctl.importTarget(
      {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        createdAt: 0,
        nodes: [
          { id: ROOT_ID, type: 'root', parentId: null, children: ['w1', 'w2'] },
          window('w1', PRIVATE_LIST),
          window('w2', listId('..')),
        ],
        lists: [
          { id: PRIVATE_LIST, name: 'Reading list' },
          { id: listId('..'), name: 'Up' },
        ],
      },
      'keep',
    );
    const first = into(PRIVATE_LIST);
    const second = into(listId('..'));
    expect(isListId(first)).toBe(true);
    expect(isListId(second)).toBe(true);
    expect(first).not.toBe(second);
    expect(t.values.lists.map((l) => [l.id, l.name])).toEqual([
      [MAIN_LIST, 'Main'],
      [first, 'Reading list'],
      [second, 'Up'],
    ]);
  });

  /** A list sync over one place in memory, with the lists it is given. */
  function listSyncOf(t: Awaited<ReturnType<typeof setup>>, lists: () => ListInfo[]) {
    const files = new MemoryStore();
    const log = new FileLog(files);
    const place: ListPlace = { id: placeId('folder'), store: files, log };
    const listSync = createListSync({
      inQueue: (step) => t.commit.inQueue(step),
      inQueueSaved: (step) => t.commit.inQueueSaved(step),
      follow: () => undefined,
      lists,
      editLists: (change) => t.ctl.editLists(change),
      statusOf: (id) => t.ctl.statusOf(id),
      setStatus: (id, value) => t.ctl.setStatus(id, value),
      deleteHere: (id) => t.commit.inQueueAsync(() => t.ctl.deleteList(id)),
      rekeyed: () => Promise.resolve([]),
      rekeyDone: (id) => t.ctl.rekeyDone(id),
      keyChanges: (id) => t.ctl.keyChangeCount(id),
      renameList: (from, to, name) => t.commit.inQueueAsync(() => t.ctl.renameList(from, to, name)),
      log: () => undefined,
      onDevices: () => undefined,
      onJoinRequest: () => undefined,
      onSharedId: () => undefined,
      namespace: t.namespace,
    });
    const device = { id: deviceId('dev-a'), name: 'A', browser: 'Chrome', app: '' };
    return { files, round: () => listSync.round([place], undefined, device) };
  }

  it("a description in a place with the private windows' id never arrives", async () => {
    const t = await setup([{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }]);
    const sync = listSyncOf(t, () => t.ctl.lists);
    await sync.files.put(
      `lists/${PRIVATE_LIST}/meta.json`,
      await sealText(
        undefined,
        JSON.stringify({ id: PRIVATE_LIST, name: 'Reading list', updatedAt: 5 }),
        `meta|${PRIVATE_LIST}`,
      ),
    );
    await sync.round();
    await t.settle();
    expect(t.ctl.lists.map((l) => l.id)).not.toContain(PRIVATE_LIST);
    expect(t.values.lists.map((l) => l.id)).not.toContain(PRIVATE_LIST);
  });

  it("a list with the private windows' id in the lists: nothing of the private windows goes out", async () => {
    const t = await setup([{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }]);
    await t.step(async () => {
      addWindow(t.sync().tree, 'incognito', PRIVATE_LIST, 4);
      addWindow(t.sync().tree, 'mine', MAIN_LIST, null);
    });
    // Past the checks of the lists controller, as a list from an older version might be.
    const sync = listSyncOf(t, () => [
      ...t.ctl.lists,
      { id: PRIVATE_LIST, name: 'Reading list', archiveSize: 50 },
    ]);
    await sync.round();
    await t.settle();
    const paths = [...sync.files.files.keys()];
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.some((path) => path.startsWith(`lists/${PRIVATE_LIST}`))).toBe(false);
    // Without a storage key everything is only packed: unpacked, nothing names the tab.
    const unpack = (text: string) => openText(undefined, text).catch(() => text);
    const shown: string[] = [];
    for (const text of sync.files.files.values()) {
      const inner = (JSON.parse(text) as { data?: unknown }).data;
      shown.push(await unpack(text), typeof inner === 'string' ? await unpack(inner) : '');
    }
    expect(shown.join()).not.toContain('example.com/incognito');
    // The first list did go out, with its window: the check above reads what went out.
    expect(shown.join()).toContain('example.com/mine');
  });
});

describe('lists controller: a smaller archive', () => {
  const one: ListInfo[] = [{ id: MAIN_LIST, name: 'Main', archiveSize: 50, updatedAt: 1 }];
  type Setup = Awaited<ReturnType<typeof setup>>;

  /** Archived windows w1 (oldest) to wN, each with a tab. */
  async function withArchive(t: Setup, count: number) {
    await t.step(async () => {
      const tree = t.sync().tree;
      for (let i = 1; i <= count; i++) {
        tree.insert(
          { id: `w${i}`, type: 'window', chromeWindowId: null, createdAt: 0, archivedAt: i },
          ROOT_ID,
        );
        tree.insert(
          {
            id: `w${i}-tab`,
            type: 'tab',
            chromeTabId: null,
            url: `https://example.com/${i}`,
            title: '',
            pinned: false,
            active: false,
          },
          `w${i}`,
        );
      }
    });
  }

  const archived = (t: Setup) =>
    t
      .sync()
      .tree.childrenOf(ROOT_ID)
      .filter((n) => (n as WindowNode).archivedAt !== undefined)
      .map((n) => n.id);

  const pinnedBackups = async (t: Setup) =>
    (await t.store.listBackups()).filter((b) => b.pinnedUntil !== undefined);

  it('made here: a pinned backup first, then the oldest go, as one step to undo', async () => {
    const t = await setup(one);
    await withArchive(t, 5);
    const reply = await t.ctl.handleMessage({
      type: 'lists-edit',
      edit: { kind: 'archive', listId: MAIN_LIST, size: 2 },
    });
    expect(reply.ok).toBe(true);
    await t.settle();
    expect(archived(t)).toEqual(['w4', 'w5']);
    expect(await pinnedBackups(t)).toHaveLength(1);
    expect(t.commit.latest('undo')?.label).toBe('Archive made smaller');
  });

  it('made here, the backup fails: nothing is deleted and the size stays', async () => {
    const t = await setup(one);
    await withArchive(t, 5);
    vi.spyOn(t.store, 'addBackup').mockRejectedValue(new Error('quota'));
    const reply = await t.ctl.handleMessage({
      type: 'lists-edit',
      edit: { kind: 'archive', listId: MAIN_LIST, size: 2 },
    });
    expect(reply.ok).toBe(false);
    await t.settle();
    expect(archived(t)).toHaveLength(5);
    expect(t.ctl.lists[0]!.archiveSize).toBe(50);
    // Nor does the next closed window delete them.
    await t.step(async () => {
      const tab = { id: 90, windowId: 9, url: 'https://example.com/9', title: '' };
      t.sync().syncWindow({ id: 9, tabs: [{ ...tab, pinned: false, active: true }] });
      t.sync().windowRemoved(9);
      t.sync().finishPendingClosings();
    });
    expect(archived(t)).toHaveLength(6);
  });

  it('from another device: a pinned backup first, then the oldest go, as one step to undo', async () => {
    const t = await setup(one);
    await withArchive(t, 5);
    await t.ctl.editLists(() => [{ ...one[0]!, archiveSize: 2, updatedAt: 2 }]);
    await t.settle();
    expect(archived(t)).toEqual(['w4', 'w5']);
    expect(await pinnedBackups(t)).toHaveLength(1);
    expect(t.commit.latest('undo')?.label).toBe('Archive made smaller');
  });

  it('from another device, the backup fails: nothing is deleted and the list keeps its size', async () => {
    const t = await setup(one);
    await withArchive(t, 5);
    vi.spyOn(t.store, 'addBackup').mockRejectedValue(new Error('quota'));
    await t.ctl.editLists(() => [{ ...one[0]!, archiveSize: 2, updatedAt: 2 }]);
    await t.settle();
    expect(archived(t)).toHaveLength(5);
    // Back to the size before, newer than the change from elsewhere, so that it goes out.
    expect(t.ctl.lists[0]!.archiveSize).toBe(50);
    expect(t.ctl.lists[0]!.updatedAt).toBeGreaterThan(2);
    expect(t.values.lists[0]!.archiveSize).toBe(50);
    expect(t.messages.some((m) => m.type === 'notice')).toBe(true);
  });

  it('a change of the lists that shrinks no archive deletes nothing', async () => {
    const t = await setup([{ ...one[0]!, archiveSize: 2 }]);
    // More than the size, as after undoing a smaller archive.
    await withArchive(t, 5);
    await t.ctl.editLists(() => [{ ...one[0]!, archiveSize: 2, name: 'Renamed', updatedAt: 2 }]);
    await t.settle();
    expect(archived(t)).toHaveLength(5);
  });
});

describe('lists controller: the marks of key changes to send', () => {
  const OTHER = listId('list-other');
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: SECRET, name: 'Secret', private: true, archiveSize: 50 },
    { id: OTHER, name: 'Other', archiveSize: 50 },
  ];

  // Was a bug, fixed in 0.48.19: the marks were read, changed and written back whole, by
  // the round (done) and by the settings (made private). Both read the same value, and the
  // one written last undid the other: a list made private kept no mark, and its old packs
  // stayed in the storage locations, sealed with the key it was meant to leave.
  it('one mark taken away and another set at the same moment: both happen, in the storage', async () => {
    await listsRekeyedSetting.setValue([SECRET]);
    const done = listSettings.editRekeyed(withoutId(SECRET));
    const made = listSettings.editRekeyed(withId(OTHER));
    await Promise.all([done, made]);
    expect(await listsRekeyedSetting.getValue()).toEqual([OTHER]);
    // Nothing to change writes nothing: the same array.
    const now = [OTHER];
    expect(withId(OTHER)(now)).toBe(now);
    expect(withoutId(SECRET)(now)).toBe(now);
  });

  it('a list made private while a round finishes another one: its mark stays', async () => {
    const t = await setup(lists);
    t.values.rekeyed = [SECRET];
    expect(await t.ctl.rekeyedForRound()).toEqual([SECRET]);
    const made = t.ctl.makePrivate(OTHER, true);
    const done = t.ctl.rekeyDone(SECRET);
    await Promise.all([made, done]);
    expect(t.values.rekeyed).toEqual([OTHER]);
  });

  // Was a bug, fixed in 0.48.19: a round read the marks, sealed with the key of then and
  // took the mark away at its end, also when the key had changed again meanwhile. The
  // places then held the old key's packs and no round sent the list anew.
  it('the key changes again during the round: the round does not take the mark away', async () => {
    const t = await setup(lists);
    await t.ctl.makePrivate(SECRET, true);
    expect(await t.ctl.rekeyedForRound()).toEqual([SECRET]);
    // The round has loaded the key and is sending; the user changes the key once more.
    await t.ctl.makePrivate(SECRET, true);
    await t.ctl.rekeyDone(SECRET);
    expect(t.values.rekeyed).toEqual([SECRET]);
    // The next round starts from the key of now and may take it away.
    expect(await t.ctl.rekeyedForRound()).toEqual([SECRET]);
    await t.ctl.rekeyDone(SECRET);
    expect(t.values.rekeyed).toEqual([]);
  });

  // #295: a sync round compares the count with what it read with the lists.
  it('counts each key change of a list, already before its new key is saved', async () => {
    const t = await setup(lists);
    expect(t.ctl.keyChangeCount(SECRET)).toBe(0);
    const save = t.keys.saveListKey.bind(t.keys);
    let atSave: number | undefined;
    t.keys.saveListKey = (id, key) => {
      atSave = t.ctl.keyChangeCount(SECRET);
      return save(id, key);
    };
    await t.ctl.makePrivate(SECRET, true);
    expect(atSave).toBeGreaterThan(0);
    const after = t.ctl.keyChangeCount(SECRET);
    // Another list's change leaves it; made public, it counts again.
    await t.ctl.makePrivate(OTHER, true);
    expect(t.ctl.keyChangeCount(SECRET)).toBe(after);
    await t.ctl.makePrivate(SECRET, false);
    expect(t.ctl.keyChangeCount(SECRET)).toBeGreaterThan(after);
  });

  it('a round that ends while the key change is still being stored leaves the list marked', async () => {
    const t = await setup(lists);
    // The new key is held back until the round below is done.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const save = t.keys.saveListKey.bind(t.keys);
    vi.spyOn(t.keys, 'saveListKey').mockImplementationOnce(async (id, key) => {
      await held;
      return save(id, key);
    });
    const made = t.ctl.makePrivate(SECRET, true);
    // The mark is there before the key: a round reads it and finishes with the old key.
    await vi.waitFor(() => expect(t.values.rekeyed).toEqual([SECRET]));
    await t.ctl.rekeyedForRound();
    await t.ctl.rekeyDone(SECRET);
    expect(t.values.rekeyed).toEqual([]);
    release();
    await made;
    expect(t.values.rekeyed).toEqual([SECRET]);
  });

  // Was a bug, fixed in 0.48.19: the mark was written last. A stop or a failure after the
  // new key was saved left the list with a key the storage locations never got.
  it('the new key is saved, the rest fails: the list is marked', async () => {
    const t = await setup(lists);
    const before = await t.keys.loadListKey(SECRET);
    t.values.failLists = true;
    const answer = await t.ctl.handleMessage({
      type: 'lists-private',
      listId: SECRET,
      private: true,
    });
    await t.settle();
    expect(answer.ok).toBe(false);
    expect(await t.keys.loadListKey(SECRET)).not.toBe(before);
    expect(t.values.rekeyed).toEqual([SECRET]);
  });

  it('saving the new key fails: the list is marked, and only sent once more', async () => {
    const t = await setup(lists);
    vi.spyOn(t.keys, 'saveListKey').mockRejectedValueOnce(new Error('quota'));
    await expect(t.ctl.makePrivate(OTHER, true)).rejects.toThrow('quota');
    expect(t.values.rekeyed).toEqual([OTHER]);
    expect(t.ctl.lists.find((l) => l.id === OTHER)?.private).toBeUndefined();
  });

  // The next round empties every storage location of the list and sends it anew from what was
  // read of it here: for a list not loaded here, or loaded and not read yet, that is nothing.
  it('a list not loaded here, or not read here yet: no key change, nothing marked', async () => {
    const t = await setup(lists);
    t.values.status = { [OTHER]: 'unloaded', [SECRET]: 'unloaded' };
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    await expect(t.ctl.makePrivate(OTHER, true)).rejects.toThrow(/loaded/);
    await expect(t.ctl.makePrivate(SECRET, true)).rejects.toThrow(/loaded/);
    await expect(t.ctl.makePrivate(SECRET, false)).rejects.toThrow(/loaded/);
    // Loaded (read only), its record still the empty one a list not loaded gets.
    await t.records.take(OTHER, () => Promise.resolve(newListRecord(OTHER, deviceId('dev-a'))));
    t.values.status = { [OTHER]: 'passive' };
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    await expect(t.ctl.makePrivate(OTHER, true)).rejects.toThrow(/loaded/);
    expect(t.values.rekeyed).toEqual([]);
    expect(t.ctl.lists.find((l) => l.id === OTHER)?.private).toBeUndefined();
    expect(t.ctl.lists.find((l) => l.id === SECRET)?.private).toBe(true);
    // A round read it: the key can change. Active without a record (made here): it can too.
    await t.records.edit(OTHER, (now) => now && { ...now, cursors: { [placeId('folder')]: {} } });
    await t.ctl.makePrivate(OTHER, true);
    expect(t.values.rekeyed).toEqual([OTHER]);
    t.values.status = {};
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    await t.ctl.makePrivate(SECRET, true);
    expect(t.values.rekeyed).toEqual([OTHER, SECRET]);
  });

  // Locked here, the record is not what the storage locations hold and the key of now is
  // elsewhere: entering that key is the way out.
  it('a list locked here: no key change, nothing marked', async () => {
    const t = await setup(lists);
    await lockedListsSetting.setValue([SECRET, OTHER]);
    await expect(t.ctl.makePrivate(SECRET, true)).rejects.toThrow(/locked/);
    await expect(t.ctl.makePrivate(SECRET, false)).rejects.toThrow(/locked/);
    await expect(t.ctl.makePrivate(OTHER, true)).rejects.toThrow(/locked/);
    expect(t.values.rekeyed).toEqual([]);
    expect(t.ctl.lists.find((l) => l.id === SECRET)?.private).toBe(true);
    expect(t.ctl.lists.find((l) => l.id === OTHER)?.private).toBeUndefined();
    await lockedListsSetting.setValue([]);
  });

  it('active without a record, described in a storage location: no key change (it arrived)', async () => {
    const described = new Set<ListId>([OTHER]);
    const t = await setup(lists, {
      joins: () => ({ described: (id: ListId) => described.has(id) }) as unknown as ListSync,
    });
    // No storage location set up: nothing describes it now.
    await t.ctl.makePrivate(OTHER, true);
    expect(t.values.rekeyed).toEqual([OTHER]);
    t.values.rekeyed = [];
    const off = await syncSetting.getValue();
    await syncSetting.setValue({ ...off, connected: ['webdav'] });
    try {
      await expect(t.ctl.makePrivate(OTHER, true)).rejects.toThrow(/loaded/);
      expect(t.values.rekeyed).toEqual([]);
      // Made here and not out yet (no storage location describes it): it can.
      described.delete(OTHER);
      await t.ctl.makePrivate(OTHER, true);
      expect(t.values.rekeyed).toEqual([OTHER]);
    } finally {
      await syncSetting.setValue(off);
    }
  });

  it('before the first round with a storage location set up: no key change for a list without a record', async () => {
    const store = new MemoryStore();
    const listSync = createListSync({
      inQueue: (step) => Promise.resolve(step(Tree.empty())),
      inQueueSaved: (step) => Promise.resolve({ value: step(Tree.empty()), saved: true }),
      follow: () => undefined,
      lists: () => lists,
      editLists: () => Promise.resolve(),
      statusOf: () => 'active',
      setStatus: () => Promise.resolve(),
      deleteHere: () => Promise.resolve(),
      rekeyed: () => Promise.resolve([]),
      keyChanges: () => 0,
      rekeyDone: () => Promise.resolve(),
      renameList: () => Promise.resolve(),
      log: () => undefined,
      onDevices: () => undefined,
      onJoinRequest: () => undefined,
      onSharedId: () => undefined,
      namespace: `described-${run}`,
    });
    // Not known before the first round: every list may be described.
    expect(listSync.described(OTHER)).toBe(true);
    const t = await setup(lists, { joins: () => listSync });
    const off = await syncSetting.getValue();
    await syncSetting.setValue({ ...off, connected: ['webdav'] });
    try {
      await expect(t.ctl.makePrivate(OTHER, true)).rejects.toThrow(/loaded/);
      expect(t.values.rekeyed).toEqual([]);
      // A round that finds no description of it: made here, it can.
      const place: ListPlace = { id: placeId('folder'), store, log: new FileLog(store) };
      await listSync.round([place], undefined, {
        id: deviceId('dev-a'),
        name: 'A',
        browser: 'Chrome',
        app: '',
      });
      expect(listSync.described(OTHER)).toBe(false);
    } finally {
      await syncSetting.setValue(off);
    }
  });

  it('a key change that waits can be cancelled: the list becomes what the storage locations hold', async () => {
    const t = await setup(lists);
    await t.ctl.makePrivate(OTHER, true);
    expect(t.values.rekeyed).toEqual([OTHER]);
    await listsRekeyWaitingSetting.setValue({ [OTHER]: false });
    await t.ctl.cancelKeyChange(OTHER);
    await t.settle();
    expect(t.values.rekeyed).toEqual([]);
    expect(t.ctl.lists.find((l) => l.id === OTHER)?.private).toBeUndefined();
    expect(await listsRekeyWaitingSetting.getValue()).toEqual({});
    // One that does not wait (any more) is not cancelled.
    await expect(t.ctl.cancelKeyChange(SECRET)).rejects.toThrow(/wait/);
  });

  it('a renamed list stays folded, also when another list is folded at the same moment', async () => {
    await collapsedListsSetting.setValue([SECRET]);
    const renamed = listSettings.editCollapsed((now) =>
      now.map((id) => (id === SECRET ? OTHER : id)),
    );
    const folded = listSettings.editCollapsed((now) => [...now, MAIN_LIST]);
    await Promise.all([renamed, folded]);
    expect(await collapsedListsSetting.getValue()).toEqual([OTHER, MAIN_LIST]);
  });
});

describe('lists controller: a status chosen on the settings page', () => {
  const OTHER = listId('list-other');
  const THIRD = listId('list-third');
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: OTHER, name: 'Other', archiveSize: 50 },
    { id: THIRD, name: 'Third', archiveSize: 50 },
  ];

  // Was a bug, fixed in 0.48.19: the settings page wrote the whole status record from its
  // own copy. A list the sync had just set to not loaded was loaded again, and a choice
  // made before the page had read the record set every other list to active.
  it('keeps the status another list got after the page read them', async () => {
    const t = await setup(lists);
    // The sync sets a list to not loaded; the page still shows all three as active.
    await t.ctl.setStatus(THIRD, 'unloaded');
    const reply = await t.ctl.handleMessage({
      type: 'lists-status',
      listId: OTHER,
      status: 'passive',
    });
    await t.settle();
    expect(reply.ok).toBe(true);
    expect(t.values.status).toEqual({ [THIRD]: 'unloaded', [OTHER]: 'passive' });
    // Active is the default and not kept.
    await t.ctl.handleMessage({ type: 'lists-status', listId: OTHER, status: 'active' });
    await t.settle();
    expect(t.values.status).toEqual({ [THIRD]: 'unloaded' });
  });

  it('the list that takes new windows stops being active: another active one takes them', async () => {
    const t = await setup(lists);
    await t.ctl.setStatus(OTHER, 'unloaded');
    await t.settle();
    expect(t.ctl.defaultList).toBe(MAIN_LIST);
    await t.ctl.handleMessage({ type: 'lists-status', listId: MAIN_LIST, status: 'passive' });
    await t.settle();
    expect(t.values.defaultList).toBe(THIRD);
    expect(t.ctl.defaultList).toBe(THIRD);
    // Not the one for new windows: they stay where they go.
    await t.ctl.handleMessage({ type: 'lists-status', listId: OTHER, status: 'passive' });
    expect(t.values.defaultList).toBe(THIRD);
  });

  it('no other active list: new windows keep their list', async () => {
    const t = await setup(lists.slice(0, 1));
    await t.ctl.handleMessage({ type: 'lists-status', listId: MAIN_LIST, status: 'passive' });
    await t.settle();
    expect(t.values.defaultList).toBe(MAIN_LIST);
  });

  it('names the lists whose entries are kept here while not active, not one never active here', async () => {
    const t = await setup(lists);
    await t.step(async () => addWindow(t.sync().tree, 'other-saved', OTHER, null));
    // Unloaded by hand: its window is kept here. The third list was never active here.
    await t.ctl.setStatus(OTHER, 'unloaded');
    await t.ctl.setStatus(THIRD, 'unloaded');
    await t.settle();
    expect(t.ctl.parked.has(THIRD)).toBe(true);
    const reply = await t.ctl.handleMessage({ type: 'lists-kept-here' });
    expect(reply).toEqual({ ok: true, value: [OTHER] });
  });

  it('a list that is gone, or a status that is none: refused, nothing stored', async () => {
    const t = await setup(lists);
    const gone = await t.ctl.handleMessage({
      type: 'lists-status',
      listId: listId('list-gone'),
      status: 'passive',
    });
    const none = await t.ctl.handleMessage({
      type: 'lists-status',
      listId: OTHER,
      status: 'hidden' as ListStatus,
    });
    expect(gone.ok).toBe(false);
    expect(none.ok).toBe(false);
    expect(t.values.status).toEqual({});
  });
});

describe('lists controller: the quiet note on lists that arrived later', () => {
  const OTHER = listId('list-other');
  const THIRD = listId('list-third');
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: OTHER, name: 'Other', archiveSize: 50 },
    { id: THIRD, name: '', archiveSize: 50, private: true },
  ];

  it('a list that arrives past the setup is noted by its id, after its status', async () => {
    const t = await setup(lists);
    await t.ctl.setStatus(OTHER, 'unloaded');
    await t.ctl.setStatus(THIRD, 'unloaded');
    // Twice: noted once.
    await t.ctl.setStatus(OTHER, 'unloaded');
    expect(t.values.status).toEqual({ [OTHER]: 'unloaded', [THIRD]: 'unloaded' });
    // Ids only: a private list's entry holds nothing else.
    expect(t.values.arrived).toEqual([OTHER, THIRD]);
  });

  it('in the setup (no round has read the places yet), nothing is noted', async () => {
    const t = await setup(lists);
    t.values.syncStatus = {};
    await t.ctl.setStatus(OTHER, 'unloaded');
    t.values.syncStatus = undefined;
    await t.ctl.setStatus(THIRD, 'unloaded');
    expect(t.values.status).toEqual({ [OTHER]: 'unloaded', [THIRD]: 'unloaded' });
    expect(t.values.arrived).toEqual([]);
  });

  it('a status the sync sets that is not an arrival notes nothing', async () => {
    const t = await setup(lists);
    await t.ctl.setStatus(OTHER, 'passive');
    await t.ctl.setStatus(THIRD, 'active');
    expect(t.values.arrived).toEqual([]);
  });

  it('a note that cannot be stored leaves the status as stored and is logged', async () => {
    const logged: string[] = [];
    const t = await setup(lists, { log: (kind) => logged.push(kind) });
    t.values.failArrived = true;
    await t.ctl.setStatus(OTHER, 'unloaded');
    expect(t.values.status).toEqual({ [OTHER]: 'unloaded' });
    expect(t.values.arrived).toEqual([]);
    expect(logged).toContain('lists-arrived-note-failed');
  });

  it('a status chosen for a list takes it out of the note; the others stay', async () => {
    const logged: string[] = [];
    const t = await setup(lists, { log: (kind) => logged.push(kind) });
    await t.ctl.setStatus(OTHER, 'unloaded');
    await t.ctl.setStatus(THIRD, 'unloaded');
    await t.settle();
    const reply = await t.ctl.handleMessage({
      type: 'lists-status',
      listId: OTHER,
      status: 'passive',
    });
    expect(reply.ok).toBe(true);
    expect(t.values.arrived).toEqual([THIRD]);
    // The note failing to change does not undo the choice.
    t.values.failArrived = true;
    await t.ctl.handleMessage({ type: 'lists-status', listId: THIRD, status: 'passive' });
    await t.settle();
    expect(t.values.status).toEqual({ [OTHER]: 'passive', [THIRD]: 'passive' });
    expect(t.values.arrived).toEqual([THIRD]);
    expect(logged).toContain('lists-arrived-note-failed');
  });

  it('a noted list that goes here (deleted elsewhere) leaves the note; one not here yet stays', async () => {
    const t = await setup(lists);
    const LATER = listId('list-later');
    await t.ctl.setStatus(OTHER, 'unloaded');
    await t.ctl.setStatus(LATER, 'unloaded');
    expect(t.values.arrived).toEqual([OTHER, LATER]);
    // As a round applies a deletion from elsewhere; LATER is noted, its list not written yet.
    await t.ctl.editLists((now) => now.filter((list) => list.id !== OTHER));
    expect(t.values.arrived).toEqual([LATER]);
    // A change that takes no list away leaves the note as it is.
    await t.ctl.editLists((now) => now.map((list) => ({ ...list, name: `${list.name}!` })));
    expect(t.values.arrived).toEqual([LATER]);
  });

  it('the note closed in a view: only the lists it named go, and only list ids count', async () => {
    const t = await setup(lists);
    await t.ctl.setStatus(OTHER, 'unloaded');
    await t.ctl.setStatus(THIRD, 'unloaded');
    const reply = await t.ctl.handleMessage({
      type: 'lists-arrived-seen',
      listIds: [OTHER, '__proto__', 42] as ListId[],
    });
    expect(reply.ok).toBe(true);
    expect(t.values.arrived).toEqual([THIRD]);
    // Not a list of ids at all: nothing changes.
    await t.ctl.handleMessage({
      type: 'lists-arrived-seen',
      listIds: 'list-third' as unknown as ListId[],
    });
    expect(t.values.arrived).toEqual([THIRD]);
  });
});

describe('lists controller: a list made private taken out of older backups', () => {
  const PLANS = listId('list-plans');
  // The jobs are in the browser's storage: each test starts without any.
  beforeEach(() => fakeBrowser.reset());
  const lists: ListInfo[] = [
    { id: MAIN_LIST, name: 'Main', archiveSize: 50 },
    { id: PLANS, name: 'Holiday plans', archiveSize: 50 },
  ];
  const inClear = (data: { nodes: TreeNode[]; lists?: ListInfo[] }) =>
    data.nodes.some((n) => n.listId === PLANS) || (data.lists ?? []).some((l) => l.id === PLANS);

  it("this device's backups, pinned ones too, lose the list; the rest and the sealed copy stay", async () => {
    const logged: { kind: string; data?: Record<string, unknown> }[] = [];
    const runs: ListId[] = [];
    const cleanups = storedCleanups({
      places: () => Promise.resolve(['webdav' as const]),
      lists: () => lists.map((l) => (l.id === PLANS ? { ...l, private: true } : l)),
    });
    const t = await setup(lists, {
      log: (kind, data) => logged.push({ kind, ...(data ? { data } : {}) }),
      cleanups,
      // The storage location could not be reached: it waits.
      runCleanups: (listId) => {
        runs.push(listId);
        return Promise.resolve(
          new Map([
            [listId, { changed: 1, failed: 1, notReached: [{ place: 'webdav' as const }] }],
          ]),
        );
      },
    });
    await t.step(async () => {
      addWindow(t.sync().tree, 'mine', MAIN_LIST, null);
      addWindow(t.sync().tree, 'trip', PLANS, null);
    });
    await t.commit.backup();
    await t.commit.backup({ pinned: true });
    await t.ctl.makePrivate(PLANS, true);
    await t.commit.backup();
    const before = await t.store.listBackups();
    const held: boolean[] = [];
    for (const info of before) held.push(inClear((await t.store.getBackup(info.id))!));
    // The ones before it became private (one made with the first change too), not the last.
    expect(held.filter(Boolean)).toHaveLength(before.length - 1);
    const sealedId = before[held.indexOf(false)]!.id;

    const answer = await t.ctl.handleMessage({ type: 'lists-clean-backups', listId: PLANS });

    expect(answer).toEqual({
      ok: true,
      value: { changed: before.length, failed: 1, notReached: [{ place: 'webdav' }] },
    });
    const after = await t.store.listBackups();
    const pins = (infos: typeof before) =>
      Object.fromEntries(infos.map((b) => [b.id, b.pinnedUntil ?? null]));
    expect(pins(after)).toEqual(pins(before));
    expect(Object.values(pins(after)).filter(Boolean)).toHaveLength(1);
    for (const info of after) {
      const data = (await t.store.getBackup(info.id))!;
      expect(inClear(data)).toBe(false);
      expect(data.nodes.some((n) => n.id === 'mine')).toBe(true);
    }
    // The newest held it sealed with its key already, and still does.
    const newest = (await t.store.getBackup(sealedId))!;
    expect(newest.sealed?.map((s) => s.listId)).toEqual([PLANS]);
    // The job: the storage locations switched on wait, the request goes to the other devices;
    // the browser's backups are done. Ids and places only.
    expect(runs).toEqual([PLANS]);
    const job = (await cleanups.jobs())[PLANS];
    expect(job).toEqual({ waiting: ['webdav'], send: expect.any(Number) as number });
    // Counts only in the diagnostic log: nothing of the list.
    const entry = logged.find((l) => l.kind === 'backups-cleaned');
    expect(entry?.data).toEqual({ changed: before.length, failed: 1, waiting: 1 });
    expect(JSON.stringify(logged)).not.toMatch(/Holiday|trip|example\.com|list-plans/);
  });

  // Was a race: a sync round's run took up the job while the request ran and cleaned the
  // storage location; the request's own run found nothing left, and the answer counted only
  // the browser's backups.
  it('a round that cleaned a storage location meanwhile: its backups count in the answer', async () => {
    const cleanups = storedCleanups({
      places: () => Promise.resolve(['webdav' as const]),
      lists: () => [{ id: PLANS, private: true }],
    });
    let soFar = { changed: 5, failed: 1 };
    const t = await setup(lists, {
      log: () => undefined,
      cleanups,
      cleaned: () => soFar,
      runCleanups: async (listId) => {
        // The round's run: one daily backup written without the list, the job done.
        soFar = { changed: soFar.changed + 1, failed: soFar.failed };
        await cleanups.edit((now) => afterRun(now, listId, { browser: false, places: ['webdav'] }));
        // This request's own run: nothing left to do.
        return new Map([[listId, { changed: 0, failed: 0, notReached: [] }]]);
      },
    });
    await t.ctl.makePrivate(PLANS, true);
    vi.spyOn(t.store, 'editBackups').mockResolvedValueOnce({ changed: 2, failed: 0 });
    const answer = await t.ctl.handleMessage({ type: 'lists-clean-backups', listId: PLANS });
    expect(answer).toEqual({ ok: true, value: { changed: 3, failed: 0, notReached: [] } });
  });

  it('without the sync running: the browser’s backups now, the storage locations wait for it', async () => {
    const cleanups = storedCleanups({
      places: () => Promise.resolve(['local' as const, 'server' as const]),
      lists: () => [{ id: PLANS, private: true }],
    });
    const t = await setup(lists, { log: () => undefined, cleanups });
    await t.step(async () => addWindow(t.sync().tree, 'trip', PLANS, null));
    await t.commit.backup();
    await t.ctl.makePrivate(PLANS, true);
    const answer = await t.ctl.handleMessage({ type: 'lists-clean-backups', listId: PLANS });
    expect(answer.ok && answer.value).toMatchObject({
      failed: 0,
      notReached: [{ place: 'local' }, { place: 'server' }],
    });
    for (const info of await t.store.listBackups()) {
      expect(inClear((await t.store.getBackup(info.id))!)).toBe(false);
    }
    expect((await cleanups.jobs())[PLANS]?.waiting).toEqual(['local', 'server']);
  });

  it("the browser's backups cannot be read: they wait too, and are said", async () => {
    const cleanups = storedCleanups({
      places: () => Promise.resolve([]),
      lists: () => [{ id: PLANS, private: true }],
    });
    const t = await setup(lists, { log: () => undefined, cleanups });
    await t.ctl.makePrivate(PLANS, true);
    vi.spyOn(t.store, 'editBackups').mockRejectedValueOnce(new Error('closed'));
    const answer = await t.ctl.handleMessage({ type: 'lists-clean-backups', listId: PLANS });
    expect(answer.ok && answer.value).toMatchObject({ notReached: [{ place: 'browser' }] });
    expect((await cleanups.jobs())[PLANS]?.browser).toBe(true);
  });

  it("one of the browser's backups could not be written: they wait too, and are said", async () => {
    const cleanups = storedCleanups({
      places: () => Promise.resolve([]),
      lists: () => [{ id: PLANS, private: true }],
    });
    const t = await setup(lists, { log: () => undefined, cleanups });
    await t.ctl.makePrivate(PLANS, true);
    vi.spyOn(t.store, 'editBackups').mockResolvedValueOnce({ changed: 2, failed: 1 });
    const answer = await t.ctl.handleMessage({ type: 'lists-clean-backups', listId: PLANS });
    expect(answer.ok && answer.value).toMatchObject({ notReached: [{ place: 'browser' }] });
    expect((await cleanups.jobs())[PLANS]?.browser).toBe(true);
  });

  it('made public again: the job goes at once, so a deletion right after cleans nothing', async () => {
    let isPrivate = true;
    const cleanups = storedCleanups({
      places: () => Promise.resolve(['webdav' as const]),
      lists: () => [{ id: PLANS, private: isPrivate }],
    });
    const t = await setup(lists, { log: () => undefined, cleanups });
    await t.ctl.makePrivate(PLANS, true);
    await t.ctl.handleMessage({ type: 'lists-clean-backups', listId: PLANS });
    expect((await cleanups.jobs())[PLANS]?.waiting).toEqual(['webdav']);
    isPrivate = false;
    await t.ctl.makePrivate(PLANS, false);
    // Nothing of the job is left to clean: a list deleted now went while public.
    expect((await cleanups.jobs())[PLANS]?.waiting).toBeUndefined();
    expect((await cleanups.jobs())[PLANS]?.browser).toBeUndefined();
  });

  it('a list that is not private: its backups are not touched, no job', async () => {
    const t = await setup(lists, { log: () => undefined });
    await t.step(async () => addWindow(t.sync().tree, 'trip', PLANS, null));
    await t.commit.backup();
    const answer = await t.ctl.handleMessage({ type: 'lists-clean-backups', listId: PLANS });
    expect(answer.ok).toBe(false);
    const [info] = await t.store.listBackups();
    expect(inClear((await t.store.getBackup(info!.id))!)).toBe(true);
    expect(await backupCleanupsSetting.getValue()).toEqual({});
  });
});

describe('lists controller: the first list gets an id of its own', () => {
  const FRESH = listId('fresh');
  const first: ListInfo = {
    id: MAIN_LIST,
    name: '',
    private: true,
    openPrivately: true,
    archiveSize: 10,
    updatedAt: 1,
  };
  const other: ListInfo = { id: listId('other'), name: 'Other', archiveSize: 50, updatedAt: 1 };
  const rename = (t: Awaited<ReturnType<typeof setup>>) =>
    t.commit.inQueueAsync(() => t.ctl.renameList(MAIN_LIST, FRESH, 'Device'));
  const raw = async (key: CryptoKey | undefined) => key && codeFromBytes((await exportRaw(key))!);

  /** The background started anew on what is stored: the lists as it finds them. */
  async function startedAnew(t: Awaited<ReturnType<typeof setup>>) {
    const nodes = await t.store.loadNodes();
    const settings: ListSettings = {
      ...listSettings,
      lists: () => Promise.resolve(t.values.lists),
      editLists: () => Promise.resolve(),
      status: () => Promise.resolve(t.values.status),
      editStatus: () => Promise.resolve(),
      defaultList: () => Promise.resolve(t.values.defaultList),
      archiveSize: () => Promise.resolve(50),
    };
    const tree: TreeSync | undefined = undefined;
    const ctl: ListsController = new ListsController({
      commit: { holdAgreed: () => undefined, loadCopies: () => undefined } as unknown as Commit,
      sync: () => tree as unknown as TreeSync,
      store: () => t.store,
      settings,
      keys: t.keys,
      records: t.records,
      log: () => undefined,
    });
    await ctl.load(nodes);
    return { ctl, nodes };
  }

  it('it keeps all its properties, its key and its marks follow, nothing stays under the old id', async () => {
    const t = await setup([first, other]);
    const key = await raw(await t.keys.loadListKey(MAIN_LIST));
    await t.step(async () => addWindow(t.sync().tree, 'mine', MAIN_LIST, null));
    t.values.rekeyed = [MAIN_LIST];
    t.values.collapsed = [MAIN_LIST];
    await hiddenListsSetting.setValue([MAIN_LIST]);
    await defaultPrivateListSetting.setValue(MAIN_LIST);
    t.ctl.defaultPrivateList = MAIN_LIST;
    await rename(t);
    await t.settle();
    expect(t.values.lists).toEqual([
      { ...first, id: FRESH, name: 'Device', updatedAt: expect.any(Number) },
      other,
    ]);
    expect(t.ctl.lists).toEqual(t.values.lists);
    expect(await raw(await t.keys.loadListKey(FRESH))).toBe(key);
    expect(await t.keys.loadListKey(MAIN_LIST)).toBeUndefined();
    expect(t.values.rekeyed).toEqual([FRESH]);
    expect(t.values.collapsed).toEqual([FRESH]);
    expect(t.values.defaultList).toBe(FRESH);
    expect(await hiddenListsSetting.getValue()).toEqual([FRESH]);
    expect(await defaultPrivateListSetting.getValue()).toBe(FRESH);
    expect(t.ctl.listForPrivateWindow()).toBe(FRESH);
    expect((await t.stored()).get('mine')).toMatchObject({ listId: FRESH });
    await hiddenListsSetting.setValue([]);
    await defaultPrivateListSetting.setValue(PRIVATE_LIST);
  });

  it('a private one not loaded here goes along with its parked entries', async () => {
    const t = await setup([first, other]);
    await t.step(async () => addWindow(t.sync().tree, 'mine', MAIN_LIST, null));
    t.values.defaultList = other.id;
    t.ctl.defaultList = other.id;
    t.values.status = { [MAIN_LIST]: 'unloaded' };
    t.ctl.statusChanged(t.values.status);
    await t.settle();
    await rename(t);
    await t.settle();
    expect(t.values.status).toEqual({ fresh: 'unloaded' });
    expect((await t.store.loadParked()).map((p) => [p.listId, p.top])).toEqual([[FRESH, ['mine']]]);
    expect(t.values.lists.find((l) => l.id === FRESH)?.private).toBe(true);
  });

  it('a stop between any two writes leaves its entries in a private list whose key is here', async () => {
    let writes = 0;
    for (let stopAt = 1; ; stopAt++) {
      const t = await setup([first, other]);
      await t.step(async () => addWindow(t.sync().tree, 'mine', MAIN_LIST, null));
      const key = await raw(await t.keys.loadListKey(MAIN_LIST));
      writes = 0;
      // From the write `stopAt` on, nothing is written any more.
      const stopping = (target: object, name: string) => {
        const holder = target as Record<string, (...args: unknown[]) => Promise<unknown>>;
        const write = holder[name]!.bind(target);
        holder[name] = (...args) =>
          ++writes >= stopAt ? Promise.reject(new Error('stopped')) : write(...args);
      };
      for (const name of ['saveListKey', 'clearListKey']) stopping(t.keys, name);
      for (const name of ['save', 'saveWithParked', 'saveLists']) stopping(t.store, name);
      const lists = t.values;
      let stored = lists.lists;
      Object.defineProperty(lists, 'lists', {
        get: () => stored,
        set: (next: ListInfo[]) => {
          if (++writes >= stopAt) throw new Error('stopped');
          stored = next;
        },
      });
      await rename(t).catch(() => undefined);
      const { ctl, nodes } = await startedAnew(t);
      const at = nodes.find((n) => n.id === 'mine')?.listId ?? MAIN_LIST;
      const list = ctl.lists.find((l) => l.id === at);
      expect(list, `stop at ${stopAt}`).toMatchObject({ private: true, openPrivately: true });
      expect(await raw(await t.keys.loadListKey(at)), `stop at ${stopAt}`).toBe(key);
      if (writes < stopAt) break;
    }
    expect(writes).toBeGreaterThan(5);
  });

  it.each([
    ['the folded lists', 'editCollapsed'],
    ['the default list', 'setDefaultList'],
    ['the list of lists', 'lists'],
  ])(
    'a failed write of %s after its entries moved leaves no list more per try',
    async (_, name) => {
      const t = await setup([first, other]);
      await t.step(async () => addWindow(t.sync().tree, 'mine', MAIN_LIST, null));
      t.values.collapsed = [MAIN_LIST];
      let failing = true;
      const settings = t.settings as unknown as Record<string, (...args: unknown[]) => unknown>;
      if (name === 'lists') {
        // Only taking the old id out fails, and the settings report the lists as they are.
        const write = settings.editLists!.bind(settings);
        settings.editLists = async (change) => {
          const next = (change as (now: ListInfo[]) => ListInfo[])(t.values.lists);
          if (failing && !next.some((l) => l.id === MAIN_LIST)) throw new Error('quota');
          await write(change);
        };
      } else {
        const write = settings[name]!.bind(settings);
        settings[name] = (...args) =>
          failing ? Promise.reject(new Error('quota')) : write(...args);
      }
      for (let i = 0; i < 4; i++) {
        failing = i < 3;
        if (!t.values.lists.some((l) => l.id === MAIN_LIST)) break;
        t.ctl.listsChanged(t.values.lists);
        await t.commit.inQueueAsync(() =>
          t.ctl.renameList(MAIN_LIST, listId(`fresh-${i}`), 'Device'),
        );
        await t.settle();
      }
      expect(t.values.lists.map((l) => l.id)).toEqual(['fresh-0', other.id]);
      expect(t.ctl.lists.map((l) => l.id)).toEqual(['fresh-0', other.id]);
      expect((await t.stored()).get('mine')).toMatchObject({ listId: 'fresh-0' });
    },
  );

  /** The lists' sync around the real controller, with one storage location. */
  function synced(t: Awaited<ReturnType<typeof setup>>, storageKey: CryptoKey) {
    const files = new MemoryStore();
    const place: ListPlace = { id: placeId('folder'), store: files, log: new FileLog(files) };
    const listSync = createListSync({
      inQueue: (step) => t.commit.inQueue(step),
      inQueueSaved: (step) => t.commit.inQueueSaved(step),
      follow: () => undefined,
      lists: () => t.ctl.lists,
      editLists: (change) => t.ctl.editLists(change),
      statusOf: (id) => t.ctl.statusOf(id),
      setStatus: (id, value) => t.ctl.setStatus(id, value),
      deleteHere: (id) => t.commit.inQueueAsync(() => t.ctl.deleteList(id)),
      rekeyed: () => t.ctl.rekeyedForRound(),
      rekeyDone: (id) => t.ctl.rekeyDone(id),
      keyChanges: (id) => t.ctl.keyChangeCount(id),
      renameList: (from, to, name) => t.commit.inQueueAsync(() => t.ctl.renameList(from, to, name)),
      log: () => undefined,
      onDevices: () => undefined,
      onJoinRequest: () => undefined,
      onSharedId: () => undefined,
      namespace: t.namespace,
    });
    const device = { id: deviceId('dev-a'), name: 'A', browser: 'Chrome', app: '' };
    const opens = (key: CryptoKey) => openedWith(files.files, key);
    return { files, listSync, round: () => listSync.round([place], storageKey, device), opens };
  }

  it('made private before the first round: nothing of it goes out with the storage key alone', async () => {
    const t = await setup([{ id: MAIN_LIST, name: 'Mine', archiveSize: 50, updatedAt: 1 }, other]);
    await t.step(async () => {
      addWindow(t.sync().tree, 'hidden', MAIN_LIST, null);
      addWindow(t.sync().tree, 'open', other.id, null);
    });
    await t.step(() => t.ctl.makePrivate(MAIN_LIST, true));
    const key = (await t.keys.loadListKey(MAIN_LIST))!;
    const storage = (await generateKey()).key;
    const s = synced(t, storage);
    await s.round();
    await s.round();
    const withStorageKey = await s.opens(storage);
    expect(withStorageKey).toContain('example.com/open');
    expect(withStorageKey).not.toContain('hidden');
    expect(withStorageKey).not.toContain('Mine');
    // With the key the user wrote down, it is all there.
    expect(await s.opens(key)).toContain('example.com/hidden');
    expect(t.values.lists.find((l) => l.name === 'Mine')).toMatchObject({ private: true });
    expect(t.values.rekeyed).toEqual([]);
  });

  it('its key not movable: it keeps its id, nothing of it goes out, the others do, and it is said', async () => {
    const t = await setup([{ ...first, name: 'Mine' }, other]);
    await t.step(async () => {
      addWindow(t.sync().tree, 'hidden', MAIN_LIST, null);
      addWindow(t.sync().tree, 'open', other.id, null);
    });
    const storage = (await generateKey()).key;
    const s = synced(t, storage);
    const save = vi.spyOn(t.keys, 'saveListKey').mockRejectedValue(new Error('full'));
    await s.round();
    expect([...s.listSync.listErrors().keys()]).toEqual([MAIN_LIST]);
    expect(t.values.lists.map((l) => l.id)).toEqual([MAIN_LIST, other.id]);
    expect(await t.keys.loadListKey(MAIN_LIST)).toBeDefined();
    const folders = new Set(
      [...s.files.files.keys()].filter((p) => p.startsWith('lists/')).map((p) => p.split('/')[1]),
    );
    expect([...folders]).toEqual([other.id]);
    // The key gone from here altogether: the same.
    save.mockRestore();
    const key = (await t.keys.loadListKey(MAIN_LIST))!;
    await t.keys.clearListKey(MAIN_LIST);
    await s.round();
    expect([...s.listSync.listErrors().keys()]).toEqual([MAIN_LIST]);
    // Movable again: the next round sends it, sealed with its key.
    await t.keys.saveListKey(MAIN_LIST, key);
    await s.round();
    expect(s.listSync.listErrors().size).toBe(0);
    expect(await s.opens(storage)).not.toContain('hidden');
    expect(await s.opens(key)).toContain('example.com/hidden');
  });
});
