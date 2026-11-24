import { describe, expect, it } from 'vitest';
import {
  editLists,
  groupLists,
  listOf,
  opensPrivately,
  parkList,
  segmentOf,
  settleLists,
  shrunkArchives,
  stoppedOpeningPrivately,
  topLevelIn,
  topLevelOf,
  validArchiveSize,
  unparkList,
} from './lists';
import { Tree } from './tree';
import { MAIN_LIST, ROOT_ID } from './types';
import { hiddenBySections, newWindowIndex, sectionMembers } from './sections';

function sample(): Tree {
  const tree = Tree.empty();
  tree.insert({ id: 'w1', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
  tree.insert(
    { id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0, listId: 'home' },
    ROOT_ID,
  );
  tree.insert({ id: 's', type: 'separator', text: 'Work', listId: 'work' }, ROOT_ID);
  tree.insert(
    { id: 'w3', type: 'window', chromeWindowId: null, createdAt: 0, listId: 'work' },
    ROOT_ID,
  );
  const tab = (id: string) => ({
    id,
    type: 'tab' as const,
    chromeTabId: null,
    url: `https://${id}`,
    title: id,
    pinned: false,
    active: false,
  });
  tree.insert(tab('a'), 'w2');
  tree.insert(tab('b'), 'a');
  return tree;
}

describe('lists', () => {
  it('a node belongs to the list of its entry on the top level', () => {
    const tree = sample();
    expect(topLevelOf(tree.map, 'b')?.id).toBe('w2');
    expect(listOf(tree.map, 'b')).toBe('home');
    expect(listOf(tree.map, 'w1')).toBe(MAIN_LIST);
  });

  it('lists the top level of each list in order', () => {
    const tree = sample();
    expect(topLevelIn(tree.map, 'work')).toEqual(['s', 'w3']);
    expect(topLevelIn(tree.map, MAIN_LIST)).toEqual(['w1']);
  });

  it('makes lists explicit on the top level and drops them below', () => {
    const tree = sample();
    tree.update('a', { listId: 'stale' });
    expect(settleLists(tree)).toBe(2);
    expect(tree.require('w1').listId).toBe(MAIN_LIST);
    expect(tree.require('a').listId).toBeUndefined();
    expect(settleLists(tree)).toBe(0);
  });
});

describe('lists stand together', () => {
  it('groups the top level by list, keeping the order within each', () => {
    const tree = sample();
    settleLists(tree);
    tree.move('w1', ROOT_ID, 3);
    // Now: w2(home) s(work) w3(work) w1(main) — main first by the order given.
    expect(groupLists(tree, [MAIN_LIST, 'work', 'home'])).toBe(true);
    expect(tree.root.children).toEqual(['w1', 's', 'w3', 'w2']);
    expect(groupLists(tree, [MAIN_LIST, 'work', 'home'])).toBe(false);
    expect(segmentOf(tree.map, 'work')).toEqual({ start: 1, end: 3 });
    expect(segmentOf(tree.map, 'empty', [MAIN_LIST, 'empty', 'work', 'home'])).toEqual({
      start: 1,
      end: 1,
    });
  });
});

describe('sections stay in their list', () => {
  it('a section ends where its list ends', () => {
    const tree = Tree.empty();
    const win = (id: string, listId: string) =>
      tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId }, ROOT_ID);
    tree.insert({ id: 's', type: 'separator', text: 'A', listId: 'a', collapsed: true }, ROOT_ID);
    win('a1', 'a');
    win('b1', 'b');
    win('b2', 'b');
    expect(sectionMembers(tree.map, 's')).toEqual(['a1']);
    expect([...hiddenBySections(tree.map)]).toEqual(['a1']);
    // New windows of b go to its end; of a, before its first section.
    expect(newWindowIndex(tree.map, 'b')).toBe(4);
    expect(newWindowIndex(tree.map, 'a')).toBe(0);
  });
});

describe('parking a list', () => {
  it('takes a list out and puts it back as it was', () => {
    const tree = sample();
    settleLists(tree);
    groupLists(tree, [MAIN_LIST, 'home', 'work']);
    const before = JSON.stringify(
      [...tree.all()].map((n) => [n.id, n.parentId, n.children]).sort(),
    );
    const parked = parkList(tree, 'home');
    expect(parked.top).toEqual(['w2']);
    expect(parked.nodes.map((n) => n.id)).toEqual(['w2', 'a', 'b']);
    expect(tree.get('a')).toBeUndefined();
    unparkList(tree, parked, [MAIN_LIST, 'home', 'work']);
    const after = JSON.stringify([...tree.all()].map((n) => [n.id, n.parentId, n.children]).sort());
    expect(after).toEqual(before);
  });
});

describe('entries of lists that are not here', () => {
  it('go to the fallback list instead of staying invisible', () => {
    const tree = sample();
    settleLists(tree);
    expect(settleLists(tree, 'home', new Set([MAIN_LIST, 'home']))).toBe(2);
    expect(topLevelIn(tree.map, 'work')).toEqual([]);
    expect(topLevelIn(tree.map, 'home')).toEqual(['w2', 's', 'w3']);
  });
});

