import { describe, expect, it } from 'vitest';
import { topLevelOf } from '@/lib/tree/lists';
import { TestTree } from '@/lib/tree/test-tree';
import { moveTargetAtFocus, splitPartners, TreeSelection } from './tree-selection.svelte';

/**
 * w (open, 1): a (open, split view 5 with b), b, c with d below it; v: e;
 * a separator s on the top level.
 */
function sample() {
  const tree = new TestTree();
  tree.window('w', { chromeWindowId: 1 });
  tree.tab('a', 'w', { chromeTabId: 1, splitViewId: 5 });
  tree.tab('b', 'w', { chromeTabId: 2, splitViewId: 5 });
  tree.tab('c', 'w');
  tree.tab('d', 'c');
  tree.window('v', { chromeWindowId: 2 });
  tree.tab('e', 'v', { chromeTabId: 3, splitViewId: 5 });
  tree.separator('s');
  return tree.nodes;
}

const order = ['w', 'a', 'b', 'c', 'd', 'v', 'e', 's'];

function selection() {
  return new TreeSelection({ nodes: sample(), order });
}

describe('selecting rows', () => {
  it('alone, added or removed with Ctrl, a range with Shift', () => {
    const s = selection();
    s.select('c');
    expect([...s.selected]).toEqual(['c']);
    expect(s.anchorId).toBe('c');
    expect(s.focusId).toBe('c');
    s.select('a', { toggle: true });
    expect([...s.selected].sort()).toEqual(['a', 'c']);
    s.select('a', { toggle: true });
    expect([...s.selected]).toEqual(['c']);
    expect(s.anchorId).toBe('a');
    s.select('d', { range: true });
    expect([...s.selected]).toEqual(['a', 'b', 'c', 'd']);
    // With Ctrl too, the range is added.
    s.select('c');
    s.select('e', { range: true, toggle: true });
    expect([...s.selected]).toEqual(['c', 'd', 'v', 'e']);
    expect(s.focusId).toBe('e');
  });

  it('a range without an anchor selects the row alone', () => {
    const s = selection();
    s.select('b', { range: true });
    expect([...s.selected]).toEqual(['b']);
  });

  it('the lasso replaces or extends it; clearing drops the anchor too', () => {
    const s = selection();
    s.select('a');
    s.selectAll(['c', 'd']);
    expect([...s.selected]).toEqual(['c', 'd']);
    s.selectAll(['e'], { add: true });
    expect([...s.selected]).toEqual(['c', 'd', 'e']);
    s.clear();
    expect(s.selected.size).toBe(0);
    expect(s.anchorId).toBeUndefined();
  });

  it('a deleted row leaves the selection, the anchor and the focus', () => {
    const s = selection();
    s.select('a');
    s.select('c', { toggle: true });
    s.forget('c');
    expect([...s.selected]).toEqual(['a']);
    expect(s.anchorId).toBeUndefined();
    expect(s.focusId).toBeUndefined();
    s.forget('x');
    expect([...s.selected]).toEqual(['a']);
  });

  it('one row is the tab stop', () => {
    const s = selection();
    expect(s.tabStopId).toBe('w');
    s.select('c');
    expect(s.tabStopId).toBe('c');
  });
});

describe('what an action applies to', () => {
  it('the selection if the row is part of it, outermost, in view order', () => {
    const s = selection();
    expect(s.targetsFor('c')).toEqual(['c']);
    s.select('d');
    s.select('c', { toggle: true });
    expect(s.targetsFor('c')).toEqual(['c']);
    expect(s.targetsFor('w')).toEqual(['w']);
    // Each entry itself: the selected tab below a selected tab counts too.
    expect(s.selectedFor('c')).toEqual(['c', 'd']);
    expect(s.selectedFor('a')).toEqual(['a']);
    s.clear();
    s.select('c');
    expect(s.selectedFor('c')).toEqual(['c']);
  });

  it('a tab in a split view goes with its partner in its window', () => {
    const s = selection();
    expect(s.targetsFor('a')).toEqual(['a', 'b']);
    s.select('b');
    s.select('a', { toggle: true });
    expect(s.targetsFor('a')).toEqual(['a', 'b']);
  });

  it('split partners: open tabs of the same split view in the same window only', () => {
    const nodes = sample();
    expect(splitPartners(nodes, 'a')).toEqual(['b']);
    expect(splitPartners(nodes, 'e')).toEqual([]);
    expect(splitPartners(nodes, 'c')).toEqual([]);
    expect(splitPartners(nodes, 'w')).toEqual([]);
    const tree = new TestTree();
    tree.window('w');
    tree.tab('saved', 'w', { splitViewId: 5 });
    expect(splitPartners(tree.nodes, 'saved')).toEqual([]);
  });
});

describe('moving without dragging', () => {
  it('the entries look dragged until placed or let go', () => {
    const s = selection();
    s.dragAlone = true;
    s.startMoving(['c']);
    expect(s.moveIds).toEqual(['c']);
    expect(s.dragIds).toEqual(['c']);
    expect(s.dragAlone).toBe(false);
    s.dropTarget = { id: 'e', position: 'after' };
    expect(s.moveTarget('mark')).toEqual({ id: 'e', position: 'after' });
    expect(s.stopMoving()).toBe(true);
    expect(s.moveIds).toEqual([]);
    expect(s.dragIds).toEqual([]);
    expect(s.dropTarget).toBeUndefined();
    expect(s.stopMoving()).toBe(false);
  });

  it('from the keyboard: after the focused row, else into it, else after its top entry', () => {
    const s = selection();
    s.startMoving(['c']);
    s.focusId = 'e';
    expect(s.moveTarget('focus')).toEqual({ id: 'e', position: 'after' });
    const nodes = sample();
    // A window goes after a window, not after a tab in it.
    expect(moveTargetAtFocus(nodes, ['w'], 'e')).toEqual({ id: 'v', position: 'after' });
    expect(moveTargetAtFocus(nodes, ['a'], 'v')).toEqual({ id: 'v', position: 'inside' });
    // The focus among them, none, or nothing moving: nowhere.
    expect(moveTargetAtFocus(nodes, ['c', 'e'], 'e')).toBeUndefined();
    expect(moveTargetAtFocus(nodes, ['c'], undefined)).toBeUndefined();
    expect(moveTargetAtFocus(nodes, [], 'e')).toBeUndefined();
    // Nowhere it may go.
    expect(moveTargetAtFocus(nodes, ['w'], 'gone')).toBeUndefined();
  });

  it('a window has no place next to or in a window of the archive; a tab has one in it', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.tab('a', 'w');
    tree.window('old', { archivedAt: 1 });
    tree.tab('o', 'old');
    for (const id of ['old', 'o']) {
      expect(moveTargetAtFocus(tree.nodes, ['w'], id)).toBeUndefined();
    }
    expect(moveTargetAtFocus(tree.nodes, ['a'], 'old')).toEqual({ id: 'old', position: 'inside' });
    expect(moveTargetAtFocus(tree.nodes, ['old'], 'a')).toEqual({ id: 'w', position: 'after' });
  });

  it('the top entry of a row (the one `topLevelOf` of the lists)', () => {
    const nodes = sample();
    expect(topLevelOf(nodes, 'd')?.id).toBe('w');
    expect(topLevelOf(nodes, 's')?.id).toBe('s');
    expect(topLevelOf(nodes, 'gone')).toBeUndefined();
  });
});
