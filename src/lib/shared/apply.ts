/**
 * Brings what came in from the room into the local tree, without stepping on what
 * this computer changed and did not send yet: only what changed in the shared tree since
 * this computer last agreed with it (`known`) is taken over, field by field and place by
 * place. Afterwards, `diffEvents` against the new shared tree sends what is still different
 * here: the local changes, and nodes kept because they are open here.
 *
 * Deleted elsewhere means deleted here, also what is open here: it is closed in the browser
 * (`close`), and its nodes stay until then (`pending`), so that they are not sent back.
 */
import { own, setOwn } from '../guards';
import { t } from '../i18n';
import { MAX_DEPTH } from '../limits';
import { listOf } from '../tree/lists';
import { canContain } from '../tree/rules';
import { Tree, type NewNode } from '../tree/tree';
import {
  isOpen,
  OPEN_TAB_STATES,
  ROOT_ID,
  type GroupNode,
  type NodeId,
  type TabNode,
  type TreeNode,
} from '../tree/types';
import {
  ofNewerVersion,
  project,
  SHARED_FIELDS,
  sharedFields,
  siblingIndex,
  type Projection,
  type SharedNode,
} from './crdt';
import type { RoomMirror } from './mirror';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A new local node for a node of the shared tree: closed, with the shared fields. */
function newNode(shared: SharedNode): NewNode {
  const fields: Record<string, unknown> = {};
  for (const key of SHARED_FIELDS[shared.type]) {
    const value = own(shared, key);
    if (value !== undefined) setOwn(fields, key, value);
  }
  const base = { ...fields, id: shared.id, type: shared.type };
  switch (shared.type) {
    case 'window':
      return { createdAt: Date.now(), ...base, chromeWindowId: null } as NewNode;
    case 'tab':
      return {
        url: '',
        title: '',
        pinned: false,
        ...base,
        chromeTabId: null,
        active: false,
      } as NewNode;
    case 'group':
      return { color: 'grey', ...base, chromeGroupId: null } as NewNode;
    case 'note':
      return { text: '', ...base } as NewNode;
    default:
      return base as NewNode;
  }
}

/** A node of the shared tree as a closed local node, with its place (other rooms). */
export function localNode(shared: SharedNode): TreeNode {
  if (shared.type === 'root')
    return { id: ROOT_ID, type: 'root', parentId: null, children: shared.children } as TreeNode;
  return {
    ...(newNode(shared) as object),
    parentId: shared.parentId,
    children: shared.children,
  } as TreeNode;
}

/** Whether `id` is `ancestor` or below it: a walk up, as deep as the tree, not as wide. */
function isAtOrBelow(tree: Tree, id: NodeId, ancestor: NodeId): boolean {
  for (let at: NodeId | null = id; at !== null; at = tree.get(at)?.parentId ?? null) {
    if (at === ancestor) return true;
  }
  return false;
}

/** Whether a node, anything below it or the window it is in is open in this browser. */
function holdsOpen(tree: Tree, id: NodeId): boolean {
  const node = tree.get(id);
  if (!node) return false;
  if (tree.hasOpen(id)) return true;
  for (let at = node.parentId; at && at !== ROOT_ID; at = tree.get(at)?.parentId ?? null) {
    const above = tree.get(at);
    if (above && isOpen(above)) return true;
  }
  return false;
}

/**
 * The changes of kind Tab-Bat makes to an entry, and so takes from elsewhere: a note of just
 * "---" becomes a separator. Any other is no change a device sends, and would cut an open
 * tab or window from the browser.
 */
const TYPE_CHANGES: ReadonlySet<string> = new Set(['note>separator']);

/** Whether an entry of kind `from` here may become one of kind `to` from elsewhere. */
export const typeChangeTaken = (from: TreeNode['type'], to: TreeNode['type']): boolean =>
  TYPE_CHANGES.has(`${from}>${to}`);

export interface Applied {
  /** What to close in the browser: deleted elsewhere, open here. */
  close: { windows: number[]; tabs: number[] };
  /** Nodes deleted elsewhere that stay until the browser closed them. */
  pending: NodeId[];
  /** What to do in windows open here. */
  mirror: RoomMirror;
}

