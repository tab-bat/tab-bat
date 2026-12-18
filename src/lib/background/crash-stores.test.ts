/**
 * A crash of the computer: the tree's database, the lists' sync records and `storage.local`
 * each go back to a moment of their own. Nothing that had gone out is lost, nothing is
 * deleted elsewhere because it is missing here, and no entry changes its list; and what is no
 * crash is not taken for one.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { ListRecord } from '../lists/replica';
import type { ListStatus } from '../settings';
import { generateKey } from '../sync/format';
import { keyStore } from '../sync/keystore';
import { listId, placeId } from '../tree/test-tree';
import { MAIN_LIST, type ListId, type TabNode, type WindowNode } from '../tree/types';
import { ListsController } from './lists-controller';
import { countedPlace, expectNoSink } from './test-background';
import { crashable, only, syncAll, type Crashable, type Disk } from './test-crash';

const HOME = listId('home');
const SECRET = listId('secret');
const OTHER = listId('other');
const B_OWN = listId('b-own');
const home = { id: HOME, name: 'Home', archiveSize: 50, updatedAt: 1 };
const secret = { id: SECRET, name: 'Secret', archiveSize: 50, updatedAt: 1, private: true };
const own = { id: B_OWN, name: 'Own', archiveSize: 50, updatedAt: 1 };
const other = { id: OTHER, name: 'Other', archiveSize: 50, updatedAt: 1 };

beforeEach(() => fakeBrowser.reset());

/** Loads a list on a device, as its settings page does. */
async function load(device: Crashable, id: ListId, status: ListStatus = 'active') {
  await device.as(async () => {
    await device.bg.lists.chooseStatus(id, status);
    await device.bg.commit.inQueueAsync(() => device.bg.lists.applyListStatus());
  });
}

/** Two devices with the list "home" loaded on both, in the storage locations given. */
async function pair(places = [countedPlace()]) {
  const a = await crashable('a', [home], places);
  const b = await crashable('b', [own], places);
  await a.addWindow('first', HOME, ['one', 'two']);
  await syncAll(a, b);
  await load(b, HOME);
  await syncAll(a, b);
  expect(b.in(HOME)).toEqual(['first', 'one', 'two']);
  return { a, b, places };
}

/** A private list with its key on the devices, loaded. */
async function withSecret(a: Crashable, b?: Crashable) {
  const { key } = await generateKey();
  for (const device of b ? [a, b] : [a]) {
    await keyStore(device.kept.name).saveListKey(SECRET, key);
  }
  await a.as(() => a.bg.lists.editLists((now) => [...now, secret]));
  if (!b) return;
  await syncAll(a, b);
  await load(b, SECRET);
  await syncAll(a, b);
}

const withOther = (a: Crashable) => a.as(() => a.bg.lists.editLists((now) => [...now, other]));
const deleteList = (a: Crashable, id: ListId) =>
  a.as(() => a.bg.commit.inQueueAsync(() => a.bg.lists.deleteList(id)));

const kinds = (device: Crashable) => device.bg.logged.map((entry) => entry.kind);
const title = (device: Crashable, id: string) =>
  (device.tree().get(id) as TabNode | undefined)?.title;
const rename = (device: Crashable, id: string, to: string) =>
  device.edit((tree) => void tree.update<TabNode>(id, { title: to }));
/** The user moves a window into another list. */
const moveTo = (device: Crashable, id: string, list: ListId) =>
  device.edit((tree) => {
    device.bg.commit.allowCrossing('user-move');
    tree.update<WindowNode>(id, { listId: list });
  });

