import { describe, expect, it } from 'vitest';
import { pairSplit, splitNeighbour } from './split';
import { Tree } from './tree';
import { ROOT_ID } from './types';

const tab = (id: string) => ({
  id,
  type: 'tab' as const,
  chromeTabId: Number(id.replace(/\D/g, '')),
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
});

/** t1 with t2 (its split partner), t3 and t4 below it; t5 after it. */
function setup() {
  const tree = Tree.empty();
  tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
  tree.insert(tab('t1'), 'w');
  tree.insert(tab('t2'), 't1');
  tree.insert(tab('t9'), 't2');
  tree.insert(tab('t3'), 't1');
  tree.insert(tab('t4'), 't1');
  tree.insert(tab('t5'), 'w');
  return tree;
}

const order = (tree: Tree) => tree.descendantsOf('w').map((n) => n.id);

describe('split view as a pair', () => {
  it('the second tab comes up next to the first, the order stays', () => {
    const tree = setup();
    const before = order(tree);
    expect(pairSplit(tree, 't2', 't1')).toBe(true);
    expect(tree.require('w').children).toEqual(['t1', 't2', 't5']);
    expect(tree.require('t1').children).toEqual([]);
    expect(tree.require('t2').children).toEqual(['t9', 't3', 't4']);
    expect(order(tree)).toEqual(before);
    expect(splitNeighbour(tree.map, 't1', 't2')).toBe('next');
    expect(splitNeighbour(tree.map, 't2', 't1')).toBe('previous');
  });

  it('neighbours already, or not first child: nothing changes', () => {
    const tree = setup();
    pairSplit(tree, 't1', 't2');
    expect(pairSplit(tree, 't1', 't2')).toBe(false);
    expect(pairSplit(tree, 't2', 't3')).toBe(false);
    expect(splitNeighbour(tree.map, 't1', 't5')).toBeUndefined();
  });
});
