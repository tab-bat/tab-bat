import { describe, expect, it } from 'vitest';
import { Tree } from './tree';
import { PRIVATE_LIST, ROOT_ID, type TabNode, type WindowNode } from './types';
import { listId } from './test-tree';

function windowNode(id: string): Omit<WindowNode, 'parentId' | 'children'> {
  return { id, type: 'window', chromeWindowId: 1, createdAt: 0 };
}

function tabNode(id: string): Omit<TabNode, 'parentId' | 'children'> {
  return {
    id,
    type: 'tab',
    chromeTabId: 1,
    url: `https://example.com/${id}`,
    title: id,
    pinned: false,
    active: false,
  };
}

/** Builds root > w1 > [t1, t2, t3]. */
function sampleTree(): Tree {
  const tree = Tree.empty();
  tree.insert(windowNode('w1'), ROOT_ID);
  tree.insert(tabNode('t1'), 'w1');
  tree.insert(tabNode('t2'), 'w1');
  tree.insert(tabNode('t3'), 'w1');
  tree.takeChanges();
  return tree;
}

describe('Tree', () => {
  it('inserts nodes in order and at an index', () => {
    const tree = sampleTree();
    tree.insert(tabNode('t0'), 'w1', 0);

    expect(tree.require('w1').children).toEqual(['t0', 't1', 't2', 't3']);
    expect(tree.require('t0').parentId).toBe('w1');
  });

  it('inserts many at once as one by one: below parents in the tree and new ones', () => {
    const one = sampleTree();
    one.insert(windowNode('w2'), ROOT_ID);
    one.insert(tabNode('a'), 'w1');
    one.insert(tabNode('b'), 'w2');
    one.insert(tabNode('c'), 'b');
    one.insert(tabNode('d'), 'w1');
    const all = sampleTree();
    all.insertAll([
      { node: windowNode('w2'), parentId: ROOT_ID },
      { node: tabNode('a'), parentId: 'w1' },
      { node: tabNode('b'), parentId: 'w2' },
      { node: tabNode('c'), parentId: 'b' },
      { node: tabNode('d'), parentId: 'w1' },
    ]);
    expect([...all.all()]).toEqual([...one.all()]);
    const changes = (tree: Tree) => {
      const { upserts, deletes, previous } = tree.takeChanges();
      return { upserts: upserts.map((n) => n.id).sort(), deletes, previous };
    };
    expect(changes(all)).toEqual(changes(one));
  });

  it('inserts none of many when one is there already or has no parent', () => {
    for (const entries of [
      [
        { node: tabNode('new'), parentId: 'w1' },
        { node: tabNode('t2'), parentId: 'w1' },
      ],
      [
        { node: tabNode('new'), parentId: 'w1' },
        { node: tabNode('new'), parentId: 'w1' },
      ],
      [
        { node: tabNode('new'), parentId: 'w1' },
        { node: tabNode('lost'), parentId: 'nowhere' },
      ],
    ]) {
      const tree = sampleTree();
      expect(() => tree.insertAll(entries)).toThrow();
      expect(tree.get('new')).toBeUndefined();
      expect(tree.require('w1').children).toEqual(['t1', 't2', 't3']);
      expect(tree.takeChanges().upserts).toEqual([]);
    }
  });

  it('supports tabs as children of tabs', () => {
    const tree = sampleTree();
    tree.insert(tabNode('child'), 't1');

    expect(tree.descendantsOf('w1').map((n) => n.id)).toEqual(['t1', 'child', 't2', 't3']);
  });

  it('removes a node with all descendants', () => {
    const tree = sampleTree();
    tree.insert(tabNode('child'), 't1');
    tree.takeChanges();

    tree.remove('t1');

    expect(tree.require('w1').children).toEqual(['t2', 't3']);
    expect(tree.get('child')).toBeUndefined();
    const changes = tree.takeChanges();
    expect(changes.deletes.sort()).toEqual(['child', 't1']);
    expect(changes.upserts.map((n) => n.id)).toEqual(['w1']);
  });

  it('tells the list of everything removed, also what hung below something removed first', () => {
    const tree = Tree.empty();
    tree.insert({ ...windowNode('w'), listId: PRIVATE_LIST }, ROOT_ID);
    tree.insert(tabNode('a'), 'w');
    tree.insert(tabNode('b'), 'a');
    tree.insert(tabNode('c'), 'b');
    tree.takeChanges();
    tree.remove('w');
    for (const lists of [tree.pendingChanges().lists, tree.takeChanges().lists]) {
      expect(['w', 'a', 'b', 'c'].map((id) => lists.get(id))).toEqual(Array(4).fill(PRIVATE_LIST));
    }
  });

  it('moves a node to another parent', () => {
    const tree = sampleTree();
    tree.insert(windowNode('w2'), ROOT_ID);

    tree.move('t2', 'w2');

    expect(tree.require('w1').children).toEqual(['t1', 't3']);
    expect(tree.require('w2').children).toEqual(['t2']);
    expect(tree.require('t2').parentId).toBe('w2');
  });

  it('refuses to move a node into its own subtree', () => {
    const tree = sampleTree();
    tree.insert(tabNode('child'), 't1');

    expect(() => tree.move('t1', 'child')).toThrow();
  });

  it('reorders children but keeps the same set', () => {
    const tree = sampleTree();
    tree.reorderChildren('w1', ['t3', 't1', 't2']);

    expect(tree.require('w1').children).toEqual(['t3', 't1', 't2']);
    expect(() => tree.reorderChildren('w1', ['t1', 't2'])).toThrow();
  });

  it('records only real changes', () => {
    const tree = sampleTree();

    expect(tree.update<TabNode>('t1', { title: 't1' })).toBe(false);
    expect(tree.takeChanges().upserts).toEqual([]);

    expect(tree.update<TabNode>('t1', { title: 'New' })).toBe(true);
    expect(tree.takeChanges().upserts.map((n) => n.id)).toEqual(['t1']);
  });

  it('keeps nodes immutable', () => {
    const tree = sampleTree();
    const before = tree.require('t1') as TabNode;

    tree.update<TabNode>('t1', { title: 'New' });

    expect(before.title).toBe('t1');
    expect(tree.require('t1')).not.toBe(before);
  });

  it('restores from stored nodes', () => {
    const tree = sampleTree();
    const restored = Tree.fromNodes([...tree.all()]);

    expect(restored.descendantsOf(ROOT_ID).map((n) => n.id)).toEqual(['w1', 't1', 't2', 't3']);
  });

  it('undoes changes by restoring the previous versions', () => {
    const tree = sampleTree();
    tree.insert(tabNode('child'), 't1');
    tree.takeChanges();

    tree.remove('t1');
    tree.insert(tabNode('t4'), 'w1');
    tree.update<TabNode>('t2', { title: 'New' });
    const { previous } = tree.takeChanges();

    tree.restore(previous);

    expect(tree.descendantsOf(ROOT_ID).map((n) => n.id)).toEqual(['w1', 't1', 'child', 't2', 't3']);
    expect((tree.require('t2') as TabNode).title).toBe('t2');
  });

  it('a node put back before the changes are taken is saved, not deleted', () => {
    const tree = sampleTree();
    tree.takeChanges();
    tree.remove('t1');
    // Put back within the same changes (a step that failed half way is taken back).
    tree.restore(tree.pendingChanges().previous);
    const changes = tree.takeChanges();
    expect(changes.deletes).not.toContain('t1');
    expect(changes.upserts.map((n) => n.id)).toContain('t1');
  });

  it('repairs links when later changes overlap with an undo', () => {
    const tree = sampleTree();
    tree.remove('t1');
    const { previous } = tree.takeChanges();
    // Something else happens before the undo: a new tab arrives in the same window.
    tree.insert(tabNode('late'), 'w1');
    tree.takeChanges();

    tree.restore(previous);

    expect(tree.require('w1').children).toEqual(['t1', 't2', 't3', 'late']);
  });
});

