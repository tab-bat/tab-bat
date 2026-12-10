import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { FileLog, MemoryStore } from '../lists/event-log';
import { recordStore } from '../lists/record-store';
import type { DeletionAsk } from '../lists/registry';
import type { RoomEvent } from '../shared/crdt';
import {
  listKeyWrongSetting,
  listJoinsSetting,
  listRequestsSetting,
  listsRekeyWaitingSetting,
  lockedListsAtSetting,
  lockedListsSetting,
  removedDevicesSetting,
} from '../settings';
import type { ListStatus } from '../settings';
import { MAX_DEPTH } from '../limits';
import { exportRaw, generateKey, openText, sealText } from '../sync/format';
import { commitTo, newJoinKeys, publicKeyText, type JoinRequest } from '../sync/join';
import { keyStore } from '../sync/keystore';
import type { ListInfo } from '../tree/lists';
import { Tree } from '../tree/tree';
import { ROOT_ID, type TabNode, type ListId } from '../tree/types';
import { inviteCode } from './list-join';
import { createListSync, type ListPlace } from './list-sync';
import { listId, deviceId, placeId } from '../tree/test-tree';

/** A list id as invitation codes have them. */
const LIST = listId('11111111-2222-3333-4444-555555555555');
let run = 0;

beforeEach(() => {
  fakeBrowser.reset();
  run++;
});

function placeOn(store: MemoryStore, id = placeId('folder')): ListPlace {
  return { id, store, log: new FileLog(store) };
}

/**
 * A device with its own tree, lists, databases and settings, on places shared with others.
 * The settings (stored in the one fake browser) are swapped in for each of its steps.
 */
function device(name: string, lists: ListInfo[] = []) {
  const tree = Tree.empty();
  let known = lists;
  const status = new Map<string, ListStatus>();
  /** The status of each list as it was when a round changed the lists. */
  const statusAtEdit: Map<string, ListStatus>[] = [];
  const deleted: string[] = [];
  const failing = { deletes: false };
  const rekeyed = new Set<ListId>();
  const log = vi.fn<(kind: string, data?: Record<string, unknown>) => void>();
  const joinRequests: [string, string][] = [];
  /** Deleting safely: what each round asked, and what was deleted with a notice. */
  const asks: DeletionAsk[][] = [];
  const deletedNotices: [string, string | undefined][] = [];
  const namespace = `${name}${run}`;
  const deps: Parameters<typeof createListSync>[0] = {
    inQueue: (step) => Promise.resolve(step(tree)),
    inQueueSaved: (step) => Promise.resolve({ value: step(tree), saved: true }),
    follow: () => undefined,
    lists: () => known,
    editLists: (change) => {
      statusAtEdit.push(new Map(status));
      known = change(known);
      return Promise.resolve();
    },
    statusOf: (id) => status.get(id) ?? 'active',
    setStatus: (id, to) => {
      status.set(id, to);
      return Promise.resolve();
    },
    deleteHere: (id) => {
      // Deleting here can fail (the backup before it, the last list): nothing changed then.
      if (failing.deletes) return Promise.reject(new Error('backup failed'));
      deleted.push(id);
      known = known.filter((l) => l.id !== id);
      // The last list gets a new, empty one in its place, as the lists controller does.
      if (known.length === 0) known = [{ id: listId('fresh'), name: '' }];
      return Promise.resolve();
    },
    rekeyed: () => Promise.resolve([...rekeyed]),
    // No key changes here but those the lists show.
    keyChanges: () => 0,
    rekeyDone: (id) => {
      rekeyed.delete(id);
      return Promise.resolve();
    },
    renameList: () => Promise.resolve(),
    log,
    onDevices: () => undefined,
    onJoinRequest: (who, listId) => joinRequests.push([who, listId]),
    onSharedId: () => undefined,
    onDeletionAsks: (now) => asks.push(now),
    onDeletedElsewhere: (listName, by) => deletedNotices.push([listName, by]),
    namespace,
  };
  /** The background as it runs; `restart` starts it anew, with nothing in memory. */
  let sync = createListSync(deps);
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
    name,
    tree,
    get sync() {
      return sync;
    },
    /** The background started anew: the databases and settings stay, memory is empty. */
    restart: () => {
      sync = createListSync(deps);
    },
    self,
    status,
    statusAtEdit,
    deleted,
    failing,
    rekeyed,
    log,
    joinRequests,
    asks,
    deletedNotices,
    lists: () => known,
    setLists: (next: ListInfo[]) => (known = next),
    records: recordStore(namespace),
    keys: keyStore(namespace),
    as,
    round: (places: ListPlace[], key?: CryptoKey) =>
      as(() =>
        sync.round(
          places,
          key,
          self,
          places.map((p) => p.id),
        ),
      ),
  };
}

function withTab(d: ReturnType<typeof device>, listId = LIST, title = 'Hotel') {
  d.tree.insert(
    { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId, name: 'Holiday' },
    ROOT_ID,
  );
  d.tree.insert(
    {
      id: 't',
      type: 'tab',
      chromeTabId: null,
      url: 'https://example.com',
      title,
      pinned: false,
      active: false,
    },
    'w',
  );
}

const meta = (id = LIST) => `lists/${id}/meta.json`;
const secret = (id = LIST) => `lists/${id}/secret.json`;
const hasTab = (d: ReturnType<typeof device>, title: string) =>
  [...d.tree.all()].some((n) => n.type === 'tab' && n.title === title);

/** A private list of device A, out in the place, and device B on the same place. */
async function privateOnA(store = new MemoryStore()) {
  const place = placeOn(store);
  const a = device('A', [{ id: LIST, name: 'Secret', private: true }]);
  withTab(a);
  const { key } = await generateKey();
  await a.keys.saveListKey(LIST, key);
  await a.round([place]);
  expect(store.files.has(secret())).toBe(true);
  const b = device('B');
  return { store, place, a, b, key };
}

describe('a key entered for a private list', () => {
  it('the key that opens the list becomes its key, and the list shows up', async () => {
    const { place, b, key } = await privateOnA();
    await b.round([place]);
    expect(b.lists()).toEqual([]);
    await b.keys.addPendingListKey(key);
    await b.round([place]);
    expect(b.lists().map((l) => [l.id, l.name, l.private])).toEqual([[LIST, 'Secret', true]]);
    expect(await exportRaw((await b.keys.loadListKey(LIST))!)).toEqual(await exportRaw(key));
    expect(await b.keys.pendingListKeys()).toEqual([]);
    expect(b.log).toHaveBeenCalledWith('list-key-found', {});
    expect(b.log).not.toHaveBeenCalledWith('list-key-wrong', expect.anything());
  });

  it('a key that opens none of them is dropped, and that is said once', async () => {
    const { place, b } = await privateOnA();
    await b.keys.addPendingListKey((await generateKey()).key);
    await b.round([place]);
    expect(b.lists()).toEqual([]);
    expect(await b.keys.pendingListKeys()).toEqual([]);
    expect(await b.as(() => listKeyWrongSetting.getValue())).toBeGreaterThan(0);
    expect(b.log.mock.calls.filter(([kind]) => kind === 'list-key-wrong')).toHaveLength(1);
    await b.round([place]);
    expect(b.log.mock.calls.filter(([kind]) => kind === 'list-key-wrong')).toHaveLength(1);
  });

  it('a key is not given up while a private list could not be read', async () => {
    const { store, place, b } = await privateOnA();
    const unreadable: ListPlace = {
      ...place,
      store: Object.assign(Object.create(store) as MemoryStore, {
        get: (path: string) =>
          path === secret() ? Promise.reject(new Error('offline')) : store.get(path),
      }),
    };
    const other = new MemoryStore();
    // A second private list, sealed with another key, next to the one not read this time.
    const otherId = listId('99999999-2222-3333-4444-555555555555');
    other.files.set(
      meta(otherId),
      await sealText(
        undefined,
        JSON.stringify({ id: otherId, name: '', updatedAt: 1, private: true }),
        `meta|${otherId}`,
      ),
    );
    other.files.set(
      secret(otherId),
      await sealText(
        (await generateKey()).key,
        JSON.stringify({ id: otherId, name: 'X', updatedAt: 1 }),
        `secret|${otherId}`,
      ),
    );
    await b.keys.addPendingListKey((await generateKey()).key);
    await b.round([unreadable, placeOn(other, placeId('other'))]);
    expect(await b.keys.pendingListKeys()).toHaveLength(1);
    expect(b.log).not.toHaveBeenCalledWith('list-key-wrong', expect.anything());
  });
});

