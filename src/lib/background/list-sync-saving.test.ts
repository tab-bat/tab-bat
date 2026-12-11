import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FileLog, MemoryStore } from '../lists/event-log';
import { recordStore } from '../lists/record-store';
import type { RoomEvent } from '../shared/crdt';
import type { ListStatus } from '../settings';
import type { TreeStore } from '../storage/db';
import { openText } from '../sync/format';
import type { ListInfo } from '../tree/lists';
import { Tree } from '../tree/tree';
import { ROOT_ID, type TabNode, type TreeNode, type ListId } from '../tree/types';
import { Commit } from './commit';
import { createListSync, type ListPlace, type ListSync } from './list-sync';
import { listId, deviceId, placeId } from '../tree/test-tree';

const LIST = listId('list-saving');
let run = 0;

beforeEach(() => {
  fakeBrowser.reset();
  run++;
});

/**
 * A device whose tree goes through the real queue into a database that can fail or hang, and
 * that can start again from what the database holds (the tree, the lists' records).
 */
function device(name: string, lists: ListInfo[] = [{ id: LIST, name: 'Holiday' }]) {
  const namespace = `${name}-saving-${run}`;
  let tree = Tree.empty();
  const stored = new Map<string, TreeNode>([[ROOT_ID, structuredClone(tree.root)]]);
  const failing = { saves: 0, hang: false };
  const store = {
    save: (changes: Parameters<TreeStore['save']>[0]) => {
      if (failing.hang) return new Promise<void>(() => undefined);
      if (failing.saves > 0) {
        failing.saves--;
        return Promise.reject(new DOMException('full', 'QuotaExceededError'));
      }
      for (const node of changes.upserts) stored.set(node.id, structuredClone(node));
      for (const id of changes.deletes) stored.delete(id);
      return Promise.resolve();
    },
    addBackup: () => Promise.resolve(),
  } as unknown as TreeStore;
  let known = lists;
  const status = new Map<string, ListStatus>();
  const deleted: string[] = [];
  /** Runs while a deletion from elsewhere is carried out here (the user acts meanwhile). */
  const hooks: { whileDeleting?: () => Promise<void> } = {};
  let commit!: Commit;
  let sync!: ListSync;
  const start = () => {
    commit = new Commit({
      store: () => store,
      sync: () => ({ tree, normalizeLists: () => undefined }),
      broadcast: () => undefined,
      now: () => Date.now(),
      log: () => undefined,
      backupData: () => Promise.reject(new Error('no backups here')),
      backupsKept: () => 10,
      backupIntervalMs: () => Number.MAX_SAFE_INTEGER,
    });
    commit.lastBackupAt = Date.now();
    sync = createListSync({
      inQueue: (step) => commit.inQueue(step),
      inQueueSaved: (step) => commit.inQueueSaved(step),
      follow: () => undefined,
      lists: () => known,
      editLists: (change) => {
        known = change(known);
        return Promise.resolve();
      },
      statusOf: (id) => status.get(id) ?? 'active',
      setStatus: (id, to) => {
        status.set(id, to);
        return Promise.resolve();
      },
      deleteHere: async (id) => {
        const step = hooks.whileDeleting;
        delete hooks.whileDeleting;
        await step?.();
        deleted.push(id);
        known = known.filter((l) => l.id !== id);
        await commit.inQueue((tree) => {
          for (const node of tree.childrenOf(ROOT_ID)) {
            if (node.type === 'window' && node.listId === id) tree.remove(node.id);
          }
        });
      },
      rekeyed: () => Promise.resolve([]),
      keyChanges: () => 0,
      rekeyDone: () => Promise.resolve(),
      renameList: () => Promise.resolve(),
      log: () => undefined,
      onDevices: () => undefined,
      onJoinRequest: () => undefined,
      onSharedId: () => undefined,
      namespace,
    });
  };
  start();
  const self = { id: deviceId(`dev-${name}`), name, browser: 'Chrome', app: '' };
  let settings: Record<string, unknown> = {};
  /** Runs a step with this device's settings in the browser's storage. */
  async function as<T>(step: () => Promise<T>): Promise<T> {
    await fakeBrowser.storage.local.clear();
    await fakeBrowser.storage.local.set(settings);
    try {
      return await step();
    } finally {
      settings = await fakeBrowser.storage.local.get();
    }
  }
  return {
    tree: () => tree,
    stored,
    failing,
    status,
    deleted,
    hooks,
    lists: () => known,
    setLists: (next: ListInfo[]) => (known = next),
    records: recordStore(namespace),
    /** Forgets a list's record as leaving the list does, through the list sync. */
    forget: (id: ListId) => sync.forget(id),
    /** A change by the user, through the queue. */
    edit: (step: (tree: Tree) => void) => commit.inQueue(step),
    round: (places: ListPlace[]) =>
      as(() =>
        sync.round(
          places,
          undefined,
          self,
          places.map((p) => p.id),
        ),
      ),
    /** The background starts again: the tree as the database has it, the records as stored. */
    restart: () => {
      tree = Tree.fromNodes([...stored.values()].map((node) => structuredClone(node)));
      failing.hang = false;
      failing.saves = 0;
      start();
    },
  };
}

