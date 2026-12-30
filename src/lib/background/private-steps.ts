/**
 * The undo and redo steps about the private windows. Nothing of a private window stays once it
 * has closed, so the steps forget it with it: a step of only that window goes, one that also
 * changed something else keeps the rest, without the window's entries (also of one that lives
 * on elsewhere) and without a name of them in its label. A step that took entries between the private windows and a stored list
 * stays: without it, a normal tab moved into a private window by mistake would be lost for
 * good once that window closes. Private lists are stored, so nothing here touches them.
 *
 * Those only about the private windows are a history of their own (`areaOf`): it is kept in
 * memory only, and never changes an entry of a list.
 */
import { t } from '../i18n';
import { listOf } from '../tree/lists';
import { neverStored } from '../tree/private-list';
import type { HistoryArea } from '../undo-history';
import { canContain } from '../tree/rules';
import type { Tree, TreeChanges } from '../tree/tree';
import {
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
  type WindowNode,
} from '../tree/types';
import type { UndoStep } from './commit';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** What a step has to do with the private windows. */
export interface PrivateParts {
  /** The private windows it is about, with the browser's id of each (null: none known). */
  windows: ReadonlyMap<NodeId, number | null>;
  /** Its private entries and those its label names, each with the private windows it was in. */
  entries: ReadonlyMap<NodeId, readonly NodeId[]>;
}

/** The names of private entries in a step's label (see `Undoable.labelPrivate`). */
export interface PrivateLabel {
  /** The private entries the label names. */
  entries: NodeId[];
  /** The label without any name. */
  plain: string;
}

/** The window an entry is in, in a tree given as a question; itself for a window. */
function windowIn(
  get: (id: NodeId) => TreeNode | null | undefined,
  id: NodeId,
): WindowNode | undefined {
  const seen = new Set<NodeId>();
  let node = get(id);
  while (node && !seen.has(node.id)) {
    if (node.type === 'window') return node;
    seen.add(node.id);
    node = node.parentId === null ? undefined : get(node.parentId);
  }
  return undefined;
}

/**
 * The lists a step's entries were in (`changes.lists`), none left open where it matters. The
 * tree tells the list of every entry; one it cannot tell (a damaged tree) would come back by
 * undo in the main list. In a step that touches a list kept private (`isPrivate`) it counts as
 * one of that list, of the private windows first: a page must not get from there into the
 * database, at the price that an entry that was normal goes with the private window. In any
 * other step it stays open, and undo puts it where every entry without a list goes.
 */
export function listsNoted(
  changes: Pick<TreeChanges, 'previous' | 'lists'>,
  now: Nodes,
  isPrivate: (listId: ListId) => boolean,
): TreeChanges['lists'] {
  const open = [...changes.previous].flatMap(([id, node]) =>
    id !== ROOT_ID && node !== null && !changes.lists.has(id) ? [id] : [],
  );
  if (open.length === 0) return changes.lists;
  const touched = [
    ...changes.lists.values(),
    ...[...changes.previous.keys()].flatMap((id) =>
      id !== ROOT_ID && now.has(id) ? [listOf(now, id)] : [],
    ),
  ];
  const list = touched.find(neverStored) ?? touched.find(isPrivate);
  if (list === undefined) return changes.lists;
  return new Map([...changes.lists, ...open.map((id) => [id, list] as const)]);
}

/** Whether an entry hangs on the top level, itself or by what it is in. */
function reachesTop(get: (id: NodeId) => TreeNode | null | undefined, id: NodeId): boolean {
  const seen = new Set<NodeId>();
  let node = get(id);
  while (node && node.parentId !== ROOT_ID && node.parentId !== null && !seen.has(node.id)) {
    seen.add(node.id);
    node = get(node.parentId);
  }
  return node?.parentId === ROOT_ID;
}