describe('lists from and to other devices', () => {
  it('deleted elsewhere: deleted here, its record forgotten', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    const b = device('B');
    await a.round([place]);
    await b.round([place]);
    b.status.set(LIST, 'active');
    await b.round([place]);
    expect(await b.records.load(LIST)).toBeDefined();
    // A deletes the list.
    a.setLists([]);
    await a.round([place]);
    await b.round([place]);
    expect(b.deleted).toEqual([LIST]);
    // It was the only list on B: a new, empty one takes its place.
    expect(b.lists().map((l) => l.id)).toEqual(['fresh']);
    expect(await b.records.load(LIST)).toBeUndefined();
    expect(b.sync.passive()).toEqual([]);
  });

  it('deleted elsewhere, but changed here lately: kept and asked; kept, it comes back', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    const b = device('B');
    await a.round([place]);
    await b.round([place]);
    b.status.set(LIST, 'active');
    await b.round([place]);
    // B works with the list: a tab of its own.
    b.tree.insert(
      {
        id: 'b-tab',
        type: 'tab',
        chromeTabId: null,
        url: 'https://b.example',
        title: 'From B',
        pinned: false,
        active: false,
      },
      'w',
    );
    await b.round([place]);
    // A adds a tab after its last snapshot; B reads it.
    a.tree.insert(
      {
        id: 'late',
        type: 'tab',
        chromeTabId: null,
        url: 'https://late.example',
        title: 'Late from A',
        pinned: false,
        active: false,
      },
      'w',
    );
    await a.round([place]);
    await b.round([place]);
    expect(hasTab(b, 'Late from A')).toBe(true);
    // A deletes it.
    a.setLists([]);
    await a.round([place]);
    await b.round([place]);
    expect(b.deleted).toEqual([]);
    expect(b.lists().map((l) => l.id)).toEqual([LIST]);
    expect(b.asks.at(-1)).toEqual([
      { listId: LIST, deletedAt: expect.any(Number), deletedBy: 'A · Chrome' },
    ]);
    // B keeps it: newer than the deletion, it goes out again and A gets it back.
    b.setLists(b.lists().map((l) => ({ ...l, updatedAt: Date.now() + 1000 })));
    await b.round([place]);
    expect(b.asks.at(-1)).toEqual([]);
    await a.round([place]);
    expect(a.lists().map((l) => l.id)).toEqual([LIST]);
    // Back on A as a list from elsewhere: not loaded until A loads it.
    expect(a.status.get(LIST)).toBe('unloaded');
    a.status.set(LIST, 'passive');
    await a.round([place]);
    // Read only now, with B's entries and all of its own, also the one from after its last
    // snapshot (its record is new, its pack is read).
    const titles = a.sync
      .passive()
      .flatMap((remote) => remote.nodes.flatMap((n) => (n.type === 'tab' ? [n.title] : [])));
    expect(titles).toEqual(expect.arrayContaining(['Hotel', 'From B', 'Late from A']));
  });

  it('deleted elsewhere and not in use here: deleted, with a notice naming the device', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    const b = device('B');
    await a.round([place]);
    await b.round([place]);
    b.status.set(LIST, 'active');
    await b.round([place]);
    a.setLists([]);
    await a.round([place]);
    await b.round([place]);
    expect(b.deleted).toEqual([LIST]);
    expect(b.deletedNotices).toEqual([['Holiday', 'A · Chrome']]);
  });

  it('deleted elsewhere just after a change here not yet sent: in use, kept and asked', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    const b = device('B');
    await a.round([place]);
    await b.round([place]);
    b.status.set(LIST, 'active');
    await b.round([place]);
    a.setLists([]);
    await a.round([place]);
    // B adds a tab a moment before its next round reads the deletion.
    b.tree.insert(
      {
        id: 'b-fresh',
        type: 'tab',
        chromeTabId: null,
        url: 'https://b.example',
        title: 'Just now on B',
        pinned: false,
        active: false,
      },
      'w',
    );
    await b.round([place]);
    expect(b.deleted).toEqual([]);
    expect(b.asks.at(-1)).toEqual([
      { listId: LIST, deletedAt: expect.any(Number), deletedBy: 'A · Chrome' },
    ]);
  });

  it('deleted elsewhere, but deleting here fails: a private list stays as it is, tried again', async () => {
    const { place, a, b, key } = await privateOnA();
    b.setLists([{ id: listId('other'), name: 'Other' }]);
    await b.keys.addPendingListKey(key);
    await b.round([place]);
    b.status.set(LIST, 'active');
    await b.round([place]);
    expect(await b.records.load(LIST)).toBeDefined();
    a.setLists([]);
    await a.round([place]);
    b.failing.deletes = true;
    await b.round([place]);
    // Kept as it was, private, with its record: nothing said, nothing taken into another list.
    expect(b.lists().map((l) => [l.id, Boolean(l.private)])).toEqual([
      ['other', false],
      [LIST, true],
    ]);
    expect(b.deletedNotices).toEqual([]);
    expect(await b.records.load(LIST)).toBeDefined();
    expect(b.log).toHaveBeenCalledWith('list-delete-failed', { list: LIST, message: 'Error' });
    expect(b.tree.get('w')?.listId).toBe(LIST);
    // The next round tries again.
    b.failing.deletes = false;
    await b.round([place]);
    expect(b.deleted).toEqual([LIST]);
    expect(b.lists().map((l) => l.id)).toEqual(['other']);
    expect(b.deletedNotices).toEqual([['Secret', 'A · Chrome']]);
    expect(await b.records.load(LIST)).toBeUndefined();
  });

  it('deleted elsewhere, the last list here: a new, empty list takes its place', async () => {
    const { place, a, b, key } = await privateOnA();
    await b.keys.addPendingListKey(key);
    await b.round([place]);
    b.status.set(LIST, 'active');
    await b.round([place]);
    expect(b.lists().map((l) => l.id)).toEqual([LIST]);
    a.setLists([]);
    await a.round([place]);
    await b.round([place]);
    expect(b.deleted).toEqual([LIST]);
    // The new list made while deleting is not lost when the round saves the lists.
    expect(b.lists().map((l) => l.id)).toEqual(['fresh']);
  });

  it('new from elsewhere: not loaded, nothing of it read; set to read only, it shows all', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    const b = device('B');
    await a.round([place]);
    await b.round([place]);
    expect(b.lists().map((l) => [l.id, l.name])).toEqual([[LIST, 'Holiday']]);
    expect(b.status.get(LIST)).toBe('unloaded');
    expect(b.tree.get('t')).toBeUndefined();
    expect(b.sync.passive()).toEqual([]);
    b.status.set(LIST, 'passive');
    expect(await b.round([place])).toBe(true);
    expect(b.tree.get('t')).toBeUndefined();
    expect(b.sync.passive().map((p) => p.machine.name)).toEqual(['Holiday']);
    expect(b.sync.passive()[0]!.nodes.some((n) => n.type === 'tab' && n.title === 'Hotel')).toBe(
      true,
    );
    expect(await b.round([place])).toBe(false);
    a.setLists([{ id: LIST, name: 'Vacation', updatedAt: 2 }]);
    await a.round([place]);
    expect(await b.round([place])).toBe(true);
    expect(b.sync.passive().map((p) => p.machine.name)).toEqual(['Vacation']);
    expect(b.sync.passive()[0]!.nodes.some((n) => n.type === 'tab' && n.title === 'Hotel')).toBe(
      true,
    );
  });

  it('read only here, a chain deeper than the bound from elsewhere: shown lifted, none lost', async () => {
    const place = placeOn(new MemoryStore());
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    const DEEP = MAX_DEPTH + 100;
    for (let i = 0; i < DEEP; i++) {
      a.tree.insert(
        {
          id: `d${i}`,
          type: 'tab',
          // The last one open: what holds something open is not lifted on A, so the chain
          // leaves A as deep as it is.
          chromeTabId: i === DEEP - 1 ? 7 : null,
          url: `https://example.com/${i}`,
          title: `Deep ${i}`,
          pinned: false,
          active: false,
        },
        i === 0 ? 't' : `d${i - 1}`,
      );
    }
    const b = device('B');
    await a.round([place]);
    await b.round([place]);
    b.status.set(LIST, 'passive');
    await b.round([place]);
    const nodes = b.sync.passive()[0]!.nodes;
    expect(nodes.filter((n) => n.type === 'tab')).toHaveLength(DEEP + 1);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const depthOf = (id: string) => {
      let depth = 0;
      for (let at = byId.get(id); at?.parentId; at = byId.get(at.parentId)) depth++;
      return depth;
    };
    expect(Math.max(...nodes.map((n) => depthOf(n.id)))).toBeLessThanOrEqual(MAX_DEPTH);
  });

  it('not loaded here: neither read nor shown', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    const b = device('B');
    await a.round([place]);
    await b.round([place]);
    b.status.set(LIST, 'passive');
    await b.round([place]);
    expect(b.sync.passive()).toHaveLength(1);
    b.status.set(LIST, 'unloaded');
    await b.round([place]);
    expect(b.sync.passive()).toEqual([]);
    expect(b.tree.get('t')).toBeUndefined();
  });

  it('a device with a new id goes on under it, after what it wrote before', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    await a.round([place]);
    const packs = (member: string) =>
      [...store.files.keys()].filter((p) => p.startsWith(`lists/${LIST}/events/${member}/`));
    expect(packs('dev-A').length).toBeGreaterThan(0);
    // Another id (a copied profile); and a change after it.
    const other = { ...a.self, id: deviceId('dev-A2') };
    expect(a.tree.update<TabNode>('t', { title: 'Guesthouse' })).toBe(true);
    await a.as(() => a.sync.round([place], undefined, other));
    expect(packs('dev-A2').length).toBeGreaterThan(0);
    expect((await a.records.load(LIST))?.member).toBe('dev-A2');
    // A second device reads the change.
    const b = device('B');
    await b.round([place]);
    b.status.set(LIST, 'active');
    await b.round([place]);
    expect(hasTab(b, 'Guesthouse')).toBe(true);
    expect(hasTab(b, 'Hotel')).toBe(false);
  });
});

describe('a description stamped far ahead counts as made now', () => {
  const YEAR = 365 * 24 * 60 * 60 * 1000;
  /** What the place holds as the list's description now. */
  const readMeta = async (store: MemoryStore) =>
    JSON.parse(
      await openText(undefined, store.files.get(meta())!, { context: `meta|${LIST}` }),
    ) as {
      name: string;
      updatedAt: number;
      deletedAt?: number;
    };

  it('a rename from the far future loses to a later one here, and is written back bounded', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    await a.round([place]);
    const ahead = Date.now() + YEAR;
    store.files.set(
      meta(),
      await sealText(
        undefined,
        JSON.stringify({ id: LIST, name: 'Taken over', updatedAt: ahead }),
        `meta|${LIST}`,
      ),
    );
    await a.round([place]);
    // Taken as a rename made now, and the place holds it with that time.
    expect(a.lists()[0]?.name).toBe('Taken over');
    expect((await readMeta(store)).updatedAt).toBeLessThan(ahead);
    expect(a.log).toHaveBeenCalledWith('list-meta-ahead', expect.anything());
    // A rename here afterwards wins.
    a.setLists([{ id: LIST, name: 'Holiday again', updatedAt: Date.now() + 1000 }]);
    await a.round([place]);
    expect((await readMeta(store)).name).toBe('Holiday again');
    await a.round([place]);
    expect(a.lists()[0]?.name).toBe('Holiday again');
  });

  it('a deletion mark from the far future can be answered with "keep"', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    await a.round([place]);
    const ahead = Date.now() + YEAR;
    store.files.set(
      meta(),
      await sealText(
        undefined,
        JSON.stringify({ id: LIST, name: 'Holiday', updatedAt: ahead, deletedAt: ahead }),
        `meta|${LIST}`,
      ),
    );
    // In use here: asked, not deleted; the mark there now holds a time of now.
    await a.round([place]);
    expect(a.deleted).toEqual([]);
    expect(a.asks.at(-1)).toEqual([{ listId: LIST, deletedAt: expect.any(Number) }]);
    expect((await readMeta(store)).deletedAt).toBeLessThan(ahead);
    // Kept: newer than the deletion as it counts, it goes out again and stays.
    a.setLists(a.lists().map((l) => ({ ...l, updatedAt: Date.now() + 1000 })));
    await a.round([place]);
    expect(a.asks.at(-1)).toEqual([]);
    expect((await readMeta(store)).deletedAt).toBeUndefined();
    await a.round([place]);
    expect(a.lists().map((l) => l.id)).toEqual([LIST]);
  });
});

