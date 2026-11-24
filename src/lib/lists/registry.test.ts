import { describe, expect, it } from 'vitest';
import { listsAfterRound, mergeLists, type ListMeta } from './registry';

const meta = (
  id: string,
  name: string,
  updatedAt: number,
  deletedAt?: number,
): [string, ListMeta] => [id, { id, name, updatedAt, ...(deletedAt ? { deletedAt } : {}) }];

describe('lists across devices', () => {
  it('writes what is new here, takes newer names, adds lists from elsewhere', () => {
    const merged = mergeLists(
      [
        { id: 'a', name: 'Work', updatedAt: 5 },
        { id: 'b', name: 'Old', updatedAt: 1 },
        { id: 'c', name: 'Only here' },
      ],
      new Map([meta('a', 'Work', 3), meta('b', 'New', 4), meta('d', 'From there', 2)]),
      new Set(['a', 'b']),
      100,
    );
    expect(merged.lists).toEqual([
      { id: 'a', name: 'Work', updatedAt: 5 },
      { id: 'b', name: 'New', updatedAt: 4 },
      { id: 'c', name: 'Only here', updatedAt: 100 },
      { id: 'd', name: 'From there', updatedAt: 2 },
    ]);
    expect(merged.write.map((m) => m.id)).toEqual(['a', 'c']);
    expect(merged.arrived).toEqual(['d']);
  });

  it('a list deleted elsewhere goes here; one deleted here leaves a tombstone', () => {
    const merged = mergeLists(
      [{ id: 'a', name: 'A', updatedAt: 1 }],
      new Map([meta('a', 'A', 1, 7), meta('b', 'B', 1)]),
      new Set(['a', 'b']),
      100,
    );
    expect(merged.deleteHere).toEqual(['a']);
    expect(merged.lists).toEqual([]);
    expect(merged.write).toEqual([{ id: 'b', name: 'B', updatedAt: 100, deletedAt: 100 }]);
  });
});

describe('deleting safely', () => {
  it('a list still used here is kept and the user asked, with who deleted it', () => {
    const deleted: [string, ListMeta] = [
      'a',
      { id: 'a', name: 'A', updatedAt: 7, deletedAt: 7, deletedBy: 'Laptop · Chrome' },
    ];
    const merged = mergeLists(
      [{ id: 'a', name: 'A', updatedAt: 1 }],
      new Map([deleted]),
      new Set(['a']),
      100,
      {
        inUse: (id) => id === 'a',
      },
    );
    expect(merged.deleteHere).toEqual([]);
    expect(merged.lists).toEqual([{ id: 'a', name: 'A', updatedAt: 1 }]);
    expect(merged.write).toEqual([]);
    expect(merged.asked).toEqual([{ listId: 'a', deletedAt: 7, deletedBy: 'Laptop · Chrome' }]);
  });

  it('kept after the deletion: it comes back for everyone', () => {
    const merged = mergeLists(
      [{ id: 'a', name: 'A', updatedAt: 9 }],
      new Map([meta('a', 'A', 7, 7)]),
      new Set(['a']),
      100,
    );
    expect(merged.deleteHere).toEqual([]);
    expect(merged.write).toEqual([{ id: 'a', name: 'A', updatedAt: 9 }]);
    // A device that deleted it gets it back as a list from elsewhere.
    const there = mergeLists([], new Map([meta('a', 'A', 9)]), new Set(), 100);
    expect(there.arrived).toEqual(['a']);
  });

  it('a deletion made here says which device made it', () => {
    const merged = mergeLists([], new Map([meta('b', 'B', 1)]), new Set(['b']), 100, {
      device: 'Work · Chrome',
    });
    expect(merged.write).toEqual([
      { id: 'b', name: 'B', updatedAt: 100, deletedAt: 100, deletedBy: 'Work · Chrome' },
    ]);
  });
});

describe('renaming (0.35.3)', () => {
  it('a name changed here with its time wins over the older one there', () => {
    const merged = mergeLists(
      [{ id: 'a', name: 'Firefox-Test', updatedAt: 50 }],
      new Map([meta('a', 'Windows', 10)]),
      new Set(['a']),
      100,
    );
    expect(merged.lists).toEqual([{ id: 'a', name: 'Firefox-Test', updatedAt: 50 }]);
    expect(merged.write).toEqual([{ id: 'a', name: 'Firefox-Test', updatedAt: 50 }]);
  });
});

describe('archive size travels with the list', () => {
  it('the newer size wins, missing means the setting for all', () => {
    const merged = mergeLists(
      [{ id: 'a', name: 'A', updatedAt: 5, archiveSize: 50 }],
      new Map([meta('a', 'A', 3)]),
      new Set(['a']),
      100,
    );
    expect(merged.write).toEqual([{ id: 'a', name: 'A', updatedAt: 5, archiveSize: 50 }]);
    const back = mergeLists(
      [{ id: 'a', name: 'A', updatedAt: 1 }],
      new Map([['a', { id: 'a', name: 'A', updatedAt: 9, archiveSize: 3 }]]),
      new Set(['a']),
      100,
    );
    expect(back.lists).toEqual([{ id: 'a', name: 'A', updatedAt: 9, archiveSize: 3 }]);
  });
});

