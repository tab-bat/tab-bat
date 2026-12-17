/**
 * The tree view's selection, keyboard focus and entries on the move (dragged, or moved with
 * Ctrl+X until a click places them), apart from the client that composes it; the rules are
 * pure functions next to it.
 */
import { SvelteSet } from 'svelte/reactivity';
import { closedToWindows } from '@/lib/tree/archive-drop';
import { topLevelOf } from '@/lib/tree/lists';
import { canMove, windowOf, type DropPosition } from '@/lib/tree/rules';
import { eachSelected, inOrder, outermost, rangeBetween, tabStopRow } from '@/lib/tree/selection';
import type { NodeId, TreeNode } from '@/lib/tree/types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** The other tabs in the same split view of Chrome as a tab (open ones in its window). */
export function splitPartners(nodes: Nodes, id: NodeId): NodeId[] {
  const node = nodes.get(id);
  if (node?.type !== 'tab' || node.splitViewId === undefined || node.chromeTabId === null) {
    return [];
  }
  const window = windowOf(nodes, id)?.id;
  return [...nodes.values()].flatMap((other) =>
    other.type === 'tab' &&
    other.id !== id &&
    other.splitViewId === node.splitViewId &&
    windowOf(nodes, other.id)?.id === window
      ? [other.id]
      : [],
  );
}

/**
 * Where entries on the move go from the keyboard (Enter, Ctrl+V): after the focused row,
 * else into it, else after its top-level entry; nothing when the focus is one of them, nor
 * next to or into a row of the archive for windows (`TreeClient.finishMoving`).
 */
export function moveTargetAtFocus(
  nodes: Nodes,
  moveIds: readonly NodeId[],
  focus: NodeId | undefined,
): { id: NodeId; position: DropPosition } | undefined {
  const first = moveIds[0];
  if (focus === undefined || first === undefined || moveIds.includes(focus)) return undefined;
  if (closedToWindows(nodes, moveIds, focus)) return undefined;
  for (const [id, position] of [
    [focus, 'after'],
    [focus, 'inside'],
    [topLevelOf(nodes, focus)?.id, 'after'],
  ] as const) {
    if (id !== undefined && canMove(nodes, first, id, position)) return { id, position };
  }
  return undefined;
}

/** What the selection reads of the view: its tree, and its rows from top to bottom. */
export interface SelectionView {
  readonly nodes: Nodes;
  readonly order: NodeId[];
}

export class TreeSelection {
  /** Selected nodes; the anchor is where a range selection (Shift) starts. */
  readonly selected = new SvelteSet<NodeId>();
  anchorId = $state<NodeId | undefined>();
  /** The current row for the keyboard, and whether to show it (only after keyboard use). */
  focusId = $state<NodeId | undefined>();
  showFocus = $state(false);
  /** The one row Tab reaches, so that the tree can be entered from the toolbar. */
  readonly tabStopId = $derived.by(() => tabStopRow(this.view.order, this.focusId, this.selected));
  /** The nodes being dragged, and where they would land if dropped now. */
  dragIds = $state<NodeId[]>([]);
  /** Whether Shift or Ctrl was held when the drag started: a section heading moves alone. */
  dragAlone = false;
  dropTarget = $state<{ id: NodeId; position: DropPosition } | undefined>();
  /** The entries being moved with Ctrl+X, until a click places them. */
  moveIds = $state<NodeId[]>([]);

  constructor(private readonly view: SelectionView) {}

  /**
   * Selects a row like a file manager: alone, added or removed (`toggle`, Ctrl), or the
   * range from the anchor (`range`, Shift; with Ctrl added to the selection).
   */
  select(id: NodeId, { toggle = false, range = false } = {}): void {
    if (range && this.anchorId !== undefined) {
      if (!toggle) this.selected.clear();
      for (const rowId of rangeBetween(this.view.order, this.anchorId, id)) {
        this.selected.add(rowId);
      }
    } else if (toggle) {
      if (this.selected.has(id)) this.selected.delete(id);
      else this.selected.add(id);
      this.anchorId = id;
    } else {
      this.selected.clear();
      this.selected.add(id);
      this.anchorId = id;
    }
    this.focusId = id;
  }

  /** Replaces (or with `add`, extends) the selection, for example from the lasso. */
  selectAll(ids: Iterable<NodeId>, { add = false } = {}): void {
    if (!add) this.selected.clear();
    for (const id of ids) this.selected.add(id);
  }

  clear(): void {
    this.selected.clear();
    this.anchorId = undefined;
  }

  /**
   * What an action on a row applies to: the whole selection (in view order, without nodes
   * inside other selected nodes) if the row is part of it, otherwise only the row. A tab in
   * a split view goes with its partner.
   */
  targetsFor(id: NodeId): NodeId[] {
    const { nodes, order } = this.view;
    const ids =
      !this.selected.has(id) || this.selected.size === 1
        ? [id]
        : outermost(nodes, inOrder(order, this.selected));
    const partners = ids.flatMap((one) => splitPartners(nodes, one));
    return partners.length === 0 ? ids : outermost(nodes, inOrder(order, [...ids, ...partners]));
  }

  /**
   * Like `targetsFor`, but for actions on each entry itself (open, close, delete): selected
   * tabs below a selected tab count, too (see `eachSelected`).
   */
  selectedFor(id: NodeId): NodeId[] {
    if (!this.selected.has(id) || this.selected.size === 1) return [id];
    return eachSelected(this.view.nodes, inOrder(this.view.order, this.selected));
  }

  /** Starts moving entries: they look as if dragged, and a click places them. */
  startMoving(ids: NodeId[]): void {
    this.moveIds = ids;
    this.dragIds = ids;
    this.dragAlone = false;
  }

  /** Ends moving without placing anything; false if nothing was moving. */
  stopMoving(): boolean {
    if (this.moveIds.length === 0) return false;
    this.moveIds = [];
    this.dragIds = [];
    this.dropTarget = undefined;
    return true;
  }

  /** Where the moving entries go: at the mark, or next to the focus (Enter, Ctrl+V). */
  moveTarget(where: 'mark' | 'focus'): { id: NodeId; position: DropPosition } | undefined {
    return where === 'mark'
      ? this.dropTarget
      : moveTargetAtFocus(this.view.nodes, this.moveIds, this.focusId);
  }

  /**
   * A node was deleted (also on another device): it leaves the selection, the anchor, the
   * focus, the entries dragged or on the move and the drop mark. When nothing is left on the
   * move, the move is over.
   */
  forget(id: NodeId): void {
    this.selected.delete(id);
    if (this.anchorId === id) this.anchorId = undefined;
    if (this.focusId === id) this.focusId = undefined;
    if (this.dragIds.includes(id)) this.dragIds = this.dragIds.filter((other) => other !== id);
    if (this.moveIds.includes(id)) {
      this.moveIds = this.moveIds.filter((other) => other !== id);
      if (this.moveIds.length === 0) {
        this.dragIds = [];
        this.dropTarget = undefined;
      }
    }
    if (this.dropTarget?.id === id) this.dropTarget = undefined;
  }
}
