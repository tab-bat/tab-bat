import { t } from '../i18n';
import {
  isOpen,
  MAIN_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type RootNode,
  type TreeNode,
} from './types';

export interface TreeChanges {
  upserts: TreeNode[];
  deletes: NodeId[];
  /**
   * How every changed node looked before the changes, `null` for nodes that did not exist.
   * Putting these back undoes the changes.
   */
  previous: Map<NodeId, TreeNode | null>;
  /**
   * The list every node in `previous` was in before the changes, where it could be told.
   * Undo needs it: a node it cannot hang back in its old place stays in that list, never
   * in another one (a private entry must never fall into a stored list).
   */
  lists: Map<NodeId, ListId>;
}

/** Distributes Omit over the members of a union, so that `type` still discriminates. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export type NewNode = DistributiveOmit<Exclude<TreeNode, RootNode>, 'parentId' | 'children'>;

/**
 * The in-memory tree of windows and tabs.
 *
 * Every mutation is recorded, so that `takeChanges()` returns exactly the nodes that
 * need to be written to storage and sent to open views.
 */
export class Tree {
  private readonly nodes = new Map<NodeId, TreeNode>();
  private readonly upserted = new Set<NodeId>();
  private readonly deleted = new Set<NodeId>();
  private readonly previous = new Map<NodeId, TreeNode | null>();
  private readonly previousLists = new Map<NodeId, ListId>();

  private constructor() {}

  static empty(): Tree {
    const tree = new Tree();
    const root: RootNode = { id: ROOT_ID, type: 'root', parentId: null, children: [] };
    tree.nodes.set(ROOT_ID, root);
    tree.upserted.add(ROOT_ID);
    return tree;
  }

