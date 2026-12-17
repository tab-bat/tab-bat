/**
 * One device id, one installation: after a crash of the computer a device goes on with its id,
 * and a copied browser profile is recognised, with nothing lost until then.
 *
 * A crash of the computer (not of the background) takes back what the browser had written but
 * the system not yet put on the disk: `storage.local` and the databases go back to an earlier
 * state, one without the other or both, and the browser session is gone. What went to the
 * storage locations stays there. The two databases (the tree, the lists' records) go back
 * together here; one of them alone is another case.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { isDeviceId, newDeviceId, type DeviceId } from '../guards';
import { FileLog, MemoryStore } from '../lists/event-log';
import { recordDb } from '../lists/record-store';
import type { ListRecord } from '../lists/replica';
import { machineIdSetting } from '../settings';
import { PRESENCE_AGAIN_MS, STRANGER_MS } from '../shared/presence';
import { openText, sealText } from '../sync/format';
import { seeded } from '../test/nothing-lost';
import { listId, placeId } from '../tree/test-tree';
import { Tree } from '../tree/tree';
import { ROOT_ID, type TabNode, type TreeNode } from '../tree/types';
import { createListSync, type ListPlace } from './list-sync';

const LIST = listId('list-shared');
const MINUTE = 60_000;
let run = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 0, 5, 12) });
});
afterEach(() => {
  vi.useRealTimers();
});

const wait = (ms: number) => vi.setSystemTime(Date.now() + ms);

const placeOn = (store: MemoryStore, id = 'folder'): ListPlace => ({
  id: placeId(id),
  store,
  log: new FileLog(store),
});

/** What is on the disk: `storage.local` on one side, the databases on the other. */
interface Disk {
  settings: Record<string, unknown>;
  db: { nodes: TreeNode[]; record: ListRecord | undefined };
}

