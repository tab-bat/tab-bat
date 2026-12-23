/**
 * Helps for dragging in the tree: "after A" and "before B" as one place in the gap, a place
 * that holds a few pixels past a border, the level at the end of a block by the pointer's
 * horizontal place, the block the entries land in, the words of the label at the pointer, the
 * scrolling at the edge and the wait before a collapsed entry opens. Moving without dragging
 * (Ctrl+X) takes the place from `dropTargetFor` alone.
 */
import { closedToWindows } from './archive-drop';
import { autoWindowLabel, tabsOf, type WindowLabelMode } from './labels';
import { dropTargetFor, type DropTarget } from './drop-target';
import { canMove, type DropPosition } from './rules';
import { ROOT_ID, type NodeId, type TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** About 4 px: the place changes only this far past a border. */
export const STEADY_PX = 4;

/** Where the pointer is over a row, and the rows next to it in the view. */
export interface PointerOverRow {
  rowId: NodeId;
  /** How far down the row, 0 (top) to 1 (bottom). */
  ratio: number;
  /** The row's height in pixels. */
  height: number;
  /** How far right of the row's left edge, in levels (one indent is 1). */
  dx: number;
  /** One indent in pixels. */
  indent: number;
  /** The entry shown directly above and below this row, if any (no list head). */
  above?: NodeId;
  below?: NodeId;
}

const same = (a: DropTarget | undefined, b: DropTarget | undefined) =>
  a?.id === b?.id && a?.position === b?.position;

/** The level of an entry: 1 on the top level. */
export function depthOf(nodes: Nodes, id: NodeId): number {
  let depth = 0;
  for (let node = nodes.get(id); node && node.parentId !== null && depth <= nodes.size; depth++) {
    node = nodes.get(node.parentId);
  }
  return depth;
}

/** Whether a whole section is dragged: its mark shows where it lands, no helps apply. */
function wholeSection(nodes: Nodes, dragged: readonly NodeId[], alone: boolean): boolean {
  const first = dragged[0] === undefined ? undefined : nodes.get(dragged[0]);
  return first?.type === 'separator' && first.parentId === ROOT_ID && !alone;
}

/**
 * Whether an entry is dragged or inside a dragged one: its row is dimmed and moves along, so
 * no place is next to it (only the first dragged entry is checked by `canMove`).
 */
export function inDragged(nodes: Nodes, dragged: readonly NodeId[], id: NodeId): boolean {
  if (dragged.includes(id)) return true;
  let node = nodes.get(id);
  for (let steps = 0; node && node.parentId !== null && steps <= nodes.size; steps++) {
    if (dragged.includes(node.parentId)) return true;
    node = nodes.get(node.parentId);
  }
  return false;
}

/** Whether `upper` is the sibling right before `lower`. */
function siblingBefore(nodes: Nodes, upper: NodeId, lower: NodeId): boolean {
  const a = nodes.get(upper);
  const b = nodes.get(lower);
  if (!a || !b || a.parentId === null || a.parentId !== b.parentId) return false;
  const siblings = nodes.get(a.parentId)?.children ?? [];
  const index = siblings.indexOf(lower);
  return index > 0 && siblings[index - 1] === upper;
}

/**
 * How many levels up the pointer's horizontal place asks for at the end of a block: none
 * while it is right of the row's icon (one indent from the row's left edge), one more for
 * each indent further left.
 */
export function levelsUp(dx: number): number {
  return dx >= 1 ? 0 : Math.ceil(1 - dx);
}

/**
 * The place in the gap below the last row of one or more blocks (`endId`, with `belowId` the
 * row after it): after that row, or after one of the entries whose block ends there, picked
 * by the pointer's horizontal place. Undefined where no block ends there, or where none of
 * them may take the dragged entries after it.
 */
export function levelAtEnd(
  nodes: Nodes,
  dragged: readonly NodeId[],
  endId: NodeId,
  belowId: NodeId | undefined,
  dx: number,
  { alone = false }: { alone?: boolean } = {},
): DropTarget | undefined {
  const draggedId = dragged[0];
  if (draggedId === undefined || !nodes.has(endId)) return undefined;
  const own = depthOf(nodes, endId);
  const floor = belowId !== undefined && nodes.has(belowId) ? depthOf(nodes, belowId) : 1;
  if (floor > own) return undefined;
  const want = own - levelsUp(dx);
  let best: { id: NodeId; depth: number } | undefined;
  let node = nodes.get(endId);
  for (let depth = own; node && depth >= floor && node.parentId !== null; depth--) {
    if (
      !inDragged(nodes, dragged, node.id) &&
      canMove(nodes, draggedId, node.id, 'after', { alone })
    ) {
      // The nearest level to the one asked for; of two as near, the deeper one.
      if (!best || Math.abs(depth - want) < Math.abs(best.depth - want)) {
        best = { id: node.id, depth };
      }
    }
    node = nodes.get(node.parentId);
  }
  return best && { id: best.id, position: 'after' };
}

/**
 * The place for the pointer, without holding the previous one: "before" a row is "after" its
 * sibling above, in the gap between them, and at the end of a block the pointer's horizontal
 * place picks the level.
 */
function placeNow(
  nodes: Nodes,
  dragged: readonly NodeId[],
  at: PointerOverRow,
  alone: boolean,
): DropTarget | undefined {
  const base = dropTargetFor(nodes, dragged, at.rowId, at.ratio, { alone });
  if (!base || base.id !== at.rowId || wholeSection(nodes, dragged, alone)) return base;
  if (base.position === 'after') {
    return levelAtEnd(nodes, dragged, at.rowId, at.below, at.dx, { alone }) ?? base;
  }
  if (base.position !== 'before' || at.above === undefined) return base;
  // The gap below the row above: where blocks end there, the level by the pointer, as from
  // the row above (whose left edge is further right by its deeper level).
  const dx = at.dx + depthOf(nodes, at.rowId) - depthOf(nodes, at.above);
  const end = levelAtEnd(nodes, dragged, at.above, at.rowId, dx, { alone });
  if (end) return end;
  const draggedId = dragged[0]!;
  return siblingBefore(nodes, at.above, at.rowId) &&
    !inDragged(nodes, dragged, at.above) &&
    canMove(nodes, draggedId, at.above, 'after', { alone })
    ? { id: at.above, position: 'after' }
    : base;
}

/**
 * Whether the previous place is still near the pointer: within `STEADY_PX` up or down (on
 * the row above or below when that is past this row's edge), or left or right.
 */
function stillNear(
  nodes: Nodes,
  dragged: readonly NodeId[],
  at: PointerOverRow,
  alone: boolean,
  previous: DropTarget,
): boolean {
  const height = Math.max(1, at.height);
  const dy = STEADY_PX / height;
  const dxs = STEADY_PX / Math.max(1, at.indent);
  const probes: PointerOverRow[] = [
    { ...at, dx: at.dx - dxs },
    { ...at, dx: at.dx + dxs },
  ];
  for (const ratio of [at.ratio - dy, at.ratio + dy]) {
    if (ratio >= 0 && ratio <= 1) probes.push({ ...at, ratio });
    else if (ratio < 0 && at.above !== undefined) {
      probes.push({
        ...at,
        rowId: at.above,
        ratio: Math.max(0, 1 + ratio),
        dx: at.dx + depthOf(nodes, at.rowId) - depthOf(nodes, at.above),
        above: undefined,
        below: at.rowId,
      });
    } else if (ratio > 1 && at.below !== undefined) {
      probes.push({
        ...at,
        rowId: at.below,
        ratio: Math.min(1, ratio - 1),
        dx: at.dx + depthOf(nodes, at.rowId) - depthOf(nodes, at.below),
        above: at.rowId,
        below: undefined,
      });
    }
  }
  return probes.some((probe) => same(placeNow(nodes, dragged, probe, alone), previous));
}

/**
 * Where dragged entries would land for the pointer over a row. The previous place holds until
 * the pointer is `STEADY_PX` past the border where the place changes.
 */
export function dropPlace(
  nodes: Nodes,
  dragged: readonly NodeId[],
  at: PointerOverRow,
  { alone = false, previous }: { alone?: boolean; previous?: DropTarget } = {},
): DropTarget | undefined {
  const now = placeNow(nodes, dragged, at, alone);
  if (previous === undefined || same(now, previous)) return now;
  return stillNear(nodes, dragged, at, alone, previous) ? previous : now;
}

/** Which places a row has for the dragged entries: before it, into it, after it. */
export interface RowPlaces {
  before: boolean;
  inside: boolean;
  after: boolean;
}

const NONE: RowPlaces = { before: false, inside: false, after: false };

/** The places a row offers to the dragged entries (the first one decides, as for a drop). */
export function rowPlaces(
  nodes: Nodes,
  dragged: readonly NodeId[],
  rowId: NodeId,
  { alone = false }: { alone?: boolean } = {},
): RowPlaces {
  const draggedId = dragged[0];
  if (draggedId === undefined || dragged.includes(rowId) || !nodes.has(rowId)) return NONE;
  if (closedToWindows(nodes, dragged, rowId)) return NONE;
  const allowed = (position: DropPosition) => canMove(nodes, draggedId, rowId, position, { alone });
  return { before: allowed('before'), inside: allowed('inside'), after: allowed('after') };
}

/** Whether the dragged entries may land at a row at all: else it is greyed out. */
export function takesDrop(
  nodes: Nodes,
  dragged: readonly NodeId[],
  rowId: NodeId,
  options: { alone?: boolean } = {},
): boolean {
  const places = rowPlaces(nodes, dragged, rowId, options);
  return places.before || places.inside || places.after;
}

/**
 * The block the entries would land in, shown while dragging (setting "Landing block"): for "into" the
 * entry itself (with everything inside it), else the window or entry that holds the place.
 * Undefined on the top level, where the whole list holds it.
 */
export function targetBlock(nodes: Nodes, target: DropTarget | undefined): NodeId | undefined {
  if (!target || !nodes.has(target.id)) return undefined;
  if (target.position === 'inside') return target.id;
  const parentId = nodes.get(target.id)!.parentId;
  const parent = parentId === null ? undefined : nodes.get(parentId);
  return parent && parent.type !== 'root' ? parent.id : undefined;
}

/** How long the pointer stays on a new target block before it is shown. */
export const BLOCK_SETTLE_MS = 150;

/**
 * What the small image at the pointer says while dragging: the one entry by
 * its name, or how many: tabs, windows, or entries of mixed kinds.
 */
export type ChipWords =
  { kind: 'one'; id: NodeId } | { kind: 'tabs' | 'windows' | 'entries'; count: number };

export function chipWords(nodes: Nodes, dragged: readonly NodeId[]): ChipWords | undefined {
  const present = dragged.filter((id) => nodes.has(id));
  if (present.length === 0) return undefined;
  if (present.length === 1) return { kind: 'one', id: present[0]! };
  const types = new Set(present.map((id) => nodes.get(id)!.type));
  const kind =
    types.size > 1
      ? 'entries'
      : types.has('tab')
        ? 'tabs'
        : types.has('window')
          ? 'windows'
          : 'entries';
  return { kind, count: present.length };
}

/** What the label at the pointer says: into, before or after an entry, or last in one. */
export interface DropWords {
  kind: 'into' | 'before' | 'after' | 'last';
  id: NodeId;
}

/** The words for a place: after the last entry inside another is "below it, last". */
export function dropWords(nodes: Nodes, target: DropTarget): DropWords {
  if (target.position === 'inside') return { kind: 'into', id: target.id };
  if (target.position === 'before') return { kind: 'before', id: target.id };
  const node = nodes.get(target.id);
  const parent = node?.parentId == null ? undefined : nodes.get(node.parentId);
  if (parent && parent.type !== 'root' && parent.children.at(-1) === target.id) {
    return { kind: 'last', id: parent.id };
  }
  return { kind: 'after', id: target.id };
}

/**
 * The box and "+" that the system's cursor shows for moving and copying, from its tip: about
 * 20 px right and 33 px down on Windows. The label stays out of it.
 */
export const CURSOR_BOX = { width: 22, height: 34 };
/** How far right of the pointer the label starts: right of the cursor's box. */
export const LABEL_RIGHT_PX = 28;
/** How far below the pointer the label is: below the dragged row's image. */
const LABEL_BELOW_PX = 30;
/** How far above the pointer it is where there is no room below. */
const LABEL_ABOVE_PX = 12;
/** The least room between the label and the edge of the view. */
const LABEL_EDGE_PX = 4;

/**
 * Where the label at the pointer goes, in the view's pixels: right of and below the pointer,
 * above it near the bottom, and always inside the view. Near the right edge it moves left;
 * where it then reaches into the column of the cursor's box, it moves below that box (or
 * above the pointer near the bottom), so that the cursor never covers it.
 */
export function labelPlace(
  point: { x: number; y: number },
  label: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number } {
  const left = Math.max(
    LABEL_EDGE_PX,
    Math.min(point.x + LABEL_RIGHT_PX, view.width - label.width - LABEL_EDGE_PX),
  );
  const besideBox = left >= point.x + CURSOR_BOX.width || left + label.width <= point.x;
  const below = point.y + (besideBox ? LABEL_BELOW_PX : CURSOR_BOX.height + 2);
  const top =
    below + label.height > view.height - LABEL_EDGE_PX
      ? point.y - label.height - LABEL_ABOVE_PX
      : below;
  return { left, top: Math.max(LABEL_EDGE_PX, top) };
}

/** The longest name the label shows; longer ones end in "…". */
export const LABEL_NAME_MAX = 48;

/** A text cut to a length, ending in "…" where it was longer. */
export function shortened(text: string, max = LABEL_NAME_MAX): string {
  const chars = [...text];
  return chars.length <= max
    ? text
    : `${chars
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`;
}

/**
 * The name of an entry as its row shows it, on one line: a window's name or its automatic
 * label, a tab's title (or address), the first line of a note, a heading's text, a group's
 * name. Empty where the row has none (the caller names the kind instead).
 */
export function entryName(nodes: Nodes, id: NodeId, mode: WindowLabelMode = 'domains'): string {
  const node = nodes.get(id);
  const line = (text: string | undefined) => (text ?? '').split('\n')[0]!.trim();
  switch (node?.type) {
    case 'window': {
      if (node.name) return line(node.name);
      const tabs = tabsOf(nodes, id);
      const note = node.children.map((child) => nodes.get(child)).find((n) => n?.type === 'note');
      if (tabs.length === 0 && note?.type === 'note') return line(note.text);
      return line(autoWindowLabel(tabs, mode === 'favicons' ? 'domains' : mode));
    }
    case 'tab':
      return line(node.title || node.url);
    case 'note':
      return line(node.text);
    case 'separator':
      return line(node.text);
    case 'group':
      return line(node.title);
    default:
      return '';
  }
}

/** The edge of the view, in pixels, where the tree scrolls while dragging. */
export const EDGE_ZONE_PX = 48;
/** The most it scrolls per frame there (about 840 px a second at 60 frames). */
export const EDGE_STEP_PX = 14;

/**
 * How far to scroll in one frame for the pointer at `y` while dragging, between the top and
 * the bottom of the visible part of the list: up (negative) or down near an edge, faster
 * the nearer it is (at least 2 px, so it never stalls), none elsewhere.
 */
export function edgeScrollStep(
  y: number,
  top: number,
  bottom: number,
  { zone = EDGE_ZONE_PX, step = EDGE_STEP_PX }: { zone?: number; step?: number } = {},
): number {
  if (bottom - top < zone * 2) zone = Math.max(1, (bottom - top) / 4);
  const speed = (depth: number) => Math.max(2, Math.round(step * Math.min(1, depth / zone)));
  if (y < top + zone) return -speed(top + zone - y);
  if (y > bottom - zone) return speed(y - (bottom - zone));
  return 0;
}

/** How long the pointer rests on a collapsed entry while dragging before it opens. */
export const OPEN_ON_REST_MS = 700;

/** Whether resting on an entry while dragging opens it: collapsed, with something inside. */
export function opensOnRest(node: TreeNode | undefined, shownOpen: boolean): boolean {
  return node !== undefined && node.type !== 'root' && node.children.length > 0 && !shownOpen;
}
