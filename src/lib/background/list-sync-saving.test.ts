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
import { ROOT_ID, type TabNode, type TreeNode } from '../tree/types';
import { Commit } from './commit';
import { createListSync, type ListPlace, type ListSync } from './list-sync';

const LIST = 'list-saving';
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
      setLists: (next) => {
        known = next;
        return Promise.resolve();
      },
      statusOf: (id) => status.get(id) ?? 'active',
      setStatus: (id, to) => {
        status.set(id, to);
        return Promise.resolve();
      },
      deleteHere: (id) => {
        deleted.push(id);
        known = known.filter((l) => l.id !== id);
        return Promise.resolve();
      },
      rekeyed: () => Promise.resolve([]),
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
  const self = { id: `dev-${name}`, name, browser: 'Chrome', app: '' };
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
    lists: () => known,
    records: recordStore(namespace),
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

function addWindow(tree: Tree, id: string, title: string) {
  tree.insert(
    { id, type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST, name: id },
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
  const place: ListPlace = { id: 'folder', store, log: new FileLog(store) };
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