describe('a place that cannot be read is unknown, not empty', () => {
  /** The store, failing the reads whose path passes `failing` while `down`. */
  function unreadable(store: MemoryStore, failing: (path: string) => boolean) {
    const state = { down: true };
    const fail = () => Promise.reject(new Error('offline'));
    const place = placeOn(
      Object.assign(Object.create(store) as MemoryStore, {
        get: (path: string) => (state.down && failing(path) ? fail() : store.get(path)),
        list: (path: string) => (state.down && failing(path) ? fail() : store.list(path)),
      }),
    );
    return { place, state };
  }

  it('a description not read is not written over: a deletion mark there stays', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    const b = device('B');
    await a.round([place]);
    await b.round([place]);
    b.status.set(LIST, 'active');
    await b.round([place]);
    a.setLists([]);
    await a.round([place]);
    const deletedThere = async () =>
      (
        JSON.parse(
          await openText(undefined, store.files.get(meta())!, { context: `meta|${LIST}` }),
        ) as { deletedAt?: number }
      ).deletedAt;
    expect(await deletedThere()).toBeDefined();
    // B cannot read the description this round: the list stays, and so does the mark.
    const { place: down } = unreadable(store, (path) => path === meta());
    await b.round([down]);
    expect(b.lists().map((l) => l.id)).toEqual([LIST]);
    expect(await deletedThere()).toBeDefined();
    // Read again: deleted here too.
    await b.round([place]);
    expect(b.deleted).toEqual([LIST]);
  });

  it('the list of descriptions not read: nothing is written over what is there', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    const b = device('B');
    await a.round([place]);
    await b.round([place]);
    // Renamed on A; B, not reading the folder of lists, keeps the old name and writes nothing.
    a.setLists([{ id: LIST, name: 'Trip', updatedAt: 2 }]);
    await a.round([place]);
    const before = store.files.get(meta());
    const { place: down } = unreadable(store, (path) => path === 'lists');
    await b.round([down]);
    expect(store.files.get(meta())).toBe(before);
    await b.round([place]);
    expect(b.lists().map((l) => l.name)).toEqual(['Trip']);
  });

  it('own numbers not read in a place: no pack takes a number used there before', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    await a.round([place]);
    const numbers = () =>
      [...store.files.keys()]
        .filter((p) => p.startsWith(`lists/${LIST}/events/dev-A/`))
        .map((p) => Number(p.slice(-'0000000000.json'.length, -'.json'.length)));
    const used = Math.max(...numbers());
    expect(used).toBeGreaterThan(0);
    // The same device id again, without the record (a new installation of a copied profile);
    // its folder of packs not readable this round.
    const x = device('X', [{ id: LIST, name: 'Holiday' }]);
    const asA = { ...x.self, id: deviceId('dev-A') };
    const { place: down } = unreadable(store, (path) => path.includes('/events/dev-A'));
    await x.as(() => x.sync.round([down], undefined, asA));
    // No record with a number from nothing: the list waits.
    expect(x.log).toHaveBeenCalledWith('list-error', expect.anything());
    expect(await x.records.load(LIST)).toBeUndefined();
    // Readable again: it goes on after the numbers used there.
    await x.as(() => x.sync.round([place], undefined, asA));
    expect((await x.records.load(LIST))?.seq).toBeGreaterThanOrEqual(used);
  });

  it('a device note not read stays as read before', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    const b = device('B');
    await a.round([place]);
    await b.round([place]);
    expect(b.sync.devices().map((d) => d.member)).toContain('dev-A');
    const { place: down } = unreadable(store, (path) => path === 'devices/dev-A.json');
    await b.round([down]);
    expect(b.sync.devices().map((d) => d.member)).toContain('dev-A');
  });
});

describe('a place that fails', () => {
  /** A store that refuses to write the files whose path passes `refused`. */
  function refusing(refused: (path: string) => boolean) {
    const store = new MemoryStore();
    const put = store.put.bind(store);
    store.put = (path, text) =>
      refused(path) ? Promise.reject(new Error('507 Insufficient Storage')) : put(path, text);
    return store;
  }

  it('the other places go on; the failing one is noted with why', async () => {
    const good = new MemoryStore();
    const bad = refusing((path) => path.startsWith('lists/'));
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    await a.round([placeOn(good, placeId('good')), placeOn(bad, placeId('bad'))]);
    expect(good.files.has(meta())).toBe(true);
    expect([...good.files.keys()].some((p) => p.includes('/events/'))).toBe(true);
    expect([...bad.files.keys()].some((p) => p.startsWith('lists/'))).toBe(false);
    expect(a.sync.placeErrors().get('bad')).toBe('507 Insufficient Storage');
    expect(a.sync.placeErrors().has('good')).toBe(false);
    expect(a.log).toHaveBeenCalledWith('list-place-error', {
      place: 'bad',
      message: 'Error',
    });
    // Writing again next round: noted no longer.
    bad.put = MemoryStore.prototype.put.bind(bad);
    await a.round([placeOn(good, placeId('good')), placeOn(bad, placeId('bad'))]);
    expect(a.sync.placeErrors().size).toBe(0);
    expect([...bad.files.keys()].some((p) => p.includes('/events/'))).toBe(true);
  });

  it('a place that refuses the device note: the round goes on, the other places get theirs', async () => {
    const good = new MemoryStore();
    const bad = refusing((path) => path.startsWith('devices/'));
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    // The refusing place first: nothing after it may be left out.
    await a.round([placeOn(bad, placeId('bad')), placeOn(good, placeId('good'))]);
    expect(good.files.has('devices/dev-A.json')).toBe(true);
    expect(bad.files.has('devices/dev-A.json')).toBe(false);
    // The lists went out to both.
    for (const store of [bad, good]) {
      expect([...store.files.keys()].some((p) => p.includes('/events/'))).toBe(true);
    }
    expect(a.sync.placeErrors().get('bad')).toBe('507 Insufficient Storage');
    expect(a.sync.placeErrors().has('good')).toBe(false);
    // Another device on the good place sees this one, and its list.
    const b = device('B');
    await b.round([placeOn(good, placeId('good'))]);
    expect(b.sync.devices().map((d) => d.member)).toContain('dev-A');
    expect(b.lists().map((l) => l.id)).toEqual([LIST]);
  });

  // Was a bug, fixed in 0.46.0: a list's description (meta.json) is written only when the lists here and in the
  // places differ (`mergeLists(...).write`), and the newest description over all places
  // counts. A place that missed it (not reachable, or set up later) never gets it until the
  // list itself changes: its events arrive, but a device that uses only that place
  // never learns that the list exists.
  it('a place that missed the description gets it once it writes again', async () => {
    const good = new MemoryStore();
    const bad = refusing((path) => path.startsWith('lists/'));
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    await a.round([placeOn(good, placeId('good')), placeOn(bad, placeId('bad'))]);
    bad.put = MemoryStore.prototype.put.bind(bad);
    await a.round([placeOn(good, placeId('good')), placeOn(bad, placeId('bad'))]);
    expect([...bad.files.keys()].some((p) => p.includes('/events/'))).toBe(true);
    expect(bad.files.has(meta())).toBe(true);
  });

  it('a device on a place set up later sees the list (as for events)', async () => {
    const one = new MemoryStore();
    const two = new MemoryStore();
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    await a.round([placeOn(one, placeId('one'))]);
    await a.round([placeOn(one, placeId('one')), placeOn(two, placeId('two'))]);
    expect([...two.files.keys()].some((p) => p.includes('/events/'))).toBe(true);
    const b = device('B');
    await b.round([placeOn(two, placeId('two'))]);
    expect(b.lists().map((l) => l.id)).toEqual([LIST]);
  });

  // Was a bug, fixed in 0.46.0: a place that fails only while the lists' descriptions are written (meta.json,
  // secret.json) is noted in `placeErrors`, but `round` starts the map anew before the
  // events (`placeErrors = new Map()`), so the error is gone by the end of the round: the
  // place looks fine in the status, and its error is logged again for the events if those
  // fail too (twice per round).
  it('a place failing only for the descriptions stays noted after the round', async () => {
    const good = new MemoryStore();
    const bad = refusing((path) => path.endsWith('/meta.json'));
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    await a.round([placeOn(good, placeId('good')), placeOn(bad, placeId('bad'))]);
    expect(bad.files.has(meta())).toBe(false);
    expect(a.log).toHaveBeenCalledWith('list-place-error', expect.anything());
    expect(a.sync.placeErrors().get('bad')).toBe('507 Insufficient Storage');
  });
});

describe('snapshots', () => {
  it('a snapshot that cannot be written is said, and nothing is tidied away', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    place.log.writeSnapshot = () => Promise.reject(new TypeError('no room'));
    const prune = vi.spyOn(place.log, 'prune');
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    await a.round([place]);
    expect(a.log).toHaveBeenCalledWith('list-snapshot-error', {
      list: LIST,
      place: 'folder',
      message: 'TypeError',
    });
    expect(a.sync.placeErrors().get('folder')).toBe('no room');
    expect(prune).not.toHaveBeenCalled();
    // The events stay; another device still gets the list.
    const b = device('B');
    await b.round([place]);
    b.status.set(LIST, 'active');
    await b.round([place]);
    expect(hasTab(b, 'Hotel')).toBe(true);
  });

  it('a place that fails the snapshot keeps no other place from it, and gets it next round', async () => {
    const bad = new MemoryStore();
    const good = new MemoryStore();
    const badPlace = placeOn(bad, placeId('bad'));
    const goodPlace = placeOn(good, placeId('good'));
    const write = badPlace.log.writeSnapshot.bind(badPlace.log);
    badPlace.log.writeSnapshot = () => Promise.reject(new TypeError('no room'));
    const prune = vi.spyOn(badPlace.log, 'prune');
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    // The failing place first: the one after it still gets the snapshot.
    await a.round([badPlace, goodPlace]);
    const snapshots = (store: MemoryStore) =>
      [...store.files.keys()].filter((path) => path.includes('/snapshots/'));
    expect(snapshots(good)).toHaveLength(1);
    expect(snapshots(bad)).toHaveLength(0);
    expect(prune).not.toHaveBeenCalled();
    expect(a.sync.placeErrors().get('bad')).toBe('no room');
    // Back: the next round brings it, though no snapshot is due by then.
    badPlace.log.writeSnapshot = write;
    await a.round([badPlace, goodPlace]);
    expect(snapshots(bad)).toHaveLength(1);
    expect(a.sync.placeErrors().has('bad')).toBe(false);
  });

  it('tidying up waits only for the devices that read the list, not one without its key', async () => {
    const { place, a, key } = await privateOnA();
    const b = device('B', [{ id: LIST, name: 'Secret', private: true }]);
    await b.keys.saveListKey(LIST, key);
    // C uses the same place but has no key for the list: it never writes a snapshot of it.
    const c = device('C');
    await c.round([place]);
    // B reads the list and writes its snapshot; A sees all three notes.
    await b.round([place]);
    await a.round([place]);
    // A day later A changes the list: its snapshot is due, and what both read can go.
    a.tree.insert(
      {
        id: 'later',
        type: 'tab',
        chromeTabId: null,
        url: 'https://later.example',
        title: 'Later',
        pinned: false,
        active: false,
      },
      'w',
    );
    const real = Date.now.bind(Date);
    const day = vi.spyOn(Date, 'now').mockImplementation(() => real() + 25 * 60 * 60 * 1000);
    const prune = vi.spyOn(place.log, 'prune');
    try {
      await a.round([place]);
    } finally {
      day.mockRestore();
    }
    expect(prune).toHaveBeenCalled();
    expect(prune.mock.calls[0]![0]).toBe(LIST);
  });

  it('removing a device keeps its snapshots: they may be the only cover of tidied events', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    await a.round([place]);
    store.files.set(`lists/${LIST}/snapshots/dev-old.json`, '{}');
    store.files.set('devices/dev-old.json', '{}');
    await a.as(() => a.sync.removeDevice(deviceId('dev-old')));
    expect(store.files.has(`lists/${LIST}/snapshots/dev-old.json`)).toBe(true);
    // Its note gives way to the mark that it was removed.
    const left = await openText(undefined, store.files.get('devices/dev-old.json')!, {
      context: 'presence|dev-old',
    });
    expect(JSON.parse(left)).toEqual({ removed: expect.any(Number) });
    expect(store.files.has(`lists/${LIST}/snapshots/dev-A.json`)).toBe(true);
  });

  /** Devices A and B and an old one, on two places; A and B have seen the old one. */
  async function withOldDevice() {
    const one = new MemoryStore();
    const two = new MemoryStore();
    const places = [placeOn(one, placeId('one')), placeOn(two, placeId('two'))];
    const a = device('A', [{ id: LIST, name: 'Holiday' }]);
    withTab(a);
    const b = device('B');
    const old = device('Old');
    for (const d of [old, a, b, a, b]) await d.round(places);
    const ids = (d: ReturnType<typeof device>) => d.sync.devices().map((m) => m.member);
    expect(ids(a)).toContain('dev-Old');
    expect(ids(b)).toContain('dev-Old');
    return { one, two, places, a, b, old, ids };
  }

  it('removing a device: a place that fails does not stop the others, and is finished later', async () => {
    const { one, two, places, a, ids } = await withOldDevice();
    const put = one.put.bind(one);
    one.put = () => Promise.reject(new Error('offline'));
    await a.as(() => a.sync.removeDevice(deviceId('dev-Old')));
    // The second place got the mark although the first one failed.
    const opened = (store: MemoryStore) =>
      openText(undefined, store.files.get('devices/dev-Old.json')!, {
        context: 'presence|dev-Old',
      }).then((text) => JSON.parse(text) as Record<string, unknown>);
    expect(await opened(two)).toEqual({ removed: expect.any(Number) });
    expect(a.log).toHaveBeenCalledWith('device-remove-failed', { place: 'one', message: 'Error' });
    // The first place is back: the next round finishes the removal there, and the device
    // does not reappear from the note left in it.
    one.put = put;
    await a.round(places);
    expect(await opened(one)).toEqual({ removed: expect.any(Number) });
    expect(ids(a)).not.toContain('dev-Old');
  });

  it('a device removed on one device is removed on the others too, until it writes again', async () => {
    const { places, a, b, old, ids } = await withOldDevice();
    await a.as(() => a.sync.removeDevice(deviceId('dev-Old')));
    await b.round(places);
    expect(ids(b)).not.toContain('dev-Old');
    // Not waited for on B either.
    expect(Object.keys(await b.as(() => removedDevicesSetting.getValue()))).toEqual(['dev-Old']);
    // It was not gone after all: its next note brings it back everywhere.
    const real = Date.now.bind(Date);
    const later = vi.spyOn(Date, 'now').mockImplementation(() => real() + 10 * 60 * 1000);
    try {
      await old.round(places);
    } finally {
      later.mockRestore();
    }
    await a.round(places);
    await b.round(places);
    expect(ids(a)).toContain('dev-Old');
    expect(ids(b)).toContain('dev-Old');
    expect(await b.as(() => removedDevicesSetting.getValue())).toEqual({});
  });

  it('a mark stamped far ahead counts as made now: the device is back once it writes', async () => {
    const { one, two, places, b, old, ids } = await withOldDevice();
    // Someone with the storage key puts a mark from the far future in place of its note.
    const far = Date.now() + 365 * 24 * 60 * 60 * 1000;
    const mark = await sealText(undefined, JSON.stringify({ removed: far }), 'presence|dev-Old');
    for (const store of [one, two]) store.files.set('devices/dev-Old.json', mark);
    await b.round(places);
    expect(ids(b)).not.toContain('dev-Old');
    const upTo = (await b.as(() => removedDevicesSetting.getValue()))[deviceId('dev-Old')];
    expect(upTo).toBeLessThan(far);
    // Written back as it counts here.
    const there = await openText(undefined, one.files.get('devices/dev-Old.json')!, {
      context: 'presence|dev-Old',
    });
    expect(JSON.parse(there)).toEqual({ removed: upTo });
    expect(b.log).toHaveBeenCalledWith('device-mark-ahead', expect.anything());
    // Its next note is newer: it is back, and waited for again.
    const real = Date.now.bind(Date);
    const later = vi.spyOn(Date, 'now').mockImplementation(() => real() + 10 * 60 * 1000);
    try {
      await old.round(places);
      await b.round(places);
    } finally {
      later.mockRestore();
    }
    expect(ids(b)).toContain('dev-Old');
  });
});