describe('the tree gone back to before the sync record', () => {
  it('brings its entries back and sends none as deleted', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await a.addWindow('second', HOME, ['three']);
    await syncAll(a, b);
    await a.crash(only(before, 'tree'));
    // At the start already, before any storage location is read.
    expect(a.in(HOME)).toEqual(['first', 'one', 'second', 'three', 'two']);
    await syncAll(a, b);
    expect(b.in(HOME)).toEqual(['first', 'one', 'second', 'three', 'two']);
    expect(a.content()).toEqual({ home: { first: ['one', 'two'], second: ['three'] } });
    expect(a.errors).toEqual([]);
  });

  it('takes over changes, places and deletions of other devices again', async () => {
    const { a, b } = await pair();
    await a.addWindow('second', HOME, ['three', 'four']);
    await syncAll(a, b);
    const before = await a.disk();
    await rename(b, 'one', 'renamed on B');
    await b.edit((tree) => {
      tree.remove('two');
      tree.move('three', 'first');
    });
    await rename(a, 'four', 'renamed on A');
    await syncAll(a, b);
    await a.crash(only(before, 'tree'));
    expect(a.content()).toEqual({ home: { first: ['one', 'three'], second: ['four'] } });
    await syncAll(a, b);
    for (const device of [a, b]) {
      expect(device.in(HOME)).toEqual(['first', 'four', 'one', 'second', 'three']);
      expect(title(device, 'one')).toBe('renamed on B');
      expect(title(device, 'four')).toBe('renamed on A');
      expect(device.tree().require('three').parentId).toBe('first');
    }
  });

  it('may bring back what was deleted here right before, and then everywhere', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await a.edit((tree) => tree.remove('two'));
    await syncAll(a, b);
    expect(b.in(HOME)).toEqual(['first', 'one']);
    await a.crash(only(before, 'tree'));
    await syncAll(a, b);
    expect(a.in(HOME)).toEqual(['first', 'one', 'two']);
    expect(b.in(HOME)).toEqual(['first', 'one', 'two']);
  });

  it('puts an entry that had moved into another list there, a private one too', async () => {
    const { a, b } = await pair();
    await withSecret(a, b);
    await a.addWindow('diary', HOME, ['d1']);
    await syncAll(a, b);
    const before = await a.disk();
    await moveTo(a, 'diary', SECRET);
    await syncAll(a, b);
    expect(b.in(SECRET)).toEqual(['d1', 'diary']);
    await a.crash(only(before, 'tree'));
    expect(a.in(SECRET)).toEqual(['d1', 'diary']);
    expect(a.in(HOME)).toEqual(['first', 'one', 'two']);
    await syncAll(a, b);
    for (const device of [a, b]) {
      expect(device.in(SECRET)).toEqual(['d1', 'diary']);
      expect(device.in(HOME)).toEqual(['first', 'one', 'two']);
    }
    expect(a.bg.logged.map((entry) => entry.kind)).not.toContain('crossing-refused');
  });

  it('never takes an entry out of a private list into a normal one', async () => {
    const { a, b } = await pair();
    await withSecret(a, b);
    await a.addWindow('diary', SECRET, ['d1']);
    await syncAll(a, b);
    const before = await a.disk();
    await moveTo(a, 'diary', HOME);
    await syncAll(a, b);
    await a.crash(only(before, 'tree'));
    await syncAll(a, b);
    for (const device of [a, b]) {
      expect(device.in(SECRET)).toEqual(['d1', 'diary']);
      expect(device.in(HOME)).toEqual(['first', 'one', 'two']);
    }
  });

  it('that held a list not loaded: the list is whole once it is loaded', async () => {
    const { a, b } = await pair();
    await withOther(a);
    await a.addWindow('x', OTHER, ['x1']);
    await syncAll(a, b);
    await load(b, OTHER);
    await load(a, OTHER, 'unloaded');
    const before = await a.disk();
    await load(a, OTHER);
    await a.addWindow('y', OTHER, ['y1']);
    await syncAll(a, b);
    await a.crash(only(before, 'tree'));
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.in(OTHER)).toEqual(['x', 'x1', 'y', 'y1']);
  });

  it('with several storage locations, one of them away', async () => {
    const one = countedPlace();
    const two = { ...countedPlace(), id: placeId('two') };
    const { a, b } = await pair([one, two]);
    const before = await a.disk();
    await a.addWindow('second', HOME, ['three']);
    await syncAll(a, b);
    await a.crash(only(before, 'tree'));
    two.store.failing = true;
    await a.round();
    two.store.failing = false;
    await syncAll(a, b);
    for (const device of [a, b]) {
      expect(device.in(HOME)).toEqual(['first', 'one', 'second', 'three', 'two']);
    }
  });

  it('with its record not readable at the start: the next round brings them back', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await a.addWindow('second', HOME, ['three']);
    await syncAll(a, b);
    const broken = vi
      .spyOn(ListsController.prototype, 'loadRecord')
      .mockRejectedValue(new Error('blocked'));
    await a.crash(only(before, 'tree'));
    broken.mockRestore();
    expect(a.in(HOME)).toEqual(['first', 'one', 'two']);
    await syncAll(a, b);
    for (const device of [a, b]) {
      expect(device.in(HOME)).toEqual(['first', 'one', 'second', 'three', 'two']);
    }
  });

  it('without any storage location: the rest stays as it is', async () => {
    const a = await crashable('a', [home], []);
    await a.addWindow('first', HOME, ['one']);
    const before = await a.disk();
    await a.addWindow('second', HOME, ['three']);
    await a.crash(only(before, 'tree'));
    expect(a.in(HOME)).toEqual(['first', 'one']);
    expect(a.errors).toEqual([]);
  });

  describe('with windows open at that moment', () => {
    /** The browser's windows as it restored them: new ids, the same pages. */
    const restored = (device: Crashable, windows: string[][]) => {
      const { browserModel } = device.kept;
      browserModel.windows.clear();
      windows.forEach((tabs, w) => {
        browserModel.open(900 + w, false);
        tabs.forEach((tab, t) =>
          browserModel.addTab(900 + w, 9000 + w * 100 + t, `https://example.com/${tab}`),
        );
      });
    };
    const open = (device: Crashable, window: string, chromeWindowId: number, tabs: string[]) =>
      device.edit((tree) => {
        tree.update<WindowNode>(window, { chromeWindowId });
        tabs.forEach((id, i) =>
          tree.update<TabNode>(id, { chromeTabId: chromeWindowId * 10 + i, active: i === 0 }),
        );
      });

    it('a damaged sync record leaves its list to the sync; the windows are matched', async () => {
      const { a, b } = await pair();
      await withOther(a);
      await open(a, 'first', 5, ['one', 'two']);
      await syncAll(a, b);
      const before = await a.disk();
      await a.addWindow('second', HOME, ['three']);
      await a.addWindow('x', OTHER, ['x1']);
      await syncAll(a, b);
      const { records } = await a.disk();
      const [, damaged] = records.records!.find(([id]) => id === HOME)!;
      delete (damaged as Partial<ListRecord>).known;
      restored(a, [['one', 'two']]);
      await a.crash({ ...only(before, 'tree'), records });
      expect(a.errors).toEqual([]);
      expect((a.tree().require('first') as WindowNode).chromeWindowId).toBe(900);
      expect((a.tree().require('two') as TabNode).chromeTabId).toBe(9001);
      expect(a.in(HOME)).toEqual(['first', 'one', 'two']);
      expect(a.in(OTHER)).toEqual(['x', 'x1']);
      expect(a.bg.logged).toContainEqual({
        kind: 'crash-record-unread',
        data: { list: HOME, message: 'TypeError' },
      });
    });

    it('each is one window of the tree, with its tabs once', async () => {
      const { a, b } = await pair();
      await open(a, 'first', 5, ['one', 'two']);
      const before = await a.disk();
      await a.edit((tree) => {
        for (const id of ['three', 'four', 'five']) a.putTab(tree, id, 'first');
      });
      await open(a, 'first', 5, ['one', 'two', 'three', 'four', 'five']);
      await a.addWindow('second', HOME, ['six', 'seven']);
      await open(a, 'second', 6, ['six', 'seven']);
      await a.addWindow('single', HOME, ['eight']);
      await open(a, 'single', 7, ['eight']);
      await syncAll(a, b);
      restored(a, [['one', 'two', 'three', 'four', 'five'], ['six', 'seven'], ['eight']]);
      await a.crash(only(before, 'tree'));
      await syncAll(a, b);
      const all = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
      expect(a.content()).toEqual({
        home: {
          first: ['five', 'four', 'one', 'three', 'two'],
          second: ['seven', 'six'],
          single: ['eight'],
        },
      });
      for (const id of all) {
        expect((a.tree().require(id) as TabNode).chromeTabId, id).not.toBeNull();
      }
      expect(b.in(HOME)).toEqual(a.in(HOME));
    });
  });
});