/**
 * The private entries among those a step changed (and `named`, those of its label) with the
 * private windows they were in before it and are in after it. Undefined without any. Entries on
 * the top level beside the windows (a note) are in no window: no window's closing concerns them.
 * One whose window cannot be told (`listsNoted`) goes with any of the step's.
 */
export function privatePartsOf(
  changes: Pick<TreeChanges, 'previous' | 'lists'>,
  now: Nodes,
  named: readonly NodeId[] = [],
): PrivateParts | undefined {
  const windows = new Map<NodeId, number | null>();
  const entries = new Map<NodeId, readonly NodeId[]>();
  const before = (id: NodeId) =>
    changes.previous.has(id) ? changes.previous.get(id) : now.get(id);
  const unplaced: NodeId[] = [];
  for (const id of new Set([...changes.previous.keys(), ...named])) {
    if (id === ROOT_ID) continue;
    const then = changes.lists.get(id);
    const inside = [
      then !== undefined && neverStored(then) ? windowIn(before, id) : undefined,
      now.has(id) && neverStored(listOf(now, id)) ? windowIn((one) => now.get(one), id) : undefined,
    ].filter((window) => window !== undefined);
    if (inside.length === 0) {
      if (then !== undefined && neverStored(then) && !reachesTop(before, id)) unplaced.push(id);
      continue;
    }
    entries.set(id, [...new Set(inside.map((window) => window.id))]);
    for (const window of inside) {
      // Told by the tree as it is now, one moved out is open as a normal window, if at all: that
      // one is not the private window whose closing counts.
      const isPrivate = window !== now.get(window.id) || neverStored(listOf(now, window.id));
      const windowId = isPrivate ? window.chromeWindowId : null;
      windows.set(window.id, windowId ?? windows.get(window.id) ?? null);
    }
  }
  if (windows.size > 0) for (const id of unplaced) entries.set(id, [...windows.keys()]);
  return entries.size > 0 ? { windows, entries } : undefined;
}

/**
 * An entry a step took over the line between the private windows and a stored list, itself or
 * with what it hangs below: the list it was in, and the one it was in right after the step.
 */
export interface AcrossEntry {
  list: ListId;
  to: ListId;
  /** As it was, where the step did not change it (only its parent moved); else in `previous`. */
  node?: TreeNode;
}

/**
 * What a step took over the line between the private windows and a stored list, with all that
 * hangs below it: undo puts back these copies, never what the entries have become on the other
 * side since. Undefined without any.
 */
export function copiesAcross(
  { previous, lists }: Pick<TreeChanges, 'previous' | 'lists'>,
  now: Nodes,
): ReadonlyMap<NodeId, AcrossEntry> | undefined {
  const across = new Map<NodeId, AcrossEntry>();
  const below = (parent: NodeId, list: ListId, to: ListId) => {
    for (const id of now.get(parent)?.children ?? []) {
      const node = now.get(id);
      // One the step changed itself is asked with its own list.
      if (!node || previous.has(id) || across.has(id)) continue;
      across.set(id, { list, to, node });
      below(id, list, to);
    }
  };
  for (const [id, list] of lists) {
    if (id === ROOT_ID || !now.has(id) || !previous.get(id)) continue;
    const to = listOf(now, id);
    if (neverStored(list) === neverStored(to)) continue;
    across.set(id, { list, to });
    below(id, list, to);
  }
  return across.size > 0 ? across : undefined;
}

/**
 * Of what a step took over the line, what goes back when it is taken back, as it was: what is
 * still in the list the step put it into, and what is gone. What went on to another list since,
 * or is back already, stays as it is.
 */
export function copiesBack(
  step: Pick<UndoStep, 'previous' | 'across'>,
  now: Nodes,
): Map<NodeId, { node: TreeNode; list: ListId }> {
  const back = new Map<NodeId, { node: TreeNode; list: ListId }>();
  for (const [id, { list, to, node }] of step.across ?? []) {
    const copy = node ?? step.previous.get(id);
    if (copy && (!now.has(id) || listOf(now, id) === to)) back.set(id, { node: copy, list });
  }
  return back;
}

