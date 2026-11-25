/**
 * The virtual tree (an experiment, Settings → Labs): the tree as one flat list of rows, of
 * which only those near the view are in the page. Everything here is pure: which rows there
 * are, how tall the ones not drawn are taken to be, where each row starts, which rows are
 * drawn and how tall the gaps between them are.
 *
 * Against the problems of the earlier try with estimated heights (the scrollbar ran behind
 * the mouse while it was dragged): every row drawn once keeps its measured height, a row
 * never drawn counts with the height measured for its kind (rows of one kind are nearly all
 * the same height), and these estimates are fixed once measured, so the total height hardly
 * changes while scrolling. What is left is corrected by the browser's scroll anchoring.
 */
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
}

export type FlatRow = ListHeadRow | EntryRow;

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

/**
 * The measured heights: per row as drawn, and per kind from the first row of that kind,
 * which stands for all rows of that kind not drawn yet. A kind's estimate is never changed
 * afterwards, so that the rows not drawn keep their height.
 */
export class RowHeights {
  private readonly measured = new Map<string, number>();
  private readonly perKind = new Map<RowKind, number>();

  /** Notes a measured height; whether anything changed. */
  set(key: string, kind: RowKind, height: number): boolean {
    if (!Number.isFinite(height) || height < 0) return false;
    if (!this.perKind.has(kind) && height > 0) this.perKind.set(kind, height);
    if (this.measured.get(key) === height) return false;
    this.measured.set(key, height);
    return true;
  }

  /** The height of a row: as measured, else as measured for its kind, else the first guess. */
  of(row: FlatRow): number {
    return this.measured.get(row.key) ?? this.perKind.get(row.kind) ?? FIRST_GUESS[row.kind];
  }
}

/** Where each row starts: `starts[i]` is the top of row i, `starts[rows.length]` the total. */
export function rowStarts(rows: readonly FlatRow[], heights: RowHeights): Float64Array {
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
 */
export function virtualItems(
  starts: Float64Array,
  range: { from: number; to: number },
  kept: Iterable<number>,
  keyOf: (index: number) => string,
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
  return items;
}

/** The last row of an entry's block: the entry and the rows below it of a deeper level. */
export function blockEnd(rows: readonly FlatRow[], index: number): number {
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