describe('opensPrivately', () => {
  it('the private windows, and private lists set so', () => {
    const lists = [
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B', private: true },
      { id: 'c', name: 'C', private: true, openPrivately: true },
      { id: 'd', name: 'D', openPrivately: true },
    ];
    expect(['private', 'a', 'b', 'c', 'd'].map((id) => opensPrivately(lists, id))).toEqual([
      true,
      false,
      false,
      true,
      false,
    ]);
  });
});

describe('validArchiveSize', () => {
  it('takes a whole number of windows or -1 (all), nothing else', () => {
    expect([0, 5, -1].map(validArchiveSize)).toEqual([0, 5, -1]);
    expect([-2, 1.5, NaN, Infinity, '5', undefined, null].map(validArchiveSize)).toEqual(
      Array(7).fill(undefined),
    );
  });
});

describe('shrunkArchives', () => {
  it('names the lists whose archive keeps fewer windows; all (-1) keeps the most', () => {
    const before = [
      { id: 'a', name: 'A', archiveSize: 20 },
      { id: 'b', name: 'B', archiveSize: -1 },
      { id: 'c', name: 'C', archiveSize: 5 },
      { id: 'd', name: 'D', archiveSize: 5 },
    ];
    const after = [
      { id: 'a', name: 'A', archiveSize: 10 },
      { id: 'b', name: 'B', archiveSize: 500 },
      { id: 'c', name: 'C', archiveSize: -1 },
      { id: 'd', name: 'D renamed', archiveSize: 5 },
      { id: 'new', name: 'New', archiveSize: 0 },
    ];
    expect(shrunkArchives(before, after)).toEqual(['a', 'b']);
    expect(shrunkArchives(after, before)).toEqual(['c']);
  });
});

describe('editLists', () => {
  const lists = [
    { id: 'a', name: 'A', updatedAt: 1 },
    { id: 'b', name: 'B', updatedAt: 1, private: true },
    { id: 'c', name: 'C', updatedAt: 1 },
  ];

  it('changes only the list it is about, with the time of the change', () => {
    expect(editLists(lists, { kind: 'rename', listId: 'a', name: ' New ' }, 9)).toEqual([
      { id: 'a', name: 'New', updatedAt: 9 },
      lists[1],
      lists[2],
    ]);
    expect(editLists(lists, { kind: 'archive', listId: 'c', size: 0 }, 9)[2]).toEqual({
      id: 'c',
      name: 'C',
      archiveSize: 0,
      updatedAt: 9,
    });
    expect(editLists(lists, { kind: 'open-privately', listId: 'b', on: true }, 9)[1]).toEqual({
      ...lists[1],
      openPrivately: true,
      updatedAt: 9,
    });
    expect(editLists(lists, { kind: 'move-up', listId: 'c' }, 9).map((l) => l.id)).toEqual([
      'a',
      'c',
      'b',
    ]);
    expect(
      editLists(lists, { kind: 'create', id: 'd', name: 'D', archiveSize: 50 }, 9).at(-1),
    ).toEqual({ id: 'd', name: 'D', archiveSize: 50, updatedAt: 9 });
  });

  it('changes nothing for a list that is gone or an edit that does not fit', () => {
    for (const edit of [
      { kind: 'rename', listId: 'gone', name: 'X' },
      { kind: 'rename', listId: 'a', name: '  ' },
      { kind: 'rename', listId: 'a', name: 'A' },
      { kind: 'archive', listId: 'a', size: -2 },
      { kind: 'archive', listId: 'a', size: 1.5 },
      { kind: 'move-up', listId: 'a' },
      { kind: 'create', id: 'a', name: 'Again', archiveSize: 50 },
      { kind: 'create', id: 'e', name: '', archiveSize: 50 },
    ] as const) {
      expect(editLists(lists, edit, 9)).toEqual(lists);
    }
    // Only a private list opens privately.
    const opened = editLists(lists, { kind: 'open-privately', listId: 'a', on: true }, 9);
    expect(opened[0]!.openPrivately).toBeUndefined();
  });
});

describe('lists that stop opening privately', () => {
  const vault = { id: 'vault', name: 'Vault', private: true, openPrivately: true };
  const main = { id: MAIN_LIST, name: 'Main' };
  const before = [main, vault];

  it('made public, or set to open in normal windows', () => {
    expect(stoppedOpeningPrivately(before, [main, { id: 'vault', name: 'Vault' }])).toEqual([
      'vault',
    ]);
    expect(
      stoppedOpeningPrivately(before, [main, { id: 'vault', name: 'Vault', private: true }]),
    ).toEqual(['vault']);
  });

  it('not when it keeps opening privately, starts to, is gone, or never did', () => {
    expect(stoppedOpeningPrivately(before, [main, { ...vault, name: 'New' }])).toEqual([]);
    expect(stoppedOpeningPrivately([main, { ...vault, openPrivately: false }], before)).toEqual([]);
    // A deleted list's windows go to the private windows (see deleting a list).
    expect(stoppedOpeningPrivately(before, [main])).toEqual([]);
    expect(stoppedOpeningPrivately([], [])).toEqual([]);
    // The private windows themselves always open privately.
    expect(stoppedOpeningPrivately(before, [...before, { id: 'private', name: '' }])).toEqual([]);
  });
});
