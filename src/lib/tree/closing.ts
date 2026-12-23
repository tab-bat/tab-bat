/**
 * What becomes of a window that was closed in the browser, worked out before it happens: the
 * tree shows it during the grace period (`closingSince`), before `TreeSync.finishClosing`
 * decides. The same rules as there, pure, over a node lookup.
 */
import { isFavoriteGroup, isKeptIn } from './archive';
import { ghostClosing } from './ghost';
import { isBlankPage } from './new-tab';
import { isStartTab } from './start-tabs';
import { staysWhenClosed } from './start-windows';
import {
  isKeptWindow,
  isOpen,
  type NodeId,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from './types';

/**
 * - `archive`: the window goes to the archive (a window opened from the archive goes back).
 * - `keep`: it stays in the list as a saved window, its saved entries kept (also a window of
 *   a section marked "Open at start", which is to open at the next start).
 * - `split`: its saved entries stay in the list; its other open tabs go to the archive as a
 *   window of their own.
 * - `trim`: its saved entries stay; its other open tabs go, since its list keeps no archive or
 *   they are new tab pages only.
 * - `remove`: nothing of it stays (a list kept in memory only, no archive and nothing saved, a
 *   window without entries that is not kept by itself, or one of new tab pages only).
 */
export type ClosingOutcome = 'archive' | 'keep' | 'split' | 'trim' | 'remove';

/** The tooltip of the closing mark: its outcome, or a trim of new tab pages in a list with an archive. */
export type ClosingTitle = ClosingOutcome | 'trimNewTabs';

/**
 * Which tooltip the closing mark shows: a `trim` in a list that keeps an archive drops new tab
 * pages only, so it must not say that the list keeps no archive.
 */
export function closingTitleOf(outcome: ClosingOutcome, archiveSize: number): ClosingTitle {
  return outcome === 'trim' && archiveSize !== 0 ? 'trimNewTabs' : outcome;
}

/**
 * What closing does to a window now: `archiveSize` is how many windows its list's archive
 * keeps (0 for none), `neverStored` whether its list is kept in memory only. `followsFront`:
 * Labs "the reading mark follows the tab in front", under which closing a window worked tab by
 * tab is a pause that keeps all its open tabs (`staysToRead`).
 */
export function closingOutcome(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  windowId: NodeId,
  archiveSize: number,
  neverStored: boolean,
  followsFront = false,
): ClosingOutcome | undefined {
  const get = (id: NodeId) => nodes.get(id);
  const window = get(windowId);
  if (window?.type !== 'window') return undefined;
  if (neverStored) return 'remove';
  const ghost = ghostClosing(get, windowId, archiveSize);
  if (ghost !== undefined) return ghost;
  const descendants: TreeNode[] = [];
  // One step after another (no recursion), so that a deep window does not overflow the stack.
  const stack = [...window.children];
  while (stack.length > 0) {
    const node = get(stack.pop()!);
    if (!node) continue;
    descendants.push(node);
    stack.push(...node.children);
  }
  // A window without any entry is kept only by what it is itself (a name, for one); the mark
  // of its section alone keeps nothing, since nothing would open from it.
  if (window.children.length === 0 && !isKeptWindow(window)) return 'remove';
  if (staysWhenClosed(nodes, window) || descendants.some(isFavoriteGroup)) return 'keep';
  // A window of open tabs only goes to the archive whole, unless one of them is the tab being
  // read tab by tab or waits in its queue: that one stays saved as such, as below.
  const stays = (n: TreeNode) => staysToRead(window, n, followsFront);
  if (!descendants.some((n) => !isOpen(n) || isKeptIn(n, window) || stays(n))) {
    if (archiveSize === 0 || window.children.length === 0) return 'remove';
    return onlyNewTabs(window, descendants) ? 'remove' : 'archive';
  }
  const going = goingTabs(descendants, window, followsFront);
  if (going.length === 0) return 'keep';
  return archiveSize === 0 || blankOnly(going) ? 'trim' : 'split';
}

/**
 * The tabs that leave a closed window that keeps its saved entries: its open tabs that are not
 * kept themselves (`isKeptIn`: a tab marked "Open with the window" stays). Their children that are kept stay in the window. In a window worked
 * through tab by tab the tab being read (its reading mark) stays too, with its mark: the
 * window ended while it was open, so it opens next time. So does a tab with a place in the
 * queue that was open beside it, or with the whole window: its queue stays.
 */
export function goingTabs(
  descendants: readonly TreeNode[],
  window?: WindowNode,
  followsFront = false,
): TabNode[] {
  return descendants.filter(
    (n): n is TabNode =>
      n.type === 'tab' &&
      n.chromeTabId !== null &&
      !isKeptIn(n, window) &&
      !staysToRead(window, n, followsFront),
  );
}

/**
 * Whether a tab is still to be read in a window worked through tab by tab: the one being read
 * (its mark), or one with a place in the queue. With Labs "the reading mark follows the tab in
 * front" (`followsFront`) closing such a window is a pause: every open tab stays, but empty new
 * tab pages, which hold nothing to read.
 */
function staysToRead(window: WindowNode | undefined, n: TreeNode, followsFront = false): boolean {
  if (!window?.nextOnClose || n.type !== 'tab' || isStartTab(n, window)) return false;
  if (followsFront && n.chromeTabId !== null && !isBlankPage(n.url)) return true;
  return n.readingMark === true || n.queueOrder !== undefined;
}

/**
 * Whether the open tabs that leave a closed window are all new tab or blank pages: then they
 * go, instead of to the archive as a window of their own that holds nothing.
 */
export function blankOnly(tabs: readonly TabNode[]): boolean {
  return tabs.length > 0 && tabs.every((tab) => isBlankPage(tab.url));
}

/**
 * Whether a closed window held nothing but new tab or blank pages, so that the archive would
 * only fill up with it. When in doubt it says no and the window goes to the archive: a window
 * the user named, marked or set to open one by one or tab by tab, a saved or marked tab, a
 * note or a tab group each keep it from being taken for an empty one.
 */
export function onlyNewTabs(window: WindowNode, descendants: readonly TreeNode[]): boolean {
  if (isKeptWindow(window) || window.nextOnClose !== undefined) return false;
  if (descendants.length === 0) return false;
  return descendants.every((n) => n.type === 'tab' && !isKeptIn(n, window) && isBlankPage(n.url));
}
