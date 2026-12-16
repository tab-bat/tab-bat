/**
 * The virtual tree, the tree view of Tab-Bat: the tree as one flat list of rows, of
 * which only those near the view are in the page. Everything here is pure: which rows there
 * are, how tall the ones not drawn are taken to be, where each row starts, which rows are
 * drawn and how tall the gaps between them are.
 *
 * Against the problems of the earlier try with estimated heights (the scrollbar ran behind
 * the mouse while it was dragged): every row drawn once keeps its measured height, a row
 * never drawn counts with the height measured for its kind (rows of one kind are nearly all
 * the same height), and these estimates are fixed once measured, so the total height hardly
 * changes while scrolling. What is left is corrected by the browser's scroll anchoring;
 * while the scrollbar is dragged, the list keeps its height (`virtualItems`, `total`), since
 * any change of it then moved the thumb away from the pointer.
 */
import type { DropTarget } from './drop-target';
import type { ListId, NodeId, TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** What kind of row, for the height of rows not measured yet. */
export type RowKind = 'list-head' | 'window' | 'top' | 'section' | 'child';

export interface ListHeadRow {
  kind: 'list-head';
  key: string;
  listId: ListId;
}

export interface EntryRow {
  kind: Exclude<RowKind, 'list-head'>;
  key: NodeId;
  id: NodeId;
  /** 1 for the top level (windows, notes, separators). */
  level: number;
  /** The last of its siblings shown: its tree line ends at its row. */
  last: boolean;
  /**
   * The tree lines that pass the row on the left: one per level above its own parent's,
   * true where the entry of that level has siblings below it.
   */
  guides: boolean[];
  /** Its place among the siblings shown, from 1, and how many there are (for screen readers). */
  posinset: number;
  setsize: number;
  /** The window it is in (itself for a window), for the head that sticks and the tint. */
  windowId: NodeId | undefined;
  /** The last row of its window's block: the block's own gap below goes under it. */
  windowEnd: boolean;
  /**
   * Dragged, folded away while the drag lasts (an experiment in Labs): kept in the page
   * without height, as the browser ends the drag on its row.
   */
  folded?: boolean;
}

export type FlatRow = ListHeadRow | EntryRow;

/**
 * A faint copy of the dragged entries where they would land (an experiment in Labs): a row
 * of the view only, no entry of the tree, gone when the drag ends.
 */
export interface GhostRow {
  kind: 'ghost';
  key: typeof GHOST_KEY;
  /** The level the entries land on. */
  level: number;
  /** The window it lands in, for the tint of an open window. */
  windowId: NodeId | undefined;
}

export const GHOST_KEY = 'drop-ghost';

/** A row as the view draws it: the rows of the tree and, while dragging, the copy. */
export type ViewRow = FlatRow | GhostRow;

/** A part of the list: under a list's head (when several lists are shown), or all. */
export interface RowGroup {
  listId?: ListId;
  /** The top-level entries of the part, in order. */
  ids: readonly NodeId[];
  /** A collapsed list's head: its entries are left out. */
  collapsed?: boolean;
}

/**
 * The rows from top to bottom: list heads, and each entry shown with its children while
 * it is expanded. `shown` tells whether an entry is shown at all (a search that filters, a
 * collapsed section); `expanded` whether it shows its children now.
 */
export function flatRows(
  nodes: Nodes,
  groups: readonly RowGroup[],
  shown: (id: NodeId) => boolean,
  expanded: (node: TreeNode) => boolean,
): FlatRow[] {
  const rows: FlatRow[] = [];
  const visit = (
    id: NodeId,
    level: number,
    guides: boolean[],
    place: { posinset: number; setsize: number; last: boolean },
    windowId: NodeId | undefined,
  ) => {
    const node = nodes.get(id);
    if (!node) return;
    const inWindow = node.type === 'window' ? id : windowId;
    rows.push({
      kind:
        level > 1
          ? 'child'
          : node.type === 'window'
            ? 'window'
            : node.type === 'separator'
              ? 'section'
              : 'top',
      key: id,
      id,
      level,
      last: place.last,
      guides,
      posinset: place.posinset,
      setsize: place.setsize,
      windowId: inWindow,
      windowEnd: false,
    });
    if (node.children.length === 0 || !expanded(node)) return;
    const children = node.children.filter((child) => nodes.has(child) && shown(child));
    // The lines of the levels above, and this entry's own: it goes on if it is not the last.
    const below = level > 1 ? [...guides, !place.last] : guides;
    children.forEach((child, index) =>
      visit(
        child,
        level + 1,
        below,
        {
          posinset: index + 1,
          setsize: children.length,
          last: index === children.length - 1,
        },
        inWindow,
      ),
    );
  };
  for (const group of groups) {
    if (group.listId !== undefined) {
      rows.push({ kind: 'list-head', key: `list:${group.listId}`, listId: group.listId });
      if (group.collapsed) continue;
    }
    const top = group.ids.filter((id) => nodes.has(id) && shown(id));
    top.forEach((id, index) =>
      visit(
        id,
        1,
        [],
        { posinset: index + 1, setsize: top.length, last: index === top.length - 1 },
        undefined,
      ),
    );
  }
  rows.forEach((row, index) => {
    if (row.kind === 'list-head' || row.windowId === undefined) return;
    const next = rows[index + 1];
    row.windowEnd = next?.kind === 'list-head' || next?.windowId !== row.windowId;
  });
  return rows;
}

/** About how tall a row of each kind is before one is measured (1.6rem rows, their gaps). */
export const FIRST_GUESS: Record<RowKind, number> = {
  'list-head': 34,
  window: 32,
  top: 31,
  section: 39,
  child: 26,
};

/** The gap below a window's block (0.1rem), under its last row. */
const WINDOW_END = 1.6;

/**
 * Rows of one class are taken to be of one height until measured: the kind of row, and
 * whether the gap below a window's block goes under it.
 */
/** A row folded away while dragging: no height, not measured. */
const isFolded = (row: ViewRow): boolean =>
  row.kind !== 'list-head' && row.kind !== 'ghost' && row.folded === true;

const treeClass = (row: ViewRow): string =>
  row.kind !== 'list-head' && row.kind !== 'ghost' && row.windowEnd ? `${row.kind}:end` : row.kind;

function treeGuess(row: ViewRow): number {
  if (row.kind === 'ghost') return FIRST_GUESS.child;
  return FIRST_GUESS[row.kind] + (row.kind !== 'list-head' && row.windowEnd ? WINDOW_END : 0);
}

/**
 * The measured heights: per row as drawn, and per class of rows from the first row of that
 * class, which stands for all rows of the class not drawn yet. A class's estimate is never
 * changed afterwards, so that the rows not drawn keep their height.
 */
export class RowHeights<R extends { key: string }> {
  /** Per row: its height as measured, and its class then. */
  private readonly measured = new Map<string, { height: number; rowClass: string }>();
  private readonly perClass = new Map<string, number>();

  /**
   * @param classOf the class of a row: rows of one class are taken to be of one height
   * @param guess the height of a row before any of its class was measured
   */
  constructor(
    private readonly classOf: (row: R) => string,
    private readonly guess: (row: R) => number,
    /** Rows without height for now: they count 0 and are not measured. */
    private readonly hidden: (row: R) => boolean = () => false,
  ) {}

  /** Notes a measured height; whether anything changed. */
  set(row: R, height: number): boolean {
    if (!Number.isFinite(height) || height < 0 || this.hidden(row)) return false;
    const rowClass = this.classOf(row);
    if (!this.perClass.has(rowClass) && height > 0) this.perClass.set(rowClass, height);
    if (this.measured.get(row.key)?.height === height) return false;
    this.measured.set(row.key, { height, rowClass });
    return true;
  }

  /** The height of a row: as measured, else as measured for its class, else the guess. */
  of(row: R): number {
    if (this.hidden(row)) return 0;
    return (
      this.measured.get(row.key)?.height ?? this.perClass.get(this.classOf(row)) ?? this.guess(row)
    );
  }

  /**
   * Forgets the heights of rows no longer in the list (deleted entries), once there are more
   * heights than rows: so the heights kept never outnumber the rows, and a list that did not
   * shrink costs no more than a comparison.
   */
  forgetGone(rows: readonly R[]): void {
    if (this.measured.size <= rows.length) return;
    const present = new Set(rows.map((row) => row.key));
    for (const key of this.measured.keys()) if (!present.has(key)) this.measured.delete(key);
  }

  /**
   * After the list changed its width: a row that wrapped (a long note) may be of another
   * height now, and so may the row a class's estimate was taken from. Forgets the heights of
   * all rows but those given (the rows drawn, which are measured again as they change), and
   * takes each class's estimate anew from these. Whether anything changed.
   */
  forgetExcept(keep: ReadonlySet<string>): boolean {
    let changed = this.perClass.size > 0;
    this.perClass.clear();
    for (const [key, { height, rowClass }] of this.measured) {
      if (!keep.has(key)) {
        this.measured.delete(key);
        changed = true;
      } else if (!this.perClass.has(rowClass) && height > 0) {
        this.perClass.set(rowClass, height);
      }
    }
    return changed;
  }
}

/** The heights of the virtual tree's rows. */
export const treeRowHeights = (): RowHeights<ViewRow> =>
  new RowHeights(treeClass, treeGuess, isFolded);

/** Where each row starts: `starts[i]` is the top of row i, `starts[rows.length]` the total. */
export function rowStarts<R extends { key: string }>(
  rows: readonly R[],
  heights: RowHeights<R>,
): Float64Array {
  const starts = new Float64Array(rows.length + 1);
  for (let i = 0; i < rows.length; i++) starts[i + 1] = starts[i]! + heights.of(rows[i]!);
  return starts;
}

/** The row at a height: the last whose start is at or above it (0 for an empty list). */
export function rowAt(starts: Float64Array, y: number): number {
  const count = starts.length - 1;
  if (count <= 0) return 0;
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (starts[middle]! <= y) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The rows from `top` to `bottom` (heights in the list), as indices `[from, to)`. */
export function rowsBetween(
  starts: Float64Array,
  top: number,
  bottom: number,
): { from: number; to: number } {
  const count = starts.length - 1;
  if (count <= 0 || bottom < top) return { from: 0, to: 0 };
  return { from: rowAt(starts, top), to: Math.min(count, rowAt(starts, bottom) + 1) };
}

export type VirtualItem =
  { gap: true; key: string; height: number } | { gap: false; key: string; index: number };

/**
 * What goes into the page: the rows of the range and the rows that must be there wherever
 * they are (the focus, the row being renamed, rows being dragged), with a gap of the right
 * height wherever rows are left out.
 *
 * `total`, while the scrollbar is dragged: the height the list keeps, whatever rows are
 * measured meanwhile. The gap at the end makes up the difference (as far as it can: a gap
 * is never below 0). Chrome lets the thumb fall behind the pointer whenever the page's
 * height changes during the drag, even by a few pixels far below the view.
 */
export function virtualItems(
  starts: Float64Array,
  range: { from: number; to: number },
  kept: Iterable<number>,
  keyOf: (index: number) => string,
  total?: number,
): VirtualItem[] {
  const count = starts.length - 1;
  const indices = new Set<number>();
  for (let i = Math.max(0, range.from); i < Math.min(count, range.to); i++) indices.add(i);
  for (const index of kept) if (index >= 0 && index < count) indices.add(index);
  const sorted = [...indices].sort((a, b) => a - b);
  const items: VirtualItem[] = [];
  let next = 0;
  let gaps = 0;
  for (const index of sorted) {
    if (index > next) {
      items.push({ gap: true, key: `gap:${gaps++}`, height: starts[index]! - starts[next]! });
    }
    items.push({ gap: false, key: keyOf(index), index });
    next = index + 1;
  }
  if (next < count) {
    items.push({ gap: true, key: `gap:${gaps}`, height: starts[count]! - starts[next]! });
  }
  const extra = total === undefined ? 0 : total - (starts[count] ?? 0);
  const last = items.at(-1);
  if (last?.gap) last.height = Math.max(0, last.height + extra);
  else if (extra > 0) items.push({ gap: true, key: `gap:${gaps}`, height: extra });
  return items;
}

/** The last row of an entry's block: the entry and the rows below it of a deeper level. */
export function blockEnd(rows: readonly ViewRow[], index: number): number {
  const row = rows[index];
  if (!row || row.kind === 'list-head') return index;
  let end = index;
  for (let i = index + 1; i < rows.length; i++) {
    const next = rows[i]!;
    if (next.kind === 'list-head' || next.level <= row.level) break;
    end = i;
  }
  return end;
}

/**
 * The last row of a block that is shown: past the rows folded away at its end, but not
 * above `from` (its own row).
 */
export function lastShown(rows: readonly ViewRow[], end: number, from: number): number {
  let index = end;
  while (index > from && rows[index] && isFolded(rows[index]!)) index--;
  return index;
}

/**
 * The entries whose rows go while the dragged ones fold away (an experiment in Labs): the
 * dragged entries and everything shown inside them. A row inside that takes the drop itself
 * (`takes`: a place in the queue) stays, with the rows it hangs on up to the dragged one, so
 * that its indent and tree lines still say whose it is.
 */
export function foldedAway(
  rows: readonly FlatRow[],
  dragged: ReadonlySet<NodeId>,
  takes: (row: EntryRow) => boolean,
): Set<NodeId> {
  const away = new Set<NodeId>();
  /** The rows from the dragged one down to the current one, one per level. */
  let path: EntryRow[] = [];
  for (const row of rows) {
    if (row.kind === 'list-head') {
      path = [];
      continue;
    }
    path = path.filter((above) => above.level < row.level);
    if (path.length === 0 && !dragged.has(row.id)) continue;
    path.push(row);
    away.add(row.id);
    if (takes(row)) for (const { id } of path) away.delete(id);
  }
  return away;
}

/**
 * The rows while the dragged entries are folded away (an experiment in Labs): each dragged
 * entry that goes keeps a row without height (`folded`), as the browser ends the drag on its
 * row; the rows inside it are left out. The others are taken from `without`, the rows made
 * without those that go (`foldedAway`), so that their tree lines and places among the siblings
 * are as if those were gone.
 */
export function foldRows(
  rows: readonly FlatRow[],
  without: readonly FlatRow[],
  dragged: ReadonlySet<NodeId>,
): FlatRow[] {
  if (dragged.size === 0) return [...rows];
  const byKey = new Map(without.map((row) => [row.key, row]));
  const folded: FlatRow[] = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!;
    const stays = byKey.get(row.key);
    if (stays) folded.push(stays);
    else if (row.kind !== 'list-head' && dragged.has(row.id)) {
      folded.push({ ...row, folded: true });
      index = blockEnd(rows, index);
    }
  }
  return folded;
}

/**
 * The rows that move with the rows being dragged: each with its block (the rows below it of
 * a deeper level), so that a dragged entry dims with everything inside it.
 */
export function draggedRows(rows: readonly ViewRow[], dragged: Iterable<number>): Set<number> {
  const indices = new Set<number>();
  for (const index of dragged) {
    if (index < 0 || index >= rows.length || indices.has(index)) continue;
    const end = blockEnd(rows, index);
    for (let i = index; i <= end; i++) indices.add(i);
  }
  return indices;
}

/**
 * Where the copy of the dragged entries goes for a drop place: before the row the place is
 * before; below the whole block of the row the place is after; below the whole block of the
 * row they go into, one level deeper (they land as its last entries). Undefined where the
 * place's row is not in the list.
 */
export function ghostPlace(
  rows: readonly FlatRow[],
  indexOf: ReadonlyMap<string, number>,
  target: DropTarget | undefined,
): { at: number; row: GhostRow } | undefined {
  const index = target === undefined ? undefined : indexOf.get(target.id);
  const row = index === undefined ? undefined : rows[index];
  if (!target || index === undefined || !row || row.kind === 'list-head') return undefined;
  const inside = target.position === 'inside';
  const level = inside ? row.level + 1 : row.level;
  const windowId = inside ? (row.windowId ?? row.id) : level === 1 ? undefined : row.windowId;
  return {
    at: target.position === 'before' ? index : blockEnd(rows, index) + 1,
    row: { kind: 'ghost', key: GHOST_KEY, level, windowId },
  };
}

/** The rows with the copy put in at its place. */
export function withGhost(
  rows: readonly FlatRow[],
  ghost: { at: number; row: GhostRow } | undefined,
): readonly ViewRow[] {
  if (!ghost) return rows;
  return [...rows.slice(0, ghost.at), ghost.row, ...rows.slice(ghost.at)];
}
