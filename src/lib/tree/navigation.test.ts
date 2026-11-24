import { describe, expect, it } from 'vitest';
import {
  collapseChanges,
  jumpTarget,
  nextOpenWindow,
  openWindows,
  windowJumpTarget,
} from './navigation';
import { ROOT_ID, type NodeId, type TreeNode } from './types';

/** A small tree: section "S", open window w1 (saved a, open b with child c), saved w2, open w3. */
function sample(): Map<NodeId, TreeNode> {
  const nodes: TreeNode[] = [
    { id: ROOT_ID, type: 'root', parentId: null, children: ['s', 'w1', 'w2', 'w3', 'x'] },
    { id: 's', type: 'separator', parentId: ROOT_ID, children: [], text: 'S' },
    {
      id: 'w1',
      type: 'window',
      parentId: ROOT_ID,
      children: ['a', 'b'],
      chromeWindowId: 1,
      collapsed: true,
    },
    { id: 'w2', type: 'window', parentId: ROOT_ID, children: ['d'], chromeWindowId: null },
    { id: 'w3', type: 'window', parentId: ROOT_ID, children: ['e'], chromeWindowId: 3 },
    {
      id: 'x',
      type: 'window',
      parentId: ROOT_ID,
      children: [],
      chromeWindowId: 4,
      archivedAt: 1,
    },
    tab('a', 'w1', null, true),
    { ...tab('b', 'w1', 11, false), children: ['c'], collapsed: true },
    tab('c', 'b', 12, true),
    tab('d', 'w2', null, false),
    tab('e', 'w3', 13, false),
  ] as TreeNode[];
  return new Map(nodes.map((node) => [node.id, node]));
}

function tab(id: string, parentId: string, chromeTabId: number | null, active: boolean) {
  return {
    id,
    type: 'tab',
    parentId,
    children: [],
    chromeTabId,
    url: `https://${id}.example`,
    title: id,
    pinned: false,
    active,
  };
}

describe('jumping between open windows', () => {
  it('lists the open windows of the main list', () => {
    expect(openWindows(sample())).toEqual(['w1', 'w3']);
  });

  it('lands on the active open tab, however deep, not on a saved one that was in front', () => {
    expect(jumpTarget(sample(), 'w1')).toBe('c');
    // Without an active tab, the first open one.
    expect(jumpTarget(sample(), 'w3')).toBe('e');
    expect(jumpTarget(sample(), 'w2')).toBe('w2');
  });

  it('goes on from the current window and starts over at the ends', () => {
    const windows = ['w1', 'w3', 'w5'];
    expect(nextOpenWindow(windows, 1, { current: 'w1', before: 0 })).toBe('w3');
    expect(nextOpenWindow(windows, 1, { current: 'w5', before: 0 })).toBe('w1');
    expect(nextOpenWindow(windows, -1, { current: 'w1', before: 0 })).toBe('w5');
  });

  it('goes from the scroll position without a current window', () => {
    const windows = ['w1', 'w3', 'w5'];
    // One window above the middle of the list: down is the second, up the first.
    expect(nextOpenWindow(windows, 1, { before: 1 })).toBe('w3');
    expect(nextOpenWindow(windows, -1, { before: 1 })).toBe('w1');
    expect(nextOpenWindow([], 1, { before: 0 })).toBeUndefined();
  });
});

describe('collapsing and expanding all', () => {
  it('collapses every window with entries that is not collapsed yet', () => {
    expect(collapseChanges(sample(), 'windows', true)).toEqual(['w2', 'w3']);
  });

  it('expands windows with everything inside them', () => {
    expect(collapseChanges(sample(), 'windows', false)).toEqual(['w1', 'b']);
  });

  it('works on section headings that have entries', () => {
    expect(collapseChanges(sample(), 'sections', true)).toEqual(['s']);
    expect(collapseChanges(sample(), 'sections', false)).toEqual([]);
  });
});

describe('windowJumpTarget', () => {
  it('goes from any row of a window to the window, its last and its active tab', () => {
    const nodes = sample();
    // w1: saved a (active), open b with nested c (active, open).
    expect(windowJumpTarget(nodes, 'c', 'window')).toBe('w1');
    expect(windowJumpTarget(nodes, 'w1', 'last')).toBe('c');
    expect(windowJumpTarget(nodes, 'a', 'active')).toBe('c');
    // A saved window: the tab that was in front last.
    expect(windowJumpTarget(nodes, 'w2', 'active')).toBeUndefined();
    expect(windowJumpTarget(nodes, 'w2', 'last')).toBe('d');
    expect(windowJumpTarget(nodes, 's', 'window')).toBeUndefined();
  });
});
