import { describe, expect, it } from 'vitest';
import {
  cleanupCandidates,
  cleanupDue,
  cleanupPlan,
  holdsJust,
  lastUsedOf,
  tabCount,
} from './cleanup';
import { ROOT_ID, type NodeId, type TabNode, type TreeNode } from './types';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1000 * DAY;

function tab(id: string, parentId: string, extra: Partial<TabNode> = {}): TabNode {
  return {
    id,
    type: 'tab',
    parentId,
    children: [],
    chromeTabId: null,
    url: `https://${id}.example`,
    title: id,
    pinned: false,
    active: false,
    ...extra,
  };
}

/**
 * w1 (saved): old a, recent b. w2 (saved, named "Reise"): old c, old d. w3 (open): open e
 * (old date), saved old f. w4: undated g. Archived x with old h.
 */
function sample(): Map<NodeId, TreeNode> {
  const nodes: TreeNode[] = [
    { id: ROOT_ID, type: 'root', parentId: null, children: ['w1', 'w2', 'w3', 'w4', 'x'] },
    { id: 'w1', type: 'window', parentId: ROOT_ID, children: ['a', 'b'], chromeWindowId: null },
    {
      id: 'w2',
      type: 'window',
      parentId: ROOT_ID,
      children: ['c', 'd'],
      chromeWindowId: null,
      name: 'Reise',
    },
    { id: 'w3', type: 'window', parentId: ROOT_ID, children: ['e', 'f'], chromeWindowId: 3 },
    { id: 'w4', type: 'window', parentId: ROOT_ID, children: ['g'], chromeWindowId: null },
    {
      id: 'x',
      type: 'window',
      parentId: ROOT_ID,
      children: ['h'],
      chromeWindowId: null,
      archivedAt: 1,
    },
    tab('a', 'w1', { lastAccessed: NOW - 400 * DAY }),
    tab('b', 'w1', { lastAccessed: NOW - 10 * DAY }),
    tab('c', 'w2', { lastAccessed: NOW - 500 * DAY }),
    tab('d', 'w2', { lastAccessed: NOW - 800 * DAY }),
    tab('e', 'w3', { chromeTabId: 5, lastAccessed: NOW - 900 * DAY }),
    tab('f', 'w3', { lastAccessed: NOW - 900 * DAY }),
    tab('g', 'w4'),
    tab('h', 'x', { lastAccessed: NOW - 900 * DAY }),
  ] as TreeNode[];
  return new Map(nodes.map((node) => [node.id, node]));
}