describe('what is no crash: a deletion goes out', () => {
  const gone = async (a: Crashable, b: Crashable) => {
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.in(HOME)).toEqual(['first', 'one']);
  };

  it('right before the browser closes', async () => {
    const { a, b } = await pair();
    await a.edit((tree) => tree.remove('two'));
    await a.restart();
    await gone(a, b);
  });

  it('right before the background stops', async () => {
    const { a, b } = await pair();
    await a.edit((tree) => tree.remove('two'));
    await a.wake();
    await gone(a, b);
  });

  it('after a save that failed', async () => {
    const { a, b } = await pair();
    await rename(b, 'one', 'new');
    await b.round();
    const save = vi.spyOn(a.bg.store, 'save').mockRejectedValueOnce(new Error('full'));
    await a.round();
    expect(save).toHaveBeenCalled();
    await a.edit((tree) => tree.remove('two'));
    await a.restart();
    await gone(a, b);
    expect(title(a, 'one')).toBe('new');
  });

  it('after the update from a version without the numbers, and nothing else changes', async () => {
    const { a, b, places } = await pair();
    const disk = await a.disk();
    disk.tree.marks = [];
    for (const [, record] of disk.records.records!) delete (record as ListRecord).agreed;
    disk.records.agreed = [];
    await a.crash(disk);
    expect(a.in(HOME)).toEqual(['first', 'one', 'two']);
    const packs = () =>
      [...places[0]!.store.files.keys()].filter((path) => path.includes('/events/'));
    const sent = packs();
    await a.round();
    expect(packs()).toEqual(sent);
    expect(a.bg.logged.map((entry) => entry.kind)).not.toContain('crash-brought-back');
    await a.edit((tree) => tree.remove('two'));
    await a.restart();
    await gone(a, b);
  });

  it('of everything in a list', async () => {
    const { a, b } = await pair();
    await a.edit((tree) => tree.remove('first'));
    await a.restart();
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.in(HOME)).toEqual([]);
    expect(b.lists()).toContain(HOME);
  });

  it('by undo', async () => {
    const { a, b } = await pair();
    await a.as(async () => {
      a.bg.commit.enqueue(() => {
        a.putTab(a.tree(), 'three', 'first');
        return { label: 'added' };
      });
      await a.bg.settle();
    });
    await syncAll(a, b);
    expect(b.in(HOME)).toContain('three');
    await a.as(() => a.bg.fromView({ type: 'undo' }));
    await a.restart();
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.in(HOME)).toEqual(['first', 'one', 'two']);
  });

  it('by an import that replaces, and by a backup put back', async () => {
    const { a, b } = await pair();
    const backup = await a.as(() => a.bg.lists.backupData());
    await a.addWindow('second', HOME, ['three']);
    await syncAll(a, b);
    expect(b.in(HOME)).toContain('second');
    await a.as(async () => {
      await a.bg.fromView({ type: 'import', data: backup, replace: true, target: 'keep' });
      await a.bg.settle();
    });
    await a.restart();
    await syncAll(a, b);
    for (const device of [a, b]) {
      expect(device.in(HOME)).not.toContain('second');
      expect(device.in(HOME)).toHaveLength(3);
    }
    // And back to the state with the second window.
    const [last] = await a.bg.store.listBackups();
    await a.as(async () => {
      await a.bg.fromView({ type: 'restore-backup', id: last!.id });
      await a.bg.settle();
    });
    await a.restart();
    await syncAll(a, b);
    expect(b.in(HOME)).toEqual(a.in(HOME));
    expect(a.bg.logged.map((entry) => entry.kind)).not.toContain('crash-brought-back');
  });

  it('with the background stopped after the tree was saved, before the sync record was', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await b.addWindow('second', HOME, ['three']);
    await b.edit((tree) => tree.remove('two'));
    await b.round();
    await a.round();
    // The record as it was before the round: it was never stored again.
    await a.crash(only(before, 'records'));
    await a.edit((tree) => {
      tree.remove('one');
      tree.remove('three');
    });
    await a.restart();
    await syncAll(a, b);
    // "three" had only just arrived in that round: the record never knew it here, so it stays.
    for (const device of [a, b]) expect(device.in(HOME)).toEqual(['first', 'second', 'three']);
  });

  it('of a list, right before the browser closes', async () => {
    const { a, b } = await pair();
    await withOther(a);
    await a.addWindow('x', OTHER, ['x1']);
    await syncAll(a, b);
    expect(b.lists()).toContain(OTHER);
    await deleteList(a, OTHER);
    await a.restart();
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.lists()).not.toContain(OTHER);
  });

  it('of a list, made with the version before and still to go out', async () => {
    const { a, b } = await pair();
    await withOther(a);
    await syncAll(a, b);
    await deleteList(a, OTHER);
    const disk = await a.disk();
    disk.tree.marks = [];
    await a.crash(disk);
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.lists()).not.toContain(OTHER);
  });
});

