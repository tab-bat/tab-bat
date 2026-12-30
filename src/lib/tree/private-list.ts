/**
 * Everything that decides whether a list, or an entry by its list, is private.
 *
 * "Private" has three senses here, each one named function, and no other place decides it
 * (no `list.private`, `openPrivately` or a window's `incognito` compared in place to decide
 * where an entry may go or what may be stored):
 *
 * - `neverStored`: kept in memory only, never in the database, the sync or a backup. Only
 *   the private windows (`PRIVATE_LIST`).
 * - `opensPrivately`: its windows are private windows. The private windows, and a private
 *   list set to open privately. Decides the browser side: which kind of window opens, and
 *   which moves have to close and reopen what is open (the confirmed move).
 * - `keptPrivate`: its entries never go into a normal list. The private windows and every
 *   private list, also one whose windows are normal windows (sealed with its own key).
 *   Decides what may join, be suggested or compared, and what the guard of every save
 *   (`crossings`) lets through.
 *
 * Each sense contains the one before it.
 *
 * The private list (the private windows) stays in memory: what the tree changed is stored
 * without it. An entry that goes into the private list leaves the database; one that comes
 * out of it is stored with everything below it, as nothing of it was stored before.
 */
import { t } from '../i18n';
import { listOf, type ListInfo } from './lists';
import type { Tree, TreeChanges } from './tree';
import {
  isArchivedWindow,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TreeNode,
} from './types';

/**
 * Whether a list is never stored: the private windows. Undefined (an entry without a list,
 * which is in the main list) is stored.
 */
export function neverStored(listId: ListId | undefined): boolean {
  return listId === PRIVATE_LIST;
}

/** Whether a list's windows are private windows: the private windows, or such a list. */
export function opensPrivately(lists: readonly ListInfo[], listId: ListId): boolean {
  if (neverStored(listId)) return true;
  const list = lists.find((l) => l.id === listId);
  return Boolean(list?.private && list.openPrivately);
}

/**
 * Whether what is in a list must never go into a normal one: the private windows, and
 * every private list (sealed with its own key).
 */
export function keptPrivate(lists: readonly ListInfo[], listId: ListId): boolean {
  return opensPrivately(lists, listId) || Boolean(lists.find((l) => l.id === listId)?.private);
}

/** The lists kept private (see `keptPrivate`), the private windows among them. */
export function keptPrivateIds(lists: readonly ListInfo[]): Set<ListId> {
  return new Set([PRIVATE_LIST, ...lists.filter((l) => keptPrivate(lists, l.id)).map((l) => l.id)]);
}

/** The three senses of "private" for the lists as they are at the moment of asking. */
export interface ListPrivacy {
  neverStored: (listId: ListId) => boolean;
  opensPrivately: (listId: ListId) => boolean;
  keptPrivate: (listId: ListId) => boolean;
}

/** `ListPrivacy` over lists read anew with every question. */
export function listPrivacy(lists: () => readonly ListInfo[]): ListPrivacy {
  return {
    neverStored,
    opensPrivately: (listId) => opensPrivately(lists(), listId),
    keptPrivate: (listId) => keptPrivate(lists(), listId),
  };
}

/**
 * Whether a browser window is of the kind the windows of a list are: a private window for a list
 * that opens privately, a normal one for any other. Asked before a window is linked to an entry
 * of the list, or put into it.
 */
export function windowFits(
  privacy: Pick<ListPrivacy, 'opensPrivately'>,
  listId: ListId,
  { incognito }: { incognito?: boolean },
): boolean {
  return privacy.opensPrivately(listId) === Boolean(incognito);
}

/** An entry linked to an open browser window. */
export interface WindowInList {
  nodeId: NodeId;
  windowId: number;
  listId: ListId;
}