describe('a list made public again', () => {
  it('its description is in the clear with its name, its secret only the mark', async () => {
    const { store, place, a, key } = await privateOnA();
    const b = device('B', [{ id: LIST, name: 'Secret', private: true }]);
    await b.keys.saveListKey(LIST, key);
    await b.round([place]);
    a.setLists([{ id: LIST, name: 'Open', updatedAt: Date.now() + 1000 }]);
    a.rekeyed.add(LIST);
    await a.round([place]);
    const opened = JSON.parse(
      await openText(undefined, store.files.get(meta())!, { context: `meta|${LIST}` }),
    ) as { name: string; private?: boolean };
    expect(opened.name).toBe('Open');
    expect(opened.private).toBeUndefined();
    expect(a.rekeyed.size).toBe(0);
    // The secret is now only the mark, sealed with the list's key: no name.
    const mark = JSON.parse(
      await openText(key, store.files.get(secret())!, { context: `secret|${LIST}` }),
    ) as { name: string; madePublicAt?: number };
    expect(mark.name).toBe('');
    expect(mark.madePublicAt).toBeDefined();
    // Its events are readable without the list's key now.
    const packs = [...store.files].filter(([p]) => p.includes('/events/'));
    expect(packs.length).toBeGreaterThan(0);
    for (const [path, text] of packs) {
      const [member, file] = path.split('/').slice(-2);
      const context = `pack|${LIST}|${member}|${Number(file!.slice(0, -5))}`;
      const events = JSON.parse(await openText(undefined, text, { context })) as RoomEvent[];
      expect(Array.isArray(events)).toBe(true);
    }
    // A device with the key follows: proven by the mark.
    await b.round([place]);
    expect(b.lists()).toEqual([expect.objectContaining({ id: LIST, name: 'Open' })]);
    expect(b.lists()[0]?.private).toBeUndefined();
  });

  it('public on another device with a newer time: no device makes it public again', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([place]);
    const b = device('B');
    await b.round([place]);
    expect(b.lists().map((l) => l.id)).toEqual([LIST]);
    // A makes it private.
    const madePrivate = Date.now();
    await a.keys.saveListKey(LIST, (await generateKey()).key);
    a.setLists([{ id: LIST, name: 'Holiday', updatedAt: madePrivate, private: true }]);
    a.rekeyed.add(LIST);
    await a.round([place]);
    // B renamed it before it saw that (or its clock is ahead): newer, but public.
    b.setLists([{ id: LIST, name: 'Renamed', updatedAt: madePrivate + 60_000 }]);
    await b.round([place]);
    // B cannot open it: locked there, and nothing public written over it.
    expect(await b.as(() => lockedListsSetting.getValue())).toEqual([LIST]);
    expect(store.files.has(secret())).toBe(true);
    const there = JSON.parse(
      await openText(undefined, store.files.get(meta())!, { context: `meta|${LIST}` }),
    ) as { private?: boolean };
    expect(there.private).toBe(true);
    await a.round([place]);
    expect(a.lists()[0]?.private).toBe(true);
    for (const [path, text] of store.files) {
      const clear = await openText(undefined, text).catch(() => '');
      if (path.includes('/events/')) expect(clear, path).not.toContain('Hotel');
    }
  });
});

