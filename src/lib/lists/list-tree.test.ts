import { describe, expect, it } from 'vitest';
import { listTree, listView, mergeList } from './list-tree';
import { Tree } from '../tree/tree';
import { ROOT_ID, type NodeId, type TabNode, type TreeNode, type ListId } from '../tree/types';
import { listId } from '../tree/test-tree';

const tab = (id: string) => ({
  id,
  type: 'tab' as const,
  chromeTabId: null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
});

function sample(): Tree {
  const tree = Tree.empty();
  const win = (id: string, listId: ListId) =>
    tree.insert({ id, type: 'window', chromeWindowId: null, createdAt: 0, listId }, ROOT_ID);
  win('a1', listId('a'));
  win('b1', listId('b'));
  win('a2', listId('a'));
  win('b2', listId('b'));
  tree.insert(tab('t1'), 'a1');
  tree.insert(tab('t2'), 't1');
  tree.insert(tab('t3'), 'a2');
  tree.insert(tab('u1'), 'b1');
  return tree;
}

/** A list as nested ids with titles, to compare. */
function shape(nodes: ReadonlyMap<NodeId, TreeNode>, id: NodeId = ROOT_ID): unknown[] {
  return (nodes.get(id)?.children ?? []).map((child) => {
    const node = nodes.get(child)!;
    const label = node.type === 'tab' ? `${child}:${node.title}` : child;
    return node.children.length > 0 ? [label, shape(nodes, child)] : label;
  });
}

describe('a list as a tree of its own', () => {
  it('shows only the list, with its entries on the top level', () => {
    const tree = sample();
    expect(shape(listView(tree, listId('a')))).toEqual([
      ['a1', [['t1:t1', ['t2:t2']]]],
      ['a2', ['t3:t3']],
    ]);
  });

  it('takes changes back without touching the other lists', () => {
    const tree = sample();
    const other = JSON.stringify(shape(listView(tree, listId('b'))));
    const sub = listTree(tree, listId('a'));
    sub.update<TabNode>('t1', { title: 'neu' });
    sub.move('t3', 'a1', 0);
    sub.insert(tab('t4'), 'a2');
    sub.remove('t2');
    sub.insert({ id: 'a3', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID, 0);
    sub.reorderChildren(ROOT_ID, ['a2', 'a3', 'a1']);
    const changes = mergeList(tree, listId('a'), sub);
    expect(changes).toBeGreaterThan(0);
    expect(shape(listView(tree, listId('a')))).toEqual(shape(sub.map));
    expect(JSON.stringify(shape(listView(tree, listId('b'))))).toEqual(other);
    expect(tree.require('a3').listId).toBe('a');
    // The list keeps its places on the top level; the other list's entries stay where they were.
    expect(tree.root.children.filter((id) => id.startsWith('b'))).toEqual(['b1', 'b2']);
    expect(mergeList(tree, listId('a'), listTree(tree, listId('a')))).toBe(0);
  });

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`any changes to a list come back whole (run ${seed})`, () => {
      let x = seed * 7919;
      const rand = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
      const tree = sample();
      const sub = listTree(tree, listId('a'));
      let n = 0;
      for (let step = 0; step < 40; step++) {
        const ids = [...sub.all()].map((node) => node.id).filter((id) => id !== ROOT_ID);
        const pick = () => ids[Math.floor(rand() * ids.length)]!;
        const roll = rand();
        if (roll < 0.35 || ids.length < 3) {
          const parent = ids.length > 0 && rand() < 0.7 ? pick() : ROOT_ID;
          sub.insert(
            parent === ROOT_ID
              ? { id: `n${n}`, type: 'window', chromeWindowId: null, createdAt: 0 }
              : tab(`n${n}`),
            parent,
          );
          n++;
        } else if (roll < 0.55) {
          sub.update(pick(), { collapsed: rand() < 0.5 });
        } else if (roll < 0.8) {
          const id = pick();
          const target = rand() < 0.3 ? ROOT_ID : pick();
          if (target !== id && !sub.descendantsOf(id).some((d) => d.id === target)) {
            sub.move(id, target, 0);
          }
        } else {
          sub.remove(pick());
        }
      }
      mergeList(tree, listId('a'), sub);
      expect(shape(listView(tree, listId('a')))).toEqual(shape(sub.map));
      expect(shape(listView(tree, listId('b')))).toEqual([['b1', ['u1:u1']], 'b2']);
    });
  }
});
