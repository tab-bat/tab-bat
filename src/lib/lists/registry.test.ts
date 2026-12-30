import { describe, expect, it } from 'vitest';
import { MAX_AHEAD_MS } from '../limits';
import {
  asksStill,
  boundedMeta,
  heldUnproven,
  listsAfterRound,
  locksAfterRound,
  mergeLists,
  openedAfterDeletion,
  unopenedLists,
  withHeldLocks,
  type ListMeta,
} from './registry';
import { stampAfter } from '../tree/lists';
import { listId } from '../tree/test-tree';
import type { ListId } from '../tree/types';

const meta = (
  id: ListId,
  name: string,
  updatedAt: number,
  deletedAt?: number,
): [ListId, ListMeta] => [id, { id, name, updatedAt, ...(deletedAt ? { deletedAt } : {}) }];

describe('a description from far ahead', () => {
  const NOW = 1_000_000;
  it('counts as made now; within the bound it is taken as it is', () => {
    const [, within] = meta(listId('a'), 'A', NOW + MAX_AHEAD_MS, NOW + MAX_AHEAD_MS);
    expect(boundedMeta(within, NOW)).toBeUndefined();
    const [, far] = meta(listId('a'), 'A', NOW + MAX_AHEAD_MS + 1, NOW + 2 * MAX_AHEAD_MS);
    expect(boundedMeta(far, NOW)).toEqual({ ...far, updatedAt: NOW, deletedAt: NOW });
    const [, renamed] = meta(listId('a'), 'A', NOW + 3 * MAX_AHEAD_MS);
    expect(boundedMeta(renamed, NOW)).toEqual({ id: renamed.id, name: 'A', updatedAt: NOW });
    const [, deletedFar] = meta(listId('a'), 'A', NOW, NOW + 3 * MAX_AHEAD_MS);
    expect(boundedMeta(deletedFar, NOW)?.deletedAt).toBe(NOW);
  });
});

describe('descriptions no key here opens', () => {
  it('count when nothing opened or when newer than what opened; as old or older, they do not', () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => listId(id)) as [
      ListId,
      ListId,
      ListId,
      ListId,
    ];
    const opened = new Map([meta(b, 'B', 10), meta(c, 'C', 10), meta(d, 'D', 10)]);
    const sealedAt = new Map([
      [a, 5],
      [b, 11],
      [c, 10],
    ]);
    expect(unopenedLists(opened, sealedAt)).toEqual(new Set([a, b]));
    expect(unopenedLists(opened, new Map())).toEqual(new Set());
  });
});

describe('a lock held from round to round', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) => listId(id)) as [ListId, ListId, ListId];

  it('the time that locked a list counts also when this round did not find it; the newer wins', () => {
    const held = { [a]: 20, [b]: 5, [c]: 7, 'not/a list': 9 };
    const found = new Map([[b, 8]]);
    // `c` is no longer here (left or deleted): its lock goes.
    expect(withHeldLocks(found, held, new Set([a, b]))).toEqual(
      new Map([
        [b, 8],
        [a, 20],
      ]),
    );
    expect(withHeldLocks(new Map([[a, 30]]), held, new Set([a]))).toEqual(new Map([[a, 30]]));
    expect(withHeldLocks(found, {}, new Set([a, b]))).toEqual(found);
  });

  it('a description that opens, as new as the held time or newer, unlocks; one older does not', () => {
    const sealedAt = withHeldLocks(new Map(), { [a]: 20, [b]: 20, [c]: 20 }, new Set([a, b, c]));
    // `c`: its key entered here opens the very description that locked it.
    const opened = new Map([meta(a, 'A', 19), meta(b, 'B', 21), meta(c, 'C', 20)]);
    expect(unopenedLists(opened, sealedAt)).toEqual(new Set([a]));
  });

  it('deleted here while locked, open now: its record goes, not its deletion out', () => {
    const held = { [a]: 20, [b]: 20, [c]: 20 };
    // `a` opens and is gone here with its record: dropped. `b` still locked; `c` still here.
    expect(openedAfterDeletion(held, new Map([[b, 20]]), new Set([c]), new Set([a, b, c]))).toEqual(
      [a],
    );
    // No record left: nothing to drop.
    expect(openedAfterDeletion(held, new Map(), new Set(), new Set())).toEqual([]);
  });

  it('kept: the lists the round locked, with their time, and those it could not decide', () => {
    const held = { [a]: 20, [b]: 5, [c]: 7 };
    const sealedAt = new Map([
      [a, 20],
      [b, 9],
    ]);
    // `b` locked again, with the newer time; `c` not read this round, still here: held.
    expect(locksAfterRound([a, b], sealedAt, new Set([c]), held, new Set([a, b, c]))).toEqual({
      [a]: 20,
      [b]: 9,
      [c]: 7,
    });
    // Read and not locked (made public, its key entered): the lock goes.
    expect(locksAfterRound([a], sealedAt, new Set(), held, new Set([a, b, c]))).toEqual({
      [a]: 20,
    });
    // Not read, but no longer here: gone too.
    expect(locksAfterRound([], sealedAt, new Set([c]), held, new Set([a, b]))).toEqual({});
  });
});

