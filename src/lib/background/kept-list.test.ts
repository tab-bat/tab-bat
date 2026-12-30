/**
 * A list deleted on a device that does not reach all its storage locations, and kept on another
 * one: the decision made after the deletion holds, and a deletion nobody answered still goes
 * everywhere. On two devices with the real background.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { generateKey, openText } from '../sync/format';
import { keyStore } from '../sync/keystore';
import type { ListMeta } from '../lists/registry';
import { listId, placeId } from '../tree/test-tree';
import type { TabNode } from '../tree/types';
import { countedPlace } from './test-background';
import { crashable, syncAll, type Crashable } from './test-crash';

const HOME = listId('home');
const START = 1_800_000_000_000;

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
});

/**
 * X and Y with "home" active on both, in two storage locations. `away`: the locations X does
 * not reach at the moment. The clock stands still unless moved.
 */
async function devices({ secret = false } = {}) {
  let now = START;
  vi.spyOn(Date, 'now').mockImplementation(() => now++);
  const away = new Set<number>();
  let running = '';
  const places = [0, 1].map((i) => {
    const place = { ...countedPlace(), id: placeId(`place-${i}`) };
    for (const method of ['list', 'get', 'put', 'delete', 'makeFolders'] as const) {
      const real = (place.store[method] as (...args: unknown[]) => unknown).bind(place.store);
      Object.assign(place.store, {
        [method]: (...args: unknown[]) =>
          running === 'x' && away.has(i) ? Promise.reject(new Error('503')) : real(...args),
      });
    }
    return place;
  });
  const { key } = await generateKey();
  const all: Crashable[] = [];
  for (const name of ['x', 'y']) {
    const own = { id: listId(`own-${name}`), name, archiveSize: 50, updatedAt: 1 };
    const home = { id: HOME, name: 'Home', archiveSize: 50, updatedAt: 1 };
    const lists = name === 'x' ? [own, { ...home, ...(secret ? { private: true } : {}) }] : [own];
    const device = await crashable(name, lists, places);
    if (secret) await keyStore(device.kept.name).saveListKey(HOME, key);
    all.push(device);
  }
  const [x, y] = all as [Crashable, Crashable];
  const round = async (device: Crashable, name: 'x' | 'y') => {
    running = name;
    await device.round();
    running = '';
  };
  await x.addWindow('trip', HOME, ['hotel']);
  await syncAll(x, y);
  await y.as(async () => {
    await y.bg.lists.chooseStatus(HOME, 'active');
    await y.bg.commit.inQueueAsync(() => y.bg.lists.applyListStatus());
  });
  await syncAll(x, y);
  expect(y.in(HOME)).toEqual(['hotel', 'trip']);
  return {
    ...{ x, y, away },
    roundX: () => round(x, 'x'),
    roundY: () => round(y, 'y'),
    /** Used on Y now: a deletion from elsewhere is asked about. */
    use: () => y.edit((tree) => void tree.update<TabNode>('hotel', { title: `at ${now}` })),
    /** Not used on Y for long: a deletion from elsewhere is followed. */
    later: (ms: number) => (now += ms),
    delete: (device: Crashable) =>
      device.as(() => device.bg.commit.inQueueAsync(() => device.bg.lists.deleteList(HOME))),
    keep: () => y.as(() => y.bg.lists.handleMessage({ type: 'lists-keep-deleted', listId: HOME })),
    rename: (name: string) =>
      y.as(() => y.bg.lists.applyEdit({ kind: 'rename', listId: HOME, name })),
    /** The list's description in a storage location. */
    async meta(place: number): Promise<ListMeta> {
      const text = places[place]!.store.files.get(`lists/${HOME}/meta.json`)!;
      return JSON.parse(await openText(undefined, text, { context: `meta|${HOME}` })) as ListMeta;
    },
  };
}

const MONTHS = 60 * 24 * 60 * 60 * 1000;

