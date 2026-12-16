/**
 * The open pinned tabs of a window in front of its other open tabs, as the browser keeps them.
 *
 * Runs before the open tabs are put into the browser's order. That step hands out the places
 * the open tabs take up in the tree, so a pinned tab that opened behind others took the place
 * of the first one and pushed each of them one place on, past the saved tabs between them.
 * Moved to the front by itself first, it leaves every other entry where it is.
 *
 * - A pinned tab moves only when an open tab that is not pinned stands before it. Once in
 *   front it fits for good, whichever tabs open later and on whichever device.
 * - It goes behind the pinned tabs already in front, open or saved, else to the top.
 * - Saved pinned tabs that stand further up than it, behind other entries, go there with it.
 *   Passed by it, they would be in another order when they open, and two devices with
 *   different ones open would each move them again.
 * - What is below it comes along (its notes, its saved tabs), but not a branch with an open
 *   tab that is not pinned: the browser shows that one among the others, so it takes the place.
 */
import type { Tree } from './tree';
import type { NodeId, TabNode, TreeNode } from './types';

const isOpenTab = (node: TreeNode): node is TabNode =>
  node.type === 'tab' && node.chromeTabId !== null;

/** Moves them and says which it moved: they are in their place, nothing else has to move them. */
export function pinnedFirst(tree: Tree, windowId: NodeId): Set<NodeId> {
  const moved = new Set<NodeId>();
  const nodes = tree.descendantsOf(windowId);
  const isLoose = (node: TreeNode) => isOpenTab(node) && !node.pinned;
  const isOpenPinned = (node: TreeNode) => isOpenTab(node) && node.pinned;
  const firstLoose = nodes.findIndex(isLoose);
  if (firstLoose < 0) return moved;
  const inFront = nodes.slice(0, firstLoose).findLastIndex(isOpenPinned);
  const behind = nodes.findLastIndex(isOpenPinned);
  if (behind < firstLoose) return moved;
  for (const node of nodes.slice(inFront + 1, behind + 1)) {
    if (node.type !== 'tab' || !node.pinned) continue;
    // A saved one stays below the tab or in the group it was put.
    if (node.chromeTabId === null && node.parentId !== windowId) continue;
    if (putBehind(tree, windowId, node.id, nodes[inFront]?.id)) moved.add(node.id);
  }
  return moved;
}

/** Moves a pinned tab behind `last`, the last pinned one in front; false: it stands there. */
function putBehind(tree: Tree, windowId: NodeId, id: NodeId, last: NodeId | undefined): boolean {
  const hasLoose = (nodeId: NodeId) =>
    [tree.require(nodeId), ...tree.descendantsOf(nodeId)].some((n) => isOpenTab(n) && !n.pinned);
  const parentOf = (nodeId: NodeId) => tree.require(nodeId).parentId!;

  // Behind the whole branch the last one is in, as far as no other open tab is in it.
  let before = last;
  while (before !== undefined && parentOf(before) !== windowId && !hasLoose(parentOf(before))) {
    before = parentOf(before);
  }
  const parentId = before === undefined ? windowId : parentOf(before);
  const siblings = tree.require(parentId).children.filter((child) => child !== id);
  let index = before === undefined ? 0 : siblings.indexOf(before) + 1;
  for (; index < siblings.length; index++) {
    const next = tree.require(siblings[index]!);
    if (next.type !== 'tab' || !next.pinned) break;
    if (next.chromeTabId === null && hasLoose(next.id)) break;
  }

  const oldParentId = parentOf(id);
  const at = tree.require(oldParentId).children.indexOf(id);
  if (oldParentId === parentId && at === index) return false;
  const staying = tree.require(id).children.filter(hasLoose);
  staying.forEach((child, i) => tree.move(child, oldParentId, at + 1 + i));
  tree.move(id, parentId, index);
  return true;
}