describe('private lists', () => {
  it('travel as private; a device without the fitting key keeps its copy, locked', () => {
    const merged = mergeLists(
      [
        { id: 'a', name: 'Secret', updatedAt: 5, private: true },
        { id: 'b', name: 'Old', updatedAt: 1 },
        { id: 'c', name: 'Gone', updatedAt: 1 },
        { id: 'd', name: 'Same', updatedAt: 1 },
      ],
      new Map([meta('a', 'Secret', 3), meta('b', 'Old', 4), meta('e', 'From there', 2)]),
      new Set(['a', 'b', 'c', 'd']),
      100,
      { invisible: new Map([['c', 1]]), unsure: new Set(['d']) },
    );
    expect(merged.write[0]).toEqual({ id: 'a', name: 'Secret', updatedAt: 5, private: true });
    expect(merged.deleteHere).toEqual([]);
    expect(merged.locked).toEqual(['c']);
    expect(merged.lists.map((l) => l.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('made public elsewhere, proven with the list key: no longer private here', () => {
    const merged = mergeLists(
      [{ id: 'a', name: 'Secret', updatedAt: 1, private: true }],
      new Map([meta('a', 'Open', 2)]),
      new Set(['a']),
      100,
      { proven: new Set(['a']) },
    );
    expect(merged.lists).toEqual([{ id: 'a', name: 'Open', updatedAt: 2 }]);
    expect(merged.keptPrivate).toEqual([]);
  });

  it('public and newer elsewhere without proof of the list key: stays private here', () => {
    const merged = mergeLists(
      [{ id: 'a', name: 'Secret', updatedAt: 1, private: true }],
      new Map([meta('a', 'Open', 2)]),
      new Set(['a']),
      100,
    );
    expect(merged.lists).toEqual([{ id: 'a', name: 'Secret', updatedAt: 1, private: true }]);
    // Its private description goes out again.
    expect(merged.write).toEqual([{ id: 'a', name: 'Secret', updatedAt: 1, private: true }]);
    expect(merged.keptPrivate).toEqual(['a']);
  });

  it('a public deletion mark without proof of the list key deletes nothing', () => {
    const merged = mergeLists(
      [{ id: 'a', name: 'Secret', updatedAt: 1, private: true }],
      new Map([meta('a', '', 2, 2)]),
      new Set(['a']),
      100,
    );
    expect(merged.deleteHere).toEqual([]);
    expect(merged.lists.map((l) => l.id)).toEqual(['a']);
    expect(merged.keptPrivate).toEqual(['a']);
  });

  it('public here and newer, private there with a key not here: locked, nothing written', () => {
    const merged = mergeLists(
      [{ id: 'a', name: 'Renamed', updatedAt: 9 }],
      new Map(),
      new Set(['a']),
      100,
      { invisible: new Map([['a', 5]]) },
    );
    expect(merged.write).toEqual([]);
    expect(merged.locked).toEqual(['a']);
    expect(merged.lists).toEqual([{ id: 'a', name: 'Renamed', updatedAt: 9 }]);
  });
});

describe('list ids that are not list ids', () => {
  it('a description with such an id never arrives; one here is kept but never written', () => {
    const merged = mergeLists(
      [
        { id: 'a', name: 'A', updatedAt: 1 },
        { id: 'private', name: 'Old import' },
      ],
      new Map([meta('a', 'A', 1), meta('private', 'Reading list', 5), meta('..', 'Up', 5)]),
      new Set(['a']),
      100,
    );
    expect(merged.arrived).toEqual([]);
    expect(merged.write).toEqual([]);
    expect(merged.lists).toEqual([
      { id: 'a', name: 'A', updatedAt: 1 },
      { id: 'private', name: 'Old import' },
    ]);
  });
});

describe('a new key here', () => {
  it('a list changed here after the description it cannot open is written anew', () => {
    const merged = mergeLists(
      [{ id: 'a', name: 'Secret', updatedAt: 9, private: true }],
      new Map(),
      new Set(['a']),
      100,
      { invisible: new Map([['a', 5]]) },
    );
    expect(merged.deleteHere).toEqual([]);
    expect(merged.write).toEqual([{ id: 'a', name: 'Secret', updatedAt: 9, private: true }]);
  });
});

describe('the lists after a round', () => {
  const read = [
    { id: 'a', name: 'A' },
    { id: 'gone', name: 'Gone', private: true },
    { id: 'b', name: 'B' },
  ];

  it('a deletion from elsewhere that failed here keeps the list as it was, at its place', () => {
    const merged = [
      { id: 'a', name: 'A renamed', updatedAt: 2 },
      { id: 'b', name: 'B' },
      { id: 'new', name: 'New' },
    ];
    expect(listsAfterRound(read, read, merged, new Set())).toEqual([
      { id: 'a', name: 'A renamed', updatedAt: 2 },
      { id: 'gone', name: 'Gone', private: true },
      { id: 'b', name: 'B' },
      { id: 'new', name: 'New' },
    ]);
  });

  it('a deletion that went through: the list goes', () => {
    const merged = [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ];
    const current = read.filter((list) => list.id !== 'gone');
    expect(listsAfterRound(current, read, merged, new Set(['gone']))).toEqual(merged);
    // Also when it is still in the lists here.
    expect(listsAfterRound(read, read, merged, new Set(['gone']))).toEqual(merged);
  });

  it('what the user changed, deleted or made meanwhile stays as the user left it', () => {
    const merged = [
      { id: 'a', name: 'A from elsewhere', updatedAt: 2 },
      { id: 'gone', name: 'Gone', private: true },
      { id: 'b', name: 'B from elsewhere', updatedAt: 2 },
      { id: 'arrived', name: 'Arrived' },
    ];
    const current = [
      { id: 'a', name: 'A renamed here', updatedAt: 3 },
      { id: 'b', name: 'B' },
      { id: 'made', name: 'Made here' },
    ];
    expect(listsAfterRound(current, read, merged, new Set())).toEqual([
      { id: 'a', name: 'A renamed here', updatedAt: 3 },
      { id: 'b', name: 'B from elsewhere', updatedAt: 2 },
      { id: 'made', name: 'Made here' },
      { id: 'arrived', name: 'Arrived' },
    ]);
  });
});