type Device = ReturnType<typeof device>;

function addWindow(tree: Tree, id: string, title: string, listId = LIST) {
  tree.insert(
    { id, type: 'window', chromeWindowId: null, createdAt: 0, listId, name: id },
    ROOT_ID,
  );
  tree.insert(
    {
      id: `${id}-tab`,
      type: 'tab',
      chromeTabId: null,
      url: `https://example.com/${id}`,
      title,
      pinned: false,
      active: false,
    },
    id,
  );
}

/** Every event a device sent into the place. */
async function sentBy(store: MemoryStore, d: string): Promise<RoomEvent[]> {
  const events: RoomEvent[] = [];
  for (const [path, text] of store.files) {
    if (!path.includes(`/events/dev-${d}/`)) continue;
    events.push(...(JSON.parse(await openText(undefined, text)) as RoomEvent[]));
  }
  return events;
}

const title = (d: Device, id: string) => {
  const node = d.tree().get(id);
  return node?.type === 'tab' ? node.title : undefined;
};

/** A and B share the list; B then adds a window and renames A's tab. */
async function sharedThenChangedOnB() {
  const store = new MemoryStore();
  const place: ListPlace = { id: placeId('folder'), store, log: new FileLog(store) };
  const a = device('A');
  await a.edit((tree) => addWindow(tree, 'w', 'Hotel'));
  await a.round([place]);
  const b = device('B');
  await b.round([place]);
  expect(title(b, 'w-tab')).toBe('Hotel');
  await b.edit((tree) => {
    addWindow(tree, 'w2', 'Train');
    tree.update<TabNode>('w-tab', { title: 'Hotel by the sea' });
  });
  await b.round([place]);
  return { store, place, a, b };
}

