import { describe, expect, it } from 'vitest';
import {
  databaseMark,
  FileLog,
  listFolder,
  MemoryStore,
  postParts,
  ServerLog,
  type ServerEvents,
} from './event-log';
import type { DeviceId } from '../guards';
import { fairIn, HOSTILE } from '../test/hostile';
import { MAX_PARTS, MAX_POST_CHARS } from '../limits';
import { ServerError } from '../shared/server-client';
import { PRIVATE_LIST, ROOT_ID } from '../tree/types';
import { deviceId, listId } from '../tree/test-tree';

describe('reading the server', () => {
  /** A server whose events and database can be swapped. */
  function fakeServer() {
    const world = {
      db: 'one',
      events: [] as { pos: number; member: DeviceId; seq: number; data: string }[],
      asked: [] as number[],
    };
    const server = {
      events: (_room: string, after: number) => {
        world.asked.push(after);
        const events = world.events.filter((e) => e.pos > after);
        return Promise.resolve({ events, last: world.events.at(-1)?.pos ?? 0, db: world.db });
      },
    } as unknown as ServerEvents;
    return { world, log: new ServerLog(server) };
  }
  const event = (pos: number, seq: number) => ({ pos, member: deviceId('a'), seq, data: 'x' });

  it('another database (restored, replaced) is read from the start, though it counts further', async () => {
    const { world, log } = fakeServer();
    world.events = [event(1, 1), event(2, 2), event(3, 3)];
    const first = await log.read(listId('l'), {});
    expect(first.cursor['@pos']).toBe(3);
    expect(first.cursor['@db']).toBe(databaseMark('one'));
    // Restored from a backup: other events at the same positions and beyond.
    world.db = 'two';
    world.events = [event(1, 1), event(2, 2), event(3, 4), event(4, 5)];
    world.asked = [];
    const second = await log.read(listId('l'), first.cursor);
    expect(world.asked[0]).toBe(3);
    expect(world.asked).toContain(0);
    expect(second.packs.map((p) => p.seq)).toEqual([1, 2, 4, 5]);
    expect(second.cursor['@db']).toBe(databaseMark('two'));
    // The same database: read on from where it was.
    world.asked = [];
    await log.read(listId('l'), second.cursor);
    expect(world.asked).toEqual([4]);
  });

  it('a database that changes only between two rounds of one read is not read again from the start', async () => {
    const asked: number[] = [];
    const server = {
      events: (_room: string, after: number) => {
        asked.push(after);
        const events = [after + 1, after + 2]
          .filter((pos) => pos <= 6)
          .map((pos) => ({ pos, member: deviceId('a'), seq: pos, data: 'x' }));
        return Promise.resolve({ events, last: 6, db: asked.length === 1 ? 'one' : 'two' });
      },
    } as unknown as ServerEvents;
    const read = await new ServerLog(server).read(listId('l'), {
      '@pos': 2,
      '@db': databaseMark('one'),
    });
    expect(asked).toEqual([2, 4]);
    expect(read.packs.map((pack) => pack.seq)).toEqual([3, 4, 5, 6]);
  });

  it('an older server without a database id: as before', async () => {
    const server = {
      events: (_room: string, after: number) =>
        Promise.resolve({ events: after < 1 ? [event(1, 1)] : [], last: 1 }),
    } as unknown as ServerEvents;
    const read = await new ServerLog(server).read(listId('l'), {});
    expect(read.cursor).toEqual({ '@pos': 1, a: 1 });
  });

  /** A server that hands out `total` events, two per page. */
  function inPages(total: number, data = 'x') {
    const asked: number[] = [];
    const server = {
      events: (_room: string, after: number) => {
        asked.push(after);
        const events = [after + 1, after + 2]
          .filter((pos) => pos <= total)
          .map((pos) => ({ pos, member: deviceId('a'), seq: pos, data }));
        return Promise.resolve({ events, last: total, db: 'one' });
      },
    } as unknown as ServerEvents;
    return { server, asked };
  }

  it('one read ends after a number of packs; the next goes on from there, nothing left out', async () => {
    const { server, asked } = inPages(11);
    const log = new ServerLog(server, { packs: 4, chars: 1_000 });
    const first = await log.read(listId('l'), {});
    expect(first.packs.map((pack) => pack.seq)).toEqual([1, 2, 3, 4]);
    // The cursor claims what was handed on, not what the server says it has.
    expect(first.cursor).toMatchObject({ '@pos': 4, a: 4 });
    expect(asked).toEqual([0, 2]);
    const second = await log.read(listId('l'), first.cursor);
    const third = await log.read(listId('l'), second.cursor);
    expect([...second.packs, ...third.packs].map((pack) => pack.seq)).toEqual([
      5, 6, 7, 8, 9, 10, 11,
    ]);
    expect(third.cursor).toMatchObject({ '@pos': 11, a: 11 });
    expect((await log.read(listId('l'), third.cursor)).packs).toEqual([]);
  });

  it('one read ends after a number of characters as well', async () => {
    const { server } = inPages(11, 'x'.repeat(100));
    const read = await new ServerLog(server, { packs: 1_000, chars: 250 }).read(listId('l'), {});
    expect(read.packs).toHaveLength(4);
    expect(read.cursor['@pos']).toBe(4);
  });

  it('a server whose positions rise without an end does not hold a read for ever', async () => {
    let asked = 0;
    const server = {
      events: (_room: string, after: number) => {
        asked++;
        const events = [{ pos: after + 1, member: deviceId('a'), seq: after + 1, data: 'x' }];
        return Promise.resolve({ events, last: after + 100 });
      },
    } as unknown as ServerEvents;
    const read = await new ServerLog(server, { packs: 50, chars: 1_000_000 }).read(listId('l'), {});
    expect(read.packs).toHaveLength(50);
    expect(asked).toBe(50);
    // With the bounds as they are: a whole log of an ordinary size in one read.
    const whole = await new ServerLog(inPages(500).server).read(listId('l'), {});
    expect(whole.packs).toHaveLength(500);
  });
});

