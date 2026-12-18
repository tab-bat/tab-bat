/**
 * What Tab-Bat does with the browser's windows when the browser starts: which saved windows
 * it opens (those marked "Open at start" that the browser did not bring back itself), and
 * which window is the browser's empty start window that it may close. Pure, so that the
 * rules can be tested without a browser; `background/browser-start.ts` applies them.
 */
import { isNewTabPage } from './new-tab';
import { openingTabs, opensWith } from './open-window';
import { neverStored } from './private-list';
import { sectionOf } from './sections';
import {
  isKeptWindow,
  MAIN_LIST,
  ROOT_ID,
  type NodeId,
  type TreeNode,
  type WindowNode,
} from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/**
 * Whether an entry can carry the mark "Open at start": a window or a section heading on
 * the top level, outside the archive and outside the private windows (which end with their
 * session). A window set to one by one only opens at start as opening it does (`opensWith`).
 */
export function canOpenAtStart(nodes: Nodes, id: NodeId): boolean {
  const node = nodes.get(id);
  if (!node || node.parentId !== ROOT_ID || neverStored(node.listId)) return false;
  if (node.type === 'separator') return true;
  return node.type === 'window' && node.archivedAt === undefined;
}

/**
 * Whether a window can be switched to "Keep in the list" and back: an unnamed window on the
 * top level, open or saved, outside the archive (which has "Move back to the list" and keeps
 * nothing) and outside the private windows (which end with their session). A named window
 * stays anyway. A window opened from the archive, named or not, can be kept as well (`isGhost`).
 */
export function canKeepInList(nodes: Nodes, id: NodeId): boolean {
  const node = nodes.get(id);
  if (node?.type !== 'window' || node.parentId !== ROOT_ID || neverStored(node.listId)) {
    return false;
  }
  return node.archivedAt === undefined && !node.name;
}

/**
 * Whether a window counts as a named one where the list shows windows apart (the quick list's
 * closed windows): named, or kept in the list by the user (`keepInList`) outside the archive,
 * where the field keeps nothing. Both stay whole when they close (`staysWhenClosed`).
 */
export function countsAsNamed(node: WindowNode): boolean {
  return Boolean(node.name) || isKeptUnnamed(node);
}

/**
 * Whether an unnamed window is kept in the list by the user ("Keep in the list", "Move back to
 * the list"): the row shows a mark for it. A named window stays anyway and shows none.
 */
export function isKeptUnnamed(node: WindowNode): boolean {
  // Not in the private windows, which end with their session: there it keeps nothing, and the
  // menu offers no switch (`canKeepInList`).
  return (
    !node.name &&
    Boolean(node.keepInList) &&
    node.archivedAt === undefined &&
    !neverStored(node.listId)
  );
}

/**
 * Whether a window opens at start because the section it stands in is marked so, as
 * `markedAtStart` counts it (which walks the whole top level at once). The section heading
 * stands on the top level of the window's own list, so it can carry the mark whenever the
 * window can.
 */
export function inMarkedSection(nodes: Nodes, id: NodeId): boolean {
  if (nodes.get(id)?.type !== 'window' || !canOpenAtStart(nodes, id)) return false;
  return Boolean(sectionOf(nodes, id)?.openAtStart);
}

/**
 * Whether a window stays in the tree with all its tabs when it is closed: kept by itself
 * (`isKeptWindow`: named, a favourite, one by one only, marked "Open at start"), taken back
 * from the archive or kept out of it by the user (`keepInList`), or in a section marked "Open at start", so that it
 * opens at the next start as the mark promises.
 */
export function staysWhenClosed(nodes: Nodes, window: WindowNode): boolean {
  return isKeptWindow(window) || Boolean(window.keepInList) || inMarkedSection(nodes, window.id);
}

/**
 * The windows marked "Open at start", in the order of the tree: each window marked so, and
 * each window of a section marked so (up to the next section heading of its list, as
 * sections go), open or saved. Left out: windows in the archive or of the private windows,
 * and windows without a tab to open: of a window set to one by one only, without a start
 * tab or a next tab (`opensWith`), as it opens with those only.
 */
export function markedAtStart(nodes: Nodes): WindowNode[] {
  const marked: WindowNode[] = [];
  const top = nodes.get(ROOT_ID)?.children ?? [];
  let list: string | undefined;
  let sectionMarked = false;
  for (const id of top) {
    const node = nodes.get(id);
    if (!node) continue;
    // A section never reaches into the next list.
    const nodeList = node.listId ?? MAIN_LIST;
    if (nodeList !== list) sectionMarked = false;
    list = nodeList;
    if (node.type === 'separator') {
      sectionMarked = Boolean(node.openAtStart) && canOpenAtStart(nodes, id);
      continue;
    }
    if (node.type !== 'window') continue;
    if (!node.openAtStart && !sectionMarked) continue;
    if (canOpenAtStart(nodes, id) && opensAtStart(nodes, node)) marked.push(node);
  }
  return marked;
}

