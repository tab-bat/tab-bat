import { describe, expect, it } from 'vitest';
import { TestTree } from '../../tree/test-tree';
import { ROOT_ID, type WindowNode } from '../../tree/types';
import {
  closedQuickly,
  frontAfterClosing,
  nextAfterClosing,
  nextBeforeDeleting,
  nextsBeforeDeleting,
  NEXT_QUICK_MS,
  windowToReopen,
} from './next-plan';

/** An open window that works through its tabs: a (open), b, c (saved); d in a plain window. */
function sample(window: Partial<WindowNode> = {}) {
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1, nextOnClose: 'order', ...window });
  tree.tab('a', 'w', { chromeTabId: 1 });
  tree.tab('b', 'w');
  tree.tab('c', 'w');
  tree.window('plain', { chromeWindowId: 2 });
  tree.tab('d', 'plain', { chromeTabId: 2 });
  tree.tab('e', 'plain');
  return tree.nodes;
}

describe('the next tab when tabs are deleted', () => {
  it('the next saved one after the last of them, none of them', () => {
    expect(nextBeforeDeleting(sample(), ['a'])).toEqual({
      windowId: 'w',
      next: 'b',
      source: 'order',
      mode: 'order',
    });
    expect(nextBeforeDeleting(sample(), ['a', 'b'])?.next).toBe('c');
  });

  it('none left: a plan without a next tab, which is said', () => {
    expect(nextBeforeDeleting(sample(), ['a', 'b', 'c'])).toEqual({
      windowId: 'w',
      next: undefined,
      mode: 'order',
    });
  });

  it('no saved tab after it: the first from the top, said as such', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('p', 'w', { pinned: true });
    tree.tab('b', 'w');
    tree.tab('c', 'w', { chromeTabId: 3 });
    expect(nextBeforeDeleting(tree.nodes, ['c'])).toEqual({
      windowId: 'w',
      next: 'b',
      source: 'order',
      wrapped: true,
      mode: 'order',
    });
    expect(nextAfterClosing(tree.nodes, 'c')).toEqual({
      windowId: 'w',
      next: 'b',
      source: 'order',
      wrapped: true,
    });
  });

  it('nothing for a window that does not work through its tabs, or is saved', () => {
    expect(nextBeforeDeleting(sample(), ['d'])).toBeUndefined();
    expect(nextBeforeDeleting(sample({ chromeWindowId: null }), ['a'])).toBeUndefined();
    expect(nextBeforeDeleting(sample(), [])).toBeUndefined();
    expect(nextBeforeDeleting(sample(), ['gone'])).toBeUndefined();
  });

  it('only saved ones deleted: nothing opens; in any order, after the last open one', () => {
    expect(nextBeforeDeleting(sample(), ['b'])).toBeUndefined();
    expect(nextBeforeDeleting(sample(), ['c', 'a'])).toMatchObject({ next: 'b' });
    expect(nextBeforeDeleting(sample(), ['c', 'a'])).not.toHaveProperty('wrapped');
  });

  it('entries deleted together: one for each window, none for a window that goes itself', () => {
    const tree = new TestTree();
    for (const id of ['v', 'w', 'x']) {
      tree.window(id, { chromeWindowId: 1, nextOnClose: 'order' });
      tree.tab(`${id}1`, id, { chromeTabId: 1 });
      tree.tab(`${id}2`, `${id}1`);
      tree.tab(`${id}3`, id);
    }
    const plans = nextsBeforeDeleting(tree.nodes, [
      { id: 'v1' },
      { id: 'w1', withChildren: true },
      { id: 'x1' },
      { id: 'x' },
      { id: 'gone' },
    ]);
    expect(plans.map((plan) => [plan.windowId, plan.next])).toEqual([
      ['v', 'v2'],
      ['w', 'w3'],
    ]);
  });

  it('a start tab deleted with saved tabs while another start tab stays brings nothing', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('p', 'w', { chromeTabId: 1, pinned: true });
    tree.tab('q', 'w', { chromeTabId: 2, pinned: true });
    tree.tab('b', 'w');
    tree.tab('c', 'w');
    expect(nextsBeforeDeleting(tree.nodes, [{ id: 'p' }, { id: 'b' }])).toEqual([]);
  });

  it('a next tab closed within 0.6 seconds of opening was closed quickly', () => {
    const run = { openedAt: 1000, count: 1 };
    expect(closedQuickly(run, 1000 + NEXT_QUICK_MS - 1)).toBe(true);
    expect(closedQuickly(run, 1000 + NEXT_QUICK_MS)).toBe(false);
    expect(closedQuickly(undefined, 1000)).toBe(false);
  });
});

describe('the next tab when a tab is closed in the browser', () => {
  it('the next saved one after it', () => {
    expect(nextAfterClosing(sample(), 'a')).toEqual({
      windowId: 'w',
      next: 'b',
      source: 'order',
    });
  });

  it('at random: any saved one', () => {
    const next = nextAfterClosing(sample({ nextOnClose: 'random' }), 'a')?.next;
    expect(['b', 'c']).toContain(next);
  });

  it('nothing for another window', () => {
    expect(nextAfterClosing(sample(), 'd')).toBeUndefined();
  });
});

