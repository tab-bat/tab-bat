/**
 * One list of the tree on its own: for the sync, a list is a tree of its own, whose
 * root holds the list's entries on the top level. The room functions (`applyShared`,
 * `diffEvents`) work on it unchanged; what changed goes back into the whole tree,
 * without touching the other lists.
 *
 * Nodes are never changed in place (see `Tree`), so the list's tree can share them.
 */
import { own, setOwn } from '../guards';
import type { SharedNode } from '../shared/crdt';
import { topLevelIn } from '../tree/lists';
import { Tree, type NewNode } from '../tree/tree';
import { ROOT_ID, type ListId, type NodeId, type TreeNode } from '../tree/types';

/** The nodes of a list, with a root of its own: for comparing (`diffEvents`). */
export function listView(tree: Tree, listId: ListId): Map<NodeId, TreeNode> {
  const top = topLevelIn(tree.map, listId);
  const view = new Map<NodeId, TreeNode>();
  view.set(ROOT_ID, { ...tree.root, children: top });
  for (const id of top) {
    view.set(id, tree.require(id));
    for (const node of tree.descendantsOf(id)) view.set(node.id, node);
  }
  return view;
}

/** A list as a tree of its own, to change (`applyShared`) and then `mergeList` back. */
export function listTree(tree: Tree, listId: ListId): Tree {
  return Tree.fromNodes(listView(tree, listId).values());
}

/**
 * Takes out of a list's shared tree what belongs elsewhere here: a node whose id the tree
 * has outside this list (another list, the private windows), and what is below it in the
 * shared tree. The sync never moves an entry from one list into another: ids are random, so
 * an event of this list naming an entry of another one is made up or stale, or the entry moved
 * here and its old list had no turn yet; it stays where it is. Gives the nodes taken out.
 */
export function withoutForeign(
  shared: Map<NodeId, SharedNode>,
  tree: Tree,
  listId: ListId,
): ReadonlySet<NodeId> {
  const mine = listView(tree, listId);
  const out = new Set<NodeId>();
  const takeOut = (id: NodeId) => {
    const stack = [id];
    while (stack.length > 0) {
      const at = stack.pop()!;
      if (out.has(at)) continue;
      out.add(at);
      for (const child of shared.get(at)?.children ?? []) stack.push(child);
    }
  };
  for (const id of shared.keys()) {
    if (id !== ROOT_ID && tree.get(id) && !mine.has(id)) takeOut(id);
  }
  if (out.size === 0) return out;
  for (const id of out) shared.delete(id);
  for (const node of shared.values()) {
    if (node.children.some((child) => out.has(child))) {
      node.children = node.children.filter((child) => !out.has(child));
    }
  }
  return out;
}

/** The fields of a node without its place, to compare. */
function fieldsOf(node: TreeNode): Record<string, unknown> {
  const fields: Record<string, unknown> = { ...node };
  delete fields.parentId;
  delete fields.children;
  delete fields.listId;
  return fields;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Brings the whole tree in line with a list's own tree: new nodes in, changed fields and
 * places taken over, nodes gone from the list removed. Other lists stay as they are; the
 * list's entries keep the place of the list on the top level. Gives the number of changes.
 */
export function mergeList(tree: Tree, listId: ListId, sub: Tree): number {
  let changes = 0;
  const before = listView(tree, listId);
  /**
   * In the tree, but not in this list (another list, the private windows): never changed,
   * moved or taken into this list from here, and neither is what is below it in `sub`.
   */
  const skipped = new Set<NodeId>();
  const skip = (id: NodeId) => {
    for (const node of [id, ...sub.descendantsOf(id).map((below) => below.id)]) {
      skipped.add(node);
    }
  };

  // Gone from the list: removed (the outermost ones; their children go with them).
  for (const [id, node] of before) {
    if (id === ROOT_ID || sub.get(id)) continue;
    const parentGone = node.parentId !== ROOT_ID && !sub.get(node.parentId!);
    if (!parentGone && tree.get(id)) {
      tree.remove(id);
      changes++;
    }
  }

  // New and changed nodes, parents first: depth first, with a stack of its own (a list from
  // elsewhere may be any depth).
  const toVisit: [NodeId, NodeId][] = [];
  const below = (parentId: NodeId) => {
    const children = sub.require(parentId).children;
    for (let i = children.length - 1; i >= 0; i--) toVisit.push([children[i]!, parentId]);
  };
  below(ROOT_ID);
  // New nodes wait and go in together until something else changes the tree: thousands
  // new below one parent are not one new list of children each.
  const inserts: { node: NewNode; parentId: NodeId }[] = [];
  const insertWaiting = () => {
    tree.insertAll(inserts);
    inserts.length = 0;
  };
  while (toVisit.length > 0) {
    const [childId, parentId] = toVisit.pop()!;
    const wanted = sub.require(childId);
    const parent = parentId === ROOT_ID ? ROOT_ID : parentId;
    const current = tree.get(childId);
    if (current && !before.has(childId)) {
      skip(childId);
      continue;
    }
    if (!current) {
      const fields = fieldsOf(wanted);
      if (parent === ROOT_ID) fields.listId = listId;
      inserts.push({ node: fields as unknown as NewNode, parentId: parent });
      changes++;
    } else {
      insertWaiting();
      if (current.type !== wanted.type) {
        tree.changeType({ ...wanted, parentId: current.parentId, children: current.children });
        changes++;
      } else {
        const want = fieldsOf(wanted);
        const have = fieldsOf(current);
        const patch: Record<string, unknown> = {};
        for (const key of new Set([...Object.keys(want), ...Object.keys(have)])) {
          if (!same(own(want, key), own(have, key))) setOwn(patch, key, own(want, key));
        }
        if (Object.keys(patch).length > 0 && tree.update(childId, patch)) changes++;
      }
      if (current.parentId !== parent) {
        tree.move(childId, parent);
        changes++;
      }
      if (parent === ROOT_ID && tree.require(childId).listId !== listId) {
        tree.update(childId, { listId });
        changes++;
      }
    }
    below(childId);
  }
  insertWaiting();

  // Order: below each node as in the list's tree; on the top level within the list's places.
  for (const node of sub.all()) {
    if (node.id === ROOT_ID || node.children.length === 0 || skipped.has(node.id)) continue;
    const children = tree.require(node.id).children;
    if (!same(children, node.children) && same([...children].sort(), [...node.children].sort())) {
      tree.reorderChildren(node.id, node.children);
      changes++;
    }
  }
  const top = tree.root.children;
  const slots = top.flatMap((id, i) =>
    sub.get(id) && sub.get(id)!.parentId === ROOT_ID && !skipped.has(id) ? [i] : [],
  );
  const onTop = new Set(top);
  const wanted = sub.root.children.filter((id) => onTop.has(id) && !skipped.has(id));
  if (slots.length === wanted.length) {
    const next = [...top];
    slots.forEach((slot, i) => (next[slot] = wanted[i]!));
    if (!same(next, top)) {
      tree.reorderChildren(ROOT_ID, next);
      changes++;
    }
  }
  return changes;
}
