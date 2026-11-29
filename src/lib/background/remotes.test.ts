import { describe, expect, it } from 'vitest';
import { MAX_BACKUP_NODES, MAX_DEPTH } from '../limits';
import { deepChainNodes } from '../test/hostile';
import { ROOT_ID, type TreeNode } from '../tree/types';
import { readOnlyNodes } from './remotes';

const chain = (depth: number) => deepChainNodes(depth) as TreeNode[];

function deepest(nodes: readonly TreeNode[]): number {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  let max = 0;
  for (const node of nodes) {
    let depth = 0;
    for (let at = byId.get(node.id); at?.parentId; at = byId.get(at.parentId)) depth++;
    max = Math.max(max, depth);
  }
  return max;
}

describe('the nodes of a tree shown read only', () => {
  it('a sound tree stays as it is', () => {
    const { nodes, error } = readOnlyNodes(chain(3));
    expect(error).toBeUndefined();
    expect(nodes.map((node) => [node.id, node.parentId])).toEqual([
      [ROOT_ID, null],
      ['w', ROOT_ID],
      ['t0', 'w'],
      ['t1', 't0'],
      ['t2', 't1'],
    ]);
  });

  it('a chain 20,000 deep: every tab kept, none deeper than the bound', () => {
    const { nodes } = readOnlyNodes(chain(20_000));
    expect(nodes.filter((node) => node.type === 'tab')).toHaveLength(20_000);
    expect(deepest(nodes)).toBeLessThanOrEqual(MAX_DEPTH);
    // The lifted ones in a window "found again", with the same id each time.
    const found = nodes.find((node) => node.id === 'found-again');
    expect(found?.type).toBe('window');
    expect(readOnlyNodes(chain(20_000)).nodes.some((node) => node.id === 'found-again')).toBe(true);
  });

  it('a node from elsewhere with the id of the window "found again" is not replaced', () => {
    const nodes = chain(MAX_DEPTH + 5);
    nodes[2] = { ...nodes[2]!, id: 'found-again' };
    nodes[1] = { ...nodes[1]!, children: ['found-again'] };
    const shown = readOnlyNodes(nodes).nodes;
    expect(shown.filter((node) => node.type === 'tab')).toHaveLength(MAX_DEPTH + 5);
    expect(shown.find((node) => node.id === 'found-again')?.type).toBe('tab');
    expect(shown.find((node) => node.id === 'found-again-')?.type).toBe('window');
  });

  it('a loop from elsewhere is undone', () => {
    const nodes = chain(3);
    nodes[4] = { ...nodes[4]!, children: ['t0'] };
    expect(deepest(readOnlyNodes(nodes).nodes)).toBe(4);
  });

  it('more nodes than a backup may hold: an error of the tree, nothing shown', () => {
    const many = Array.from({ length: MAX_BACKUP_NODES + 1 }, () => ({ id: 'x' }) as TreeNode);
    const { nodes, error } = readOnlyNodes(many);
    expect(nodes).toEqual([]);
    expect(error).toBeTruthy();
  });
});
