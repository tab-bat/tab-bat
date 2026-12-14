import { describe, expect, it } from 'vitest';
import { TestTree } from './test-tree';
import { PRIVATE_LIST } from './types';
import {
  closeOrDeleteMessages,
  closesKept,
  confirmOpenMessages,
  copyMessages,
  countsAsOpen,
  deleteMessages,
  favoriteMessages,
  lockChange,
  mergeMessages,
  moveMessages,
  movingIds,
  openManyMessages,
  openMessages,
  othersClosedKept,
  saveAndCloseMessages,
  savedTabCount,
  worksThrough,
} from './tree-actions';

/**
 * open (window 1, open): t1 (open), t2 (saved)
 * saved (window): t3
 * locked (window 1, open, locked): t4 (open), t5 (saved)
 * group g (saved) in saved; note n in saved
 */
function sample() {
  const tree = new TestTree();
  tree.window('open', { chromeWindowId: 1 });
  tree.tab('t1', 'open', { chromeTabId: 11 });
  tree.tab('t2', 'open');
  tree.window('saved');
  tree.tab('t3', 'saved');
  tree.group('g', 'saved');
  tree.tab('t6', 'g');
  tree.note('n', 'saved');
  tree.window('locked', { chromeWindowId: 2, locked: true });
  tree.tab('t4', 'locked', { chromeTabId: 14 });
  tree.tab('t5', 'locked');
  return tree.nodes;
}

describe('opening', () => {
  it('opens the saved tabs of a partly open window, or only brings it to the front', () => {
    const nodes = sample();
    expect(savedTabCount(nodes, 'open')).toBe(1);
    expect(openMessages(nodes, 'open', { partialWindow: 'open-all' })).toEqual([
      { type: 'open-all-tabs', nodeId: 'open' },
    ]);
    expect(openMessages(nodes, 'open', { partialWindow: 'focus' })).toEqual([
      { type: 'activate', nodeId: 'open' },
    ]);
  });

  it('only brings a locked window to the front', () => {
    expect(openMessages(sample(), 'locked', { partialWindow: 'open-all' })).toEqual([
      { type: 'activate', nodeId: 'locked' },
    ]);
  });

  it('restores saved entries, opens a group with saved tabs, sends nothing for a note', () => {
    const nodes = sample();
    const options = { partialWindow: 'open-all' as const };
    expect(openMessages(nodes, 'saved', options)).toEqual([{ type: 'restore', nodeId: 'saved' }]);
    expect(openMessages(nodes, 'g', options)).toEqual([{ type: 'restore', nodeId: 'g' }]);
    expect(openMessages(nodes, 'n', options)).toEqual([]);
  });

  it('shows the first open tab of an open group', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.group('g', 'w', { chromeGroupId: 3 });
    tree.tab('a', 'g', { chromeTabId: 1 });
    expect(openMessages(tree.nodes, 'g', { partialWindow: 'open-all' })).toEqual([
      { type: 'activate', nodeId: 'a' },
    ]);
  });

  it('opens only the saved ones among several, as opened together (no step of reading)', () => {
    expect(openManyMessages(sample(), ['open', 'saved', 't1', 't2', 'n'])).toEqual([
      { type: 'restore', nodeId: 'saved', together: true },
      { type: 'restore', nodeId: 't2', together: true },
    ]);
    // One alone opens as with a click.
    expect(openManyMessages(sample(), ['open', 't2'])).toEqual([{ type: 'restore', nodeId: 't2' }]);
  });

  it('does not count a window the browser is closing as open', () => {
    const tree = new TestTree();
    const w = tree.window('w', { chromeWindowId: 1, closingSince: 5 });
    expect(countsAsOpen(w)).toBe(false);
    expect(openManyMessages(tree.nodes, ['w', 'w'])).toHaveLength(2);
  });
});