describe('a list made private while a storage location was away (#180)', () => {
  // Was a bug: forgetting the place that was away dropped the clearing it was still owed, and
  // connected again it kept the list's old packs, readable without the list's key.
  it('forgotten meanwhile and connected again: it is cleared before anything is read', async () => {
    const folder = new MemoryStore();
    const dav = new MemoryStore();
    const p1 = placeOn(folder, placeId('local'));
    const p2 = placeOn(dav, placeId('webdav'));
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([p1, p2]);
    // Another device adds a tab there while the list is public.
    const b = device('B', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    await b.round([p2]);
    b.tree.insert(
      {
        id: 't2',
        type: 'tab',
        chromeTabId: null,
        url: 'https://example.org',
        title: 'Hotel B',
        pinned: false,
        active: false,
      },
      'w',
    );
    await b.round([p2]);
    const readable = async (store: MemoryStore) => {
      const found: string[] = [];
      for (const [path, text] of store.files) {
        if (!path.startsWith(`lists/${LIST}/`)) continue;
        // ignore: sealed with the list's key: not readable without it, as it should be.
        const clear = await openText(undefined, text).catch(() => '');
        if (clear.includes('Hotel')) found.push(path);
      }
      return found;
    };
    expect(await readable(dav)).toContain(`lists/${LIST}/events/dev-B/0000000001.json`);
    // Made private on A while WebDAV is away: only the folder is cleared and written anew.
    await a.keys.saveListKey(LIST, (await generateKey()).key);
    a.setLists([{ id: LIST, name: 'Holiday', updatedAt: Date.now(), private: true }]);
    a.rekeyed.add(LIST);
    await a.as(() => a.sync.round([p1], undefined, a.self, [p1.id, p2.id]));
    expect(await readable(folder)).toEqual([]);
    // WebDAV forgotten on A, then the same WebDAV connected again.
    await a.sync.forgetPlaces([p2.id]);
    a.log.mockClear();
    await a.round([p1, p2]);
    await a.round([p1, p2]);
    expect(await readable(dav)).toEqual([]);
    expect(a.log).toHaveBeenCalledWith('list-place-cleared', { list: LIST });
  });
});

describe('joining a private list through the list sync', () => {
  it('with an invitation: request, check, compare, approve, and the list is there', async () => {
    const { place, a, b, key } = await privateOnA();
    await b.round([place]);
    await b.as(() => b.sync.join(inviteCode(LIST)));
    expect(b.sync.ids()).toContain(LIST);
    await a.round([place]);
    expect(a.joinRequests).toEqual([['B · Chrome', LIST]]);
    const [request] = await a.as(() => listRequestsSetting.getValue());
    expect(request?.listId).toBe(LIST);
    // Said once, not every round.
    await a.round([place]);
    expect(a.joinRequests).toHaveLength(1);

    await a.as(() => a.sync.checkJoin(request!.id));
    expect((await a.as(() => listRequestsSetting.getValue()))[0]?.offered).toBe(true);
    await b.round([place]);
    const [outgoing] = await b.as(() => listJoinsSetting.getValue());
    expect(outgoing?.code).toMatch(/^\d{3} \d{3}$/);
    await a.round([place]);
    const [shown] = await a.as(() => listRequestsSetting.getValue());
    expect(shown?.code).toBe(outgoing?.code);

    await a.as(() => a.sync.approveJoin(request!.id));
    expect(await a.as(() => listRequestsSetting.getValue())).toEqual([]);
    expect(a.log).toHaveBeenCalledWith('list-join-approved', {});
    // Not confirmed on the new device yet: the answer waits, no key is kept.
    await b.round([place]);
    expect(b.log).not.toHaveBeenCalledWith('list-joined', {});
    expect(await b.keys.loadListKey(LIST)).toBeUndefined();
    await b.as(() => b.sync.confirmJoin(outgoing!.id));
    expect((await b.as(() => listJoinsSetting.getValue()))[0]?.confirmed).toBe(true);
    expect(await b.round([place])).toBe(true);
    expect(b.log).toHaveBeenCalledWith('list-joined', {});
    expect(await b.as(() => listJoinsSetting.getValue())).toEqual([]);
    expect(await exportRaw((await b.keys.loadListKey(LIST))!)).toEqual(await exportRaw(key));
    await b.round([place]);
    expect(b.lists().map((l) => l.name)).toEqual(['Secret']);
  });

  // Someone who can write to the place swaps the request and shows a key of their own after
  // "Check". The device with the key computes only with the request as it noted it first,
  // so the intruder's key matches nothing: no code to compare, and nothing to approve.
  it('a request and reveal swapped in after "Check" give no code, and the key does not go out', async () => {
    const { store, place, a, b } = await privateOnA();
    await b.round([place]);
    await b.as(() => b.sync.join(inviteCode(LIST)));
    await a.round([place]);
    const [request] = await a.as(() => listRequestsSetting.getValue());
    await a.as(() => a.sync.checkJoin(request!.id));

    const intruder = await newJoinKeys();
    const intruderPub = await publicKeyText(intruder);
    const folder = `lists/${LIST}/join/${request!.id}`;
    const original = JSON.parse(store.files.get(`${folder}/request.json`)!) as JoinRequest;
    store.files.set(
      `${folder}/request.json`,
      JSON.stringify({ ...original, commit: await commitTo(intruderPub) }),
    );
    store.files.set(`${folder}/reveal.json`, JSON.stringify({ pub: intruderPub }));
    await a.round([place]);
    await a.round([place]);

    const [shown] = await a.as(() => listRequestsSetting.getValue());
    expect(shown?.commit).toBe(original.commit);
    expect(shown?.revealPub).toBeUndefined();
    expect(shown?.code).toBeUndefined();
    await expect(a.as(() => a.sync.approveJoin(request!.id))).rejects.toThrow('no-key');
    expect(store.files.has(`${folder}/answer.json`)).toBe(false);
  });

  it('a request is kept as first noted while its folder cannot be read', async () => {
    const { store, place, a, b } = await privateOnA();
    await b.round([place]);
    await b.as(() => b.sync.join(inviteCode(LIST)));
    await a.round([place]);
    await a.as(async () => a.sync.checkJoin((await listRequestsSetting.getValue())[0]!.id));
    const [noted] = await a.as(() => listRequestsSetting.getValue());
    expect(noted?.offered).toBe(true);
    // The join folder does not answer for a round: unknown, so nothing is forgotten.
    const list = store.list.bind(store);
    store.list = (path: string) =>
      path.includes('/join') ? Promise.reject(new Error('offline')) : list(path);
    await a.round([place]);
    expect(await a.as(() => listRequestsSetting.getValue())).toEqual([noted]);
    // Readable again: still the same request, not a new one to be told about.
    store.list = list;
    await a.round([place]);
    expect((await a.as(() => listRequestsSetting.getValue()))[0]).toMatchObject({
      id: noted!.id,
      commit: noted!.commit,
      offered: true,
    });
    expect(a.joinRequests).toHaveLength(1);
  });

  it('rejected: the request is gone there and here', async () => {
    const { store, place, a, b } = await privateOnA();
    await b.round([place]);
    await b.as(() => b.sync.join(inviteCode(LIST)));
    await a.round([place]);
    const [request] = await a.as(() => listRequestsSetting.getValue());
    await a.as(() => a.sync.rejectJoin(request!.id));
    expect(await a.as(() => listRequestsSetting.getValue())).toEqual([]);
    expect([...store.files.keys()].some((p) => p.includes('/join/'))).toBe(false);
    expect(await b.keys.loadListKey(LIST)).toBeUndefined();
  });

  it('cancelled by the new device: its request leaves the places', async () => {
    const { store, place, b } = await privateOnA();
    await b.round([place]);
    await b.as(() => b.sync.join(inviteCode(LIST)));
    expect([...store.files.keys()].some((p) => p.includes('/join/'))).toBe(true);
    const [outgoing] = await b.as(() => listJoinsSetting.getValue());
    await b.as(() => b.sync.cancelJoin(outgoing!.id));
    expect(await b.as(() => listJoinsSetting.getValue())).toEqual([]);
    expect([...store.files.keys()].some((p) => p.includes('/join/'))).toBe(false);
  });

  /**
   * A place that runs a step once, right after a round read a join's files (`file`: one of
   * them): the round goes on with what it read.
   */
  class JoinHooked extends MemoryStore {
    onJoin: (() => Promise<void>) | undefined;
    file = '';
    private async hook(path: string) {
      const step = this.onJoin;
      if (!step || !path.includes('/join/') || !path.endsWith(this.file)) return;
      this.onJoin = undefined;
      await step();
    }
    override async get(path: string) {
      const read = await super.get(path);
      await this.hook(path);
      return read;
    }
    override async list(path: string) {
      const read = await super.list(path);
      await this.hook(path);
      return read;
    }
  }

  it('a join cancelled while a round follows it stays cancelled', async () => {
    const store = new JoinHooked();
    const { place, b } = await privateOnA(store);
    await b.round([place]);
    await b.as(() => b.sync.join(inviteCode(LIST)));
    const [outgoing] = await b.as(() => listJoinsSetting.getValue());
    // The round reads the join's files; the user cancels it right then.
    store.onJoin = () => b.sync.cancelJoin(outgoing!.id);
    await b.round([place]);
    expect(store.onJoin).toBeUndefined();
    expect(await b.as(() => listJoinsSetting.getValue())).toEqual([]);
  });

  it('a join asked for while a round follows the others is kept', async () => {
    const store = new JoinHooked();
    const { place, b } = await privateOnA(store);
    const OTHER_LIST = listId('66666666-7777-8888-9999-000000000000');
    await b.round([place]);
    await b.as(() => b.sync.join(inviteCode(LIST)));
    store.onJoin = () => b.sync.join(inviteCode(OTHER_LIST));
    await b.round([place]);
    expect(store.onJoin).toBeUndefined();
    const joins = await b.as(() => listJoinsSetting.getValue());
    expect(joins.map((j) => j.listId).sort()).toEqual([LIST, OTHER_LIST].sort());
  });

  it('a request rejected while a round reads it does not come back', async () => {
    const store = new JoinHooked();
    const { place, a, b } = await privateOnA(store);
    await b.round([place]);
    await b.as(() => b.sync.join(inviteCode(LIST)));
    await a.round([place]);
    const [request] = await a.as(() => listRequestsSetting.getValue());
    // Offered, and the new device showed its key: the next round reads it, and the user
    // rejects the request right then.
    await a.as(() => a.sync.checkJoin(request!.id));
    await b.round([place]);
    store.file = '/reveal.json';
    store.onJoin = () => a.sync.rejectJoin(request!.id);
    await a.round([place]);
    expect(store.onJoin).toBeUndefined();
    expect(await a.as(() => listRequestsSetting.getValue())).toEqual([]);
  });

  it('refuses what is no invitation, and joining before any place is known', async () => {
    const { place, a, b } = await privateOnA();
    await expect(b.as(() => b.sync.join('TBL-nonsense'))).rejects.toThrow('not-an-invite');
    await expect(b.as(() => b.sync.join(inviteCode(LIST)))).rejects.toThrow('no-place');
    await expect(a.as(() => a.sync.checkJoin('unknown'))).rejects.toThrow('gone');
    await expect(a.as(() => a.sync.approveJoin('unknown'))).rejects.toThrow('gone');
    await expect(a.as(() => a.sync.rejectJoin('unknown'))).rejects.toThrow('gone');
    await b.round([place]);
    await expect(b.as(() => b.sync.join(inviteCode(LIST)))).resolves.toBeUndefined();
  });
});

describe('a read-only list a round does not read, after the background started anew', () => {
  const shownTabs = (d: ReturnType<typeof device>) =>
    d.sync
      .passive()
      .flatMap((p) =>
        p.nodes.filter((n) => n.type === 'tab').map((n) => n.type === 'tab' && n.title),
      );
  /** A private list of A, read only on B with its key; B's background then started anew. */
  async function privateReadOnlyOnB() {
    const { store, place, a, b, key } = await privateOnA();
    await b.keys.addPendingListKey(key);
    await b.round([place]);
    // Joined, it arrives not loaded; set to read only here.
    expect(b.status.get(LIST)).toBe('unloaded');
    b.status.set(LIST, 'passive');
    await b.round([place]);
    expect(shownTabs(b)).toEqual(['Hotel']);
    b.restart();
    expect(b.sync.passive()).toEqual([]);
    return { store, place, a, b };
  }

  it('its description not read this round (unsure): shown from its record', async () => {
    const { store, b } = await privateReadOnlyOnB();
    const fail = () => Promise.reject(new Error('offline'));
    const down = placeOn(
      Object.assign(Object.create(store) as MemoryStore, {
        get: (path: string) => (path === secret() ? fail() : store.get(path)),
      }),
    );
    const listFiles = () =>
      new Map([...store.files].filter(([path]) => path.startsWith(`lists/${LIST}/`)));
    const files = listFiles();
    await b.round([down]);
    expect(shownTabs(b)).toEqual(['Hotel']);
    // Nothing of the list written.
    expect(listFiles()).toEqual(files);
  });

  it('its key not here: shown from its record, nothing written', async () => {
    const { b } = await privateReadOnlyOnB();
    await b.keys.clearListKey(LIST);
    const empty = new MemoryStore();
    await b.round([placeOn(empty)]);
    expect(b.lists().map((l) => l.id)).toEqual([LIST]);
    expect(shownTabs(b)).toEqual(['Hotel']);
    expect([...empty.files.keys()].filter((path) => path.startsWith('lists/'))).toEqual([]);
  });

  it('no place opened at all: shown from its record all the same', async () => {
    const { b } = await privateReadOnlyOnB();
    await b.round([]);
    expect(shownTabs(b)).toEqual(['Hotel']);
  });

  it('set to another status while its record is read: not shown', async () => {
    const { b } = await privateReadOnlyOnB();
    // The record is read from the database (nothing in memory after the start): the status
    // changes while it is read.
    const get = IDBObjectStore.prototype.get;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (
      this: IDBObjectStore,
      query: IDBValidKey | IDBKeyRange,
    ) {
      if (this.name === 'records' && query === LIST) b.status.set(LIST, 'unloaded');
      return get.call(this, query);
    });
    try {
      await b.round([]);
    } finally {
      spy.mockRestore();
    }
    expect(b.status.get(LIST)).toBe('unloaded');
    expect(b.sync.passive()).toEqual([]);
  });
});

