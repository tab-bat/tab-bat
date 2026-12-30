/**
 * The undo and redo steps about the private windows. Nothing of a private window stays once it
 * has closed, so the steps forget it with it: a step of only that window goes, one that also
 * changed something else keeps the rest, without the window's entries (also of one that lives
 * on elsewhere) and without a name of them in its label. A step that took entries between the private windows and a stored list
 * stays: without it, a normal tab moved into a private window by mistake would be lost for
 * good once that window closes. Private lists are stored, so nothing here touches them.
 *
 * They have a limit of their own, so that they do not push out the normal steps.
 */
import { t } from '../i18n';
import { listOf } from '../tree/lists';
import { neverStored } from '../tree/private-list';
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

/** An entry a step holds though it did not change it, with the list it was in. */
export interface HeldEntry {
  node: TreeNode;
  list: ListId;
}

/**
 * What hangs below the entries a step takes out of a stored list into the private windows,
 * and did not change itself (a saved tab, a note, a group: only what it hangs below moved).
 * It is stored nowhere from then on and goes with the private window, so the step holds it for
 * undo. Undefined without any.
 */
export function heldBelow(
  lists: ReadonlyMap<NodeId, ListId>,
  now: Nodes,
): ReadonlyMap<NodeId, HeldEntry> | undefined {
  const held = new Map<NodeId, HeldEntry>();
  const walk = (parent: NodeId, list: ListId) => {
    for (const id of now.get(parent)?.children ?? []) {
      const node = now.get(id);
      // One the step changed is in it already, with its own list.
      if (!node || lists.has(id) || held.has(id)) continue;
      held.set(id, { node, list });
      walk(id, list);
    }
  };
  for (const [id, list] of lists) {
    if (id === ROOT_ID || neverStored(list) || !now.has(id)) continue;
    if (neverStored(listOf(now, id))) walk(id, list);
  }
  return held.size > 0 ? held : undefined;
}

/**
 * What a step took between the private windows and a stored list, with what hangs below it, and
 * is open now, though the step did not open it (`close`): opened since in the kind of window the
 * step took it into, where it cannot stay when the step is taken back.
 */
export function openedAcross(
  step: Pick<UndoStep, 'lists' | 'listsAfter' | 'held' | 'along' | 'close'>,
  now: Nodes,
): NodeId[] {
  const closes = new Set(step.close);
  const found: NodeId[] = [];
  const seen = new Set<NodeId>();
  const look = (id: NodeId, before: ListId) => {
    const node = now.get(id);
    if (!node || seen.has(id)) return;
    seen.add(id);
    if (neverStored(listOf(now, id)) === neverStored(before)) return;
    // What went along out of the private windows goes back too.
    if (neverStored(before)) {
      for (const child of node.children) {
        if (step.along?.has(child)) look(child, step.lists.get(child) ?? before);
      }
    }
    if (closes.has(id)) return;
    const window = windowIn((one) => now.get(one), id);
    if (window && window.id !== id && closes.has(window.id)) return;
    const open =
      (node.type === 'tab' && node.chromeTabId !== null) ||
      (node.type === 'window' && node.chromeWindowId !== null);
    if (open) found.push(id);
  };
  for (const id of crossed(step)) look(id, step.lists.get(id)!);
  for (const [id, { list }] of step.held ?? []) look(id, list);
  // A window closes with its tabs.
  return found.filter((id) => {
    const window = windowIn((one) => now.get(one), id);
    return !window || window.id === id || !found.includes(window.id);
  });
}

/**
 * What hangs below the entries a step takes out of the private windows into a stored list, right
 * after it: with them it goes back in when the step is taken back. Only what they are, no pages.
 * Undefined without any.
 */
export function alongOut(
  lists: ReadonlyMap<NodeId, ListId>,
  now: Nodes,
): ReadonlySet<NodeId> | undefined {
  const along = new Set<NodeId>();
  const walk = (id: NodeId) => {
    if (along.has(id)) return;
    along.add(id);
    for (const child of now.get(id)?.children ?? []) walk(child);
  };
  for (const [id, list] of lists) {
    if (id !== ROOT_ID && neverStored(list) && now.has(id) && !neverStored(listOf(now, id))) {
      walk(id);
    }
  }
  return along.size > 0 ? along : undefined;
}

/**
 * Before a step that took entries between the private windows and a stored list is taken back:
 * what came to hang below them since and is not the step's stays in the list it is in. A private
 * entry put there would else get out, and a normal one (a tab opened in the window since) would
 * go with the private window. It goes to the nearest place that stays, else into a window "found
 * again" of its list. Only what the step took along (`heldBelow`, `alongOut`) goes back with it.
 */