/**
 * The saved windows to open when the browser starts: the marked ones (`markedAtStart`) that
 * are not open. A window that is open counts as brought back by the browser (the start
 * matched it with the window the browser restored) and is left as it is, so that nothing
 * opens twice; one linked to a window with only a new tab is not (`linkedToEmptyWindow`).
 */
export function windowsToOpenAtStart(nodes: Nodes): NodeId[] {
  return markedAtStart(nodes)
    .filter((node) => node.chromeWindowId === null && node.closingSince === undefined)
    .map((node) => node.id);
}

/**
 * The browser windows that the start linked to a marked window although they hold only a
 * new tab, as the browser's empty start window does: a lone new tab matches any window
 * that had one, so such a link proves no restore. Their marked window is to open as a
 * window of its own, and the empty window to stay a window of its own (that may close).
 */
export function linkedToEmptyWindow(nodes: Nodes, windows: readonly WindowAtStart[]): number[] {
  const empty = new Set(windows.filter(looksEmpty).map((w) => w.id));
  return markedAtStart(nodes).flatMap((node) =>
    node.chromeWindowId !== null && empty.has(node.chromeWindowId) ? [node.chromeWindowId] : [],
  );
}

/**
 * Whether opening the window at start opens any tab: one set to one by one only its start
 * tabs and next tab (as if closed, also when the browser brought it back), else any tab.
 */
function opensAtStart(nodes: Nodes, window: WindowNode): boolean {
  if (!window.locked) return hasTab(nodes, window.id);
  return openingTabs(opensWith(nodes, window.id, { asClosed: true })).length > 0;
}

/** Whether a window holds a tab anywhere below it (tabs may sit under notes and tabs). */
function hasTab(nodes: Nodes, id: NodeId): boolean {
  const stack = [...(nodes.get(id)?.children ?? [])];
  while (stack.length > 0) {
    const node = nodes.get(stack.pop()!);
    if (!node) continue;
    if (node.type === 'tab') return true;
    stack.push(...node.children);
  }
  return false;
}

/** A browser window as the start sees it: its kind and the addresses of its tabs. */
export interface WindowAtStart {
  id: number;
  /** `normal`, `popup` and the like, as the browser names it. */
  type: string | undefined;
  incognito: boolean;
  /** The address of each tab (or the one it is loading). */
  tabs: readonly string[];
}

/**
 * The browser's empty start window, if Tab-Bat may close it now. Which window it is, is
 * decided on `atStart`, the browser's windows once they settled at the start, before Tab-Bat
 * opened any: exactly one normal window with only the browser's new tab, and no other window
 * besides Tab-Bat's own (`ours`: the tree window, windows opened at this start). It closes
 * only while one of `ours` is open in `now`, so that closing it never closes the last window
 * (which would quit the browser on Windows and Linux), and only while it still holds just the
 * new tab (the user may have started typing).
 *
 * Never a private window, a window with more than the new tab, or any window while another
 * one was there at the start: then the user has more than the empty start window in front
 * of them, or Tab-Bat cannot tell which one it is. With the last session restored ("continue
 * where you left off") the browser has brought its windows back by then, so this closes
 * nothing, unless all it brought back is one window with only a new tab: that holds nothing
 * either. Whether such a window was restored or new cannot be told (the start matches a lone
 * new tab with any window that had one); the entry of a closed window keeps what was saved in
 * it (`forgetWindow`). Windows that came after `atStart` are Tab-Bat's, still opening, or the
 * user's: none of them is the start window, and none of them is a reason to keep it.
 */
export function emptyStartWindow(
  atStart: readonly WindowAtStart[],
  now: readonly WindowAtStart[],
  ours: ReadonlySet<number>,
): number | undefined {
  if (!now.some((w) => ours.has(w.id))) return undefined;
  const others = atStart.filter((w) => !ours.has(w.id));
  if (others.length !== 1) return undefined;
  const [candidate] = others as [WindowAtStart];
  const current = now.find((w) => w.id === candidate.id);
  return current && looksEmpty(candidate) && looksEmpty(current) ? current.id : undefined;
}

/** A normal, non-private window with only the browser's new tab in it. */
function looksEmpty(window: WindowAtStart): boolean {
  return (
    window.type === 'normal' &&
    !window.incognito &&
    window.tabs.length === 1 &&
    isNewTabPage(window.tabs[0])
  );
}