describe('a list made private or public after a description from a clock ahead', () => {
  // Was a bug: making a list private or public stamped this device's now, older than a
  // description changed on a device whose clock is ahead. A place that missed the change kept
  // the newer-looking description: the list was not locked, and making it public was undone.
  const NOW = 1_000_000;
  const AHEAD = NOW + 10 * 60 * 1000;
  const id = listId('a');

  it('the sealed description is newer than the public one: the list is locked', () => {
    const sealedAt = new Map([[id, stampAfter(NOW, AHEAD)]]);
    expect(unopenedLists(new Map([meta(id, 'A', AHEAD)]), sealedAt)).toEqual(new Set([id]));
    // With only this device's now, it was not.
    expect(unopenedLists(new Map([meta(id, 'A', AHEAD)]), new Map([[id, NOW]]))).toEqual(new Set());
  });

  it('made public here, the older private description elsewhere does not take it back', () => {
    const there = new Map([[id, { id, name: 'A', updatedAt: AHEAD, private: true }]]);
    const merged = mergeLists(
      [{ id, name: 'A', updatedAt: stampAfter(NOW, AHEAD) }],
      there,
      new Set([id]),
      NOW,
    );
    expect(merged.lists[0]?.private).toBeUndefined();
    expect(merged.write).toEqual([expect.objectContaining({ id, updatedAt: AHEAD + 1 })]);
  });
});

describe('lists across devices', () => {
  it('writes what is new here, takes newer names, adds lists from elsewhere', () => {
    const merged = mergeLists(
      [
        { id: listId('a'), name: 'Work', updatedAt: 5 },
        { id: listId('b'), name: 'Old', updatedAt: 1 },
        { id: listId('c'), name: 'Only here' },
      ],
      new Map([
        meta(listId('a'), 'Work', 3),
        meta(listId('b'), 'New', 4),
        meta(listId('d'), 'From there', 2),
      ]),
      new Set([listId('a'), listId('b')]),
      100,
    );
    expect(merged.lists).toEqual([
      { id: listId('a'), name: 'Work', updatedAt: 5 },
      { id: listId('b'), name: 'New', updatedAt: 4 },
      { id: listId('c'), name: 'Only here', updatedAt: 100 },
      { id: listId('d'), name: 'From there', updatedAt: 2 },
    ]);
    expect(merged.write.map((m) => m.id)).toEqual(['a', 'c']);
    expect(merged.arrived).toEqual(['d']);
  });

  it('a list deleted elsewhere goes here; one deleted here leaves a tombstone', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'A', updatedAt: 1 }],
      new Map([meta(listId('a'), 'A', 1, 7), meta(listId('b'), 'B', 1)]),
      new Set([listId('a'), listId('b')]),
      100,
    );
    expect(merged.deleteHere).toEqual(['a']);
    expect(merged.lists).toEqual([]);
    expect(merged.write).toEqual([{ id: listId('b'), name: 'B', updatedAt: 100, deletedAt: 100 }]);
  });
});

