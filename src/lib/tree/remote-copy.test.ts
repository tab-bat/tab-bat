import { describe, expect, it } from 'vitest';
import { remoteCopy } from './remote-copy';
import { ROOT_ID, type TreeNode } from './types';

const remote: TreeNode[] = [
  { id: ROOT_ID, type: 'root', parentId: null, children: ['w'] },
  {
    id: 'w',
    type: 'window',
    parentId: ROOT_ID,
    children: ['t1', 't2'],
    chromeWindowId: 9,
    createdAt: 0,
  },
  {
    id: 't1',
    type: 'tab',
    parentId: 'w',
    children: [],
    chromeTabId: 90,
    url: 'https://a',
    title: 'A',
    pinned: false,
    active: true,
  },
  {
    id: 't2',
    type: 'tab',
    parentId: 'w',
    children: [],
    chromeTabId: null,
    url: 'https://b',
    title: 'B',
    pinned: false,
    active: false,
  },
] as TreeNode[];

describe("another device's entries as saved ones", () => {
  it('a window with its tabs, linked to nothing here', () => {
    const nodes = remoteCopy(remote, ['w'], 'Laptop', 5);
    expect(nodes[0]).toMatchObject({ id: ROOT_ID, children: ['w'] });
    expect(nodes.find((n) => n.id === 'w')).toMatchObject({ chromeWindowId: null });
    expect(nodes.find((n) => n.id === 't1')).toMatchObject({ chromeTabId: null });
  });

  it('tabs on their own go into a window named after the device', () => {
    const nodes = remoteCopy(remote, ['t2', 'gone'], 'Laptop', 5);
    const holder = nodes.find((n) => n.type === 'window')!;
    expect(holder).toMatchObject({ name: 'Laptop', children: ['t2'], createdAt: 5 });
    expect(nodes[0]!.children).toEqual([holder.id]);
  });

  it('a loop in the tree from elsewhere: each entry once, and it ends', () => {
    const looped = remote.map((node) => (node.id === 't2' ? { ...node, children: ['w'] } : node));
    expect(remoteCopy(looped, ['w', 't1'], 'Laptop', 5).map((node) => node.id)).toEqual([
      ROOT_ID,
      'w',
      't1',
      't2',
      'remote-loose',
    ]);
  });
});
