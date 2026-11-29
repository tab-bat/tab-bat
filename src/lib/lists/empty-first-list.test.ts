import { describe, expect, it } from 'vitest';
import type { ListStatus } from '../settings';
import { listId } from '../tree/test-tree';
import type { NodeId, TabNode, TreeNode, WindowNode } from '../tree/types';
import { firstListStep, type FirstListInput } from './empty-first-list';

const id = (value: string) => value as NodeId;

const tab = (key: string, parent: string, extra: Partial<TabNode> = {}): TabNode => ({
  id: id(key),
  type: 'tab',
  parentId: id(parent),
  children: [],
  chromeTabId: 1,
  url: `https://example.com/${key}`,
  title: key,
  pinned: false,
  active: false,
  ...extra,
});

const window = (key: string, list: string, extra: Partial<WindowNode> = {}): WindowNode => ({
  id: id(key),
  type: 'window',
  parentId: id('root'),
  children: [],
  chromeWindowId: 1,
  createdAt: 0,
  listId: listId(list),
  ...extra,
});

/** A tree of these nodes; the root holds the windows (and other top entries) in order. */
function treeOf(...nodes: TreeNode[]): Map<NodeId, TreeNode> {
  const map = new Map<NodeId, TreeNode>(nodes.map((n) => [n.id, structuredClone(n)]));
  const root: TreeNode = { id: id('root'), type: 'root', parentId: null, children: [] };
  map.set(root.id, root);
  for (const node of map.values()) {
    if (node.parentId) map.get(node.parentId)!.children.push(node.id);
  }
  return map;
}

/**
 * After moving: the store version's first list holds the browser's open window, untouched;
 * the import made "Work" with a saved window in it.
 */
const base: FirstListInput = {
  lists: [
    { id: listId('main'), name: 'Meine Liste', archiveSize: 20 },
    { id: listId('work'), name: 'Work', archiveSize: 20 },
  ],
  statusOf: () => 'active',
  parked: () => false,
  isPrivate: () => false,
  defaultNames: ['My list', 'Meine Liste'],
  made: [listId('work')],
  nodes: treeOf(
    window('open', 'main'),
    tab('t1', 'open'),
    tab('t2', 't1'),
    window('saved', 'work', { chromeWindowId: null }),
    tab('s1', 'saved', { chromeTabId: null }),
  ),
  storageInUse: false,
};

const reasonOf = (input: FirstListInput) => {
  const step = firstListStep(input);
  return step.take ? 'taken' : step.reason;
};