describe('packs sent to the server', () => {
  it('in parts of half what the server says it takes', async () => {
    const posted: number[] = [];
    const server = {
      bodyLimit: () => Promise.resolve(200_000),
      postEvents: (_room: string, _member: string, batch: { data: string }[]) => {
        posted.push(batch.reduce((sum, p) => sum + p.data.length, 0));
        return Promise.resolve(1);
      },
    } as unknown as ServerEvents;
    const packs = Array.from({ length: 10 }, (_, i) => ({ seq: i + 1, data: 'x'.repeat(40_000) }));
    await new ServerLog(server).append(listId('l'), deviceId('a'), packs);
    expect(Math.max(...posted)).toBeLessThanOrEqual(100_000);
    expect(posted.reduce((a, b) => a + b, 0)).toBe(400_000);
  });

  const pack = (seq: number, chars: number) => ({ seq, data: 'x'.repeat(chars) });

  it('go in parts by count and size, in order; a larger pack alone', () => {
    const many = Array.from({ length: 1200 }, (_, i) => pack(i + 1, 1));
    expect(postParts(many).map((part) => part.length)).toEqual([500, 500, 200]);
    const quarter = MAX_POST_CHARS / 4;
    const big = [pack(1, quarter), pack(2, quarter), pack(3, MAX_POST_CHARS + 1), pack(4, quarter)];
    expect(postParts(big).map((part) => part.map((p) => p.seq))).toEqual([[1, 2], [3], [4]]);
    expect(postParts([])).toEqual([]);
  });

  it('a request refused as too large goes again in halves; other errors go up', async () => {
    const posted: number[][] = [];
    let limit = 2;
    const server = {
      postEvents: (_room: string, _member: string, batch: { seq: number }[]) => {
        if (batch.length > limit) return Promise.reject(new ServerError(413, 'too large'));
        posted.push(batch.map((p) => p.seq));
        return Promise.resolve(batch.at(-1)!.seq);
      },
    } as unknown as ServerEvents;
    const log = new ServerLog(server);
    const packs = Array.from({ length: 5 }, (_, i) => pack(i + 1, 10));
    await log.append(listId('l'), deviceId('a'), packs);
    expect(posted.flat()).toEqual([1, 2, 3, 4, 5]);
    expect(Math.max(...posted.map((part) => part.length))).toBeLessThanOrEqual(2);
    // A single pack refused: the place fails, as for any other error.
    limit = 0;
    await expect(log.append(listId('l'), deviceId('a'), [pack(6, 10)])).rejects.toThrow(
      'too large',
    );
    const failing = new ServerLog({
      postEvents: () => Promise.reject(new ServerError(500, 'broken')),
    } as unknown as ServerEvents);
    await expect(failing.append(listId('l'), deviceId('a'), packs)).rejects.toThrow('broken');
  });
});

