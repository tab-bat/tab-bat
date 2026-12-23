/**
 * A list restored from a backup, or imported, after it was deleted: it stays, reaches the
 * other devices, and holds what was restored and nothing twice, whatever was deleted or
 * synced in between. On several devices with the real background.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { BackupData } from '../backup';
import { clockFor } from '../lists/replica';
import { generateKey } from '../sync/format';
import { keyStore } from '../sync/keystore';
import { listId, placeId } from '../tree/test-tree';
import { ROOT_ID, type ListId, type TabNode, type WindowNode } from '../tree/types';
import { countedPlace } from './test-background';
import { crashable, only, syncAll, type Crashable } from './test-crash';

const HOME = listId('home');
const info = (id: ListId, name: string) => ({ id, name, archiveSize: 50, updatedAt: 1 });
const SAVED_AT = 1_700_000_000_000;

beforeEach(() => {
  fakeBrowser.reset();
  vi.restoreAllMocks();
});

async function load(device: Crashable, id: ListId = HOME) {
  await device.as(async () => {
    await device.bg.lists.chooseStatus(id, 'active');
    await device.bg.commit.inQueueAsync(() => device.bg.lists.applyListStatus());
  });
}

const deleteList = (device: Crashable, id: ListId = HOME) =>
  device.as(() => device.bg.commit.inQueueAsync(() => device.bg.lists.deleteList(id)));

/** As "Add backup" and an import with "keep" do it. */
const restore = (device: Crashable, data: BackupData, target: ListId | 'keep' = 'keep') =>
  device.as(async () => {
    const done = await device.bg.commit.inQueueAsync(() =>
      device.bg.actions.addFromBackup(() => structuredClone(data), target),
    );
    expect(done).toBe(true);
    await device.bg.settle();
  });

/** A list's windows in order, each with its time and its tabs in order; ids left out. */
const shape = (device: Crashable, id: ListId = HOME) =>
  device
    .tree()
    .childrenOf(ROOT_ID)
    .filter((node): node is WindowNode => node.type === 'window' && node.listId === id)
    .map((window) => [
      window.name,
      window.createdAt,
      device
        .tree()
        .childrenOf(window.id)
        .map((tab) => (tab as TabNode).title),
    ]);

const BOTH = [
  ['first', SAVED_AT, ['one', 'two']],
  ['second', SAVED_AT, ['three']],
];

/** Devices with "home" loaded on all of them, synced, and a backup of it. */
async function devices(names: string[], { secret = false, places: count = 1 } = {}) {
  const places = Array.from({ length: count }, (_, i) => ({
    ...countedPlace(),
    ...(i > 0 ? { id: placeId(`place-${i}`) } : {}),
  }));
  const all: Crashable[] = [];
  const { key } = await generateKey();
  // The import opens what is sealed in a backup with the keys of the browser's own store.
  if (secret) await keyStore().saveListKey(HOME, key);
  for (const name of names) {
    const own = info(listId(`own-${name}`), name);
    const home = { ...info(HOME, 'Home'), ...(secret ? { private: true } : {}) };
    const device = await crashable(name, name === names[0] ? [own, home] : [own], places);
    if (secret) await keyStore(device.kept.name).saveListKey(HOME, key);
    all.push(device);
  }
  const [a, ...others] = all as [Crashable, ...Crashable[]];
  await a.addWindow('first', HOME, ['one', 'two']);
  await a.addWindow('second', HOME, ['three']);
  await a.edit((tree) => {
    for (const id of ['first', 'second']) tree.update<WindowNode>(id, { createdAt: SAVED_AT });
  });
  await syncAll(...all);
  for (const other of others) await load(other);
  await syncAll(...all);
  for (const device of all) expect(shape(device)).toEqual(BOTH);
  const backup = await a.as(async () => structuredClone(await a.bg.lists.backupData()));
  return { all, places, backup };
}

function expectQuiet(...all: Crashable[]) {
  for (const device of all) expect(device.errors).toEqual([]);
}