describe('a list deleted here while a storage location is away', () => {
  for (const secret of [false, true]) {
    it(`kept elsewhere: no new deletion, and it arrives again (${secret ? 'private' : 'normal'})`, async () => {
      const t = await devices({ secret });
      await t.use();
      await t.roundY();
      t.away.add(1);
      await t.delete(t.x);
      await t.roundX();
      expect((await t.meta(0)).deletedAt).toBeDefined();
      await t.roundY();
      await t.keep();
      await t.roundY();
      const kept = await t.meta(0);
      expect(kept.deletedAt).toBeUndefined();
      // Not in use on Y any more: a new deletion would go through without a question.
      t.later(MONTHS);
      await t.x.wake();
      for (let i = 0; i < 2; i++) {
        await t.roundX();
        await t.roundY();
      }
      expect(await t.meta(0)).toEqual(kept);
      expect(t.x.lists()).toContain(HOME);
      expect(t.x.bg.lists.statusOf(HOME)).toBe('unloaded');
      expect(t.y.in(HOME)).toEqual(['hotel', 'trip']);
      // With the other one back it stays so.
      t.away.clear();
      await syncAll(t.x, t.y);
      expect(t.x.lists()).toContain(HOME);
      expect(t.y.in(HOME)).toEqual(['hotel', 'trip']);
      // Loaded again, it is whole, and what is added here goes out.
      await t.x.as(async () => {
        await t.x.bg.lists.chooseStatus(HOME, 'active');
        await t.x.bg.commit.inQueueAsync(() => t.x.bg.lists.applyListStatus());
      });
      await syncAll(t.x, t.y);
      await t.x.addWindow('later', HOME, ['added']);
      await syncAll(t.x, t.y);
      for (const device of [t.x, t.y]) {
        expect(device.in(HOME)).toEqual(['added', 'hotel', 'later', 'trip']);
        expect(device.errors).toEqual([]);
      }
    });
  }

  it('kept elsewhere, and only the other storage location is there now: the same', async () => {
    const t = await devices();
    await t.use();
    await t.roundY();
    t.away.add(1);
    await t.delete(t.x);
    await t.roundX();
    await t.roundY();
    await t.keep();
    await t.roundY();
    t.later(MONTHS);
    t.away.clear();
    t.away.add(0);
    await t.roundX();
    expect(t.x.lists()).toContain(HOME);
    await t.roundY();
    expect(t.y.lists()).toContain(HOME);
  });

  it('a location with the list as it was gets the same deletion, not a newer one', async () => {
    const t = await devices();
    t.away.add(1);
    await t.delete(t.x);
    await t.roundX();
    const mark = await t.meta(0);
    // Now the other way round: only the location without the mark answers.
    t.away.clear();
    t.away.add(0);
    t.later(1000);
    await t.roundX();
    expect(await t.meta(1)).toEqual(mark);
    t.away.clear();
    await t.roundX();
    t.later(MONTHS);
    await t.roundY();
    expect(t.x.lists()).not.toContain(HOME);
    expect(t.y.lists()).not.toContain(HOME);
  });

  it('answered nowhere, it goes through once the location is back', async () => {
    const t = await devices();
    t.away.add(1);
    await t.delete(t.x);
    for (let i = 0; i < 3; i++) await t.roundX();
    t.away.clear();
    await t.roundX();
    for (const place of [0, 1]) expect((await t.meta(place)).deletedAt).toBeDefined();
    expect((await t.x.bg.store.loadMarks()).deleted.size).toBe(0);
    t.later(MONTHS);
    await t.roundY();
    expect(t.y.lists()).not.toContain(HOME);
  });

  it('not out anywhere yet, it wins over a name given by a device whose clock is ahead', async () => {
    const t = await devices();
    t.away.add(0).add(1);
    await t.delete(t.x);
    await t.roundX();
    // Two hours ahead; back again, the deletion goes out for the first time.
    t.later(2 * 60 * 60 * 1000);
    await t.rename('Ahead');
    await t.roundY();
    t.later(-2 * 60 * 60 * 1000);
    t.away.clear();
    await t.roundX();
    expect((await t.meta(0)).deletedAt).toBeDefined();
    expect(t.x.lists()).not.toContain(HOME);
    t.later(MONTHS);
    await syncAll(t.y, t.x);
    expect(t.y.lists()).not.toContain(HOME);
  });

  it('kept, back here and deleted again: that deletion goes out as a new one', async () => {
    const t = await devices();
    await t.use();
    await t.roundY();
    t.away.add(1);
    await t.delete(t.x);
    await t.roundX();
    await t.roundY();
    await t.keep();
    await t.roundY();
    await t.roundX();
    expect(t.x.lists()).toContain(HOME);
    const kept = await t.meta(0);
    await t.delete(t.x);
    await t.roundX();
    expect((await t.meta(0)).deletedAt).toBeGreaterThan(kept.updatedAt);
    t.later(MONTHS);
    await t.roundY();
    expect(t.y.lists()).not.toContain(HOME);
  });

  it('the deletion here stops half way: it goes out only once it is finished, and with its time', async () => {
    const t = await devices();
    await t.use();
    await t.roundY();
    t.away.add(1);
    vi.spyOn(t.x.bg.store, 'dropDeletedList').mockRejectedValueOnce(new Error('blocked'));
    await expect(t.delete(t.x)).rejects.toThrow('blocked');
    await t.roundX();
    expect((await t.meta(0)).deletedAt).toBeUndefined();
    expect(t.x.lists()).not.toContain(HOME);
    // The next start finishes it.
    await t.x.wake();
    await t.roundX();
    expect((await t.meta(0)).deletedAt).toBeDefined();
    await t.roundY();
    await t.keep();
    await t.roundY();
    const kept = await t.meta(0);
    t.later(MONTHS);
    for (let i = 0; i < 2; i++) {
      await t.roundX();
      await t.roundY();
    }
    expect(await t.meta(0)).toEqual(kept);
    expect(t.x.lists()).toContain(HOME);
    expect(t.y.in(HOME)).toEqual(['hotel', 'trip']);
  });

  it('the time of the deletion cannot be stored: it waits, and goes out with the next round', async () => {
    const t = await devices();
    await t.delete(t.x);
    vi.spyOn(t.x.bg.store, 'markDeletedAt').mockRejectedValueOnce(new Error('blocked'));
    await t.roundX();
    expect((await t.meta(0)).deletedAt).toBeUndefined();
    expect(t.x.lists()).not.toContain(HOME);
    await t.roundX();
    expect((await t.meta(0)).deletedAt).toBeDefined();
  });
});