/**
 * What a step puts back (`previous`, with the copies that go back, `back`) without the private
 * entries that were there right after it and are gone now: something else took them, in the other
 * history perhaps, and only its own undo brings them back. Without a private window or a tab group
 * emptied by the step, which goes by itself, there would be no place for what comes back into it:
 * those come along. What hung below an entry that stays gone goes to the nearest one above it.
 */
export function withoutGoneSince(
  previous: ReadonlyMap<NodeId, TreeNode | null>,
  { nodesAfter, listsAfter }: Pick<UndoStep, 'nodesAfter' | 'listsAfter'>,
  back: ReadonlyMap<NodeId, unknown>,
  now: Nodes,
): Map<NodeId, TreeNode | null> {
  const wasPrivate = (id: NodeId) => {
    const list = listsAfter.get(id);
    return list !== undefined && neverStored(list);
  };
  const gone = new Set(
    [...previous].flatMap(([id, node]) =>
      node && !now.has(id) && !back.has(id) && nodesAfter.get(id) && wasPrivate(id) ? [id] : [],
    ),
  );
  if (gone.size === 0) return new Map(previous);
  const above = (id: NodeId): NodeId | undefined =>
    (previous.get(id) ?? now.get(id))?.parentId ?? undefined;
  /** What gets another place by this: it comes back, or the step had moved it. */
  const placed = [...previous].flatMap(([id, node]) =>
    node &&
    !gone.has(id) &&
    (!now.has(id) || back.has(id) || nodesAfter.get(id)?.parentId !== node.parentId)
      ? [node]
      : [],
  );
  const comesAlong = (id: NodeId) => {
    const type = previous.get(id)!.type;
    return type === 'window' || (type === 'group' && nodesAfter.get(id)!.children.length === 0);
  };
  for (const { id } of placed) {
    const seen = new Set<NodeId>();
    for (let at = above(id); at !== undefined && !seen.has(at); at = above(at)) {
      seen.add(at);
      if (gone.has(at) && comesAlong(at)) gone.delete(at);
    }
  }
  const left = without(previous, gone);
  for (const node of placed) {
    let parentId = node.parentId;
    let lost: NodeId | undefined;
    while (parentId !== null && gone.has(parentId)) {
      lost = parentId;
      parentId = above(parentId) ?? null;
    }
    const parent = parentId === null ? undefined : (left.get(parentId) ?? now.get(parentId));
    if (lost === undefined || !parent) continue;
    left.set(node.id, { ...node, parentId } as TreeNode);
    const children = parent.children.filter((id) => id !== node.id);
    const at = children.indexOf(lost);
    children.splice(at < 0 ? children.length : at, 0, node.id);
    left.set(parent.id, { ...parent, children } as TreeNode);
  }
  return left;
}

/**
 * What of the entries that go back (`copiesBack`) is open now, though the step did not open it
 * (`close`): opened since in the kind of window the step took it into, where it cannot stay.
 */
export function openedAcross(
  { close = [] }: Pick<UndoStep, 'close'>,
  back: ReadonlyMap<NodeId, unknown>,
  now: Nodes,
): NodeId[] {
  const closes = new Set(close);
  const windowId = (id: NodeId) => windowIn((one) => now.get(one), id)?.id;
  const found = [...back.keys()].filter((id) => {
    const node = now.get(id);
    const open =
      (node?.type === 'tab' && node.chromeTabId !== null) ||
      (node?.type === 'window' && node.chromeWindowId !== null);
    return open && !closes.has(id) && !closes.has(windowId(id) ?? id);
  });
  // A window closes with its tabs.
  return found.filter((id) => {
    const window = windowId(id);
    return window === undefined || window === id || !found.includes(window);
  });
}