/** An installation with its own disk, browser session and id; `from`: a copy of another's. */
async function installed(name: string, from?: Disk) {
  const namespace = `identity-${name}-${++run}`;
  const database = recordDb(namespace);
  let tree = Tree.empty();
  let settings: Record<string, unknown> = {};
  let session: Record<string, unknown> = {};
  let sharedIds = 0;
  const make = () =>
    createListSync({
      inQueue: (step) => Promise.resolve(step(tree)),
      inQueueSaved: (step) => Promise.resolve({ value: step(tree), saved: true }),
      follow: () => undefined,
      lists: () => [{ id: LIST, name: 'Holiday' }],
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
      onSharedId: () => {
        sharedIds++;
        void machineIdSetting.setValue(newDeviceId());
      },
      namespace,
    });
  let sync = make();

  /** Runs a step with this installation's storage in the browser. */
  async function as<T>(step: () => Promise<T>): Promise<T> {
    await fakeBrowser.storage.local.clear();
    await fakeBrowser.storage.session.clear();
    await fakeBrowser.storage.local.set(settings);
    await fakeBrowser.storage.session.set(session);
    try {
      return await step();
    } finally {
      settings = await fakeBrowser.storage.local.get();
      session = await fakeBrowser.storage.session.get();
    }
  }
  const id = () =>
    as(async () => {
      const stored = await machineIdSetting.getValue();
      if (isDeviceId(stored)) return stored;
      const made = newDeviceId();
      await machineIdSetting.setValue(made);
      return made;
    });
  const device = {
    get tree() {
      return tree;
    },
    get sync() {
      return sync;
    },
    sharedIds: () => sharedIds,
    id,
    as,
    async round(places: ListPlace[], configured?: ListPlace[]) {
      const self = { id: await id(), name, browser: 'Chrome', app: '' };
      const all = (configured ?? places).map((place) => place.id);
      await as(() => sync.round(places, undefined, self, all));
      wait(1000);
    },
    add(tab: string) {
      if (!tree.get('w')) {
        tree.insert(
          { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST, name: 'W' },
          ROOT_ID,
        );
      }
      tree.insert(
        {
          id: tab,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${tab}`,
          title: tab,
          pinned: false,
          active: false,
        },
        'w',
      );
    },
    rename: (tab: string, title: string) => tree.update<TabNode>(tab, { title }),
    tabs: () => [...tree.all()].flatMap((n) => (n.type === 'tab' ? [n.id] : [])).sort(),
    title: (tab: string) => (tree.get(tab) as TabNode | undefined)?.title,
    async disk(): Promise<Disk> {
      const record = await database.load(LIST);
      return structuredClone({ settings, db: { nodes: [...tree.all()], record } });
    },
    /** The browser started anew from what is on the disk (after a crash: from before). */
    async start({ settings: kept, db }: Partial<Disk> = {}) {
      session = {};
      if (kept) settings = structuredClone(kept);
      if (db) {
        const { nodes, record } = structuredClone(db);
        tree = Tree.fromNodes(nodes);
        if (record) await database.save(record);
        else await database.forget(LIST);
      }
      sync = make();
    },
    /** Only the background started anew, in the same browser session. */
    wake() {
      sync = make();
    },
  };
  await device.start(from);
  return device;
}

const notesIn = (store: MemoryStore) =>
  [...store.files.keys()].filter((path) => path.startsWith('devices/'));

const packsOf = (store: MemoryStore, id: DeviceId) =>
  [...store.files.keys()].filter((path) => path.startsWith(`lists/${LIST}/events/${id}/`)).sort();

describe('after a crash of the computer', () => {
  /** A device that synced, then went on for a while; `before` is what the disk still has. */
  async function crashed(places: ListPlace[]) {
    const a = await installed('A');
    a.add('one');
    await a.round(places);
    wait(PRESENCE_AGAIN_MS);
    await a.round(places);
    const before = await a.disk();
    a.add('two');
    await a.round(places);
    a.rename('one', 'renamed');
    wait(PRESENCE_AGAIN_MS);
    await a.round(places);
    return { a, before, id: await a.id() };
  }

  it.each(['settings', 'databases', 'both'] as const)(
    'goes on with its id and loses nothing (gone back: %s)',
    async (what) => {
      const store = new MemoryStore();
      const places = [placeOn(store)];
      const b = await installed('B');
      const { a, before, id } = await crashed(places);
      await b.round(places);
      expect(b.tabs()).toEqual(['one', 'two']);
      const packs = new Map(packsOf(store, id).map((path) => [path, store.files.get(path)]));

      await a.start({
        ...(what !== 'databases' ? { settings: before.settings } : {}),
        ...(what !== 'settings' ? { db: before.db } : {}),
      });
      a.add('three');
      for (let i = 0; i < 4; i++) {
        await a.round(places);
        wait(PRESENCE_AGAIN_MS);
        await b.round(places);
      }
      expect(a.sharedIds()).toBe(0);
      expect(await a.id()).toBe(id);
      // No second device left behind.
      expect(notesIn(store)).toHaveLength(2);
      // No pack was written over, and what had gone out before the crash is back here.
      for (const [path, text] of packs) expect(store.files.get(path), path).toBe(text);
      for (const device of [a, b]) {
        expect(device.tabs()).toEqual(['one', 'three', 'two']);
        expect(device.title('one')).toBe('renamed');
      }
    },
  );

  it('that took the whole browser session along: noted once, the id stays', async () => {
    const store = new MemoryStore();
    const places = [placeOn(store)];
    const { a, id } = await crashed(places);
    const before = await a.disk();
    await a.start();
    wait(MINUTE);
    await a.round(places);
    // Nothing of that session reached the disk.
    await a.start(before);
    for (let i = 0; i < 4; i++) {
      wait(PRESENCE_AGAIN_MS);
      await a.round(places);
    }
    expect(a.sharedIds()).toBe(0);
    expect(await a.id()).toBe(id);
  });

  it('on a note of an older version, which names no session: noted once, the id stays', async () => {
    const store = new MemoryStore();
    const places = [placeOn(store)];
    const { a, before, id } = await crashed(places);
    const path = `devices/${id}.json`;
    const context = `presence|${id}`;
    const note = JSON.parse(
      await openText(undefined, store.files.get(path)!, { context }),
    ) as Record<string, unknown>;
    delete note.run;
    delete note.lasted;
    store.files.set(path, await sealText(undefined, JSON.stringify(note), context));
    await a.start(before);
    for (let i = 0; i < 4; i++) {
      await a.round(places);
      wait(PRESENCE_AGAIN_MS);
    }
    expect(a.sharedIds()).toBe(0);
    expect(await a.id()).toBe(id);
  });

  it('with several storage locations, one of them away at first: the id stays', async () => {
    const one = placeOn(new MemoryStore(), 'one');
    const two = placeOn(new MemoryStore(), 'two');
    const { a, id } = await crashed([one, two]);
    const before = await a.disk();
    await a.start();
    wait(MINUTE);
    await a.round([one, two]);
    await a.start(before);
    await a.round([one], [one, two]);
    for (let i = 0; i < 4; i++) {
      wait(PRESENCE_AGAIN_MS);
      await a.round([one, two]);
    }
    expect(a.sharedIds()).toBe(0);
    expect(await a.id()).toBe(id);
  });

  it('right after the clock was put right: the session was short all the same', async () => {
    const store = new MemoryStore();
    const places = [placeOn(store)];
    const { a, id } = await crashed(places);
    const before = await a.disk();
    await a.start();
    await a.round(places);
    wait(2 * 60 * MINUTE);
    await a.round(places);
    await a.start(before);
    for (let i = 0; i < 3; i++) {
      wait(MINUTE);
      await a.round(places);
    }
    expect(a.sharedIds()).toBe(0);
    expect(await a.id()).toBe(id);
  });

  it('with the clock set back: the id stays, also while a location keeps the note from before', async () => {
    const one = placeOn(new MemoryStore(), 'one');
    const held = new MemoryStore();
    const two = placeOn(held, 'two');
    const { a, id } = await crashed([one, two]);
    const before = await a.disk();
    await a.start();
    await a.round([one, two]);
    await a.start(before);
    wait(-60 * MINUTE);
    const put = held.put.bind(held);
    held.put = (path, text) =>
      path.startsWith('devices/') ? Promise.reject(new Error('503')) : put(path, text);
    for (let i = 0; i < 4; i++) {
      await a.round([one, two]);
      wait(PRESENCE_AGAIN_MS);
    }
    expect(a.sharedIds()).toBe(0);
    expect(await a.id()).toBe(id);
  });
});

describe('a copied browser profile', () => {
  /** A device that synced, and a copy of its profile made then. */
  async function copied(store: MemoryStore) {
    const places = [placeOn(store)];
    const a = await installed('A');
    a.add('one');
    await a.round(places);
    const id = await a.id();
    const copy = await installed('Copy', await a.disk());
    expect(await copy.id()).toBe(id);
    return { a, copy, places, id };
  }
  it('both running: one takes a new id by the first note of the other, nothing is lost', async () => {
    const store = new MemoryStore();
    const { a, copy, places, id } = await copied(store);
    a.add('from-a');
    copy.add('from-copy');
    wait(PRESENCE_AGAIN_MS);
    await copy.round(places);
    await a.round(places);
    expect(a.sharedIds() + copy.sharedIds()).toBe(1);
    // One of them keeps the id.
    expect([await a.id(), await copy.id()].filter((now) => now === id)).toHaveLength(1);
    for (let i = 0; i < 4; i++) {
      wait(PRESENCE_AGAIN_MS);
      await a.round(places);
      await copy.round(places);
    }
    expect(a.sharedIds() + copy.sharedIds()).toBe(1);
    expect(a.tabs()).toEqual(['from-a', 'from-copy', 'one']);
    expect(copy.tabs()).toEqual(a.tabs());
  });

  it('whose clock is behind is recognised too, also from a session the copy knows', async () => {
    const store = new MemoryStore();
    const { a, copy, places } = await copied(store);
    const HOUR = 60 * MINUTE;
    for (let i = 0; i < 4; i++) {
      wait(PRESENCE_AGAIN_MS);
      await a.round(places);
      wait(-HOUR);
      await copy.round(places);
      wait(HOUR);
    }
    expect(a.sharedIds() + copy.sharedIds()).toBe(1);
  });

  it('used one after the other, never at the same time: recognised, nothing is lost', async () => {
    const store = new MemoryStore();
    const { a, copy, places } = await copied(store);
    const made = ['one'];
    for (let day = 0; day < 3; day++) {
      for (const [name, device] of [
        ['copy', copy],
        ['a', a],
      ] as const) {
        wait(8 * 60 * MINUTE);
        await device.start();
        device.add(`${name}-${day}`);
        made.push(`${name}-${day}`);
        await device.round(places);
        wait(PRESENCE_AGAIN_MS);
        await device.round(places);
      }
    }
    expect(a.sharedIds() + copy.sharedIds()).toBe(1);
    expect(await a.id()).not.toBe(await copy.id());
    await copy.round(places);
    await a.round(places);
    expect(a.tabs()).toEqual(made.sort());
    expect(copy.tabs()).toEqual(a.tabs());
  });

  it('used rarely and long, one after the other: recognised the first time', async () => {
    const store = new MemoryStore();
    const { a, copy, places } = await copied(store);
    wait(40 * 24 * 60 * MINUTE);
    for (let i = 0; i < 4; i++) {
      await copy.round(places);
      wait(PRESENCE_AGAIN_MS);
    }
    await a.start();
    await a.round(places);
    expect(a.sharedIds()).toBe(1);
    expect(copy.sharedIds()).toBe(0);
  });

  it('a background started anew in the same session does not forget what it wrote', async () => {
    const store = new MemoryStore();
    const { a, places } = await copied(store);
    for (let i = 0; i < 6; i++) {
      a.wake();
      wait(PRESENCE_AGAIN_MS);
      await a.round(places);
    }
    expect(a.sharedIds()).toBe(0);
  });

  it('on a version before this one is recognised by its first note, too', async () => {
    const store = new MemoryStore();
    const { a, places, id } = await copied(store);
    const path = `devices/${id}.json`;
    {
      const note = JSON.parse(
        await openText(undefined, store.files.get(path)!, { context: `presence|${id}` }),
      ) as Record<string, unknown>;
      delete note.run;
      delete note.lasted;
      wait(MINUTE);
      note.seenAt = Date.now();
      store.files.set(path, await sealText(undefined, JSON.stringify(note), `presence|${id}`));
    }
    wait(MINUTE);
    await a.round(places);
    expect(a.sharedIds()).toBe(1);
  });

  it('two crashes far apart, each right after the browser started, are no copy', async () => {
    const store = new MemoryStore();
    const { a, places, id } = await copied(store);
    for (let crash = 0; crash < 2; crash++) {
      const before = await a.disk();
      await a.start();
      wait(MINUTE);
      await a.round(places);
      await a.start(before);
      wait(MINUTE);
      await a.round(places);
      wait(STRANGER_MS);
      await a.round(places);
    }
    expect(a.sharedIds()).toBe(0);
    expect(await a.id()).toBe(id);
  });
});

describe('two installations on one id, and crashes, until it is noticed', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'nothing is lost, whoever writes when (seed %i)',
    async (seed) => {
      const rng = seeded(seed);
      const stores = [new MemoryStore(), new MemoryStore()];
      const places = stores.map((store, i) => placeOn(store, `p${i}`));
      const a = await installed('A');
      a.add('start');
      await a.round(places);
      const copy = await installed('Copy', await a.disk());
      const b = await installed('B');
      const devices = [a, copy, b];
      const made = new Set(['start']);
      const titles = new Map<string, string>();
      for (let step = 0; step < 60; step++) {
        const device = rng.pick(devices);
        // Some crash after the round: each side of the disk goes back to before it, or not.
        const disk = rng.chance(0.15) ? await device.disk() : undefined;
        wait(rng.int(6) * MINUTE);
        const tab = `n${step}`;
        device.add(tab);
        made.add(tab);
        if (rng.chance(0.3)) {
          const changed = rng.pick(device.tabs());
          device.rename(changed, `t${step}`);
          titles.set(changed, `t${step}`);
        }
        await device.round(rng.chance(0.2) ? [rng.pick(places)] : places, places);
        if (disk) {
          const { settings, db } = disk;
          await device.start({
            ...(rng.chance(0.7) ? { settings } : {}),
            ...(rng.chance(0.7) ? { db } : {}),
          });
        } else if (rng.chance(0.1)) await device.start();
      }
      for (let i = 0; i < 4; i++) {
        for (const device of devices) {
          wait(PRESENCE_AGAIN_MS);
          await device.round(places);
        }
      }
      expect(new Set([await a.id(), await copy.id(), await b.id()]).size).toBe(3);
      for (const device of devices) {
        expect(device.tabs()).toEqual([...made].sort());
        expect(device.tabs().map(device.title)).toEqual(a.tabs().map(a.title));
      }
    },
  );
});
