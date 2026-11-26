import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FileLog, MemoryStore } from '../lists/event-log';
import { recordDb, recordStore } from '../lists/record-store';
import type { ListRecord } from '../lists/replica';
import type { RoomEvent } from '../shared/crdt';
import {
  closeInBrowser,
  report,
  runNothingLost,
  seeds,
  TIMEOUT,
  SHARED_LIST,
  type Layer,
} from '../test/nothing-lost';
import { listId, deviceId, placeId } from '../tree/test-tree';
import type { ListStatus } from '../settings';
import { generateKey, openText } from '../sync/format';
import { keyStore } from '../sync/keystore';
import type { ListInfo } from '../tree/lists';
import { Tree } from '../tree/tree';
import { ROOT_ID, type TreeNode, type WindowNode } from '../tree/types';
import { createListSync, type ListPlace } from './list-sync';

const LIST = listId('list-shared');
let run = 0;

/** A device with its own tree, lists and databases, on a place shared with others. */
function device(name: string, place: ListPlace, lists: ListInfo[], namespace: string) {
  const tree = Tree.empty();
  let known = lists;
  const status = new Map<string, ListStatus>();
  const sync = createListSync({
    inQueue: (step) => Promise.resolve(step(tree)),
    inQueueSaved: (step) => Promise.resolve({ value: step(tree), saved: true }),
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
    deleteHere: (id) => {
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
  const self = { id: deviceId(`dev-${name}`), name, browser: 'Chrome', app: '' };
  return {
    tree,
    sync,
    lists: () => known,
    round: () => sync.round([place], undefined, self),
    records: recordStore(namespace),
    keys: keyStore(namespace),
    status,
  };
}

function setup({ secret = false } = {}) {
  const store = new MemoryStore();
  const place: ListPlace = { id: placeId('folder'), store, log: new FileLog(store) };
  run++;
  const a = device(
    'A',
    place,
    [{ id: LIST, name: 'Holiday', ...(secret ? { private: true } : {}) }],
    `a${run}`,
  );
  const b = device('B', place, [], `b${run}`);
  a.tree.insert(
    { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST, name: 'Holiday' },
    ROOT_ID,
  );
  a.tree.insert(
    {
      id: 't',
      type: 'tab',
      chromeTabId: null,
      url: 'https://example.com',
      title: 'Hotel',
      pinned: false,
      active: false,
    },
    'w',
  );
  return { a, b, store };
}

describe('several devices in one test, each with its own databases', () => {
  it('a list goes from one device to the other; each keeps its own record', async () => {
    const { a, b } = setup();
    await a.round();
    expect(await a.records.load(LIST)).toBeDefined();
    expect(await b.records.load(LIST)).toBeUndefined();
    await b.round();
    expect(b.lists().map((l) => l.id)).toContain(LIST);
    expect(await b.records.load(LIST)).toBeDefined();
    // New here: read only, until loaded (as in the settings).
    expect(JSON.stringify(b.sync.passive())).toContain('Hotel');
    b.status.set(LIST, 'active');
    await b.round();
    expect([...b.tree.all()].some((n) => n.type === 'tab' && n.title === 'Hotel')).toBe(true);
  });

  it("a private list's key stays on its device; the other cannot read the list", async () => {
    const { a, b } = setup({ secret: true });
    await a.keys.saveListKey(LIST, (await generateKey()).key);
    await a.round();
    await b.round();
    expect(await b.keys.loadListKey(LIST)).toBeUndefined();
    expect(b.tree.get('t')).toBeUndefined();
    // With the key, the same device can.
    await b.keys.saveListKey(LIST, (await a.keys.loadListKey(LIST))!);
    await b.round();
    expect(b.lists().map((l) => l.id)).toContain(LIST);
    b.status.set(LIST, 'active');
    await b.round();
    expect([...b.tree.all()].some((n) => n.type === 'tab' && n.title === 'Hotel')).toBe(true);
  });

  it("the device's note does not name the open windows of a private list", async () => {
    for (const secret of [false, true]) {
      const { a, store } = setup({ secret });
      if (secret) await a.keys.saveListKey(LIST, (await generateKey()).key);
      a.tree.update<WindowNode>('w', { chromeWindowId: 5 });
      await a.round();
      // What anyone with the storage key reads (here there is none).
      const note = JSON.parse(
        await openText(undefined, store.files.get('devices/dev-A.json')!, {
          context: 'presence|dev-A',
        }),
      );
      expect(note.open, String(secret)).toEqual(secret ? [] : ['w']);
    }
  });
});

/** What a device of the list sync keeps, to come back to it old. */
interface SavedDevice {
  nodes: TreeNode[];
  lists: ListInfo[];
  status: [string, ListStatus][];
  settings: Record<string, unknown>;
  record: ListRecord | undefined;
}

/**
 * The background's list sync on each device in the "nothing lost" harness: its own tree,
 * lists, databases and settings; a folder copied by a sync program and a shared place that
 * fails now and then. The shared list and a list of its own are active; the others' own lists
 * arrive read only. What the sync says to close, the browser closes.
 */
const syncing: Layer = {
  name: 'list sync',
  list: SHARED_LIST,
  ownLists: true,
  open: true,
  places: true,
  create(name, world) {
    run++;
    const namespace = `nothing-lost-${name}${run}`;
    let tree = Tree.empty();
    let lists: ListInfo[] = [
      { id: SHARED_LIST, name: 'Shared' },
      { id: listId(`own-${name}`), name: `Own ${name}` },
    ];
    let status = new Map<string, ListStatus>();
    let settings: Record<string, unknown> = {};
    const folder = world.folder.copy(name);
    const places: ListPlace[] = [
      { id: placeId('folder'), store: folder, log: new FileLog(folder) },
      { id: placeId('dav'), store: world.dav, log: new FileLog(world.dav) },
    ];
    const make = () =>
      createListSync({
        inQueue: (step) => Promise.resolve(step(tree)),
        inQueueSaved: (step) => Promise.resolve({ value: step(tree), saved: true }),
        follow: (applied) => closeInBrowser(tree, applied.close),
        lists: () => lists,
        editLists: (change) => {
          lists = change(lists);
          return Promise.resolve();
        },
        statusOf: (id) => status.get(id) ?? 'active',
        setStatus: (id, to) => {
          status.set(id, to);
          return Promise.resolve();
        },
        deleteHere: (id) => {
          lists = lists.filter((l) => l.id !== id);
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
    let sync = make();
    const self = { id: deviceId(name), name, browser: 'Chrome', app: '' };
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
    const database = recordDb(namespace);
    return Promise.resolve({
      name,
      get tree() {
        return tree;
      },
      async round() {
        await as(() => sync.round(places, undefined, self));
      },
      async record() {
        const record = await database.load(SHARED_LIST);
        return record && { cursors: record.cursors, state: record.state, ahead: record.ahead };
      },
      async save() {
        const saved: SavedDevice = {
          nodes: [...tree.all()],
          lists,
          status: [...status],
          settings,
          record: await database.load(SHARED_LIST),
        };
        return structuredClone(saved);
      },
      async restore(saved) {
        // The device as it was: its tree, lists, settings and record; the background starts.
        const old = structuredClone(saved as SavedDevice);
        tree = Tree.fromNodes(old.nodes);
        lists = old.lists;
        status = new Map(old.status);
        settings = old.settings;
        if (old.record) await database.save(old.record);
        else await database.forget(SHARED_LIST);
        sync = make();
      },
      async restart() {
        // What the background had in memory is gone; what it stored stays (the tree here is
        // saved at every step, the settings are as the abandoned round left them).
        settings = await fakeBrowser.storage.local.get();
        sync = make();
      },
      async removed(member) {
        // Removed by the user on one device; the others learn it from the places.
        if (name === 'a') await as(() => sync.removeDevice(deviceId(member)));
      },
    });
  },
  openPack: async (data) => JSON.parse(await openText(undefined, data)) as RoomEvent[],
  dispose: () => fakeBrowser.storage.local.clear(),
};

describe('nothing lost', () => {
  for (const seed of seeds([1, 42, 2026])) {
    it(
      `devices agree and lack nothing, whatever the places and users do (seed ${seed})`,
      async () => {
        const outcome = await runNothingLost(syncing, { seed });
        expect(outcome.problems, report(outcome)).toEqual([]);
      },
      TIMEOUT,
    );
  }
});
