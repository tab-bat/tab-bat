import { describe, expect, it } from 'vitest';
import {
  editLists,
  groupLists,
  listOf,
  listTargets,
  parkList,
  segmentOf,
  settleLists,
  shrunkArchives,
  stampAfter,
  topLevelIn,
  topLevelOf,
  unfinishedDeletions,
  validArchiveSize,
  unparkList,
  wholeList,
} from './lists';
import { MAX_AHEAD_MS } from '../limits';
import { Tree } from './tree';
import { MAIN_LIST, PRIVATE_LIST, ROOT_ID, type ListId } from './types';
import { hiddenBySections, newWindowIndex, sectionMembers } from './sections';
import { listId, TestTree } from './test-tree';

function sample(): Tree {
  const tree = Tree.empty();
  tree.insert({ id: 'w1', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
  tree.insert(
    { id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('home') },
    ROOT_ID,
  );
  tree.insert({ id: 's', type: 'separator', text: 'Work', listId: listId('work') }, ROOT_ID);
  tree.insert(
    { id: 'w3', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('work') },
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
    expect(topLevelIn(tree.map, listId('work'))).toEqual(['s', 'w3']);
    expect(topLevelIn(tree.map, MAIN_LIST)).toEqual(['w1']);
  });

  it('makes lists explicit on the top level and drops them below', () => {
    const tree = sample();
    tree.update('a', { listId: listId('stale') });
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
    expect(groupLists(tree, [MAIN_LIST, listId('work'), listId('home')])).toBe(true);
    expect(tree.root.children).toEqual(['w1', 's', 'w3', 'w2']);
    expect(groupLists(tree, [MAIN_LIST, listId('work'), listId('home')])).toBe(false);
    expect(segmentOf(tree.map, listId('work'))).toEqual({ start: 1, end: 3 });
    expect(
      segmentOf(tree.map, listId('empty'), [
        MAIN_LIST,
        listId('empty'),
        listId('work'),
        listId('home'),
      ]),
    ).toEqual({
      start: 1,
      end: 1,
    });
  });
});

describe('sections stay in their list', () => {
  it('a section ends where its list ends', () => {
    const tree = Tree.empty();
    const win = (id: string, listId: ListId) =>
      tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId }, ROOT_ID);
    tree.insert(
      { id: 's', type: 'separator', text: 'A', listId: listId('a'), collapsed: true },
      ROOT_ID,
    );
    win('a1', listId('a'));
    win('b1', listId('b'));
    win('b2', listId('b'));
    expect(sectionMembers(tree.map, 's')).toEqual(['a1']);
    expect([...hiddenBySections(tree.map)]).toEqual(['a1']);
    // New windows of b go to its end; of a, before its first section.
    expect(newWindowIndex(tree.map, listId('b'))).toBe(4);
    expect(newWindowIndex(tree.map, listId('a'))).toBe(0);
  });
});

describe('parking a list', () => {
  it('takes a list out and puts it back as it was', () => {
    const tree = sample();
    settleLists(tree);
    groupLists(tree, [MAIN_LIST, listId('home'), listId('work')]);
    const before = JSON.stringify(
      [...tree.all()].map((n) => [n.id, n.parentId, n.children]).sort(),
    );
    const parked = parkList(tree, listId('home'));
    expect(parked.top).toEqual(['w2']);
    expect(parked.nodes.map((n) => n.id)).toEqual(['w2', 'a', 'b']);
    expect(tree.get('a')).toBeUndefined();
    unparkList(tree, parked, [MAIN_LIST, listId('home'), listId('work')]);
    const after = JSON.stringify([...tree.all()].map((n) => [n.id, n.parentId, n.children]).sort());
    expect(after).toEqual(before);
  });
});

