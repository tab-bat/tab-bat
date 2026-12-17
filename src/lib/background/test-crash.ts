/**
 * Devices whose computer can crash, for tests: the tree's database, the lists' records and
 * `storage.local` each go back to a moment of their own, as they are written to the disk
 * independently of each other. The real background (`testBackground`) runs on them. Not used
 * outside tests; the test imports `fake-indexeddb/auto`.
 */
import { own, setOwn } from '../guards';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { ListInfo } from '../tree/lists';
import { deviceId } from '../tree/test-tree';
import type { Tree } from '../tree/tree';
import { ROOT_ID, type ListId, type NodeId, type TabNode } from '../tree/types';
import type { ListPlace } from './list-sync';
import { persisted, testBackground, type TestBackground } from './test-background';

/** What goes back on its own in a crash of the computer. */
export type CrashPart = 'tree' | 'records' | 'settings';

type Rows = Record<string, [IDBValidKey, unknown][]>;

/** One moment of a device's disk. */
export interface Disk {
  tree: Rows;
  records: Rows;
  settings: {
    local: Record<string, unknown>;
    values: Record<string, unknown>;
  };
}

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('request failed'));
  });

async function onDb<T>(name: string, work: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await done(indexedDB.open(name));
  try {
    return await work(db);
  } finally {
    db.close();
  }
}

const readDb = (name: string): Promise<Rows> =>
  onDb(name, async (db) => {
    const rows: Rows = {};
    for (const store of db.objectStoreNames) {
      const from = db.transaction(store).objectStore(store);
      const keys = await done(from.getAllKeys());
      const values = await done(from.getAll());
      setOwn(
        rows,
        store,
        keys.map((key, i) => [key, values[i] as unknown]),
      );
    }
    return rows;
  });

const writeDb = (name: string, rows: Rows): Promise<void> =>
  onDb(name, async (db) => {
    for (const store of db.objectStoreNames) {
      const into = db.transaction(store, 'readwrite').objectStore(store);
      await done(into.clear());
      for (const [key, value] of own(rows, store) ?? []) {
        await done(into.keyPath === null ? into.put(value, key) : into.put(value));
      }
    }
  });

/** A device on a disk of its own, syncing in `places`. */
export async function crashable(name: string, lists: ListInfo[], places: ListPlace[]) {
  const kept = persisted(`crash-${name}`, lists);
  kept.defaultList = lists[0]!.id;
  const device = { id: deviceId(`dev-${name}`), name, browser: 'Chrome', app: '' };
  const treeDb = `test-background-${kept.name}`;
  const recordsDb = `tab-bat-lists-${kept.name}`;
  const errors: unknown[] = [];
  let local: Record<string, unknown> = {};
  let bg!: TestBackground;
  /** Runs a step with this device's `storage.local` in the fake browser. */
  async function as<T>(step: () => Promise<T>): Promise<T> {
    await fakeBrowser.storage.local.clear();
    await fakeBrowser.storage.local.set(local);
    try {
      return await step();
    } finally {
      local = await fakeBrowser.storage.local.get();
    }
  }
  const start = (newSession: boolean) =>
    as(async () => {
      bg = await testBackground({
        persisted: kept,
        ...(places[0] ? { place: places[0] } : {}),
        places,
        device,
        newSession,
        backupIntervalMs: Number.MAX_SAFE_INTEGER,
        onError: (error) => errors.push(error),
      });
    });
  await start(false);
  const tabsOf = (nodeId: NodeId) =>
    bg.state.sync.tree.descendantsOf(nodeId).filter((n): n is TabNode => n.type === 'tab');
  const self = {
    get bg() {
      return bg;
    },
    errors,
    kept,
    as,
    tree: () => bg.state.sync.tree,
    /** A saved window in a list, its tabs named. */
    addWindow: (id: string, listId: ListId, tabs: string[]) =>
      self.edit((tree) => {
        tree.insert(
          { id, type: 'window', chromeWindowId: null, createdAt: 0, listId, name: id },
          ROOT_ID,
        );
        for (const tab of tabs) self.putTab(tree, tab, id);
      }),
    putTab: (tree: Tree, id: string, parentId: string) =>
      tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${id}`,
          title: id,
          pinned: false,
          active: false,
        },
        parentId,
      ),
    /** A change of the tree by the user, saved. */
    edit: (step: (tree: Tree) => void) =>
      as(async () => {
        await bg.commit.inQueue(step);
        await bg.settle();
      }),
    round: () => as(() => bg.round()),
    /** Per list, its windows with their tabs' ids, sorted. */
    content(): Record<string, Record<string, string[]>> {
      const all = new Map<string, Map<string, string[]>>();
      for (const node of bg.state.sync.tree.childrenOf(ROOT_ID)) {
        const list = node.listId ?? 'none';
        const windows = all.get(list) ?? new Map<string, string[]>();
        const tabs = tabsOf(node.id).map((tab) => tab.id);
        all.set(list, windows.set(node.id, tabs.sort()));
      }
      return Object.fromEntries(
        [...all].map(([list, windows]) => [list, Object.fromEntries(windows)]),
      );
    },
    /** The ids of every entry in a list, sorted. */
    in: (listId: ListId): string[] =>
      bg.state.sync.tree
        .childrenOf(ROOT_ID)
        .filter((node) => node.listId === listId)
        .flatMap((node) => [node.id, ...bg.state.sync.tree.descendantsOf(node.id).map((n) => n.id)])
        .sort(),
    lists: () => bg.lists.lists.map((list) => list.id),
    async disk(): Promise<Disk> {
      const { lists: now, status, defaultList, rekeyed, arrived } = kept;
      return structuredClone({
        tree: await readDb(treeDb),
        records: await readDb(recordsDb),
        settings: { local, values: { lists: now, status, defaultList, rekeyed, arrived } },
      });
    },
    /** The computer crashed: each part given is as it was then, the rest as it is now. */
    async crash(to: Partial<Disk> = {}) {
      bg.store.close();
      const { tree, records, settings } = structuredClone(to);
      if (tree) await writeDb(treeDb, tree);
      if (records) await writeDb(recordsDb, records);
      if (settings) {
        local = settings.local;
        Object.assign(kept, settings.values);
      }
      kept.session = {};
      await start(true);
    },
    /** The browser was closed and started again. */
    restart: () => self.crash(),
    /** Only the background stopped and woke again, in the same browser session. */
    async wake() {
      bg.store.close();
      await start(false);
    },
  };
  return self;
}

export type Crashable = Awaited<ReturnType<typeof crashable>>;

/** The parts of a moment that a crash takes back. */
export const only = (disk: Disk, ...parts: CrashPart[]): Partial<Disk> =>
  Object.fromEntries(parts.map((part) => [part, disk[part]]));

/** Every device syncs until all are quiet. */
export async function syncAll(...devices: Crashable[]): Promise<void> {
  for (let i = 0; i < 3; i++) for (const device of devices) await device.round();
}