/**
 * Before a step that took entries between the private windows and a stored list is taken back:
 * what came to hang below them since and is not the step's stays in the list it is in. A private
 * entry put there would else get out, and a normal one (a tab opened in the window since) would
 * go with the private window. It goes to the nearest place that stays, else into a window "found
 * again" of its list. `back`: what goes back (`copiesBack`).
 */
export function leaveBehind(
  tree: Tree,
  back: ReadonlyMap<NodeId, unknown>,
  make: { id: () => NodeId; now: number },
): void {
  const here = [...back.keys()].filter((id) => tree.get(id));
  for (const fromPrivate of [true, false]) {
    const going = here.filter((id) => neverStored(listOf(tree.map, id)) === fromPrivate);
    leaveBelow(tree, new Set(going), make);
  }
}

/** Takes what is below the entries that go (`leaving`) and does not go itself out from there. */
function leaveBelow(
  tree: Tree,
  leaving: ReadonlySet<NodeId>,
  make: { id: () => NodeId; now: number },
): void {
  const goes = (id: NodeId) => leaving.has(id);
  const rescues = new Map<ListId, NodeId>();
  const placeFor = (id: NodeId): NodeId => {
    for (let at = tree.require(id).parentId; at !== null && at !== ROOT_ID;) {
      const node = tree.require(at);
      if (!goes(at) && canContain(tree.map, at, tree.require(id))) return at;
      at = node.parentId;
    }
    const listId = listOf(tree.map, id);
    const made = rescues.get(listId) ?? make.id();
    if (!rescues.has(listId)) {
      rescues.set(listId, made);
      const name = t.background.foundAgain;
      const createdAt = make.now;
      tree.insert(
        { id: made, type: 'window', chromeWindowId: null, createdAt, name, listId },
        ROOT_ID,
      );
    }
    return made;
  };
  const settle = (parent: NodeId) => {
    for (const child of [...tree.require(parent).children]) {
      if (!goes(child)) {
        // What goes back from below it does not stay with it.
        for (const below of tree.descendantsOf(child)) {
          if (goes(below.id) && !goes(tree.require(below.id).parentId!)) {
            tree.move(below.id, parent);
          }
        }
        tree.move(child, placeFor(child));
      }
    }
    for (const child of tree.require(parent).children) settle(child);
  };
  for (const id of leaving) if (!goes(tree.require(id).parentId!)) settle(id);
}

/** The parts of two steps as one; `only`: of the later, only entries the earlier has. */
export function joinedParts(
  one: PrivateParts | undefined,
  other: PrivateParts | undefined,
  { only = false }: { only?: boolean } = {},
): PrivateParts | undefined {
  if (!one) return only ? undefined : other;
  if (!other) return one;
  const windows = new Map(one.windows);
  const entries = new Map(one.entries);
  for (const [id, inside] of other.entries) {
    if (only && !entries.has(id)) continue;
    entries.set(id, [...new Set([...(entries.get(id) ?? []), ...inside])]);
    for (const window of inside) {
      windows.set(window, other.windows.get(window) ?? windows.get(window) ?? null);
    }
  }
  return { windows, entries };
}

/**
 * Whether a private window is gone, asked of the tree as it is now. One whose entry went but
 * whose browser window has another (after "Delete everything", which takes the open windows in
 * again as new ones) is still open. One whose entry lives on in a stored list (the whole window
 * moved out) is gone too, once its private browser window is.
 */
export function privateWindowGone(now: Nodes): (id: NodeId, windowId: number | null) => boolean {
  const open = new Set<number>();
  for (const id of now.get(ROOT_ID)?.children ?? []) {
    const node = now.get(id);
    if (node?.type === 'window' && node.chromeWindowId !== null) open.add(node.chromeWindowId);
  }
  const isPrivate = (id: NodeId) => now.has(id) && neverStored(listOf(now, id));
  return (id, windowId) => !isPrivate(id) && (windowId === null || !open.has(windowId));
}