/**
 * The linked windows that are private while their list does not open privately: a private window
 * is never followed as a window of such a list, or what is opened in it would be stored there.
 * `isPrivate`: undefined where the browser did not say yet; such a window is left as it is. A
 * normal window in a list that opens privately may stay: it is from before that was switched on.
 */
export function privateInNormalList(
  links: Iterable<WindowInList>,
  isPrivate: (windowId: number) => boolean | undefined,
  privacy: Pick<ListPrivacy, 'opensPrivately'>,
): WindowInList[] {
  return [...links].filter(
    ({ windowId, listId }) => isPrivate(windowId) === true && !privacy.opensPrivately(listId),
  );
}

/**
 * The private lists (`keptPrivate`) that entries leave by going, moved or copied, into the
 * list `to`: the lists they are in (`from`) that are kept private and are not `to`, each once.
 * Out of such a list, entries are stored and synced with the list they go to, without the
 * key of the one they left: the user is asked first. Into the private windows nothing is
 * stored, so going there leaves nothing in that sense (that move has its own question).
 */
export function privateListsLeft(
  lists: readonly ListInfo[],
  from: Iterable<ListId>,
  to: ListId,
): ListId[] {
  return privateListsLeftBy((listId) => keptPrivate(lists, listId), from, to);
}

/** `privateListsLeft` with "kept private" as a question (as the background's `Commit` has it). */
function privateListsLeftBy(
  isKeptPrivate: (listId: ListId) => boolean,
  from: Iterable<ListId>,
  to: ListId,
): ListId[] {
  if (neverStored(to)) return [];
  const left = new Set<ListId>();
  for (const listId of from) {
    if (listId !== to && isKeptPrivate(listId)) left.add(listId);
  }
  return [...left];
}

/**
 * What a move or copy of entries from the lists `from` into the list `to` crosses, as its
 * question asks it (`ConfirmAcross` in the tree and in Tab-Bat's small window) and the
 * background needs it said: between private and normal windows (`across`: open entries close
 * and open again, so `reopen`), saved entries into the private windows (`keptNowhere`), and
 * the private lists left (`left`, so `leave`). A copy is a new saved entry: nothing reopens.
 */
export interface MoveCrossing {
  /** Into private windows (from normal ones), or out of them. */
  toPrivate: boolean;
  across: boolean;
  keptNowhere: boolean;
  /** Into or out of the private windows, which keep nothing. */
  ephemeral: boolean;
  left: ListId[];
}

export function moveCrossing(
  lists: readonly ListInfo[],
  from: readonly ListId[],
  to: ListId,
  { copy = false }: { copy?: boolean } = {},
): MoveCrossing {
  const toPrivate = opensPrivately(lists, to);
  const across = !copy && from.some((list) => opensPrivately(lists, list) !== toPrivate);
  // From a saved list that opens privately into the private windows: nothing to reopen, but
  // saved entries become ones kept nowhere.
  const keptNowhere =
    !copy && !across && neverStored(to) && from.some((list) => !neverStored(list));
  return {
    toPrivate,
    across,
    keptNowhere,
    ephemeral: keptNowhere || (across && (neverStored(to) || from.some(neverStored))),
    left: privateListsLeft(lists, from, to),
  };
}

/**
 * The private lists that taking back a step (undo, or redo of an undo) leaves (see
 * `privateListsLeft`): an entry goes back from the list it had after the step (`listsAfter`)
 * into the one it had before (`lists`), if it is still in the list the step left it in (`now`);
 * one that changed its list since stays where it is (decision 0004), so it leaves nothing. What
 * the step took into the private windows with it (`held`) leaves them too, wherever it hangs there
 * by now: its tab closes.
 */