export function leaveBehind(
  tree: Tree,
  step: Pick<UndoStep, 'lists' | 'listsAfter' | 'held' | 'along'>,
  make: { id: () => NodeId; now: number },
): void {
  const listNow = (id: NodeId) => (tree.get(id) ? listOf(tree.map, id) : undefined);
  /** The entries that go back, out of the private windows (`fromPrivate`) or into them. */
  const going = (fromPrivate: boolean) =>
    new Set(
      [...crossed(step), ...((fromPrivate ? step.held?.keys() : step.along) ?? [])].filter((id) => {
        const list = listNow(id);
        const before = step.lists.get(id);
        if (list === undefined || neverStored(list) !== fromPrivate) return false;
        return before === undefined || neverStored(before) !== fromPrivate;
      }),
    );
  for (const fromPrivate of [true, false]) leaveBelow(tree, going(fromPrivate), make);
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

/**
 * What of a step's `held` does not come back with the entry it hung below: gone with its private
 * window, or still in the private windows but elsewhere by now (a later step taken back left it
 * there). It goes back where it hung, as it was then.
 */
export function heldToBring(
  step: Pick<UndoStep, 'lists' | 'held'>,
  now: Nodes,
): [NodeId, HeldEntry][] {
  const comesAlong = (id: NodeId) => {
    for (let at = now.get(id)?.parentId; at; at = now.get(at)?.parentId) {
      const list = step.lists.get(at);
      if (at !== ROOT_ID && list !== undefined && !neverStored(list)) return true;
    }
    return false;
  };
  return [...(step.held ?? [])].flatMap(([id, one]): [NodeId, HeldEntry][] => {
    const node = now.get(id);
    if (!node) return [[id, one]];
    if (!neverStored(listOf(now, id)) || comesAlong(id)) return [];
    // As the step held it: what it became there since (a page visited privately) stays private.
    return [[id, one]];
  });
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

/** The entries a step took between the private windows and a stored list. */
function crossed(step: Pick<UndoStep, 'lists' | 'listsAfter'>): NodeId[] {
  return [...step.lists].flatMap(([id, before]) => {
    const after = step.listsAfter.get(id);
    return after !== undefined && neverStored(before) !== neverStored(after) ? [id] : [];
  });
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

  const across = crossed(step);
  if (across.length > 0) {
    // It stays, with what taking it back needs: the entries that crossed, and the private
    // window they come back into. What else it holds of the closed window goes.
    for (const id of across) out.delete(id);
    const back = waysBack(step, across, parts, closed);
    for (const id of back.keys()) out.delete(id);
    const privately = partsWithout(parts, out, closed);
    const named = step.labelPrivate?.entries.some((id) => out.has(id)) === true;
    const left = remaining(step, out);
    for (const [id, entries] of back) hangInWindow(left, step, id, entries);
    return {
      ...step,
      ...left,
      ...(named ? labelWithout(step, out, privately, noName) : {}),
      privately,
    };
  }

  const left = remaining(step, out);
  // The top level changed only by the window that is gone.
  const top = left.previous.get(ROOT_ID);
  if (top && JSON.stringify(top) === JSON.stringify(left.nodesAfter.get(ROOT_ID))) {
    left.previous.delete(ROOT_ID);
    left.nodesAfter.delete(ROOT_ID);
    left.lists.delete(ROOT_ID);
    left.listsAfter.delete(ROOT_ID);
  }
  if (left.previous.size === 0) return undefined;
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
 * Whether a step is only about the private windows: it changed nothing else and names nothing
 * else. One that also changed something else counts as a normal step, so that private steps
 * never push out anything normal.
 */
export function isPrivateStep(
  step: Pick<UndoStep, 'previous' | 'lists' | 'listsAfter' | 'labelLists'>,
): boolean {
  const lists: ListId[] = [...(step.labelLists ?? [])];
  for (const id of step.previous.keys()) {
    if (id === ROOT_ID) continue;
    lists.push(...[step.lists.get(id), step.listsAfter.get(id)].filter((l) => l !== undefined));
  }
  return lists.length > 0 && lists.every(neverStored);
}

/** Takes the oldest steps beyond the limits off a stack: each kind counts for itself. */
export function trimSteps(steps: UndoStep[], normal: number, ofPrivate: number): void {
  let left = { normal, ofPrivate };
  for (let i = steps.length - 1; i >= 0; i--) {
    const kind = isPrivateStep(steps[i]!) ? 'ofPrivate' : 'normal';
    if (left[kind] > 0) left = { ...left, [kind]: left[kind] - 1 };
    else steps.splice(i, 1);
  }
}