describe('the folder of a list in a storage location', () => {
  it('is made for a list id', () => {
    expect(listFolder(listId('main'))).toBe('lists/main');
    expect(listFolder(listId('6f1c3a52-0b7e-4d0e-9a52-3c1d2e4f5a6b'))).toBe(
      'lists/6f1c3a52-0b7e-4d0e-9a52-3c1d2e4f5a6b',
    );
  });

  it.each([PRIVATE_LIST, ROOT_ID, '', '..', '../other', 'a/b', '__proto__', 'constructor'])(
    'is never made for %j: nothing of the private windows goes out, no file lands elsewhere',
    (id) => {
      expect(() => listFolder(listId(id))).toThrow('not-a-list-id');
    },
  );
});

describe('a snapshot too large for a place', () => {
  const list = listId('l');
  const a = deviceId('a');
  const head = `lists/l/snapshots/a.json`;
  const partsIn = (store: MemoryStore) =>
    [...store.files.keys()].filter((path) => path.startsWith('lists/l/snapshots/a/'));

  /** A folder that refuses a snapshot's files above `limit` as too large (413), and logs. */
  function smallFiles(limit: number) {
    const store = new MemoryStore();
    const done: string[] = [];
    const put = store.put.bind(store);
    const remove = store.delete.bind(store);
    store.put = (path, text) => {
      if (path.includes('/snapshots/') && text.length > limit) {
        return Promise.reject(Object.assign(new Error('PUT: 413'), { status: 413 }));
      }
      done.push(`put ${path}`);
      return put(path, text);
    };
    store.delete = (path) => {
      done.push(`delete ${path}`);
      return remove(path);
    };
    return { store, done, log: new FileLog(store) };
  }
  const big = (char: string) => JSON.stringify({ v: 1, data: char.repeat(3000) });

  it('goes in parts; read back whole; an older version sees no snapshot of format 1', async () => {
    const { store, log } = smallFiles(2000);
    await log.writeSnapshot(list, a, big('x'));
    expect(partsIn(store)).toHaveLength(2);
    // Format 2: an older version takes only format 1, and the parts lie in a folder.
    const listed = JSON.parse(store.files.get(head)!) as { v: number; data?: string };
    expect(listed.v).toBe(2);
    expect(listed.data).toBeUndefined();
    expect(await log.readSnapshots(list)).toEqual([{ member: a, data: big('x') }]);
  });

  it('a file not named for a device is no snapshot, whatever it holds', async () => {
    const { store, log } = smallFiles(2000);
    await log.writeSnapshot(list, a, '{"v":1,"data":"small"}');
    store.files.set('lists/l/snapshots/not a device.json', '{"v":1,"data":"other"}');
    store.files.set('lists/l/snapshots/..json', '{"v":1,"data":"other"}');
    // Whatever someone else puts there under a name: path separators, dots, very long, unicode.
    for (const hostile of HOSTILE) {
      if (typeof hostile.value !== 'string' || fairIn(hostile, ['id'])) continue;
      store.files.set(`lists/l/snapshots/${hostile.value}.json`, '{"v":1,"data":"other"}');
    }
    expect(await log.readSnapshots(list)).toEqual([{ member: a, data: '{"v":1,"data":"small"}' }]);
  });

  it('a long text is no list of parts, though it reads as one', async () => {
    const { store, log } = smallFiles(2000);
    const digest = 'a'.repeat(64);
    // A list of parts padded with blanks beyond what any list takes: kept as the text it is.
    const text = `{"v":2,"parts":["${digest}","${digest}"]}${' '.repeat(MAX_PARTS * 70 + 100)}`;
    store.files.set(head, text);
    expect(await log.readSnapshots(list)).toEqual([{ member: a, data: text }]);
  });

  it('one that fits stays one file of the old format', async () => {
    const { store, log } = smallFiles(2000);
    await log.writeSnapshot(list, a, '{"v":1,"data":"small"}');
    expect([...store.files.keys()]).toEqual([head]);
  });

  it('a part missing or not what it should be: no snapshot at all, never a part of it', async () => {
    const { store, log } = smallFiles(2000);
    await log.writeSnapshot(list, a, big('x'));
    const [first] = partsIn(store);
    const part = store.files.get(first!)!;
    store.files.set(first!, `${part.slice(0, -1)}y`);
    expect(await log.readSnapshots(list)).toEqual([]);
    store.files.delete(first!);
    expect(await log.readSnapshots(list)).toEqual([]);
    // Once it is there (a sync program that brings it later), the snapshot counts.
    store.files.set(first!, part);
    expect(await log.readSnapshots(list)).toEqual([{ member: a, data: big('x') }]);
  });

  it('all asked for: one that cannot be read fails the reading, in a folder and on the server', async () => {
    const { store, log } = smallFiles(2000);
    await log.writeSnapshot(list, a, big('x'));
    const server = new ServerLog(store as unknown as ServerEvents);
    const both = [log, server];
    for (const each of both) expect(await each.readSnapshots(list, true)).toHaveLength(1);
    // A part of it missing, the file not readable, then the folder.
    store.files.delete(partsIn(store)[0]!);
    for (const each of both) await expect(each.readSnapshots(list, true)).rejects.toThrow();
    store.get = () => Promise.reject(new Error('503'));
    for (const each of both) await expect(each.readSnapshots(list, true)).rejects.toThrow('503');
    store.list = () => Promise.reject(new Error('offline'));
    for (const each of both) {
      await expect(each.readSnapshots(list, true)).rejects.toThrow('offline');
      expect(await each.readSnapshots(list)).toEqual([]);
    }
  });

  it('the parts of the one before go only once the new one is complete', async () => {
    const { store, done, log } = smallFiles(2000);
    await log.writeSnapshot(list, a, big('x'));
    const before = partsIn(store);
    done.length = 0;
    await log.writeSnapshot(list, a, big('z'));
    const after = partsIn(store);
    expect(after.some((path) => before.includes(path))).toBe(false);
    const listed = done.indexOf(`put ${head}`);
    expect(listed).toBeGreaterThan(0);
    // Every new part before the list, every old part removed after it.
    for (const path of after) expect(done.indexOf(`put ${path}`)).toBeLessThan(listed);
    for (const path of before) expect(done.indexOf(`delete ${path}`)).toBeGreaterThan(listed);
    expect(await log.readSnapshots(list)).toEqual([{ member: a, data: big('z') }]);
    // One that fits again: written whole, then the parts go.
    await log.writeSnapshot(list, a, '{"v":1,"data":"small"}');
    expect(partsIn(store)).toEqual([]);
    expect(await log.readSnapshots(list)).toEqual([{ member: a, data: '{"v":1,"data":"small"}' }]);
  });

  it('a part that cannot be written: the snapshot before stays as it was, whole', async () => {
    const { store, log } = smallFiles(2000);
    await log.writeSnapshot(list, a, big('x'));
    const put = store.put.bind(store);
    store.put = (path, text) =>
      path.endsWith('.part') ? Promise.reject(new Error('offline')) : put(path, text);
    await expect(log.writeSnapshot(list, a, big('z'))).rejects.toThrow('offline');
    expect(await log.readSnapshots(list)).toEqual([{ member: a, data: big('x') }]);
  });

  it('the server says what it takes: split without trying it whole first', async () => {
    const files = new Map<string, string>();
    const tried: number[] = [];
    const server = {
      fileLimit: () => Promise.resolve(2000),
      put: (path: string, text: string) => {
        tried.push(text.length);
        files.set(path, text);
        return Promise.resolve();
      },
      get: (path: string) => Promise.resolve(files.get(path)),
      delete: (path: string) => {
        files.delete(path);
        return Promise.resolve();
      },
      list: (path: string) =>
        Promise.resolve(
          [...files.keys()]
            .filter((key) => key.startsWith(`${path}/`))
            .map((key) => key.slice(path.length + 1).split('/'))
            .map(([name, ...rest]) => ({ name: name!, folder: rest.length > 0 })),
        ),
    } as unknown as ServerEvents;
    const log = new ServerLog(server);
    await log.writeSnapshot(list, a, big('x'));
    expect(Math.max(...tried)).toBeLessThanOrEqual(2000);
    expect(await log.readSnapshots(list)).toEqual([{ member: a, data: big('x') }]);
  });
});