export function privateListsUndoLeaves(
  isKeptPrivate: (listId: ListId) => boolean,
  step: {
    lists: ReadonlyMap<NodeId, ListId>;
    listsAfter: ReadonlyMap<NodeId, ListId>;
    across?: ReadonlyMap<NodeId, { list: ListId; to: ListId }>;
  },
  now: ReadonlyMap<NodeId, TreeNode>,
): ListId[] {
  const left = new Set<ListId>();
  for (const [id, after] of step.listsAfter) {
    const before = step.lists.get(id);
    if (before === undefined || !now.has(id) || listOf(now, id) !== after) continue;
    for (const listId of privateListsLeftBy(isKeptPrivate, [after], before)) left.add(listId);
  }
  // Also what only hangs below what the step moved.
  for (const [id, { list, to }] of step.across ?? []) {
    if (!now.has(id) || listOf(now, id) !== to) continue;
    for (const listId of privateListsLeftBy(isKeptPrivate, [to], list)) left.add(listId);
  }
  return [...left];
}

/** One entry of a move to the end of a list (see `movesIntoList`). */
export interface MoveIntoList {
  id: NodeId;
  /** Between private and normal windows: what is open of it closes and opens again. */
  reopen: boolean;
}

/**
 * What a move of the entries `ids` to the end of the list `to` does with each, in their
 * order: an entry whose windows change between private and normal windows (`opensPrivately`)
 * has to close and open again; any other just moves and stays open as it is. Entries already
 * in `to`, gone, or not on the top level are left out: they are not touched. Not so a window in
 * the archive of `to`: it comes back into the list.
 */
export function movesIntoList(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  ids: readonly NodeId[],
  to: ListId,
  opensPrivately: (listId: ListId) => boolean,
): MoveIntoList[] {
  const toPrivate = opensPrivately(to);
  const seen = new Set<NodeId>();
  const moves: MoveIntoList[] = [];
  for (const id of ids) {
    if (seen.has(id) || nodes.get(id)?.parentId !== ROOT_ID) continue;
    seen.add(id);
    const from = listOf(nodes, id);
    if (from === to && !isArchivedWindow(nodes.get(id))) continue;
    moves.push({ id, reopen: opensPrivately(from) !== toPrivate });
  }
  return moves;
}

/**
 * The entries of `ids` from inside windows (tabs with what is below them, groups, notes) that
 * a move or copy to the list `to` puts into one new saved window at the end of that list, in
 * their order: each once, none that goes along with another of `ids` already (below it), and
 * also those already in `to` (put on its head, they want a window of their own there). Each
 * with whether it changes between private and normal windows (see `movesIntoList`).
 */
export function looseIntoList(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  ids: readonly NodeId[],
  to: ListId,
  opensPrivately: (listId: ListId) => boolean,
): MoveIntoList[] {
  const toPrivate = opensPrivately(to);
  const all = new Set(ids);
  const seen = new Set<NodeId>();
  const loose: MoveIntoList[] = [];
  for (const id of ids) {
    const node = nodes.get(id);
    if (seen.has(id) || !node || node.parentId === null || node.parentId === ROOT_ID) continue;
    if (node.type === 'root' || node.type === 'window' || !inWindow(nodes, id, all)) continue;
    seen.add(id);
    loose.push({ id, reopen: opensPrivately(listOf(nodes, id)) !== toPrivate });
  }
  return loose;
}

/**
 * Whether an entry is inside a window, and none of the entries above it is in `others`
 * (then it goes along with that one). A damaged tree whose parents go round has no window.
 */
function inWindow(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  id: NodeId,
  others: ReadonlySet<NodeId>,
): boolean {
  let node = nodes.get(nodes.get(id)?.parentId ?? '');
  for (let steps = 0; node && steps <= nodes.size; steps++) {
    if (others.has(node.id)) return false;
    if (node.type === 'window') return true;
    node = node.parentId === null ? undefined : nodes.get(node.parentId);
  }
  return false;
}

/**
 * The text of the last copy out of a list kept private, with the lists it came from: kept by
 * the tree view in memory only, never stored, sent or logged. The clipboard carries no mark of
 * where its text came from (decision 0016), so a paste is matched by its text.
 */
export interface PrivateCopy {
  text: string;
  from: ListId[];
}