describe('what is no crash: a list back before its deletion is out', () => {
  /** The list "other" with a window of two tabs, loaded on both devices. */
  async function withEntries(places = [countedPlace()]) {
    const { a, b } = await pair(places);
    await withOther(a);
    await a.addWindow('x', OTHER, ['x1', 'x2']);
    await syncAll(a, b);
    await load(b, OTHER);
    await syncAll(a, b);
    return { a, b, places };
  }
  /** Deletes the list; gives what puts the backup made right before back. */
  async function deleted(a: Crashable): Promise<() => Promise<void>> {
    await deleteList(a, OTHER);
    // By its id: a browser start makes a newer one.
    const [before] = await a.bg.store.listBackups();
    return () =>
      a.as(async () => {
        await a.bg.fromView({ type: 'restore-backup', id: before!.id });
        await a.bg.settle();
      });
  }
  /** One window with its two tabs on both devices, and no crash seen. */
  async function once(a: Crashable, b: Crashable) {
    expect(a.in(OTHER)).toHaveLength(3);
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.in(OTHER)).toHaveLength(3);
    expect(kinds(a)).not.toContain('crash-brought-back');
  }

  it('from the backup made right before', async () => {
    const { a, b } = await withEntries();
    const restore = await deleted(a);
    await restore();
    await once(a, b);
  });

  it('with one of two storage locations away at the deletion', async () => {
    const two = { ...countedPlace(), id: placeId('two') };
    const { a, b } = await withEntries([countedPlace(), two]);
    two.store.failing = true;
    const restore = await deleted(a);
    await a.round();
    await restore();
    two.store.failing = false;
    await syncAll(a, b);
    expect(a.in(OTHER)).toHaveLength(3);
    expect(b.in(OTHER).length).toBeLessThanOrEqual(3);
    expect(kinds(a)).not.toContain('crash-brought-back');
  });

  it.each(['restart', 'wake'] as const)('after a %s in between', async (how) => {
    const { a, b } = await withEntries();
    const restore = await deleted(a);
    await a[how]();
    await restore();
    await once(a, b);
    await a.restart();
    await once(a, b);
  });

  it('from an older backup: a window made later does not come along', async () => {
    const { a, b, places } = await withEntries();
    const data = await a.as(() => a.bg.lists.backupData());
    await a.addWindow('late', OTHER, ['l1']);
    await syncAll(a, b);
    places[0]!.store.failing = true;
    await deleteList(a, OTHER);
    await a.round();
    await a.as(async () => {
      await a.bg.fromView({ type: 'import', data, target: 'keep' });
      await a.bg.settle();
    });
    places[0]!.store.failing = false;
    // The import adds its other list's window again, as any import does.
    expect(a.in(OTHER)).toHaveLength(3);
    await once(a, b);
  });
});

