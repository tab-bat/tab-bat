import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, expect, it, vi } from 'vitest';
import { FileLog, MemoryStore } from './event-log';
import { keptRecords, recordDb, type RecordDb } from './record-store';
import {
  changedInPlace,
  clockFor,
  exchange,
  newListRecord,
  pull,
  push,
  type ListRecord,
  type Seal,
} from './replica';
import type { RoomEvent } from '../shared/crdt';
import { Tree } from '../tree/tree';
import { ROOT_ID } from '../tree/types';
import { listId, deviceId, placeId } from '../tree/test-tree';

const plain: Seal = {
  seal: async (events: RoomEvent[]) => JSON.stringify(events),
  open: async (data: string) => JSON.parse(data) as RoomEvent[],
};

const db = recordDb();

describe('the sync records of lists', () => {
  it('a record with its maps goes there and back unchanged', async () => {
    const tree = Tree.empty();
    tree.insert(
      {
        id: 'w',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: listId('rs'),
        name: 'Holiday',
      },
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
    const record = newListRecord(listId('rs'), deviceId('dev-a'));
    const places = [{ id: placeId('folder'), log: new FileLog(new MemoryStore()) }];
    const clock = clockFor(record);
    const pulled = await pull(record, places, plain, clock);
    const { events } = exchange(record, tree, clock, pulled);
    // One place set up but not there: the pack is kept.
    await push(record, places, plain, events, [placeId('folder'), placeId('away')]);
    record.pending = ['t'];
    record.clearPending = [placeId('old')];
    expect(record.state.size).toBeGreaterThan(0);
    expect(record.known.size).toBeGreaterThan(0);
    expect(record.packs.length).toBe(1);

    await db.save(record);
    const loaded = await db.load(listId('rs'));
    expect(loaded).toEqual(record);
    expect(loaded!.state).toBeInstanceOf(Map);
    expect(loaded!.known).toBeInstanceOf(Map);
    // A copy, not the same object.
    expect(loaded).not.toBe(record);
  });

  it('lists the records there are; forgetting one leaves the others', async () => {
    await db.save(newListRecord(listId('x1'), deviceId('m')));
    await db.save(newListRecord(listId('x2'), deviceId('m')));
    expect(await db.ids()).toEqual(expect.arrayContaining(['x1', 'x2']));
    await db.forget(listId('x1'));
    expect(await db.load(listId('x1'))).toBeUndefined();
    expect(await db.load(listId('x2'))).toEqual(newListRecord(listId('x2'), deviceId('m')));
    expect(await db.ids()).not.toContain('x1');
    await db.forget(listId('nothing'));
  });

  it('saving again replaces the record', async () => {
    const record = newListRecord(listId('x3'), deviceId('m'));
    await db.save(record);
    record.seq = 5;
    record.fresh = false;
    await db.save(record);
    expect(await db.load(listId('x3'))).toMatchObject({ seq: 5, fresh: false });
  });
});

describe('the records with their copies in memory', () => {
  /** A database whose loads wait, once `hold` was called, until `go` is. */
  function slowDb() {
    const inner = recordDb(`slow-${Math.random()}`);
    let gate = Promise.resolve();
    let release = () => {};
    const db: RecordDb = {
      ...inner,
      load: async (id) => {
        await gate;
        return inner.load(id);
      },
    };
    return {
      db,
      hold: () => {
        gate = new Promise((resolve) => (release = resolve));
      },
      go: () => release(),
    };
  }

  it('a record taken while it is forgotten is held nowhere, and its edits write nothing', async () => {
    const { db, hold, go } = slowDb();
    const records = keptRecords(db);
    await records.edit(listId('x'), () => newListRecord(listId('x'), deviceId('m')));
    records.drop(listId('x'));
    hold();
    const taking = records.take(listId('x'), async () => newListRecord(listId('x'), deviceId('m')));
    // Forgotten while the take reads the database.
    const forgetting = records.forget(listId('x'));
    go();
    const taken = await taking;
    await forgetting;
    expect(taken.listId).toBe('x');
    await records.edit(listId('x'), (now) => (now === taken ? taken : undefined));
    expect(await db.load(listId('x'))).toBeUndefined();
    expect(await records.load(listId('x'))).toBeUndefined();
  });

  it("an edit after a forget finds nothing: a round's copy does not come back", async () => {
    const records = keptRecords(recordDb(`kept-${Math.random()}`));
    const taken = await records.take(listId('y'), async () =>
      newListRecord(listId('y'), deviceId('m')),
    );
    await records.edit(listId('y'), (now) => (now === taken ? taken : undefined));
    expect(await records.load(listId('y'))).toBe(taken);
    // Forgotten in one step: the copy in memory and the stored one.
    const forgetting = records.forget(listId('y'));
    expect(await records.load(listId('y'))).not.toBe(taken);
    await forgetting;
    taken.seq = 9;
    await records.edit(listId('y'), (now) => (now === taken ? taken : undefined));
    expect(await records.load(listId('y'))).toBeUndefined();
  });

  it('an edit that leaves a record as it was stored writes nothing; any change is written', async () => {
    let saves = 0;
    const inner = recordDb(`unchanged-${Math.random()}`);
    const records = keptRecords({
      ...inner,
      save: (record) => {
        saves += 1;
        return inner.save(record);
      },
    });
    const id = listId('u');
    const taken = await records.take(id, async () => newListRecord(id, deviceId('m')));
    const store = () => records.edit(id, (now) => (now === taken ? taken : undefined));
    // Made, not stored yet: written.
    await store();
    expect(saves).toBe(1);
    await store();
    expect(saves).toBe(1);
    // A number, a pack, an entry of the state changed in place: each written once.
    taken.seq = 3;
    await store();
    await store();
    expect(saves).toBe(2);
    taken.packs.push({ seq: 3, data: 'x' });
    await store();
    expect(saves).toBe(3);
    taken.state.set('n', { fields: {} });
    changedInPlace(taken);
    await store();
    await store();
    expect(saves).toBe(4);
    taken.known = new Map();
    await store();
    expect(saves).toBe(5);
    expect((await inner.load(id))?.state.has('n')).toBe(true);
  });

  it('a write that fails is tried again by the next edit; a record taken again is as stored', async () => {
    const inner = recordDb(`failing-${Math.random()}`);
    let fail = false;
    let saves = 0;
    const records = keptRecords({
      ...inner,
      save: (record) => {
        saves += 1;
        return fail ? Promise.reject(new Error('full')) : inner.save(record);
      },
    });
    const id = listId('f');
    const taken = await records.take(id, async () => newListRecord(id, deviceId('m')));
    const store = () => records.edit(id, (now) => (now === taken ? taken : undefined));
    await store();
    taken.seq = 1;
    fail = true;
    await expect(store()).rejects.toThrow('full');
    fail = false;
    await store();
    expect(saves).toBe(3);
    expect((await inner.load(id))?.seq).toBe(1);
    // Let go of and taken again from the database: as stored, nothing to write.
    records.drop(id);
    const again = await records.take(id, async () => newListRecord(id, deviceId('m')));
    expect(again).not.toBe(taken);
    await records.edit(id, (now) => now);
    expect(saves).toBe(3);
    // An edit that gives a new object writes it.
    await records.edit(id, (now) => now && { ...now });
    expect(saves).toBe(4);
  });

  it('edits run one after the other, each on the record as the one before left it', async () => {
    const database = recordDb(`turns-${Math.random()}`);
    const records = keptRecords(database);
    await records.edit(listId('z'), () => newListRecord(listId('z'), deviceId('m')));
    const bump = (now: ListRecord | undefined) => now && { ...now, seq: now.seq + 1 };
    await Promise.all([
      records.edit(listId('z'), bump),
      records.edit(listId('z'), bump),
      records.edit(listId('z'), bump),
    ]);
    expect((await database.load(listId('z')))?.seq).toBe(3);
  });
});

describe('the number of the last agreement, on its own', () => {
  const id = listId('numbers');
  const record = (agreed?: number) => ({
    ...newListRecord(id, deviceId('me')),
    ...(agreed === undefined ? {} : { agreed }),
  });

  it('goes with the record, and is no list of its own', async () => {
    const database = recordDb(`numbers-${Math.random()}`);
    expect(await database.agreed(id)).toBeUndefined();
    await database.save(record(3));
    expect([await database.agreed(id), await database.ids()]).toEqual([3, [id]]);
    await database.save(record());
    expect(await database.agreed(id)).toBeUndefined();
    await database.save(record(4));
    await database.forget(id);
    expect([await database.agreed(id), await database.ids()]).toEqual([undefined, []]);
  });

  it('is not there for a record of an older version, which stays', async () => {
    const name = `older-${Math.random()}`;
    const old = await openDB(`tab-bat-lists-${name}`, 1, {
      upgrade: (db) => void db.createObjectStore('records'),
    });
    await old.put('records', record(), id);
    old.close();
    const database = recordDb(name);
    expect(await database.agreed(id)).toBeUndefined();
    expect((await database.load(id))?.listId).toBe(id);
  });
});

it('a database that did not open once is opened again by the next use', async () => {
  const database = recordDb(`once-${Math.random()}`);
  const failing = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
    throw new Error('not now');
  });
  await expect(database.ids()).rejects.toThrow('not now');
  failing.mockRestore();
  expect(await database.ids()).toEqual([]);
});