/**
 * The private windows that went with this change because the last they held moved on to another
 * private window (merged, its last tab moved), each with that one: undo can bring them back as
 * long as it is open. One that closed or was deleted with an entry in it, or whose last entry
 * was, is not among them. `steps`: the latest first, for a window that closes only after the move.
 */
export function movedOnWindows(
  taken: Pick<TreeChanges, 'previous' | 'lists' | 'deletes'>,
  steps: readonly Pick<UndoStep, 'previous'>[],
  now: Nodes,
): Map<NodeId, NodeId> {
  const found = new Map<NodeId, NodeId>();
  /** What a change took of a window; a tab group goes by itself once it is empty. */
  const tookOf = (window: NodeId, { previous }: Pick<UndoStep, 'previous'>) =>
    [...previous].flatMap(([id, node]) => {
      if (id === window || !node || node.type === 'group') return [];
      const before = (one: NodeId) => (previous.has(one) ? previous.get(one) : now.get(one));
      return windowIn(before, id)?.id === window ? [id] : [];
    });
  for (const id of taken.deletes) {
    const list = taken.lists.get(id);
    if (taken.previous.get(id)?.type !== 'window' || !list || !neverStored(list)) continue;
    for (const change of [taken, ...steps]) {
      const took = tookOf(id, change);
      if (took.length === 0) continue;
      // Only the last one counts: what left before did so while the window was open.
      const to = took.map((one) =>
        now.has(one) && neverStored(listOf(now, one)) ? windowIn((n) => now.get(n), one)?.id : null,
      );
      if (to[0] && !to.includes(null)) found.set(id, to[0]);
      break;
    }
  }
  return found;
}

const without = <V>(map: ReadonlyMap<NodeId, V>, out: ReadonlySet<NodeId>): Map<NodeId, V> =>
  new Map([...map].filter(([id]) => !out.has(id)));

/** Nodes without those that go, neither themselves nor among the children of others. */
function nodesWithout(
  nodes: ReadonlyMap<NodeId, TreeNode | null>,
  out: ReadonlySet<NodeId>,
): Map<NodeId, TreeNode | null> {
  return new Map(
    [...without(nodes, out)].map(([id, node]) => [
      id,
      node?.children.some((child) => out.has(child))
        ? ({ ...node, children: node.children.filter((child) => !out.has(child)) } as TreeNode)
        : node,
    ]),
  );
}

/**
 * What stays of a step once private windows have gone (`gone`): the step itself when it is
 * about none of them, undefined when nothing is left of it. `noName`: the label of a step that
 * names private entries but does not say how it reads without them.
 */
export function withoutGoneWindows(
  step: UndoStep,
  gone: (id: NodeId, windowId: number | null) => boolean,
  noName: string,
): UndoStep | undefined {
  const parts = step.privately;
  if (!parts) return step;
  const closed = new Set(
    [...parts.windows].flatMap(([id, windowId]) => (gone(id, windowId) ? [id] : [])),
  );
  if (closed.size === 0) return step;
  // Also an entry that lives on elsewhere: what the step holds of it is from in there, perhaps
  // a page only ever open privately.
  const out = new Set(closed);
  for (const [id, inside] of parts.entries) {
    if (inside.some((window) => closed.has(window))) out.add(id);
  }

  const across = [...(step.across?.keys() ?? [])];
  if (across.length > 0) {
    // It stays, with what taking it back needs: the entries that crossed, and the private
    // window they come back into. What else it holds of the closed window goes, also what the
    // entries that crossed were in there: they come back as they are in the list.
    for (const id of across) out.delete(id);
    const back = waysBack(step, across, parts, closed);
    for (const id of back.keys()) out.delete(id);
    const privately = partsWithout(parts, out, closed);
    const named = step.labelPrivate?.entries.some((id) => out.has(id)) === true;
    const left = remaining(step, out);
    for (const id of across) {
      if (parts.entries.get(id)?.some((window) => closed.has(window))) asInTheList(left, step, id);
    }
    for (const [id, entries] of back) hangInWindow(left, step, id, entries);
    return {
      ...step,
      ...left,
      ...(named ? labelWithout(step, out, privately, noName) : {}),
      privately,
    };
  }

  const left = remaining(step, out);
  dropUnchangedTop(left);
  if (changesNothing(left, step)) return undefined;
  const privately = partsWithout(parts, out, closed);
  return { ...step, ...left, ...labelWithout(step, out, privately, noName), privately };
}

