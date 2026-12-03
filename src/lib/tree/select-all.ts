/**
 * Ctrl+A widens the selection step by step: the window of the focus, its list, all lists
 * that are not private, then the private lists, then the private windows, then everything
 * with the archive. Ctrl+A is mostly followed by Delete or a move, so what is private comes
 * in steps of its own, after everything else. Only rows the view shows count (as for
 * Shift+arrows and the frame): what a collapsed list, a collapsed section or the closed
 * archive hides is not selected, so that a key that follows never acts on entries out of
 * sight.
 */
import { topLevelOf, type ListInfo } from './lists';
import { keptPrivate, neverStored } from './private-list';
import { sectionMembers } from './sections';
import { MAIN_LIST, ROOT_ID, type ListId, type NodeId, type TreeNode } from './types';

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
 * How late a part of the view comes in: the lists not kept private, the private lists, the
 * private windows, the archive.
 */
const NORMAL = 0;
const PRIVATE_LISTS = 1;
const PRIVATE_WINDOWS = 2;
const LAST = 3;

/**
 * The steps Ctrl+A goes through from a start, smallest first, each a list of rows of `order`
 * (in its order) that holds the step before it:
 * - on a row: its window (the top-level entry with what is shown inside it; on a section's
 *   heading the section), then its list (in the archive: the archive);
 * - on a list's head: its list; on the archive's head: the archive;
 * - then, from every start, what it had so far together with the lists not kept private;
 *   then also the private lists (`keptPrivate`); then also the private windows; then
 *   everything, with the archive.
 * Starting in a private list or in the private windows, the first steps stay there. A step
 * that adds nothing to the one before is passed over (`nextSelectAll`).
 */
export function selectAllSteps(
  nodes: Nodes,
  order: readonly NodeId[],
  start: SelectAllStart,
  lists: readonly ListInfo[],
): NodeId[][] {
  // Each row's top-level entry, found once: the tree may have tens of thousands of rows.
  const tops = order.map((id) => topLevelOf(nodes, id));
  const partOf = (top: TreeNode | undefined): string =>
    top?.type === 'window' && top.archivedAt !== undefined ? ARCHIVE : (top?.listId ?? MAIN_LIST);
  const parts = tops.map(partOf);
  const rankOf = (part: string) => {
    if (part === ARCHIVE) return LAST;
    if (neverStored(part as ListId)) return PRIVATE_WINDOWS;
    return keptPrivate(lists, part as ListId) ? PRIVATE_LISTS : NORMAL;
  };
  const ranks = parts.map(rankOf);
  const rowsWhere = (keep: (index: number) => boolean) => order.filter((_, index) => keep(index));
  const inPart = (part: string) => rowsWhere((index) => parts[index] === part);
  // The wider steps, each with the part the start is in (`own`) kept in.
  const wider = (own: string | undefined) =>
    [NORMAL, PRIVATE_LISTS, PRIVATE_WINDOWS, LAST].map((upTo) =>
      rowsWhere((index) => ranks[index]! <= upTo || parts[index] === own),
    );

  if (start.kind === 'none') return wider(undefined);
  if (start.kind === 'archive') return [inPart(ARCHIVE), ...wider(ARCHIVE)];
  if (start.kind === 'list') return [inPart(start.listId), ...wider(start.listId)];

  const top = topLevelOf(nodes, start.id);
  if (top === undefined) return wider(undefined);
  const part = partOf(top);
  // A section's heading: the section, its separator and the entries up to the next one.
  const block =
    top.id === start.id && top.type === 'separator' && top.parentId === ROOT_ID
      ? new Set([top.id, ...sectionMembers(nodes, top.id)])
      : new Set([top.id]);
  const first = rowsWhere((index) => {
    const rowTop = tops[index];
    return rowTop !== undefined && block.has(rowTop.id);
  });
  return [first, inPart(part), ...wider(part)];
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
