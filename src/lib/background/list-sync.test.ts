import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { isSnapshotFile, parseAs } from '../guards';
import { FileLog, MemoryStore } from '../lists/event-log';
import { recordDb } from '../lists/record-store';
import type { RoomEvent } from '../shared/crdt';
import type { ListStatus } from '../settings';
import { generateKey, openText, sealText } from '../sync/format';
import { loadListKey, saveListKey } from '../sync/keystore';
import { lockedListsSetting } from '../settings';
import type { ListInfo } from '../tree/lists';
import { Tree } from '../tree/tree';
import { ROOT_ID, type ListId, type TabNode, type WindowNode } from '../tree/types';
import { createListSync, type ListPlace, type ListSyncDeps } from './list-sync';
import { listId, deviceId, placeId } from '../tree/test-tree';

const LIST = listId('list-sync');
const device = { id: deviceId('dev-a'), name: 'A', browser: 'Chrome', app: '' };

// Each test a device of its own settings: a lock held by one would hold in the next.
beforeEach(() => {
  fakeBrowser.reset();
});

/** A device's list sync around a tree, with a place whose reading can do something first. */
function setup({
  secret = false,
  cleanups,
}: { secret?: boolean; cleanups?: ListSyncDeps['cleanups'] } = {}) {
  const tree = Tree.empty();
  tree.insert(
    { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, listId: LIST, name: 'Holiday' },
    ROOT_ID,
  );
  tree.insert(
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
  let lists: ListInfo[] = [{ id: LIST, name: 'Holiday', ...(secret ? { private: true } : {}) }];
  const deleted: string[] = [];
  const rekeyed = new Set<ListId>();
  let sharedIds = 0;
  const status = new Map<string, ListStatus>();
  const store = new MemoryStore();
  const log = new FileLog(store);
  let onRead: (() => unknown) | undefined;
  let onRekeyed: (() => unknown) | undefined;
  let onQueue: (() => void) | undefined;
  let onEditLists: (() => unknown) | undefined;
  const keyChanges = new Map<ListId, number>();
  let failNextExchange = false;
  const logged: string[] = [];
  const place: ListPlace = {
    id: placeId('folder'),
    store,
    log: {
      ...log,
      read: async (listId, cursor) => {
        const read = await log.read(listId, cursor);
        const step = onRead;
        onRead = undefined;
        await step?.();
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
  const sync = createListSync({
    inQueue: (step) => {
      // What ran in the queue before this step (the user's change it waited for).
      const before = onQueue;
      onQueue = undefined;
      before?.();
      return Promise.resolve(step(tree));
    },
    inQueueSaved: (step) => {
      if (failNextExchange) {
        failNextExchange = false;
        return Promise.reject(new Error('cannot be read'));
      }
      return Promise.resolve({ value: step(tree), saved: true });
    },
    follow: () => undefined,
    lists: () => lists,
    editLists: async (change) => {
      lists = change(lists);
      const step = onEditLists;
      onEditLists = undefined;
      await step?.();
    },
    statusOf: (id) => status.get(id) ?? 'active',
    setStatus: (id, to) => {
      status.set(id, to);
      return Promise.resolve();
    },
    deleteHere: (id) => {
      deleted.push(id);
      lists = lists.filter((l) => l.id !== id);
      return Promise.resolve();
    },
    rekeyed: async () => {
      const marks = [...rekeyed];
      const step = onRekeyed;
      onRekeyed = undefined;
      await step?.();
      return marks;
    },
    rekeyDone: (id) => {
      rekeyed.delete(id);
      return Promise.resolve();
    },
    renameList: () => Promise.resolve(),
    log: (event) => logged.push(event),
    onDevices: () => undefined,
    onJoinRequest: () => undefined,
    onSharedId: () => (sharedIds += 1),
    keyChanges: (id) => keyChanges.get(id) ?? 0,
    ...(cleanups ? { cleanups } : {}),
  });
  /** Every event this device sent into the place. */
  const sent = async (): Promise<RoomEvent[]> => {
    const events: RoomEvent[] = [];
    for (const [path, text] of store.files) {
      if (!path.includes('/events/')) continue;
      events.push(...(JSON.parse(await openText(undefined, text)) as RoomEvent[]));
    }
    return events;
  };
  return {
    tree,
    store,
    rekeyed,
    log,
    sharedIds: () => sharedIds,
    deleted,
    lists: () => lists,
    status,
    sync,
    place,
    sent,
    setLists: (next: ListInfo[]) => (lists = next),
    whileReading: (step: () => unknown) => (onRead = step),
    /**
     * Runs right after the round read the marks of key changes, before it reads the lists:
     * a change then is in the lists the round works on, its mark not.
     */
    afterRekeyed: (step: () => unknown) => (onRekeyed = step),
    /** Runs after the round's next edit of the lists, while it awaits it. */
    afterEditLists: (step: () => unknown) => (onEditLists = step),
    /** Runs before the next step the round waits for in the queue. */
    beforeQueue: (step: () => void) => (onQueue = step),
    /** A key change here, counted as the lists' controller does. */
    keyChanged: (id: ListId) => keyChanges.set(id, (keyChanges.get(id) ?? 0) + 1),
    failNextExchange: () => (failNextExchange = true),
    logged,
  };
}

describe('a list parked or left during a round', () => {
  it('sends no deletions when it is unloaded while the round reads', async () => {
    const a = setup();
    await a.sync.round([a.place], undefined, device);
    expect((await a.sent()).some((e) => 'deleted' in e && e.deleted)).toBe(false);
    // While the next round reads, the list is unloaded here: its entries leave the tree.
    a.whileReading(() => {
      a.status.set(LIST, 'unloaded');
      a.tree.remove('w');
    });
    await a.sync.round([a.place], undefined, device);
    expect((await a.sent()).some((e) => 'deleted' in e && e.deleted)).toBe(false);
  });

  it('a list left during a round leaves no record behind', async () => {
    const a = setup();
    await a.sync.round([a.place], undefined, device);
    expect(await recordDb().load(LIST)).toBeDefined();
    a.whileReading(() => {
      a.setLists([{ id: listId('other'), name: 'Other' }]);
      a.tree.remove('w');
    });
    await a.sync.round([a.place], undefined, device);
    expect((await a.sent()).some((e) => 'deleted' in e && e.deleted)).toBe(false);
    expect(await recordDb().load(LIST)).toBeUndefined();
  });

  it('a record forgotten while the round works on it is not stored again by the round', async () => {
    const a = setup();
    await a.sync.round([a.place], undefined, device);
    expect(await recordDb().load(LIST)).toBeDefined();
    // Forgotten (as when the list leaves this device) while the round reads; the round
    // goes on with its copy, and stores nothing of it.
    a.whileReading(() => void a.sync.forget(LIST));
    await a.sync.round([a.place], undefined, device);
    expect(await recordDb().load(LIST)).toBeUndefined();
  });
});

describe('a list that fails', () => {
  it('stops only itself: the next list still syncs, and it is tried again next round', async () => {
    const a = setup();
    a.tree.insert(
      { id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('second') },
      ROOT_ID,
    );
    a.setLists([...a.lists(), { id: listId('second'), name: 'Second' }]);
    a.failNextExchange();
    await expect(a.sync.round([a.place], undefined, device)).resolves.toBeDefined();
    const nodes = (await a.sent()).map((event) => event.node);
    expect(nodes).toContain('w2');
    expect(nodes).not.toContain('w');
    expect(a.logged).toContain('list-error');
    await a.sync.round([a.place], undefined, device);
    expect((await a.sent()).map((event) => event.node)).toContain('w');
  });
});

describe('a private list goes only by its own key', () => {
  const meta = `lists/${LIST}/meta.json`;
  const secret = `lists/${LIST}/secret.json`;

  async function privateDevice() {
    const a = setup({ secret: true });
    await saveListKey(LIST, (await generateKey()).key);
    await a.sync.round([a.place], undefined, device);
    expect(a.store.files.has(secret)).toBe(true);
    return a;
  }

  it('a damaged secret.json deletes nothing', async () => {
    const a = await privateDevice();
    a.store.files.set(secret, a.store.files.get(secret)!.slice(0, 20));
    await a.sync.round([a.place], undefined, device);
    expect(a.deleted).toEqual([]);
    expect(a.lists().map((l) => l.id)).toEqual([LIST]);
  });

  it('a deletion mark without the list key deletes nothing', async () => {
    const a = await privateDevice();
    const now = Date.now() + 1000;
    a.store.files.set(
      meta,
      await sealText(
        undefined,
        JSON.stringify({ id: LIST, name: '', updatedAt: now, private: true, deletedAt: now }),
      ),
    );
    a.store.files.delete(secret);
    await a.sync.round([a.place], undefined, device);
    expect(a.deleted).toEqual([]);
  });

  it('another key elsewhere: kept here and locked, not deleted', async () => {
    const a = await privateDevice();
    const other = (await generateKey()).key;
    const now = Date.now() + 1000;
    a.store.files.set(
      meta,
      await sealText(
        undefined,
        JSON.stringify({ id: LIST, name: '', updatedAt: now, private: true }),
      ),
    );
    a.store.files.set(
      secret,
      await sealText(other, JSON.stringify({ id: LIST, name: 'New', updatedAt: now })),
    );
    await a.sync.round([a.place], undefined, device);
    expect(a.deleted).toEqual([]);
    expect(a.lists().map((l) => l.id)).toEqual([LIST]);
    expect(await lockedListsSetting.getValue()).toEqual([LIST]);
    // The round says it, so that the sync shows it outside the settings too.
    expect(a.sync.locked()).toEqual([LIST]);
    expect(a.sync.lockedLoaded()).toEqual([LIST]);
    // Was a bug (#282): set to "Not loaded" here (also by hiding it), a locked list kept the
    // sync's warning for good, with no way out on a device where it was never private.
    a.status.set(LIST, 'unloaded');
    expect(a.sync.locked()).toEqual([LIST]);
    expect(a.sync.lockedLoaded()).toEqual([]);
    a.status.set(LIST, 'passive');
    expect(a.sync.lockedLoaded()).toEqual([LIST]);
  });

  it('its key here, sealed in the form before 0.41: not locked, and written anew', async () => {
    const a = await privateDevice();
    const own = (await loadListKey(LIST))!;
    const context = { context: `secret|${LIST}` };
    const current = await openText(own, a.store.files.get(secret)!, context);
    // Format 1, bound to nothing: no longer read, however it came there.
    a.store.files.set(secret, await sealText(own, current));
    await a.sync.round([a.place], undefined, device);
    expect(a.deleted).toEqual([]);
    expect(await lockedListsSetting.getValue()).toEqual([]);
    expect(a.lists()).toEqual([expect.objectContaining({ id: LIST, private: true })]);
    expect(JSON.parse(a.store.files.get(secret)!).v).toBe(2);
    expect(JSON.parse(await openText(own, a.store.files.get(secret)!, context))).toEqual(
      JSON.parse(current),
    );
  });

  it('a public description without proof of the list key: stays private, nothing in the clear', async () => {
    const a = await privateDevice();
    const later = Date.now() + 60_000;
    a.store.files.set(
      meta,
      await sealText(
        undefined,
        JSON.stringify({ id: LIST, name: 'x', updatedAt: later }),
        `meta|${LIST}`,
      ),
    );
    await a.sync.round([a.place], undefined, device);
    await a.sync.round([a.place], undefined, device);
    expect(a.lists()).toEqual([
      expect.objectContaining({ id: LIST, name: 'Holiday', private: true }),
    ]);
    // The private description is back, and nothing in the place opens without the list key.
    const opened = JSON.parse(
      await openText(undefined, a.store.files.get(meta)!, { context: `meta|${LIST}` }),
    );
    expect(opened).toMatchObject({ private: true, name: '' });
    for (const [path, text] of a.store.files) {
      const clear = await openText(undefined, text).catch(() => '');
      expect(clear, path).not.toContain('Hotel');
      expect(clear, path).not.toContain('Holiday');
    }
  });

  // Was a bug (#295): a round picked each list's key from the lists as it read them at its
  // start. What was added to a list made private, made public or given a new key while the
  // round ran went out sealed with the key of before (in the clear without encryption), and
  // a key change the round saw then was taken as sent.
  describe('its key changed here during a round', () => {
    /** The list's event packs in the place that open with a key and hold the new entry. */
    async function withEntry(a: ReturnType<typeof setup>, key: CryptoKey | undefined) {
      const found: string[] = [];
      for (const [path, text] of a.store.files) {
        if (!path.startsWith(`lists/${LIST}/events/`)) continue;
        const [member, file] = path.split('/').slice(-2);
        const context = `pack|${LIST}|${member}|${Number(file!.slice(0, -5))}`;
        const opened = await openText(key, text, { context }).catch(() => '');
        if (opened.includes('secret')) found.push(path);
      }
      return found;
    }

    /** The files in the place that hold the new entry and open without any key. */
    async function inTheClear(a: ReturnType<typeof setup>) {
      const found: string[] = [];
      for (const [path, text] of a.store.files) {
        const clear = await openText(undefined, text).catch(() => '');
        if (clear.includes('secret')) found.push(path);
      }
      return found;
    }

    it.each([
      ['made private', false, true, true],
      ['made public', true, false, false],
      ['given a new key', true, true, true],
    ] as const)('%s', async (_, before, after, newKey) => {
      for (const when of ['whileReading', 'afterRekeyed'] as const) {
        // The record of the case before goes: each case starts as a new list.
        await recordDb().forget(LIST);
        const a = setup({ secret: before });
        const first = before ? (await generateKey()).key : undefined;
        if (first) await saveListKey(LIST, first);
        await a.sync.round([a.place], undefined, device);
        const next = newKey ? (await generateKey()).key : undefined;
        const keyAfter = after ? (next ?? first) : undefined;
        // During the next round the key changes here, as `makePrivate` does it, and the list
        // gets a new entry: the round read the list with the key of before.
        a[when](async () => {
          if (next) await saveListKey(LIST, next);
          a.setLists([
            {
              id: LIST,
              name: 'Holiday',
              updatedAt: Date.now() + 1000,
              ...(after ? { private: true } : {}),
            },
          ]);
          a.rekeyed.add(LIST);
          a.keyChanged(LIST);
          a.tree.insert(
            {
              id: 's',
              type: 'tab',
              chromeTabId: null,
              url: 'https://example.com/secret',
              title: 'Secret',
              pinned: false,
              active: false,
            },
            'w',
          );
        });
        await a.sync.round([a.place], undefined, device);
        expect(await withEntry(a, first), when).toEqual([]);
        if (!before) expect(await inTheClear(a), when).toEqual([]);
        // Its key change is not taken as sent: the round knew only the key of before. Taken
        // as sent, packs sealed with that key would stay in the places.
        expect(a.rekeyed.has(LIST), when).toBe(true);
        // The next round empties the place and sends the list anew, with the key of now.
        await a.sync.round([a.place], undefined, device);
        expect(a.rekeyed.has(LIST), when).toBe(false);
        expect(await withEntry(a, keyAfter), when).not.toEqual([]);
        expect(await withEntry(a, first), when).toEqual([]);
        if (!before) expect(await inTheClear(a), when).toEqual([]);
      }
    });

    it('a description of it from before: not written while it is private', async () => {
      await recordDb().forget(LIST);
      const a = setup();
      await a.sync.round([a.place], undefined, device);
      // Renamed, then made private while the round awaits: the round would write the public
      // description with the new name.
      a.setLists([{ id: LIST, name: 'Secret name', updatedAt: Date.now() + 1000 }]);
      a.afterEditLists(async () => {
        await saveListKey(LIST, (await generateKey()).key);
        a.setLists([
          { id: LIST, name: 'Secret name', updatedAt: Date.now() + 2000, private: true },
        ]);
        a.rekeyed.add(LIST);
        a.keyChanged(LIST);
      });
      const path = `lists/${LIST}/meta.json`;
      const open = (text: string) => openText(undefined, text, { context: `meta|${LIST}` });
      // Every description written, also one written over later in the same round.
      const written: string[] = [];
      const put = a.store.put.bind(a.store);
      a.store.put = async (at, text) => {
        if (at === path) written.push(await open(text));
        return put(at, text);
      };
      await a.sync.round([a.place], undefined, device);
      expect(written.filter((text) => text.includes('Secret name'))).toEqual([]);
      await a.sync.round([a.place], undefined, device);
      expect(JSON.parse(await open(a.store.files.get(path)!))).toMatchObject({
        private: true,
        name: '',
      });
    });

    it('a new key again while the places are emptied: the rest stays due, the mark stays', async () => {
      await recordDb().forget(LIST);
      const a = setup({ secret: true });
      await saveListKey(LIST, (await generateKey()).key);
      const two = new MemoryStore();
      const second: ListPlace = { id: placeId('two'), store: two, log: new FileLog(two) };
      const both = [placeId('folder'), placeId('two')];
      await a.sync.round([a.place, second], undefined, device, both);
      // A new key, between two rounds.
      const middle = (await generateKey()).key;
      await saveListKey(LIST, middle);
      a.rekeyed.add(LIST);
      a.keyChanged(LIST);
      // And another while the round empties the first place.
      const last = (await generateKey()).key;
      const clear = a.place.log.clear;
      a.place.log.clear = async (...args) => {
        a.place.log.clear = clear;
        await clear(...args);
        await saveListKey(LIST, last);
        a.keyChanged(LIST);
      };
      const eventsInTwo = () =>
        [...two.files].filter(([path]) => path.startsWith(`lists/${LIST}/events/`));
      const before = eventsInTwo();
      await a.sync.round([a.place, second], undefined, device, both);
      // The second place is not emptied, and no events there are sealed with the key in
      // between. (Its description went out with that key before the key changed again, as with
      // every new key here; the next round writes it anew.)
      expect(eventsInTwo()).toEqual(before);
      const opens = async (key: CryptoKey) =>
        openText(key, two.files.get(`lists/${LIST}/secret.json`)!, {
          context: `secret|${LIST}`,
        }).then(Boolean, () => false);
      expect(a.rekeyed.has(LIST)).toBe(true);
      // The next round empties both and sends the list with the key of now.
      await a.sync.round([a.place, second], undefined, device, both);
      expect(a.rekeyed.has(LIST)).toBe(false);
      expect(await opens(last)).toBe(true);
    });

    it('a request to take it out of older backups waits for the next round', async () => {
      let ask: number | undefined;
      let sent = 0;
      const cleanups: ListSyncDeps['cleanups'] = {
        toSend: () => Promise.resolve(ask),
        sent: () => {
          sent += 1;
          ask = undefined;
          return Promise.resolve();
        },
        seen: () => Promise.resolve(),
      };
      await recordDb().forget(LIST);
      const a = setup({ secret: true, cleanups });
      await saveListKey(LIST, (await generateKey()).key);
      await a.sync.round([a.place], undefined, device);
      // Read only here: the round takes nothing from the tree, only the request goes out.
      a.status.set(LIST, 'passive');
      ask = Date.now();
      a.whileReading(() => {
        a.setLists([{ id: LIST, name: 'Holiday', updatedAt: Date.now() + 1000 }]);
        a.rekeyed.add(LIST);
        a.keyChanged(LIST);
      });
      await a.sync.round([a.place], undefined, device);
      expect(sent).toBe(0);
    });

    it('a read-only list writes no snapshot sealed with the key of before', async () => {
      await recordDb().forget(LIST);
      const a = setup({ secret: true });
      await saveListKey(LIST, (await generateKey()).key);
      // The first round's snapshot fails: it is owed, and the next round writes it.
      const put = a.store.put.bind(a.store);
      a.store.put = (at, text) =>
        at.includes('/snapshots/') ? Promise.reject(new Error('503')) : put(at, text);
      await a.sync.round([a.place], undefined, device);
      a.store.put = put;
      const snapshots = () => [...a.store.files.keys()].filter((p) => p.includes('/snapshots/'));
      expect(snapshots()).toEqual([]);
      // Read only here, and made public while the round reads it.
      a.status.set(LIST, 'passive');
      a.whileReading(() => {
        a.setLists([{ id: LIST, name: 'Holiday', updatedAt: Date.now() + 1000 }]);
        a.rekeyed.add(LIST);
        a.keyChanged(LIST);
      });
      await a.sync.round([a.place], undefined, device);
      expect(snapshots()).toEqual([]);
    });
  });

  it("the device's note leaves out the windows of a list made private just before it", async () => {
    await recordDb().forget(LIST);
    const a = setup();
    a.tree.update<WindowNode>('w', { chromeWindowId: 5 });
    // Made private while the note waits for the tree.
    a.beforeQueue(() => a.setLists([{ id: LIST, name: 'Holiday', private: true }]));
    await a.sync.round([a.place], undefined, device);
    const note = JSON.parse(
      await openText(undefined, a.store.files.get('devices/dev-a.json')!, {
        context: 'presence|dev-a',
      }),
    );
    expect(note.open).toEqual([]);
  });

  it('a deletion sealed with the list key deletes it', async () => {
    const a = await privateDevice();
    // Deleted here: the next round writes the sealed deletion; a second device would follow.
    a.setLists([{ id: listId('other'), name: 'Other' }]);
    await a.sync.round([a.place], undefined, device);
    const opened = JSON.parse(await openText(undefined, a.store.files.get(meta)!));
    expect(opened.deletedAt).toBeDefined();
    expect(a.store.files.has(secret)).toBe(true);
  });
});

describe('a new key empties every place, also one away at the time', () => {
  it('the place back later is emptied and gets the state with the new key', async () => {
    const a = setup({ secret: true });
    await saveListKey(LIST, (await generateKey()).key);
    const two = new MemoryStore();
    const second: ListPlace = { id: placeId('two'), store: two, log: new FileLog(two) };
    await a.sync.round([a.place, second], undefined, device);
    const oldFiles = [...two.files.keys()].filter((p) => p.includes('/events/'));
    expect(oldFiles.length).toBeGreaterThan(0);
    // A new key, and a round without the second place.
    await saveListKey(LIST, (await generateKey()).key);
    a.rekeyed.add(LIST);
    await a.sync.round([a.place], undefined, device, [placeId('folder'), placeId('two')]);
    expect([...two.files.keys()].filter((p) => p.includes('/events/'))).toEqual(oldFiles);
    // Back: emptied, and the new state is there.
    await a.sync.round([a.place, second], undefined, device, [placeId('folder'), placeId('two')]);
    const now = [...two.files.keys()].filter((p) => p.includes('/events/'));
    expect(now.some((p) => oldFiles.includes(p) && two.files.get(p) === undefined)).toBe(false);
    expect(now.length).toBeGreaterThan(0);
    for (const p of oldFiles) {
      if (two.files.has(p)) expect(now).toContain(p);
    }
    const { key } = { key: await (await import('../sync/keystore')).loadListKey(LIST) };
    for (const p of now) {
      const [member, file] = p.split('/').slice(-2);
      const context = `pack|${LIST}|${member}|${Number(file!.slice(0, -5))}`;
      await expect(openText(key, two.files.get(p)!, { context })).resolves.toBeDefined();
    }
  });

  it('a place that cannot be emptied is said, every round, and stays to be emptied', async () => {
    const a = setup({ secret: true });
    await saveListKey(LIST, (await generateKey()).key);
    const two = new MemoryStore();
    const second: ListPlace = { id: placeId('two'), store: two, log: new FileLog(two) };
    await a.sync.round([a.place, second], undefined, device);
    const oldFiles = [...two.files.keys()].filter((p) => p.includes('/events/'));
    two.delete = () => Promise.reject(new Error('403 Forbidden'));
    await saveListKey(LIST, (await generateKey()).key);
    a.rekeyed.add(LIST);
    const both = [placeId('folder'), placeId('two')];
    for (let round = 0; round < 2; round++) {
      a.logged.length = 0;
      await a.sync.round([a.place, second], undefined, device, both);
      expect(a.sync.placeErrors().get('two')).toBe('403 Forbidden');
      expect(a.logged).toContain('list-place-clear-error');
      // Neither read nor written with the new key until it is emptied.
      expect([...two.files.keys()].filter((p) => p.includes('/events/'))).toEqual(oldFiles);
    }
  });
});

describe('the same device id twice', () => {
  it('its own note, written newer by another installation, again and again: this one asks for a new id', async () => {
    const { lastWriteSetting } = await import('../settings');
    await lastWriteSetting.setValue(null);
    const a = setup();
    await a.sync.round([a.place], undefined, device);
    expect(a.sharedIds()).toBe(0);
    // A copied profile with the same id writes its note later.
    const path = `devices/${device.id}.json`;
    const later = async (seenAt: number) => {
      const note = { name: 'Copy', browser: 'Chrome', app: '', seenAt, open: [], lists: [] };
      a.store.files.set(path, await sealText(undefined, JSON.stringify(note)));
    };
    await later(Date.now() + 60_000);
    await a.sync.round([a.place], undefined, device);
    // One alone may be this device's own, from before a crash: noted and written over.
    expect(a.sharedIds()).toBe(0);
    expect(await openText(undefined, a.store.files.get(path)!)).not.toContain('Copy');
    await later(Date.now() + 120_000);
    await a.sync.round([a.place], undefined, device);
    expect(a.sharedIds()).toBe(1);
  });
});

describe('the device note refused by a place', () => {
  const nameIn = async (store: MemoryStore) => {
    const text = store.files.get(`devices/${device.id}.json`)!;
    const plain = await openText(undefined, text, { context: `presence|${device.id}` });
    return (JSON.parse(plain) as { name: string }).name;
  };

  it('refused everywhere: written in the next round, not only after the interval', async () => {
    const a = setup();
    await a.sync.round([a.place], undefined, device);
    expect(await nameIn(a.store)).toBe('A');
    // Renamed while the place refuses notes: the old one stays there.
    const put = a.store.put.bind(a.store);
    a.store.put = (path, text) =>
      path.startsWith('devices/') ? Promise.reject(new Error('503')) : put(path, text);
    const renamed = { ...device, name: 'B' };
    await a.sync.round([a.place], undefined, renamed);
    expect(await nameIn(a.store)).toBe('A');
    a.store.put = put;
    await a.sync.round([a.place], undefined, renamed);
    expect(await nameIn(a.store)).toBe('B');
  });

  it('taken by one place of two: counted as written', async () => {
    const a = setup();
    const two = new MemoryStore();
    const second: ListPlace = { id: placeId('two'), store: two, log: new FileLog(two) };
    await a.sync.round([a.place, second], undefined, device);
    two.put = () => Promise.reject(new Error('503'));
    const renamed = { ...device, name: 'B' };
    await a.sync.round([a.place, second], undefined, renamed);
    expect(await nameIn(a.store)).toBe('B');
    // Not written again in the next round: the note is not due.
    const writes: string[] = [];
    const put = a.store.put.bind(a.store);
    a.store.put = (path, text) => {
      writes.push(path);
      return put(path, text);
    };
    await a.sync.round([a.place, second], undefined, renamed);
    expect(writes).not.toContain(`devices/${device.id}.json`);
  });
});

describe('device id and waiting packs after the 0.41 update', () => {
  it('the time the tree file was last written (before 0.41) is no sign of a shared id', async () => {
    const { lastWriteSetting } = await import('../settings');
    await lastWriteSetting.setValue(null);
    await storage.setItem('local:syncLastWrite', 1);
    const a = setup();
    // Its note from before the update: newer than the old time.
    const note = { name: 'A', browser: 'Chrome', app: '', seenAt: Date.now(), open: [], lists: [] };
    a.store.files.set(`devices/${device.id}.json`, await sealText(undefined, JSON.stringify(note)));
    await a.sync.round([a.place], undefined, device);
    await a.sync.round([a.place], undefined, device);
    expect(a.sharedIds()).toBe(0);
  });

  it('a round without the place keeps its waiting packs; a removed device is not waited for', async () => {
    const a = setup();
    const pack = (seq: number) =>
      sealText(undefined, '[]').then((text) =>
        a.store.files.set(`lists/${LIST}/events/x/${String(seq).padStart(10, '0')}.json`, text),
      );
    await pack(1);
    await a.sync.round([a.place], undefined, device);
    await pack(3);
    await a.sync.round([a.place], undefined, device);
    expect(a.sync.waiting()).toEqual([LIST]);
    // The quick round with the server only: the folder, still set up, still waits.
    await a.sync.round([], undefined, device, [a.place.id]);
    expect(a.sync.waiting()).toEqual([LIST]);
    await a.sync.removeDevice(deviceId('x'));
    await a.sync.round([a.place], undefined, device);
    expect(a.sync.waiting()).toEqual([]);
  });

  // Was a bug (#191): a place switched off kept "packs waiting" in every later round.
  it('a place no longer set up: its waiting packs no longer count', async () => {
    const a = setup();
    const pack = (seq: number) =>
      sealText(undefined, '[]').then((text) =>
        a.store.files.set(`lists/${LIST}/events/y/${String(seq).padStart(10, '0')}.json`, text),
      );
    await pack(1);
    await a.sync.round([a.place], undefined, device);
    await pack(3);
    await a.sync.round([a.place], undefined, device);
    expect(a.sync.waiting()).toEqual([LIST]);
    // Switched off: a round with the other places only, this one not set up any more.
    await a.sync.round([], undefined, device, []);
    expect(a.sync.waiting()).toEqual([]);
  });
});

describe('device notes with a name no device has', () => {
  it('are passed over: the name is a key and a path, so only a device id counts', async () => {
    const a = setup();
    const note = await sealText(
      undefined,
      JSON.stringify({ name: 'X', browser: 'Chrome', app: '', seenAt: 1, open: [], lists: [] }),
    );
    for (const name of ['__proto__', 'constructor', 'private', 'root', 'a.b', 'ok-device']) {
      a.store.files.set(`devices/${name}.json`, note);
    }
    await a.sync.round([a.place], undefined, device);
    expect(
      a.sync
        .devices()
        .map((d) => d.member)
        .sort(),
    ).toEqual(['dev-a', 'ok-device']);
  });
});

describe('the device list over several places', () => {
  it('a round with only one place keeps the devices of the other, with where each is', async () => {
    const a = setup();
    const server = new MemoryStore();
    const serverPlace: ListPlace = {
      id: placeId('server'),
      store: server,
      log: new FileLog(server),
    };
    const note = (name: string) =>
      sealText(
        undefined,
        JSON.stringify({ name, browser: 'Chrome', app: '', seenAt: 1, open: [], lists: [] }),
      );
    a.store.files.set('devices/only-folder.json', await note('Work'));
    server.files.set('devices/on-both.json', await note('Laptop'));
    a.store.files.set('devices/on-both.json', await note('Laptop'));
    const configured = [placeId('folder'), placeId('server')];
    await a.sync.round([a.place, serverPlace], undefined, device, configured);
    const where = () =>
      Object.fromEntries(a.sync.devices().map((d) => [d.member, [...(d.places ?? [])].sort()]));
    expect(where()).toEqual({
      'dev-a': ['folder', 'server'],
      'only-folder': ['folder'],
      'on-both': ['folder', 'server'],
    });
    // The quick round with the server only.
    await a.sync.round([serverPlace], undefined, device, configured);
    expect(where()).toEqual({
      'dev-a': ['folder', 'server'],
      'only-folder': ['folder'],
      'on-both': ['folder', 'server'],
    });
    // Removed during such a round: in the folder too its note gives way to the mark, and it
    // is gone from the list.
    await a.sync.removeDevice(deviceId('only-folder'));
    const left = await openText(undefined, a.store.files.get('devices/only-folder.json')!, {
      context: 'presence|only-folder',
    });
    expect(JSON.parse(left)).toEqual({ removed: 1 });
    await a.sync.round([serverPlace], undefined, device, configured);
    expect(Object.keys(where()).sort()).toEqual(['dev-a', 'on-both']);
  });
});

describe('an event that does not fit is left out, the list goes on', () => {
  it('a pack with a broken event next to a good one: the good one comes in', async () => {
    const a = setup();
    await a.sync.round([a.place], undefined, device);
    const hlc = `${String(Date.now() + 60_000).padStart(13, '0')}:0000:x`;
    const events = [
      { node: 't', hlc, fields: { title: 'New' } },
      { node: 't', hlc, place: { parent: 5, after: null } },
      { kind: 'not an event' },
    ];
    a.store.files.set(
      `lists/${LIST}/events/newer/${String(1).padStart(10, '0')}.json`,
      await sealText(undefined, JSON.stringify(events)),
    );
    await a.sync.round([a.place], undefined, device);
    const tab = a.tree.get('t');
    expect(tab?.type === 'tab' && tab.title).toBe('New');
    // But the pack is not counted as read: it waits, said, for a version that reads it all,
    // and this device's snapshot does not claim it (else tidying up would take it away).
    expect(a.sync.waiting()).toEqual([LIST]);
    expect(a.logged).toContain('list-pack-waiting');
    expect(a.logged).toContain('list-events-dropped');
    const snapshot = [...a.store.files].find(([path]) => path.includes('/snapshots/'));
    const file = parseAs(snapshot![1], isSnapshotFile);
    expect(file).toBeDefined();
    expect(Object.hasOwn(file!.cursor, 'newer')).toBe(false);
  });
});

describe('a list whose id is no list id', () => {
  it('stays here: nothing of it goes out, and the other lists are synced as ever', async () => {
    const a = setup();
    a.setLists([
      ...a.lists(),
      { id: listId('private'), name: 'Windows' },
      { id: listId('../outside'), name: 'Path' },
    ]);
    await a.sync.round([a.place], undefined, device);
    expect(a.sync.listErrors().size).toBe(0);
    expect([...a.store.files.keys()].some((path) => /private|\.\./.test(path))).toBe(false);
    expect((await a.sent()).length).toBeGreaterThan(0);
    expect(a.lists().map((l) => l.id)).toEqual(expect.arrayContaining(['private', '../outside']));
  });
});

describe("a list's record is stored only when the round changed it", () => {
  /** Counts the writes into the database of the lists' records. */
  function countWrites() {
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    return {
      count: () =>
        put.mock.contexts.filter((store) => (store as IDBObjectStore).name === 'records').length,
      reset: () => put.mockClear(),
      [Symbol.dispose]: () => put.mockRestore(),
    };
  }

  it('a round with nothing to do stores nothing; one with a change stores it before it goes out', async () => {
    await recordDb().forget(LIST);
    const a = setup();
    using writes = countWrites();
    // The first rounds send the list and its snapshot.
    await a.sync.round([a.place], undefined, device);
    await a.sync.round([a.place], undefined, device);
    expect(writes.count()).toBeGreaterThan(0);

    writes.reset();
    await a.sync.round([a.place], undefined, device);
    await a.sync.round([a.place], undefined, device);
    expect(writes.count()).toBe(0);

    // A rename here: sealed into the record's packs, and the record stored, before the pack
    // goes out (a stop in between sends it next time).
    const packsStored: number[] = [];
    const append = a.place.log.append;
    a.place.log.append = async (...args) => {
      packsStored.push((await recordDb().load(LIST))?.packs.length ?? 0);
      return append(...args);
    };
    a.tree.update<TabNode>('t', { title: 'Hotel by the sea' });
    writes.reset();
    await a.sync.round([a.place], undefined, device);
    expect(packsStored).toEqual([1]);
    expect((await a.sent()).some((e) => e.fields?.['title'] === 'Hotel by the sea')).toBe(true);
    // Before the pack goes out, and once it is there; nothing more.
    expect(writes.count()).toBe(2);
    expect((await recordDb().load(LIST))?.packs).toEqual([]);

    // The next round reads its own pack in the place (its cursor moves: one write), and the
    // one after that has nothing to do again.
    writes.reset();
    await a.sync.round([a.place], undefined, device);
    expect(writes.count()).toBe(1);
    writes.reset();
    await a.sync.round([a.place], undefined, device);
    expect(writes.count()).toBe(0);
  });

  it('a round that only reads stores what it read', async () => {
    await recordDb().forget(LIST);
    const a = setup();
    await a.sync.round([a.place], undefined, device);
    await a.sync.round([a.place], undefined, device);
    const before = (await recordDb().load(LIST))?.cursors;
    // Another device's change in the place.
    const hlc = `${String(Date.now()).padStart(13, '0')}:0000:other`;
    a.store.files.set(
      `lists/${LIST}/events/other/${String(1).padStart(10, '0')}.json`,
      await sealText(
        undefined,
        JSON.stringify([{ node: 't', hlc, fields: { title: 'From elsewhere' } }]),
      ),
    );
    using writes = countWrites();
    await a.sync.round([a.place], undefined, device);
    const tab = a.tree.get('t');
    expect(tab?.type === 'tab' && tab.title).toBe('From elsewhere');
    expect(writes.count()).toBe(1);
    expect((await recordDb().load(LIST))?.cursors).not.toEqual(before);
  });
});

describe('storage locations forgotten on this device (#172)', () => {
  it('every record forgets how far it read and sent there; the other place and the list stay', async () => {
    const a = setup();
    const other = new MemoryStore();
    const second: ListPlace = { id: placeId('server'), store: other, log: new FileLog(other) };
    await a.sync.round([a.place, second], undefined, device);
    const before = (await recordDb().load(LIST))!;
    expect(Object.keys(before.sent).sort()).toEqual(['folder', 'server']);
    await a.sync.forgetPlaces([placeId('folder')]);
    const after = (await recordDb().load(LIST))!;
    expect(Object.keys(after.sent)).toEqual(['server']);
    expect(Object.keys(after.cursors)).not.toContain('folder');
    expect(after.seq).toBe(before.seq);
    expect([...after.state.keys()].sort()).toEqual([...before.state.keys()].sort());
    // A round without it goes on with the other place; nothing is sent as deleted.
    await a.sync.round([second], undefined, device, [placeId('server')]);
    expect((await a.sent()).some((e) => 'deleted' in e && e.deleted)).toBe(false);
    // Connected again, it is a place as a new one: it gets what it lacks again.
    a.store.files.clear();
    await a.sync.round([a.place, second], undefined, device);
    expect(Object.keys((await recordDb().load(LIST))!.sent).sort()).toEqual(['folder', 'server']);
    expect((await a.sent()).length).toBeGreaterThan(0);
  });
});