describe('only the last open tab of the window brings the next one', () => {
  /** The window's only open tab a opened b beside it (as a page does); c and d are saved. */
  function opened(withB = true) {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('a', 'w', { chromeTabId: 1 });
    if (withB) tree.tab('b', 'w', { chromeTabId: 2 });
    tree.tab('c', 'w');
    tree.tab('d', 'w');
    return tree;
  }

  it('closing one of two open tabs opens nothing; closing the other then opens the next', () => {
    expect(nextAfterClosing(opened().nodes, 'b')).toBeUndefined();
    expect(nextAfterClosing(opened().nodes, 'a')).toBeUndefined();
    // b went from the list when it closed: a is the last open tab now.
    expect(nextAfterClosing(opened(false).nodes, 'a')).toEqual({
      windowId: 'w',
      next: 'c',
      source: 'order',
    });
  });

  it('an open tab in a group or below another tab counts too', () => {
    const grouped = new TestTree();
    grouped.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    grouped.tab('a', 'w', { chromeTabId: 1 });
    grouped.group('g', 'w');
    grouped.tab('in', 'g', { chromeTabId: 2 });
    grouped.tab('c', 'w');
    expect(nextAfterClosing(grouped.nodes, 'a')).toBeUndefined();
    expect(nextAfterClosing(grouped.nodes, 'in')).toBeUndefined();
    expect(nextBeforeDeleting(grouped.nodes, ['in'])).toBeUndefined();
    expect(nextBeforeDeleting(grouped.nodes, ['a', 'in'])?.next).toBe('c');
    const nested = new TestTree();
    nested.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    nested.tab('a', 'w', { chromeTabId: 1 });
    nested.tab('below', 'a', { chromeTabId: 2 });
    nested.tab('c', 'w');
    expect(nextAfterClosing(nested.nodes, 'a')).toBeUndefined();
  });

  it('deleting in Tab-Bat: only when the tabs deleted are all the open ones', () => {
    expect(nextBeforeDeleting(opened().nodes, ['b'])).toBeUndefined();
    expect(nextBeforeDeleting(opened().nodes, ['a', 'b'])).toEqual({
      windowId: 'w',
      next: 'c',
      source: 'order',
      mode: 'order',
    });
  });
});

describe('pinned tabs stay where they are', () => {
  /** p pinned and a open; b and c saved. */
  function pinned() {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('p', 'w', { chromeTabId: 1, pinned: true });
    tree.tab('a', 'w', { chromeTabId: 2 });
    tree.tab('b', 'w');
    tree.tab('c', 'w');
    return tree;
  }

  it('the last unpinned tab closed: the next opens in the window, which stays', () => {
    expect(nextAfterClosing(pinned().nodes, 'a')).toEqual({
      windowId: 'w',
      next: 'b',
      source: 'order',
      stays: true,
    });
    expect(nextBeforeDeleting(pinned().nodes, ['a'])?.next).toBe('b');
  });

  it('a pinned tab closed beside an unpinned one or another pinned one brings nothing', () => {
    expect(nextAfterClosing(pinned().nodes, 'p')).toBeUndefined();
    const two = pinned();
    two.tab('q', 'w', { chromeTabId: 3, pinned: true });
    expect(nextAfterClosing(two.nodes, 'p')).toBeUndefined();
    expect(nextBeforeDeleting(two.nodes, ['p', 'a'])?.next).toBe('b');
  });

  it('a pinned tab closed while only other pinned tabs stay open brings nothing', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('p', 'w', { chromeTabId: 1, pinned: true });
    tree.tab('q', 'w', { chromeTabId: 2, pinned: true });
    tree.tab('b', 'w');
    expect(nextAfterClosing(tree.nodes, 'p')).toBeUndefined();
    expect(nextBeforeDeleting(tree.nodes, ['p'])).toBeUndefined();
    // Both go: the window has none left but the saved one, which opens.
    expect(nextBeforeDeleting(tree.nodes, ['p', 'q'])?.next).toBe('b');
  });

  it('the last tab of all, pinned too, takes the window along', () => {
    const alone = new TestTree();
    alone.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    alone.tab('p', 'w', { chromeTabId: 1, pinned: true });
    alone.tab('b', 'w');
    expect(nextAfterClosing(alone.nodes, 'p')).toEqual({
      windowId: 'w',
      next: 'b',
      source: 'order',
    });
  });
});

