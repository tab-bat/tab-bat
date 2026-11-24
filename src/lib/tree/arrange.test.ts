import { describe, expect, it } from 'vitest';
import { edgeTarget, flattenMoves } from './arrange';
import { ROOT_ID, type NodeId, type TreeNode } from './types';

function tree(entries: [NodeId, TreeNode['type'], NodeId | null, NodeId[]][]) {
  return new Map(
    entries.map(([id, type, parentId, children]) => [
      id,
      { id, type, parentId, children, chromeWindowId: null } as unknown as TreeNode,
    ]),
  );
}

describe('flattenMoves', () => {
  // Window w: a (with b, which has c), group g (with d, which has e), f.
  const nodes = tree([
    [ROOT_ID, 'root', null, ['w']],
    ['w', 'window', ROOT_ID, ['a', 'g', 'f']],
    ['a', 'tab', 'w', ['b']],
    ['b', 'tab', 'a', ['c']],
    ['c', 'note', 'b', []],
    ['g', 'group', 'w', ['d']],
    ['d', 'tab', 'g', ['e']],
    ['e', 'tab', 'd', []],
    ['f', 'tab', 'w', []],
  ]);

  it('brings everything nested in a window up to its level, groups flattened inside', () => {
    expect(flattenMoves(nodes, 'w')).toEqual([
      { nodeId: 'b', targetId: 'a', position: 'after' },
      { nodeId: 'c', targetId: 'b', position: 'after' },
      { nodeId: 'e', targetId: 'd', position: 'after' },
    ]);
  });

  it('brings the descendants of a tab up right after it', () => {
    expect(flattenMoves(nodes, 'a')).toEqual([
      { nodeId: 'b', targetId: 'a', position: 'after' },
      { nodeId: 'c', targetId: 'b', position: 'after' },
    ]);
  });

  it('has nothing to do for a flat window', () => {
    const flat = tree([
      [ROOT_ID, 'root', null, ['w']],
      ['w', 'window', ROOT_ID, ['a', 'b']],
      ['a', 'tab', 'w', []],
      ['b', 'tab', 'w', []],
    ]);
    expect(flattenMoves(flat, 'w')).toEqual([]);
  });
});

describe('edgeTarget', () => {
  const nodes = tree([
    [ROOT_ID, 'root', null, ['s', 'w1', 'w2', 'w3', 'x']],
    ['s', 'separator', ROOT_ID, []],
    ['w1', 'window', ROOT_ID, ['a', 'b', 'c']],
    ['w2', 'window', ROOT_ID, []],
    ['w3', 'window', ROOT_ID, []],
    ['x', 'window', ROOT_ID, []],
    ['a', 'tab', 'w1', []],
    ['b', 'tab', 'w1', []],
    ['c', 'tab', 'w1', []],
  ]);
  (nodes.get('x') as { archivedAt?: number }).archivedAt = 1;

  it('puts a window before everything on the top level', () => {
    expect(edgeTarget(nodes, ['w2'], 'start')).toEqual({ targetId: 's', position: 'before' });
  });

  it('puts a window at the end of the main list, before the archive', () => {
    expect(edgeTarget(nodes, ['w1'], 'end')).toEqual({ targetId: 'w3', position: 'after' });
  });

  it('moves tabs within their window', () => {
    expect(edgeTarget(nodes, ['c'], 'start')).toEqual({ targetId: 'a', position: 'before' });
    expect(edgeTarget(nodes, ['a', 'b'], 'end')).toEqual({ targetId: 'c', position: 'after' });
  });

  it('does nothing when they are there already', () => {
    expect(edgeTarget(nodes, ['a'], 'start')).toBeUndefined();
    expect(edgeTarget(nodes, ['b', 'c'], 'end')).toBeUndefined();
    expect(edgeTarget(nodes, ['w3'], 'end')).toBeUndefined();
  });
});
