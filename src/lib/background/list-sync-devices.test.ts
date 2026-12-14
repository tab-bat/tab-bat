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
import { createListSync, type ListPlace, type ListSyncDeps } from './list-sync';

const LIST = listId('list-shared');
let run = 0;

/** A device with its own tree, lists and databases, on a place shared with others. */
function device(
  name: string,
  place: ListPlace,
  lists: ListInfo[],
  namespace: string,
  cleanups?: ListSyncDeps['cleanups'],
) {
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
    keyChanges: () => 0,
    rekeyDone: () => Promise.resolve(),
    renameList: () => Promise.resolve(),
    log: () => undefined,
    onDevices: () => undefined,
    onJoinRequest: () => undefined,
    onSharedId: () => undefined,
    ...(cleanups ? { cleanups } : {}),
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
    // New here: not loaded, nothing of it read, until loaded (as in the settings).
    expect(b.status.get(LIST)).toBe('unloaded');
    // A record, so that deleting it here counts, but nothing read into it.
    expect((await b.records.load(LIST))?.state.size).toBe(0);
    expect(b.sync.passive()).toEqual([]);
    b.status.set(LIST, 'passive');
    await b.round();
    expect((await b.records.load(LIST))?.state.size).toBeGreaterThan(0);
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

describe('a request to take a private list out of older backups', () => {
  /** What a device's jobs saw: the requests it sent and the newest it took up. */
  function jobs(ask?: number) {
    const seen: string[] = [];
    const sent: { at: number; hlc: string }[] = [];
    let send = ask;
    return {
      seen,
      sent,
      deps: {
        toSend: () => Promise.resolve(send),
        sent: (_id: unknown, at: number, hlc: string) => {
          sent.push({ at, hlc });
          send = undefined;
          return Promise.resolve();
        },
        seen: (_id: unknown, newest: string) => {
          seen.push(newest);
          return Promise.resolve();
        },
      },
    };
  }

  it('goes out sealed with the list’s events; a newer version takes it up, an older one passes it on unseen', async () => {
    const store = new MemoryStore();
    const place: ListPlace = { id: placeId('folder'), store, log: new FileLog(store) };
    run++;
    const secret: ListInfo = { id: LIST, name: 'Holiday', private: true };
    const asking = jobs(42);
    const taking = jobs();
    const a = device('A', place, [secret], `a${run}`, asking.deps);
    const b = device('B', place, [], `b${run}`, taking.deps);
    // An older version: knows nothing of requests.
    const old = device('C', place, [], `c${run}`);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST, name: 'Hol' },
      ROOT_ID,
    );
    const key = (await generateKey()).key;
    await a.keys.saveListKey(LIST, key);
    await b.keys.saveListKey(LIST, key);
    await old.keys.saveListKey(LIST, key);

    await a.round();
    expect(asking.sent).toEqual([{ at: 42, hlc: expect.any(String) as string }]);
    // Sealed: nothing of it in the clear in the storage location.
    expect([...store.files.values()].join()).not.toContain('backupCleanupAt');
    // Sent once: the next round sends nothing more.
    const packs = (await a.records.load(LIST))!.seq;
    await a.round();
    expect((await a.records.load(LIST))!.seq).toBe(packs);

    for (const device of [b, old]) {
      await device.round();
      device.status.set(LIST, 'active');
      await device.round();
      // In the tree as A has it: the window, never the request.
      expect([...device.tree.all()].map((n) => n.id).sort()).toEqual([ROOT_ID, 'w']);
    }
    expect(taking.seen.at(-1)).toBe(asking.sent[0]!.hlc);
    // The older version keeps it in the list's state and sends nothing of its own: not as
    // deleted, not as anything.
    const kept = (await old.records.load(LIST))!;
    expect([...kept.state.values()].some((n) => 'backupCleanupAt' in n.fields)).toBe(true);
    expect(kept.seq).toBe(0);
    // Snapshots pass it on: with the packs tidied away, a device new to the list takes it up
    // from them.
    expect([...store.files.keys()].some((path) => path.includes('/snapshots/'))).toBe(true);
    for (const path of [...store.files.keys()]) {
      if (path.includes('/events/')) store.files.delete(path);
    }
    const late = jobs();
    const fresh = device('D', place, [], `d${run}`, late.deps);
    await fresh.keys.saveListKey(LIST, key);
    await fresh.round();
    fresh.status.set(LIST, 'passive');
    await fresh.round();
    expect(late.seen.at(-1)).toBe(asking.sent[0]!.hlc);
    expect(a.tree.get('w')).toBeDefined();
  });

  it('is taken up and sent by a device where the list is private with its key and not loaded', async () => {
    // Was a bug: a list not loaded was not read at all, so its device neither took up a
    // removal asked for elsewhere nor sent one asked for here, and nothing said so.
    const store = new MemoryStore();
    const place: ListPlace = { id: placeId('folder'), store, log: new FileLog(store) };
    run++;
    const secret: ListInfo = { id: LIST, name: 'Holiday', private: true };
    const asking = jobs();
    const taking = jobs();
    const a = device('A', place, [secret], `a${run}`, asking.deps);
    const b = device('B', place, [], `b${run}`, taking.deps);
    a.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST, name: 'Hol' },
      ROOT_ID,
    );
    const key = (await generateKey()).key;
    await a.keys.saveListKey(LIST, key);
    await b.keys.saveListKey(LIST, key);
    await a.round();
    await b.round();
    expect(b.status.get(LIST)).toBe('unloaded');
    expect(taking.seen).toEqual([]);

    // Asked for on A (the same device and databases, the background started anew) while the
    // list is not loaded there: it goes out all the same.
    const sentBy = jobs(42);
    const a2 = device('A', place, [secret], `a${run}`, sentBy.deps);
    a2.status.set(LIST, 'unloaded');
    await a2.round();
    expect(sentBy.sent).toEqual([{ at: 42, hlc: expect.any(String) as string }]);

    // B, the list still not loaded, takes it up; nothing of it goes into its tree, and B
    // writes nothing of its own.
    await b.round();
    expect(b.status.get(LIST)).toBe('unloaded');
    expect(taking.seen.at(-1)).toBe(sentBy.sent[0]!.hlc);
    expect([...b.tree.all()].map((n) => n.id)).toEqual([ROOT_ID]);
    expect((await b.records.load(LIST))!.seq).toBe(0);
  });

  it('a public list not loaded is not read', async () => {
    const { a, b } = setup();
    await a.round();
    await b.round();
    await b.round();
    expect(b.status.get(LIST)).toBe('unloaded');
    expect((await b.records.load(LIST))!.cursors).toEqual({});
  });

  it('one that could not be noted is looked for again in the next round, with nothing new', async () => {
    // Was a bug: looked for only in a round that read something new, so a request whose job
    // could not be stored waited for the list's next change, for a quiet list maybe never.
    const store = new MemoryStore();
    const place: ListPlace = { id: placeId('folder'), store, log: new FileLog(store) };
    run++;
    const asking = jobs(42);
    const noted: string[] = [];
    let failing = true;
    const a = device(
      'A',
      place,
      [{ id: LIST, name: 'Holiday', private: true }],
      `a${run}`,
      asking.deps,
    );
    const b = device('B', place, [], `b${run}`, {
      ...jobs().deps,
      seen: (_id: unknown, newest: string) => {
        if (failing) return Promise.reject(new Error('storage closed'));
        noted.push(newest);
        return Promise.resolve();
      },
    });
    const key = (await generateKey()).key;
    await a.keys.saveListKey(LIST, key);
    await b.keys.saveListKey(LIST, key);
    await a.round();
    await b.round();
    // New here: not loaded; read only once chosen.
    b.status.set(LIST, 'passive');
    await b.round();
    expect(noted).toEqual([]);
    const seq = (await b.records.load(LIST))!.cursors;
    failing = false;
    await b.round();
    // Nothing new was read, and the request is noted all the same.
    expect((await b.records.load(LIST))!.cursors).toEqual(seq);
    expect(noted).toEqual([asking.sent[0]!.hlc]);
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
 * arrive not loaded. What the sync says to close, the browser closes.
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
    // Device a asks once, in its third round, to take the shared list out of older backups:
    // the request travels with the list's events through everything the run does.
    let rounds = 0;
    let asked = false;
    const cleanups: ListSyncDeps['cleanups'] = {
      toSend: () => Promise.resolve(name === 'a' && rounds >= 3 && !asked ? world.wall : undefined),
      sent: () => {
        asked = true;
        return Promise.resolve();
      },
      seen: () => {
        if (name !== 'a') requestsSeen.add(name);
        return Promise.resolve();
      },
    };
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
        keyChanges: () => 0,
        rekeyDone: () => Promise.resolve(),
        renameList: () => Promise.resolve(),
        log: () => undefined,
        onDevices: () => undefined,
        onJoinRequest: () => undefined,
        onSharedId: () => undefined,
        cleanups,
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
        rounds++;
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

/** The devices that took up device a's request to take the list out of older backups. */
const requestsSeen = new Set<string>();

describe('nothing lost', () => {
  const fast = [1, 42, 2026];
  for (const seed of seeds(fast)) {
    it(
      `devices agree and lack nothing, whatever the places and users do (seed ${seed})`,
      async () => {
        requestsSeen.clear();
        const outcome = await runNothingLost(syncing, { seed });
        expect(outcome.problems, report(outcome)).toEqual([]);
        // The request went through it too, and reached other devices.
        if (fast.includes(seed)) expect(requestsSeen.size).toBeGreaterThan(0);
      },
      TIMEOUT,
    );
  }
});
