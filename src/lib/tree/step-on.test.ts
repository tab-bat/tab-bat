import { describe, expect, it } from 'vitest';
import { nextShown } from './next-tab';
import { nextForStep, stepOn } from './step-on';
import { listId, TestTree } from './test-tree';
import { PRIVATE_LIST, type TabNode, type WindowNode } from './types';

/** An open window w worked tab by tab: a open and read, b, c, d saved. */
function reading(window: Partial<WindowNode> = {}, a: Partial<TabNode> = {}): TestTree {
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1, nextOnClose: 'order', ...window });
  tree.tab('a', 'w', { chromeTabId: 1, active: true, readingMark: true, ...a });
  for (const id of ['b', 'c', 'd']) tree.tab(id, 'w');
  return tree;
}

const set = (tree: TestTree, id: string, change: Partial<TabNode>) =>
  tree.nodes.set(id, { ...(tree.nodes.get(id) as TabNode), ...change });

describe('what the popup offers in a window worked tab by tab', () => {
  it('names the tab the tree marks with "Opens next": the queue first, then the order', () => {
    const tree = reading();
    expect(stepOn(tree.nodes, 'a')).toEqual({ windowId: 'w', next: { id: 'b' }, close: 'keep' });
    set(tree, 'd', { queueOrder: 1 });
    expect(stepOn(tree.nodes, 'a')?.next).toEqual({ id: 'd' });
    expect(nextShown(tree.nodes, 'w')).toBe('d');
  });

  it('goes on after the mark, not after the tab in front, and on to the top at the end', () => {
    const tree = reading({}, { readingMark: undefined });
    set(tree, 'c', { chromeTabId: 3, readingMark: true });
    expect(stepOn(tree.nodes, 'a')?.next).toEqual({ id: 'd' });
    set(tree, 'd', { chromeTabId: 4 });
    expect(stepOn(tree.nodes, 'a')?.next).toEqual({ id: 'b' });
  });

  it('at random says so, unless tabs wait in the queue', () => {
    const tree = reading({ nextOnClose: 'random' });
    expect(stepOn(tree.nodes, 'a')?.next).toBe('random');
    set(tree, 'c', { queueOrder: 1 });
    expect(stepOn(tree.nodes, 'a')?.next).toEqual({ id: 'c' });
  });

  it('no other saved tab: none; start tabs do not count', () => {
    for (const nextOnClose of ['order', 'random'] as const) {
      const tree = reading({ nextOnClose });
      set(tree, 'b', { chromeTabId: 2 });
      set(tree, 'c', { pinned: true });
      set(tree, 'd', { startTab: true });
      expect(stepOn(tree.nodes, 'a')?.next).toBeUndefined();
    }
  });

  it('a start tab stays open, and says which kind it is', () => {
    expect(stepOn(reading({}, { pinned: true }).nodes, 'a')?.close).toBe('pinned');
    expect(stepOn(reading({}, { startTab: true }).nodes, 'a')?.close).toBe('with-window');
  });

  it('an empty new tab page is not kept, unless something was put on it', () => {
    const url = 'chrome://newtab/';
    expect(stepOn(reading({}, { url }).nodes, 'a')?.close).toBe('discard');
    expect(stepOn(reading({}, { url, favoriteAt: 1 }).nodes, 'a')?.close).toBe('keep');
  });

  it('a private window keeps nothing; a window of a private list does', () => {
    const close = (list: string) =>
      stepOn(reading({ listId: listId(list) }, { url: 'about:blank' }).nodes, 'a')?.close;
    expect(close(PRIVATE_LIST)).toBe('private');
    expect(close('vault')).toBe('discard');
  });

  it('nothing outside such a window, for a saved tab or a window that closes', () => {
    expect(stepOn(reading({ nextOnClose: undefined }).nodes, 'a')).toBeUndefined();
    expect(stepOn(reading({ closingSince: 1 }).nodes, 'a')).toBeUndefined();
    expect(stepOn(reading().nodes, 'b')).toBeUndefined();
    expect(stepOn(reading().nodes, 'w')).toBeUndefined();
    expect(stepOn(reading().nodes, 'gone')).toBeUndefined();
  });
});

describe('the tab that opens', () => {
  it('is the one named, also when the queue changed since', () => {
    const tree = reading();
    set(tree, 'd', { queueOrder: 1 });
    expect(nextForStep(tree.nodes, 'w', 'b')).toEqual({ id: 'b', source: 'shown', wrapped: false });
    expect(nextForStep(tree.nodes, 'w', 'd')).toMatchObject({ id: 'd', source: 'queue' });
    expect(nextForStep(tree.nodes, 'w')?.id).toBe('d');
  });

  it('is the next as it is now when the one named cannot open any more', () => {
    for (const change of [{ pinned: true }, { startTab: true }]) {
      const tree = reading();
      set(tree, 'b', change);
      expect(nextForStep(tree.nodes, 'w', 'b')?.id).toBe('c');
    }
    const tree = reading();
    tree.window('other');
    tree.tab('elsewhere', 'other');
    for (const shown of ['elsewhere', 'gone', 'w']) {
      expect(nextForStep(tree.nodes, 'w', shown)?.id).toBe('b');
    }
  });

  it('is the one named also when it opened meanwhile, so that no other opens', () => {
    const tree = reading();
    set(tree, 'b', { chromeTabId: 2 });
    expect(nextForStep(tree.nodes, 'w', 'b')?.id).toBe('b');
    expect(nextForStep(tree.nodes, 'w')?.id).toBe('c');
  });

  it('none in a window that is not worked tab by tab (any more)', () => {
    expect(nextForStep(reading({ nextOnClose: undefined }).nodes, 'w', 'b')).toBeUndefined();
    expect(nextForStep(reading().nodes, 'a', 'b')).toBeUndefined();
  });
});