describe('deleting safely', () => {
  it('asks still open after a round: what was decided while it ran stays decided', () => {
    const asks = [
      { listId: listId('kept'), deletedAt: 7 },
      { listId: listId('gone'), deletedAt: 7 },
      { listId: listId('open'), deletedAt: 7 },
    ];
    const lists = [
      // Kept for all devices meanwhile: newer than the deletion.
      { id: listId('kept'), name: 'Kept', updatedAt: 8 },
      { id: listId('open'), name: 'Open', updatedAt: 3 },
    ];
    expect(asksStill(asks, lists, []).map((ask) => ask.listId)).toEqual(['open']);
    const stored = [{ listId: listId('open'), deletedAt: 7 }];
    expect(asksStill(asks, lists, stored)).toBe(stored);
  });

  it('a list still used here is kept and the user asked, with who deleted it', () => {
    const deleted: [ListId, ListMeta] = [
      listId('a'),
      { id: listId('a'), name: 'A', updatedAt: 7, deletedAt: 7, deletedBy: 'Laptop · Chrome' },
    ];
    const merged = mergeLists(
      [{ id: listId('a'), name: 'A', updatedAt: 1 }],
      new Map([deleted]),
      new Set([listId('a')]),
      100,
      {
        inUse: (id) => id === listId('a'),
      },
    );
    expect(merged.deleteHere).toEqual([]);
    expect(merged.lists).toEqual([{ id: listId('a'), name: 'A', updatedAt: 1 }]);
    expect(merged.write).toEqual([]);
    expect(merged.asked).toEqual([{ listId: 'a', deletedAt: 7, deletedBy: 'Laptop · Chrome' }]);
  });

  it('imported here, seen by no round yet: it comes back, also renamed and against a clock ahead', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'A', updatedAt: 90, restoredFrom: ['w'] }],
      new Map([meta(listId('a'), '', 500, 500)]),
      new Set(),
      100,
      { inUse: () => true },
    );
    expect(merged.deleteHere).toEqual([]);
    expect(merged.asked).toEqual([]);
    expect(merged.lists).toEqual([{ id: listId('a'), name: 'A', updatedAt: 501 }]);
    expect(merged.write).toEqual(merged.lists);
    expect(merged.back).toEqual([{ listId: 'a', deletedAt: 500, ids: ['w'] }]);
  });

  describe('deleted here, that deletion not in every place yet', () => {
    const a = listId('a');
    const DAY = 24 * 60 * 60 * 1000;
    const round = (updatedAt: number, out: number | undefined, now = 1000) =>
      mergeLists([], new Map([meta(a, 'A', updatedAt)]), new Set([a]), now, {
        ...(out === undefined ? {} : { deletedAt: new Map([[a, out]]) }),
      });

    it('described from before it: the same deletion once more, never a newer one', () => {
      const merged = round(400, 500);
      expect(merged.write).toEqual([{ id: a, name: 'A', updatedAt: 500, deletedAt: 500 }]);
      expect(merged.arrived).toEqual([]);
    });

    it('described since: kept elsewhere, so it arrives again', () => {
      for (const at of [500, 501, 5000]) {
        const merged = round(at, 500);
        expect(merged.write, String(at)).toEqual([]);
        expect(merged.arrived, String(at)).toEqual([a]);
        expect(merged.lists).toEqual([{ id: a, name: 'A', updatedAt: at }]);
      }
    });

    it('not out yet: the deletion wins, also over a clock ahead', () => {
      expect(round(5000, undefined).write).toEqual([
        { id: a, name: 'A', updatedAt: 5001, deletedAt: 5001 },
      ]);
    });

    it('stamped by a clock far ahead, set right since: in doubt it stays', () => {
      const merged = round(400, 1000 + 2 * DAY);
      expect(merged.write).toEqual([]);
      expect(merged.arrived).toEqual([a]);
    });
  });

  it('without the mark of an import, no time is no reason to win over a deletion', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'Recovered list' }],
      new Map([meta(listId('a'), '', 500, 500)]),
      new Set([listId('a')]),
      100,
    );
    expect(merged.deleteHere).toEqual(['a']);
    expect(merged.back).toEqual([]);
  });

  it('the mark of an import goes once a round decided on the list, and stays while it is unsure', () => {
    const list = { id: listId('a'), name: 'A', updatedAt: 9, restoredFrom: ['w'] };
    const alive = mergeLists([list], new Map([meta(listId('a'), 'A', 7)]), new Set(), 100);
    expect(alive.lists).toEqual([{ id: listId('a'), name: 'A', updatedAt: 9 }]);
    const unsure = mergeLists([list], new Map(), new Set(), 100, { unsure: new Set([list.id]) });
    expect(unsure.lists).toEqual([list]);
    // Locked here: decided on all the same, so that a later deletion is not outweighed.
    const locked = mergeLists([list], new Map(), new Set(), 100, {
      invisible: new Map([[list.id, 50]]),
    });
    expect(locked.lists).toEqual([{ id: listId('a'), name: 'A', updatedAt: 9 }]);
    const lockedNew = mergeLists(
      [{ id: listId('a'), name: 'A', restoredFrom: ['w'] }],
      new Map(),
      new Set(),
      100,
      {
        invisible: new Map([[list.id, 50]]),
      },
    );
    expect(lockedNew.lists).toEqual([{ id: listId('a'), name: 'A', updatedAt: 100 }]);
  });

  it('deleted here, its description from a clock ahead: the deletion is newer', () => {
    const { write } = mergeLists(
      [],
      new Map([meta(listId('a'), 'A', 500)]),
      new Set([listId('a')]),
      100,
    );
    expect(write).toEqual([{ id: listId('a'), name: 'A', updatedAt: 501, deletedAt: 501 }]);
  });

  it('kept after the deletion: it comes back for everyone', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'A', updatedAt: 9 }],
      new Map([meta(listId('a'), 'A', 7, 7)]),
      new Set([listId('a')]),
      100,
    );
    expect(merged.deleteHere).toEqual([]);
    expect(merged.write).toEqual([{ id: listId('a'), name: 'A', updatedAt: 9 }]);
    // A device that deleted it gets it back as a list from elsewhere.
    const there = mergeLists([], new Map([meta(listId('a'), 'A', 9)]), new Set(), 100);
    expect(there.arrived).toEqual(['a']);
  });

  it('a deletion made here says which device made it', () => {
    const merged = mergeLists(
      [],
      new Map([meta(listId('b'), 'B', 1)]),
      new Set([listId('b')]),
      100,
      {
        device: 'Work · Chrome',
      },
    );
    expect(merged.write).toEqual([
      { id: listId('b'), name: 'B', updatedAt: 100, deletedAt: 100, deletedBy: 'Work · Chrome' },
    ]);
  });
});

