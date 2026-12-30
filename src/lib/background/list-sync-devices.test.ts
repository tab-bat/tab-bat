import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FileLog, MemoryStore } from '../lists/event-log';
import { recordDb, recordStore } from '../lists/record-store';
import type { ListRecord, PlaceId } from '../lists/replica';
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
import { ROOT_ID, type ListId, type TreeNode, type WindowNode } from '../tree/types';
import { openedWith } from '../test/opened-with';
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
  const rekeyed = new Set<ListId>();
  const logged: string[] = [];
  const make = () => createListSync(deps);
  const deps: ListSyncDeps = {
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
    rekeyed: () => Promise.resolve([...rekeyed]),
    keyChanges: () => 0,
    rekeyDone: (id) => {
      rekeyed.delete(id);
      return Promise.resolve();
    },
    renameList: () => Promise.resolve(),
    log: (kind) => logged.push(kind),
    onDevices: () => undefined,
    onJoinRequest: () => undefined,
    onSharedId: () => undefined,
    ...(cleanups ? { cleanups } : {}),
    namespace,
  };
  let sync = make();
  const self = { id: deviceId(`dev-${name}`), name, browser: 'Chrome', app: '' };
  return {
    self,
    tree,
    sync,
    logged,
    setLists: (next: ListInfo[]) => (known = next),
    /** The lists' sync as it runs now (`restart`). */
    now: () => sync,
    /** The background started anew: only what is stored is left. */
    restart: () => (sync = make()),
    /** A new key for the list, as the settings make it: private from now on. */
    newKey: async (list: ListInfo) => {
      const { key } = await generateKey();
      await keyStore(namespace).saveListKey(list.id, key);
      known = known.map((l) => (l.id === list.id ? { ...l, ...list, private: true } : l));
      rekeyed.add(list.id);
      return key;
    },
    /** The list public again, as the settings make it; its key stays for the proof. */
    makePublic: (updatedAt: number) => {
      known = known.map((l) => {
        const next = { ...l, updatedAt };
        delete next.private;
        delete next.openPrivately;
        rekeyed.add(l.id);
        return next;
      });
    },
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

describe('a list given a key of its own while another device is behind', () => {
  const EVENTS = `lists/${LIST}/events`;
  const KEYS = ['lockedLists', 'lockedListsAt', 'listsRekeyWaiting'];

  /**
   * Two devices with the same list in one storage location with encryption, each with the
   * settings a round keeps of its own; `held`: runs once, at the next access to the list's
   * events, before it is answered.
   */
  async function two({ secret = false } = {}) {
    const store = new MemoryStore();
    let held: (() => Promise<unknown>) | undefined;
    const gets: string[] = [];
    const shared = Object.assign(Object.create(store) as MemoryStore, {
      list: async (path: string) => {
        const step = path.startsWith(EVENTS) ? held : undefined;
        if (step) {
          held = undefined;
          await step();
        }
        return store.list(path);
      },
      get: (path: string) => {
        gets.push(path);
        return store.get(path);
      },
    });
    const place: ListPlace = { id: placeId('folder'), store: shared, log: new FileLog(shared) };
    run++;
    const list: ListInfo = { id: LIST, name: 'Holiday', updatedAt: 1 };
    const lists = [secret ? { ...list, private: true } : list];
    const storageKey = (await generateKey()).key;
    const devices = ['X', 'Y'].map((name) => device(name, place, lists, `behind-${name}-${run}`));
    const [x, y] = devices as [ReturnType<typeof device>, ReturnType<typeof device>];
    let first: CryptoKey | undefined;
    if (secret) {
      first = (await generateKey()).key;
      for (const d of [x, y]) await d.keys.saveListKey(LIST, first);
    }
    const kept = new Map<unknown, Record<string, unknown>>();
    const local = fakeBrowser.storage.local;
    /** A round of one device, with its own settings; also inside a round of the other. */
    const round = async (
      d: typeof x,
      places: ListPlace[] = [place],
      configured = places.map((p) => p.id),
    ) => {
      const outer = await local.get(KEYS);
      await local.remove(KEYS);
      await local.set(kept.get(d) ?? {});
      try {
        await d.now().round(places, storageKey, { ...d.self, name: '' }, configured);
      } finally {
        kept.set(d, await local.get(KEYS));
        await local.remove(KEYS);
        await local.set(outer);
      }
    };
    x.tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST, name: 'Trip' },
      ROOT_ID,
    );
    const add = (d: typeof x, id: string) =>
      d.tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${id}`,
          title: id,
          pinned: false,
          active: false,
        },
        'w',
      );
    add(x, 'hotel');
    await round(x);
    await round(y);
    await round(x);
    expect(y.tree.get('hotel')).toBeDefined();
    return {
      ...{ x, y, store, storageKey, first, round, add, gets, place },
      /** The settings a round of this device finds, as a version before left them. */
      settings: (d: typeof x, values: Record<string, unknown>) =>
        kept.set(d, { ...kept.get(d), ...values }),
      hold: (step: () => Promise<unknown>) => (held = step),
      changed: { ...list, updatedAt: 1000 },
    };
  }

  it('made private while its round runs: nothing goes back with the storage key alone', async () => {
    const t = await two();
    t.add(t.y, 'late');
    let key: CryptoKey;
    t.hold(async () => {
      key = await t.x.newKey(t.changed);
      await t.round(t.x);
    });
    await t.round(t.y);
    for (let i = 0; i < 3; i++) {
      await t.round(t.x);
      await t.round(t.y);
    }
    const open = await openedWith(t.store.files, t.storageKey);
    expect(open).not.toContain('hotel');
    expect(open).not.toContain('late');
    expect(open).not.toContain('Holiday');
    expect(await openedWith(t.store.files, key!)).toContain('hotel');
    // What the other device has is still there, and goes out once it has the key.
    expect(t.y.tree.get('late')).toBeDefined();
    await t.y.keys.addPendingListKey(key!);
    await t.round(t.y);
    await t.round(t.x);
    expect(t.x.tree.get('late')).toBeDefined();
    expect(await openedWith(t.store.files, t.storageKey)).not.toContain('late');
  });

  it('a new key for a private list: nothing goes back sealed with the key of before', async () => {
    const t = await two({ secret: true });
    t.add(t.y, 'late');
    let key: CryptoKey;
    t.hold(async () => {
      key = await t.x.newKey(t.changed);
      await t.round(t.x);
    });
    await t.round(t.y);
    await t.round(t.x);
    await t.round(t.y);
    expect(await openedWith(t.store.files, t.first)).toBe('');
    // With the new key entered, what waited here goes out sealed with that one only.
    await t.y.keys.addPendingListKey(key!);
    await t.round(t.y);
    expect(await openedWith(t.store.files, t.first)).toBe('');
    await t.round(t.x);
    expect(t.x.tree.get('late')).toBeDefined();
  });

  it('a stop right after the new key opened the list: what waited is still sealed anew', async () => {
    const t = await two({ secret: true });
    t.add(t.y, 'late');
    let key: CryptoKey;
    t.hold(async () => {
      key = await t.x.newKey(t.changed);
      await t.round(t.x);
    });
    await t.round(t.y);
    await t.round(t.y);
    await t.y.keys.addPendingListKey(key!);
    // The round ends as it stores that no list is locked any more.
    const local = fakeBrowser.storage.local;
    const set = local.set.bind(local);
    const stopped = vi.spyOn(local, 'set').mockImplementation((items) => {
      const locked = (items as { lockedLists?: unknown[] }).lockedLists;
      return locked?.length === 0 ? Promise.reject(new Error('stopped')) : set(items);
    });
    await expect(t.round(t.y)).rejects.toThrow('stopped');
    stopped.mockRestore();
    t.y.restart();
    await t.round(t.y);
    expect(await openedWith(t.store.files, t.first)).toBe('');
    await t.round(t.x);
    expect(t.x.tree.get('late')).toBeDefined();
  });

  it.each([
    ['after it was locked', true],
    ['before it was locked', false],
  ])(
    'the record cannot be stored as the new key opens the list, entered %s: what waited is not sent as it is',
    async (_, lockedFirst) => {
      const t = await two({ secret: true });
      // Sealed with the key of before, and not out: the place takes no packs just then.
      t.add(t.y, 'late');
      const append = t.place.log.append.bind(t.place.log);
      t.place.log.append = () => Promise.reject(new Error('503'));
      await t.round(t.y);
      t.place.log.append = append;
      const key = await t.x.newKey(t.changed);
      await t.round(t.x);
      if (lockedFirst) await t.round(t.y);
      await t.y.keys.addPendingListKey(key);
      const { put } = IDBObjectStore.prototype;
      let failed = 0;
      const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
        this: IDBObjectStore,
        ...args
      ) {
        if (failed === 0 && (args[0] as Partial<ListRecord> | undefined)?.listId === LIST) {
          failed++;
          throw new DOMException('full', 'QuotaExceededError');
        }
        return put.apply(this, args);
      });
      await t.round(t.y);
      full.mockRestore();
      expect(failed).toBe(1);
      expect(t.y.logged).toContain('list-error');
      expect(t.y.now().listErrors().has(LIST)).toBe(true);
      expect(await openedWith(t.store.files, t.first)).toBe('');
      await t.round(t.y);
      expect(await openedWith(t.store.files, t.first)).toBe('');
      await t.round(t.x);
      expect(t.x.tree.get('late')).toBeDefined();
    },
  );

  it('databases lost, the key entered again: what this device wrote last comes back', async () => {
    const t = await two({ secret: true });
    for (const id of ['late1', 'late2']) {
      t.add(t.y, id);
      await t.round(t.y);
    }
    // The same device with its settings, but its records, keys and tree gone.
    const list = { ...t.changed, updatedAt: 1, private: true };
    const again = device('Y', t.place, [list], `behind-Y-again-${run}`);
    await t.round(again);
    expect(again.tree.get('hotel')).toBeUndefined();
    await again.keys.addPendingListKey(t.first!);
    for (let i = 0; i < 4; i++) await t.round(again);
    for (const id of ['hotel', 'late1', 'late2']) expect(again.tree.get(id)).toBeDefined();
    // Nor taken out of the storage location: a device that comes later still gets them.
    await t.round(t.x);
    await t.round(t.x);
    for (const id of ['late1', 'late2']) expect(t.x.tree.get(id)).toBeDefined();
  });

  it.each([
    ['after it was locked', true],
    ['before it was locked', false],
  ])(
    'made private elsewhere, renamed here %s, then its key entered: private everywhere, with the new name',
    async (_, lockedFirst) => {
      const t = await two();
      const key = await t.x.newKey({ ...t.changed, openPrivately: true });
      t.add(t.x, 'late');
      await t.round(t.x);
      if (lockedFirst) await t.round(t.y);
      t.y.setLists([{ ...t.y.lists()[0]!, name: 'Renamed', updatedAt: 2000 }]);
      if (!lockedFirst) await t.round(t.y);
      expect(t.y.now().locked()).toEqual([LIST]);
      await t.y.keys.addPendingListKey(key);
      for (let i = 0; i < 3; i++) {
        await t.round(t.y);
        await t.round(t.x);
      }
      for (const d of [t.x, t.y]) {
        expect(d.lists()).toMatchObject([{ private: true, openPrivately: true, name: 'Renamed' }]);
        expect(d.now().locked()).toEqual([]);
        expect(d.tree.get('late')).toBeDefined();
      }
      const open = await openedWith(t.store.files, t.storageKey);
      for (const text of ['hotel', 'late', 'Renamed']) expect(open).not.toContain(text);
      expect(await openedWith(t.store.files, key)).toContain('late');
    },
  );

  it('its key entered before it was ever locked here: private as well', async () => {
    const t = await two();
    const key = await t.x.newKey(t.changed);
    await t.round(t.x);
    t.y.setLists([{ ...t.y.lists()[0]!, name: 'Renamed', updatedAt: 2000 }]);
    await t.y.keys.addPendingListKey(key);
    for (let i = 0; i < 2; i++) {
      await t.round(t.y);
      await t.round(t.x);
    }
    expect(t.x.lists()).toMatchObject([{ private: true, name: 'Renamed' }]);
    expect(await openedWith(t.store.files, t.storageKey)).not.toContain('hotel');
  });

  /** A second storage location beside the one both devices use. */
  const withSecond = (first: ListPlace) => {
    const store = new MemoryStore();
    const second: ListPlace = { id: placeId('second'), store, log: new FileLog(store) };
    const both = [first, second];
    return { second, both, ids: both.map((p) => p.id) };
  };

  it.each([
    ['here', true],
    ['on another device', false],
  ])(
    'made private in one place, a new name given %s out in the other: private with its key',
    async (_, here) => {
      const t = await two();
      const { second, both, ids } = withSecond(t.place);
      await t.round(t.y, both);
      const key = await t.x.newKey(t.changed);
      t.add(t.x, 'late');
      await t.round(t.x);
      const before = t.y.lists()[0]!;
      t.y.setLists([{ ...before, name: 'Renamed', updatedAt: 2000 }]);
      await t.round(t.y, [second], ids);
      // As if another device had sent it: here the list is as before.
      if (!here) t.y.setLists([before]);
      await t.y.keys.addPendingListKey(key);
      for (let i = 0; i < 3; i++) {
        await t.round(t.y, both);
        await t.round(t.x);
      }
      for (const d of [t.x, t.y]) {
        expect(d.lists()[0]!.private).toBe(true);
        expect(d.now().locked()).toEqual([]);
        expect(d.tree.get('late')).toBeDefined();
      }
      expect(await openedWith(t.store.files, t.storageKey)).not.toContain('late');
      const { files } = second.store as MemoryStore;
      expect(await openedWith(files, t.storageKey)).not.toContain('late');
      expect(await openedWith(files, t.storageKey)).not.toContain('Renamed');
      expect(await openedWith(files, key)).toContain('late');
    },
  );

  it.each([
    ['', false],
    [', renamed here', true],
  ])(
    'made public again in one place, an older private description in the other%s: public',
    async (_, renamed) => {
      const t = await two();
      const { both, ids } = withSecond(t.place);
      await t.round(t.x, both);
      const key = await t.x.newKey(t.changed);
      await t.round(t.x, both);
      t.x.makePublic(3000);
      t.add(t.x, 'late');
      await t.round(t.x, [t.place], ids);
      if (renamed) t.y.setLists([{ ...t.y.lists()[0]!, name: 'Renamed', updatedAt: 4000 }]);
      await t.y.keys.addPendingListKey(key);
      for (let i = 0; i < 3; i++) {
        await t.round(t.y, both);
        await t.round(t.x, both);
      }
      for (const d of [t.x, t.y]) {
        expect(d.lists()[0]!.private).toBeUndefined();
        expect(d.lists()[0]!.name).toBe(renamed ? 'Renamed' : 'Holiday');
        expect(d.now().locked()).toEqual([]);
      }
      expect(t.y.tree.get('late')).toBeDefined();
    },
  );

  /** A round of Y that stops for good at one step; only what is stored by then is left. */
  const stopped = async (
    t: Awaited<ReturnType<typeof two>>,
    places: ListPlace[],
    ids: PlaceId[],
    reached: Promise<unknown>,
  ) => {
    const { local } = fakeBrowser.storage;
    void t.y.now().round(places, t.storageKey, { ...t.y.self, name: '' }, ids);
    await reached;
    t.settings(t.y, await local.get(KEYS));
    await local.remove(KEYS);
    t.y.restart();
  };
  /** A place that never answers when its lists are read, and when it was asked. */
  const silent = (place: ListPlace) => {
    let asked = () => {};
    const reached = new Promise<void>((done) => (asked = done));
    const list = () => {
      asked();
      return new Promise<never>(() => {});
    };
    return {
      reached,
      place: { ...place, store: Object.assign(Object.create(place.store), { list }) },
    };
  };

  it.each([
    ['', false],
    [', a new name out in the other place', true],
  ])(
    'stopped right after the entered key was kept, never locked here%s: private all the same',
    async (_, out) => {
      const t = await two();
      const { second, both, ids } = withSecond(t.place);
      await t.round(t.y, both);
      const key = await t.x.newKey(t.changed);
      t.add(t.x, 'late');
      await t.round(t.x);
      t.y.setLists([{ ...t.y.lists()[0]!, name: 'Renamed', updatedAt: 2000 }]);
      if (out) await t.round(t.y, [second], ids);
      await t.y.keys.addPendingListKey(key);
      const away = silent(second);
      await stopped(t, [t.place, away.place], ids, away.reached);
      expect(await t.y.keys.loadListKey(LIST)).toBeDefined();
      expect(await t.y.keys.pendingListKeys()).toEqual([]);
      for (let i = 0; i < 3; i++) {
        await t.round(t.y, both);
        await t.round(t.x);
      }
      for (const d of [t.x, t.y]) {
        expect(d.lists()).toMatchObject([{ private: true, name: 'Renamed' }]);
        expect(d.now().locked()).toEqual([]);
        expect(d.tree.get('late')).toBeDefined();
      }
      expect(await openedWith(t.store.files, t.storageKey)).not.toContain('late');
    },
  );

  it.each([
    ['the key still waits: it opens the list', false],
    ['the key gone, made public elsewhere: public', true],
  ])('stopped before the entered key was kept, %s', async (_, gone) => {
    const t = await two();
    const key = await t.x.newKey(t.changed);
    await t.round(t.x);
    await t.y.keys.addPendingListKey(key);
    // The note is stored, the key is not.
    let asked = () => {};
    const reached = new Promise<void>((done) => (asked = done));
    const at = fakeBrowser.storage.local;
    const set = at.set.bind(at) as (items: object) => Promise<void>;
    const noting = vi.spyOn(at, 'set').mockImplementation(async (items) => {
      await set(items);
      if ('lockedListsAt' in items) {
        asked();
        await new Promise(() => {});
      }
    });
    const round = stopped(t, [t.place], [t.place.id], reached);
    await reached;
    noting.mockRestore();
    await round;
    expect(await t.y.keys.loadListKey(LIST)).toBeUndefined();
    const [waiting] = await t.y.keys.pendingListKeys();
    expect(waiting).toBeDefined();
    if (gone) {
      await t.y.keys.dropPendingListKey(waiting!.id);
      await t.round(t.y);
      expect(t.y.now().locked()).toEqual([LIST]);
      t.x.makePublic(3000);
    }
    t.add(t.x, 'late');
    for (let i = 0; i < 2; i++) {
      await t.round(t.x);
      await t.round(t.y);
    }
    expect(t.y.now().locked()).toEqual([]);
    expect(Boolean(t.y.lists()[0]!.private)).toBe(!gone);
    expect(t.y.tree.get('late')).toBeDefined();
  });

  it('whether it is public not readable as its key opens it: it waits, then stays private', async () => {
    const t = await two();
    const { second, both, ids } = withSecond(t.place);
    await t.round(t.y, both);
    const key = await t.x.newKey(t.changed);
    await t.round(t.x);
    t.y.setLists([{ ...t.y.lists()[0]!, name: 'Renamed', updatedAt: 2000 }]);
    await t.round(t.y, [second], ids);
    await t.y.keys.addPendingListKey(key);
    const { get } = second.store;
    second.store.get = (path) =>
      path.endsWith('/secret.json')
        ? Promise.reject(new Error('503'))
        : get.call(second.store, path);
    const files = new Map(t.store.files);
    await t.round(t.y, both);
    for (const [path, text] of files) {
      if (path.startsWith('lists/')) expect(t.store.files.get(path)).toBe(text);
    }
    second.store.get = get;
    for (let i = 0; i < 2; i++) {
      await t.round(t.y, both);
      await t.round(t.x);
    }
    for (const d of [t.x, t.y])
      expect(d.lists()).toMatchObject([{ private: true, name: 'Renamed' }]);
    expect(t.y.now().locked()).toEqual([]);
  });

  it('made public again, its mark not readable as the key opens an older description: public', async () => {
    const t = await two();
    const { both, ids } = withSecond(t.place);
    await t.round(t.x, both);
    const key = await t.x.newKey(t.changed);
    await t.round(t.x, both);
    t.x.makePublic(3000);
    await t.round(t.x, [t.place], ids);
    t.y.setLists([{ ...t.y.lists()[0]!, name: 'Renamed', updatedAt: 4000 }]);
    await t.y.keys.addPendingListKey(key);
    const { get } = t.store;
    t.store.get = (path) =>
      path.endsWith('/secret.json') ? Promise.reject(new Error('503')) : get.call(t.store, path);
    await t.round(t.y, both);
    t.store.get = get;
    for (let i = 0; i < 2; i++) {
      await t.round(t.y, both);
      await t.round(t.x, both);
    }
    for (const d of [t.x, t.y]) {
      expect(d.lists()[0]!.private).toBeUndefined();
      expect(d.lists()[0]!.name).toBe('Renamed');
      expect(d.now().locked()).toEqual([]);
    }
  });

  it('made public again on the device that got the key: public everywhere', async () => {
    const t = await two();
    const key = await t.x.newKey(t.changed);
    await t.round(t.x);
    await t.round(t.y);
    await t.y.keys.addPendingListKey(key);
    await t.round(t.y);
    expect(t.y.lists()[0]!.private).toBe(true);
    t.y.makePublic(3000);
    for (let i = 0; i < 2; i++) {
      await t.round(t.y);
      await t.round(t.x);
    }
    for (const d of [t.x, t.y]) expect(d.lists()[0]!.private).toBeUndefined();
    expect(await openedWith(t.store.files, t.storageKey)).toContain('hotel');
  });

  it.each([[false], [true]])(
    'made private and public again elsewhere, locked here meanwhile (renamed: %s): public, not locked',
    async (renamed) => {
      const t = await two();
      await t.x.newKey(t.changed);
      await t.round(t.x);
      await t.round(t.y);
      expect(t.y.now().locked()).toEqual([LIST]);
      if (renamed) t.y.setLists([{ ...t.y.lists()[0]!, name: 'Renamed', updatedAt: 4000 }]);
      t.x.makePublic(3000);
      t.add(t.x, 'late');
      await t.round(t.x);
      for (let i = 0; i < 2; i++) {
        await t.round(t.y);
        await t.round(t.x);
      }
      for (const d of [t.x, t.y]) {
        expect(d.lists()[0]!.private).toBeUndefined();
        expect(d.lists()[0]!.name).toBe(renamed ? 'Renamed' : 'Holiday');
        expect(d.now().locked()).toEqual([]);
      }
      expect(t.y.tree.get('late')).toBeDefined();
    },
  );

  it('a description renamed here does not go over the private one written meanwhile', async () => {
    const t = await two();
    t.y.setLists([{ ...t.changed, name: 'Renamed', updatedAt: 2000 }]);
    // Held once the description was read, before this device writes its own.
    let once = true;
    const get = t.store.get.bind(t.store);
    t.store.get = async (path) => {
      const text = await get(path);
      if (once && path === `lists/${LIST}/meta.json`) {
        once = false;
        await t.x.newKey(t.changed);
        await t.round(t.x);
      }
      return text;
    };
    await t.round(t.y);
    expect(await openedWith(t.store.files, t.storageKey)).not.toContain('Renamed');
    expect(await openedWith(t.store.files, t.storageKey)).not.toContain('hotel');
  });

  it.each([
    ['that wrote to the list before', true],
    ['that only read it so far', false],
  ])(
    'a folder that brings the deletions first, for a device %s: the list waits',
    async (_, wrote) => {
      const t = await two();
      if (wrote) {
        t.add(t.y, 'mine');
        await t.round(t.y);
        await t.round(t.x);
      }
      const before = new Map(t.store.files);
      await t.x.newKey(t.changed);
      await t.round(t.x);
      const after = new Map(t.store.files);
      // The other device sees its packs gone, and the description as it was.
      t.store.files.clear();
      for (const [path, text] of before) {
        if (!path.startsWith(EVENTS) && !path.includes('/snapshots/'))
          t.store.files.set(path, text);
      }
      t.add(t.y, 'late');
      await t.round(t.y);
      expect(await openedWith(t.store.files, t.storageKey)).not.toMatch(/hotel|late|mine/);
      // Then the rest arrives.
      t.store.files.clear();
      for (const [path, text] of after) t.store.files.set(path, text);
      await t.round(t.y);
      await t.round(t.y);
      expect(await openedWith(t.store.files, t.storageKey)).not.toMatch(/hotel|late|mine/);
    },
  );

  it('a place really emptied gets everything one round later, also after a restart in between', async () => {
    for (const [restart, wrote] of [
      [false, true],
      [true, true],
      [true, false],
    ]) {
      const t = await two();
      if (wrote) {
        t.add(t.y, 'mine');
        await t.round(t.y);
        await t.round(t.x);
      }
      t.store.files.clear();
      t.add(t.y, 'late');
      await t.round(t.y);
      expect(await openedWith(t.store.files, t.storageKey)).not.toMatch(/hotel|late|mine/);
      if (restart) t.y.restart();
      await t.round(t.y);
      const open = await openedWith(t.store.files, t.storageKey);
      if (wrote) expect(open).toContain('hotel');
      expect(open).toContain('late');
      await t.round(t.x);
      await t.round(t.x);
      expect(await openedWith(t.store.files, t.storageKey)).toContain('hotel');
      expect(t.x.tree.get('late')).toBeDefined();
    }
  });

  it('deleted: the mark reaches a storage location without the list once, and its record goes', async () => {
    const t = await two();
    const added = new MemoryStore();
    const places = [
      t.place,
      { id: placeId('added'), store: added, log: new FileLog(added) },
    ] satisfies ListPlace[];
    const both = () =>
      t.x.now().round(places, t.storageKey, {
        id: deviceId('dev-X'),
        name: '',
        browser: '',
        app: '',
      });
    t.x.setLists([]);
    t.x.logged.length = 0;
    for (let i = 0; i < 3; i++) await both();
    const mark = added.files.get(`lists/${LIST}/meta.json`);
    expect(mark).toBeDefined();
    const open = await openText(t.storageKey, mark!, { context: `meta|${LIST}` });
    expect(JSON.parse(open)).toMatchObject({ deletedAt: expect.any(Number) as number });
    expect(t.x.logged).not.toContain('list-place-left');
    expect(await t.x.records.load(LIST)).toBeUndefined();
    // Written once: the later rounds leave it as it is.
    await both();
    expect(added.files.get(`lists/${LIST}/meta.json`)).toBe(mark);
  });

  it('a key entered once too often does not take the place of a new key made here', async () => {
    const t = await two({ secret: true });
    // Entered on a device that has it already: it waits, as it opened nothing.
    await t.x.keys.addPendingListKey(t.first!);
    await t.round(t.x);
    const key = await t.x.newKey(t.changed);
    for (let i = 0; i < 3; i++) await t.round(t.x);
    expect(await openedWith(t.store.files, t.first)).toBe('');
    expect(await openedWith(t.store.files, key)).toContain('hotel');
    // The device with the key of before is shut out.
    await t.round(t.y);
    t.add(t.x, 'late');
    await t.round(t.x);
    await t.round(t.y);
    expect(t.y.tree.get('late')).toBeUndefined();
  });

  it('nor the key of another device, entered before the new one was made here', async () => {
    const t = await two({ secret: true });
    const other = await t.y.newKey({ ...t.changed, updatedAt: 2000 });
    await t.round(t.y);
    await t.x.keys.addPendingListKey(other);
    const key = await t.x.newKey(t.changed);
    for (let i = 0; i < 2; i++) await t.round(t.x);
    expect(await openedWith(t.store.files, key)).toContain('hotel');
    expect(await openedWith(t.store.files, other)).toBe('');
  });

  it('nor where a place still holds the list as it was before the new key', async () => {
    const t = await two({ secret: true });
    const old = new MemoryStore();
    const behind: ListPlace = { id: placeId('behind'), store: old, log: new FileLog(old) };
    const places = [t.place, behind];
    await t.round(t.x, places);
    const before = new Map(old.files);
    // The new key is out in both; then one place is as it was (a copy brought back, or not
    // reached by the device that made the key), and the key of before still waits here.
    const key = await t.x.newKey(t.changed);
    await t.round(t.x, places);
    await t.y.keys.addPendingListKey(key);
    await t.round(t.y);
    old.files.clear();
    for (const [path, text] of before) old.files.set(path, text);
    await t.y.keys.addPendingListKey(t.first!);
    t.add(t.y, 'late');
    for (let i = 0; i < 3; i++) await t.round(t.y, places);
    expect(await openedWith(t.store.files, t.first)).toBe('');
    expect(await openedWith(t.store.files, key)).toContain('late');
  });

  it('two new keys at once: the one that comes last opens the list everywhere', async () => {
    const t = await two({ secret: true });
    const list = { ...t.changed, updatedAt: 1, private: true };
    const z = device('Z', t.place, [list], `behind-Z-${run}`);
    await z.keys.saveListKey(LIST, t.first!);
    await t.round(z);
    // Made on X first, but Y's, made later, is out before it; Z sees both.
    const key = await t.x.newKey(t.changed);
    await t.y.newKey({ ...t.changed, updatedAt: 2000 });
    await t.round(t.y);
    await t.round(z);
    await t.round(t.x);
    await z.keys.addPendingListKey(key);
    t.add(t.x, 'late');
    for (let i = 0; i < 3; i++) {
      await t.round(t.x);
      await t.round(z);
    }
    expect(z.tree.get('late')).toBeDefined();
  });

  it('a new key while the place takes nothing: the list does not lock here, and is sent later', async () => {
    const t = await two({ secret: true });
    const put = t.store.put.bind(t.store);
    const remove = t.store.delete.bind(t.store);
    const down = () => Promise.reject(new Error('503'));
    t.store.put = down;
    t.store.delete = down;
    const key = await t.x.newKey(t.changed);
    await t.round(t.x);
    t.store.put = put;
    t.store.delete = remove;
    for (let i = 0; i < 2; i++) await t.round(t.x);
    expect(await openedWith(t.store.files, t.first)).toBe('');
    expect(await openedWith(t.store.files, key)).toContain('hotel');
  });

  /**
   * A new key made on X while its second place is away, entered on Y, which gives the list
   * another one: X still has a place to empty, and Y's key is out in the other.
   */
  async function owedAndNewer() {
    const t = await two({ secret: true });
    const away = new MemoryStore();
    const second: ListPlace = { id: placeId('second'), store: away, log: new FileLog(away) };
    const both = [t.place, second];
    const ids = both.map((p) => p.id);
    const onlyFirst = (d: typeof t.x) => t.round(d, [t.place], ids);
    await t.round(t.x, both);
    const mine = await t.x.newKey(t.changed);
    await onlyFirst(t.x);
    await t.y.keys.addPendingListKey(mine);
    for (let i = 0; i < 2; i++) await onlyFirst(t.y);
    const newer = await t.y.newKey({ ...t.changed, updatedAt: 2000 });
    t.add(t.y, 'late');
    await onlyFirst(t.y);
    expect((await t.x.records.load(LIST))?.clearPending).toEqual(['second']);
    const rename = () => t.x.setLists([{ ...t.x.lists()[0]!, name: 'Renamed', updatedAt: 3000 }]);
    return { ...t, both, onlyFirst, mine, newer, rename };
  }
  /** The record as a version before 1.6.1 stored it: without the time of the key. */
  const withoutKeyTime = async (d: ReturnType<typeof device>, name: string) => {
    await recordStore(`behind-${name}-${run}`).edit(LIST, (now) => {
      const { keyAt, ...before } = now!;
      expect(keyAt).toBeDefined();
      return before;
    });
    d.restart();
  };

  it.each([
    ['after it was locked', true, false],
    ['before it was locked', false, false],
    ['after it was locked, the record from a version before', true, true],
    ['before it was locked, the record from a version before', false, true],
  ])(
    'a place still to be emptied, the list renamed here %s: a newer key made elsewhere stays',
    async (_, lockedFirst, old) => {
      const t = await owedAndNewer();
      if (old) await withoutKeyTime(t.x, 'X');
      if (lockedFirst) await t.onlyFirst(t.x);
      t.rename();
      t.add(t.x, 'mine');
      for (let i = 0; i < 3; i++) {
        await t.onlyFirst(t.x);
        await t.onlyFirst(t.y);
      }
      expect(t.x.now().locked()).toEqual([LIST]);
      expect(t.y.now().locked()).toEqual([]);
      expect(await openedWith(t.store.files, t.mine)).toBe('');
      expect(await openedWith(t.store.files, t.newer)).toContain('late');
      // With that key entered here, both places get it, and what was added here.
      await t.x.keys.addPendingListKey(t.newer);
      for (let i = 0; i < 2; i++) await t.round(t.x, t.both);
      expect(t.x.now().locked()).toEqual([]);
      for (const place of t.both) {
        const files = (place.store as MemoryStore).files;
        expect(await openedWith(files, t.newer)).toContain('mine');
        expect(await openedWith(files, t.mine)).toBe('');
        expect(await openedWith(files, t.first)).toBe('');
      }
    },
  );

  it.each([[false], [true]])(
    'updated with a place still to be emptied (locked by the version before: %s): opens, and is sent',
    async (locked) => {
      const t = await two({ secret: true });
      const { put, delete: remove } = t.store;
      t.store.put = t.store.delete = () => Promise.reject(new Error('503'));
      const key = await t.x.newKey(t.changed);
      await t.round(t.x);
      Object.assign(t.store, { put, delete: remove });
      await withoutKeyTime(t.x, 'X');
      if (locked) t.settings(t.x, { lockedLists: [LIST], lockedListsAt: { [LIST]: 1 } });
      // The key of before, entered once too often, does not come back either.
      await t.x.keys.addPendingListKey(t.first!);
      for (let i = 0; i < 2; i++) await t.round(t.x);
      expect(t.x.now().locked()).toEqual([]);
      expect(await openedWith(t.store.files, t.first)).toBe('');
      expect(await openedWith(t.store.files, key)).toContain('hotel');
    },
  );

  it.each([[false], [true]])(
    'a new key made elsewhere, entered here after the list was renamed (out in one place: %s): it counts',
    async (out) => {
      const t = await two({ secret: true });
      const store = new MemoryStore();
      const second: ListPlace = { id: placeId('second'), store, log: new FileLog(store) };
      const both = [second, t.place];
      const ids = both.map((p) => p.id);
      await t.round(t.x, both);
      const key = await t.y.newKey({ ...t.changed, updatedAt: 2000 });
      await t.round(t.y, [t.place], ids);
      t.x.setLists([{ ...t.x.lists()[0]!, name: 'Renamed', updatedAt: 3000 }]);
      if (out) await t.round(t.x, [second], ids);
      await t.x.keys.addPendingListKey(key);
      t.add(t.x, 'late');
      await t.round(t.x, both);
      expect(t.x.now().locked()).toEqual([]);
      await t.round(t.y, [t.place], ids);
      expect(t.y.now().locked()).toEqual([]);
      expect(t.y.tree.get('late')).toBeDefined();
      expect(t.y.lists()[0]!.name).toBe('Renamed');
      expect(await openedWith(t.store.files, t.first)).toBe('');
    },
  );

  it('the place emptied and filled again with the key of before: entered here, it opens the list', async () => {
    const t = await two({ secret: true });
    await t.x.newKey(t.changed);
    await t.round(t.x);
    // Emptied from outside; the other device never saw the new key.
    t.store.files.clear();
    for (let i = 0; i < 2; i++) await t.round(t.y);
    await t.round(t.x);
    expect(t.x.now().locked()).toEqual([LIST]);
    await t.x.keys.addPendingListKey(t.first!);
    t.add(t.y, 'late');
    for (let i = 0; i < 2; i++) {
      await t.round(t.x);
      await t.round(t.y);
    }
    await t.round(t.x);
    for (const d of [t.x, t.y]) expect(d.now().locked()).toEqual([]);
    expect(t.x.tree.get('late')).toBeDefined();
  });

  it('a device that only reads: a place emptied again after it was filled waits again', async () => {
    const t = await two();
    const snapshots = () => [...t.store.files.keys()].filter((p) => p.includes('/snapshots/'));
    // Read anew each time: a store keeps the record it read.
    const due = () =>
      recordStore(`behind-Y-${run}`).edit(
        LIST,
        (r) => r && { ...r, packsSince: 1000, snapshotAt: undefined },
      );
    const empty = async () => {
      for (const path of [...t.store.files.keys()]) {
        if (path.startsWith(EVENTS) || path.includes('/snapshots/')) t.store.files.delete(path);
      }
      await due();
      t.y.restart();
    };
    await empty();
    await t.round(t.y);
    expect(snapshots()).toEqual([]);
    await t.round(t.y);
    expect(snapshots()).toHaveLength(1);
    // The other device fills it, and this one reads that.
    for (let i = 0; i < 2; i++) await t.round(t.x);
    await t.round(t.y);
    await empty();
    await t.round(t.y);
    expect(snapshots()).toEqual([]);
  });

  it('a description that cannot be read again: the list waits, and it is said', async () => {
    const t = await two();
    t.add(t.y, 'late');
    const get = t.store.get.bind(t.store);
    let reads = 0;
    t.store.get = (path) =>
      path === `lists/${LIST}/meta.json` && ++reads > 1
        ? Promise.reject(new Error('503'))
        : get(path);
    await t.round(t.y);
    expect(await openedWith(t.store.files, t.storageKey)).not.toContain('late');
    expect([...t.y.now().placeErrors()]).toEqual([['folder', '503']]);
    t.store.get = get;
    await t.round(t.y);
    expect(await openedWith(t.store.files, t.storageKey)).toContain('late');
  });

  it('asks for the description again only when it has something to write', async () => {
    const t = await two();
    const meta = `lists/${LIST}/meta.json`;
    await t.round(t.y);
    t.gets.length = 0;
    await t.round(t.y);
    expect(t.gets.filter((path) => path === meta)).toHaveLength(1);
    t.gets.length = 0;
    t.add(t.y, 'late');
    await t.round(t.y);
    expect(t.gets.filter((path) => path === meta)).toHaveLength(2);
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

/**
 * Seeds of the long run that meet a known fault, with exactly what they report (see
 * `KNOWN_FAULT` in `src/lib/lists/replica.test.ts`).
 */
const KNOWN_FAULT: ReadonlyMap<number, string[]> = new Map([
  [119785, ['parent of a95: a30 is back, replaced on a']],
]);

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
        expect(outcome.problems, report(outcome)).toEqual(KNOWN_FAULT.get(seed) ?? []);
        // The request went through it too, and reached other devices.
        if (fast.includes(seed)) expect(requestsSeen.size).toBeGreaterThan(0);
      },
      TIMEOUT,
    );
  }
});
