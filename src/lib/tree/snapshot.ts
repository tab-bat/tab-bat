/**
 * A whole tree sent to a view again (after the background restarted) against what the view
 * has: only what differs is taken, so that the view does not draw thousands of unchanged
 * rows again. Pure, for `TreeClient`.
 */
import { own } from '../guards';
import type { NodeId, TreeNode } from './types';

/** Whether two values of a node (as sent: plain data) are the same. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
  }
  const recordA = a as Record<string, unknown>;
  const recordB = b as Record<string, unknown>;
  const keys = Object.keys(recordA);
  return (
    keys.length === Object.keys(recordB).length &&
    keys.every(
      (key) => Object.hasOwn(recordB, key) && sameValue(own(recordA, key), own(recordB, key)),
    )
  );
}

/** What a view changes for a snapshot: the nodes that are new or differ, and those gone. */
export function snapshotChanges(
  current: ReadonlyMap<NodeId, TreeNode>,
  nodes: readonly TreeNode[],
): { changed: TreeNode[]; gone: NodeId[] } {
  const ids = new Set(nodes.map((node) => node.id));
  const gone = [...current.keys()].filter((id) => !ids.has(id));
  const changed = nodes.filter((node) => {
    const now = current.get(node.id);
    return now === undefined || !sameValue(now, node);
  });
  return { changed, gone };
}
