import { describe, expect, it } from 'vitest';
import { filterTree } from './filter';
import { TestTree } from './test-tree';
import { ROOT_ID, type NodeId, type TreeNode } from './types';

/** Window "Work" with GitHub (holding a nested Docs tab) and News; an unnamed window with Mail. */
function sampleTree(): Map<NodeId, TreeNode> {
  const nodes: TreeNode[] = [
    { id: ROOT_ID, type: 'root', parentId: null, children: ['w1', 'w2'] },
    {
      id: 'w1',
      type: 'window',
      parentId: ROOT_ID,
      children: ['github', 'news'],
      chromeWindowId: null,
      name: 'Work',
      createdAt: 0,
    },
    tab('github', 'w1', 'GitHub – tab-bat', 'https://github.com/tab-bat', ['docs']),
    tab('docs', 'github', 'README', 'https://github.com/tab-bat/readme'),
    tab('news', 'w1', 'News', 'https://news.example.com/'),
    {
      id: 'w2',
      type: 'window',
      parentId: ROOT_ID,
      children: ['mail'],
      chromeWindowId: 1,
      createdAt: 0,
    },
    tab('mail', 'w2', 'Inbox', 'https://mail.example.com/'),
  ];
  return new Map(nodes.map((node) => [node.id, node]));
}

function tab(
  id: NodeId,
  parentId: NodeId,
  title: string,
  url: string,
  children: NodeId[] = [],
): TreeNode {
  return {
    id,
    type: 'tab',
    parentId,
    children,
    chromeTabId: null,
    url,
    title,
    pinned: false,
    active: false,
  };
}

const visibleIds = (query: string) => [...(filterTree(sampleTree(), query)?.visible ?? [])].sort();

describe('filterTree', () => {
  it('returns nothing for an empty query', () => {
    expect(filterTree(sampleTree(), '  ')).toBeUndefined();
  });

  it('finds tabs by title or address, ignoring case, with their parents', () => {
    expect(visibleIds('readme')).toEqual(['docs', 'github', 'w1']);
    expect(visibleIds('MAIL.example')).toEqual(['mail', 'w2']);
    expect(filterTree(sampleTree(), 'example')?.tabCount).toBe(2);
  });

  it('needs every word, which may also be in the window name', () => {
    expect(visibleIds('work github')).toEqual(['docs', 'github', 'w1']);
    expect(visibleIds('github inbox')).toEqual([]);
  });

  it('shows a whole window whose name matches', () => {
    const result = filterTree(sampleTree(), 'work');
    expect([...result!.visible].sort()).toEqual(['docs', 'github', 'news', 'w1']);
    expect(result!.tabCount).toBe(3);
  });

  it('finds nothing when nothing matches', () => {
    expect(filterTree(sampleTree(), 'nosuchthing')).toEqual({
      visible: new Set(),
      tabCount: 0,
      hits: new Set(),
    });
  });

  it('shows a found section without the heading of the section above, and counts once', () => {
    const tree = new TestTree();
    tree.separator('a', ROOT_ID, { text: 'Alpha' });
    tree.window('w1');
    tree.tab('t1', 'w1', { title: 'one' });
    tree.separator('b', ROOT_ID, { text: 'Beta' });
    tree.window('w2', { name: 'Beta window' });
    tree.tab('t2', 'w2', { title: 'beta tab' });
    const result = filterTree(tree.nodes, 'beta');
    expect([...result!.visible].sort()).toEqual(['b', 't2', 'w2']);
    // The tab, inside a found window inside a found section: one match.
    expect(result!.tabCount).toBe(1);
  });

  it('names the entries that match themselves', () => {
    const hits = (query: string) => [...(filterTree(sampleTree(), query)?.hits ?? [])].sort();
    expect(hits('readme')).toEqual(['docs']);
    // A window by its name: the window, not everything it shows.
    expect(hits('work')).toEqual(['w1']);
  });
});