describe('a list made private elsewhere, one place still holding it as it was', () => {
  // Was a bug: any place whose description of the list opened kept a device without the new
  // key on the list as it was, also when it was older than the private one another place held.
  // The device stayed public and read the list's new packs with the wrong key in every round.
  const places = () => ({
    server: placeOn(new MemoryStore(), placeId('server')),
    dav: placeOn(new MemoryStore(), placeId('webdav')),
  });
  const lockedOn = (d: ReturnType<typeof device>) => d.as(() => lockedListsSetting.getValue());
  const described = async (place: ListPlace) =>
    JSON.parse(
      await openText(undefined, (await place.store.get(meta()))!, { context: `meta|${LIST}` }),
    ) as { name: string; private?: boolean; updatedAt: number; deletedAt?: number };
  /** A public list of A on both places, B following it. */
  async function publicOnBoth() {
    const { server, dav } = places();
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([server, dav]);
    const b = device('B');
    await b.round([server, dav]);
    expect(b.lists()).toEqual([expect.objectContaining({ id: LIST, name: 'Holiday' })]);
    // Arrived not loaded; B reads it (read only), as after choosing so in the settings.
    b.status.set(LIST, 'passive');
    await b.round([server, dav]);
    return { server, dav, a, b };
  }
  /** A makes the list private (or public), with a new key, the round reaching only `reached`. */
  async function makePrivate(
    a: ReturnType<typeof device>,
    on: boolean,
    at: number,
    reached: ListPlace[],
    all: ListPlace[],
  ) {
    if (on) await a.keys.saveListKey(LIST, (await generateKey()).key);
    a.setLists([{ id: LIST, name: 'Holiday', updatedAt: at, ...(on ? { private: true } : {}) }]);
    a.rekeyed.add(LIST);
    await a.as(() =>
      a.sync.round(
        reached,
        undefined,
        a.self,
        all.map((p) => p.id),
      ),
    );
  }

  it('made private while a place was away: locked here, its packs not read, nothing written over it', async () => {
    const { server, dav, a, b } = await publicOnBoth();
    // The server is away while A makes the list private: it keeps the public description.
    await makePrivate(a, true, Date.now(), [dav], [server, dav]);
    expect((await described(server)).private).toBeUndefined();
    expect((await described(dav)).private).toBe(true);
    b.log.mockClear();
    await b.round([server, dav]);
    expect(await lockedOn(b)).toEqual([LIST]);
    // Kept, as it was: locked is not deleted.
    expect(b.lists()).toEqual([expect.objectContaining({ id: LIST, name: 'Holiday' })]);
    expect(b.deleted).toEqual([]);
    // Nothing of the list read with the wrong key, and nothing public written over the private one.
    expect(b.log).not.toHaveBeenCalledWith('list-pack-waiting', expect.anything());
    expect((await described(dav)).private).toBe(true);
    // Back, the server gets the private description too; B stays locked.
    await a.round([server, dav]);
    await b.round([server, dav]);
    expect((await described(server)).private).toBe(true);
    expect(await lockedOn(b)).toEqual([LIST]);
    // Made public again, B follows.
    await makePrivate(a, false, Date.now() + 1000, [server, dav], [server, dav]);
    await b.round([server, dav]);
    expect(await lockedOn(b)).toEqual([]);
    expect(b.lists()[0]?.private).toBeUndefined();
  });

  it('a place only this device uses keeps the list public: locked all the same', async () => {
    const { server, dav, a, b } = await publicOnBoth();
    // B alone also syncs with a folder of its own, which got the list's public description.
    const own = placeOn(new MemoryStore(), placeId('own'));
    await b.round([server, dav, own]);
    expect((await described(own)).private).toBeUndefined();
    await makePrivate(a, true, Date.now(), [server, dav], [server, dav]);
    b.log.mockClear();
    await b.round([server, dav, own]);
    await b.round([server, dav, own]);
    expect(await lockedOn(b)).toEqual([LIST]);
    expect(b.lists()).toEqual([expect.objectContaining({ id: LIST, name: 'Holiday' })]);
    expect(b.log).not.toHaveBeenCalledWith('list-pack-waiting', expect.anything());
    for (const place of [server, dav]) expect((await described(place)).private).toBe(true);
  });

  it('locked, then rounds without the place that holds the private description: still locked', async () => {
    const { server, dav, a, b } = await publicOnBoth();
    // The server is away while A makes the list private: it keeps the public description.
    await makePrivate(a, true, Date.now(), [dav], [server, dav]);
    await b.round([server, dav]);
    expect(await lockedOn(b)).toEqual([LIST]);
    const listFiles = () =>
      new Map(
        [...(server.store as MemoryStore).files].filter(([path]) =>
          path.startsWith(`lists/${LIST}/`),
        ),
      );
    const before = listFiles();
    b.log.mockClear();
    // A quick round with the server alone, and a round in which the other place does not answer.
    const silent = placeOn(
      Object.assign(Object.create(dav.store) as MemoryStore, {
        list: () => Promise.reject(new Error('offline')),
        get: () => Promise.reject(new Error('offline')),
      }),
      dav.id,
    );
    for (const reached of [[server], [server, silent]]) {
      await b.as(() => b.sync.round(reached, undefined, b.self, [server.id, dav.id]));
      expect(await lockedOn(b)).toEqual([LIST]);
      expect(b.sync.lockedLoaded()).toEqual([LIST]);
    }
    // Nothing of the list read with the wrong key or written with the storage key alone.
    expect(b.log).not.toHaveBeenCalledWith('list-pack-waiting', expect.anything());
    expect(listFiles()).toEqual(before);
    expect(b.lists()).toEqual([expect.objectContaining({ id: LIST, name: 'Holiday' })]);
    // Made public again by A, newer, where only the server holds it: B follows without the other.
    await makePrivate(a, false, Date.now() + 1000, [server], [server, dav]);
    await b.as(() => b.sync.round([server], undefined, b.self, [server.id, dav.id]));
    expect(await lockedOn(b)).toEqual([]);
    expect(b.lists()[0]?.private).toBeUndefined();
  });

  // Was a bug: a read-only list was shown from what the background held in memory, refilled
  // only by a round that reads the list. Locked, no round reads it: after a restart of the
  // background it was shown nowhere.
  it('locked and read only here, the background started anew: still shown as last read, still locked', async () => {
    const { server, dav, a, b } = await publicOnBoth();
    expect(b.status.get(LIST)).toBe('passive');
    const shown = () =>
      b.sync.passive().map((p) => ({
        name: p.machine.name,
        tabs: p.nodes.filter((n) => n.type === 'tab').map((n) => n.type === 'tab' && n.title),
      }));
    const before = shown();
    expect(before).toEqual([{ name: 'Holiday', tabs: ['Hotel'] }]);
    await makePrivate(a, true, Date.now(), [dav], [server, dav]);
    await b.round([server, dav]);
    expect(await lockedOn(b)).toEqual([LIST]);
    expect(shown()).toEqual(before);
    const listFiles = () =>
      [server, dav].map(
        (place) =>
          new Map(
            [...(place.store as MemoryStore).files].filter(([path]) =>
              path.startsWith(`lists/${LIST}/`),
            ),
          ),
      );
    const files = listFiles();
    b.restart();
    expect(b.sync.passive()).toEqual([]);
    b.log.mockClear();
    expect(await b.round([server, dav])).toBe(true);
    expect(await lockedOn(b)).toEqual([LIST]);
    expect(b.sync.lockedLoaded()).toEqual([LIST]);
    expect(shown()).toEqual(before);
    // Nothing of the list read with the wrong key, and nothing written.
    expect(b.log).not.toHaveBeenCalledWith('list-pack-waiting', expect.anything());
    expect(listFiles()).toEqual(files);
    // Renamed here while locked: shown with its new name.
    b.setLists(b.lists().map((l) => (l.id === LIST ? { ...l, name: 'Trip' } : l)));
    await b.round([server, dav]);
    expect(shown()).toEqual([{ name: 'Trip', tabs: ['Hotel'] }]);
    // Set to "Not loaded" here: no longer shown, also after another restart.
    b.status.set(LIST, 'unloaded');
    await b.round([server, dav]);
    expect(b.sync.passive()).toEqual([]);
    b.restart();
    await b.round([server, dav]);
    expect(b.sync.passive()).toEqual([]);
  });

  // Was a bug: active here when it was locked, changed here, then set to read only: the
  // record from before the lock was shown over the entries parked with the list.
  it('locked while active here, changed, then read only: the record from before is not shown', async () => {
    const { server, dav, a, b } = await publicOnBoth();
    b.status.set(LIST, 'active');
    await b.round([server, dav]);
    expect(hasTab(b, 'Hotel')).toBe(true);
    await makePrivate(a, true, Date.now(), [dav], [server, dav]);
    await b.round([server, dav]);
    expect(await lockedOn(b)).toEqual([LIST]);
    b.tree.insert(
      {
        id: 'added',
        type: 'tab',
        chromeTabId: null,
        url: 'https://example.com/added',
        title: 'Added while locked',
        pinned: false,
        active: false,
      },
      'w',
    );
    b.status.set(LIST, 'passive');
    await b.round([server, dav]);
    expect(b.sync.passive()).toEqual([]);
    b.restart();
    await b.round([server, dav]);
    expect(b.sync.passive()).toEqual([]);
  });

  it("a held lock and the list's key entered: unlocked by the round that reaches the place holding it", async () => {
    const { server, dav, a, b } = await publicOnBoth();
    await makePrivate(a, true, Date.now(), [dav], [server, dav]);
    await b.round([server, dav]);
    expect(await lockedOn(b)).toEqual([LIST]);
    await b.keys.addPendingListKey((await a.keys.loadListKey(LIST))!);
    // A quick round without that place: still locked, the key still waiting.
    await b.as(() => b.sync.round([server], undefined, b.self, [server.id, dav.id]));
    expect(await lockedOn(b)).toEqual([LIST]);
    expect(await b.keys.pendingListKeys()).toHaveLength(1);
    expect(b.lists()[0]?.private).toBeUndefined();
    // With it: the key opens the very description that locked the list.
    await b.round([server, dav]);
    expect(await lockedOn(b)).toEqual([]);
    expect(await b.as(() => lockedListsAtSetting.getValue())).toEqual({});
    expect(b.lists()).toEqual([expect.objectContaining({ id: LIST, private: true })]);
    expect(await b.keys.pendingListKeys()).toEqual([]);
  });

  it('a held lock through a round that could not read the private description: still locked', async () => {
    const { server, dav, a, b } = await publicOnBoth();
    await makePrivate(a, true, Date.now(), [dav], [server, dav]);
    await b.round([server, dav]);
    // Only the place holding it, and its sealed description not read there.
    const unread = placeOn(
      Object.assign(Object.create(dav.store) as MemoryStore, {
        get: (path: string) =>
          path === secret() ? Promise.reject(new Error('offline')) : dav.store.get(path),
      }),
      dav.id,
    );
    await b.as(() => b.sync.round([unread], undefined, b.self, [server.id, dav.id]));
    expect(await lockedOn(b)).toEqual([LIST]);
    // Then the server alone, with the list as it was: still locked.
    await b.as(() => b.sync.round([server], undefined, b.self, [server.id, dav.id]));
    expect(await lockedOn(b)).toEqual([LIST]);
  });

  /** B with the list locked, then deleted there, after a quick round and a full one. */
  async function lockedThenDeleted() {
    const { server, dav, a, b } = await publicOnBoth();
    await makePrivate(a, true, Date.now(), [dav], [server, dav]);
    await b.round([server, dav]);
    expect(await b.as(() => lockedListsAtSetting.getValue())).toEqual({
      [LIST]: expect.any(Number),
    });
    // Deleted here (as the settings do), then a quick round with the server alone, then a full one.
    b.setLists([]);
    await b.as(() => b.sync.round([server], undefined, b.self, [server.id, dav.id]));
    expect((await described(server)).deletedAt).toBeUndefined();
    await b.round([server, dav]);
    return { server, dav, a, b };
  }
  const noDeletion = async (...places: ListPlace[]) => {
    for (const place of places) expect((await described(place)).deletedAt).toBeUndefined();
  };

  it('a locked list deleted here: no deletion mark goes out, nothing public over the private description', async () => {
    const { server, dav, a, b } = await lockedThenDeleted();
    // Its key cannot be proven here: the deletion stays here, and the private description stays.
    expect((await described(dav)).private).toBe(true);
    await noDeletion(server, dav);
    // Not shown as locked here, where the list is gone; the lock is still held for its record.
    expect(await lockedOn(b)).toEqual([]);
    expect(b.sync.lockedLoaded()).toEqual([]);
    expect(await b.as(() => lockedListsAtSetting.getValue())).toEqual({
      [LIST]: expect.any(Number),
    });
    // A, holding the key, is not touched.
    await a.round([server, dav]);
    expect(a.lists()).toEqual([expect.objectContaining({ id: LIST, private: true })]);
  });

  it('deleted here while locked, then made public again: the deletion never goes out, the list arrives again', async () => {
    const { server, dav, a, b } = await lockedThenDeleted();
    await makePrivate(a, false, Date.now() + 1000, [server, dav], [server, dav]);
    await b.round([server, dav]);
    expect(await b.as(() => lockedListsAtSetting.getValue())).toEqual({});
    await noDeletion(server, dav);
    expect(b.lists()).toEqual([expect.objectContaining({ id: LIST, name: 'Holiday' })]);
    expect(b.lists()[0]?.private).toBeUndefined();
    // Like any list new here: not loaded.
    expect(b.status.get(LIST)).toBe('unloaded');
    expect(b.log).toHaveBeenCalledWith('list-locked-deletion-dropped', { list: LIST });
    await a.round([server, dav]);
    expect(a.deleted).toEqual([]);
    expect(a.lists()).toEqual([expect.objectContaining({ id: LIST })]);
  });

  it('deleted here while locked, then its key entered: the deletion never goes out, the list arrives private', async () => {
    const { server, dav, a, b } = await lockedThenDeleted();
    await b.keys.addPendingListKey((await a.keys.loadListKey(LIST))!);
    await b.round([server, dav]);
    expect(await b.as(() => lockedListsAtSetting.getValue())).toEqual({});
    await noDeletion(server, dav);
    expect(b.lists()).toEqual([expect.objectContaining({ id: LIST, private: true })]);
    await a.round([server, dav]);
    expect(a.deleted).toEqual([]);
    expect(a.lists()).toEqual([expect.objectContaining({ id: LIST, private: true })]);
  });

  it('private, public and private again, the server away at the end: locked here', async () => {
    const { server, dav, a, b } = await publicOnBoth();
    const at = Date.now();
    await makePrivate(a, true, at, [server, dav], [server, dav]);
    await b.round([server, dav]);
    expect(await lockedOn(b)).toEqual([LIST]);
    await makePrivate(a, false, at + 1000, [server, dav], [server, dav]);
    await b.round([server, dav]);
    expect(await lockedOn(b)).toEqual([]);
    // Private again with a new key; the server keeps the public description and its mark.
    await makePrivate(a, true, at + 2000, [dav], [server, dav]);
    expect((await described(server)).private).toBeUndefined();
    b.log.mockClear();
    await b.round([server, dav]);
    expect(await lockedOn(b)).toEqual([LIST]);
    expect(b.log).not.toHaveBeenCalledWith('list-pack-waiting', expect.anything());
    // A with the key is not misled by the older public description: it stays private and puts
    // the private description back there.
    await a.round([server, dav]);
    expect(a.lists()[0]?.private).toBe(true);
    expect((await described(server)).private).toBe(true);
    expect(a.log).toHaveBeenCalledWith('list-rekeyed', { list: LIST, here: true });
  });
});

