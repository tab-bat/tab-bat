import { canMove, windowOf } from '@/lib/tree/rules';
import { edgeRow, eachSelected, inOrder, outermost } from '@/lib/tree/selection';
import { nextSelectAll, selectAllSteps, type SelectAllStart } from '@/lib/tree/select-all';
import { isMac } from '@/lib/platform';
import { composing } from '@/lib/ui/composing';
import { onControl } from '@/lib/ui/controls';
import { topLevelOf } from '@/lib/tree/lists';
import { isArchivedWindow, MAIN_LIST, ROOT_ID, type ListId, type NodeId } from '@/lib/tree/types';
import { closesKept } from '@/lib/tree/tree-actions';
import type { SelectedBy, TreeClient } from './tree-client.svelte';

/** What the key handler needs from the page around the tree. */
export interface KeyboardContext {
  openHelp(): void;
  focusSearch(): void;
}

/** The element a key or a paste went to (only `closest` is asked); null for none. */
type KeyTarget = Pick<Element, 'closest'> | null;

/** What is open over the tree right now, each with keys of its own. */
export interface KeyOwners {
  quickListOpen: boolean;
  /** A dialog (`dialog[open]`). */
  dialogOpen: boolean;
  contextMenuOpen: boolean;
  /** Entries are on the move (Ctrl+X): Esc ends that, also from a button. */
  moving: boolean;
}

/** Where typing goes: these keep every key, Ctrl+V included. */
const TEXT_FIELDS = 'input, textarea';
/** The head of a list or of the archive: Ctrl+A there selects what is under it. */
const HEADS = '[data-list-head], [data-archive-head]';
/** The keys that go on from a list's head as from a row (Home and End: the first, last stop). */
const HEAD_KEYS: ReadonlySet<string> = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
]);
/** Of those, the ones that do not stretch a selection from a head with Shift. */
const HEAD_EDGES: ReadonlySet<string> = new Set(['Home', 'End']);

/**
 * Whether a key belongs to its target or to what is open over the tree, not to the tree:
 * typing in a text field, a dialog, the context menu.
 */
export function ownsKey(target: KeyTarget, owners: KeyOwners): boolean {
  return Boolean(target?.closest(TEXT_FIELDS)) || owners.dialogOpen || owners.contextMenuOpen;
}

/**
 * Where a key press goes: nowhere while the quick list or a dialog is open (each handles
 * its own keys: the help searches itself on Ctrl+F; nothing acts on the tree behind a
 * dialog) or while an input method composes a word (the key is the input method's);
 * Ctrl+F to the search from anywhere else; undo and redo unless the target owns the key
 * (`ownsKey`); the tree's own shortcuts only when no control has the focus either.
 */
export function routeKey(
  event: Pick<
    KeyboardEvent,
    'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'isComposing' | 'keyCode'
  > &
    Partial<Pick<KeyboardEvent, 'altKey'>>,
  target: KeyTarget,
  owners: KeyOwners,
): 'none' | 'search' | 'undo' | 'redo' | 'tree' {
  if (owners.quickListOpen || owners.dialogOpen || composing(event)) return 'none';
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (ctrl && key === 'f') return 'search';
  if (ownsKey(target, owners)) return 'none';
  if (ctrl && (key === 'y' || (event.shiftKey && key === 'z'))) return 'redo';
  if (ctrl && key === 'z') return 'undo';
  if (ctrl && key === 'a' && target?.closest(HEADS)) return 'tree';
  // A button does nothing with Esc; Enter stays its own (it presses the button).
  if (owners.moving && event.key === 'Escape') return 'tree';
  // On a list's head the arrow keys, Home and End go on to the rows and the other heads, as
  // from a row.
  // Shift+Home/End there would stretch the selection to the far end of the tree: not from a head.
  if (
    !ctrl &&
    !event.altKey &&
    HEAD_KEYS.has(event.key) &&
    !(event.shiftKey && HEAD_EDGES.has(event.key)) &&
    target?.closest('[data-list-head]')
  ) {
    return 'tree';
  }
  // Enter on "⋯" opens the menu, not the row that had the focus before; Tab leaves the tree.
  if (onControl(target)) return 'none';
  return 'tree';
}

/** Whether Ctrl+V belongs to its target or a dialog rather than to the list. */
export function ownsPaste(target: KeyTarget, dialogOpen: boolean): boolean {
  return Boolean(target?.closest(TEXT_FIELDS)) || dialogOpen;
}

