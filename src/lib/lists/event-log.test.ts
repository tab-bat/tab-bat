import { describe, expect, it } from 'vitest';
import { listFolder, postParts, ServerLog, type ServerEvents } from './event-log';
import { MAX_POST_CHARS } from '../limits';
import { ServerError } from '../shared/server-client';
import { PRIVATE_LIST, ROOT_ID } from '../tree/types';
import { deviceId, listId } from '../tree/test-tree';

describe('packs sent to the server', () => {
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
