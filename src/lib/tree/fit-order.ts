/**
 * The open tabs of a window (or of a tab group) in the tree in the browser's order.
 * The browser decides the order; the tree keeps as much of its nesting as fits that order:
 *
 * - The open tabs are gone through in the browser's order. At the first one the tree has
 *   elsewhere, it is put right after the tab before it: as its first child if that one has
 *   tabs below it, else below its old parent if that still fits, else next to it.
 * - The tabs below a moved tab did not move in the browser: they take its old place.
 * - Saved entries keep their places; only open tabs count for the order.
 *
 * Every step makes one more position right, so it ends after at most one step per tab.
 */
import type { Tree } from './tree';
import type { NodeId, TreeNode } from './types';

export function fitToOrder(
  tree: Tree,
  containerId: NodeId,
  order: readonly NodeId[],
  /** Whether a node is an open tab of this container (groups inside are their own). */
  counts: (node: TreeNode) => boolean,
  /** Whether to go into a node's children (not into a group inside a window). */
  descends: (node: TreeNode) => boolean = () => true,
  /** Tabs the browser said were moved: they move, the others stay where they can. */
  moved: ReadonlySet<NodeId> = new Set(),
): void {
  const parentOf = (id: NodeId) => tree.get(id)?.parentId ?? null;
  const within = (id: NodeId, ancestor: NodeId) => {
    for (let at: NodeId | null = id; at !== null; at = parentOf(at)) {
      if (at === ancestor) return true;
      if (at === containerId) return false;
    }
    return false;
  };
  const sequence = (): NodeId[] => {
    const result: NodeId[] = [];
    const visit = (id: NodeId) => {
      for (const child of tree.childrenOf(id)) {
        if (counts(child)) result.push(child.id);
        if (descends(child)) visit(child.id);
      }
    };
    visit(containerId);
    return result;
  };
  const wanted = order.filter((id) => tree.get(id) && within(id, containerId));
  const isWanted = new Set(wanted);

  // The tabs that kept their order among each other stay; the others were dragged (or put
  // elsewhere by the browser): only those move, each right after the tab before it.
  const position = new Map(wanted.map((id, i) => [id, i]));
  const staying = new Set(
    longestIncreasing(
      sequence().filter((id) => position.has(id) && !moved.has(id)),
      (id) => position.get(id)!,
    ),
  );
  for (const [i, id] of wanted.entries()) {
    if (staying.has(id)) continue;
    place(id, i > 0 ? wanted[i - 1] : undefined);
    staying.add(id);
  }

  // Whatever still differs (rare): position by position.
  for (let step = 0; step <= wanted.length; step++) {
    const current = sequence().filter((id) => isWanted.has(id));
    const k = wanted.findIndex((id, i) => current[i] !== id);
    if (k < 0) return;
    place(wanted[k]!, k > 0 ? wanted[k - 1]! : undefined);
  }

  /** Puts a tab right after `before` in the order (first in the container without one). */
  function place(moving: NodeId, before: NodeId | undefined) {
    const oldParent = parentOf(moving)!;

    // Its own tabs stay where they are in the browser: they take its place. Unless they came
    // along (Tab-Bat moved them): right after it in the order, they stay below it.
    const node = tree.require(moving);
    const below = sequenceBelow(moving);
    const at = wanted.indexOf(moving);
    const cameAlong = below.length > 0 && below.every((id, i) => wanted[at + 1 + i] === id);
    if (node.children.length > 0 && !cameAlong) {
      const index = tree.require(oldParent).children.indexOf(moving);
      node.children.forEach((childId, i) => tree.move(childId, oldParent, index + 1 + i));
    }

    if (before === undefined) {
      tree.move(moving, containerId, 0);
      return;
    }
    if (sequenceBelow(before).length > 0) {
      // Right after it in the order means first below it.
      tree.move(moving, before, 0);
      return;
    }
    // Below its old parent, after the branch the tab before it is in, if that branch ends
    // with that tab; else next to the tab before it.
    if (oldParent !== before && within(before, oldParent) && oldParent !== moving) {
      let branch: NodeId = before;
      while (parentOf(branch) !== oldParent) branch = parentOf(branch)!;
      const inBranch = [branch, ...sequenceBelow(branch)].filter((id) => counts(tree.require(id)));
      if (inBranch.at(-1) === before) {
        const at = tree.require(oldParent).children.indexOf(branch) + 1;
        moveTo(moving, oldParent, at);
        return;
      }
    }
    const parent = parentOf(before)!;
    moveTo(moving, parent, tree.require(parent).children.indexOf(before) + 1);
  }

  /** Open tabs below a node. */
  function sequenceBelow(id: NodeId): NodeId[] {
    const result: NodeId[] = [];
    const visit = (at: NodeId) => {
      for (const child of tree.childrenOf(at)) {
        if (counts(child)) result.push(child.id);
        if (descends(child)) visit(child.id);
      }
    };
    visit(id);
    return result;
  }

  /** Moves a node to a place in a parent; the index counts as if the node were not there. */
  function moveTo(id: NodeId, parent: NodeId, index: number) {
    const siblings = tree.require(parent).children;
    const own = siblings.indexOf(id);
    tree.move(id, parent, own >= 0 && own < index ? index - 1 : index);
  }
}

/** The longest run of items whose keys go up (not necessarily side by side). */
export function longestIncreasing<T>(items: readonly T[], key: (item: T) => number): T[] {
  const tails: number[] = [];
  const previous: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const value = key(items[i]!);
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (key(items[tails[mid]!]!) < value) low = mid + 1;
      else high = mid;
    }
    previous[i] = low > 0 ? tails[low - 1]! : -1;
    tails[low] = i;
  }
  const result: T[] = [];
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]!) result.unshift(items[i]!);
  return result;
}
