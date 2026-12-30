import { describe, expect, it } from 'vitest';
import { TestTree } from './test-tree';
import { openedAlong, windowMovedInto } from './opened-along';
import { ROOT_ID } from './types';

/** An open window (o1, below it the saved s1; the saved s2) and a closed one (a, b in a group). */
function sample(closed: { locked?: boolean; chromeWindowId?: number } = {}) {
  const tree = new TestTree();
  tree.window('open', { chromeWindowId: 1 });
  tree.tab('o1', 'open', { chromeTabId: 1 });
  tree.tab('s1', 'o1');
  tree.tab('o2', 'open', { chromeTabId: 2 });
  tree.tab('s2', 'open');
  tree.window('closed', closed);
  tree.tab('a', 'closed');
  tree.group('g', 'closed');
  tree.tab('b', 'g');
  return tree.nodes;
}

describe('the saved tabs that open along with tabs moved into a closed window', () => {
  it('those of the window and those that move with an open one', () => {
    const along = openedAlong(sample(), [{ ids: ['o1'], windowId: 'closed' }]);
    expect([...along].sort()).toEqual(['a', 'b', 's1']);
  });

  it('several moves into one window: each tab once', () => {
    const along = openedAlong(sample(), [
      { ids: ['o1'], windowId: 'closed' },
      { ids: ['o2'], windowId: 'closed' },
      { ids: ['s2'], windowId: 'closed' },
    ]);
    expect([...along].sort()).toEqual(['a', 'b', 's1', 's2']);
  });

  it('none where only saved ones move, nor into a window open, one by one only or gone', () => {
    expect(openedAlong(sample(), [{ ids: ['s2'], windowId: 'closed' }]).size).toBe(0);
    const move = [{ ids: ['o1'], windowId: 'closed' }];
    expect(openedAlong(sample({ chromeWindowId: 5 }), move).size).toBe(0);
    expect(openedAlong(sample({ locked: true }), move).size).toBe(0);
    expect(openedAlong(sample(), [{ ids: ['o1'], windowId: 'gone' }]).size).toBe(0);
  });

  it('into a new window: those that move', () => {
    expect([...openedAlong(sample(), [{ ids: ['o1', 's2'] }])].sort()).toEqual(['s1', 's2']);
    expect(openedAlong(sample(), [{ ids: ['s2'] }]).size).toBe(0);
  });

  it('the window an entry lands in: its target, or the one its target is in', () => {
    const nodes = sample();
    expect(windowMovedInto(nodes, 'closed', 'inside')).toBe('closed');
    expect(windowMovedInto(nodes, 'b', 'after')).toBe('closed');
    expect(windowMovedInto(nodes, 'closed', 'before')).toBeUndefined();
    expect(windowMovedInto(nodes, ROOT_ID, 'before')).toBeUndefined();
  });
});
