import { hiddenBySections } from './sections';
import { isArchivedWindow, ROOT_ID, type NodeId, type TreeNode, type WindowNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** Archived windows, newest first, as the archive shows them. */
export function archivedWindows(nodes: Nodes): WindowNode[] {
  return (nodes.get(ROOT_ID)?.children ?? [])
    .map((id) => nodes.get(id))
    .filter(isArchivedWindow)
    .sort((a, b) => b.archivedAt! - a.archivedAt!);
}

/**
 * The rows of the tree view from top to bottom: the main list (windows, notes and
 * separators, without collapsed sections) with expanded children, then the archive if it is
 * open. While searching (`visible` is set), only matching rows count, collapsed branches
 * (those in `opened`, if given) and sections are expanded, and the archive shows its matches.
 */
export function visibleOrder(
  nodes: Nodes,
  {
    visible,
    opened,
    archiveOpen,
    inContext = false,
    hiddenLists,
  }: {
    visible?: ReadonlySet<NodeId>;
    /** Of the collapsed entries, the ones a filter opens; without it, all it shows. */
    opened?: ReadonlySet<NodeId>;
    archiveOpen: boolean;
    inContext?: boolean;
    /** Lists whose head is collapsed; a search still shows their matches. */
    hiddenLists?: ReadonlySet<string>;
  },
): NodeId[] {
  const order: NodeId[] = [];
  // A search in context shows everything and only opens what hides a match.
  const shown = (id: NodeId) => !visible || inContext || visible.has(id);
  const expanded = (id: NodeId, collapsed: boolean | undefined) =>
    !collapsed ||
    (visible !== undefined && (inContext ? visible.has(id) : (opened?.has(id) ?? true)));
  const visit = (id: NodeId) => {
    const node = nodes.get(id);
    if (!node || !shown(id)) return;
    order.push(id);
    if (expanded(id, node.collapsed)) node.children.forEach(visit);
  };
  const hidden = !visible
    ? hiddenBySections(nodes)
    : inContext
      ? new Set([...hiddenBySections(nodes)].filter((id) => !visible.has(id)))
      : new Set<NodeId>();
  const listHidden = (id: NodeId) =>
    !visible && hiddenLists !== undefined && hiddenLists.has(nodes.get(id)?.listId ?? 'main');
  const top = (nodes.get(ROOT_ID)?.children ?? []).filter(
    (id) => !isArchivedWindow(nodes.get(id)) && !hidden.has(id) && !listHidden(id),
  );
  top.forEach(visit);
  if (archiveOpen || visible) {
    for (const w of archivedWindows(nodes)) {
      // In context, the archive shows its matches, or everything while it is open.
      if (!inContext || archiveOpen || visible?.has(w.id)) visit(w.id);
    }
  }
  return order;
}

/** Whether a row is in the archive: inside an archived window. */
export function inArchive(nodes: Nodes, id: NodeId): boolean {
  for (
    let node = nodes.get(id);
    node;
    node = node.parentId ? nodes.get(node.parentId) : undefined
  ) {
    if (isArchivedWindow(node)) return true;
  }
  return false;
}

/**
 * Where Home and End go: to the first or last row of the part the focus is in:
 * a list, or the archive. Pressed again at that edge, on to the next part (End) or back to
 * the previous one (Home).
 */
export function edgeRow(
  nodes: Nodes,
  order: readonly NodeId[],
  focus: NodeId | undefined,
  edge: 'start' | 'end',
): NodeId | undefined {
  const partOf = (id: NodeId) => {
    if (inArchive(nodes, id)) return '\0archive';
    let node = nodes.get(id);
    while (node && node.parentId !== ROOT_ID && node.parentId !== null) {
      node = nodes.get(node.parentId);
    }
    return node?.listId ?? 'main';
  };
  const parts: NodeId[][] = [];
  let last: string | undefined;
  for (const id of order) {
    const part = partOf(id);
    if (part !== last) parts.push([]);
    parts.at(-1)!.push(id);
    last = part;
  }
  if (parts.length === 0) return undefined;
  const at = focus === undefined ? -1 : parts.findIndex((part) => part.includes(focus));
  if (edge === 'start') {
    if (at === -1) return order[0];
    const part = parts[at]!;
    if (focus !== part[0]) return part[0];
    return parts[Math.max(0, at - 1)]![0];
  }
  if (at === -1) return parts[0]!.at(-1);
  const part = parts[at]!;
  if (focus !== part.at(-1)) return part.at(-1);
  return parts[Math.min(parts.length - 1, at + 1)]!.at(-1);
}

/** The ids from `a` to `b` (in either direction), both included, as they appear in `order`. */
export function rangeBetween(order: NodeId[], a: NodeId, b: NodeId): NodeId[] {
  const from = order.indexOf(a);
  const to = order.indexOf(b);
  if (from === -1 || to === -1) return to === -1 ? [] : [b];
  return order.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/**
 * The selected nodes that are not inside another selected node, in the given order. An
 * action on those covers the whole selection, since descendants go along.
 */
export function outermost(nodes: Nodes, ids: Iterable<NodeId>): NodeId[] {
  const selected = new Set(ids);
  return [...selected].filter((id) => {
    for (let n = nodes.get(id); n && n.parentId !== null; n = nodes.get(n.parentId)) {
      if (selected.has(n.parentId)) return false;
    }
    return true;
  });
}

/**
 * The selected nodes for actions on each entry itself (open, close, delete): all of them,
 * also those below another selected entry, since opening or closing a tab does nothing to
 * the tabs below it. Only what is inside a selected window drops out: the window's action
 * covers it already.
 */
export function eachSelected(nodes: Nodes, ids: Iterable<NodeId>): NodeId[] {
  const selected = new Set(ids);
  return [...selected].filter((id) => {
    for (let n = nodes.get(id); n && n.parentId !== null; n = nodes.get(n.parentId)) {
      const parent = nodes.get(n.parentId);
      if (parent?.type === 'window' && selected.has(parent.id)) return false;
    }
    return true;
  });
}

/**
 * The row the keyboard goes on from when windows leave the list (to the archive): the first
 * one below the window `from` that stays, else the last one above it. Never a row in the
 * archive, where a key pressed next would act on an entry that only just went there. When they
 * leave the archive (`archive`), the same there, never a row of the list.
 */
export function rowAfterLeaving(
  nodes: Nodes,
  order: readonly NodeId[],
  leaving: readonly NodeId[],
  from: NodeId,
  { archive = false }: { archive?: boolean } = {},
): NodeId | undefined {
  const gone = new Set(leaving);
  const stays = (id: NodeId) => {
    let top = nodes.get(id);
    while (top && top.parentId !== null && top.parentId !== ROOT_ID) top = nodes.get(top.parentId);
    return top !== undefined && !gone.has(top.id) && isArchivedWindow(top) === archive;
  };
  const at = order.indexOf(from);
  return order.slice(at + 1).find(stays) ?? order.slice(0, Math.max(at, 0)).findLast(stays);
}

/**
 * The row the keyboard goes on from when the row `from` is not shown any more: the nearest one
 * after it, else before it, of the rows as they were (`before`) that still shows (`now`).
 */
export function rowStillShown(
  before: readonly NodeId[],
  now: readonly NodeId[],
  from: NodeId,
): NodeId | undefined {
  const shown = new Set(now);
  const stays = (id: NodeId) => id !== from && shown.has(id);
  const at = before.indexOf(from);
  return before.slice(at + 1).find(stays) ?? before.slice(0, Math.max(at, 0)).findLast(stays);
}

/** Sorts ids by their position in `order`; ids that are not in it come last. */
export function inOrder(order: NodeId[], ids: Iterable<NodeId>): NodeId[] {
  const position = new Map(order.map((id, index) => [id, index]));
  return [...ids].sort((a, b) => (position.get(a) ?? Infinity) - (position.get(b) ?? Infinity));
}

/**
 * The one row the Tab key reaches (roving tabindex): the keyboard focus if it is shown,
 * else the first shown selected row, else the first row. Undefined only for an empty view.
 */
export function tabStopRow(
  order: NodeId[],
  focusId: NodeId | undefined,
  selection: ReadonlySet<NodeId>,
): NodeId | undefined {
  if (focusId !== undefined && order.includes(focusId)) return focusId;
  if (selection.size > 0) {
    const selected = order.find((id) => selection.has(id));
    if (selected !== undefined) return selected;
  }
  return order[0];
}