describe('a list restored after its deletion', () => {
  it('stays when the deletion went out before, and arrives on the other device', async () => {
    const { all, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await deleteList(a);
    await syncAll(a, b);
    expect(b.lists()).not.toContain(HOME);

    await restore(a, backup);
    await syncAll(a, b);
    expect(shape(a)).toEqual(BOTH);
    expect(b.lists()).toContain(HOME);
    await load(b);
    await syncAll(a, b);
    for (const device of [a, b]) expect(shape(device)).toEqual(BOTH);
    expectQuiet(a, b);
  });

  it('stays when the deletion had not gone out yet', async () => {
    const { all, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await deleteList(a);
    await restore(a, backup);
    await syncAll(a, b);
    for (const device of [a, b]) expect(shape(device)).toEqual(BOTH);
    expectQuiet(a, b);
  });

  it('restored on the device that only followed the deletion, and named anew at once', async () => {
    const { all, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await deleteList(a);
    await syncAll(a, b);
    await restore(b, backup);
    await b.as(() => b.bg.lists.applyEdit({ kind: 'rename', listId: HOME, name: 'Again' }));
    await syncAll(a, b);
    await load(a);
    await syncAll(a, b);
    for (const device of [a, b]) {
      expect(shape(device)).toEqual(BOTH);
      expect(device.bg.lists.listName(HOME)).toBe('Again');
    }
  });

  it('a device that was away takes it over whole, without the entries of before', async () => {
    const { all, backup } = await devices(['a', 'b', 'c']);
    const [a, b, c] = all as [Crashable, Crashable, Crashable];
    await deleteList(a);
    await syncAll(a, b);
    await restore(a, backup);
    await syncAll(a, b);
    await syncAll(c, a, b);
    for (const device of [a, c]) expect(shape(device)).toEqual(BOTH);
    expectQuiet(a, b, c);
  });

  it('what a device that was away changed meanwhile is not lost', async () => {
    const { all, backup } = await devices(['a', 'c']);
    const [a, c] = all as [Crashable, Crashable];
    await deleteList(a);
    await syncAll(a);
    // Changed after the deletion, and out before the restore.
    await c.edit((tree) => void tree.update<TabNode>('three', { title: 'changed on c' }));
    await c.round();
    await restore(a, backup);
    await syncAll(a, c);
    for (const device of [a, c]) {
      expect((device.tree().get('three') as TabNode).title).toBe('changed on c');
      // Its window stays whole, beside the restored one.
      expect(shape(device)).toEqual([...BOTH, ['second', SAVED_AT, ['changed on c']]]);
    }
  });

  it('imported twice, it is there once', async () => {
    const { all, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await deleteList(a);
    await syncAll(a, b);
    await restore(a, backup);
    await restore(a, backup);
    await syncAll(a, b);
    await restore(a, backup);
    await syncAll(a, b);
    expect(shape(a)).toEqual(BOTH);
  });

  it('deleted again later on the other device, it goes; restored again, it is back', async () => {
    const { all, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await deleteList(a);
    await syncAll(a, b);
    await restore(b, backup);
    await syncAll(b, a);
    await load(a);
    await syncAll(a, b);
    const later = await b.as(async () => structuredClone(await b.bg.lists.backupData()));
    await deleteList(a);
    // Used on B a moment ago: asked there, as for any deletion, and then deleted there too.
    await syncAll(a, b);
    expect(b.lists()).toContain(HOME);
    await deleteList(b);
    await syncAll(b, a);
    for (const device of [a, b]) expect(device.lists()).not.toContain(HOME);
    // A backup of B made before that deletion: the copies the first restore made.
    await restore(a, later);
    await syncAll(a, b);
    expect(shape(a)).toEqual(BOTH);
  });

  it('wins over a deletion by a device whose clock is ahead', async () => {
    const { all, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 60_000);
    await deleteList(b);
    await b.round();
    clock.mockReturnValue(now + 1000);
    await deleteList(a);
    await a.round();
    await restore(a, backup);
    await syncAll(a, b);
    expect(shape(a)).toEqual(BOTH);
    // What is added on the other device before that time comes stays.
    await load(b);
    await syncAll(b, a);
    await b.addWindow('added', HOME, ['later']);
    await syncAll(b, a);
    for (const device of [a, b])
      expect(device.in(HOME)).toEqual(expect.arrayContaining(['added', 'later']));
    await b.edit((tree) => tree.remove('added'));
    await deleteList(b);
    await syncAll(b);
    // And is deleted again by a clock behind the time it got.
    await deleteList(a);
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.lists()).not.toContain(HOME);
  });

  it('deleted by a device whose clock is far ahead: that clock does not reach the restored list', async () => {
    const { all, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 20 * 60 * 60 * 1000);
    await deleteList(b);
    await b.round();
    clock.mockRestore();
    // Used on A a moment ago (asked there): deleted there too.
    await deleteList(a);
    await syncAll(a);
    await restore(a, backup);
    await syncAll(a, b);
    expect(shape(a)).toEqual(BOTH);
    const record = (await a.bg.lists.loadRecord(HOME))!;
    expect(record.restored).toBeDefined();
    expect(Number(clockFor(record).tick().split(':')[0])).toBeLessThan(Date.now() + 60_000);
  });

  it('a private list too, its key here', async () => {
    const { all, backup } = await devices(['a', 'b'], { secret: true });
    const [a, b] = all as [Crashable, Crashable];
    await deleteList(a);
    await syncAll(a, b);
    await restore(a, backup);
    await syncAll(a, b);
    expect(shape(a)).toEqual(BOTH);
    expect(a.bg.lists.keptPrivate(HOME)).toBe(true);
    await load(b);
    await syncAll(a, b);
    expect(shape(b)).toEqual(BOTH);
  });

  it('the storage location fails as it is noted: the list waits, the next round brings it', async () => {
    const { all, places, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await deleteList(a);
    await syncAll(a, b);
    await restore(a, backup);
    vi.spyOn(places[0]!.log, 'lastSeq').mockRejectedValueOnce(new Error('503'));
    await a.round();
    expect(shape(a)).toEqual(BOTH);
    await syncAll(a, b);
    expect(shape(a)).toEqual(BOTH);
  });

  it('the list’s files not read at the round after the restore: its entries of before do not come back', async () => {
    const { all, places, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await deleteList(a);
    await syncAll(a, b);
    await restore(a, backup);
    const log = places[0]!.log;
    const read = log.read.bind(log);
    const failing = vi
      .spyOn(log, 'read')
      .mockImplementation((list, cursor) =>
        list === HOME ? Promise.reject(new Error('503')) : read(list, cursor),
      );
    const snapshots = log.readSnapshots.bind(log);
    const noSnapshots = vi
      .spyOn(log, 'readSnapshots')
      .mockImplementation((list, ...rest) =>
        list === HOME ? Promise.reject(new Error('503')) : snapshots(list, ...rest),
      );
    await a.round();
    // Nothing of before read: only what the restore made here.
    expect((await a.bg.lists.loadRecord(HOME))!.state.has('first')).toBe(false);
    failing.mockRestore();
    noSnapshots.mockRestore();
    await syncAll(a, b);
    await load(b);
    await syncAll(a, b);
    for (const device of [a, b]) expect(shape(device)).toEqual(BOTH);
  });

  it('a crash right after the restore does not bring the entries of before beside it', async () => {
    const { all, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await deleteList(a);
    await syncAll(a, b);
    await restore(a, backup);
    const before = await a.disk();
    await a.round();
    await a.crash(only(before, 'records'));
    await syncAll(a, b);
    expect(shape(a)).toEqual(BOTH);
  });
});

describe('what was not affected', () => {
  it('entries deleted in a list that stayed: restored, they stay and arrive once', async () => {
    const { all, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await a.edit((tree) => {
      tree.remove('first');
      tree.remove('second');
    });
    await syncAll(a, b);
    expect(shape(b)).toEqual([]);
    await restore(a, backup);
    await syncAll(a, b);
    for (const device of [a, b]) expect(shape(device)).toEqual(BOTH);
  });

  it('a deletion undone after it went out', async () => {
    const { all } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await a.as(() => a.bg.fromView({ type: 'delete', nodeId: 'first' }));
    await syncAll(a, b);
    expect(shape(b)).toEqual([BOTH[1]]);
    await a.as(() => a.bg.fromView({ type: 'undo' }));
    await syncAll(a, b);
    for (const device of [a, b]) expect(shape(device)).toEqual(BOTH);
  });

  it('a list never deleted keeps its name and its entries when it is imported', async () => {
    const { all, backup } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await b.as(() => b.bg.lists.applyEdit({ kind: 'rename', listId: HOME, name: 'Newer' }));
    await b.addWindow('third', HOME, ['four']);
    await syncAll(b, a);
    await restore(a, backup);
    await syncAll(a, b);
    for (const device of [a, b]) {
      expect(device.bg.lists.listName(HOME)).toBe('Newer');
      expect(device.in(HOME)).toEqual(['first', 'four', 'one', 'second', 'third', 'three', 'two']);
    }
  });

  it('kept for all devices after a deletion: with the entries it had', async () => {
    const { all } = await devices(['a', 'b']);
    const [a, b] = all as [Crashable, Crashable];
    await b.addWindow('third', HOME, ['four']);
    await syncAll(b, a);
    await deleteList(a);
    await syncAll(a, b);
    await b.as(() => b.bg.lists.handleMessage({ type: 'lists-keep-deleted', listId: HOME }));
    await syncAll(b, a);
    await load(a);
    await syncAll(a, b);
    for (const device of [a, b]) {
      expect(device.in(HOME)).toEqual(['first', 'four', 'one', 'second', 'third', 'three', 'two']);
    }
  });

  it('not loaded here and renamed after its deletion: it comes back with the entries it had', async () => {
    const { all, places } = await devices(['a']);
    const [a] = all as [Crashable];
    const b = await crashable('b', [info(listId('own-b'), 'b')], places);
    await syncAll(b, a);
    expect(b.bg.lists.statusOf(HOME)).toBe('unloaded');
    await deleteList(a);
    await syncAll(a);
    await b.as(() => b.bg.lists.applyEdit({ kind: 'rename', listId: HOME, name: 'Mine' }));
    await syncAll(b, a);
    await load(b);
    await syncAll(b, a);
    expect(b.in(HOME)).toEqual(['first', 'one', 'second', 'three', 'two']);
  });
});

describe('what another device added while it was away', () => {
  /** C adds a window offline; its round seals it but the place does not get it yet. */
  async function addedAway(names: string[], options: { secret?: boolean; places?: number } = {}) {
    const set = await devices(names, options);
    const c = set.all.at(-1)!;
    await c.addWindow('away', HOME, ['mine']);
    const refused = set.places.map((place) =>
      vi.spyOn(place.store, 'put').mockRejectedValue(new Error('offline')),
    );
    await c.round();
    // Sealed into its record, with the time of then: it goes out when C is back.
    expect((await c.bg.lists.loadRecord(HOME))!.packs.length).toBeGreaterThan(0);
    for (const spy of refused) spy.mockRestore();
    return { ...set, c };
  }

  /** A deletes the list and restores it; C comes back before the restore, or after it. */
  async function deleteRestoreReturn(
    a: Crashable,
    others: Crashable[],
    c: Crashable,
    backup: BackupData,
    back: 'before' | 'after' = 'before',
  ) {
    await deleteList(a);
    await syncAll(a, ...others);
    if (back === 'before') await c.round();
    await restore(a, backup);
    await syncAll(a, ...others);
    await syncAll(c, a, ...others);
    for (const device of [a, c]) {
      expect(device.in(HOME)).toEqual(expect.arrayContaining(['away', 'mine']));
      expect(shape(device)).toEqual(expect.arrayContaining(BOTH));
      expect(shape(device)).toHaveLength(3);
    }
  }

  it('stays when C comes back before the restore, or after it', async () => {
    for (const back of ['before', 'after'] as const) {
      const { all, c, backup } = await addedAway(['a', 'c']);
      await deleteRestoreReturn(all[0]!, [], c, backup, back);
    }
  });

  it('stays when C was asked about the deletion meanwhile', async () => {
    const { all, c, backup } = await addedAway(['a', 'c']);
    const a = all[0]!;
    await deleteList(a);
    await syncAll(a);
    await c.round();
    expect(c.lists()).toContain(HOME);
    await restore(a, backup);
    await syncAll(a, c);
    for (const device of [a, c])
      expect(device.in(HOME)).toEqual(expect.arrayContaining(['away', 'mine']));
    expect(shape(a)).toHaveLength(3);
  });

  it('stays when B kept the list for all devices', async () => {
    const { all, c, backup } = await addedAway(['a', 'b', 'c']);
    const [a, b] = all as [Crashable, Crashable];
    await b.edit((tree) => void tree.update<TabNode>('one', { title: 'used on b' }));
    await deleteList(a);
    await syncAll(a, b);
    await b.as(() => b.bg.lists.handleMessage({ type: 'lists-keep-deleted', listId: HOME }));
    await syncAll(b, a);
    await deleteRestoreReturn(a, [b], c, backup);
  });

  it('stays with two storage locations', async () => {
    const { all, c, backup } = await addedAway(['a', 'c'], { places: 2 });
    await deleteRestoreReturn(all[0]!, [], c, backup);
  });

  it('stays in a private list', async () => {
    const { all, c, backup } = await addedAway(['a', 'c'], { secret: true });
    await deleteRestoreReturn(all[0]!, [], c, backup);
  });

  it('changed or added to while away after the deletion, arriving after the restore: its window is back, with its name', async () => {
    for (const change of ['rename', 'add'] as const) {
      const { all, backup } = await devices(['a', 'c']);
      const [a, c] = all as [Crashable, Crashable];
      await deleteList(a);
      await syncAll(a);
      await c.edit((tree) => {
        if (change === 'rename') tree.update<TabNode>('three', { title: 'changed on c' });
        else c.putTab(tree, 'addedOnC', 'second');
      });
      await restore(a, backup);
      await syncAll(a);
      await syncAll(c, a);
      const kept = change === 'rename' ? ['changed on c'] : ['addedOnC'];
      // ("three" is among the restored copies: the old one stays deleted.)
      for (const device of [a, c]) {
        expect(shape(device)).toEqual(
          expect.arrayContaining([...BOTH, ['second', SAVED_AT, kept]]),
        );
        expect(shape(device)).toHaveLength(3);
      }
    }
  });
});

describe('a restore undone', () => {
  const send = async (device: Crashable, message: unknown) => {
    await device.as(() => device.bg.fromView(message as never));
    await device.as(() => device.bg.settle());
  };
  const AWAY = ['away', 0, ['mine']];
  const windows = (device: Crashable) =>
    shape(device).map((window) => (window[0] === 'away' ? AWAY : window));

  /** A deletes the list; C, which has a window of its own in it, is asked and still has it. */
  async function asked() {
    const { all, places, backup } = await devices(['a', 'c']);
    const [a, c] = all as [Crashable, Crashable];
    await c.addWindow('away', HOME, ['mine']);
    const refused = places.map((place) =>
      vi.spyOn(place.store, 'put').mockRejectedValue(new Error('offline')),
    );
    await c.round();
    for (const spy of refused) spy.mockRestore();
    await deleteList(a);
    await syncAll(a);
    await c.round();
    expect(shape(c)).toHaveLength(3);
    return { a, c, backup };
  }
  const restoreByView = (device: Crashable, data: BackupData) =>
    send(device, { type: 'import', data: structuredClone(data), target: 'keep' });
  const everywhere = async (a: Crashable, c: Crashable) => {
    await syncAll(a, c);
    await syncAll(c, a);
    for (const device of [a, c]) {
      expect(windows(device)).toHaveLength(3);
      expect(windows(device)).toEqual(expect.arrayContaining([...BOTH, AWAY]));
    }
    expectQuiet(a, c);
  };

  it('before the round: the other device keeps the windows it had; redone and undone again too', async () => {
    const { a, c, backup } = await asked();
    await restoreByView(a, backup);
    await send(a, { type: 'undo' });
    expect(shape(a)).toEqual([]);
    await everywhere(a, c);
    expect(c.in(HOME)).toContain('first');
    await send(a, { type: 'redo' });
    await everywhere(a, c);
    expect(c.in(HOME)).not.toContain('first');
    await send(a, { type: 'undo' });
    await everywhere(a, c);
    expect(c.in(HOME)).toContain('first');
  });

  it('after the round: the windows of before are back; redone and undone again too', async () => {
    const { a, c, backup } = await asked();
    await restoreByView(a, backup);
    await everywhere(a, c);
    expect(c.in(HOME)).not.toContain('first');
    for (const [type, before] of [
      ['undo', true],
      ['redo', false],
      ['undo', true],
    ] as const) {
      await send(a, { type });
      await everywhere(a, c);
      expect(c.in(HOME).includes('first')).toBe(before);
    }
  });

  it('the copies deleted on purpose: the entries of before stay gone', async () => {
    for (const round of [false, true]) {
      const { a, c, backup } = await asked();
      await restoreByView(a, backup);
      if (round) await everywhere(a, c);
      for (const window of a.tree().childrenOf(ROOT_ID)) {
        if ((window as WindowNode).listId !== HOME || window.id === 'away') continue;
        await send(a, { type: 'delete', nodeId: window.id });
      }
      await syncAll(a, c);
      await syncAll(c, a);
      for (const device of [a, c]) expect(windows(device)).toEqual([AWAY]);
    }
  });

  it('an import that fails after it made the list takes nothing from the other device', async () => {
    const { a, c, backup } = await asked();
    const surplus = vi.spyOn(a.bg.state.sync, 'keepArchiveSurplus').mockImplementationOnce(() => {
      throw new Error('broken');
    });
    await restoreByView(a, backup);
    expect(surplus).toHaveBeenCalled();
    await syncAll(a, c);
    await syncAll(c, a);
    expect(c.in(HOME)).toEqual(expect.arrayContaining(['first', 'second', 'away']));
  });

  it('a restart in between forgets neither the undo nor the copies', async () => {
    const { a, c, backup } = await asked();
    await restoreByView(a, backup);
    await a.crash();
    await everywhere(a, c);
    expect(c.in(HOME)).not.toContain('first');
  });
});
