/** The trees shown read only (out of the tracker, so that which one wins can be tested). */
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