describe('lists new to this device arrive not loaded', () => {
  const OTHER = listId('22222222-3333-4444-5555-666666666666');

  it('a device set up later finds the lists of the others not loaded, its own stays active', async () => {
    const place = placeOn(new MemoryStore());
    const a = device('A', [
      { id: LIST, name: 'Holiday', updatedAt: 1 },
      { id: OTHER, name: 'Work', updatedAt: 1 },
    ]);
    withTab(a);
    await a.round([place]);
    const own = listId('33333333-4444-5555-6666-777777777777');
    const b = device('B', [{ id: own, name: 'Mine', updatedAt: 1 }]);
    await b.round([place]);
    const ids = b.lists().map((l) => l.id);
    expect(ids.sort()).toEqual([LIST, OTHER, own].sort());
    expect(b.status.get(LIST)).toBe('unloaded');
    expect(b.status.get(OTHER)).toBe('unloaded');
    // Its own list has no status: active.
    expect(b.status.has(own)).toBe(false);
    // Not loaded before the lists show it: a list without a status counts as active.
    expect(b.statusAtEdit.at(-1)?.get(LIST)).toBe('unloaded');
    expect(b.statusAtEdit.at(-1)?.get(OTHER)).toBe('unloaded');
    expect(b.sync.passive()).toEqual([]);
    expect(b.tree.get('t')).toBeUndefined();
    // On A, B's list arrives not loaded too; A's own lists keep their status.
    await a.round([place]);
    expect(a.status.get(own)).toBe('unloaded');
    expect(a.status.has(LIST)).toBe(false);
  });

  it('lists already here keep their status, round after round', async () => {
    const place = placeOn(new MemoryStore());
    const a = device('A', [
      { id: LIST, name: 'Holiday', updatedAt: 1 },
      { id: OTHER, name: 'Work', updatedAt: 1 },
    ]);
    withTab(a);
    await a.round([place]);
    const b = device('B');
    await b.round([place]);
    b.status.set(LIST, 'passive');
    b.status.delete(OTHER);
    await b.round([place]);
    // Renamed on A: no list new here, nothing set again.
    a.setLists([
      { id: LIST, name: 'Vacation', updatedAt: 2 },
      { id: OTHER, name: 'Job', updatedAt: 2 },
    ]);
    await a.round([place]);
    await b.round([place]);
    expect(b.status.get(LIST)).toBe('passive');
    expect(b.status.has(OTHER)).toBe(false);
    const names = b.lists().map((l) => l.name);
    expect(names.sort()).toEqual(['Job', 'Vacation']);
  });

  it('loaded later, it shows everything; nothing of it is sent as deleted', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([place]);
    const b = device('B');
    await b.round([place]);
    await b.round([place]);
    expect(b.status.get(LIST)).toBe('unloaded');
    expect(hasTab(b, 'Hotel')).toBe(false);
    b.status.delete(LIST);
    await b.round([place]);
    expect(hasTab(b, 'Hotel')).toBe(true);
    // Nothing B sent says an entry is gone, and A keeps everything.
    const sent: RoomEvent[] = [];
    for (const [path, text] of store.files) {
      if (!path.startsWith(`lists/${LIST}/events/dev-B/`)) continue;
      sent.push(...(JSON.parse(await openText(undefined, text)) as RoomEvent[]));
    }
    expect(sent.filter((e) => e.deleted)).toEqual([]);
    await a.round([place]);
    expect(hasTab(a, 'Hotel')).toBe(true);
  });

  it('deleted here without ever being loaded: the deletion goes out, the list does not come back', async () => {
    const place = placeOn(new MemoryStore());
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([place]);
    const b = device('B', [{ id: OTHER, name: 'Mine', updatedAt: 1 }]);
    await b.round([place]);
    expect(b.status.get(LIST)).toBe('unloaded');
    // Deleted here (as the settings do).
    b.setLists(b.lists().filter((l) => l.id !== LIST));
    await b.round([place]);
    await b.round([place]);
    expect(b.lists().map((l) => l.id)).toEqual([OTHER]);
    const there = JSON.parse(
      await openText(undefined, (await place.store.get(meta()))!, { context: `meta|${LIST}` }),
    ) as { deletedAt?: number };
    expect(there.deletedAt).toEqual(expect.any(Number));
    // Only that list: B's own one is untouched, there and on A.
    const other = JSON.parse(
      await openText(undefined, (await place.store.get(meta(OTHER)))!, {
        context: `meta|${OTHER}`,
      }),
    ) as { name: string; deletedAt?: number };
    expect(other).toMatchObject({ name: 'Mine' });
    expect(other.deletedAt).toBeUndefined();
    await a.round([place]);
    expect(a.lists().some((l) => l.id === OTHER)).toBe(true);
  });

  it('not loaded, then read only, then active: everything shows, nothing is sent as deleted', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([place]);
    const b = device('B');
    await b.round([place]);
    expect(b.status.get(LIST)).toBe('unloaded');
    b.status.set(LIST, 'passive');
    await b.round([place]);
    expect(JSON.stringify(b.sync.passive())).toContain('Hotel');
    b.status.delete(LIST);
    await b.round([place]);
    expect(hasTab(b, 'Hotel')).toBe(true);
    expect(b.sync.passive()).toEqual([]);
    await b.round([place]);
    const sent: RoomEvent[] = [];
    for (const [path, text] of store.files) {
      if (!path.startsWith(`lists/${LIST}/events/dev-B/`)) continue;
      sent.push(...(JSON.parse(await openText(undefined, text)) as RoomEvent[]));
    }
    expect(sent.filter((e) => e.deleted)).toEqual([]);
    await a.round([place]);
    expect(hasTab(a, 'Hotel')).toBe(true);
  });

  it('never loaded, set to read only in a round that does not read it: not shown as an empty list', async () => {
    const place = placeOn(new MemoryStore());
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([place]);
    const b = device('B');
    await b.round([place]);
    b.status.set(LIST, 'passive');
    // No place opened, before and after the background starts anew.
    await b.round([]);
    expect(b.sync.passive()).toEqual([]);
    b.restart();
    await b.round([]);
    expect(b.sync.passive()).toEqual([]);
    // Read once a place answers.
    await b.round([place]);
    expect(JSON.stringify(b.sync.passive())).toContain('Hotel');
  });

  it('its record not made for a list not loaded: said in the log, not in the sync warning', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([place]);
    const b = device('B');
    const failing: ListPlace = {
      ...place,
      log: Object.assign(Object.create(place.log) as FileLog, {
        lastSeq: () => Promise.reject(new Error('offline')),
      }),
    };
    await b.round([failing]);
    expect(b.status.get(LIST)).toBe('unloaded');
    expect(b.sync.listErrors().has(LIST)).toBe(false);
    expect(b.log).toHaveBeenCalledWith('list-error', { list: LIST, message: expect.any(String) });
    expect(await b.records.load(LIST)).toBeUndefined();
    // The next round makes it.
    await b.round([place]);
    expect(await b.records.load(LIST)).toBeDefined();
  });

  it('a private list arrives not loaded; locked there later, it gives no warning', async () => {
    const { place, a, b, key } = await privateOnA();
    await b.keys.addPendingListKey(key);
    await b.round([place]);
    expect(b.lists().map((l) => [l.id, l.private])).toEqual([[LIST, true]]);
    expect(b.status.get(LIST)).toBe('unloaded');
    expect(b.sync.passive()).toEqual([]);
    // A gives it a new key: locked on B, which has the old one, but not loaded there.
    await a.keys.saveListKey(LIST, (await generateKey()).key);
    a.setLists([{ id: LIST, name: 'Secret', private: true, updatedAt: Date.now() }]);
    a.rekeyed.add(LIST);
    await a.round([place]);
    await b.round([place]);
    expect(await b.as(() => lockedListsSetting.getValue())).toEqual([LIST]);
    expect(b.sync.lockedLoaded()).toEqual([]);
    expect(b.lists().map((l) => l.id)).toEqual([LIST]);
  });

  // A key change empties every storage location of the list and sends it anew from what was
  // read of it here. The settings no longer offer one for a list not read here; a mark for
  // one all the same waits, and nothing of the list leaves the storage location.
  it('its key changed here before it was ever read: the storage location keeps its events', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([place]);
    const b = device('B');
    await b.round([place]);
    expect(b.status.get(LIST)).toBe('unloaded');
    const ofA = () =>
      [...store.files.keys()].filter((path) => path.startsWith(`lists/${LIST}/events/dev-A/`));
    const before = ofA();
    expect(before.length).toBeGreaterThan(0);
    await b.keys.saveListKey(LIST, (await generateKey()).key);
    b.setLists([{ id: LIST, name: 'Holiday', private: true, updatedAt: Date.now() }]);
    b.rekeyed.add(LIST);
    await b.round([place]);
    expect(ofA()).toEqual(before);
    expect(b.rekeyed.has(LIST)).toBe(true);
    expect(b.log).not.toHaveBeenCalledWith('list-place-cleared', expect.anything());
    expect(b.log).toHaveBeenCalledWith('list-rekey-waits', { list: LIST });
    // Loaded later, still nothing read of it: the change still waits, nothing leaves.
    b.status.delete(LIST);
    await b.round([place]);
    await b.round([place]);
    expect(ofA()).toEqual(before);
    expect(b.rekeyed.has(LIST)).toBe(true);
    expect(b.log).not.toHaveBeenCalledWith('list-place-cleared', expect.anything());
    // Nothing of the change went out: the description is as A wrote it, A is not locked, and
    // the settings here know the change waits (the list is public in the storage location).
    const described = JSON.parse(
      await openText(undefined, (await store.get(meta()))!, { context: `meta|${LIST}` }),
    ) as { name: string; private?: boolean };
    expect(described).toEqual(expect.objectContaining({ name: 'Holiday' }));
    expect(described.private).toBeUndefined();
    expect(store.files.has(secret())).toBe(false);
    await a.round([place]);
    expect(await a.as(() => lockedListsSetting.getValue())).toEqual([]);
    expect(await b.as(() => listsRekeyWaitingSetting.getValue())).toEqual({ [LIST]: false });
    // Cancelled (as the settings do): the mark goes, the list is public here again, and it is
    // read as it is in the storage location.
    b.rekeyed.delete(LIST);
    b.setLists([{ id: LIST, name: 'Holiday', updatedAt: Date.now() }]);
    await b.round([place]);
    await b.round([place]);
    expect(hasTab(b, 'Hotel')).toBe(true);
    expect(await b.as(() => listsRekeyWaitingSetting.getValue())).toEqual({});
    expect(ofA()).toEqual(before);
  });

  it('its key changed here while active, its record lost: the change waits while a storage location describes it', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([place]);
    const b = device('B');
    await b.round([place]);
    // No record here (storing it failed when the list arrived), and loaded.
    await b.sync.forget(LIST);
    b.status.delete(LIST);
    const ofA = () =>
      [...store.files.keys()].filter((path) => path.startsWith(`lists/${LIST}/events/dev-A/`));
    const before = ofA();
    await b.keys.saveListKey(LIST, (await generateKey()).key);
    b.setLists([{ id: LIST, name: 'Holiday', private: true, updatedAt: Date.now() }]);
    b.rekeyed.add(LIST);
    await b.round([place]);
    expect(ofA()).toEqual(before);
    expect(b.log).not.toHaveBeenCalledWith('list-place-cleared', expect.anything());
    expect(b.rekeyed.has(LIST)).toBe(true);
    expect(store.files.has(secret())).toBe(false);
  });

  it('its key changed here after a round read it: the change goes out, also when not loaded now', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Holiday', updatedAt: 1 }]);
    withTab(a);
    await a.round([place]);
    const b = device('B');
    await b.round([place]);
    b.status.set(LIST, 'passive');
    await b.round([place]);
    await b.keys.saveListKey(LIST, (await generateKey()).key);
    b.setLists([{ id: LIST, name: 'Holiday', private: true, updatedAt: Date.now() }]);
    b.rekeyed.add(LIST);
    // Set to not loaded before the round: what it read of the list goes out with the new key.
    b.status.set(LIST, 'unloaded');
    await b.round([place]);
    expect(b.rekeyed.has(LIST)).toBe(false);
    expect(b.log).toHaveBeenCalledWith('list-rekeyed', { list: LIST, here: true });
    b.status.set(LIST, 'passive');
    await b.round([place]);
    expect(
      b.sync
        .passive()
        .some((remote) =>
          [...remote.nodes.values()].some((n) => n.type === 'tab' && n.title === 'Hotel'),
        ),
    ).toBe(true);
  });
});