  /**
   * Restores a tree from stored nodes. Without a root, a new one is made and the nodes are
   * kept; `heal` then hangs them in again.
   */
  static fromNodes(nodes: Iterable<TreeNode>): Tree {
    const tree = new Tree();
    for (const node of nodes) tree.nodes.set(node.id, node);
    if (!tree.nodes.has(ROOT_ID)) {
      tree.nodes.set(ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: [] });
      tree.upserted.add(ROOT_ID);
    }
    return tree;
  }

  get root(): RootNode {
    return this.nodes.get(ROOT_ID) as RootNode;
  }

  get(id: NodeId): TreeNode | undefined {
    return this.nodes.get(id);
  }

  require(id: NodeId): TreeNode {
    const node = this.nodes.get(id);
    if (!node) throw new Error(`Unknown node ${id}`);
    return node;
  }

  /** All nodes by id, for the pure helpers that work on a plain map. */
  get map(): ReadonlyMap<NodeId, TreeNode> {
    return this.nodes;
  }

  all(): IterableIterator<TreeNode> {
    return this.nodes.values();
  }

  childrenOf(id: NodeId): TreeNode[] {
    return this.require(id).children.map((childId) => this.require(childId));
  }

  /** Whether the node or anything below it is open in the browser (one place for it). */
  hasOpen(id: NodeId): boolean {
    const node = this.nodes.get(id);
    return node !== undefined && (isOpen(node) || this.descendantsOf(id).some(isOpen));
  }

  /**
   * All descendants of a node in depth-first order, without the node itself. Each node once,
   * even in a damaged tree with a cycle.
   */
  descendantsOf(id: NodeId): TreeNode[] {
    const result: TreeNode[] = [];
    const seen = new Set<NodeId>([id]);
    const stack = [...(this.nodes.get(id)?.children ?? [])].reverse();
    while (stack.length > 0) {
      const childId = stack.pop()!;
      if (seen.has(childId)) continue;
      seen.add(childId);
      const child = this.nodes.get(childId);
      if (!child) continue;
      result.push(child);
      for (let i = child.children.length - 1; i >= 0; i--) stack.push(child.children[i]!);
    }
    return result;
  }

  /** Inserts a new node as child of `parentId`. Without `index` it is appended. */
  insert<T extends NewNode>(
    node: T,
    parentId: NodeId,
    index?: number,
  ): T & { parentId: NodeId; children: NodeId[] } {
    if (this.nodes.has(node.id)) throw new Error(`Node ${node.id} already exists`);
    const parent = this.require(parentId);
    const created = { ...node, parentId, children: [] as NodeId[] };
    this.remember(created.id);
    this.nodes.set(created.id, created as TreeNode);
    this.setChildren(parent, insertAt(parent.children, created.id, index));
    this.upserted.add(created.id);
    return created;
  }

  /**
   * Inserts new nodes, each appended below its parent, which is in the tree or comes earlier
   * in `entries`. The same as `insert` for each in turn, but each parent gets its new list of
   * children once: thousands below one parent take linear time, not quadratic. Checks all
   * before it changes anything.
   */
  insertAll(entries: readonly { node: NewNode; parentId: NodeId }[]): void {
    const coming = new Set<NodeId>();
    for (const { node, parentId } of entries) {
      if (this.nodes.has(node.id) || coming.has(node.id)) {
        throw new Error(`Node ${node.id} already exists`);
      }
      if (!this.nodes.has(parentId) && !coming.has(parentId)) {
        throw new Error(`Unknown node ${parentId}`);
      }
      coming.add(node.id);
    }
    const appended = new Map<NodeId, NodeId[]>();
    for (const { node, parentId } of entries) {
      const created = { ...node, parentId, children: [] as NodeId[] };
      this.remember(created.id);
      this.nodes.set(created.id, created as TreeNode);
      this.upserted.add(created.id);
      const below = appended.get(parentId);
      if (below) below.push(created.id);
      else appended.set(parentId, [created.id]);
    }
    for (const [parentId, ids] of appended) {
      const parent = this.require(parentId);
      this.setChildren(parent, [...parent.children, ...ids]);
    }
  }

  /** Changes properties of a node. Returns false if nothing actually changed. */
  update<T extends TreeNode>(
    id: NodeId,
    patch: Partial<Omit<T, 'id' | 'type' | 'parentId' | 'children'>>,
  ): boolean {
    const node = this.require(id) as T;
    const changed = Object.entries(patch).some(([key, value]) => node[key as keyof T] !== value);
    if (!changed) return false;
    this.replace({ ...node, ...patch });
    return true;
  }

  /** Removes a node together with all its descendants. */
  remove(id: NodeId): void {
    if (id === ROOT_ID) throw new Error('The root cannot be removed');
    const node = this.require(id);
    for (const descendant of this.descendantsOf(id)) this.forget(descendant.id);
    const parent = this.require(node.parentId!);
    this.setChildren(
      parent,
      parent.children.filter((childId) => childId !== id),
    );
    this.forget(id);
  }

  /** Moves a node (with its descendants) to a new parent. Without `index` it is appended. */
  move(id: NodeId, newParentId: NodeId, index?: number): void {
    if (id === ROOT_ID) throw new Error('The root cannot be moved');
    if (id === newParentId || this.descendantsOf(id).some((d) => d.id === newParentId)) {
      throw new Error('A node cannot be moved into itself');
    }
    const node = this.require(id);
    const oldParent = this.require(node.parentId!);
    this.setChildren(
      oldParent,
      oldParent.children.filter((childId) => childId !== id),
    );
    const newParent = this.require(newParentId);
    this.setChildren(newParent, insertAt(newParent.children, id, index));
    this.replace({ ...this.require(id), parentId: newParentId });
  }

  /** Replaces the children list of a node, for example to reorder them. */
  reorderChildren(id: NodeId, children: NodeId[]): void {
    const node = this.require(id);
    const before = [...node.children].sort();
    const after = [...children].sort();
    if (before.length !== after.length || before.some((childId, i) => childId !== after[i])) {
      throw new Error('reorderChildren must keep the same set of children');
    }
    this.setChildren(node, children);
  }

  /**
   * How the nodes changed since the last `takeChanges` looked before, and their lists then,
   * without taking the changes (see `TreeChanges`).
   */
  pendingChanges(): Pick<TreeChanges, 'previous' | 'lists'> {
    return { previous: new Map(this.previous), lists: this.listsBefore() };
  }

  /** Everything that changed since the last `takeChanges`, without taking it. */
  changesSoFar(): TreeChanges {
    return {
      upserts: [...this.upserted].map((id) => this.require(id)),
      deletes: [...this.deleted],
      previous: new Map(this.previous),
      lists: this.listsBefore(),
    };
  }

  /**
   * The lists the changed nodes were in, told by the tree as it was before the whole change:
   * when a node changes, what it hangs in may have gone already, or be in another list. What
   * was noted then counts only where the tree before cannot tell.
   */
  private listsBefore(): Map<NodeId, ListId> {
    const lists = new Map(this.previousLists);
    const before = (id: NodeId) =>
      this.previous.has(id) ? this.previous.get(id) : this.nodes.get(id);
    for (const [id, node] of this.previous) {
      if (node === null) continue;
      const list = listIn(before, id);
      if (list !== undefined) lists.set(id, list);
    }
    return lists;
  }

  /** What was changed and put back since the last `takeChanges` counts as not changed. */
  forgetUnchanged(): void {
    for (const [id, before] of [...this.previous]) {
      if (JSON.stringify(this.nodes.get(id) ?? null) !== JSON.stringify(before)) continue;
      this.previous.delete(id);
      this.previousLists.delete(id);
      this.upserted.delete(id);
      this.deleted.delete(id);
    }
  }

  /** Returns and resets everything that changed since the last call. */
  takeChanges(): TreeChanges {
    const changes = this.changesSoFar();
    this.upserted.clear();
    this.deleted.clear();
    this.previous.clear();
    this.previousLists.clear();
    return changes;
  }

  /**
   * Puts nodes back the way `previous` describes: nodes that did not exist are removed,
   * all others get their earlier version. Later changes to the same nodes are lost, so the
   * tree is repaired afterwards to stay consistent; what it cannot put back in its old
   * place stays in the list `lists` says it was in (see `TreeChanges.lists`).
   */
  restore(
    previous: Map<NodeId, TreeNode | null>,
    lists: ReadonlyMap<NodeId, ListId> = new Map(),
  ): void {
    // The lists of what this may change, told from the tree as it is now: once a window
    // goes, the nodes that were in it cannot tell their list any more, and the record of
    // this change (what redo puts back) needs it.
    const noted = new Set<NodeId>();
    for (const [id, node] of previous) {
      if (!this.nodes.has(id)) continue;
      const touched = node === null ? [id, ...this.descendantsOf(id).map((n) => n.id)] : [id];
      for (const one of touched) {
        if (this.previous.has(one) || this.previousLists.has(one)) continue;
        const list = this.listOfNode(one);
        if (list === undefined) continue;
        this.previousLists.set(one, list);
        noted.add(one);
      }
    }
    // Where the nodes that go now hung, so that what is left below them finds a place.
    const lost = new Map<NodeId, NodeId | null>();
    for (const [id, node] of previous) {
      if (id === ROOT_ID && node === null) continue;
      if (node === null) {
        const current = this.nodes.get(id);
        if (current) {
          lost.set(id, current.parentId);
          this.forget(id);
        }
      } else {
        this.replace(node);
      }
    }
    this.repair(lost, lists);
    // Only the lists of nodes that did change are part of the record.
    for (const id of noted) if (!this.previous.has(id)) this.previousLists.delete(id);
  }

  /**
   * Makes parent and child links agree again, and hangs every node in where it can be
   * reached from the root. Never deletes and never throws: a node whose parent is
   * gone goes to its nearest ancestor still there (`lost`: where removed nodes hung), else
   * a window or section to the top level and anything else into a saved window "found
   * again". Never into another list: a node whose list is known (`lists`, by node id: the
   * list it was in) goes only to an ancestor in that list, and otherwise to the top level or
   * a "found again" window of that list. Gives how many nodes it had to move.
   */
  repair(
    lost: ReadonlyMap<NodeId, NodeId | null> = new Map(),
    lists: ReadonlyMap<NodeId, ListId> = new Map(),
  ): number {
    if (!this.nodes.has(ROOT_ID)) {
      this.replace({ id: ROOT_ID, type: 'root', parentId: null, children: [] });
    }
    for (const node of [...this.nodes.values()]) {
      const children = node.children.filter(
        (childId) => childId !== ROOT_ID && this.nodes.get(childId)?.parentId === node.id,
      );
      this.setChildren(node, [...new Set(children)]);
    }
    let moved = 0;
    /** The "found again" windows made here, one per list (undefined: list not known). */
    const rescues = new Map<ListId | undefined, NodeId>();
    const listHere = (id: NodeId) => this.listOfNode(id) ?? MAIN_LIST;
    const attach = (node: TreeNode, parentId: NodeId) => {
      const parent = this.require(parentId);
      // Taken out of the list of a parent that still names it (a cycle).
      if (node.parentId !== null && node.parentId !== parentId) {
        const old = this.nodes.get(node.parentId);
        if (old)
          this.setChildren(
            old,
            old.children.filter((id) => id !== node.id),
          );
      }
      this.replace({ ...this.require(node.id), parentId });
      if (!parent.children.includes(node.id)) {
        this.setChildren(this.require(parentId), [...this.require(parentId).children, node.id]);
      }
    };
    // Listed by a parent that is there: put in again (a parent that did not list it).
    for (const node of [...this.nodes.values()]) {
      if (node.id === ROOT_ID) continue;
      const parent = node.parentId === null ? undefined : this.nodes.get(node.parentId);
      if (parent && !parent.children.includes(node.id)) {
        this.setChildren(parent, [...parent.children, node.id]);
      }
    }
    for (;;) {
      const reachable = new Set([ROOT_ID, ...this.descendantsOf(ROOT_ID).map((n) => n.id)]);
      const stray = [...this.nodes.values()].find((n) => !reachable.has(n.id));
      if (!stray) break;
      // The top of the stray part: up while the parent is there and not yet seen.
      let top = stray;
      const seen = new Set<NodeId>([top.id]);
      while (top.parentId !== null) {
        const up = this.nodes.get(top.parentId);
        if (!up || seen.has(up.id) || reachable.has(up.id)) break;
        seen.add(up.id);
        top = up;
      }
      // Its nearest ancestor still there, through where removed nodes hung.
      let ancestor: NodeId | null | undefined = top.parentId;
      const asked = new Set<NodeId>();
      while (ancestor != null && !reachable.has(ancestor) && !asked.has(ancestor)) {
        asked.add(ancestor);
        ancestor = lost.get(ancestor);
      }
      // The list the stray part was in: told by the node itself, else by where it hung.
      const list =
        lists.get(top.id) ??
        (top.parentId === ROOT_ID ? top.listId : undefined) ??
        [...seen, ...asked].map((id) => lists.get(id)).find((id) => id !== undefined);
      let target: NodeId;
      if (top.type === 'window' || top.type === 'separator') target = ROOT_ID;
      else if (
        ancestor != null &&
        reachable.has(ancestor) &&
        ancestor !== ROOT_ID &&
        (list === undefined || listHere(ancestor) === list)
      ) {
        target = ancestor;
      } else {
        let rescue = rescues.get(list);
        if (rescue === undefined || !this.nodes.has(rescue)) {
          rescue = crypto.randomUUID();
          rescues.set(list, rescue);
          this.insert(
            {
              id: rescue,
              type: 'window',
              chromeWindowId: null,
              createdAt: Date.now(),
              name: t.background.foundAgain,
              ...(list !== undefined ? { listId: list } : {}),
            },
            ROOT_ID,
          );
        }
        target = rescue;
      }
      attach(top, target);
      // On the top level it carries its list, so that nothing gives it another one.
      if (target === ROOT_ID && list !== undefined && this.require(top.id).listId !== list) {
        this.replace({ ...this.require(top.id), listId: list });
      }
      moved++;
    }
    return moved;
  }

  /**
   * Hangs in what cannot be reached from the root after loading; how many it moved.
   * `lists`: the list of nodes whose list is known (see `repair`).
   */
  heal(lists: ReadonlyMap<NodeId, ListId> = new Map()): number {
    return this.repair(new Map(), lists);
  }

  private setChildren(node: TreeNode, children: NodeId[]): void {
    if (sameIds(node.children, children)) return;
    this.replace({ ...node, children });
  }

  /** Turns a node into another kind of node in the same place (a note into a separator). */
  changeType(node: TreeNode): void {
    const current = this.require(node.id);
    this.replace({ ...node, parentId: current.parentId, children: current.children });
  }

  /** Nodes are treated as immutable, so that views can compare them by reference. */
  private replace(node: TreeNode): void {
    this.remember(node.id);
    this.nodes.set(node.id, node);
    this.upserted.add(node.id);
    // Back after it was removed since the last `takeChanges`: stored, not deleted.
    this.deleted.delete(node.id);
  }

  private forget(id: NodeId): void {
    this.remember(id);
    this.nodes.delete(id);
    this.upserted.delete(id);
    this.deleted.add(id);
  }

  /** Keeps the first version of a node seen since the last `takeChanges`. */
  private remember(id: NodeId): void {
    if (this.previous.has(id)) return;
    this.previous.set(id, this.nodes.get(id) ?? null);
    // Noted already by `restore`, from before any of its changes.
    if (this.previousLists.has(id)) return;
    const list = this.listOfNode(id);
    if (list !== undefined) this.previousLists.set(id, list);
  }

  /**
   * The list of the entry on the top level a node is in, if it can be told; safe in a
   * damaged tree (a cycle or a missing parent gives undefined).
   */
  private listOfNode(id: NodeId): ListId | undefined {
    return listIn((one) => this.nodes.get(one), id);
  }
}

function insertAt(ids: NodeId[], id: NodeId, index?: number): NodeId[] {
  const result = [...ids];
  result.splice(index ?? result.length, 0, id);
  return result;
}

function sameIds(a: NodeId[], b: NodeId[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** See `Tree.listOfNode`, in a tree given as a question. */
function listIn(get: (id: NodeId) => TreeNode | null | undefined, id: NodeId): ListId | undefined {
  const seen = new Set<NodeId>();
  let node = get(id);
  while (node && node.parentId !== ROOT_ID) {
    if (node.parentId === null || seen.has(node.id)) return undefined;
    seen.add(node.id);
    node = get(node.parentId);
  }
  return node?.listId;
}
