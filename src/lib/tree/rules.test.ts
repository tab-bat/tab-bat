import { describe, expect, it } from 'vitest';
import { canContain, canMove, canPlaceNew, placeBelow, windowOf, type DropPosition } from './rules';
import { Tree } from './tree';
import { ROOT_ID, type TreeNode } from './types';

/**
 *     w1 (window)
 *       g (group)
 *         t1 (tab)
 *           t2 (tab)
 *       n (note)
 *     w2 (window, collapsed)
 *       t3 (tab)
 *     s (separator, a section heading)
 *     top (note on the top level)
 *     w3 (window, empty)
 */
function sample(): Tree {
  const tree = Tree.empty();
  const tab = (id: string) =>
    ({
      id,
      type: 'tab',
      chromeTabId: null,
      url: `https://${id}`,
      title: id,
      pinned: false,
      active: false,
    }) as const;
  tree.insert({ id: 'w1', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
  tree.insert({ id: 'g', type: 'group', chromeGroupId: null, title: 'G', color: 'blue' }, 'w1');
  tree.insert(tab('t1'), 'g');
  tree.insert(tab('t2'), 't1');
  tree.insert({ id: 'n', type: 'note', text: 'N' }, 'w1');
  tree.insert(
    { id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0, collapsed: true },
    ROOT_ID,
  );
  tree.insert(tab('t3'), 'w2');
  tree.insert({ id: 's', type: 'separator', text: 'S' }, ROOT_ID);
  tree.insert({ id: 'top', type: 'note', text: 'Top' }, ROOT_ID);
  tree.insert({ id: 'w3', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
  return tree;
}

describe('which node may go where', () => {
  const tree = sample();
  const nodes = tree.map;
  const node = (id: string) => tree.require(id);

  it('windowOf follows the parents up', () => {
    expect(windowOf(nodes, 't2')?.id).toBe('w1');
    expect(windowOf(nodes, 'w2')?.id).toBe('w2');
    expect(windowOf(nodes, 'top')).toBeUndefined();
    expect(windowOf(nodes, 'nothing')).toBeUndefined();
  });

  it('windowOf gives up on parents that go round in a circle (a damaged tree)', () => {
    const looped = new Map(nodes);
    const t1 = nodes.get('t1')!;
    const t2 = nodes.get('t2')!;
    looped.set('t1', { ...t1, parentId: 't2' });
    looped.set('t2', { ...t2, parentId: 't1' });
    expect(windowOf(looped, 't2')).toBeUndefined();
  });

  const contain: [string, string, boolean][] = [
    // [parent, child, allowed]
    [ROOT_ID, 'w2', true],
    ['w1', 'w2', false],
    ['w1', 'g', true],
    ['t3', 'g', false],
    [ROOT_ID, 'g', false],
    ['w2', 't1', true],
    ['n', 't3', true],
    [ROOT_ID, 't3', false],
    ['top', 't3', false],
    ['s', 'top', false],
    ['s', 't3', false],
    [ROOT_ID, 'n', true],
    ['t3', 'n', true],
    // A note holding a tab is bound to windows like the tab.
    [ROOT_ID, 't1', false],
    ['nothing', 'n', false],
  ];
  it.each(contain)('canContain(%s, %s) is %s', (parent, child, allowed) => {
    expect(canContain(nodes, parent, node(child))).toBe(allowed);
  });

  it('a root is nowhere a child', () => {
    expect(canContain(nodes, 'w1', tree.root as TreeNode)).toBe(false);
  });

  const move: [string, string, DropPosition, boolean][] = [
    // [node, target, position, allowed]
    ['t3', 't1', 'after', true],
    ['t3', 't1', 'inside', true],
    // Never into itself or anything below it.
    ['t1', 't1', 'inside', false],
    ['t1', 't2', 'inside', false],
    ['t1', 't2', 'after', false],
    ['w1', 't2', 'before', false],
    ['g', 't1', 'inside', false],
    // A window into a window is a merge; beside a top-level entry it stays on the top level.
    ['w2', 'w1', 'inside', true],
    ['w2', 'top', 'after', true],
    ['w2', 't1', 'after', false],
    // A tab never on the top level.
    ['t3', 'top', 'before', false],
    ['t3', 'top', 'inside', false],
    ['t3', 'w3', 'inside', true],
    // A section moves as a whole and stays on the top level.
    ['s', 'w1', 'after', true],
    ['s', 'w1', 'inside', false],
    ['s', 't1', 'after', false],
    ['top', 'w3', 'inside', true],
    [ROOT_ID, 'w1', 'inside', false],
    ['w1', ROOT_ID, 'inside', false],
    ['nothing', 'w1', 'inside', false],
  ];
  it.each(move)('canMove(%s, %s, %s) is %s', (id, target, position, allowed) => {
    expect(canMove(nodes, id, target, position)).toBe(allowed);
  });

  it('a section heading moved alone is a separator like any other', () => {
    expect(canMove(nodes, 's', 't1', 'after', { alone: true })).toBe(true);
    expect(canMove(nodes, 's', 'w1', 'inside', { alone: true })).toBe(true);
  });

  const placeNew: ['tab' | 'window', string, DropPosition, boolean][] = [
    ['tab', 't1', 'after', true],
    ['tab', 'w3', 'inside', true],
    ['tab', 'w1', 'after', false],
    ['tab', 'top', 'inside', false],
    ['tab', 's', 'inside', false],
    ['window', 'w1', 'after', true],
    ['window', 'top', 'before', true],
    ['window', 'w1', 'inside', true],
    ['window', 'top', 'inside', false],
    ['window', 't1', 'after', false],
    ['tab', ROOT_ID, 'inside', false],
    ['window', 'nothing', 'after', false],
  ];
  it.each(placeNew)('canPlaceNew(%s, %s, %s) is %s', (type, target, position, allowed) => {
    expect(canPlaceNew(nodes, type, target, position)).toBe(allowed);
  });

  it('placeBelow: first child of an expanded row with children, else right after it', () => {
    expect(placeBelow(nodes, 'w1')).toEqual({ parentId: 'w1', index: 0 });
    expect(placeBelow(nodes, 'w2')).toEqual({ parentId: ROOT_ID, index: 2 });
    expect(placeBelow(nodes, 'n')).toEqual({ parentId: 'w1', index: 2 });
    expect(placeBelow(nodes, 't2')).toEqual({ parentId: 't1', index: 1 });
    expect(placeBelow(nodes, 's')).toEqual({ parentId: ROOT_ID, index: 3 });
    expect(placeBelow(nodes, undefined)).toEqual({ parentId: ROOT_ID, index: 0 });
    expect(placeBelow(nodes, 'nothing')).toEqual({ parentId: ROOT_ID, index: 0 });
  });
});
