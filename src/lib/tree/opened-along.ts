import { windowOf } from './rules';
import type { NodeId, TreeNode } from './types';

/** Entries that move into a window; without `windowId`, into a new saved one. */
export interface MoveInto {
  ids: readonly NodeId[];
  windowId?: NodeId;
}

/** Where a move puts an entry: into its target, or beside it; undefined outside any window. */
export function windowMovedInto(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  targetId: NodeId,
  position: 'before' | 'after' | 'inside',
): NodeId | undefined {
  const at = position === 'inside' ? targetId : nodes.get(targetId)?.parentId;
  return at ? windowOf(nodes, at)?.id : undefined;
}

/**
 * The saved tabs that open along when open tabs move into closed windows and those open with
 * all their tabs ("Open tabs moved into a closed window"): the window's own and those that move
 * with the open ones. Each once, however many moves go into a window. None in a window that is
 * open already or set to one by one only, nor where no open tab moves.
 */
export function openedAlong(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  moves: readonly MoveInto[],
): Set<NodeId> {
  const into = new Map<NodeId | MoveInto, NodeId[]>();
  for (const move of moves) {
    const window = move.windowId === undefined ? undefined : nodes.get(move.windowId);
    if (move.windowId !== undefined) {
      if (window?.type !== 'window' || window.chromeWindowId !== null || window.locked) continue;
    }
    const key = move.windowId ?? move;
    into.set(key, [...(into.get(key) ?? []), ...move.ids]);
  }
  const opened = new Set<NodeId>();
  for (const [window, ids] of into) {
    const moved = tabsIn(nodes, ids);
    if (!moved.some((tab) => tab.open)) continue;
    const there = typeof window === 'string' ? tabsIn(nodes, [window]) : [];
    for (const tab of [...there, ...moved]) if (!tab.open) opened.add(tab.id);
  }
  return opened;
}

/** The tabs among entries and everything below them. */
function tabsIn(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  ids: readonly NodeId[],
): { id: NodeId; open: boolean }[] {
  const seen = new Set<NodeId>();
  const tabs: { id: NodeId; open: boolean }[] = [];
  const waiting = [...ids];
  for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
    const node = nodes.get(id);
    if (!node || seen.has(id)) continue;
    seen.add(id);
    if (node.type === 'tab') tabs.push({ id, open: node.chromeTabId !== null });
    waiting.push(...node.children);
  }
  return tabs;
}
