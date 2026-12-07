/**
 * The "ghost": a window opened from the archive that is only out for a visit. Someone who
 * opens one tab of an archived window usually wants to look something up briefly; when it
 * closes, the window goes back to the archive whole, the tabs that were open kept as saved
 * entries, instead of staying in the list as a saved window.
 *
 * The window remembers what it held when it came out (`fromArchive`, a print of its list and
 * its entries). It is a ghost as long as it still holds just that and nothing the user chose
 * to keep: no name, star, "one by one only", note, separator, or tab with a note or a star,
 * and not worked through tab by tab (`nextOnClose`: there a closed tab is done and goes).
 * Another tab, a tab taken out, a move to another list, a note: it is a normal window. What
 * counts is how the window is now, so taking such a change back (undo, or a new tab closed
 * again) makes it a ghost again, and a change coming from another device counts like one
 * made here. A move of the window in its list, and "Keep", forget the print (see `TreeSync`).
 * Pure, over a node lookup.
 */
import { holdsKept } from './archive';
import { MAIN_LIST, type NodeId, type TreeNode } from './types';

type Lookup = (id: NodeId) => TreeNode | undefined;

/**
 * `fromArchive` of a window the user chose to keep ("Keep in the list"): no longer a ghost,
 * and when it closes it stays whole as a saved window, like a named one, also its tabs that
 * were never opened. A print is eight hex digits, so it never reads like this.
 */
export const KEPT_FROM_ARCHIVE = 'kept';

/**
 * A print of a window's list and entries: the same as long as no entry comes or goes (tabs
 * opening, closing as saved, loading another page or moving within it do not change it).
 * A short hash (FNV-1a, 32 bits): a collision would only let a changed window go back to the
 * archive with what it holds then, losing nothing.
 */
export function ghostPrint(get: Lookup, windowId: NodeId): string | undefined {
  const window = get(windowId);
  if (window?.type !== 'window') return undefined;
  const ids: NodeId[] = [];
  // One step after another (no recursion), so that a deep window does not overflow the stack.
  const stack = [...window.children];
  while (stack.length > 0) {
    const node = get(stack.pop()!);
    if (!node) continue;
    ids.push(node.id);
    stack.push(...node.children);
  }
  ids.sort();
  return fnv1a([window.listId ?? MAIN_LIST, ...ids].join('\n'));
}

/** Whether a window is a ghost now: opened from the archive and unchanged since. */
export function isGhost(get: Lookup, windowId: NodeId): boolean {
  const window = get(windowId);
  if (window?.type !== 'window' || window.fromArchive === undefined) return false;
  if (window.fromArchive === KEPT_FROM_ARCHIVE || window.archivedAt !== undefined) return false;
  // Worked through tab by tab: a closed tab goes as in any such window, not kept as saved.
  if (window.nextOnClose) return false;
  if (holdsKept(get, windowId)) return false;
  return ghostPrint(get, windowId) === window.fromArchive;
}

/**
 * What becomes of a window that closes, if it is a ghost: back to the archive whole, its open
 * tabs kept as saved entries; or, when the archive of its list keeps no windows (it was set
 * to none meanwhile), kept whole as a saved window, since the archive would delete it and
 * closing a window brought out to look at is no reason to lose it. A window the user chose
 * to keep (`KEPT_FROM_ARCHIVE`) is kept whole too. Undefined for any other window: the usual
 * rules of closing apply.
 */
export function ghostClosing(
  get: Lookup,
  windowId: NodeId,
  archiveSize: number,
): 'archive' | 'keep' | undefined {
  const window = get(windowId);
  if (window?.type !== 'window' || window.children.length === 0) return undefined;
  if (window.fromArchive === KEPT_FROM_ARCHIVE) return 'keep';
  if (!isGhost(get, windowId)) return undefined;
  return archiveSize === 0 ? 'keep' : 'archive';
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