/** The list whose head a key or a paste went to; undefined elsewhere. */
export function listHeadAt(target: KeyTarget): ListId | undefined {
  // The head carries the list's own id (see ListHead.svelte).
  const id = target?.closest('[data-list-head]')?.getAttribute('data-list-head');
  return id ? (id as ListId) : undefined;
}

/** Whether a key or a paste went to the archive's heading. */
export function onArchiveHead(target: KeyTarget): boolean {
  return Boolean(target?.closest('[data-archive-head]'));
}

/** A place the arrow keys stop at: a row, or the head of a list. */
export type Stop = { row: NodeId } | { head: ListId };

/**
 * The rows and the lists' heads in the order the tree shows them: each head (`heads`, in
 * the order of the lists) right before the first row of its list, the heads of empty or
 * folded lists among them; rows of no list's part (`listOfRow` undefined: the archive, shown
 * below all lists) after the last head.
 */
export function treeStops(
  order: readonly NodeId[],
  heads: readonly ListId[],
  listOfRow: (id: NodeId) => ListId | undefined,
): Stop[] {
  const stops: Stop[] = [];
  let next = 0;
  const headsUpTo = (end: number) => {
    for (; next < end; next++) stops.push({ head: heads[next]! });
  };
  for (const id of order) {
    const list = listOfRow(id);
    if (list === undefined) headsUpTo(heads.length);
    else {
      const at = heads.indexOf(list, next);
      if (at !== -1) headsUpTo(at + 1);
    }
    stops.push({ row: id });
  }
  headsUpTo(heads.length);
  return stops;
}

/**
 * The stop one step (`direction`) from `from`, kept within the first and last; undefined if
 * `from` is not among the stops (or there are none).
 */
export function stepStop(stops: readonly Stop[], from: Stop, direction: 1 | -1): Stop | undefined {
  const index = stops.findIndex((stop) =>
    'head' in stop
      ? 'head' in from && stop.head === from.head
      : 'row' in from && stop.row === from.row,
  );
  if (index === -1) return undefined;
  return stops[Math.max(0, Math.min(stops.length - 1, index + direction))];
}

/** The lists' heads the arrow keys stop at, with the rows: none while the tree shows none. */
function stopsOf(client: TreeClient): Stop[] | undefined {
  if (!client.showListHeads) return undefined;
  return treeStops(
    client.order,
    client.shownLists.map((list) => list.id),
    (id) => {
      const top = topLevelOf(client.nodes, id);
      return !top || isArchivedWindow(top) ? undefined : (top.listId ?? MAIN_LIST);
    },
  );
}

/**
 * Handles a key press for the tree (see the shortcut list in lib/shortcuts.ts). Returns
 * true if the key was used, so that the caller can stop the browser's default action.
 */