/** Line ends as the clipboard may change them (Windows), and space at the end left out. */
function sameText(text: string): string {
  return text.replace(/\r\n?/g, '\n').trimEnd();
}

/**
 * What to remember of a copy (see `PrivateCopy`): only when some of the lists it came from is
 * kept private, else nothing.
 */
export function privateCopyOf(
  lists: readonly ListInfo[],
  text: string,
  from: Iterable<ListId>,
): PrivateCopy | undefined {
  const kept = [...new Set(from)].filter((listId) => keptPrivate(lists, listId));
  return kept.length > 0 ? { text: sameText(text), from: kept } : undefined;
}

/**
 * The private lists a paste of `text` into the list `to` leaves (see `privateListsLeft`):
 * those of the last private copy when the text is still the one copied, none for text copied
 * elsewhere. Where the paste goes is unknown (`to` undefined): all of them, as a question too
 * many is better than entries out of a private list without one.
 */
export function privateListsPasteLeaves(
  lists: readonly ListInfo[],
  copied: PrivateCopy | undefined,
  text: string,
  to: ListId | undefined,
): ListId[] {
  if (!copied || copied.text !== sameText(text)) return [];
  if (to === undefined) return copied.from.filter((listId) => keptPrivate(lists, listId));
  return privateListsLeft(lists, copied.from, to);
}

/**
 * The lists whose windows were private windows before a change of the lists and are not
 * any more (made public, or set to open in normal windows), and that are still there.
 */
export function stoppedOpeningPrivately(
  before: readonly ListInfo[],
  after: readonly ListInfo[],
): ListId[] {
  return after
    .map((list) => list.id)
    .filter((id) => opensPrivately(before, id) && !opensPrivately(after, id));
}

/** An entry whose list changed between kept private and normal. */
export interface Crossing {
  id: NodeId;
  from: ListId;
  to: ListId;
}

/**
 * The entries whose list changed between private and normal (`isPrivate`, in the sense of
 * `keptPrivate`): those of `changes.previous` that were in a list then (`changes.lists`) and
 * are still in the tree (`next`), in another list of the other kind. Entries below one that
 * moved follow it without changing themselves, so only the one that moved is named. New and
 * deleted entries do not cross. Ordered from the top level down, so that putting back the
 * outer one first can settle the inner ones.
 */
export function crossings(
  changes: Pick<TreeChanges, 'previous' | 'lists'>,
  next: ReadonlyMap<NodeId, TreeNode>,
  isPrivate: (listId: ListId) => boolean,
): Crossing[] {
  const found: Crossing[] = [];
  for (const [id, before] of changes.previous) {
    if (id === ROOT_ID || before === null || !next.has(id)) continue;
    const from = changes.lists.get(id);
    if (from === undefined) continue;
    const to = listOf(next, id);
    if (from === to || isPrivate(from) === isPrivate(to)) continue;
    found.push({ id, from, to });
  }
  return outerFirst(found, next);
}

/**
 * Entries that are in another list than `wanted` says, those not in the tree left out, from
 * the top level down (see `putBack`).
 */
export function notInList(
  wanted: ReadonlyMap<NodeId, ListId>,
  next: ReadonlyMap<NodeId, TreeNode>,
): Crossing[] {
  const found: Crossing[] = [];
  for (const [id, from] of wanted) {
    if (!next.has(id)) continue;
    const to = listOf(next, id);
    if (to !== from) found.push({ id, from, to });
  }
  return outerFirst(found, next);
}

function outerFirst(found: Crossing[], next: ReadonlyMap<NodeId, TreeNode>): Crossing[] {
  return found
    .map((crossing) => ({ crossing, depth: depthOf(next, crossing.id) }))
    .sort((a, b) => a.depth - b.depth)
    .map((entry) => entry.crossing);
}