describe('a damaged tree is healed, nothing thrown away', () => {
  const tab = (id: string) => ({
    id,
    type: 'tab' as const,
    chromeTabId: null,
    url: `https://${id}`,
    title: id,
    pinned: false,
    active: false,
  });
  const reachable = (tree: Tree) =>
    new Set([ROOT_ID, ...tree.descendantsOf(ROOT_ID).map((n) => n.id)]);
  const allReachable = (tree: Tree) => [...tree.all()].every((n) => reachable(tree).has(n.id));

  it('undo of a note that got a tab below it meanwhile: the tab goes up, not away', () => {
    const tree = Tree.empty();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
    tree.insert(tab('t1'), 'w');
    tree.takeChanges();
    tree.insert({ id: 'n', type: 'note', text: 'Note' }, 'w');
    const step = tree.takeChanges().previous;
    // Not part of the step: the tab is dragged below the note.
    tree.move('t1', 'n');
    tree.takeChanges();
    expect(() => tree.restore(step)).not.toThrow();
    expect(tree.get('n')).toBeUndefined();
    expect(tree.get('t1')?.parentId).toBe('w');
    expect(allReachable(tree)).toBe(true);
  });

  it('undo of a window that got tabs meanwhile: they go to "found again"', () => {
    const tree = Tree.empty();
    tree.takeChanges();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    const step = tree.takeChanges().previous;
    tree.insert(tab('t1'), 'w');
    tree.takeChanges();
    tree.restore(step);
    const holder = tree.get(tree.get('t1')!.parentId!);
    expect(holder?.type).toBe('window');
    expect(allReachable(tree)).toBe(true);
  });

  const node = (n: Record<string, unknown>) => n as never;

  it('loading: no root, an orphan, a missing child, a cycle', () => {
    const tree = Tree.fromNodes([
      node({
        id: 'w',
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        parentId: ROOT_ID,
        children: ['t1', 'gone'],
      }),
      node({ ...tab('t1'), parentId: 'w', children: [] }),
      node({ ...tab('orphan'), parentId: 'nowhere', children: [] }),
      node({ ...tab('c1'), parentId: 'c2', children: ['c2'] }),
      node({ ...tab('c2'), parentId: 'c1', children: ['c1'] }),
    ]);
    const moved = tree.heal();
    expect(moved).toBeGreaterThan(0);
    for (const id of ['w', 't1', 'orphan', 'c1', 'c2']) expect(tree.get(id)).toBeDefined();
    expect(tree.get('w')!.children).toEqual(['t1']);
    expect(allReachable(tree)).toBe(true);
    expect(tree.descendantsOf(ROOT_ID).length).toBe(tree.map.size - 1);
  });

  it('undo never puts a node into another list: a private tab whose window is gone', () => {
    const tree = Tree.empty();
    tree.insert({ ...windowNode('main'), listId: listId('main') }, ROOT_ID);
    tree.insert({ ...windowNode('w'), listId: listId('private') }, ROOT_ID);
    tree.insert(tab('parent'), 'w');
    tree.insert(tab('child'), 'parent');
    tree.takeChanges();
    // The child closed (the step), then the private window with the parent.
    tree.remove('child');
    const step = tree.takeChanges();
    tree.remove('w');
    tree.takeChanges();
    tree.restore(step.previous, step.lists);
    const holder = tree.get(tree.get('parent')!.parentId!)!;
    expect(holder.type).toBe('window');
    expect(holder.parentId).toBe(ROOT_ID);
    expect(holder.listId).toBe('private');
    expect(tree.get('child')!.parentId).toBe('parent');
    expect(allReachable(tree)).toBe(true);
  });

  it('the record of a restore has a list for every node it moves out of a window it removes', () => {
    const tree = Tree.empty();
    tree.insert({ ...windowNode('old'), listId: listId('main') }, ROOT_ID);
    tree.insert(tab('a'), 'old');
    tree.insert(tab('b'), 'old');
    tree.takeChanges();
    // The step: a new window in another list, and "a" moved into it.
    tree.insert({ ...windowNode('new'), listId: listId('work') }, ROOT_ID);
    tree.move('a', 'new');
    const step = tree.takeChanges();
    tree.restore(step.previous, step.lists);
    expect(tree.get('a')!.parentId).toBe('old');
    const undone = tree.takeChanges();
    // What redo needs: where each was before the undo, also "a", whose window it removed.
    expect(undone.lists.get('a')).toBe('work');
    expect(undone.lists.get('new')).toBe('work');
    expect(undone.lists.get('old')).toBe('main');
    // Only nodes that changed are in the record.
    expect(undone.lists.has('b')).toBe(false);
    expect([...undone.lists.keys()].every((id) => undone.previous.has(id))).toBe(true);
  });

  it('a stray goes to its old ancestor only while that is in the same list', () => {
    const tree = Tree.fromNodes([
      node({ id: ROOT_ID, type: 'root', parentId: null, children: ['w'] }),
      node({ ...windowNode('w'), parentId: ROOT_ID, children: ['a'], listId: 'main' }),
      node({ ...tab('a'), parentId: 'w', children: [] }),
      node({ ...tab('x'), parentId: 'gone', children: [] }),
      node({ ...tab('y'), parentId: 'gone', children: [] }),
    ]);
    // Both hung below "gone", which hung below "a"; "x" was in another list.
    tree.repair(new Map([['gone', 'a']]), new Map([['x', listId('private')]]));
    expect(tree.get('y')!.parentId).toBe('a');
    const holder = tree.get(tree.get('x')!.parentId!)!;
    expect(holder.listId).toBe('private');
    expect(holder.id).not.toBe('w');
  });

  it('a window or section of a known list goes to the top level in that list', () => {
    const tree = Tree.fromNodes([
      node({ id: ROOT_ID, type: 'root', parentId: null, children: [] }),
      node({ ...windowNode('w'), parentId: 'gone', children: [] }),
      node({ id: 's', type: 'separator', parentId: 'gone', children: [] }),
    ]);
    tree.heal(
      new Map([
        ['w', listId('private')],
        ['s', listId('private')],
      ]),
    );
    expect(tree.root.children).toEqual(['w', 's']);
    expect(tree.get('w')!.listId).toBe('private');
    expect(tree.get('s')!.listId).toBe('private');
  });

  it('a sound tree is left as it is', () => {
    const tree = Tree.empty();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    tree.insert(tab('t1'), 'w');
    expect(tree.heal()).toBe(0);
  });
});

