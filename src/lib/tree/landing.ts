/**
 * Where an entry the user moved arrived: what a move gives back beside its undo step, so that
 * what comes after it (bringing the tab to the front, saying what happened) goes by the
 * move's own result instead of working it out from the tree again. Pure.
 */
import { windowOf } from './rules';
import type { NodeId, TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/**
 * - `moved`: open in its new window, still the same tabs in the browser
 * - `reopened`: closed and opened again there (between private and normal windows)
 * - `there`: it was in that window already
 * - `saved`: saved there and closed, or it had nothing open to begin with
 * - `refused`: it did not move, or what was open did not open again there
 */
export type LandingHow = 'moved' | 'reopened' | 'there' | 'saved' | 'refused';

export interface Landing {
  id: NodeId;
  how: LandingHow;
  /** The window's entry it is in now; none for a window, or when it is gone. */
  windowId?: NodeId;
  /** Its open tabs before the move, itself and what is below it. */
  wereOpen: NodeId[];
  /** Those of them that are open now. */
  open: NodeId[];
}

/** An entry's open tabs: itself and what is below it. */
export function openTabsIn(map: Nodes, id: NodeId): NodeId[] {
  const node = map.get(id);
  if (!node) return [];
  const own = node.type === 'tab' && node.chromeTabId !== null ? [node.id] : [];
  return [...own, ...node.children.flatMap((child) => openTabsIn(map, child))];
}

/**
 * What became of a move. `before`: the entry's window and open tabs before it; `refused`: the
 * move said so; `across`: it went between private and normal windows; `keepsClosed`: tabs
 * moved into a closed window are saved and closed there (the setting).
 */
export function landingOf(
  map: Nodes,
  id: NodeId,
  before: { windowId?: NodeId; open: readonly NodeId[] },
  move: { refused: boolean; across: boolean; keepsClosed: boolean },
): Landing {
  const window = windowOf(map, id);
  const isOpen = (tab: NodeId) => {
    const node = map.get(tab);
    return node?.type === 'tab' && node.chromeTabId !== null;
  };
  const open = before.open.filter(isOpen);
  const closed = window?.type === 'window' && window.chromeWindowId === null;
  const how = (): LandingHow => {
    if (move.refused || !map.has(id)) return 'refused';
    if (before.open.length === 0) return 'saved';
    if (open.length === 0) return closed && move.keepsClosed ? 'saved' : 'refused';
    if (move.across) return 'reopened';
    return window?.id === before.windowId ? 'there' : 'moved';
  };
  return {
    id,
    how: how(),
    ...(window ? { windowId: window.id } : {}),
    wereOpen: [...before.open],
    open,
  };
}

/**
 * The entry to bring to the front after a move that is followed: the first, where it arrived
 * and is open itself. None if the browser refused it, or it was saved there and closed.
 */
export function toFollow(landings: readonly Landing[]): NodeId | undefined {
  const [first] = landings;
  if (!first || first.how === 'refused' || first.how === 'saved') return undefined;
  return first.open.includes(first.id) ? first.id : undefined;
}
