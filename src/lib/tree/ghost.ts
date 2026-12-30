/**
 * The "ghost": a window opened from the archive that is only out for a visit. Someone who
 * opens one tab of an archived window usually wants to look something up briefly; when it
 * closes, the window goes back to the archive whole, the tabs that were open kept as saved
 * entries, instead of staying in the list as a saved window.
 *
 * The window remembers what it held when it came out (`fromArchive`, a print of its list and
 * its entries, with what of it the user had chosen to keep: a named window goes there with
 * "Move to the archive"). It is a ghost as long as it still holds just that and nothing more
 * the user chose to keep: no new name, star, "one by one only", note, separator, or tab with a
 * note or a star, not marked "Open at start", and not worked through tab by tab (`nextOnClose`:
 * there a closed tab is done and goes). A name or mark taken away leaves it a ghost.
 * Another tab, a tab taken out, a move to another list, a note: it is a normal window. What
 * counts is how the window is now, so taking such a change back (undo, or a new tab closed
 * again) makes it a ghost again, and a change coming from another device counts like one
 * made here. A move of the window in its list, and "Keep in the list", forget the print (see
 * `TreeSync`); the latter keeps the window for good, on every device (`keepInList`).
 * Pure, over a node lookup.
 */
import { isKeptIn } from './archive';
import { MAIN_LIST, type NodeId, type TreeNode, type WindowNode } from './types';

type Lookup = (id: NodeId) => TreeNode | undefined;

/**
 * `fromArchive` of a window with a tab or tab group the user closed with "Close and keep": no
 * longer a ghost, and when it closes next it stays whole as a saved window, also its tabs that
 * were never opened. After that it is a window like any other, unlike one with `keepInList`.
 * Up to 1.5 "Keep in the list" set this too. A print is eight hex digits, so it never reads
 * like this.
 */
export const KEPT_FROM_ARCHIVE = 'kept';

/**
 * A print of a window's list and entries, followed by what kept it then, each by its name
 * (`contentOf`). The hash is the same as long as no entry comes or goes (tabs opening, closing as
 * saved, loading another page or moving within it do not change it).
 * A short hash (FNV-1a, 32 bits): a collision would only let a changed window go back to the
 * archive with what it holds then, losing nothing.
 */
export function ghostPrint(get: Lookup, windowId: NodeId): string | undefined {
  const window = get(windowId);
  if (window?.type !== 'window') return undefined;
  const { entries, marks } = contentOf(get, window);
  return [fnv1a(entries), ...marks].join('\n');
}

/** What a window holds: its list and entries as text, and what keeps it. */
function contentOf(get: Lookup, window: WindowNode): { entries: string; marks: string[] } {
  const ids: NodeId[] = [];
  const kept: string[] = [];
  // One step after another (no recursion), so that a deep window does not overflow the stack.
  const stack = [...window.children];
  while (stack.length > 0) {
    const node = get(stack.pop()!);
    if (!node) continue;
    ids.push(node.id);
    if (isKeptIn(node, window)) kept.push(`kept ${node.id}`);
    stack.push(...node.children);
  }
  ids.sort();
  kept.sort();
  return {
    entries: [window.listId ?? MAIN_LIST, ...ids].join('\n'),
    marks: [
      ...(window.name ? ['name'] : []),
      ...(window.favoriteAt !== undefined ? ['favorite'] : []),
      ...(window.locked ? ['locked'] : []),
      ...kept,
    ],
  };
}

/**
 * Whether a window is a ghost now: opened from the archive, with the entries it had there and no
 * mark it did not have. A mark taken away leaves it a ghost. A print without marks is a hash
 * alone: the window had none then, or the print is of a build that put them into the hash.
 */
export function isGhost(get: Lookup, windowId: NodeId): boolean {
  const window = get(windowId);
  if (window?.type !== 'window' || window.fromArchive === undefined) return false;
  if (window.fromArchive === KEPT_FROM_ARCHIVE || window.archivedAt !== undefined) return false;
  // Kept for good, here or on another device that had it open from the archive or took it back.
  if (window.keepInList) return false;
  // Worked through tab by tab: a closed tab goes as in any such window, not kept as saved.
  if (window.nextOnClose) return false;
  // Marked to open at the start, on this device: it has to be in the list for that. So not back to
  // the archive, also when it had the mark there already.
  if (window.openAtStart) return false;
  const [hash, ...had] = window.fromArchive.split('\n');
  const { entries, marks } = contentOf(get, window);
  if (had.length === 0) return hash === fnv1a([entries, ...marks].join('\n'));
  return hash === fnv1a(entries) && marks.every((mark) => had.includes(mark));
}

/**
 * What becomes of a window that closes, if it is a ghost: back to the archive whole, its open
 * tabs kept as saved entries; or, when the archive of its list keeps no windows (it was set
 * to none meanwhile), kept whole as a saved window, since the archive would delete it and
 * closing a window brought out to look at is no reason to lose it. One with a tab closed and
 * kept (`KEPT_FROM_ARCHIVE`) is kept whole too. Undefined for any other window: the usual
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

export function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