export function applyShared(
  tree: Tree,
  shared: ReadonlyMap<NodeId, SharedNode>,
  known: ReadonlyMap<NodeId, Projection>,
): Applied {
  const applied: Applied = {
    close: { windows: [], tabs: [] },
    pending: [],
    mirror: { added: [], navigated: [], activated: [] },
  };
  // The shared tree does not change here: each node is projected once, its place looked up
  // in an index (a parent may have thousands of children).
  const indexOf = siblingIndex();
  const projected = new Map<NodeId, Projection>();
  const projectShared = (node: SharedNode): Projection => {
    let projection = projected.get(node.id);
    if (!projection) {
      const parent = node.parentId === null ? undefined : shared.get(node.parentId);
      const siblings = parent?.children ?? [];
      projection = project(node as unknown as TreeNode, siblings, indexOf(siblings, node.id));
      projected.set(node.id, projection);
    }
    return projection;
  };
  const changedThere = (id: NodeId, part: 'fields' | 'place', key?: string): boolean => {
    const before = known.get(id);
    const node = shared.get(id);
    if (!before || !node) return true;
    const now = projectShared(node);
    if (part === 'place') return !same(before.place, now.place);
    return !same(own(before.fields, key!), own(now.fields, key!));
  };

  // Kinds of a newer version, and what is below them: left alone here.
  const newer = ofNewerVersion(shared);
  // New nodes, parents first.
  const added: NodeId[] = [];
  /** Every entry of the shared tree this version knows, parents first. */
  const parentsFirst: NodeId[] = [];
  // Depth first with a stack of its own: a tree from elsewhere may be any depth.
  const toVisit: NodeId[] = [];
  const below = (id: NodeId) => {
    const children = shared.get(id)?.children ?? [];
    for (let i = children.length - 1; i >= 0; i--) toVisit.push(children[i]!);
  };
  below(ROOT_ID);
  // Inserted at once, so that thousands below one parent are not one new list each.
  const isAdded = new Set<NodeId>();
  const inserts: { node: NewNode; parentId: NodeId }[] = [];
  while (toVisit.length > 0) {
    const childId = toVisit.pop()!;
    if (newer.has(childId)) continue;
    parentsFirst.push(childId);
    const child = shared.get(childId)!;
    if (!tree.get(childId) && !known.has(childId)) {
      const there = child.parentId ?? ROOT_ID;
      const parentId = tree.get(there) || isAdded.has(there) ? there : ROOT_ID;
      inserts.push({ node: newNode(child), parentId });
      added.push(childId);
      isAdded.add(childId);
    }
    below(childId);
  }
  tree.insertAll(inserts);

  // Fields and places changed there. Parents first: everything above an entry's new parent is
  // where the shared tree has it by then, so the entry is never above it. In any other order,
  // of two entries turned around the upper one may come first, while its new parent is still
  // below it: left where it was, it would go out again as a change made here.
  const reorder = new Set<NodeId>();
  for (const id of parentsFirst) {
    const node = shared.get(id)!;
    const local = tree.get(node.id);
    if (!local) continue;
    const patch: Record<string, unknown> = {};
    // Another kind there than here, by a change Tab-Bat never makes (a tab into a note, a
    // window into a group): not taken, nor its fields; what is here stays as it is (an open
    // tab keeps its link to the browser), and goes out again as it is here.
    const otherKind = node.type !== local.type && !typeChangeTaken(local.type, node.type);
    for (const key of otherKind ? [] : SHARED_FIELDS[node.type]) {
      if (key === 'type' || !changedThere(node.id, 'fields', key)) continue;
      const value = own(node, key) ?? undefined;
      if (same(own(local as unknown as Record<string, unknown>, key), value)) continue;
      // Open here is not in the archive: it goes back to the room as not archived. Asked only
      // here: it walks what is below the node.
      if (key === 'archivedAt' && holdsOpen(tree, node.id)) continue;
      setOwn(patch, key, value);
    }
    if (node.type !== local.type && !otherKind && changedThere(node.id, 'fields', 'type')) {
      tree.changeType({ ...(newNode(node) as TreeNode), parentId: null, children: [] });
    } else if (Object.keys(patch).length > 0) {
      tree.update(node.id, patch);
      // Open here: the browser follows.
      if ('url' in patch && isOpen(local)) applied.mirror.navigated.push(node.id);
      if ('activeTab' in patch && isOpen(local)) applied.mirror.activated.push(node.id);
    }
    if (isAdded.has(node.id) || changedThere(node.id, 'place')) {
      const parentId = tree.get(node.parentId ?? ROOT_ID) ? node.parentId! : ROOT_ID;
      if (local.parentId !== parentId && !isAtOrBelow(tree, parentId, node.id)) {
        tree.move(node.id, parentId);
      }
      reorder.add(tree.get(node.id)!.parentId!);
    }
  }

  // Deleted there: gone here too (unless changed here meanwhile); what is open closes.
  const changedHere = (node: TreeNode): boolean => {
    const before = known.get(node.id);
    if (!before) return true;
    return !same(sharedFields(node), before.fields);
  };
  /** Deleted there and not changed here: goes. Anything else below it stays. */
  const goesToo = (node: TreeNode) =>
    known.has(node.id) && !shared.has(node.id) && !changedHere(node);
  /** Per list: a saved window for what stays but has no place left. */
  const rescue = new Map<string, NodeId>();
  const rescueWindow = (of: NodeId): NodeId => {
    const listId = listOf(tree.map, of);
    let id = rescue.get(listId);
    if (id === undefined) {
      id = crypto.randomUUID();
      tree.insert(
        {
          id,
          type: 'window',
          chromeWindowId: null,
          createdAt: Date.now(),
          name: t.background.foundAgain,
          ...(listId ? { listId } : {}),
        },
        ROOT_ID,
      );
      rescue.set(listId, id);
    }
    return id;
  };
  /** Closes a node and what is below it in the tree (the browser closes them anyway). */
  const saveClosed = (id: NodeId) => {
    for (const node of [tree.get(id)!, ...tree.descendantsOf(id)]) {
      if (!isOpen(node)) continue;
      if (node.type === 'tab') {
        tree.update<TabNode>(node.id, { chromeTabId: null, ...OPEN_TAB_STATES });
      }
      if (node.type === 'group') tree.update<GroupNode>(node.id, { chromeGroupId: null });
    }
  };
  /**
   * Lifts what is not deleted there itself out of a node that goes: new here, moved in here,
   * still there elsewhere or changed here. It goes where the shared tree has it, else into
   * a saved window "found again". What is deleted there too stays with the node, open or
   * not (it closes with it). What is open here and stays is not closed with it: it goes up
   * next to the node in its window, or, when that window closes (the node is the window),
   * into "found again", saved.
   */
  const liftSurvivors = (doomed: NodeId) => {
    const inside = new Set([doomed, ...tree.descendantsOf(doomed).map((d) => d.id)]);
    const top = tree.get(doomed)!;
    const windowCloses = top.type === 'window' && isOpen(top);
    /** Above the node that goes, in the same window: the nearest that can hold `child`. */
    const besideDoomed = (child: TreeNode): { parent: NodeId; index: number } | undefined => {
      let below = doomed;
      for (let at = top.parentId; at && at !== ROOT_ID; at = tree.get(at)?.parentId ?? null) {
        const holder = tree.get(at);
        if (!holder) return undefined;
        if (canContain(tree.map, at, child)) {
          return { parent: at, index: holder.children.indexOf(below) + 1 };
        }
        below = at;
      }
      return undefined;
    };
    // Depth first, with a stack of its own: what goes may be any depth. Each node's children
    // as they are when it is reached.
    const stack: { ids: NodeId[]; next: number }[] = [];
    const visit = (id: NodeId) => stack.push({ ids: [...(tree.get(id)?.children ?? [])], next: 0 });
    visit(doomed);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!;
      if (frame.next >= frame.ids.length) {
        stack.pop();
        continue;
      }
      const childId = frame.ids[frame.next++]!;
      const child = tree.get(childId);
      if (!child) continue;
      if (goesToo(child)) {
        visit(childId);
        continue;
      }
      if (tree.hasOpen(childId)) {
        const beside = windowCloses ? undefined : besideDoomed(child);
        if (beside) {
          tree.move(childId, beside.parent, beside.index);
          continue;
        }
        const rescue = rescueWindow(doomed);
        if (!canContain(tree.map, rescue, child)) {
          visit(childId);
          continue;
        }
        saveClosed(childId);
        tree.move(childId, rescue);
        continue;
      }
      const there = shared.get(childId)?.parentId;
      const target =
        there && tree.get(there) && !inside.has(there) && canContain(tree.map, there, child)
          ? there
          : rescueWindow(doomed);
      if (!canContain(tree.map, target, child)) {
        visit(childId);
        continue;
      }
      tree.move(childId, target);
    }
  };
  const pending = new Set<NodeId>();
  for (const [id, before] of known) {
    if (shared.has(id)) continue;
    const local = tree.get(id);
    if (!local || pending.has(id)) continue;
    if (!same(sharedFields(local), before.fields)) continue;
    liftSurvivors(id);
    const subtree = [local, ...tree.descendantsOf(id)];
    const open = subtree.filter((node) => isOpen(node));
    if (open.length === 0) {
      tree.remove(id);
      continue;
    }
    if (local.type === 'window' && local.chromeWindowId !== null) {
      applied.close.windows.push(local.chromeWindowId);
    } else {
      for (const node of open) {
        if (node.type === 'tab' && node.chromeTabId !== null)
          applied.close.tabs.push(node.chromeTabId);
      }
    }
    for (const node of subtree) {
      applied.pending.push(node.id);
      pending.add(node.id);
    }
  }

  // Siblings in the shared order; nodes only here keep their place after them.
  for (const parentId of reorder) {
    const parent = tree.get(parentId);
    if (!parent) continue;
    const here = new Set(parent.children);
    const order = (shared.get(parentId)?.children ?? []).filter((id) => here.has(id));
    // A node only here stays right after the shared node it follows now.
    const inShared = new Set(order);
    const following = new Map<NodeId | null, NodeId[]>();
    let anchor: NodeId | null = null;
    for (const id of parent.children) {
      if (inShared.has(id)) {
        anchor = id;
        continue;
      }
      const after = following.get(anchor);
      if (after) after.push(id);
      else following.set(anchor, [id]);
    }
    const next = [...(following.get(null) ?? [])];
    for (const id of order) next.push(id, ...(following.get(id) ?? []));
    if (!same(next, parent.children)) tree.reorderChildren(parentId, next);
  }
  liftTooDeep(tree, rescueWindow);
  applied.mirror.added = added;
  return applied;
}

