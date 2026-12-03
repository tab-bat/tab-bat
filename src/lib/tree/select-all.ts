/**
 * Ctrl+A widens the selection step by step: the window of the focus, its list, all lists,
 * everything with the archive. Only rows the view shows count (as for Shift+arrows and the
 * frame): what a collapsed list, a collapsed section or the closed archive hides is not
 * selected, so that a key that follows never acts on entries out of sight.
 */
import { topLevelOf } from './lists';
import { sectionMembers } from './sections';
import { MAIN_LIST, ROOT_ID, type NodeId, type TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** Where Ctrl+A was pressed: on a row, on a list's head, on the archive's head, or nowhere. */
export type SelectAllStart =
  | { kind: 'row'; id: NodeId }
  | { kind: 'list'; listId: string }
  | { kind: 'archive' }
  | { kind: 'none' };

/** The part of the view a top-level entry is in: its list, or the archive. */
const ARCHIVE = '\0archive';

/**
 * The steps Ctrl+A goes through from a start, smallest first, each a list of rows of `order`
 * (in its order) that holds the step before it:
 * - on a row: its window (the top-level entry with what is shown inside it), its list, all
 *   lists, everything; on a section's heading the section takes the window's place; in the
 *   archive: the window, the archive, everything;
 * - on a list's head: its list, all lists, everything; on the archive's head: the archive,
 *   everything;
 * - nowhere: everything.
 * The private windows are a list of their own here, as under their head in the tree.
 */
export function selectAllSteps(
  nodes: Nodes,
  order: readonly NodeId[],
  start: SelectAllStart,
): NodeId[][] {
  // Each row's top-level entry, found once: the tree may have tens of thousands of rows.
  const tops = order.map((id) => topLevelOf(nodes, id));
  const partOf = (top: TreeNode | undefined) =>
    top?.type === 'window' && top.archivedAt !== undefined ? ARCHIVE : (top?.listId ?? MAIN_LIST);
  const rowsWhere = (keep: (top: TreeNode | undefined) => boolean) =>
    order.filter((_, index) => keep(tops[index]));
  const everything = [...order];
  const lists = rowsWhere((top) => partOf(top) !== ARCHIVE);
  const inPart = (part: string) => rowsWhere((top) => partOf(top) === part);

  if (start.kind === 'archive') return [inPart(ARCHIVE), everything];
  if (start.kind === 'list') return [inPart(start.listId), lists, everything];
  if (start.kind === 'none') return [everything];

  const top = topLevelOf(nodes, start.id);
  if (top === undefined) return [everything];
  const part = partOf(top);
  // A section's heading: the section, its separator and the entries up to the next one.
  const block =
    top.id === start.id && top.type === 'separator' && top.parentId === ROOT_ID
      ? new Set([top.id, ...sectionMembers(nodes, top.id)])
      : new Set([top.id]);
  const first = rowsWhere((rowTop) => rowTop !== undefined && block.has(rowTop.id));
  if (part === ARCHIVE) return [first, inPart(ARCHIVE), everything];
  return [first, inPart(part), lists, everything];
}

/**
 * The rows the next Ctrl+A selects: the first step not yet wholly selected, so that each
 * press widens by one step and steps that add nothing are passed over. When every step is
 * selected, everything stays selected. The steps come from what is selected now, not from
 * a count of presses: a click, Esc or an arrow key that selects one row starts over.
 */
export function nextSelectAll(
  steps: readonly (readonly NodeId[])[],
  selection: ReadonlySet<NodeId>,
): readonly NodeId[] {
  const next = steps.find((step) => !step.every((id) => selection.has(id)));
  return next ?? steps.at(-1) ?? [];
}
