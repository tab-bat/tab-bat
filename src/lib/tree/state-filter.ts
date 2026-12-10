import { sectionMembers } from './sections';
import {
  canBeFavorite,
  isArchivedWindow,
  isOpen,
  ROOT_ID,
  type NodeId,
  type TreeNode,
} from './types';

/** The quick filter next to the search: everything, or only entries in one state. */
export const STATE_FILTERS = ['all', 'open', 'saved', 'favorites'] as const;
export type StateFilter = (typeof STATE_FILTERS)[number];

/**
 * Whether an entry is in a state by itself, not by what it holds: open in the browser,
 * saved (closed and kept; a window in the archive is neither), or a favorite. Only windows
 * and tabs are open or saved; tab groups and sections count as favorites only. Notes and
 * separators have no state of their own. The quick list sorts its sections by the same rule.
 */
export function inState(node: TreeNode, state: StateFilter): boolean {
  switch (state) {
    case 'all':
      return true;
    case 'open':
      return (node.type === 'window' || node.type === 'tab') && isOpen(node);
    case 'saved':
      return (
        (node.type === 'window' || node.type === 'tab') && !isOpen(node) && !isArchivedWindow(node)
      );
    case 'favorites':
      return canBeFavorite(node) && node.favoriteAt !== undefined;
  }
}

/** What a filter leaves, as `filterTree` builds it before it counts. */
export interface Filtered {
  /** The entries shown: the matches, their parents, and everything in a matching entry. */
  visible: Set<NodeId>;
  /** The entries that match themselves. */
  hits: Set<NodeId>;
  /** The tabs and notes shown as matches or inside a matching entry (not as parents). */
  counted: Set<NodeId>;
  /**
   * The entries shown for themselves: the hits and everything shown whole with an entry;
   * what `visible` holds beyond them are parents, shown only to lead to a match.
   */
  own: Set<NodeId>;
  /** The entries opened only to show a match below them (see `FilterResult.opened`). */
  opened: Set<NodeId>;
}

/**
 * The entries a state filter shows. A window in the state shows with everything in it,
 * folded as it is, like a window whose name the search finds. In any other window, the tabs
 * in the state show with their parents, which open to show them; a favorite tab group
 * shows with everything in it. A favorite section shows with everything in it, and a window
 * shown brings its section's heading along. The archive never shows, and notes outside
 * windows show only inside a favorite section. Undefined for 'all'.
 */
export function filterByState(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  state: StateFilter,
): Filtered | undefined {
  if (state === 'all') return undefined;
  const visible = new Set<NodeId>();
  const hits = new Set<NodeId>();
  const counted = new Set<NodeId>();
  const own = new Set<NodeId>();
  const opened = new Set<NodeId>();

  /** A match and its parents; the parents open to show it. */
  const show = (id: NodeId) => {
    visible.add(id);
    const parentOf = (node: TreeNode | undefined) =>
      node?.parentId === null || node?.parentId === undefined
        ? undefined
        : nodes.get(node.parentId);
    for (let parent = parentOf(nodes.get(id)); parent && parent.type !== 'root';) {
      visible.add(parent.id);
      opened.add(parent.id);
      parent = parentOf(parent);
    }
  };

  /** A match with everything below it, folded as it is. */
  const showAll = (id: NodeId) => {
    show(id);
    own.add(id);
    const visit = (childId: NodeId) => {
      const child = nodes.get(childId);
      if (!child) return;
      visible.add(childId);
      own.add(childId);
      if (child.type === 'tab' || child.type === 'note') counted.add(childId);
      child.children.forEach(visit);
    };
    nodes.get(id)?.children.forEach(visit);
  };

  /** Looks for matches below an entry that does not match itself. */
  const search = (id: NodeId) => {
    for (const childId of nodes.get(id)?.children ?? []) {
      const child = nodes.get(childId);
      if (!child) continue;
      if (child.type === 'group' && inState(child, state)) {
        showAll(childId);
        hits.add(childId);
        continue;
      }
      if (child.type === 'tab' && inState(child, state)) {
        show(childId);
        hits.add(childId);
        own.add(childId);
        counted.add(childId);
      }
      search(childId);
    }
  };

  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    const node = nodes.get(id);
    if (node?.type === 'window') {
      if (isArchivedWindow(node)) continue;
      if (inState(node, state)) {
        showAll(id);
        hits.add(id);
      } else search(id);
    } else if (node?.type === 'separator' && inState(node, state)) {
      visible.add(id);
      hits.add(id);
      own.add(id);
      for (const memberId of sectionMembers(nodes, id)) {
        if (nodes.get(memberId)?.type === 'note') counted.add(memberId);
        showAll(memberId);
      }
    }
  }
  return { visible, hits, counted, own, opened };
}