describe('renaming (0.35.3)', () => {
  it('a name changed here with its time wins over the older one there', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'Firefox-Test', updatedAt: 50 }],
      new Map([meta(listId('a'), 'Windows', 10)]),
      new Set([listId('a')]),
      100,
    );
    expect(merged.lists).toEqual([{ id: listId('a'), name: 'Firefox-Test', updatedAt: 50 }]);
    expect(merged.write).toEqual([{ id: listId('a'), name: 'Firefox-Test', updatedAt: 50 }]);
  });
});

describe('archive size travels with the list', () => {
  it('the newer size wins, missing means the setting for all', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'A', updatedAt: 5, archiveSize: 50 }],
      new Map([meta(listId('a'), 'A', 3)]),
      new Set([listId('a')]),
      100,
    );
    expect(merged.write).toEqual([{ id: listId('a'), name: 'A', updatedAt: 5, archiveSize: 50 }]);
    const back = mergeLists(
      [{ id: listId('a'), name: 'A', updatedAt: 1 }],
      new Map([[listId('a'), { id: listId('a'), name: 'A', updatedAt: 9, archiveSize: 3 }]]),
      new Set([listId('a')]),
      100,
    );
    expect(back.lists).toEqual([{ id: listId('a'), name: 'A', updatedAt: 9, archiveSize: 3 }]);
  });
});