describe('undo keeps every node reachable', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    it(`after random steps (run ${seed})`, () => {
      let x = seed;
      const rand = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
      const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)]!;
      const tree = Tree.empty();
      let n = 0;
      const step = () => {
        const nodes = [...tree.all()].filter((node) => node.id !== ROOT_ID);
        const windows = nodes.filter((node) => node.type === 'window');
        const op = rand();
        if (op < 0.25 || windows.length === 0) {
          tree.insert(
            { id: `w${n++}`, type: 'window', chromeWindowId: null, createdAt: 0 },
            ROOT_ID,
          );
        } else if (op < 0.55) {
          const parent = pick(nodes.filter((node) => node.type !== 'separator'));
          tree.insert(
            parent.type === 'window' || rand() < 0.5
              ? {
                  id: `t${n++}`,
                  type: 'tab',
                  chromeTabId: null,
                  url: 'u',
                  title: 't',
                  pinned: false,
                  active: false,
                }
              : { id: `n${n++}`, type: 'note', text: 'x' },
            parent.id,
          );
        } else if (op < 0.85) {
          const child = pick(nodes.filter((node) => node.type !== 'window'));
          const target = pick(windows);
          if (child && !tree.descendantsOf(child.id).some((d) => d.id === target.id))
            tree.move(child.id, target.id);
        } else if (nodes.length > 0) {
          tree.remove(pick(nodes).id);
        }
      };
      for (let i = 0; i < 10; i++) step();
      tree.takeChanges();
      for (let i = 0; i < 5; i++) step();
      const undo = tree.takeChanges().previous;
      for (let i = 0; i < 10; i++) step();
      tree.takeChanges();
      const before = new Set([...tree.all()].map((node) => node.id));
      tree.restore(undo);
      const reachable = new Set([ROOT_ID, ...tree.descendantsOf(ROOT_ID).map((node) => node.id)]);
      for (const node of tree.all()) expect(reachable.has(node.id)).toBe(true);
      // Only what the step made goes; everything else is still there.
      for (const id of before) {
        if (undo.get(id) === null) continue;
        expect(tree.get(id)).toBeDefined();
      }
    });
  }
});