describe('the list record is stored only once the tree is', () => {
  it('a tree save that fails: after a restart nothing from elsewhere goes out as deleted', async () => {
    const { store, place, a, b } = await sharedThenChangedOnB();
    // Every save of this round fails (a full disk), then the background stops.
    a.failing.saves = 100;
    await a.round([place]);
    // In memory here, not in the database.
    expect(a.tree().get('w2')).toBeDefined();
    expect(a.stored.has('w2')).toBe(false);
    a.restart();
    await a.round([place]);
    expect((await sentBy(store, 'A')).filter((e) => e.deleted)).toEqual([]);
    expect(a.tree().get('w2-tab')).toBeDefined();
    expect(title(a, 'w-tab')).toBe('Hotel by the sea');
    await b.round([place]);
    expect(b.tree().get('w2-tab')).toBeDefined();
    expect(title(b, 'w-tab')).toBe('Hotel by the sea');
  });

  it('a tree save that never ends: the record is not stored ahead of it', async () => {
    const { store, place, a, b } = await sharedThenChangedOnB();
    const known = (await a.records.load(LIST))!.known;
    a.failing.hang = true;
    void a.round([place]);
    // The round waits for the tree; whatever it stores meanwhile is no record ahead of it.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect([...(await a.records.load(LIST))!.known.keys()].sort()).toEqual(
      [...known.keys()].sort(),
    );
    a.restart();
    await a.round([place]);
    expect((await sentBy(store, 'A')).filter((e) => e.deleted)).toEqual([]);
    await b.round([place]);
    expect(b.tree().get('w2-tab')).toBeDefined();
    expect(title(b, 'w-tab')).toBe('Hotel by the sea');
  });

  it('a later save that works stores the record as usual', async () => {
    const { store, place, a } = await sharedThenChangedOnB();
    a.failing.saves = 100;
    await a.round([place]);
    a.failing.saves = 0;
    await a.round([place]);
    expect(a.stored.has('w2')).toBe(true);
    expect((await a.records.load(LIST))!.known.has('w2')).toBe(true);
    expect((await sentBy(store, 'A')).filter((e) => e.deleted)).toEqual([]);
  });
});