describe('the first list of a fresh install after an import', () => {
  it('all conditions hold: the imported list takes its place, the open window goes along', () => {
    expect(firstListStep(base)).toEqual({ take: true, into: 'work', move: ['open'] });
  });

  it('without any window in it, nothing moves', () => {
    const nodes = treeOf(
      window('saved', 'work', { chromeWindowId: null }),
      tab('s1', 'saved', { chromeTabId: null }),
    );
    expect(firstListStep({ ...base, nodes })).toEqual({ take: true, into: 'work', move: [] });
  });

  it('with its name empty (never named) it is still the first list as made', () => {
    const lists = [{ id: listId('main'), name: '' }, base.lists[1]!];
    expect(reasonOf({ ...base, lists })).toBe('taken');
  });

  it('no list with the first list id: nothing to do', () => {
    expect(reasonOf({ ...base, lists: base.lists.slice(1) })).toBe('no-first-list');
  });

  it('a first list not loaded here, or parked, stays', () => {
    const status = (value: ListStatus) => (l: string) => (l === 'main' ? value : 'active');
    expect(reasonOf({ ...base, statusOf: status('passive') })).toBe('not-active');
    expect(reasonOf({ ...base, statusOf: status('unloaded') })).toBe('not-active');
    expect(reasonOf({ ...base, parked: (l) => l === 'main' })).toBe('not-active');
  });

  it('a private first list stays', () => {
    expect(reasonOf({ ...base, isPrivate: (l) => l === 'main' })).toBe('private');
    const lists = [{ ...base.lists[0]!, private: true }, base.lists[1]!];
    expect(reasonOf({ ...base, lists })).toBe('private');
    const opens = [{ ...base.lists[0]!, openPrivately: true }, base.lists[1]!];
    expect(reasonOf({ ...base, lists: opens })).toBe('private');
  });

  it('a renamed first list stays', () => {
    const lists = [{ ...base.lists[0]!, name: 'Home' }, base.lists[1]!];
    expect(reasonOf({ ...base, lists })).toBe('renamed');
  });

  it('with a storage location here (or a record from one), it stays', () => {
    expect(reasonOf({ ...base, storageInUse: true })).toBe('storage');
  });

  it('any entry of the user in it keeps it', () => {
    const cases: Record<string, TreeNode[]> = {
      'a saved window': [window('w', 'main', { chromeWindowId: null })],
      'an archived window': [window('w', 'main', { chromeWindowId: null, archivedAt: 1 })],
      'a named open window': [window('w', 'main', { name: 'Mine' })],
      'a starred open window': [window('w', 'main', { favoriteAt: 1 })],
      'an open window opened tab by tab': [window('w', 'main', { locked: true })],
      'an open window with next on close': [window('w', 'main', { nextOnClose: 'order' })],
      'a folded open window': [window('w', 'main', { collapsed: true })],
      'a window closing': [window('w', 'main', { closingSince: 1 })],
      'a saved tab in an open window': [window('w', 'main'), tab('x', 'w', { chromeTabId: null })],
      'a tab with a note': [window('w', 'main'), tab('x', 'w', { note: 'mine' })],
      'a starred tab': [window('w', 'main'), tab('x', 'w', { favoriteAt: 1 })],
      'a kept tab': [window('w', 'main'), tab('x', 'w', { keptAt: 1 })],
      'a folded tab': [window('w', 'main'), tab('x', 'w', { collapsed: true })],
      'a note in an open window': [
        window('w', 'main'),
        { id: id('n'), type: 'note', text: 'x', parentId: id('w'), children: [] },
      ],
      'a note on the top level': [
        {
          id: id('n'),
          type: 'note',
          text: 'x',
          parentId: id('root'),
          children: [],
          listId: listId('main'),
        },
      ],
      'a section': [
        {
          id: id('s'),
          type: 'separator',
          text: 'x',
          parentId: id('root'),
          children: [],
          listId: listId('main'),
        } as TreeNode,
      ],
      'a window without a list id (older entries are the first list)': [
        { ...window('w', 'main', { chromeWindowId: null }), listId: undefined },
      ],
    };
    for (const [name, nodes] of Object.entries(cases)) {
      const tree = treeOf(...nodes, window('saved', 'work', { chromeWindowId: null }));
      expect(reasonOf({ ...base, nodes: tree }), name).toBe('not-empty');
    }
  });

  it('a child named in a window that is not in the tree keeps it', () => {
    const nodes = treeOf(window('w', 'main'), window('saved', 'work', { chromeWindowId: null }));
    (nodes.get(id('w')) as WindowNode).children.push(id('gone'));
    expect(reasonOf({ ...base, nodes })).toBe('not-empty');
  });

  it('it stays unless the import made a list that is active, normal and holds entries', () => {
    expect(reasonOf({ ...base, made: [] })).toBe('no-imported-list');
    expect(reasonOf({ ...base, made: [listId('main')] })).toBe('no-imported-list');
    const status = (l: string): ListStatus => (l === 'work' ? 'passive' : 'active');
    expect(reasonOf({ ...base, statusOf: status })).toBe('no-imported-list');
    expect(reasonOf({ ...base, parked: (l) => l === 'work' })).toBe('no-imported-list');
    expect(reasonOf({ ...base, isPrivate: (l) => l === 'work' })).toBe('no-imported-list');
    const lists = [base.lists[0]!, { ...base.lists[1]!, private: true }];
    expect(reasonOf({ ...base, lists })).toBe('no-imported-list');
    const empty = treeOf(window('open', 'main'), tab('t1', 'open'));
    expect(reasonOf({ ...base, nodes: empty })).toBe('no-imported-list');
    // Made by the import, but gone from the lists since.
    expect(reasonOf({ ...base, lists: base.lists.slice(0, 1) })).toBe('no-imported-list');
  });

  it('the first imported list that fits takes the place, in the order of the lists', () => {
    const lists = [
      base.lists[0]!,
      { id: listId('vault'), name: 'Vault', private: true },
      { id: listId('home'), name: 'Home' },
      base.lists[1]!,
    ];
    const nodes = treeOf(
      window('v', 'vault', { chromeWindowId: null }),
      window('h', 'home', { chromeWindowId: null }),
      window('saved', 'work', { chromeWindowId: null }),
    );
    const made = [listId('work'), listId('vault'), listId('home')];
    expect(firstListStep({ ...base, lists, nodes, made })).toMatchObject({ into: 'home' });
  });
});