export function handleTreeKey(
  client: TreeClient,
  event: KeyboardEvent,
  context: KeyboardContext,
): boolean {
  const ctrl = event.ctrlKey || event.metaKey;
  const shift = event.shiftKey;
  const order = client.order;
  const focus =
    client.focusId !== undefined && order.includes(client.focusId) ? client.focusId : undefined;
  const node = focus === undefined ? undefined : client.nodes.get(focus);
  /** A separator on the top level heads a section, which collapses like a branch. */
  const section =
    node?.type === 'separator' &&
    node.parentId === ROOT_ID &&
    client.sectionWindows(node.id).length > 0
      ? node
      : undefined;

  /** The rows an action applies to: the selection if the focus is part of it. */
  const targets = (): NodeId[] => {
    if (focus !== undefined) return client.targetsFor(focus);
    return outermost(client.nodes, inOrder(order, client.selection));
  };

  /** For actions on each entry itself (open, close, delete): also selected sub-tabs. */
  const each = (): NodeId[] => {
    if (focus !== undefined) return client.selectedFor(focus);
    return eachSelected(client.nodes, inOrder(order, client.selection));
  };

  /**
   * Moves the focus; with Shift the selection grows, with Ctrl it stays as it is (`keep`:
   * ⌘↑/⌘↓ on a Mac hold ⌘ and still take the selection along).
   */
  const goTo = (id: NodeId | undefined, keep = ctrl, by: SelectedBy = 'user') => {
    if (id === undefined) return;
    if (shift) {
      if (client.anchorId === undefined) client.anchorId = focus ?? id;
      client.select(id, { range: true, by });
    } else if (!keep) {
      client.select(id, { by });
    } else {
      client.choseFocus(id);
    }
    client.focusRow(id);
  };

  const step = (delta: number) => {
    if (focus === undefined) return delta > 0 ? order[0] : order.at(-1);
    const index = order.indexOf(focus) + delta;
    return order[Math.max(0, Math.min(order.length - 1, index))];
  };

  /**
   * The nearest row before or after the focus with the same parent, outside the targets. None in
   * the archive, which is sorted by time, and none over its border.
   */
  const sibling = (ids: NodeId[], direction: -1 | 1) => {
    const first = client.nodes.get(ids[0]!);
    if (isArchivedWindow(first)) return undefined;
    const parentId = first?.parentId;
    const from = order.indexOf(direction < 0 ? ids[0]! : ids.at(-1)!);
    for (let i = from + direction; i >= 0 && i < order.length; i += direction) {
      const id = order[i]!;
      const other = client.nodes.get(id);
      if (ids.includes(id) || other?.parentId !== parentId) continue;
      return isArchivedWindow(other) ? undefined : id;
    }
    return undefined;
  };

  // Moving without dragging: Esc stops, Enter puts the entries next to the focus.
  if (client.moveIds.length > 0) {
    if (event.key === 'Escape') {
      client.cancelMoving();
      return true;
    }
    if (event.key === 'Enter') {
      client.finishMoving('focus');
      return true;
    }
  }

  /** Goes to a stop of the arrow keys: a row as `goTo` does, or a list's head. */
  const goToStop = (stop: Stop) => {
    if ('head' in stop) client.focusListHead(stop.head);
    else goTo(stop.row);
  };
  /** The stop one step from `from`, with the lists' heads; undefined while none are shown. */
  const stepFrom = (from: Stop, direction: 1 | -1) => {
    const stops = stopsOf(client);
    return stops && stepStop(stops, from, direction);
  };

  // On a list's head the arrow keys go on from there, as from a row; ← and → fold and unfold.
  const target = event.target as Partial<Pick<Element, 'closest'>> | null;
  const head = typeof target?.closest === 'function' ? listHeadAt(target as Element) : undefined;
  if (head !== undefined && !ctrl && !event.altKey) {
    const folded = client.collapsedLists.includes(head) && !client.filter;
    const onward = (direction: 1 | -1) => {
      const next = stepFrom({ head }, direction);
      if (next) goToStop(next);
      return true;
    };
    switch (event.key) {
      case 'ArrowDown':
        return onward(1);
      case 'ArrowUp':
        return onward(-1);
      case 'ArrowLeft':
        if (!folded && !client.filter) client.toggleList(head);
        return true;
      case 'ArrowRight':
        if (folded) client.toggleList(head);
        else onward(1);
        return true;
      case 'Home':
      case 'End': {
        // To the first or the last stop of the tree: from a head no part is "the current one".
        const stops = stopsOf(client);
        const edge = event.key === 'Home' ? stops?.[0] : stops?.at(-1);
        if (edge) goToStop(edge);
        return true;
      }
    }
  }

  if (ctrl && !shift && !event.altKey && event.key.toLowerCase() === 'x') {
    client.startMoving(targets());
    return true;
  }

  // Alt+Page Up/Down, or Ctrl+Alt+arrows (⌥⌘↑ on a Mac, where Page keys are rare).
  const jump =
    (event.altKey && (event.key === 'PageUp' || event.key === 'PageDown')) ||
    (event.altKey && ctrl && (event.key === 'ArrowUp' || event.key === 'ArrowDown'));
  if (jump) {
    client.jumpToOpenWindow(event.key === 'PageDown' || event.key === 'ArrowDown' ? 1 : -1);
    return true;
  }
  // On a Mac ⌘↑ and ⌘↓ go to the first and last row, as Home and End do elsewhere.
  if (
    isMac &&
    event.metaKey &&
    !event.altKey &&
    (event.key === 'ArrowUp' || event.key === 'ArrowDown')
  ) {
    goTo(event.key === 'ArrowUp' ? order[0] : order.at(-1), false);
    return true;
  }
  // Within the window of the row: Alt+Home to the window row, Alt+End to its last
  // tab, as Alt+Page Up/Down goes between windows; on a Mac ⌥⌘← and ⌥⌘→, as ⌥⌘↑/↓.
  const windowJump =
    event.altKey &&
    !shift &&
    (isMac
      ? event.metaKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      : !ctrl && (event.key === 'Home' || event.key === 'End'));
  if (windowJump) {
    client.jumpInWindow(event.key === 'Home' || event.key === 'ArrowLeft' ? 'window' : 'last');
    return true;
  }
  // With Shift as well, the entries move there: to the start or end of their level.
  const edgeMove =
    event.altKey &&
    shift &&
    (isMac
      ? event.metaKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      : !ctrl && (event.key === 'Home' || event.key === 'End'));
  if (edgeMove) {
    const ids = targets();
    if (ids.length === 0) return false;
    client.moveToEdge(ids, event.key === 'Home' || event.key === 'ArrowLeft' ? 'start' : 'end');
    return true;
  }
  if (ctrl && shift && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    client.collapseAll('windows', event.key === 'ArrowLeft');
    return true;
  }

  switch (event.key) {
    case 'ArrowDown':
    case 'ArrowUp': {
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      if (event.altKey) {
        // Move the rows up or down among their siblings.
        const ids = targets();
        if (ids.length === 0) return true;
        const heading = node?.type === 'separator' && node.parentId === ROOT_ID;
        if (heading && shift) {
          // Alt+Shift: only the heading moves; the section's border shifts by one row.
          const neighbour = sibling([node.id], direction);
          if (neighbour !== undefined) {
            client.moveMany([node.id], neighbour, direction < 0 ? 'before' : 'after', {
              alone: true,
            });
          }
          return true;
        }
        if (section || heading) {
          // A section moves as a whole, past the neighbouring section.
          const top = client.nodes.get(ROOT_ID)?.children ?? [];
          const separators = top.filter((id) => client.nodes.get(id)?.type === 'separator');
          const other = separators[separators.indexOf(node!.id) + direction];
          if (other !== undefined)
            client.moveMany([node!.id], other, direction < 0 ? 'before' : 'after');
          return true;
        }
        // Windows of the archive in the selection stay there.
        const moving = ids.filter((id) => !isArchivedWindow(client.nodes.get(id)));
        if (moving.length === 0) return true;
        const neighbour = sibling(moving, direction);
        if (neighbour !== undefined) {
          client.moveMany(moving, neighbour, direction < 0 ? 'before' : 'after');
        }
        return true;
      }
      // The lists' heads are stops too, except while Shift stretches the selection.
      const next = focus !== undefined && !shift ? stepFrom({ row: focus }, direction) : undefined;
      if (next) goToStop(next);
      else goTo(step(direction));
      return true;
    }
    case 'Home':
    case 'End':
      // Within the list or the archive first.
      goTo(edgeRow(client.nodes, order, focus, event.key === 'Home' ? 'start' : 'end'));
      return true;
    case 'ArrowLeft':
      if (!node) return false;
      // Not where a filter holds the entry open, nor a section under a filter.
      if ((node.children.length > 0 || section) && !node.collapsed && client.foldsNow(node)) {
        client.send({ type: 'set-collapsed', nodeId: node.id, collapsed: true });
      } else if (node.parentId !== null && client.nodes.get(node.parentId)?.type !== 'root') {
        goTo(node.parentId);
      }
      return true;
    case 'ArrowRight':
      if (!node || (node.children.length === 0 && !section)) return Boolean(node);
      if (node.collapsed && client.foldsNow(node)) {
        client.send({ type: 'set-collapsed', nodeId: node.id, collapsed: false });
      } else {
        goTo(step(1));
      }
      return true;
    case 'Enter': {
      if (event.altKey) {
        // Only the tabs that were open when the window was closed last.
        const windowId = focus === undefined ? undefined : windowOf(client.nodes, focus)?.id;
        if (windowId === undefined) return false;
        client.openLastOpen(windowId);
        return true;
      }
      const ids = each();
      if (ids.length > 1) client.openMany(ids);
      else if (focus !== undefined) client.open(focus);
      return ids.length > 0;
    }
    case ' ':
      if (focus === undefined) return false;
      client.select(focus, { toggle: true });
      client.focusRow(focus);
      return true;
    case 'Backspace':
    case 'Delete': {
      if (event.key === 'Backspace' && !isMac && shift) {
        // The other tabs of the window close and stay saved; never in the private windows.
        if (!client.closesOthers(each())) return false;
        client.closeOthers(each());
        return true;
      }
      if (event.key === 'Backspace' && !isMac) {
        // As in TO: close and keep saved, never delete. The Mac's ⌫ deletes, below.
        // Private windows are never kept, so the key leaves them alone.
        const open = each().filter((id) => closesKept(client.nodes, id));
        if (open.length === 0) return false;
        client.saveAndClose(open);
        return true;
      }
      // With Shift the sub-entries go along anyway; without, each selected one goes.
      const ids = shift ? targets() : each();
      if (ids.length === 0) return false;
      // The focus moves on to the next row that stays.
      const index = order.indexOf(ids.at(-1)!);
      const next =
        order.slice(index + 1).find((id) => !ids.includes(id)) ??
        order.slice(0, order.indexOf(ids[0]!)).findLast((id) => !ids.includes(id));
      if (shift) client.delete(ids, { withChildren: true });
      else client.closeOrDelete(ids);
      client.clearSelection();
      // Not chosen by the user: undo still means what was just deleted.
      if (next !== undefined) goTo(next, ctrl, 'itself');
      return true;
    }
    case 'F2':
      if (
        node?.type !== 'window' &&
        node?.type !== 'note' &&
        node?.type !== 'separator' &&
        node?.type !== 'tab'
      ) {
        return false;
      }
      client.startRename(node.id);
      return true;
    case 'Tab': {
      const ids = targets().filter((id) => client.nodes.get(id)?.type !== 'window');
      if (ids.length === 0) return false;
      if (shift) {
        // Out of the parent, right after it; never out of a window.
        const parent = client.nodes.get(client.nodes.get(ids[0]!)!.parentId!);
        if (parent && parent.type !== 'window' && parent.type !== 'root') {
          client.moveMany(ids, parent.id, 'after');
          return true;
        }
      } else {
        // Into the entry above, as its last children.
        const above = sibling(ids, -1);
        if (above !== undefined && canMove(client.nodes, ids[0]!, above, 'inside')) {
          client.moveMany(ids, above, 'inside');
          return true;
        }
      }
      // Nothing to move: Tab leaves the tree as anywhere else.
      return false;
    }
    case 'Escape':
      if (client.selection.size === 0 && !client.showFocus) return false;
      client.selectNothing();
      return true;
    case 'ContextMenu':
    case 'F10': {
      if (event.key === 'F10' && !shift) return false;
      if (focus === undefined) return false;
      const row = document.querySelector(`.row[data-id="${CSS.escape(focus)}"]`);
      const rect = row?.getBoundingClientRect();
      if (!rect) return false;
      if (!client.selection.has(focus)) client.select(focus);
      client.contextMenu = { nodeId: focus, x: rect.left + 24, y: rect.bottom };
      return true;
    }
    case '?':
      context.openHelp();
      return true;
    case '/':
      context.focusSearch();
      return true;
  }

  if (!ctrl && !event.altKey && (event.key === '+' || event.key === '-')) {
    // As in TO, also on the number pad: expand or collapse.
    const collapsed = event.key === '-';
    const ids = targets().filter((id) => (client.nodes.get(id)?.children.length ?? 0) > 0);
    for (const nodeId of ids) client.send({ type: 'set-collapsed', nodeId, collapsed });
    return ids.length > 0;
  }
  if (!ctrl && !event.altKey && !shift && event.key === 'Insert') {
    // As in TO: a note, like N.
    client.insertBelow('note', focus);
    return true;
  }
  if (!ctrl && !event.altKey && !shift && event.key.toLowerCase() === 's') {
    // Back to where the list was before the last jump.
    client.jumpBack();
    return true;
  }
  if (!ctrl && !event.altKey && !shift && event.key.toLowerCase() === 'a') {
    // To the active tab of the window of the row.
    client.jumpInWindow('active');
    return true;
  }
  if (!ctrl && !event.altKey && !shift && event.key.toLowerCase() === 'f') {
    // Marks the windows as favourites, or takes the mark away.
    return client.toggleFavorite(targets());
  }
  if (!ctrl && !event.altKey && event.key.toLowerCase() === 'n') {
    // A note, with Shift a separator, directly below the focus.
    client.insertBelow(shift ? 'separator' : 'note', focus);
    return true;
  }
  if (ctrl && event.key.toLowerCase() === 'a') {
    // Wider with each press: the window, its list, the normal lists, the private lists, the
    // private windows, everything (see select-all.ts).
    const steps = selectAllSteps(
      client.nodes,
      order,
      selectAllStart(event.target, focus),
      client.lists,
    );
    client.selectAll(nextSelectAll(steps, client.selection));
    return true;
  }
  if (ctrl && event.key.toLowerCase() === 'c') {
    if (window.getSelection()?.toString()) return false;
    const ids = targets();
    if (ids.length === 0) return false;
    void client.copyTree(ids);
    return true;
  }
  return false;
}

/** Where Ctrl+A starts: on the head that has the focus, else on the keyboard's row. */
function selectAllStart(target: EventTarget | null, focus: NodeId | undefined): SelectAllStart {
  const head = target instanceof Element ? target.closest<HTMLElement>(HEADS) : null;
  if (head?.dataset.archiveHead !== undefined) return { kind: 'archive' };
  const listId = head?.dataset.listHead;
  if (listId !== undefined) return { kind: 'list', listId };
  return focus === undefined ? { kind: 'none' } : { kind: 'row', id: focus };
}