describe('clean-up of old tabs', () => {
  it('finds saved tabs not used for a year, by window, and undated ones apart', () => {
    const { old, undated } = cleanupCandidates(sample(), NOW, 365);
    expect(old.map((w) => [w.id, w.tabs.map((t) => t.id), w.whole, w.named])).toEqual([
      ['w1', ['a'], false, false],
      ['w2', ['c', 'd'], true, true],
      ['w3', ['f'], false, false],
    ]);
    expect(undated.map((w) => [w.id, w.tabs.map((t) => t.id), w.whole])).toEqual([
      ['w4', ['g'], true],
    ]);
    expect(tabCount(old)).toBe(4);
  });

  it('counts a window of a section marked "Open at start" as one that stays, like a named one', () => {
    const nodes = sample();
    // A marked section above w1 (unnamed); w3 and w4 below a section without the mark.
    nodes.get(ROOT_ID)!.children = ['marked', 'w1', 'w2', 'plain', 'w3', 'w4', 'x'];
    nodes.set('marked', {
      id: 'marked',
      type: 'separator',
      parentId: ROOT_ID,
      children: [],
      openAtStart: true,
    } as TreeNode);
    nodes.set('plain', { id: 'plain', type: 'separator', parentId: ROOT_ID, children: [] });
    const { old } = cleanupCandidates(nodes, NOW, 365);
    expect(old.map((w) => [w.id, w.named])).toEqual([
      ['w1', true],
      ['w2', true],
      ['w3', false],
    ]);
  });

  it('counts a kept tab as used when it was kept', () => {
    expect(lastUsedOf(tab('k', 'w', { lastAccessed: 5, keptAt: 9 }))).toBe(9);
    const nodes = sample();
    nodes.set('a', { ...(nodes.get('a') as TabNode), keptAt: NOW - DAY });
    expect(cleanupCandidates(nodes, NOW, 365).old.map((w) => w.id)).toEqual(['w2', 'w3']);
  });

  it('never suggests a tab with a note or a favorite mark, nor a favorite window as a whole', () => {
    const nodes = sample();
    // w1: the old tab gets a note; w4: the undated tab is a favorite; w2 becomes a favorite.
    nodes.set('a', { ...(nodes.get('a') as TabNode), note: 'keep this' });
    nodes.set('g', { ...(nodes.get('g') as TabNode), favoriteAt: 1 });
    nodes.set('w2', { ...nodes.get('w2')!, name: undefined, favoriteAt: 1 } as TreeNode);
    // w5: an old tab with a note beside an old one without: the window is not left empty.
    nodes.get(ROOT_ID)!.children.push('w5');
    nodes.set('w5', {
      id: 'w5',
      type: 'window',
      parentId: ROOT_ID,
      children: ['i', 'j'],
      chromeWindowId: null,
    } as TreeNode);
    nodes.set('i', tab('i', 'w5', { lastAccessed: NOW - 900 * DAY, note: 'mine' }));
    nodes.set('j', tab('j', 'w5', { lastAccessed: NOW - 900 * DAY }));
    const { old, undated } = cleanupCandidates(nodes, NOW, 365);
    expect(old.map((w) => [w.id, w.tabs.map((t) => t.id), w.whole])).toEqual([
      ['w2', ['c', 'd'], false],
      ['w3', ['f'], false],
      ['w5', ['j'], false],
    ]);
    expect(undated).toEqual([]);
    expect(cleanupPlan(old, new Set(['c', 'd', 'j']))).toEqual({
      windows: [],
      tabs: ['c', 'd', 'j'],
    });
  });

  it('deletes a window that would be left empty as a whole, otherwise single tabs', () => {
    const { old } = cleanupCandidates(sample(), NOW, 365);
    expect(cleanupPlan(old, new Set(['a', 'c', 'd', 'f']))).toEqual({
      windows: ['w2'],
      tabs: ['a', 'f'],
    });
    expect(cleanupPlan(old, new Set(['c']))).toEqual({ windows: [], tabs: ['c'] });
  });

  it('suggests a clean-up again after the interval, never with 0', () => {
    expect(cleanupDue(NOW - 31 * DAY, NOW, 30)).toBe(true);
    expect(cleanupDue(NOW - 29 * DAY, NOW, 30)).toBe(false);
    expect(cleanupDue(0, NOW, 0)).toBe(false);
  });
});

describe('a window that holds just the chosen tabs', () => {
  it('counts groups as nothing, and anything else as something', () => {
    const nodes = new Map<string, TreeNode>([
      ['root', { id: 'root', type: 'root', parentId: null, children: ['w'] } as TreeNode],
      [
        'w',
        { id: 'w', type: 'window', parentId: 'root', children: ['g', 'n'] } as unknown as TreeNode,
      ],
      ['g', { id: 'g', type: 'group', parentId: 'w', children: ['t'] } as unknown as TreeNode],
      ['t', { id: 't', type: 'tab', parentId: 'g', children: [] } as unknown as TreeNode],
      ['n', { id: 'n', type: 'note', parentId: 'w', children: [] } as unknown as TreeNode],
    ]);
    expect(holdsJust(nodes, 'w', ['t', 'n'])).toBe(true);
    expect(holdsJust(nodes, 'w', ['t'])).toBe(false);
    expect(holdsJust(nodes, 'gone', ['t'])).toBe(false);
  });
});