describe('in normal life the number of the tree is never the smaller one', () => {
  /** Every record's number is at most the tree's; a smaller one there counts as a crash. */
  async function expectNoneBehind(device: Crashable) {
    const { tree, records } = await device.disk();
    const marks = new Map(tree.marks as [string, unknown][]);
    const behind = (records.agreed as [ListId, number][]).filter(
      ([id, agreed]) => Number(marks.get(`agreed:${id}`) ?? 0) < agreed,
    );
    expect(behind).toEqual([]);
  }
  const say = (device: Crashable, message: Parameters<Crashable['bg']['fromView']>[0]) =>
    device.as(async () => {
      const answer = await device.bg.fromView(message);
      await device.bg.settle();
      return answer;
    });

  type Step = (a: Crashable, b: Crashable) => Promise<unknown>;
  const steps: Record<string, Step[]> = {
    'a list unloaded, changed elsewhere and loaded again': [
      (a) => load(a, SECRET, 'unloaded'),
      (_a, b) => rename(b, 's1', 'changed on B'),
      (a) => load(a, SECRET),
    ],
    'a list read only and loaded again': [
      (a) => load(a, SECRET, 'passive'),
      (a) => load(a, SECRET),
    ],
    'a list made public and private again': [
      (a) => a.as(() => a.bg.lists.makePrivate(SECRET, false)),
      (a) => a.as(() => a.bg.lists.makePrivate(SECRET, true)),
    ],
    'a list made private': [(a) => a.as(() => a.bg.lists.makePrivate(HOME, true))],
    'a private list left and joined again': [
      async (a) => {
        const key = await keyStore(a.kept.name).loadListKey(SECRET);
        await a.as(() => a.bg.lists.leaveList(SECRET));
        await a.round();
        await keyStore(a.kept.name).saveListKey(SECRET, key!);
      },
      (a) => load(a, SECRET),
    ],
    'a list deleted on the other device': [(_a, b) => deleteList(b, SECRET)],
    'a list deleted here': [(a) => deleteList(a, SECRET)],
    'a storage location removed and added again': [
      (a) => a.as(() => a.bg.listSync!.forgetPlaces([countedPlace().id])),
    ],
    'a backup put back': [
      (a) => a.as(() => a.bg.commit.backup()),
      async (a) => say(a, { type: 'restore-backup', id: (await a.bg.store.listBackups())[0]!.id }),
    ],
    'a backup imported, its lists kept and into one list': [
      async (a) =>
        say(a, { type: 'import', data: await a.as(() => a.bg.lists.backupData()), target: 'keep' }),
      async (a) =>
        say(a, { type: 'import', data: await a.as(() => a.bg.lists.backupData()), target: HOME }),
    ],
    'the browser closed and the background stopped': [(a) => a.restart(), (a) => a.wake()],
  };

  it.each(Object.entries(steps))('%s', async (_name, run) => {
    const { a, b } = await pair();
    await withSecret(a, b);
    await a.addWindow('diary', SECRET, ['s1', 's2']);
    await syncAll(a, b);
    for (const step of run) {
      await step(a, b);
      for (const device of [a, b]) await expectNoneBehind(device);
      const there = a.content();
      await a.restart();
      expect(a.content()).toEqual(there);
      await syncAll(a, b);
      for (const device of [a, b]) {
        await expectNoneBehind(device);
        expect(kinds(device)).not.toContain('crash-brought-back');
        expect(device.errors).toEqual([]);
      }
    }
    // Nothing twice on one device that the other has once.
    const tabs = (device: Crashable) =>
      [...device.tree().all()].filter((node) => node.type === 'tab').length;
    expect(tabs(b)).toBeLessThanOrEqual(tabs(a));
  });
});

it('a sync record is written only once the tree with its number is', async () => {
  const { a, b } = await pair();
  await b.addWindow('second', HOME, ['three']);
  await b.round();
  const numbers = async () => {
    const { tree, records } = await a.disk();
    return {
      tree: tree.marks!.find(([key]) => key === `agreed:${HOME}`)![1] as number,
      record: records.agreed!.find(([key]) => key === HOME)![1] as number,
    };
  };
  const { save } = a.bg.store;
  const start = await numbers();
  const seen: { tree: number; record: number }[] = [];
  vi.spyOn(a.bg.store, 'save').mockImplementation(async (changes, agreed) => {
    if (!agreed) return save.call(a.bg.store, changes);
    // Slow to reach the disk: nothing of the record may be there before.
    await new Promise((resolve) => setTimeout(resolve, 20));
    seen.push(await numbers());
    await save.call(a.bg.store, changes, agreed);
    seen.push(await numbers());
  });
  await a.round();
  expect(seen[0]).toEqual(start);
  expect(seen[1]).toEqual({ tree: start.tree + 1, record: start.record });
  const end = await numbers();
  expect(end.record).toBe(end.tree);
});