function depthOf(nodes: ReadonlyMap<NodeId, TreeNode>, id: NodeId): number {
  let depth = 0;
  const seen = new Set<NodeId>();
  let node = nodes.get(id);
  while (node && node.parentId !== null && node.parentId !== ROOT_ID && !seen.has(node.id)) {
    seen.add(node.id);
    depth++;
    node = nodes.get(node.parentId);
  }
  return depth;
}

/**
 * Puts entries that crossed without leave back into the lists they came from, with what is
 * below them: on the top level if they were there (or are windows), else below their old
 * parent if that is still in that list, else in a new saved window "found again" of that
 * list (one per list). Never deletes anything.
 */
export function putBack(
  tree: Tree,
  found: readonly Crossing[],
  previous: ReadonlyMap<NodeId, TreeNode | null>,
  rescue: { id: () => NodeId; now: number },
): void {
  const rescues = new Map<ListId, NodeId>();
  for (const crossing of found) {
    const node = tree.get(crossing.id);
    if (!node || listOf(tree.map, node.id) === crossing.from) continue;
    const before = previous.get(node.id);
    if (before?.parentId === ROOT_ID || node.type === 'window' || node.type === 'separator') {
      if (node.parentId !== ROOT_ID) tree.move(node.id, ROOT_ID);
      tree.update(node.id, { listId: crossing.from });
      continue;
    }
    const parent = before?.parentId ? tree.get(before.parentId) : undefined;
    if (
      parent &&
      parent.id !== ROOT_ID &&
      listOf(tree.map, parent.id) === crossing.from &&
      !tree.descendantsOf(node.id).some((below) => below.id === parent.id)
    ) {
      const index = previous.get(parent.id)?.children.indexOf(node.id) ?? -1;
      const room = parent.children.filter((id) => id !== node.id).length;
      tree.move(node.id, parent.id, index < 0 ? undefined : Math.min(index, room));
      continue;
    }
    let windowId = rescues.get(crossing.from);
    if (windowId === undefined) {
      windowId = rescue.id();
      rescues.set(crossing.from, windowId);
      tree.insert(
        {
          id: windowId,
          type: 'window',
          chromeWindowId: null,
          createdAt: rescue.now,
          name: t.background.foundAgain,
          listId: crossing.from,
        },
        ROOT_ID,
      );
    }
    tree.move(node.id, windowId);
  }
}

/**
 * What may be stored of a tree's changes (`changes`), and what the filter holds once they
 * are (`held`): its memory moves only with `stored`, after the write went through.
 */
export interface StorableChanges {
  readonly changes: TreeChanges;
  readonly held: ReadonlySet<NodeId>;
}

export class PrivateFilter {
  /**
   * Nodes kept out of the database, so that they are stored whole once they come out. As
   * the database has it: changed only once a write went through (`stored`), so that a write
   * that failed is worked out the same way again when it is tried again (with everything
   * below an entry that moved in or out, also what did not change itself).
   */
  private held = new Set<NodeId>();
  /** Counts the changes that touched the never-stored lists (see `version`). */
  private touched = 0;
  /** The never-stored lists' entries on the top level, as the root had them last. */
  private top = '[]';

  constructor(private readonly ephemeral: (listId: ListId) => boolean = neverStored) {}

  /** Nodes that were private before (taken back from the session after a restart). */
  hold(ids: Iterable<NodeId>): void {
    for (const id of ids) this.held.add(id);
  }

  /** Whether a node in the tree belongs to a list that is never stored. */
  isHeld(tree: Tree, id: NodeId): boolean {
    return tree.get(id) !== undefined && this.ephemeral(listOf(tree.map, id));
  }

  /**
   * Goes up whenever changes taken through `storable` touch the never-stored lists: what
   * is kept of them elsewhere (the session's memory) is written again only then, not with
   * every change of the tree.
   */
  get version(): number {
    return this.touched;
  }