describe('a list locked by a new key elsewhere', () => {
  const lockedOn = (d: ReturnType<typeof device>) => d.as(() => lockedListsSetting.getValue());
  /** A private list on A and B; A gives it a new key, B (with the key of before) is locked. */
  async function newKeyOnA(lockB = true) {
    const store = new MemoryStore();
    const place = placeOn(store);
    const t0 = Date.now() - 100_000;
    const a = device('A', [{ id: LIST, name: 'Secret', private: true, updatedAt: t0 }]);
    withTab(a);
    const before = (await generateKey()).key;
    await a.keys.saveListKey(LIST, before);
    await a.round([place]);
    const b = device('B', [{ id: LIST, name: 'Secret', private: true, updatedAt: t0 }]);
    await b.keys.saveListKey(LIST, before);
    await b.round([place]);
    await a.round([place]);
    const now = (await generateKey()).key;
    await a.keys.saveListKey(LIST, now);
    a.setLists([{ id: LIST, name: 'Secret', private: true, updatedAt: t0 + 1000 }]);
    a.rekeyed.add(LIST);
    await a.round([place]);
    if (lockB) {
      await b.round([place]);
      expect(await lockedOn(b)).toEqual([LIST]);
    }
    const opensWith = async (key: CryptoKey) =>
      openText(key, (await store.get(secret()))!, { context: `secret|${LIST}` }).then(
        () => true,
        () => false,
      );
    const files = () =>
      [...store.files.keys()].filter((f) => f.includes('/events/') || f.includes('/snapshots/'));
    return { store, place, a, b, before, now, t0, opensWith, files };
  }

  it('renamed here: the lock holds, the description stays as it is', async () => {
    const { place, a, b, before, now, t0, opensWith, files } = await newKeyOnA();
    b.setLists([{ id: LIST, name: 'Renamed', private: true, updatedAt: t0 + 2000 }]);
    b.tree.insert(
      { id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST, name: 'B' },
      ROOT_ID,
    );
    await b.round([place]);
    await b.round([place]);
    expect(await lockedOn(b)).toEqual([LIST]);
    expect(Object.keys(await b.as(() => lockedListsAtSetting.getValue()))).toEqual([LIST]);
    expect(await opensWith(now)).toBe(true);
    expect(await opensWith(before)).toBe(false);
    expect(files().some((f) => f.includes('dev-B'))).toBe(false);
    await a.round([place]);
    expect(await lockedOn(a)).toEqual([]);
    // Kept here; with the key of now entered, the rename goes out.
    expect(b.lists()[0]?.name).toBe('Renamed');
    await b.keys.addPendingListKey(now);
    await b.round([place]);
    expect(await lockedOn(b)).toEqual([]);
    await a.round([place]);
    expect(a.lists()[0]?.name).toBe('Renamed');
    expect(await lockedOn(a)).toEqual([]);
  });

  it('renamed here before the round that finds the lock: the lock holds', async () => {
    const { place, b, before, now, t0, opensWith } = await newKeyOnA(false);
    b.setLists([{ id: LIST, name: 'Renamed', private: true, updatedAt: t0 + 2000 }]);
    await b.round([place]);
    expect(await lockedOn(b)).toEqual([LIST]);
    expect(await opensWith(now)).toBe(true);
    expect(await opensWith(before)).toBe(false);
  });

  it('made public here: the lock holds, the storage location stays as it is', async () => {
    const { store, place, a, b, now, t0, opensWith, files } = await newKeyOnA();
    a.tree.insert(
      { id: 'wa', type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST, name: 'A' },
      ROOT_ID,
    );
    await a.round([place]);
    const kept = files();
    expect(kept.length).toBeGreaterThan(0);
    b.setLists([{ id: LIST, name: 'Secret', updatedAt: t0 + 2000 }]);
    b.rekeyed.add(LIST);
    await b.round([place]);
    await b.round([place]);
    expect(await lockedOn(b)).toEqual([LIST]);
    expect(files()).toEqual(kept);
    expect(await opensWith(now)).toBe(true);
    const described = JSON.parse(
      await openText(undefined, (await store.get(meta()))!, { context: `meta|${LIST}` }),
    ) as { name: string; private?: boolean };
    expect(described).toEqual(expect.objectContaining({ name: '', private: true }));
    // The change waits until the list opens here.
    expect(b.rekeyed.has(LIST)).toBe(true);
    expect(b.log).not.toHaveBeenCalledWith('list-place-cleared', expect.anything());
    await a.round([place]);
    expect(await lockedOn(a)).toEqual([]);
  });

  it('made public there: the lock holds until the key of now is entered here', async () => {
    const { store, place, a, b, before, now, t0, files } = await newKeyOnA();
    a.setLists([{ id: LIST, name: 'Secret', updatedAt: t0 + 2000 }]);
    a.rekeyed.add(LIST);
    await a.round([place]);
    await b.round([place]);
    await b.round([place]);
    expect(await lockedOn(b)).toEqual([LIST]);
    const described = async () =>
      JSON.parse(
        await openText(undefined, (await store.get(meta()))!, { context: `meta|${LIST}` }),
      ) as { name: string; private?: boolean };
    expect((await described()).private).toBeUndefined();
    const sealed = (await store.get(secret()))!;
    const opens = (key: CryptoKey) =>
      openText(key, sealed, { context: `secret|${LIST}` }).then(
        () => true,
        () => false,
      );
    expect(await opens(before)).toBe(false);
    expect(files().some((f) => f.includes('dev-B'))).toBe(false);
    await a.round([place]);
    expect(await lockedOn(a)).toEqual([]);
    expect(a.lists()[0]?.private).toBeUndefined();
    // The key of now entered here: the mark is proven, and the list follows to public.
    await b.keys.addPendingListKey(now);
    await b.round([place]);
    expect(await lockedOn(b)).toEqual([]);
    expect(b.lists()[0]?.private).toBeUndefined();
    expect(await b.keys.pendingListKeys()).toEqual([]);
    await a.round([place]);
    expect(await lockedOn(a)).toEqual([]);
    expect((await described()).private).toBeUndefined();
  });

  it('its own key change marked, the list not changed yet (a stop between): it goes out, unlocked', async () => {
    const store = new MemoryStore();
    const place = placeOn(store);
    const a = device('A', [{ id: LIST, name: 'Secret', private: true, updatedAt: 1 }]);
    withTab(a);
    await a.keys.saveListKey(LIST, (await generateKey()).key);
    await a.round([place]);
    await a.round([place]);
    a.rekeyed.add(LIST);
    const mine = (await generateKey()).key;
    await a.keys.saveListKey(LIST, mine);
    await a.round([place]);
    await a.round([place]);
    expect(await lockedOn(a)).toEqual([]);
    expect(a.rekeyed.has(LIST)).toBe(false);
    const opens = await openText(mine, (await store.get(secret()))!, {
      context: `secret|${LIST}`,
    }).then(
      () => true,
      () => false,
    );
    expect(opens).toBe(true);
  });

  it('a key change marked here before the lock was found: the list goes out with it, unlocked', async () => {
    const { place, b, before, t0, opensWith } = await newKeyOnA();
    const mine = (await generateKey()).key;
    await b.keys.saveListKey(LIST, mine);
    b.setLists([{ id: LIST, name: 'Secret', private: true, updatedAt: t0 + 2000 }]);
    b.rekeyed.add(LIST);
    await b.round([place]);
    expect(await lockedOn(b)).toEqual([]);
    expect(await opensWith(mine)).toBe(true);
    expect(await opensWith(before)).toBe(false);
    expect(b.rekeyed.has(LIST)).toBe(false);
  });
});
