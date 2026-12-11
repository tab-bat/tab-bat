import { describe, expect, it } from 'vitest';
import { HOSTILE } from '../test/hostile';
import type { ListInfo } from '../tree/lists';
import { listId } from '../tree/test-tree';
import { arrivalNoted, arrivedHere, withoutSeen } from './arrived';

const HOSTILE_VALUES = HOSTILE.map((hostile) => hostile.value);

const WORK = listId('list-work');
const TRIP = listId('list-trip');
const LOCKED = listId('list-locked');
const lists: ListInfo[] = [
  { id: WORK, name: 'Work' },
  { id: TRIP, name: 'Trip' },
  { id: LOCKED, name: '', private: true },
];

describe('arrivalNoted', () => {
  it('only once a round has read the storage locations (past the setup)', () => {
    expect(arrivalNoted({ lastFetch: 5 })).toBe(true);
    expect(arrivalNoted({})).toBe(false);
    expect(arrivalNoted({ lastUpload: 5 })).toBe(false);
    expect(arrivalNoted(undefined)).toBe(false);
    expect(arrivalNoted(null)).toBe(false);
    expect(arrivalNoted({ lastFetch: '5' })).toBe(false);
    expect(arrivalNoted({ lastFetch: Number.NaN })).toBe(false);
    // Only its own value: one from the prototype does not count.
    expect(arrivalNoted(Object.create({ lastFetch: 5 }))).toBe(false);
  });

  it('a stored value of any shape is no time', () => {
    for (const value of HOSTILE_VALUES) {
      expect(typeof arrivalNoted(value)).toBe('boolean');
      expect(arrivalNoted({ lastFetch: value })).toBe(
        typeof value === 'number' && Number.isFinite(value),
      );
    }
  });
});

describe('arrivedHere', () => {
  it('the noted lists still here and still not loaded, in the order of the lists', () => {
    const status = { [TRIP]: 'unloaded', [WORK]: 'unloaded', [LOCKED]: 'unloaded' } as const;
    expect(arrivedHere([LOCKED, TRIP], lists, status)).toEqual([TRIP, LOCKED]);
  });

  it('a list loaded since, or gone, is left out', () => {
    const status = { [TRIP]: 'passive', [LOCKED]: 'unloaded' } as const;
    expect(arrivedHere([WORK, TRIP, LOCKED, listId('list-gone')], lists, status)).toEqual([LOCKED]);
  });

  it('a stored value that is no list of ids shows nothing', () => {
    const status = { [WORK]: 'unloaded' } as const;
    expect(arrivedHere('list-work', lists, status)).toEqual([]);
    expect(arrivedHere(undefined, lists, status)).toEqual([]);
    expect(arrivedHere([42, '__proto__', WORK], lists, status)).toEqual([WORK]);
    for (const value of HOSTILE_VALUES) {
      expect(() => arrivedHere(value, lists, status)).not.toThrow();
      expect(() => arrivedHere([value], lists, status)).not.toThrow();
    }
  });

  it('a status from the prototype does not count', () => {
    const status = Object.create({ [WORK]: 'unloaded' }) as Record<string, 'unloaded'>;
    expect(arrivedHere([WORK], lists, status)).toEqual([]);
  });
});

describe('withoutSeen', () => {
  it('takes away the lists seen, keeps the others', () => {
    expect(withoutSeen([WORK, TRIP, LOCKED], [TRIP])).toEqual([WORK, LOCKED]);
  });

  it('nothing to take away: the value itself, so that nothing is written', () => {
    const now = [WORK];
    expect(withoutSeen(now, [TRIP])).toBe(now);
    expect(withoutSeen(now, [])).toBe(now);
    expect(withoutSeen(now, 'list-work')).toBe(now);
    for (const value of HOSTILE_VALUES) {
      expect(withoutSeen(now, value)).toBe(now);
      expect(withoutSeen(now, [value])).toBe(now);
    }
  });
});

describe('arrivedHere: hidden lists', () => {
  it('a list hidden here was set aside already: left out', () => {
    const status = { [TRIP]: 'unloaded', [LOCKED]: 'unloaded' } as const;
    expect(arrivedHere([TRIP, LOCKED], lists, status, [TRIP])).toEqual([LOCKED]);
  });
});
