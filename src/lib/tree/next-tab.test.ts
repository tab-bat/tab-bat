import { describe, expect, it } from 'vitest';
import { expectInBudget, LONG_TEST_MS } from '../test/large';
import { nextTab, tabsInOrder } from './next-tab';
import { Tree } from './tree';
import { ROOT_ID } from './types';

const tab = (id: string, open = false) => ({
  id,
  type: 'tab' as const,
  chromeTabId: open ? Number(id.replace(/\D/g, '')) || 1 : null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
});

/** A window: t1 (open), t2 with t3 below it, a group with t4 and t5, then t6. */
function setup() {
  const tree = Tree.empty();
  tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
  tree.insert(tab('t1', true), 'w');
  tree.insert(tab('t2'), 'w');
  tree.insert(tab('t3'), 't2');
  tree.insert(
    { id: 'g', type: 'group', chromeGroupId: null, title: '', color: 'blue', collapsed: false },
    'w',
  );
  tree.insert(tab('t4'), 'g');
  tree.insert(tab('t5'), 'g');
  tree.insert(tab('t6'), 'w');
  return tree;
}

describe('the next tab after one closes', () => {
  it('goes through nested tabs and groups in the order of the list', () => {
    expect(tabsInOrder(setup().map, 'w').map((t) => t.id)).toEqual([
      't1',
      't2',
      't3',
      't4',
      't5',
      't6',
    ]);
  });

  it('in order: the next saved one after the closed tab, else the one before', () => {
    const tree = setup();
    expect(nextTab(tree.map, 'w', 'order', 't1')).toBe('t2');
    expect(nextTab(tree.map, 'w', 'order', 't3')).toBe('t4');
    expect(nextTab(tree.map, 'w', 'order', 't6')).toBe('t5');
    // The closed tab is still there as a saved one: it does not open itself again.
    expect(nextTab(tree.map, 'w', 'order', 't2', new Set(['t2']))).toBe('t3');
  });

  it('several closed at once: none of them, one after the last', () => {
    const tree = setup();
    expect(nextTab(tree.map, 'w', 'order', 't4', new Set(['t4', 't5']))).toBe('t6');
  });

  it('at random: only saved tabs, and none when all are through', () => {
    const tree = setup();
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++)
      seen.add(nextTab(tree.map, 'w', 'random', undefined, new Set(), () => i / 6)!);
    expect([...seen].sort()).toEqual(['t2', 't3', 't4', 't5', 't6']);
    for (const id of ['t2', 't3', 't4', 't5', 't6']) tree.update(id, { chromeTabId: 9 } as never);
    expect(nextTab(tree.map, 'w', 'random')).toBeUndefined();
    expect(nextTab(tree.map, 'w', 'order', 't1')).toBeUndefined();
  });

  it('is quick with many tabs', { timeout: LONG_TEST_MS }, () => {
    const tree = Tree.empty();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
    for (let i = 0; i < 5000; i++) tree.insert(tab(`x${i}`), 'w');
    const start = performance.now();
    for (let i = 0; i < 50; i++) nextTab(tree.map, 'w', i % 2 ? 'order' : 'random', `x${i * 90}`);
    expectInBudget('50 times the next tab', 500, performance.now() - start);
  });
});