describe('a list that leaves this device and comes back while the background runs', () => {
  const OTHER: ListInfo = { id: listId('other'), name: 'Other' };

  /**
   * A's list is out; it goes from A (`leave`, or during a round when `leave` sets
   * `whileReading`), comes back read only (its description is still out there) and is
   * switched on again: nothing goes out as deleted, and its entries are back.
   */
  async function leftAndBack(
    leave: (a: Device, hook: { whileReading?: () => void }) => Promise<void>,
  ) {
    const store = new MemoryStore();
    const log = new FileLog(store);
    const hook: { whileReading?: () => void } = {};
    const place: ListPlace = {
      id: placeId('folder'),
      store,
      log: {
        ...log,
        read: async (listId, cursor) => {
          const read = await log.read(listId, cursor);
          const step = hook.whileReading;
          delete hook.whileReading;
          step?.();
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
    const a = device('A', [{ id: LIST, name: 'Holiday' }, OTHER]);
    await a.edit((tree) => addWindow(tree, 'w', 'Hotel'));
    await a.round([place]);
    await leave(a, hook);
    if (hook.whileReading) await a.round([place]);
    expect(a.lists().map((l) => l.id)).toEqual(['other']);
    expect(a.tree().get('w')).toBeUndefined();
    await a.round([place]);
    expect(a.lists().map((l) => l.id)).toContain(LIST);
    // Back like a list new here: not loaded until switched on.
    expect(a.status.get(LIST)).toBe('unloaded');
    a.status.set(LIST, 'active');
    await a.round([place]);
    expect((await sentBy(store, 'A')).filter((e) => e.deleted)).toEqual([]);
    expect(title(a, 'w-tab')).toBe('Hotel');
  }

  it('left: its record goes from memory too', async () => {
    await leftAndBack(async (a) => {
      await a.edit((tree) => tree.remove('w'));
      a.setLists([OTHER]);
      // As leaving does, through the list sync.
      await a.forget(LIST);
    });
  });

  it('deleted while a round runs: its record goes from memory too', async () => {
    await leftAndBack(async (a, hook) => {
      hook.whileReading = () => {
        a.setLists([OTHER]);
        a.tree().remove('w');
      };
    });
  });

  it('a record forgotten only in the database: switched on again, the list is not taken as emptied', async () => {
    await leftAndBack(async (a) => {
      await a.edit((tree) => tree.remove('w'));
      a.setLists([OTHER]);
      // Not through the list sync: its memory still has the record.
      await a.records.forget(LIST);
    });
  });
});

/** A list's description in the place, as written there (public lists, no key). */
async function metaOf(store: MemoryStore, id: string): Promise<Record<string, unknown>> {
  return JSON.parse(await openText(undefined, store.files.get(`lists/${id}/meta.json`)!)) as Record<
    string,
    unknown
  >;
}

/** Every event a device sent for one list. */
async function sentFor(store: MemoryStore, listId: ListId, d: string): Promise<RoomEvent[]> {
  const events: RoomEvent[] = [];
  for (const [path, text] of store.files) {
    if (!path.startsWith(`lists/${listId}/events/dev-${d}/`)) continue;
    events.push(...(JSON.parse(await openText(undefined, text)) as RoomEvent[]));
  }
  return events;
}

describe('a round and the lists changed here meanwhile', () => {
  const OTHER: ListInfo = { id: listId('other'), name: 'Other' };

  it('a list deleted or renamed here while the round deletes another stays as the user left it', async () => {
    const store = new MemoryStore();
    const place: ListPlace = { id: placeId('folder'), store, log: new FileLog(store) };
    const two: ListInfo = { id: listId('two'), name: 'Two', updatedAt: 1 };
    const three: ListInfo = { id: listId('three'), name: 'Three', updatedAt: 1 };
    const a = device('A', [{ id: LIST, name: 'Holiday' }, OTHER]);
    await a.edit((tree) => addWindow(tree, 'w', 'Hotel'));
    await a.round([place]);
    const b = device('B', [two, three]);
    await b.edit((tree) => {
      addWindow(tree, 'w2', 'Second', listId('two'));
      addWindow(tree, 'w3', 'Third', listId('three'));
    });
    await b.round([place]);
    b.status.set(LIST, 'active');
    await b.round([place]);
    expect(title(b, 'w-tab')).toBe('Hotel');
    // A deletes its list; while B follows, the user there deletes one list and renames another.
    a.setLists([OTHER]);
    await a.round([place]);
    const renamed = { ...three, name: 'Three renamed', updatedAt: Date.now() };
    b.hooks.whileDeleting = async () => {
      b.setLists([renamed]);
      await b.edit((tree) => tree.remove('w2'));
    };
    await b.round([place]);
    expect(b.deleted).toEqual([LIST]);
    expect(b.lists()).toEqual([renamed]);
    await b.round([place]);
    expect(b.lists()).toEqual([renamed]);
    // The list deleted by the user goes out as deleted, its entries are not sent as deleted.
    expect((await sentFor(store, listId('two'), 'B')).filter((e) => e.deleted)).toEqual([]);
    expect(await metaOf(store, 'two')).toMatchObject({ deletedAt: expect.any(Number) });
    expect(await metaOf(store, 'three')).toMatchObject({ name: 'Three renamed' });
  });

  it('a deletion mark that could not be written is written later; the list does not come back', async () => {
    /** A place that refuses descriptions for a while (full, read only). */
    class Refusing extends MemoryStore {
      refuse = false;
      override async put(path: string, text: string) {
        if (this.refuse && path.endsWith('/meta.json')) throw new Error('507');
        return super.put(path, text);
      }
    }
    const store = new Refusing();
    const place: ListPlace = { id: placeId('folder'), store, log: new FileLog(store) };
    const a = device('A', [{ id: LIST, name: 'Holiday' }, OTHER]);
    await a.edit((tree) => addWindow(tree, 'w', 'Hotel'));
    await a.round([place]);
    // Deleted here; the mark cannot be written this time.
    a.setLists([OTHER]);
    await a.edit((tree) => tree.remove('w'));
    store.refuse = true;
    await a.round([place]);
    expect(await metaOf(store, LIST)).not.toHaveProperty('deletedAt');
    expect(await a.records.load(LIST)).toBeDefined();
    store.refuse = false;
    await a.round([place]);
    expect(a.lists().map((l) => l.id)).toEqual(['other']);
    expect(await metaOf(store, LIST)).toMatchObject({ deletedAt: expect.any(Number) });
    // Once the mark is out, the record goes.
    expect(await a.records.load(LIST)).toBeUndefined();
    await a.round([place]);
    expect(a.lists().map((l) => l.id)).toEqual(['other']);
    expect((await sentFor(store, LIST, 'A')).filter((e) => e.deleted)).toEqual([]);
  });
});
