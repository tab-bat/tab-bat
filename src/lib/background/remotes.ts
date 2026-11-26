/** The trees shown read only (out of the tracker, so that which one wins can be tested). */
import { normalizeNodes } from '../backup-check';
import { t } from '../i18n';
import type { NodeId, TreeNode } from '../tree/types';
import type { RemoteTree } from './sync-engine';

/**
 * The other computers (sync), the other rooms and the passive lists, read only: those read
 * from the storage locations first; a list parked here only where the locations do not have
 * it.
 */
export function allRemotes(
  synced: readonly RemoteTree[],
  passive: readonly RemoteTree[],
): RemoteTree[] {
  const ids = new Set(synced.map((remote) => remote.machine.id));
  return [...synced, ...passive.filter((remote) => !ids.has(remote.machine.id))];
}

/**
 * The nodes of a tree shown read only (a list not loaded into the tree here), made sound as
 * a backup's are: what another participant sent is outside, and such a list does not pass
 * the lift a loaded one gets (`applyShared`). Entries deeper than `MAX_DEPTH` go into a
 * window "found again", loops and doubles are undone, so that the view, the search and a
 * copy from it never walk deeper than the bound. A copy into the tree gives the same shape.
 * The window gets the same id each time, so that it stays open in the view from round to round.
 * What cannot be shown at all (more nodes than a backup may hold) is an error of the tree.
 */
export function readOnlyNodes(nodes: readonly TreeNode[]): Pick<RemoteTree, 'nodes' | 'error'> {
  try {
    return { nodes: normalizeNodes(nodes, undefined, () => foundAgainId(nodes)).nodes };
  } catch {
    // ignore: the one thing the check throws is "not readable at all" (too many nodes, or
    // none); the tree carries that as its error and the view says so.
    return { nodes: [], error: t.background.damaged };
  }
}

/** An id for the window "found again" that no node of the tree has: the same each time. */
function foundAgainId(nodes: readonly TreeNode[]): NodeId {
  const taken = new Set(nodes.map((node) => node.id));
  let id: NodeId = 'found-again';
  while (taken.has(id)) id += '-';
  return id;
}
