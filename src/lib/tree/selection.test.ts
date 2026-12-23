import { describe, expect, it } from 'vitest';
import {
  archivedWindows,
  edgeRow,
  eachSelected,
  inOrder,
  outermost,
  rangeBetween,
  rowAfterLeaving,
  rowStillShown,
  tabStopRow,
  visibleOrder,
} from './selection';
import { ROOT_ID, type NodeId, type TreeNode } from './types';
import { listId } from './test-tree';

/**
 * w1: a (with a1, a2 below it), b
 * w2 (collapsed): c
 * w3, w4: archived (w4 newer), each with one tab
 */
function sample(): Map<NodeId, TreeNode> {
  const window = (id: NodeId, children: NodeId[], extra: object = {}): TreeNode => ({
    id,
    type: 'window',
    parentId: ROOT_ID,
    children,
    chromeWindowId: null,
    createdAt: 0,
    ...extra,
  });
  const tab = (id: NodeId, parentId: NodeId, children: NodeId[] = []): TreeNode => ({
    id,
    type: 'tab',
    parentId,
    children,
    chromeTabId: null,
    url: `https://example.com/${id}`,
    title: id,
    pinned: false,
    active: false,
  });
  const nodes: TreeNode[] = [
    { id: ROOT_ID, type: 'root', parentId: null, children: ['w1', 'w2', 'w3', 'w4'] },
    window('w1', ['a', 'b']),
    tab('a', 'w1', ['a1', 'a2']),
    tab('a1', 'a'),
    tab('a2', 'a'),
    tab('b', 'w1'),
    window('w2', ['c'], { collapsed: true }),
    tab('c', 'w2'),
    window('w3', ['d'], { archivedAt: 1 }),
    tab('d', 'w3'),
    window('w4', ['e'], { archivedAt: 2 }),
    tab('e', 'w4'),
  ];
  return new Map(nodes.map((n) => [n.id, n]));
}

describe('visibleOrder', () => {
  it('lists expanded rows of the main list, and the archive only when open', () => {
    expect(visibleOrder(sample(), { archiveOpen: false })).toEqual([
      'w1',
      'a',
      'a1',
      'a2',
      'b',
      'w2',
    ]);
    expect(visibleOrder(sample(), { archiveOpen: true }).slice(6)).toEqual(['w4', 'e', 'w3', 'd']);
  });

  it('shows everything in context, opening only what hides a match', () => {
    // Match c in the collapsed w2: w2 opens; w1 stays as it is; the archive only with matches.
    const visible = new Set(['w2', 'c']);
    expect(visibleOrder(sample(), { visible, archiveOpen: false, inContext: true })).toEqual([
      'w1',
      'a',
      'a1',
      'a2',
      'b',
      'w2',
      'c',
    ]);
  });

  it('shows only matches while searching, expanding collapsed windows', () => {
    const visible = new Set(['w2', 'c', 'w3', 'd']);
    expect(visibleOrder(sample(), { visible, archiveOpen: false })).toEqual(['w2', 'c', 'w3', 'd']);
  });
});

describe('archivedWindows', () => {
  it('sorts newest first', () => {
    expect(archivedWindows(sample()).map((w) => w.id)).toEqual(['w4', 'w3']);
  });
});

describe('rangeBetween', () => {
  const order = ['w1', 'a', 'a1', 'a2', 'b'];

  it('includes both ends in either direction', () => {
    expect(rangeBetween(order, 'a1', 'b')).toEqual(['a1', 'a2', 'b']);
    expect(rangeBetween(order, 'b', 'a1')).toEqual(['a1', 'a2', 'b']);
  });

  it('falls back to the clicked row when the anchor is gone', () => {
    expect(rangeBetween(order, 'gone', 'a')).toEqual(['a']);
  });
});

describe('outermost', () => {
  it('drops nodes whose ancestor is selected', () => {
    expect(outermost(sample(), ['a1', 'a', 'b', 'w2', 'c'])).toEqual(['a', 'b', 'w2']);
  });
});

describe('eachSelected', () => {
  it('keeps selected sub-tabs, but not what is inside a selected window', () => {
    expect(eachSelected(sample(), ['a', 'a1', 'a2', 'w2', 'c'])).toEqual(['a', 'a1', 'a2', 'w2']);
  });
});

