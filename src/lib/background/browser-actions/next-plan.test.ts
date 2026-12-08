import { describe, expect, it } from 'vitest';
import { TestTree } from '../../tree/test-tree';
import { ROOT_ID, type WindowNode } from '../../tree/types';
import {
  NEXT_TOGETHER_MS,
  nextAfterClosing,
  nextBeforeDeleting,
  windowToReopen,
} from './next-plan';

const NOW = 100_000;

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
    expect(nextBeforeDeleting(sample(), ['a'], new Map(), NOW)).toEqual({
      windowId: 'w',
      next: 'b',
      mode: 'order',
    });
    expect(nextBeforeDeleting(sample(), ['a', 'b'], new Map(), NOW)?.next).toBe('c');
  });

  it('none left: a plan without a next tab, which is said', () => {
    expect(nextBeforeDeleting(sample(), ['a', 'b', 'c'], new Map(), NOW)).toEqual({
      windowId: 'w',
      next: undefined,
      mode: 'order',
    });
  });

  it('nothing for a window that does not work through its tabs, or is saved', () => {
    expect(nextBeforeDeleting(sample(), ['d'], new Map(), NOW)).toBeUndefined();
    expect(
      nextBeforeDeleting(sample({ chromeWindowId: null }), ['a'], new Map(), NOW),
    ).toBeUndefined();
    expect(nextBeforeDeleting(sample(), [], new Map(), NOW)).toBeUndefined();
    expect(nextBeforeDeleting(sample(), ['gone'], new Map(), NOW)).toBeUndefined();
  });

  it('tabs deleted together open only one', () => {
    const just = new Map([['w', NOW - NEXT_TOGETHER_MS + 1]]);
    expect(nextBeforeDeleting(sample(), ['a'], just, NOW)).toBeUndefined();
    const before = new Map([['w', NOW - NEXT_TOGETHER_MS]]);
    expect(nextBeforeDeleting(sample(), ['a'], before, NOW)?.next).toBe('b');
  });
});

describe('the next tab when a tab is closed in the browser', () => {
  it('the next saved one after it', () => {
    expect(nextAfterClosing(sample(), 'a', new Map(), NOW)).toEqual({ windowId: 'w', next: 'b' });
  });

  it('at random: any saved one', () => {
    const next = nextAfterClosing(sample({ nextOnClose: 'random' }), 'a', new Map(), NOW)?.next;
    expect(['b', 'c']).toContain(next);
  });

  it('nothing for another window, or right after one opened', () => {
    expect(nextAfterClosing(sample(), 'd', new Map(), NOW)).toBeUndefined();
    expect(nextAfterClosing(sample(), 'a', new Map([['w', NOW]]), NOW)).toBeUndefined();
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
    expect(nextAfterClosing(opened().nodes, 'b', new Map(), NOW)).toBeUndefined();
    expect(nextAfterClosing(opened().nodes, 'a', new Map(), NOW)).toBeUndefined();
    // b went from the list when it closed: a is the last open tab now.
    expect(nextAfterClosing(opened(false).nodes, 'a', new Map(), NOW)).toEqual({
      windowId: 'w',
      next: 'c',
    });
  });

  it('an open tab in a group or below another tab counts too', () => {
    const grouped = new TestTree();
    grouped.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    grouped.tab('a', 'w', { chromeTabId: 1 });
    grouped.group('g', 'w');
    grouped.tab('in', 'g', { chromeTabId: 2 });
    grouped.tab('c', 'w');
    expect(nextAfterClosing(grouped.nodes, 'a', new Map(), NOW)).toBeUndefined();
    expect(nextAfterClosing(grouped.nodes, 'in', new Map(), NOW)).toBeUndefined();
    expect(nextBeforeDeleting(grouped.nodes, ['in'], new Map(), NOW)).toBeUndefined();
    expect(nextBeforeDeleting(grouped.nodes, ['a', 'in'], new Map(), NOW)?.next).toBe('c');
    const nested = new TestTree();
    nested.window('w', { chromeWindowId: 1, nextOnClose: 'order' });
    nested.tab('a', 'w', { chromeTabId: 1 });
    nested.tab('below', 'a', { chromeTabId: 2 });
    nested.tab('c', 'w');
    expect(nextAfterClosing(nested.nodes, 'a', new Map(), NOW)).toBeUndefined();
  });

  it('deleting in Tab-Bat: only when the tabs deleted are all the open ones', () => {
    expect(nextBeforeDeleting(opened().nodes, ['b'], new Map(), NOW)).toBeUndefined();
    expect(nextBeforeDeleting(opened().nodes, ['a', 'b'], new Map(), NOW)).toEqual({
      windowId: 'w',
      next: 'c',
      mode: 'order',
    });
  });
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
});