describe('unfinishedDeletions', () => {
  const lists = (...ids: string[]) => ids.map((id) => ({ id: listId(id), name: id }));

  it('finishes every list marked as deleting, still in the lists or not', () => {
    expect(
      unfinishedDeletions(
        [
          { listId: listId('a'), deleting: true },
          { listId: listId('b') },
          { listId: listId('c'), deleting: true },
        ],
        lists('a', 'b', 'home'),
      ),
    ).toEqual({ finish: ['a', 'c'], keep: [] });
  });

  it('nothing marked: nothing to do', () => {
    expect(unfinishedDeletions([{ listId: listId('a') }], lists('a'))).toEqual({
      finish: [],
      keep: [],
    });
  });

  it('keeps a marked list that is the only one left, finishes those already gone', () => {
    expect(
      unfinishedDeletions(
        [
          { listId: listId('a'), deleting: true },
          { listId: listId('gone'), deleting: true },
        ],
        lists('a'),
      ),
    ).toEqual({ finish: ['gone'], keep: ['a'] });
  });
});

describe('entries of lists that are not here', () => {
  it('go to the fallback list instead of staying invisible', () => {
    const tree = sample();
    settleLists(tree);
    expect(settleLists(tree, listId('home'), new Set([MAIN_LIST, listId('home')]))).toBe(2);
    expect(topLevelIn(tree.map, listId('work'))).toEqual([]);
    expect(topLevelIn(tree.map, listId('home'))).toEqual(['w2', 's', 'w3']);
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
      { id: listId('a'), name: 'A', archiveSize: 20 },
      { id: listId('b'), name: 'B', archiveSize: -1 },
      { id: listId('c'), name: 'C', archiveSize: 5 },
      { id: listId('d'), name: 'D', archiveSize: 5 },
    ];
    const after = [
      { id: listId('a'), name: 'A', archiveSize: 10 },
      { id: listId('b'), name: 'B', archiveSize: 500 },
      { id: listId('c'), name: 'C', archiveSize: -1 },
      { id: listId('d'), name: 'D renamed', archiveSize: 5 },
      { id: listId('new'), name: 'New', archiveSize: 0 },
    ];
    expect(shrunkArchives(before, after)).toEqual(['a', 'b']);
    expect(shrunkArchives(after, before)).toEqual(['c']);
  });
});

describe('editLists', () => {
  const lists = [
    { id: listId('a'), name: 'A', updatedAt: 1 },
    { id: listId('b'), name: 'B', updatedAt: 1, private: true },
    { id: listId('c'), name: 'C', updatedAt: 1 },
  ];

  it('changes only the list it is about, with the time of the change', () => {
    expect(editLists(lists, { kind: 'rename', listId: listId('a'), name: ' New ' }, 9)).toEqual([
      { id: listId('a'), name: 'New', updatedAt: 9 },
      lists[1],
      lists[2],
    ]);
    expect(editLists(lists, { kind: 'archive', listId: listId('c'), size: 0 }, 9)[2]).toEqual({
      id: 'c',
      name: 'C',
      archiveSize: 0,
      updatedAt: 9,
    });
    expect(
      editLists(lists, { kind: 'open-privately', listId: listId('b'), on: true }, 9)[1],
    ).toEqual({
      ...lists[1],
      openPrivately: true,
      updatedAt: 9,
    });
    expect(editLists(lists, { kind: 'move-up', listId: listId('c') }, 9).map((l) => l.id)).toEqual([
      'a',
      'c',
      'b',
    ]);
    expect(
      editLists(lists, { kind: 'create', id: listId('d'), name: 'D', archiveSize: 50 }, 9).at(-1),
    ).toEqual({ id: listId('d'), name: 'D', archiveSize: 50, updatedAt: 9 });
  });

  it('a change is newer than the description it changes, also one from a clock ahead', () => {
    const ahead = [{ id: listId('a'), name: 'A', updatedAt: 600, private: true }];
    for (const edit of [
      { kind: 'rename', listId: listId('a'), name: 'New' },
      { kind: 'archive', listId: listId('a'), size: 5 },
      { kind: 'open-privately', listId: listId('a'), on: true },
    ] as const) {
      expect(editLists(ahead, edit, 9)[0]!.updatedAt).toBe(601);
    }
  });

  it('stampAfter: now, or one past what it changes; a stamp beyond the bound counts as now', () => {
    expect(stampAfter(9, undefined)).toBe(9);
    expect(stampAfter(9, 3)).toBe(9);
    expect(stampAfter(9, 9)).toBe(10);
    expect(stampAfter(9, 600)).toBe(601);
    expect(stampAfter(9, 9 + MAX_AHEAD_MS)).toBe(10 + MAX_AHEAD_MS);
    expect(stampAfter(9, 10 + MAX_AHEAD_MS)).toBe(10);
  });

  it('changes nothing for a list that is gone or an edit that does not fit', () => {
    for (const edit of [
      { kind: 'rename', listId: listId('gone'), name: 'X' },
      { kind: 'rename', listId: listId('a'), name: '  ' },
      { kind: 'rename', listId: listId('a'), name: 'A' },
      { kind: 'archive', listId: listId('a'), size: -2 },
      { kind: 'archive', listId: listId('a'), size: 1.5 },
      { kind: 'move-up', listId: listId('a') },
      { kind: 'create', id: listId('a'), name: 'Again', archiveSize: 50 },
      { kind: 'create', id: listId('e'), name: '', archiveSize: 50 },
    ] as const) {
      expect(editLists(lists, edit, 9)).toEqual(lists);
    }
    // Only a private list opens privately.
    const opened = editLists(lists, { kind: 'open-privately', listId: listId('a'), on: true }, 9);
    expect(opened[0]!.openPrivately).toBeUndefined();
  });
});