describe('closing and deleting', () => {
  it('closes only the open ones', () => {
    expect(saveAndCloseMessages(sample(), ['open', 'saved', 't1'])).toEqual([
      { type: 'save-close', nodeId: 'open' },
      { type: 'save-close', nodeId: 't1' },
    ]);
  });

  it('closes open ones and deletes saved ones with the Delete key', () => {
    expect(closeOrDeleteMessages(sample(), ['t1', 't2'])).toEqual([
      { type: 'save-close', nodeId: 't1' },
      { type: 'delete', nodeId: 't2' },
    ]);
  });

  it('closes and keeps only open entries outside the private windows', () => {
    const tree = new TestTree();
    tree.window('normal', { chromeWindowId: 1 });
    tree.tab('open', 'normal', { chromeTabId: 11 });
    tree.tab('saved', 'normal');
    tree.group('group', 'normal', { chromeGroupId: 3 });
    tree.window('private', { chromeWindowId: 2, listId: PRIVATE_LIST });
    tree.tab('secret', 'private', { chromeTabId: 21 });
    tree.group('secretGroup', 'private', { chromeGroupId: 4 });
    tree.window('closing', { chromeWindowId: 5, closingSince: 1 });
    const kept = (id: string) => closesKept(tree.nodes, id);
    expect(['normal', 'open', 'group'].map(kept)).toEqual([true, true, true]);
    expect(['saved', 'closing', 'missing'].map(kept)).toEqual([false, false, false]);
    // Never kept: closing an entry of the private windows deletes it.
    expect(['private', 'secret', 'secretGroup'].map(kept)).toEqual([false, false, false]);
    expect(saveAndCloseMessages(tree.nodes, ['private', 'secret', 'open'])).toEqual([
      { type: 'save-close', nodeId: 'open' },
    ]);
    expect(closeOrDeleteMessages(tree.nodes, ['secret', 'open'])).toEqual([
      { type: 'delete', nodeId: 'secret' },
      { type: 'save-close', nodeId: 'open' },
    ]);
  });

  describe('close the other tabs and keep them', () => {
    /**
     * w (window 1): a (open, in front), b (open, pinned), c (saved), d (open) with its child
     * tab e (open), group g with f (open) and h (saved);
     * v (window 2): x (open, in front), y (open);
     * p (private window 3): s (open), z (open).
     */
    function windows() {
      const tree = new TestTree();
      tree.window('w', { chromeWindowId: 1 });
      tree.tab('a', 'w', { chromeTabId: 11, active: true });
      tree.tab('b', 'w', { chromeTabId: 12, pinned: true });
      tree.tab('c', 'w');
      tree.tab('d', 'w', { chromeTabId: 14 });
      tree.tab('e', 'd', { chromeTabId: 15 });
      tree.group('g', 'w', { chromeGroupId: 5 });
      tree.tab('f', 'g', { chromeTabId: 16 });
      tree.tab('h', 'g');
      tree.window('v', { chromeWindowId: 2 });
      tree.tab('x', 'v', { chromeTabId: 21, active: true });
      tree.tab('y', 'v', { chromeTabId: 22 });
      tree.window('p', { chromeWindowId: 3, listId: PRIVATE_LIST });
      tree.tab('s', 'p', { chromeTabId: 31, active: true });
      tree.tab('z', 'p', { chromeTabId: 32 });
      return tree.nodes;
    }

    it('one tab: every other open tab of its window, pinned, nested or in a group', () => {
      expect(othersClosedKept(windows(), ['a'])).toEqual({
        close: ['b', 'd', 'e', 'f'],
        front: [],
      });
    });

    it('several tabs, a child tab without its parent: the parent closes, the child stays', () => {
      expect(othersClosedKept(windows(), ['e', 'f'])).toEqual({
        close: ['a', 'b', 'd'],
        front: ['e'],
      });
    });

    it('tabs in two windows: each keeps its own and closes the rest', () => {
      expect(othersClosedKept(windows(), ['b', 'x'])).toEqual({
        close: ['a', 'd', 'e', 'f', 'y'],
        front: ['b'],
      });
    });

    it('a pinned tab kept, or closed like any other', () => {
      expect(othersClosedKept(windows(), ['b']).close).toEqual(['a', 'd', 'e', 'f']);
      expect(othersClosedKept(windows(), ['a', 'd', 'e', 'f']).close).toEqual(['b']);
    });

    it('nothing to close: all open tabs kept, or no open tab among the entries', () => {
      expect(othersClosedKept(windows(), ['a', 'b', 'd', 'e', 'f'])).toEqual({
        close: [],
        front: [],
      });
      // A window, a group, a saved tab, one not there: they keep nothing open.
      expect(othersClosedKept(windows(), ['w', 'g', 'c', 'h', 'gone']).close).toEqual([]);
      expect(othersClosedKept(windows(), []).close).toEqual([]);
    });

    it('the private windows: nothing is offered, there is nothing to keep', () => {
      expect(othersClosedKept(windows(), ['s']).close).toEqual([]);
      // Selected together with a normal tab: only the normal window closes its others.
      expect(othersClosedKept(windows(), ['s', 'x']).close).toEqual(['y']);
    });

    it('a window the browser is just closing: nothing', () => {
      const tree = new TestTree();
      tree.window('w', { chromeWindowId: 1, closingSince: 1 });
      tree.tab('a', 'w', { chromeTabId: 11 });
      tree.tab('b', 'w', { chromeTabId: 12 });
      expect(othersClosedKept(tree.nodes, ['a']).close).toEqual([]);
    });
  });

  it('deletes with or without children, skipping the next tab only when asked', () => {
    expect(deleteMessages(['a'])).toEqual([{ type: 'delete', nodeId: 'a', withChildren: false }]);
    expect(deleteMessages(['a'], { withChildren: true, skipNext: true })).toEqual([
      { type: 'delete', nodeId: 'a', withChildren: true, skipNext: true },
    ]);
  });

  it('knows open tabs in a window that works through its tabs', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w');
    expect(worksThrough(tree.nodes, 'a')).toBe(true);
    expect(worksThrough(tree.nodes, 'b')).toBe(false);
    expect(worksThrough(sample(), 't1')).toBe(false);
  });
});

