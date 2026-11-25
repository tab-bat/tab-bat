/**
 * Large trees for tests that hold the hot paths to a time budget: one window with thousands
 * of tabs, side by side or each below the one before. A budget is generous (several times
 * what it takes today, also with coverage on a slow machine), so it fails on work that grows
 * quadratically with the size, not on a busy machine.
 */
import { expect } from 'vitest';
import { Tree } from '../tree/tree';
import { ROOT_ID, type ListId, type NodeId } from '../tree/types';

/** Runs `run`, expects it to take less than `budgetMs`, and gives what it returned. */
export function withinBudget<T>(label: string, budgetMs: number, run: () => T): T {
  const started = performance.now();
  const result = run();
  const took = performance.now() - started;
  expect(took, `${label}: took ${Math.round(took)} ms`).toBeLessThan(budgetMs);
  return result;
}

/** The same for work that waits. */
export async function withinBudgetAsync<T>(
  label: string,
  budgetMs: number,
  run: () => Promise<T>,
): Promise<T> {
  const started = performance.now();
  const result = await run();
  const took = performance.now() - started;
  expect(took, `${label}: took ${Math.round(took)} ms`).toBeLessThan(budgetMs);
  return result;
}

/** The ids of the tabs `oneWindow` makes, in the order they are in. */
export const tabIds = (count: number): NodeId[] => Array.from({ length: count }, (_, i) => `t${i}`);

/**
 * A tree with one saved window `w` and `count` saved tabs: side by side in the window
 * (`wide`), or each below the one before (`deep`).
 */
export function oneWindow(count: number, shape: 'wide' | 'deep', listId?: ListId): Tree {
  const tree = Tree.empty();
  tree.insert(
    {
      id: 'w',
      type: 'window',
      chromeWindowId: null,
      createdAt: 1,
      ...(listId !== undefined ? { listId } : {}),
    },
    ROOT_ID,
  );
  const ids = tabIds(count);
  tree.insertAll(
    ids.map((id, i) => ({
      node: {
        id,
        type: 'tab' as const,
        chromeTabId: null,
        url: `https://example.com/${i}`,
        title: `Page ${i}`,
        pinned: false,
        active: false,
      },
      parentId: shape === 'deep' && i > 0 ? ids[i - 1]! : 'w',
    })),
  );
  return tree;
}