describe('tabs marked "Open with the window" stay where they are, as pinned ones', () => {
  /** a and c open, b marked and open between them; d saved. */
  function marked(window: Partial<WindowNode> = { nextOnClose: 'order' }) {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, ...window });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w', { chromeTabId: 2, startTab: true });
    tree.tab('d', 'w');
    return tree;
  }

  it('the last tab being read closed or deleted: the next opens, the window stays', () => {
    expect(nextAfterClosing(marked().nodes, 'a')).toMatchObject({
      next: 'd',
      stays: true,
    });
    expect(nextBeforeDeleting(marked().nodes, ['a'])?.next).toBe('d');
  });

  it('a marked one closed beside another start tab or the tab being read brings nothing', () => {
    expect(nextAfterClosing(marked().nodes, 'b')).toBeUndefined();
    const start = marked();
    start.nodes.delete('a');
    start.tab('p', 'w', { chromeTabId: 3, pinned: true });
    expect(nextAfterClosing(start.nodes, 'b')).toBeUndefined();
  });

  it('the last of all takes the window along, and is not its own next tab', () => {
    const tree = marked();
    tree.nodes.delete('a');
    const plan = nextAfterClosing(tree.nodes, 'b');
    expect(plan).toMatchObject({ next: 'd' });
    expect(plan).not.toHaveProperty('stays');
    tree.nodes.delete('d');
    expect(nextAfterClosing(tree.nodes, 'b')).toEqual({
      windowId: 'w',
      next: undefined,
    });
  });

  it('one never comes to the front in place of the closed tab', () => {
    const tree = marked();
    tree.tab('c', 'w', { chromeTabId: 4 });
    tree.tab('e', 'w', { chromeTabId: 5 });
    expect(frontAfterClosing(tree.nodes, 'a')).toBe('c');
    tree.nodes.delete('e');
    expect(frontAfterClosing(tree.nodes, 'a')).toBeUndefined();
  });

  it('nothing of this in a window that is not worked tab by tab', () => {
    expect(nextAfterClosing(marked({}).nodes, 'a')).toBeUndefined();
  });
});

describe('the tab in front closed beside several open ones', () => {
  /** a, b, c open (p pinned before them), d saved. */
  function several(window: Partial<WindowNode> = {}) {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order', ...window });
    tree.tab('p', 'w', { chromeTabId: 9, pinned: true });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w', { chromeTabId: 2 });
    tree.tab('c', 'w', { chromeTabId: 3 });
    tree.tab('d', 'w');
    return tree;
  }

  it('in order: the first open unpinned tab of the window', () => {
    expect(frontAfterClosing(several().nodes, 'c')).toBe('a');
    expect(frontAfterClosing(several().nodes, 'a')).toBe('b');
  });

  it('at random: one of the open unpinned tabs left, never a pinned one', () => {
    const nodes = several({ nextOnClose: 'random' }).nodes;
    expect(frontAfterClosing(nodes, 'b', () => 0)).toBe('a');
    expect(frontAfterClosing(nodes, 'b', () => 0.99)).toBe('c');
    expect(frontAfterClosing(nodes, 'b', () => 1)).toBe('c');
  });

  it('nothing with one unpinned tab left, nor for a plain or saved window', () => {
    expect(frontAfterClosing(opened2().nodes, 'a')).toBeUndefined();
    expect(frontAfterClosing(several({ nextOnClose: undefined }).nodes, 'a')).toBeUndefined();
    expect(frontAfterClosing(several({ chromeWindowId: null }).nodes, 'a')).toBeUndefined();
    expect(frontAfterClosing(several().nodes, 'gone')).toBeUndefined();
  });

  /** a and b open, p pinned. */
  function opened2() {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    tree.tab('p', 'w', { chromeTabId: 9, pinned: true });
    tree.tab('a', 'w', { chromeTabId: 1 });
    tree.tab('b', 'w', { chromeTabId: 2 });
    return tree;
  }
});

describe('opening a window again with its next tab', () => {
  it('only while it is closing, and not when other windows close with it', () => {
    const tree = new TestTree();
    tree.window('w', { closingSince: 1000 });
    tree.window('x', { closingSince: 5000 });
    tree.window('y');
    const nodes = [...tree.nodes.values()];
    expect(windowToReopen(nodes, tree.nodes.get('w'))).toEqual({ window: tree.nodes.get('w') });
    const notClosing = { skip: 'not-closing' };
    expect(windowToReopen(nodes, tree.nodes.get('y'))).toEqual(notClosing);
    expect(windowToReopen(nodes, tree.nodes.get('gone'))).toEqual(notClosing);
    expect(windowToReopen(nodes, tree.nodes.get(ROOT_ID))).toEqual(notClosing);
    tree.window('z', { closingSince: 2000 });
    expect(windowToReopen([...tree.nodes.values()], tree.nodes.get('w'))).toEqual({
      skip: 'closing-together',
    });
  });

  it('windows closing 1.5 seconds apart or more are not closing together', () => {
    const tree = new TestTree();
    tree.window('w', { closingSince: 1000 });
    tree.window('x', { closingSince: 2500 });
    const nodes = [...tree.nodes.values()];
    expect(windowToReopen(nodes, tree.nodes.get('w'))).toEqual({ window: tree.nodes.get('w') });
    tree.window('y', { closingSince: 2499 });
    expect(windowToReopen([...tree.nodes.values()], tree.nodes.get('w'))).toEqual({
      skip: 'closing-together',
    });
  });
});