describe('arranging', () => {
  it('merges the windows into the first one', () => {
    expect(mergeMessages(sample(), ['t1', 'saved', 'open', 'locked'])).toEqual([
      { type: 'move', nodeId: 'open', targetId: 'saved', position: 'inside' },
      { type: 'move', nodeId: 'locked', targetId: 'saved', position: 'inside' },
    ]);
    expect(mergeMessages(sample(), ['t1'])).toEqual([]);
  });

  it('leaves out what may not go there and sends moves after the target backwards', () => {
    const nodes = sample();
    // A window may not go next to a tab.
    expect(movingIds(nodes, ['t1', 'saved', 't2'], 't3', 'after')).toEqual(['t2', 't1']);
    expect(movingIds(nodes, ['t1', 't2'], 't3', 'before')).toEqual(['t1', 't2']);
    expect(moveMessages(['t2'], 't3', 'after', { reopen: true })).toEqual([
      { type: 'move', nodeId: 't2', targetId: 't3', position: 'after', reopen: true },
    ]);
  });

  it('copies in the same order as it moves', () => {
    expect(copyMessages(sample(), ['t1', 't2'], 't3', 'after')).toEqual([
      { type: 'copy', nodeId: 't2', targetId: 't3', position: 'after' },
      { type: 'copy', nodeId: 't1', targetId: 't3', position: 'after' },
    ]);
  });
});

describe('marks', () => {
  it('locks windows unless all are locked, and suggests tab by tab for a single one', () => {
    const nodes = sample();
    expect(lockChange(nodes, ['open'])).toEqual({
      message: { type: 'set-locked', nodeIds: ['open'], locked: true },
      suggestNext: 'open',
    });
    expect(lockChange(nodes, ['open', 'locked'])).toEqual({
      message: { type: 'set-locked', nodeIds: ['open', 'locked'], locked: true },
    });
    expect(lockChange(nodes, ['locked'])).toEqual({
      message: { type: 'set-locked', nodeIds: ['locked'], locked: false },
    });
    expect(lockChange(nodes, ['t1'])).toBeUndefined();
  });

  it('marks favourites unless all are, and ignores what cannot be one', () => {
    const nodes = sample();
    expect(favoriteMessages(nodes, ['open', 't1', 'n'])).toEqual([
      { type: 'set-favorite', nodeIds: ['open', 't1'], favorite: true },
    ]);
    const tree = new TestTree();
    tree.window('w', { favoriteAt: 1 });
    expect(favoriteMessages(tree.nodes, ['w'])).toEqual([
      { type: 'set-favorite', nodeIds: ['w'], favorite: false },
    ]);
    expect(favoriteMessages(nodes, ['n'])).toEqual([]);
  });
});

describe('confirming many to open', () => {
  it('sends the request again, confirmed, or nothing', () => {
    const request = { type: 'restore' as const, nodeId: 'w' };
    expect(confirmOpenMessages(request, true)).toEqual([{ ...request, confirmed: true }]);
    expect(confirmOpenMessages(request, false)).toEqual([]);
    expect(confirmOpenMessages(undefined, true)).toEqual([]);
  });
});
