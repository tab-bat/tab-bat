/**
 * The view after a patch that changes many entries at once: it replaces its map instead of
 * changing it entry by entry (see `withChanges`), and whatever read the map follows, as
 * after a small patch. Run with Svelte's browser code: effects do not run otherwise.
 */
import { flushSync } from 'svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { TestTree } from '@/lib/tree/test-tree';
import type { TreeNode } from '@/lib/tree/types';
import { connectedView } from '@/test/view';
import { BULK_FROM } from './node-map';

const WINDOWS = BULK_FROM + 5;

/** A view of a tree with many windows of two tabs each, and what a reader of it saw. */
function watched() {
  const tree = new TestTree();
  for (let w = 0; w < WINDOWS; w++) {
    tree.window(`w${w}`);
    tree.tab(`w${w}a`, `w${w}`);
    tree.tab(`w${w}b`, `w${w}`);
  }
  const view = connectedView(tree.nodes);
  const seen: { rows: number; collapsed: boolean | undefined }[] = [];
  const stop = $effect.root(() => {
    $effect(() => {
      seen.push({
        rows: view.client.order.length,
        collapsed: view.client.nodes.get('w3')?.collapsed,
      });
    });
  });
  flushSync();
  return { ...view, tree, seen, stop };
}

/** The windows from `from` to before `to`, collapsed or expanded. */
function windows(tree: TestTree, from: number, to: number, collapsed: boolean): TreeNode[] {
  return Array.from({ length: to - from }, (_, i) => ({
    ...tree.nodes.get(`w${from + i}`)!,
    collapsed,
  }));
}

describe('a patch with many changes in the view', () => {
  beforeEach(() => fakeBrowser.reset());

  it('replaces the map, and the readers follow', () => {
    const { client, receive, tree, seen, stop } = watched();
    const before = client.nodes;
    receive({ type: 'patch', upserts: windows(tree, 0, WINDOWS, true), deletes: [] });
    flushSync();
    expect(client.nodes).not.toBe(before);
    expect(seen.at(-1)).toEqual({ rows: WINDOWS, collapsed: true });

    // Expanded again, a few at a time: the map stays, the readers follow as well.
    const now = client.nodes;
    receive({ type: 'patch', upserts: windows(tree, 0, 5, false), deletes: [] });
    flushSync();
    expect(client.nodes).toBe(now);
    expect(seen.at(-1)).toEqual({ rows: WINDOWS + 10, collapsed: false });
    stop();
  });

  it('drops many deleted entries, also from the selection', () => {
    const { client, receive, tree, seen, stop } = watched();
    client.select('w3a');
    expect(client.selection.has('w3a')).toBe(true);
    // Every window's tabs go, the windows stay (without children).
    const tabs = [...tree.nodes.keys()].filter((id) => tree.nodes.get(id)?.type === 'tab');
    const emptied = Array.from({ length: WINDOWS }, (_, w) => ({
      ...tree.nodes.get(`w${w}`)!,
      children: [],
    }));
    receive({ type: 'patch', upserts: emptied, deletes: tabs });
    flushSync();
    expect(seen.at(-1)?.rows).toBe(WINDOWS);
    expect(client.nodes.has('w3a')).toBe(false);
    expect(client.selection.has('w3a')).toBe(false);
    stop();
  });
});
