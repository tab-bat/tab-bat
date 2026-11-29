import { describe, expect, it } from 'vitest';
import { listId } from '../tree/test-tree';
import { PRIVATE_LIST, ROOT_ID, type TreeNode } from '../tree/types';
import { nodesOfCopy } from './upgrade-copy';

const node = (id: string, children: string[] = [], more: object = {}): TreeNode =>
  ({ id, type: 'window', parentId: ROOT_ID, children, ...more }) as unknown as TreeNode;

describe('the entries of a copy kept before an upgrade', () => {
  it('the tree with the parked lists on its top level, as a backup holds them', () => {
    const nodes = nodesOfCopy({
      nodes: [node(ROOT_ID, ['a']), node('a', ['t']), node('t')],
      parked: [{ listId: listId('l'), top: ['p'], nodes: [node('p', [], { listId: 'l' })] }],
    });
    expect(nodes[0]).toMatchObject({ id: ROOT_ID, children: ['a', 'p'] });
    expect(nodes.map((n) => n.id)).toEqual([ROOT_ID, 'a', 't', 'p']);
  });

  it('never an entry of the private windows, nor anything below it', () => {
    const nodes = nodesOfCopy({
      nodes: [
        node(ROOT_ID, ['a', 'x']),
        node('a', ['y']),
        node('x', ['xt'], { listId: PRIVATE_LIST }),
        node('xt'),
        node('y', ['yt'], { listId: PRIVATE_LIST }),
        node('yt'),
      ],
      parked: [],
    });
    expect(nodes.map((n) => n.id)).toEqual([ROOT_ID, 'a']);
    expect(nodes[0]!.children).toEqual(['a']);
  });

  it('what is no entry is left out; without a root, one is made', () => {
    const nodes = nodesOfCopy({
      nodes: [null, 'x', { id: 1, children: [] }, { id: 'b', children: [2] }, node('a')],
      parked: [{ top: 'p' }, null, { top: [3], nodes: [] }, { top: ['q'], nodes: [{}, node('q')] }],
    });
    expect(nodes.map((n) => n.id)).toEqual([ROOT_ID, 'a', 'q']);
    expect(nodes[0]).toMatchObject({ type: 'root', parentId: null, children: ['q'] });
    expect(nodesOfCopy({})).toEqual([{ id: ROOT_ID, type: 'root', parentId: null, children: [] }]);
  });
});
