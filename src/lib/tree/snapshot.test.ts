import { describe, expect, it } from 'vitest';
import { largeTree, LONG_TEST_MS, withinBudget } from '../test/large';
import { sameValue, snapshotChanges } from './snapshot';
import { ROOT_ID, type TabNode, type TreeNode } from './types';

const tab = (id: string, extra: Partial<TabNode> = {}): TabNode => ({
  id,
  type: 'tab',
  parentId: ROOT_ID,
  children: [],
  chromeTabId: null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
  ...extra,
});

describe('a snapshot against what the view has', () => {
  it('takes only what is new or differs, and names what is gone', () => {
    const current = new Map<string, TreeNode>([
      ['a', tab('a')],
      ['b', tab('b')],
      ['c', tab('c', { children: ['x'] })],
      ['gone', tab('gone')],
    ]);
    const changes = snapshotChanges(current, [
      tab('a'),
      tab('b', { title: 'New title' }),
      tab('c', { children: ['x', 'y'] }),
      tab('new'),
    ]);
    expect(changes.changed.map((node) => node.id)).toEqual(['b', 'c', 'new']);
    expect(changes.gone).toEqual(['gone']);
  });

  it('compares values as plain data', () => {
    expect(sameValue({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(sameValue({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false);
    expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameValue({ a: 1, c: 2 }, { a: 1, b: 2 })).toBe(false);
    expect(sameValue([1], { 0: 1 })).toBe(false);
    expect(sameValue([1, 2], [1])).toBe(false);
    expect(sameValue(null, {})).toBe(false);
    expect(sameValue('a', 'a')).toBe(true);
  });

  it(
    'a large tree sent again unchanged: nothing to take, in the budget',
    { timeout: LONG_TEST_MS },
    () => {
      const nodes = [...largeTree().all()];
      const current = new Map(nodes.map((node) => [node.id, node]));
      // As it arrives through a message: copies.
      const copies = structuredClone(nodes);
      const changes = withinBudget('snapshot', 400, () => snapshotChanges(current, copies));
      expect(changes).toEqual({ changed: [], gone: [] });
    },
  );
});
