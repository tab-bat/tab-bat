/**
 * What opening a window does, decided in one place for every way of opening it: a click or
 * Enter in the tree, the context menu, the quick list in the tree and in the toolbar popup,
 * the address bar, "Open at start" and "Open in a private window". Pure; the background and
 * the views act on it.
 *
 * A window set to "Open tabs one by one only" never opens as a whole: it opens with its
 * start tabs (`isStartTab`: pinned, or marked "Open with the window") and, if it works tab by
 * tab, with its next tab (`nextTab`). An open window only comes to the front. Putting back a
 * window Tab-Bat closed is not opening it: that opens the tabs that were open (`opensAsItWas`).
 */
import { isBlankPage } from './new-tab';
import { nextTab, tabsInOrder, type NextChoice } from './next-tab';
import { isStartTab, opensOneByOne, opensWithWindow } from './start-tabs';
import type { NodeId, TabNode, TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

export type WindowOpening =
  /** Not one by one: the whole window, as always. */
  | { kind: 'whole' }
  /** Open in the browser: it comes to the front. */
  | { kind: 'front' }
  /** One by one, without start tabs and not tab by tab: nothing opens, which is said. */
  | { kind: 'refused' }
  /**
   * One by one: its saved start tabs and its next tab, if it works tab by tab and one is left;
   * `through`: it works tab by tab and none is left, which is said. `tabs`: all of them in the
   * order of the tab strip (the pinned ones first, as the browser keeps them at the left, then
   * the marked ones and the next tab in the window's order); it may be empty: then nothing
   * opens. `pinned`: those of them that are pinned.
   */
  | { kind: 'tabs'; tabs: NodeId[]; pinned: NodeId[]; next?: NextChoice; through: boolean };

/**
 * What opening the window `windowId` does. `asClosed`: as if it were closed, also when it is
 * open here, with its open start tabs too: for a copy of it in a private window (nothing of
 * the window changes) and for asking whether it has anything to open at all. Undefined: not
 * a window.
 */
export function opensWith(
  nodes: Nodes,
  windowId: NodeId,
  { asClosed = false, random = Math.random }: { asClosed?: boolean; random?: () => number } = {},
): WindowOpening | undefined {
  const window = nodes.get(windowId);
  if (window?.type !== 'window') return undefined;
  const open = window.chromeWindowId !== null && !asClosed;
  if (open) return { kind: 'front' };
  if (!window.locked) return { kind: 'whole' };
  const next = window.nextOnClose && nextTab(nodes, windowId, window.nextOnClose, { random });
  const opening = tabsInOrder(nodes, windowId).filter(
    (tab) =>
      tab.id === next?.id || (isStartTab(tab, window) && (asClosed || tab.chromeTabId === null)),
  );
  const pinned = opening.filter((tab) => tab.pinned).map((tab) => tab.id);
  const tabs = [...pinned, ...opening.filter((tab) => !tab.pinned).map((tab) => tab.id)];
  if (!window.nextOnClose) {
    return tabs.length > 0 ? { kind: 'tabs', tabs, pinned, through: false } : { kind: 'refused' };
  }
  return next
    ? { kind: 'tabs', tabs, pinned, next, through: false }
    : { kind: 'tabs', tabs, pinned, through: true };
}

/** What opens in place of blank pages (`openInPlaceOfBlank`). */
export interface InPlaceOfBlank {
  /** Comes to the front: the next tab, without one the first marked one. */
  front: NodeId;
  /** The others, in the order of the tree. */
  beside: NodeId[];
  /** Whether `front` is the next tab. */
  next: boolean;
}

/**
 * What opens in place of the blank pages of a window the browser brought back with only its
 * pinned tabs (see `pairByPinned`), as opening it from Tab-Bat would bring it beside those:
 * its saved tabs marked "Open with the window" and, when it works tab by tab, its next tab.
 * None once the user works in it (another tab of it open that is neither pinned nor blank).
 * Undefined: nothing opens, the blank pages stay.
 */
export function openInPlaceOfBlank(
  nodes: Nodes,
  windowId: NodeId,
  random: () => number = Math.random,
): InPlaceOfBlank | undefined {
  const window = nodes.get(windowId);
  if (window?.type !== 'window' || window.chromeWindowId === null || !opensOneByOne(window)) {
    return undefined;
  }
  const tabs = tabsInOrder(nodes, windowId);
  if (tabs.some((tab) => tab.chromeTabId !== null && !tab.pinned && !isBlankPage(tab.url))) {
    return undefined;
  }
  const next = window.nextOnClose && nextTab(nodes, windowId, window.nextOnClose, { random })?.id;
  const marked = tabs
    .filter((tab) => tab.chromeTabId === null && opensWithWindow(tab, window))
    .map((tab) => tab.id);
  const front = next ?? marked[0];
  if (front === undefined) return undefined;
  return { front, beside: marked.filter((id) => id !== front), next: next !== undefined };
}

/** The tabs a one-by-one window opens with (`opensWith`), in the order of the tab strip. */
export function openingTabs(opening: WindowOpening | undefined): NodeId[] {
  return opening?.kind === 'tabs' ? opening.tabs : [];
}

/**
 * Which tabs were open, and which of them in front, before Tab-Bat closed a window to put it
 * back later (undo of its close, a confirmed move between private and normal windows).
 */
export interface OpenBefore {
  open: ReadonlySet<NodeId>;
  front: ReadonlySet<NodeId>;
  /** Any window opens with just these, not only a one-by-one window (redo). */
  exact?: boolean;
}

/** The tabs open, and in front, among nodes as they were (an undo step's `previous`). */
export function openBefore(nodes: Iterable<TreeNode | null>): OpenBefore {
  const open = new Set<NodeId>();
  const front = new Set<NodeId>();
  for (const node of nodes) {
    if (node?.type !== 'tab' || node.chromeTabId === null) continue;
    open.add(node.id);
    if (node.active) front.add(node.id);
  }
  return { open, front };
}

/**
 * A closed one-by-one window (with `exact`, any closed window) put back as it was: its saved tabs that were open before (in
 * the window's order), and the one of them that was in front. Putting a window back is not
 * opening it, so `opensWith` (its start tabs and next tab) does not decide here. Undefined when
 * it is no such window or none of its saved tabs was open: then it opens as a
 * click does.
 */
export function opensAsItWas(
  nodes: Nodes,
  windowId: NodeId,
  before: OpenBefore,
): { tabs: NodeId[]; front?: NodeId } | undefined {
  const window = nodes.get(windowId);
  if (window?.type !== 'window' || window.chromeWindowId !== null) return undefined;
  if (!window.locked && !before.exact) {
    return undefined;
  }
  const tabs = tabsInOrder(nodes, windowId)
    .filter((tab) => tab.chromeTabId === null && before.open.has(tab.id))
    .map((tab) => tab.id);
  if (tabs.length === 0) return undefined;
  const front = tabs.find((id) => before.front.has(id));
  return front !== undefined ? { tabs, front } : { tabs };
}

/**
 * What a click on a closed one-by-one window opens (see `oneByOneOpens`): its next tab, a
 * random tab, only its start tabs (`start`), nothing as it works tab by tab and none is left
 * (`through`), or nothing as it has no start tab and does not work tab by tab. `start`: which
 * start tabs open with it, if any: pinned ones, marked ones ("Open with the window") or both.
 */
export type OneByOneOpens = {
  opens: 'next' | 'random' | 'start' | 'through' | 'nothing';
  start?: 'pinned' | 'marked' | 'both';
};

/**
 * What a click on a closed one-by-one window opens, for the entries and tooltips that name it:
 * its next tab, a random tab or only its start tabs (each with its start tabs), or nothing.
 * Undefined for any other window.
 */
export function oneByOneOpens(nodes: Nodes, windowId: NodeId): OneByOneOpens | undefined {
  const opening = opensWith(nodes, windowId);
  if (opening?.kind === 'refused') return { opens: 'nothing' };
  if (opening?.kind !== 'tabs') return undefined;
  const { tabs, pinned, next } = opening;
  const marked = tabs.length - pinned.length - (next ? 1 : 0) > 0;
  const withStart: Pick<OneByOneOpens, 'start'> =
    pinned.length > 0 ? { start: marked ? 'both' : 'pinned' } : marked ? { start: 'marked' } : {};
  if (next) return { opens: next.source === 'random' ? 'random' : 'next', ...withStart };
  if (withStart.start) return { opens: 'start', ...withStart };
  return { opens: 'through' };
}

/**
 * A window of a read-only list (another device's tree, "Other lists") set to one by one only:
 * what opening it here opens, decided as for a window of this tree that is closed (nothing
 * of it is open here). Nothing is written. `front`: its next tab, which comes to the front.
 * Undefined when it is not such a window: then all of its tabs open, as before.
 */
export function readOnlyOpening(
  nodes: readonly TreeNode[],
  windowId: NodeId,
  random: () => number = Math.random,
): { tabs: TabNode[]; front?: NodeId; refused?: true; through?: true } | undefined {
  const saved = new Map<NodeId, TreeNode>(
    nodes.map((node) => [
      node.id,
      node.type === 'tab'
        ? { ...node, chromeTabId: null }
        : node.type === 'window'
          ? { ...node, chromeWindowId: null }
          : node,
    ]),
  );
  const window = saved.get(windowId);
  if (window?.type !== 'window' || !window.locked) return undefined;
  const opening = opensWith(saved, windowId, { random });
  if (opening?.kind === 'refused') return { tabs: [], refused: true };
  const tabs = openingTabs(opening)
    .map((id) => saved.get(id))
    .filter((node): node is TabNode => node?.type === 'tab');
  if (opening?.kind === 'tabs' && opening.through) return { tabs, through: true };
  return opening?.kind === 'tabs' && opening.next ? { tabs, front: opening.next.id } : { tabs };
}