describe('the sync record gone back to before the tree', () => {
  it('stamps nothing anew: a later change from elsewhere still wins', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await rename(a, 'one', 'from A');
    await a.addWindow('second', HOME, ['three']);
    await syncAll(a, b);
    await a.crash(only(before, 'records'));
    // Changed on B before the next round of A, and out only after it.
    await rename(b, 'one', 'from B');
    await a.round();
    await syncAll(b, a);
    for (const device of [a, b]) {
      expect(title(device, 'one')).toBe('from B');
      expect(device.in(HOME)).toEqual(['first', 'one', 'second', 'three', 'two']);
    }
  });

  it('sends nothing at all when nothing changed', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await rename(a, 'one', 'from A');
    await rename(b, 'two', 'from B');
    await a.addWindow('second', HOME, ['three']);
    await syncAll(a, b);
    await a.crash(only(before, 'records'));
    await a.round();
    const stamps = async () => {
      const { state } = (await a.bg.lists.loadRecord(HOME))!;
      return [...state.values()].map((node) => node.changed).sort();
    };
    const b1 = [...(await b.bg.lists.loadRecord(HOME))!.state.values()].map((n) => n.changed);
    expect(await stamps()).toEqual(b1.sort());
  });

  it('keeps what was deleted deleted', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await a.edit((tree) => tree.remove('two'));
    await syncAll(a, b);
    await a.crash(only(before, 'records'));
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.in(HOME)).toEqual(['first', 'one']);
  });
});