/**
 * The closed private windows that entries come back into, with those entries: only the window,
 * not what an entry hung below in it (a private tab or group that did not cross).
 */
function waysBack(
  step: UndoStep,
  across: readonly NodeId[],
  parts: PrivateParts,
  closed: ReadonlySet<NodeId>,
): Map<NodeId, NodeId[]> {
  const back = new Map<NodeId, NodeId[]>();
  // A window that crossed as a whole comes back as it was, with what is in it.
  const whole = new Set(across);
  for (const id of across) {
    const from = parts.entries.get(id)?.[0];
    if (!neverStored(step.lists.get(id)!) || from === undefined) continue;
    if (!closed.has(from) || whole.has(from)) continue;
    back.set(from, [...(back.get(from) ?? []), id]);
  }
  return back;
}

/**
 * Of an entry that crossed, the version in the closed private window becomes the one in the
 * list, at the place it had in there: a page or a note it had only privately goes.
 */
function asInTheList(
  left: Pick<ReturnType<typeof remaining>, 'previous' | 'nodesAfter'>,
  step: UndoStep,
  id: NodeId,
): void {
  const before = left.previous.get(id);
  const after = left.nodesAfter.get(id);
  if (!before || !after) return;
  if (neverStored(step.across!.get(id)!.list)) left.previous.set(id, inPlaceOf(before, after));
  else left.nodesAfter.set(id, inPlaceOf(after, before));
}

/** What `entry` is, where `place` is and open as that is. */
function inPlaceOf(place: TreeNode, entry: TreeNode): TreeNode {
  const { parentId, children } = place;
  if (entry.type === 'tab' && place.type === 'tab') {
    const { chromeTabId, active } = place;
    return { ...entry, parentId, children, chromeTabId, active };
  }
  if (entry.type === 'window' && place.type === 'window') {
    const { chromeWindowId, listId } = place;
    const window: WindowNode = { ...entry, parentId, children, chromeWindowId, listId };
    delete window.archivedAt;
    delete window.fromArchive;
    return window;
  }
  if (entry.type === 'group' && place.type === 'group') {
    return { ...entry, parentId, children, chromeGroupId: place.chromeGroupId };
  }
  return { ...entry, parentId, children } as TreeNode;
}

/**
 * Hangs what comes back into a closed private window directly below it, but for what hangs
 * below another entry that comes back; of the window itself only its place and size, no name
 * or note. One the step merged away is itself what comes back, and stays whole.
 */
function hangInWindow(
  left: Pick<ReturnType<typeof remaining>, 'previous' | 'nodesAfter' | 'lists' | 'listsAfter'>,
  step: UndoStep,
  windowId: NodeId,
  entries: readonly NodeId[],
): void {
  const before = left.previous.get(windowId);
  const after = left.nodesAfter.get(windowId);
  const merged = before != null && step.reopen?.includes(windowId) === true;
  const together = new Set(entries);
  const children = [...(before?.children ?? [])];
  for (const id of entries) {
    const node = left.previous.get(id);
    if (!node || (node.parentId !== null && together.has(node.parentId))) continue;
    if (node.parentId !== windowId) left.previous.set(id, { ...node, parentId: windowId });
    if (!children.includes(id)) children.push(id);
  }
  if (merged) {
    left.previous.set(windowId, { ...before, children } as TreeNode);
    return;
  }
  const bare = bareWindow(windowId, before, step.at);
  left.previous.set(windowId, { ...bare, children });
  left.nodesAfter.set(windowId, {
    ...bare,
    children: (after?.children ?? children).filter((id) => !together.has(id)),
  });
  left.lists.set(windowId, PRIVATE_LIST);
  left.listsAfter.set(windowId, PRIVATE_LIST);
}