describe('inOrder', () => {
  it('sorts by position, unknown ids last', () => {
    expect(inOrder(['w1', 'a', 'b'], ['x', 'b', 'w1'])).toEqual(['w1', 'b', 'x']);
  });
});

describe('edgeRow', () => {
  const nodes = sample();
  const order = visibleOrder(nodes, { archiveOpen: true });
  it('End goes to the end of the list, then on into the archive', () => {
    expect(edgeRow(nodes, order, 'a', 'end')).toBe('w2');
    expect(edgeRow(nodes, order, 'w2', 'end')).toBe('d');
    expect(edgeRow(nodes, order, 'e', 'end')).toBe('d');
    expect(edgeRow(nodes, order, undefined, 'end')).toBe('w2');
  });
  it('Home goes to the start of the archive, then to the top', () => {
    expect(edgeRow(nodes, order, 'd', 'start')).toBe('w4');
    expect(edgeRow(nodes, order, 'w4', 'start')).toBe('w1');
    expect(edgeRow(nodes, order, 'b', 'start')).toBe('w1');
  });
  it('with the archive closed, End is the last row', () => {
    const closed = visibleOrder(nodes, { archiveOpen: false });
    expect(edgeRow(nodes, closed, 'a', 'end')).toBe('w2');
  });
});

describe('edgeRow with lists', () => {
  it('stays in the list of the focus first, then goes on to the next one', () => {
    const nodes = sample();
    const w2 = nodes.get('w2')!;
    nodes.set('w2', { ...w2, listId: listId('b') });
    const order = visibleOrder(nodes, { archiveOpen: true });
    expect(edgeRow(nodes, order, 'a', 'end')).toBe('b');
    expect(edgeRow(nodes, order, 'b', 'end')).toBe('w2');
    expect(edgeRow(nodes, order, 'w2', 'end')).toBe('d');
    expect(edgeRow(nodes, order, 'w2', 'start')).toBe('w1');
  });
});

describe('tabStopRow', () => {
  const order: NodeId[] = ['w1', 'a', 'b', 'w2'];

  it('is the first row while nothing has the focus or is selected', () => {
    expect(tabStopRow(order, undefined, new Set())).toBe('w1');
  });

  it('is the focused row when it is shown', () => {
    expect(tabStopRow(order, 'b', new Set(['a']))).toBe('b');
  });

  it('falls back to the first shown selected row when the focus is hidden', () => {
    expect(tabStopRow(order, 'gone', new Set(['x', 'w2', 'a']))).toBe('a');
  });

  it('falls back to the first row when nothing selected is shown', () => {
    expect(tabStopRow(order, undefined, new Set(['x']))).toBe('w1');
  });

  it('is undefined for an empty view', () => {
    expect(tabStopRow([], undefined, new Set())).toBeUndefined();
  });
});

describe('rowAfterLeaving', () => {
  const next = (leaving: NodeId[], from: NodeId, archiveOpen = true) => {
    const nodes = sample();
    return rowAfterLeaving(nodes, visibleOrder(nodes, { archiveOpen }), leaving, from);
  };

  it('is the first row below that stays, past what is in the window that leaves', () => {
    expect(next(['w1'], 'w1')).toBe('w2');
  });

  it('is the last row above when none below stays; never one in the archive', () => {
    expect(next(['w2'], 'w2')).toBe('b');
  });

  it('is none when all windows of the list leave', () => {
    expect(next(['w1', 'w2'], 'w2')).toBeUndefined();
    expect(next(['w1', 'w2'], 'w1', false)).toBeUndefined();
  });

  it('starts at the top when the window is not shown itself', () => {
    expect(next(['hidden'], 'hidden')).toBe('w1');
  });
});

describe('rowStillShown', () => {
  it('is the nearest row after it that still shows, else the nearest before it', () => {
    expect(rowStillShown(['w', 'a', 'b', 'c'], ['w', 'c'], 'a')).toBe('c');
    expect(rowStillShown(['w', 'a', 'b', 'c'], ['w', 'a'], 'b')).toBe('a');
  });

  it('is never the row itself, and none when nothing is left', () => {
    expect(rowStillShown(['w', 'a'], ['w', 'a'], 'a')).toBe('w');
    expect(rowStillShown(['a'], [], 'a')).toBeUndefined();
    expect(rowStillShown(['w', 'a'], ['w', 'a'], 'gone')).toBe('w');
  });
});
