import { describe, expect, it } from 'vitest';
import { dropTargetFor } from './drop-target';
import { TestTree } from './test-tree';

/** w1: a, b; w2: c; then a section s with w3, w4, and a section s2 with w5. */
function sample() {
  const tree = new TestTree();
  tree.window('w1');
  tree.tab('a', 'w1');
  tree.tab('b', 'w1');
  tree.window('w2');
  tree.tab('c', 'w2');
  tree.separator('s');
  tree.window('w3');
  tree.window('w4');
  tree.separator('s2');
  tree.window('w5');
  return tree.nodes;
}

describe('dropTargetFor', () => {
  it('goes before, into or after a tab by where the pointer is', () => {
    const nodes = sample();
    expect(dropTargetFor(nodes, ['c'], 'a', 0.1)).toEqual({ id: 'a', position: 'before' });
    expect(dropTargetFor(nodes, ['c'], 'a', 0.4)).toEqual({ id: 'a', position: 'inside' });
    expect(dropTargetFor(nodes, ['c'], 'a', 0.6)).toEqual({ id: 'a', position: 'inside' });
    expect(dropTargetFor(nodes, ['c'], 'a', 0.9)).toEqual({ id: 'a', position: 'after' });
  });

  it('merges a window into a window, else puts it before or after', () => {
    const nodes = sample();
    expect(dropTargetFor(nodes, ['w2'], 'w1', 0.5)).toEqual({ id: 'w1', position: 'inside' });
    expect(dropTargetFor(nodes, ['w2'], 'w1', 0.1)).toEqual({ id: 'w1', position: 'before' });
  });

  it('takes the nearest place allowed: a window over a tab', () => {
    const nodes = sample();
    // A window cannot go into or next to a tab.
    expect(dropTargetFor(nodes, ['w2'], 'a', 0.5)).toBeUndefined();
    // A tab cannot go into nor next to a window on the top level, only into it.
    expect(dropTargetFor(nodes, ['c'], 'w1', 0.1)).toEqual({ id: 'w1', position: 'inside' });
  });

  it('never lands on a dragged row, or without anything dragged', () => {
    const nodes = sample();
    expect(dropTargetFor(nodes, ['a', 'b'], 'b', 0.5)).toBeUndefined();
    expect(dropTargetFor(nodes, [], 'a', 0.5)).toBeUndefined();
    expect(dropTargetFor(nodes, ['a'], 'missing', 0.5)).toBeUndefined();
  });

  it('shows where a whole section lands, and moves the heading alone with Shift', () => {
    const nodes = sample();
    // Dropped on a row of another section, it goes after that whole section.
    expect(dropTargetFor(nodes, ['s'], 'w5', 0.2)).toEqual({ id: 'w5', position: 'after' });
    // On the upper half of another heading: before that section.
    expect(dropTargetFor(nodes, ['s2'], 's', 0.2)).toEqual({ id: 's', position: 'before' });
    // Where it is already: nowhere to show.
    expect(dropTargetFor(nodes, ['s'], 'w1', 0.2)).toBeUndefined();
    // Alone, the heading goes like any row; into a window as a separator.
    expect(dropTargetFor(nodes, ['s'], 'w1', 0.5, { alone: true })).toEqual({
      id: 'w1',
      position: 'inside',
    });
  });
});