/**
 * Entries deeper than `MAX_DEPTH` below the root (a chain thousands deep from elsewhere) go
 * into their list's window "found again", with what hangs below them, as a backup does with
 * them (`normalizeNodes`): never dropped, and nothing that walks the tree (the view's
 * recursive code) has to go deeper. Here they move in the tree as it is, so that what is open
 * stays linked, and the lift goes out from here as a move. What is open, or holds something
 * open, stays where it is.
 */
function liftTooDeep(tree: Tree, rescueWindow: (of: NodeId) => NodeId): void {
  // What is open or holds something open, once for the whole tree: asked per node, a chain
  // of thousands would be walked once for each of them.
  const holdsOpen = new Set<NodeId>();
  for (const node of tree.all()) {
    if (!isOpen(node)) continue;
    for (let at: NodeId | null = node.id; at !== null && !holdsOpen.has(at);) {
      holdsOpen.add(at);
      at = tree.get(at)?.parentId ?? null;
    }
  }
  const stack = (tree.get(ROOT_ID)?.children ?? []).map((id) => ({ id, depth: 1 }));
  while (stack.length > 0) {
    const at = stack.pop()!;
    const node = tree.get(at.id);
    if (!node) continue;
    let depth = at.depth;
    if (depth > MAX_DEPTH && !holdsOpen.has(node.id)) {
      const rescue = rescueWindow(node.id);
      if (canContain(tree.map, rescue, node)) {
        tree.move(node.id, rescue);
        depth = 2;
      }
    }
    for (const child of node.children) stack.push({ id: child, depth: depth + 1 });
  }
}