describe('all windows of a list', () => {
  const WORK = listId('work');
  const HOME = listId('home');
  /** Main: a section with an open and a saved window, a note, and an archived window. */
  function lists() {
    const tree = new TestTree();
    tree.separator('s', ROOT_ID, { text: 'Section' });
    tree.window('open', { chromeWindowId: 1 });
    tree.tab('t1', 'open', { chromeTabId: 1 });
    tree.window('old', { archivedAt: 5 });
    tree.window('saved');
    tree.tab('t2', 'saved');
    tree.note('n', ROOT_ID);
    tree.window('w', { listId: WORK });
    return tree;
  }
  const active = [
    { id: MAIN_LIST, name: 'Main' },
    { id: WORK, name: 'Work' },
    { id: HOME, name: 'Home' },
  ];

  it('takes the entries on the top level outside the archive, in their order', () => {
    const { nodes } = lists();
    expect(wholeList(nodes, MAIN_LIST)).toEqual(['s', 'open', 'saved', 'n']);
    expect(wholeList(nodes, WORK)).toEqual(['w']);
    expect(wholeList(nodes, HOME)).toEqual([]);
  });

  it('offers the other active lists, never the one the entries are in', () => {
    const { nodes } = lists();
    const names = (ids: string[]) => listTargets(nodes, ids, active).map((list) => list.name);
    expect(names(['open', 'saved'])).toEqual(['Work', 'Home']);
    expect(names(['w'])).toEqual(['Main', 'Home']);
    // From two lists: each list can take those of the other.
    expect(names(['open', 'w'])).toEqual(['Main', 'Work', 'Home']);
  });

  it('offers nothing for a tab, the archive, an entry not there or nothing at all', () => {
    const { nodes } = lists();
    expect(listTargets(nodes, ['t1'], active)).toEqual([]);
    expect(listTargets(nodes, ['open', 't2'], active)).toEqual([]);
    expect(listTargets(nodes, ['old'], active)).toEqual([]);
    expect(listTargets(nodes, ['gone'], active)).toEqual([]);
    expect(listTargets(nodes, [], active)).toEqual([]);
  });

  it('never offers the private windows as a list to go to', () => {
    const { nodes } = lists();
    const withPrivate = [...active, { id: PRIVATE_LIST, name: '' }];
    expect(listTargets(nodes, ['open'], withPrivate).map((list) => list.id)).toEqual([WORK, HOME]);
  });
});
