/**
 * Chrome unpins every pinned tab just before it closes it: when its window closes and when
 * the tab alone closes, it reports `pinned: false` a few milliseconds before the close.
 * Taken at once, a saved entry (a closed window, a tab with a note or a star) lost its pin.
 * An unpin from the browser therefore waits a moment and counts only if the tab is still
 * there, unpinned, and linked to the same entry. Pinning counts at once, as before.
 */
import type { BrowserTab } from '../tree/sync';
import type { NodeId } from '../tree/types';

/** How long an unpin from the browser waits for a close that may follow it. */
export const UNPIN_WAIT_MS = 100;

/**
 * Whether an update from the browser holds back its unpin: only an unpin, only of an entry
 * that is pinned, and only where the browser unpins before a close (not Firefox).
 */
export function holdsUnpin(
  change: { pinned?: boolean },
  entry: { pinned: boolean } | undefined,
  unpinsBeforeClose: boolean,
): boolean {
  return unpinsBeforeClose && change.pinned === false && entry?.pinned === true;
}

/**
 * Whether a held unpin counts after the wait: the tab is still open (read again), not
 * pinned again, and its entry is still the one the unpin was held for (not closed,
 * replaced by a tab with another id, moved to another tab or deleted meanwhile).
 */
export function unpinApplies(
  tab: BrowserTab | undefined,
  { heldFor, linked }: { heldFor: NodeId; linked: NodeId | undefined },
): tab is BrowserTab {
  return tab !== undefined && !tab.pinned && linked === heldFor;
}