  /** Whether changes touch a node of the never-stored lists, or which of them are on top. */
  private touches(tree: Tree, changes: TreeChanges): boolean {
    let touches = changes.deletes.some((id) => this.held.has(id));
    for (const node of changes.upserts) {
      if (node.id === ROOT_ID) {
        const top = JSON.stringify(node.children.filter((id) => this.isHeld(tree, id)));
        if (top !== this.top) touches = true;
        this.top = top;
      } else if (!touches && (this.held.has(node.id) || this.isHeld(tree, node.id))) {
        touches = true;
      }
    }
    return touches;
  }

  /**
   * The changes as they may be stored, and what is held once they are. Changes nothing of
   * what the filter holds: `stored` does, after the write.
   */
  storable(tree: Tree, changes: TreeChanges): StorableChanges {
    if (this.touches(tree, changes)) this.touched++;
    const held = new Set(this.held);
    const upserts = new Map<NodeId, TreeNode>();
    const deletes = new Set(changes.deletes);
    const add = (node: TreeNode) => {
      if (node.id === ROOT_ID) {
        upserts.set(node.id, {
          ...node,
          children: node.children.filter((id) => !this.isHeld(tree, id)),
        });
      } else {
        upserts.set(node.id, node);
      }
    };
    for (const node of changes.upserts) {
      if (node.id !== ROOT_ID && this.isHeld(tree, node.id)) {
        // Gone private just now: everything below it leaves the database too, also what
        // did not change itself (the tabs of an open window of a deleted private list).
        if (!held.has(node.id)) {
          for (const below of tree.descendantsOf(node.id)) {
            held.add(below.id);
            upserts.delete(below.id);
            deletes.add(below.id);
          }
        }
        held.add(node.id);
        upserts.delete(node.id);
        deletes.add(node.id);
        continue;
      }
      add(node);
      if (held.delete(node.id)) {
        // Out of the private list: everything below it was never stored.
        for (const below of tree.descendantsOf(node.id)) {
          held.delete(below.id);
          if (!upserts.has(below.id)) add(below);
        }
      }
    }
    for (const id of changes.deletes) held.delete(id);
    // A node below one that went private: its own change goes nowhere either.
    for (const id of [...upserts.keys()]) {
      if (id !== ROOT_ID && this.isHeld(tree, id)) {
        upserts.delete(id);
        deletes.add(id);
        held.add(id);
      }
    }
    // An entry on the top level gone in or come out: the root as stored names it, or no
    // longer, also when the root's own children did not change.
    const root = tree.get(ROOT_ID);
    if (
      root &&
      !upserts.has(ROOT_ID) &&
      root.children.some((id) => held.has(id) !== this.held.has(id))
    ) {
      add(root);
    }
    return {
      changes: { ...changes, upserts: [...upserts.values()], deletes: [...deletes] },
      held,
    };
  }

  /** Whether `storable`'s changes take entries out of the database into the held lists. */
  letsGo(written: StorableChanges): boolean {
    return [...written.held].some((id) => !this.held.has(id));
  }

  /** `storable`'s changes are in the database: what they leave out is held from now on. */
  stored(written: StorableChanges): void {
    this.held = new Set(written.held);
  }

  /** The nodes of the never-stored lists, to keep them in the session's memory. */
  heldNodes(tree: Tree): TreeNode[] {
    return (tree.get(ROOT_ID)?.children ?? [])
      .filter((id) => this.isHeld(tree, id))
      .flatMap((id) => [tree.require(id), ...tree.descendantsOf(id)]);
  }

  /** The nodes of the tree that may be stored (backups, exports). */
  storableNodes(tree: Tree, nodes: Iterable<TreeNode>): TreeNode[] {
    return [...nodes].flatMap((node) => {
      if (node.id === ROOT_ID) {
        return [{ ...node, children: node.children.filter((id) => !this.isHeld(tree, id)) }];
      }
      return this.isHeld(tree, node.id) ? [] : [node];
    });
  }
}
