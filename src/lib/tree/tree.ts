import { t } from '../i18n';
import { isOpen, ROOT_ID, type NodeId, type RootNode, type TreeNode } from './types';

export interface TreeChanges {
  upserts: TreeNode[];
  deletes: NodeId[];
  /**
   * How every changed node looked before the changes, `null` for nodes that did not exist.
   * Putting these back undoes the changes.
   */
  previous: Map<NodeId, TreeNode | null>;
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

  /** Returns and resets everything that changed since the last call. */
  takeChanges(): TreeChanges {
    const changes: TreeChanges = {
      upserts: [...this.upserted].map((id) => this.require(id)),
      deletes: [...this.deleted],
      previous: new Map(this.previous),
    };
    this.upserted.clear();
    this.deleted.clear();
    this.previous.clear();
    return changes;
  }

  /**
   * Puts nodes back the way `previous` describes: nodes that did not exist are removed,
   * all others get their earlier version. Later changes to the same nodes are lost, so the
   * tree is repaired afterwards to stay consistent.
   */
  restore(previous: Map<NodeId, TreeNode | null>): void {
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
    this.repair(lost);
  }

  /**
   * Makes parent and child links agree again, and hangs every node in where it can be
   * reached from the root. Never deletes and never throws: a node whose parent is
   * gone goes to its nearest ancestor still there (`lost`: where removed nodes hung), else
   * a window or section to the top level and anything else into a saved window "found
   * again". Gives how many nodes it had to move.
   */
  repair(lost: ReadonlyMap<NodeId, NodeId | null> = new Map()): number {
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
    let rescue: NodeId | undefined;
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
      let target: NodeId;
      if (top.type === 'window' || top.type === 'separator') target = ROOT_ID;
      else if (ancestor != null && reachable.has(ancestor) && ancestor !== ROOT_ID) {
        target = ancestor;
      } else {
        if (rescue === undefined || !this.nodes.has(rescue)) {
          rescue = crypto.randomUUID();
          this.insert(
            {
              id: rescue,
              type: 'window',
              chromeWindowId: null,
              createdAt: Date.now(),
              name: t.background.foundAgain,
            },
            ROOT_ID,
          );
        }
        target = rescue;
      }
      attach(top, target);
      moved++;
    }
    return moved;
  }

  /** Hangs in what cannot be reached from the root after loading; how many it moved. */
  heal(): number {
    return this.repair();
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
  }

  private forget(id: NodeId): void {
    this.remember(id);
    this.nodes.delete(id);
    this.upserted.delete(id);
    this.deleted.add(id);
  }

  /** Keeps the first version of a node seen since the last `takeChanges`. */
  private remember(id: NodeId): void {
    if (!this.previous.has(id)) this.previous.set(id, this.nodes.get(id) ?? null);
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