/** A private window with nothing of the user's or its pages: its place and size, if known. */
function bareWindow(id: NodeId, known: TreeNode | null | undefined, at: number): WindowNode {
  const window = known?.type === 'window' ? known : undefined;
  return {
    id,
    type: 'window',
    parentId: ROOT_ID,
    children: [],
    chromeWindowId: null,
    createdAt: window?.createdAt ?? at,
    listId: PRIVATE_LIST,
    ...(window?.bounds ? { bounds: window.bounds } : {}),
    ...(window?.maximizedBounds ? { maximizedBounds: window.maximizedBounds } : {}),
    ...(window?.state ? { state: window.state } : {}),
  };
}

/** The parts of a step without the entries that go. */
function remaining(step: UndoStep, out: ReadonlySet<NodeId>) {
  const ids = (list: string[] | undefined) => list?.filter((id) => !out.has(id));
  return {
    previous: nodesWithout(step.previous, out),
    nodesAfter: nodesWithout(step.nodesAfter, out),
    lists: without(step.lists, out),
    listsAfter: without(step.listsAfter, out),
    reopen: ids(step.reopen),
    close: ids(step.close),
    moveBack: ids(step.moveBack),
    opened: ids(step.opened),
    front: step.front === undefined || out.has(step.front) ? undefined : step.front,
  };
}

/** The top level goes from a step that changed it only by entries that went from the step. */
function dropUnchangedTop(left: ReturnType<typeof remaining>): void {
  const top = left.previous.get(ROOT_ID);
  if (!top || JSON.stringify(top) !== JSON.stringify(left.nodesAfter.get(ROOT_ID))) return;
  for (const map of [left.previous, left.nodesAfter, left.lists, left.listsAfter]) {
    map.delete(ROOT_ID);
  }
}

