import { describe, expect, it } from 'vitest';
import { databaseMark, listFolder, postParts, ServerLog, type ServerEvents } from './event-log';
import type { DeviceId } from '../guards';
import { MAX_POST_CHARS } from '../limits';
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