describe('the settings gone back to before a list', () => {
  it('keep its entries in it, never in another list', async () => {
    const a = await crashable('a', [home], []);
    const before = await a.disk();
    await withSecret(a);
    await a.addWindow('hidden', SECRET, ['h1']);
    await a.crash(only(before, 'settings'));
    await a.edit((tree) => void tree.update<WindowNode>('hidden', { name: 'changed' }));
    expect(a.in(HOME)).toEqual([]);
    expect(a.in(SECRET)).toEqual(['h1', 'hidden']);
    expect(a.bg.lists.lists).toEqual([home, secret]);
    expect(a.kept.lists).toEqual([home, secret]);
  });

  it('reported without a private list that has entries here: they stay in it', async () => {
    const { a, b } = await pair();
    await withSecret(a);
    await a.addWindow('hidden', SECRET, ['h1-very-secret']);
    await syncAll(a, b);
    // An older settings page or another tool writes the lists without it. The value differs
    // from every one written before, which would count as old and change nothing.
    const reported = a.kept.lists
      .filter((list) => list.id !== SECRET)
      .map((list) => ({ ...list, updatedAt: (list.updatedAt ?? 0) + 1 }));
    a.kept.lists = reported;
    await a.as(async () => a.bg.lists.listsChanged(reported));
    await a.addWindow('more', HOME, ['m1']);
    await syncAll(a, b);
    expect(a.in(SECRET)).toEqual(['h1-very-secret', 'hidden']);
    for (const device of [a, b]) {
      expect(device.in(HOME)).toEqual(['first', 'm1', 'more', 'one', 'two']);
    }
    expect(a.lists()).toContain(SECRET);
    expect(a.kept.lists.map((list) => list.id)).toContain(SECRET);
    expect(b.lists()).not.toContain(SECRET);
    expect(b.content()).not.toHaveProperty(String(SECRET));
    expect(kinds(a)).toContain('lists-kept');
    await a.as(() =>
      expectNoSink(a.bg, 'very-secret', { keptIn: SECRET, ids: { nodes: ['hidden'] } }),
    );
  });

  it('reported without a list not loaded here, its entries parked: it stays with them', async () => {
    const a = await crashable('a', [home], []);
    await withOther(a);
    await a.addWindow('plan', OTHER, ['p1']);
    await load(a, OTHER, 'unloaded');
    expect(a.in(OTHER)).toEqual([]);
    expect(a.bg.lists.parked.get(OTHER)?.top).toHaveLength(1);
    const reported = a.kept.lists
      .filter((list) => list.id !== OTHER)
      .map((list) => ({ ...list, updatedAt: (list.updatedAt ?? 0) + 1 }));
    a.kept.lists = reported;
    await a.as(async () => {
      a.bg.lists.listsChanged(reported);
      await a.bg.settle();
    });
    expect(a.lists()).toContain(OTHER);
    expect(a.kept.lists.map((list) => list.id)).toContain(OTHER);
    await load(a, OTHER);
    expect(a.in(OTHER)).toEqual(['p1', 'plan']);
  });

  it('delete it on no device', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await withOther(a);
    await a.addWindow('new', OTHER, ['n1']);
    await syncAll(a, b);
    expect(b.lists()).toContain(OTHER);
    await a.crash(only(before, 'settings'));
    await syncAll(a, b);
    expect(b.lists()).toContain(OTHER);
    expect(a.lists()).toContain(OTHER);
    expect(a.in(OTHER)).toEqual(['n1', 'new']);
  });

  it('delete it on no device, the copy beside the tree gone back too', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await withOther(a);
    await a.addWindow('new', OTHER, ['n1']);
    await syncAll(a, b);
    await load(b, OTHER);
    await syncAll(a, b);
    await a.crash(only(before, 'settings', 'tree'));
    await syncAll(a, b);
    expect(b.in(OTHER)).toEqual(['n1', 'new']);
    // It arrives again, as from another device.
    expect(a.lists()).toContain(OTHER);
    await load(a, OTHER);
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.in(OTHER)).toEqual(['n1', 'new']);
  });

  it('lost altogether: the lists are as they were, without one more', async () => {
    const { a, b } = await pair();
    await withSecret(a, b);
    await a.addWindow('hidden', SECRET, ['h1']);
    await syncAll(a, b);
    const lists = a.lists().sort();
    const disk = await a.disk();
    disk.settings.values = {
      lists: [{ id: MAIN_LIST, name: '' }],
      status: {},
      defaultList: MAIN_LIST,
      rekeyed: [],
    };
    await a.crash(only(disk, 'settings'));
    await syncAll(a, b);
    expect(a.lists().sort()).toEqual(lists);
    for (const device of [a, b]) expect(device.in(SECRET)).toEqual(['h1', 'hidden']);
  });

  it('to before it was made private: it stays private', async () => {
    const a = await crashable('a', [home, other], []);
    await a.addWindow('plan', OTHER, ['p1']);
    const before = await a.disk();
    await a.as(() => a.bg.lists.makePrivate(OTHER, true));
    await a.crash(only(before, 'settings'));
    expect(a.bg.lists.keptPrivate(OTHER)).toBe(true);
  });

  it('to while it was not loaded: its entries stay whole', async () => {
    const { a, b } = await pair();
    await withSecret(a, b);
    await a.addWindow('hidden', SECRET, ['h1']);
    await syncAll(a, b);
    await load(a, SECRET, 'unloaded');
    const before = await a.disk();
    await load(a, SECRET);
    await a.crash(only(before, 'settings'));
    expect(a.in(SECRET)).toEqual([]);
    await syncAll(a, b);
    expect(b.in(SECRET)).toEqual(['h1', 'hidden']);
    await load(a, SECRET);
    await syncAll(a, b);
    expect(a.in(SECRET)).toEqual(['h1', 'hidden']);
  });

  it.each([['settings'], ['tree'], ['tree', 'settings']] as const)(
    'to before a deletion that is not out yet: the list is whole again (%s %s)',
    async (...parts) => {
      const { a, b } = await pair();
      await withOther(a);
      await a.addWindow('x', OTHER, ['x1']);
      await syncAll(a, b);
      await load(b, OTHER);
      await syncAll(a, b);
      const before = await a.disk();
      await deleteList(a, OTHER);
      await a.crash(only(before, ...parts));
      await syncAll(a, b);
      for (const device of [a, b]) {
        expect(device.lists()).toContain(OTHER);
        expect(device.in(OTHER)).toEqual(['x', 'x1']);
      }
    },
  );

  it('the list is filled also if the background stops before its record was read', async () => {
    const { a, b } = await pair();
    await withOther(a);
    await a.addWindow('x', OTHER, ['x1']);
    await syncAll(a, b);
    const before = await a.disk();
    await deleteList(a, OTHER);
    const broken = vi
      .spyOn(ListsController.prototype, 'loadRecord')
      .mockRejectedValue(new Error('not now'));
    await a.crash(only(before, 'settings'));
    broken.mockRestore();
    expect(a.in(OTHER)).toEqual([]);
    await a.restart();
    expect(a.in(OTHER)).toEqual(['x', 'x1']);
    await syncAll(a, b);
    await load(b, OTHER);
    await syncAll(a, b);
    expect(b.in(OTHER)).toEqual(['x', 'x1']);
  });

  it.each([['tree'], ['tree', 'records'], ['tree', 'settings']] as const)(
    'to between the deletion of a list and putting it back: it stays everywhere (%s %s)',
    async (...parts) => {
      const { a, b } = await pair();
      await withOther(a);
      await a.addWindow('x', OTHER, ['x1']);
      await syncAll(a, b);
      await load(b, OTHER);
      await syncAll(a, b);
      await deleteList(a, OTHER);
      const [backup] = await a.bg.store.listBackups();
      const between = await a.disk();
      await a.as(async () => {
        await a.bg.fromView({ type: 'restore-backup', id: backup!.id });
        await a.bg.settle();
      });
      await syncAll(a, b);
      await a.crash(only(between, ...parts));
      await syncAll(a, b);
      await load(a, OTHER);
      await syncAll(a, b);
      for (const device of [a, b]) {
        expect(device.lists()).toContain(OTHER);
        expect(device.in(OTHER)).toHaveLength(2);
      }
    },
  );

  it('nothing to do with a crash: a list put back empty, the copy of the lists not written', async () => {
    const { a, b } = await pair();
    await withOther(a);
    await syncAll(a, b);
    await deleteList(a, OTHER);
    const failing = vi.spyOn(a.bg.store, 'saveLists').mockRejectedValue(new Error('full'));
    await withOther(a);
    failing.mockRestore();
    await a.restart();
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.lists()).toContain(OTHER);
  });

  it('a device is never without a list', async () => {
    const a = await crashable('a', [home], []);
    const before = await a.disk();
    await withOther(a);
    await deleteList(a, HOME);
    expect(a.lists()).toEqual([OTHER]);
    await a.crash(only(before, 'settings'));
    expect(a.lists()).toContain(HOME);
  });

  it('to before a deletion that is out: the list stays deleted', async () => {
    const { a, b } = await pair();
    await withOther(a);
    await a.addWindow('x', OTHER, ['x1']);
    await syncAll(a, b);
    const before = await a.disk();
    await deleteList(a, OTHER);
    await syncAll(a, b);
    expect(b.lists()).not.toContain(OTHER);
    await a.crash(only(before, 'settings'));
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.lists()).not.toContain(OTHER);
    expect(a.in(HOME)).toEqual(['first', 'one', 'two']);
  });
});