/** What an entry is, but for what the browser decides, whatever the order of its fields. */
const madeUpOf = (node: TreeNode | null | undefined): string =>
  JSON.stringify(
    Object.entries(node ?? {})
      .filter(([key, value]) => value !== undefined && key !== 'active' && key !== 'lastAccessed')
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

/** Whether taking back what is left of a step would change nothing any more. */
function changesNothing(
  left: ReturnType<typeof remaining>,
  { restored = [] }: Pick<UndoStep, 'restored'>,
): boolean {
  const { reopen, close, moveBack, previous, nodesAfter } = left;
  if ([reopen, close, moveBack, restored].some((ids) => (ids?.length ?? 0) > 0)) return false;
  return [...previous].every(([id, node]) => madeUpOf(node) === madeUpOf(nodesAfter.get(id)));
}

/**
 * Whether a change can have to do with the private windows: an entry of theirs, one that is new or
 * back, one whose list is not known, or a browser window that opened, closed or belongs to another entry now (the private
 * one of a window moved out can close later). Any other leaves every step about them as it is.
 */
export function touchesPrivate(
  { previous, lists }: Pick<TreeChanges, 'previous' | 'lists'>,
  now: Nodes,
): boolean {
  return [...previous].some(([id, before]) => {
    if (id === ROOT_ID) return false;
    const after = now.get(id);
    const windowId = (node: TreeNode | null | undefined) =>
      node?.type === 'window' ? node.chromeWindowId : null;
    if (windowId(before) !== windowId(after)) return true;
    // One that comes back can be of theirs, though it is in a list now.
    if (!before) return after !== undefined;
    const then = lists.get(id);
    if (!after && then === undefined) return true;
    return (then !== undefined && neverStored(then)) || (!!after && neverStored(listOf(now, id)));
  });
}

function partsWithout(
  parts: PrivateParts,
  out: ReadonlySet<NodeId>,
  closed: ReadonlySet<NodeId>,
): PrivateParts | undefined {
  const entries = without(parts.entries, out);
  // Windows a crossed step keeps are asked about no more: they are gone for good.
  const windows = without(parts.windows, closed);
  return entries.size > 0 && windows.size > 0 ? { windows, entries } : undefined;
}

/** The label of a step without the names of entries that go. */
function labelWithout(
  step: UndoStep,
  out: ReadonlySet<NodeId>,
  privately: PrivateParts | undefined,
  noName: string,
): Pick<UndoStep, 'label' | 'labelLists' | 'labelPrivate'> {
  const { label, labelLists, labelPrivate } = step;
  const names = labelPrivate
    ? labelPrivate.entries.some((id) => out.has(id))
    : (labelLists ?? []).some(neverStored);
  if (!names) return { label, labelLists, labelPrivate };
  const entries = labelPrivate?.entries.filter((id) => !out.has(id)) ?? [];
  const plain = labelPrivate?.plain ?? noName;
  // Still about an entry of another private window: that one's lists and names go with it.
  if (privately && entries.length > 0) {
    return { label: plain, labelLists, labelPrivate: { entries, plain } };
  }
  const lists = labelLists?.filter((list) => !neverStored(list)) ?? [];
  return {
    label: plain,
    labelLists: lists.length > 0 ? lists : undefined,
    labelPrivate: undefined,
  };
}

/**
 * A step of the private history without the entries of a list: those moved out since (by a step
 * of the normal history or without one), and those that only followed the browser while it was
 * undone or done again. Private steps never change an entry of a list. Undefined: nothing is
 * left of it.
 */
export function withoutLists(step: UndoStep, now: Nodes, noName: string): UndoStep | undefined {
  const named = step.labelPrivate?.entries ?? [];
  const out = new Set(
    [...step.previous.keys(), ...named].filter((id) => {
      if (id === ROOT_ID) return false;
      const list = now.has(id) ? listOf(now, id) : step.lists.get(id);
      return list !== undefined && !neverStored(list);
    }),
  );
  if (out.size === 0) return step;
  const left = remaining(step, out);
  dropUnchangedTop(left);
  if (changesNothing(left, step)) return undefined;
  const privately = step.privately && partsWithout(step.privately, out, new Set());
  return { ...step, ...left, ...labelWithout(step, out, privately, noName), privately };
}

/**
 * The history a step goes to: the private one if it is only about the private windows, changed
 * nothing else and names nothing else. One that also changed something else, or that took an
 * entry over the line, is a normal step: something was added to or taken from a list.
 */
export function areaOf(
  step: Pick<UndoStep, 'previous' | 'nodesAfter' | 'lists' | 'listsAfter' | 'labelLists'>,
  now: Nodes,
): HistoryArea {
  const lists: ListId[] = [...(step.labelLists ?? [])];
  for (const id of step.previous.keys()) {
    if (id === ROOT_ID) continue;
    lists.push(...[step.lists.get(id), step.listsAfter.get(id)].filter((l) => l !== undefined));
  }
  if (!lists.every(neverStored)) return 'normal';
  const before = step.previous.get(ROOT_ID)?.children;
  const after = step.nodesAfter.get(ROOT_ID)?.children ?? before;
  // Nothing says that it is about a private window.
  if (lists.length === 0 && String(before) === String(after)) return 'normal';
  if (!before) return 'private';
  // The top level holds the windows of all lists: those of the others are where they were.
  const others = (ids: readonly NodeId[]) =>
    ids
      .filter((id) => {
        const list = step.lists.get(id) ?? (now.has(id) ? listOf(now, id) : undefined);
        return list === undefined || !neverStored(list);
      })
      .join(' ');
  return others(before) === others(after ?? before) ? 'private' : 'normal';
}