describe('private lists', () => {
  it('travel as private; a device without the fitting key keeps its copy, locked', () => {
    const merged = mergeLists(
      [
        { id: listId('a'), name: 'Secret', updatedAt: 5, private: true },
        { id: listId('b'), name: 'Old', updatedAt: 1 },
        { id: listId('c'), name: 'Gone', updatedAt: 1 },
        { id: listId('d'), name: 'Same', updatedAt: 1 },
      ],
      new Map([
        meta(listId('a'), 'Secret', 3),
        meta(listId('b'), 'Old', 4),
        meta(listId('e'), 'From there', 2),
      ]),
      new Set([listId('a'), listId('b'), listId('c'), listId('d')]),
      100,
      { invisible: new Map([[listId('c'), 1]]), unsure: new Set([listId('d')]) },
    );
    expect(merged.write[0]).toEqual({
      id: listId('a'),
      name: 'Secret',
      updatedAt: 5,
      private: true,
    });
    expect(merged.deleteHere).toEqual([]);
    expect(merged.locked).toEqual(['c']);
    expect(merged.lists.map((l) => l.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('made public elsewhere, proven with the list key: no longer private here', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'Secret', updatedAt: 1, private: true }],
      new Map([meta(listId('a'), 'Open', 2)]),
      new Set([listId('a')]),
      100,
      { proven: new Set([listId('a')]) },
    );
    expect(merged.lists).toEqual([{ id: listId('a'), name: 'Open', updatedAt: 2 }]);
    expect(merged.keptPrivate).toEqual([]);
  });

  it('public and newer elsewhere without proof of the list key: stays private here', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'Secret', updatedAt: 1, private: true }],
      new Map([meta(listId('a'), 'Open', 2)]),
      new Set([listId('a')]),
      100,
    );
    expect(merged.lists).toEqual([
      { id: listId('a'), name: 'Secret', updatedAt: 1, private: true },
    ]);
    // Its private description goes out again.
    expect(merged.write).toEqual([
      { id: listId('a'), name: 'Secret', updatedAt: 1, private: true },
    ]);
    expect(merged.keptPrivate).toEqual(['a']);
  });

  it('a public deletion mark without proof of the list key deletes nothing', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'Secret', updatedAt: 1, private: true }],
      new Map([meta(listId('a'), '', 2, 2)]),
      new Set([listId('a')]),
      100,
    );
    expect(merged.deleteHere).toEqual([]);
    expect(merged.lists.map((l) => l.id)).toEqual(['a']);
    expect(merged.keptPrivate).toEqual(['a']);
  });

  it('public here and newer, private there with a key not here: locked, nothing written', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'Renamed', updatedAt: 9 }],
      new Map(),
      new Set([listId('a')]),
      100,
      { invisible: new Map([[listId('a'), 5]]) },
    );
    expect(merged.write).toEqual([]);
    expect(merged.locked).toEqual(['a']);
    expect(merged.lists).toEqual([{ id: listId('a'), name: 'Renamed', updatedAt: 9 }]);
  });
});

describe('list ids that are not list ids', () => {
  it('a description with such an id never arrives; one here is kept but never written', () => {
    const merged = mergeLists(
      [
        { id: listId('a'), name: 'A', updatedAt: 1 },
        { id: listId('private'), name: 'Old import' },
      ],
      new Map([
        meta(listId('a'), 'A', 1),
        meta(listId('private'), 'Reading list', 5),
        meta(listId('..'), 'Up', 5),
      ]),
      new Set([listId('a')]),
      100,
    );
    expect(merged.arrived).toEqual([]);
    expect(merged.write).toEqual([]);
    expect(merged.lists).toEqual([
      { id: listId('a'), name: 'A', updatedAt: 1 },
      { id: listId('private'), name: 'Old import' },
    ]);
  });
});

describe('a held lock and a public description that opens', () => {
  const a = listId('a');
  it('private here, no proof: the lock holds; proven, public here, or not held: it does not', () => {
    const opened = new Map([meta(a, 'A', 9)]);
    expect(heldUnproven(opened, { a: 5 }, new Set([a]), new Set())).toEqual(['a']);
    expect(heldUnproven(opened, { a: 5 }, new Set([a]), new Set([a]))).toEqual([]);
    expect(heldUnproven(opened, { a: 5 }, new Set(), new Set())).toEqual([]);
    expect(heldUnproven(opened, {}, new Set([a]), new Set())).toEqual([]);
    // What opens is private (its key entered): not held by this.
    const sealed = new Map([[a, { id: a, name: 'A', updatedAt: 9, private: true }]]);
    expect(heldUnproven(sealed, { a: 5 }, new Set([a]), new Set())).toEqual([]);
  });
});

