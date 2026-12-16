/**
 * The open pinned tabs of a window in front of its other open tabs, as the browser keeps them.
 *
 * Runs before the open tabs are put into the browser's order. That step hands out the places
 * the open tabs take up in the tree, so a pinned tab that opened behind others took the place
 * of the first one and pushed each of them one place on, past the saved tabs between them.
 * Moved to the front by itself first, it leaves the others where they are.
 *
 * The rule: a pinned tab behind an open tab that is not pinned goes right behind the last
 * pinned tab before that one, or to the top without any. Pinned tabs never pass each other, so
 * saved ones on the way go along: two devices with different ones open then only ever move
 * pinned tabs further to the front, never back.
 *
 * What is below a pinned tab goes with it, also its pinned tabs, so that nesting stays. Only
 * a branch with an open tab that is not pinned takes its old place: the browser shows that tab
 * among the others.
 */
import type { Tree } from './tree';
import type { NodeId, TreeNode } from './types';

const isPinned = (node: TreeNode) => node.type === 'tab' && node.pinned;
/** Open and not pinned: what pinned tabs stand in front of. */
const isLoose = (node: TreeNode) =>
  node.type === 'tab' && node.chromeTabId !== null && !node.pinned;

/** Moves them and says which it moved: they are in their place, nothing else has to move them. */
export function pinnedFirst(tree: Tree, windowId: NodeId): Set<NodeId> {
  const moved = new Set<NodeId>();
  gather(tree, windowId, moved, (node) => node.type === 'tab' && node.chromeTabId !== null);
  return moved;
}

/**
 * Puts the pinned tabs below `topId` in front of its first loose tab, up to the last one
 * that `needsIt`. Each step brings one in front, so it ends.
 */
function gather(
  tree: Tree,
  topId: NodeId,
  moved: Set<NodeId>,
  needsIt: (node: TreeNode) => boolean = () => true,
): void {
  for (;;) {
    const nodes = tree.descendantsOf(topId);
    const loose = nodes.findIndex(isLoose);
    if (loose < 0) return;
    // A saved pinned tab stays in its tab group; the browser takes it out when it opens.
    const behind = nodes.slice(loose).filter((n) => isPinned(n) && !groupAbove(tree, n.id));
    const next = behind[0];
    if (!next || !behind.some(needsIt)) return;
    // Its own pinned tabs first in front below it: they go with it.
    gather(tree, next.id, moved);
    putBefore(tree, topId, next.id, nodes[loose]!.id);
    moved.add(next.id);
  }
}

/** The tab group a node is in, directly or deeper. */
function groupAbove(tree: Tree, id: NodeId): NodeId | undefined {
  for (let at = tree.require(id).parentId; at !== null; at = tree.require(at).parentId) {
    if (tree.require(at).type === 'group') return at;
  }
  return undefined;
}

/** Puts a pinned tab in front of a loose one, as far up as it passes no pinned tab. */
function putBefore(tree: Tree, topId: NodeId, id: NodeId, looseId: NodeId): void {
  const has = (nodeId: NodeId, test: (node: TreeNode) => boolean) =>
    test(tree.require(nodeId)) || tree.descendantsOf(nodeId).some(test);

  const { parentId: oldParentId } = tree.require(id);
  const at = tree.require(oldParentId!).children.indexOf(id);
  // The branches with a loose tab below it, also below the pinned tabs that go with it.
  const staying: NodeId[] = [];
  const below = [...tree.require(id).children];
  for (let child = below.shift(); child !== undefined; child = below.shift()) {
    if (isPinned(tree.require(child))) below.unshift(...tree.require(child).children);
    else if (has(child, isLoose)) staying.push(child);
  }
  staying.forEach((child, i) => tree.move(child, oldParentId!, at + 1 + i));

  // A loose tab anywhere in a tab group: in front of the whole group, never into it.
  let branch = groupAbove(tree, looseId) ?? looseId;
  let parent = tree.require(tree.require(branch).parentId!);
  let index = parent.children.indexOf(branch);
  for (;;) {
    while (index > 0 && !has(parent.children[index - 1]!, isPinned)) index--;
    // Out of a branch, unless a pinned tab is before it there.
    if (parent.id === topId || index > 0 || isPinned(parent)) break;
    branch = parent.id;
    parent = tree.require(parent.parentId!);
    index = parent.children.indexOf(branch);
  }
  tree.move(id, parent.id, index);
}
