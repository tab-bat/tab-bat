import { SvelteMap } from 'svelte/reactivity';
import { describe, expect, it } from 'vitest';
import { TestTree } from '@/lib/tree/test-tree';
import type { NodeId, TreeNode } from '@/lib/tree/types';
import { BULK_FROM, withChanges } from './node-map';

/** A tree with `count` windows of one tab each, as the view's map. */
function viewOf(count: number) {
  const tree = new TestTree();
  for (let w = 0; w < count; w++) {
    tree.window(`w${w}`);
    tree.tab(`t${w}`, `w${w}`);
  }
  return new SvelteMap<NodeId, TreeNode>(tree.nodes);
}

const renamed = (nodes: ReadonlyMap<NodeId, TreeNode>, ids: NodeId[]) =>
  ids.map((id) => ({ ...nodes.get(id)!, name: `new ${id}` }) as TreeNode);

describe('how the view takes in changes', () => {
  it('changes a few entries in the map itself', () => {
    const nodes = viewOf(BULK_FROM);
    const ids = Array.from({ length: BULK_FROM - 2 }, (_, w) => `w${w}`);
    const after = withChanges(nodes, renamed(nodes, ids), ['t19']);
    expect(after).toBe(nodes);
    expect(after.get('w0')).toMatchObject({ name: 'new w0' });
    expect(after.has('t19')).toBe(false);
  });

  it('makes a new map for many changed or deleted entries', () => {
    const nodes = viewOf(BULK_FROM);
    const size = nodes.size;
    const ids = Array.from({ length: BULK_FROM - 1 }, (_, w) => `w${w}`);
    const added = { ...nodes.get('t0')!, id: 'extra' } as TreeNode;
    const after = withChanges(nodes, [...renamed(nodes, ids), added], ['t19']);
    expect(after).not.toBe(nodes);
    expect(after.get('w0')).toMatchObject({ name: 'new w0' });
    expect(after.get('w18')).toMatchObject({ name: 'new w18' });
    expect(after.get('w19')).toBe(nodes.get('w19'));
    expect(after.get('extra')).toBe(added);
    expect(after.has('t19')).toBe(false);
    expect(after.size).toBe(size);
    // The old map is left as it was.
    expect(nodes.get('w0')).not.toHaveProperty('name');
    expect(nodes.size).toBe(size);
  });

  it('does not count new entries, deletes of unknown ones or unchanged ones', () => {
    const nodes = viewOf(BULK_FROM);
    const fresh = Array.from(
      { length: BULK_FROM },
      (_, i) => ({ ...nodes.get('t0')!, id: `new${i}` }) as TreeNode,
    );
    const same = [...nodes.values()];
    const unknown = Array.from({ length: BULK_FROM }, (_, i) => `gone${i}`);
    const after = withChanges(nodes, [...fresh, ...same], unknown);
    expect(after).toBe(nodes);
    expect(after.get('new0')).toBe(fresh[0]);
  });
});