describe('a new key here', () => {
  it('a list given a new key here after the description it cannot open is written anew', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'Secret', updatedAt: 9, private: true }],
      new Map(),
      new Set([listId('a')]),
      100,
      { invisible: new Map([[listId('a'), 5]]), rekeyedHere: new Set([listId('a')]) },
    );
    expect(merged.deleteHere).toEqual([]);
    expect(merged.locked).toEqual([]);
    expect(merged.write).toEqual([
      { id: listId('a'), name: 'Secret', updatedAt: 9, private: true },
    ]);
  });

  it('a locked private list changed here otherwise (renamed, say): still locked, nothing written', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'Renamed', updatedAt: 9, private: true }],
      new Map(),
      new Set([listId('a')]),
      100,
      { invisible: new Map([[listId('a'), 5]]) },
    );
    expect(merged.write).toEqual([]);
    expect(merged.locked).toEqual(['a']);
    expect(merged.lists).toEqual([
      { id: listId('a'), name: 'Renamed', updatedAt: 9, private: true },
    ]);
  });

  it('made public here while locked: still locked, nothing written', () => {
    const merged = mergeLists(
      [{ id: listId('a'), name: 'Secret', updatedAt: 9 }],
      new Map(),
      new Set([listId('a')]),
      100,
      { invisible: new Map([[listId('a'), 5]]), rekeyedHere: new Set([listId('a')]) },
    );
    expect(merged.write).toEqual([]);
    expect(merged.locked).toEqual(['a']);
  });
});

describe('the lists after a round', () => {
  const read = [
    { id: listId('a'), name: 'A' },
    { id: listId('gone'), name: 'Gone', private: true },
    { id: listId('b'), name: 'B' },
  ];

  it('a deletion from elsewhere that failed here keeps the list as it was, at its place', () => {
    const merged = [
      { id: listId('a'), name: 'A renamed', updatedAt: 2 },
      { id: listId('b'), name: 'B' },
      { id: listId('new'), name: 'New' },
    ];
    expect(listsAfterRound(read, read, merged, new Set())).toEqual([
      { id: listId('a'), name: 'A renamed', updatedAt: 2 },
      { id: listId('gone'), name: 'Gone', private: true },
      { id: listId('b'), name: 'B' },
      { id: listId('new'), name: 'New' },
    ]);
  });

  it('a deletion that went through: the list goes', () => {
    const merged = [
      { id: listId('a'), name: 'A' },
      { id: listId('b'), name: 'B' },
    ];
    const current = read.filter((list) => list.id !== 'gone');
    expect(listsAfterRound(current, read, merged, new Set([listId('gone')]))).toEqual(merged);
    // Also when it is still in the lists here.
    expect(listsAfterRound(read, read, merged, new Set([listId('gone')]))).toEqual(merged);
  });

  it('what the user changed, deleted or made meanwhile stays as the user left it', () => {
    const merged = [
      { id: listId('a'), name: 'A from elsewhere', updatedAt: 2 },
      { id: listId('gone'), name: 'Gone', private: true },
      { id: listId('b'), name: 'B from elsewhere', updatedAt: 2 },
      { id: listId('arrived'), name: 'Arrived' },
    ];
    const current = [
      { id: listId('a'), name: 'A renamed here', updatedAt: 3 },
      { id: listId('b'), name: 'B' },
      { id: listId('made'), name: 'Made here' },
    ];
    expect(listsAfterRound(current, read, merged, new Set())).toEqual([
      { id: listId('a'), name: 'A renamed here', updatedAt: 3 },
      { id: listId('b'), name: 'B from elsewhere', updatedAt: 2 },
      { id: listId('made'), name: 'Made here' },
      { id: listId('arrived'), name: 'Arrived' },
    ]);
  });
});

describe('a list of which only the entries are known here', () => {
  const id = listId('lost');
  const lost = { id, name: 'Recovered', private: true, lost: true };
  const merged = (metas: [ListId, ListMeta][]) =>
    mergeLists([lost], new Map(metas), new Set([id]), 5000);

  it('is again what a storage location says', () => {
    expect(merged([meta(id, 'Plans', 10)]).lists).toEqual([{ id, name: 'Plans', updatedAt: 10 }]);
  });

  it('without a description there it waits, and none goes out', () => {
    const result = merged([]);
    expect(result.lists).toEqual([lost]);
    expect(JSON.stringify(result)).not.toContain('"updatedAt"');
    expect(result.asked ?? []).toEqual([]);
  });

  it('deleted there: it stays, and the user is asked', () => {
    const result = merged([meta(id, 'Plans', 10, 20)]);
    expect(result.lists).toEqual([lost]);
    expect(result.asked).toEqual([{ listId: id, deletedAt: 20 }]);
  });
});