describe('entries of a list that nothing describes any more', () => {
  /** The settings gone back to before the list, and no copy beside the tree (as before 1.6). */
  async function lost(device: Crashable, settings: Disk) {
    const disk = await device.disk();
    disk.tree.marks = [];
    await keyStore(device.kept.name).clearListKey(SECRET);
    await device.crash({ ...only(disk, 'tree'), ...only(settings, 'settings') });
  }

  it('are in a private list of their own, and nowhere else', async () => {
    const a = await crashable('a', [home], [countedPlace()]);
    await a.addWindow('first', HOME, ['one']);
    await a.round();
    const before = await a.disk();
    await withSecret(a);
    await a.addWindow('hidden', SECRET, ['h1-very-secret']);
    await lost(a, before);
    expect(a.bg.listsLost).toBe(1);
    expect(a.in(HOME)).toEqual(['first', 'one']);
    expect(a.in(SECRET)).toEqual(['h1-very-secret', 'hidden']);
    expect(a.bg.lists.lists).toEqual([
      home,
      { id: SECRET, name: 'Recovered list', archiveSize: -1, private: true, lost: true },
    ]);
    const { nodes, missing } = await a.as(() => a.bg.lists.backupData());
    expect(nodes.map((node) => node.id)).not.toContain('hidden');
    expect(missing).toEqual([SECRET]);
    await a.as(() =>
      expectNoSink(a.bg, 'very-secret', { keptIn: SECRET, ids: { nodes: ['hidden'] } }),
    );
    // Said once: the next start finds the list.
    await a.restart();
    expect(a.bg.listsLost).toBe(0);
    expect(a.in(SECRET)).toEqual(['h1-very-secret', 'hidden']);
  });

  it('are in the list again once a storage location describes it', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await withOther(a);
    await a.addWindow('new', OTHER, ['n1']);
    await syncAll(a, b);
    await load(b, OTHER);
    await syncAll(a, b);
    await lost(a, before);
    expect(a.bg.lists.keptPrivate(OTHER)).toBe(true);
    await b.addWindow('more', OTHER, ['m1']);
    await syncAll(a, b);
    expect(a.bg.lists.lists.find((list) => list.id === OTHER)).toEqual(other);
    for (const device of [a, b]) expect(device.in(OTHER)).toEqual(['m1', 'more', 'n1', 'new']);
  });

  it('wait for the key when the storage location has it as private', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await withSecret(a, b);
    await a.addWindow('hidden', SECRET, ['h1']);
    await syncAll(a, b);
    const key = (await keyStore(a.kept.name).loadListKey(SECRET))!;
    await lost(a, before);
    await syncAll(a, b);
    for (const device of [a, b]) expect(device.in(SECRET)).toEqual(['h1', 'hidden']);
    await keyStore(a.kept.name).addPendingListKey(key);
    await syncAll(a, b);
    expect(a.bg.lists.lists.find((list) => list.id === SECRET)?.name).toBe('Secret');
    for (const device of [a, b]) expect(device.in(SECRET)).toEqual(['h1', 'hidden']);
  });

  it('go out as a list of their own once the user makes it public', async () => {
    const { a, b } = await pair();
    const before = await a.disk();
    await withSecret(a);
    await a.addWindow('hidden', SECRET, ['h1']);
    await lost(a, before);
    await syncAll(a, b);
    expect(b.lists()).not.toContain(SECRET);
    await a.as(() => a.bg.lists.makePrivate(SECRET, false));
    await syncAll(a, b);
    expect(b.lists()).toContain(SECRET);
    await load(b, SECRET);
    await syncAll(a, b);
    expect(b.in(SECRET)).toEqual(['h1', 'hidden']);
  });
});
