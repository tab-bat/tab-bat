/**
 * What the tree's context menu offers: built from the tree and the entry as a
 * pure function, so that it can be tested; ContextMenu.svelte shows it. The items' `run`
 * calls the client, which sends to the background.
 */
import { isMac } from '@/lib/platform';
import { openOptions } from '@/lib/options-link';
import { tabsOf, windowLabel } from '@/lib/tree/labels';
import {
  DEFAULT_LINK_RECENT,
  groupsOf,
  linkTarget,
  offersTarget,
  parseLinkRecent,
  targetLabel,
  targetMoves,
  targetSections,
  usedTargetsOf,
  type TargetItem,
} from '@/lib/tree/link-targets';
import { listOf, listTargets, wholeList } from '@/lib/tree/lists';
import {
  canSortWindows,
  KEEP_ORDER,
  SORT_WINDOWS_BYS,
  type SortOrder,
  type SortScope,
} from '@/lib/tree/sort-windows';
import { titleTargets } from '@/lib/tree/page-title';
import { keptPrivate, neverStored } from '@/lib/tree/private-list';
import { oneByOneOpens } from '@/lib/tree/open-window';
import { canKeepInList, canOpenAtStart } from '@/lib/tree/start-windows';
import { canHoldDuplicates } from '@/lib/tree/duplicates';
import { closesKept } from '@/lib/tree/tree-actions';
import { windowOf } from '@/lib/tree/rules';
import { canOpenNext, hasQueue, queuePlace, queueWindowOf, type QueueMove } from '@/lib/tree/queue';
import { canOpenWithWindow } from '@/lib/tree/start-tabs';
import { tabsToUnload } from '@/lib/tree/discard';
import {
  canBeFavorite,
  isArchivedWindow,
  isOpen,
  PRIVATE_LIST,
  ROOT_ID,
  SECTION_COLORS,
  type ListId,
  type NodeId,
  type SectionColor,
  type TreeNode,
  type WindowNode,
} from '@/lib/tree/types';
import { t } from '@/lib/i18n';
import type { TreeClient } from './tree-client.svelte';

export interface MenuItem {
  label: string;
  run: () => void;
  danger?: boolean;
  /** Keeps the menu open, for items that switch to another list, and for a switch. */
  stay?: boolean;
  /** A switch, and whether it is on: shown with a check mark, choosing it turns it. */
  checked?: boolean;
  /** A colour sample in front of the label. */
  color?: SectionColor;
  /** The key that does the same, shown on the right. */
  key?: string;
  /**
   * Shown but not usable; `hint` says why, under the label (it may also stand under an entry
   * that can be chosen). The keys still reach it, so that
   * the reason is read out, too; choosing it does nothing.
   */
  disabled?: boolean;
  hint?: string;
}
type Item = MenuItem;

/**
 * The menus are split into groups by lines, always in this order, so that things
 * are in the same place for every kind of entry: open and show, arrange, properties,
 * insert, copy, and closing and deleting at the bottom. Groups may be empty.
 */
export type MenuGroups = MenuItem[][];
type Groups = MenuGroups;

/**
 * A list of choices the menu shows instead of its entries (merge into, colours …). Below
 * "Move ›": the open windows (`moveOpen`), and a window's groups (`moveIn:<from>:<window>`,
 * `from` the list it was opened in, to go back to).
 */
export type Choosing =
  | 'merge'
  | 'color'
  | 'insert'
  | 'move'
  | 'moveOpen'
  | `moveIn:${'move' | 'moveOpen'}:${NodeId}`
  | 'copyTo'
  | 'moveAll'
  | 'copyAll'
  | 'sort'
  | 'tabByTab'
  | 'queue'
  | undefined;

/** What the menu needs from the tree view. */
export type MenuClient = Omit<
  Pick<
    TreeClient,
    | 'nodes'
    | 'windowLabel'
    | 'collapsedLists'
    | 'send'
    | 'open'
    | 'openMany'
    | 'openLoad'
    | 'saveAndClose'
    | 'closesOthers'
    | 'closeOthers'
    | 'archivable'
    | 'moveToArchive'
    | 'takeFromArchive'
    | 'delete'
    | 'isOpen'
    | 'selectedFor'
    | 'targetsFor'
    | 'splitPartners'
    | 'sectionWindows'
    | 'lastOpenTabs'
    | 'canFlatten'
    | 'worksThrough'
    | 'askQueuePlace'
    | 'groupOf'
    | 'tabsIn'
    | 'startMoving'
    | 'moveToEdge'
    | 'groupTabs'
    | 'mergeWindows'
    | 'toggleFavorite'
    | 'toggleLocked'
    | 'isGhost'
    | 'setKeptInList'
    | 'copyTree'
    | 'copyAsCode'
    | 'copyAddress'
    | 'copyAddresses'
    | 'startRename'
    | 'insertBelow'
    | 'insertAbove'
    | 'startSectionAt'
    | 'toggleSectionHeading'
    | 'openLastOpen'
    | 'flatten'
    | 'toggleList'
    | 'activeLists'
    | 'listLabel'
    | 'moveToList'
    | 'moveToTarget'
    | 'findMoveTarget'
    | 'findDuplicates'
    | 'sortFavoritesFirst'
    | 'setSortFavoritesFirst'
    | 'usedTargets'
    | 'recentTargets'
  >,
  'nodes'
> & { nodes: ReadonlyMap<NodeId, TreeNode> };

export interface MenuOptions {
  choosing: Choosing;
  choose(choosing: Choosing): void;
  /**
   * Whether private windows can be opened: with the right to them; Chrome opens
   * them without it, too (unseen by Tab-Bat), Firefox does not.
   */
  privateAllowed: boolean;
  /** Chrome's split view; Firefox has none. */
  canSplit: boolean;
}

/**
 * "Open at start" for the entries that can carry it, or "Don't open at start" if all of them
 * carry it already; nothing if none of them can. The mark is the choice: marked windows open
 * at every browser start.
 */
function openAtStartItems(client: MenuClient, ids: NodeId[]): Item[] {
  const markable = ids.filter((id) => canOpenAtStart(client.nodes, id));
  if (markable.length === 0) return [];
  const marked = markable.filter((id) => {
    const node = client.nodes.get(id);
    return (node?.type === 'window' || node?.type === 'separator') && node.openAtStart;
  });
  const on = marked.length < markable.length;
  return [
    {
      label: on ? t.contextMenu.openAtStart : t.contextMenu.notOpenAtStart,
      run: () => client.send({ type: 'set-open-at-start', nodeIds: markable, on }),
    },
  ];
}

/**
 * "Open with the window" for tabs of windows whose tabs open one by one (`canOpenWithWindow`),
 * or, when all of them are marked, "Don't open with the window".
 */
function openWithWindowItems(client: MenuClient, ids: readonly NodeId[]): Item[] {
  const markable = ids.filter((id) => canOpenWithWindow(client.nodes, id));
  if (markable.length === 0) return [];
  const on = markable.some((id) => {
    const node = client.nodes.get(id);
    return node?.type === 'tab' && !node.startTab;
  });
  return [
    {
      label: on ? t.contextMenu.openWithWindow : t.contextMenu.notOpenWithWindow,
      run: () => client.send({ type: 'set-start-tab', nodeIds: markable, on }),
    },
  ];
}

/**
 * "Get missing titles" for these entries, where a saved tab in or among them shows only its
 * address; not in a list kept private.
 */
function missingTitleItems(client: MenuClient, ids: readonly NodeId[]): Item[] {
  if (titleTargets(client.nodes, ids, titlesOf(client, true)).length === 0) return [];
  return [
    {
      label: t.contextMenu.getMissingTitles,
      run: () => client.send({ type: 'get-titles', nodeIds: [...ids], missing: true }),
    },
  ];
}

/**
 * "Get titles again" for the saved tabs among several selected entries, whatever titles they
 * have; not in a list kept private.
 */
function againTitleItems(client: MenuClient, ids: readonly NodeId[]): Item[] {
  const tabs = ids.filter((id) => client.nodes.get(id)?.type === 'tab');
  if (titleTargets(client.nodes, tabs, titlesOf(client, false)).length === 0) return [];
  return [
    {
      label: t.contextMenu.getTitles,
      run: () => client.send({ type: 'get-titles', nodeIds: tabs }),
    },
  ];
}

const titlesOf = (client: MenuClient, missing: boolean) => ({
  missing,
  keptPrivate: (listId: ListId) => keptPrivate(client.activeLists, listId),
});

/** The way into "Queue ›", for tabs that can wait in the queue of their window. */
function queueEntry(client: MenuClient, ids: readonly NodeId[], o: MenuOptions): Item[] {
  if (!ids.some((id) => queueWindowOf(client.nodes, id))) return [];
  return [{ label: t.contextMenu.queue, stay: true, run: () => o.choose('queue') }];
}

/**
 * "Queue ›": a tab not in the queue opens next or joins it at the end, one in it moves to another
 * place or leaves. Several selected tabs go together, in their order in the window.
 */
function queueItems(client: MenuClient, ids: readonly NodeId[]): Item[][] {
  const text = t.contextMenu;
  const { nodes } = client;
  const tabs = ids.filter((id) => queueWindowOf(nodes, id));
  const item = (label: string, move: QueueMove): Item => ({
    label,
    run: () => client.send({ type: 'queue', nodeIds: tabs, move }),
  });
  if (tabs.length === 0) return [];
  if (tabs.length > 1) {
    return [
      [item(text.openTheseNext, 'next'), item(text.addToQueue, 'end')],
      tabs.some((id) => queuePlace(nodes, id)) ? [item(text.leaveQueue, 'remove')] : [],
    ];
  }
  const id = tabs[0]!;
  const at = queuePlace(nodes, id);
  if (!at) {
    return [
      [
        ...(canOpenNext(nodes, id) ? [item(text.openNext, 'next')] : []),
        item(text.addToQueue, 'end'),
      ],
    ];
  }
  const first = at.place === 1;
  const last = at.place === at.count;
  return [
    [
      ...(first ? [] : [item(text.queueFirst, 'next'), item(text.queueUp, 'up')]),
      ...(last ? [] : [item(text.queueDown, 'down')]),
      ...(at.count > 1
        ? [{ label: text.queueToPlace, run: () => void client.askQueuePlace(id) }]
        : []),
      ...(last ? [] : [item(text.queueLast, 'end')]),
    ],
    [item(text.leaveQueue, 'remove')],
  ];
}

/** "Move back to the list" for the windows of the archive among these entries. */
function fromArchiveItems(client: MenuClient, ids: NodeId[]): Item[] {
  const windows = ids.filter((id) => isArchivedWindow(client.nodes.get(id)));
  if (windows.length === 0) return [];
  return [{ label: t.contextMenu.takeFromArchive, run: () => client.takeFromArchive(windows) }];
}

/**
 * "Keep in the list" for the unnamed windows among the entries (`canKeepInList`) and those
 * opened from the archive, or "Don't keep in the list" when all of them are kept already. A
 * named window stays anyway: nothing for it, unless it came from the archive.
 */
function keepItems(client: MenuClient, ids: readonly NodeId[]): Item[] {
  const windows = ids.filter((id) => canKeepInList(client.nodes, id) || client.isGhost(id));
  if (windows.length === 0) return [];
  const on = windows.some((id) => {
    const node = client.nodes.get(id);
    return node?.type !== 'window' || !node.keepInList || client.isGhost(id);
  });
  return [
    {
      label: on ? t.contextMenu.keepFromArchive : t.contextMenu.notKeepInList,
      run: () => client.setKeptInList(windows, on),
    },
  ];
}

/** "Find duplicate tabs …" for the windows among these entries, compared together. */
function duplicateItems(client: MenuClient, ids: readonly NodeId[]): Item[] {
  const windows = ids.filter((id) => canHoldDuplicates(client.nodes.get(id)));
  if (windows.length === 0) return [];
  return [{ label: t.contextMenu.findDuplicates, run: () => client.findDuplicates(windows) }];
}

/** "Move to the archive" for the windows among these entries that can go there. */
function archiveItems(client: MenuClient, ids: NodeId[]): Item[] {
  const windows = client.archivable(ids);
  if (windows.length === 0) return [];
  return [{ label: t.contextMenu.moveToArchive, run: () => client.moveToArchive(windows) }];
}

/** The keys shown next to the entries. */
function keysText() {
  const keys = t.shortcuts.keys;
  return {
    enter: keys.enter,
    rename: 'F2',
    favorite: 'F',
    copy: isMac ? '⌘C' : `${keys.ctrl}+C`,
    del: isMac ? '⌫' : keys.delete,
    delWithChildren: isMac ? '⇧⌫' : `${keys.shift}+${keys.delete}`,
    // Not on a Mac, whose ⌫ deletes (see lib/shortcuts.ts).
    closeOthers: isMac ? undefined : `${keys.shift}+${keys.backspace}`,
    note: 'N',
    separator: isMac ? '⇧N' : `${keys.shift}+N`,
    collapse: '←',
    expand: '→',
    move: isMac ? '⌘X' : `${keys.ctrl}+X`,
    toStart: isMac ? '⌥⇧⌘←' : `Alt+${keys.shift}+${keys.home}`,
    toEnd: isMac ? '⌥⇧⌘→' : `Alt+${keys.shift}+${keys.end}`,
    lastOpen: isMac ? '⌥Enter' : `Alt+${keys.enter}`,
  };
}
type Keys = ReturnType<typeof keysText>;

/**
 * The menu for an entry or a list's head: its groups of items, empty ones included (the
 * menu leaves them out).
 */
export function menuFor(
  client: MenuClient,
  target: { nodeId: NodeId; listId?: ListId },
  options: MenuOptions,
): MenuGroups {
  if (target.listId !== undefined) return listGroups(client, target.listId, options);
  return nodeGroups(client, target.nodeId, options, keysText());
}

/** The selected entries the menu acts on, if it belongs to a selection of several. */
export function menuSelection(client: MenuClient, nodeId: NodeId): NodeId[] {
  if (!client.nodes.has(nodeId)) return [];
  const each = client.selectedFor(nodeId);
  return each.length > 1 ? each : [];
}

/** Opens entries in a new private window. */
const privateItem = (client: MenuClient, ids: NodeId[], o: MenuOptions): Item => ({
  label: t.contextMenu.openPrivate,
  run: () => client.send({ type: 'open-private', nodeIds: ids }),
  disabled: !o.privateAllowed,
  hint: o.privateAllowed ? undefined : t.contextMenu.openPrivateNotAllowed,
});

/** The way into the list of ways to move. */
const moveEntry = (o: MenuOptions): Item => ({
  label: t.contextMenu.move,
  stay: true,
  run: () => o.choose('move'),
});

/** Moving with a click instead of dragging, or to the start or end of the level. */
function moveItems(client: MenuClient, ids: NodeId[], k: Keys): Item[] {
  const text = t.contextMenu;
  const byClick = { label: text.moveByClick, key: k.move, run: () => client.startMoving(ids) };
  // The archive is sorted by time: no start or end to go to.
  if (ids.every((id) => isArchivedWindow(client.nodes.get(id)))) return [byClick];
  return [
    byClick,
    { label: text.moveToStart, key: k.toStart, run: () => client.moveToEdge(ids, 'start') },
    { label: text.moveToEnd, key: k.toEnd, run: () => client.moveToEdge(ids, 'end') },
  ];
}

/**
 * The lists a window, or selected entries with a window among them, can go to. A section
 * heading or a note alone would go without its windows: for those, none.
 */
function windowTargets(client: MenuClient, ids: NodeId[]) {
  if (!ids.some((id) => client.nodes.get(id)?.type === 'window')) return [];
  return listTargets(client.nodes, ids, client.activeLists);
}

/**
 * Into another list, at its end: the same way as dropping the entries on that list's head
 * (`moveToList`, which asks first where it has to). Only for entries on the top level.
 */
function toListItems(client: MenuClient, ids: NodeId[], copy: boolean): Item[] {
  return windowTargets(client, ids).map((list) => ({
    label: copy ? client.listLabel(list) : t.contextMenu.moveToList(client.listLabel(list)),
    run: () => client.moveToList(ids, list.id, copy),
  }));
}

/**
 * The targets of "Move ›" for tabs and tab groups, below its other entries: those of the
 * browser's "Add link to" (`targetSections`), in its sections and order: used last, favorites,
 * windows that open tabs one by one only, "Open windows ›", "Find a target …". A window with
 * groups opens a list of its own: "(whole window)", then its groups. The window the entries
 * are in is left out (`offersTarget`). A target moves them there as dropping them at its end
 * does (`moveToTarget`). None for anything else (windows, notes, sections).
 */
function moveTargetGroups(client: MenuClient, ids: NodeId[], o: MenuOptions): Item[][] {
  const nodes = client.nodes;
  if (ids.length === 0 || ids.some((id) => !targetMovable(nodes, id))) return [];
  const sections = targetSections(nodes, {
    offered: (target) => offersTarget(nodes, ids, target),
    used: usedTargetsOf(client.usedTargets),
    recentCount: parseLinkRecent(client.recentTargets) ?? DEFAULT_LINK_RECENT,
  });
  const item = (from: 'move' | 'moveOpen', { target, groups }: TargetItem, prefix = ''): Item => {
    const label = `${prefix}${targetLabel(nodes, target, t.treeItem.unnamedGroup)} ${t.linkMenu.tabCount(tabsOf(nodes, target.id).length)}`;
    if (groups.length === 0) return { label, run: () => client.moveToTarget(ids, target.id) };
    return { label: `${label} ›`, stay: true, run: () => o.choose(`moveIn:${from}:${target.id}`) };
  };
  if (o.choosing === 'moveOpen') return [sections.open.map((open) => item('moveOpen', open))];
  return [
    sections.recent.map((recent) => item('move', recent, '↻ ')),
    sections.favorites.map((favorite) => item('move', favorite, '★ ')),
    sections.locked.map((locked) => item('move', locked)),
    sections.open.length > 0
      ? [{ label: `${t.linkMenu.openWindows} ›`, stay: true, run: () => o.choose('moveOpen') }]
      : [],
    [{ label: t.linkMenu.find, run: () => client.findMoveTarget(ids) }],
  ];
}

/** Whether an entry can go to a target of "Move ›" at all: a tab or a tab group. */
function targetMovable(nodes: ReadonlyMap<NodeId, TreeNode>, id: NodeId): boolean {
  const type = nodes.get(id)?.type;
  return type === 'tab' || type === 'group';
}

/** "(whole window)" and the groups of a window, as targets of "Move ›". */
function moveInItems(client: MenuClient, ids: NodeId[], windowId: NodeId): Item[] {
  const nodes = client.nodes;
  const window = linkTarget(nodes, windowId);
  if (window?.type !== 'window') return [];
  const count = (id: NodeId) => t.linkMenu.tabCount(tabsOf(nodes, id).length);
  return [
    { label: t.linkMenu.wholeWindow, run: () => client.moveToTarget(ids, window.id) },
    ...groupsOf(nodes, window)
      .filter((group) => targetMoves(nodes, ids, group.id).length > 0)
      .map((group) => ({
        label: `${group.title || t.treeItem.unnamedGroup} ${count(group.id)}`,
        run: () => client.moveToTarget(ids, group.id),
      })),
  ];
}

/** What a list of choices below "Move ›" says above it: "Open windows", or a window's name. */
export function moveHeading(client: MenuClient, choosing: Choosing): string | undefined {
  if (choosing === 'moveOpen') return t.linkMenu.openWindows;
  const windowId = moveInWindow(choosing);
  const window = windowId === undefined ? undefined : linkTarget(client.nodes, windowId);
  return window ? targetLabel(client.nodes, window, t.treeItem.unnamedGroup) : undefined;
}

/** The window of a `moveIn` list of choices, and the list it was opened in. */
function moveInWindow(choosing: Choosing): NodeId | undefined {
  const match = /^moveIn:(?:move|moveOpen):(.+)$/s.exec(choosing ?? '');
  return match?.[1];
}

/** The way into the lists to copy into, if there is one. */
function copyToListEntry(client: MenuClient, ids: NodeId[], o: MenuOptions): Item[] {
  if (windowTargets(client, ids).length === 0) return [];
  return [{ label: t.contextMenu.copyToList, stay: true, run: () => o.choose('copyTo') }];
}

/** The other windows in the main list (not the archive), as merge targets. */
export function mergeTargetsOf(client: MenuClient, node: TreeNode | undefined): WindowNode[] {
  if (node?.type !== 'window') return [];
  return (client.nodes.get(ROOT_ID)?.children ?? [])
    .map((id) => client.nodes.get(id))
    .filter(
      (w): w is WindowNode =>
        w?.type === 'window' && w.id !== node.id && w.archivedAt === undefined,
    );
}

/**
 * Unloading the entries' tabs (`label`), and the other tabs of their windows, where the
 * background would unload any (see `tabsToUnload`).
 */
function unloadItems(client: MenuClient, ids: NodeId[], label: string): Item[] {
  const items: Item[] = [];
  if (tabsToUnload(client.nodes, ids).tabs.length > 0) {
    items.push({ label, run: () => client.send({ type: 'unload', nodeIds: ids }) });
  }
  if (tabsToUnload(client.nodes, ids, { others: true }).tabs.length > 0) {
    items.push({
      label: t.contextMenu.unloadOthers,
      run: () => client.send({ type: 'unload', nodeIds: ids, others: true }),
    });
  }
  return items;
}

/**
 * Opening saved tabs the other way than the setting for windows says: without loading them
 * (but the active one), or loading them all.
 */
function otherLoadItem(client: MenuClient, open: (unloaded: boolean) => void): Item {
  const unloaded = client.openLoad !== 'unloaded';
  return {
    label: unloaded ? t.contextMenu.openUnloaded : t.contextMenu.openLoaded,
    run: () => open(unloaded),
  };
}

function hasSavedTab(client: MenuClient, nodeId: NodeId): boolean {
  return tabsOf(client.nodes, nodeId).some((tab) => tab.chromeTabId === null);
}

/**
 * Actions on several selected nodes at once: opening, closing and deleting act on each of
 * them (`ids`), moving and copying on the outermost ones (`outerIds`), whose sub-entries
 * go along.
 */
function selectionGroups(
  client: MenuClient,
  ids: NodeId[],
  outerIds: NodeId[],
  o: MenuOptions,
  k: Keys,
): Groups {
  const nodes = outerIds.map((id) => client.nodes.get(id)!).filter(Boolean);
  const each = ids.map((id) => client.nodes.get(id)!).filter(Boolean);
  const windows = nodes.filter((n) => n.type === 'window');
  const tabs = nodes.filter((n) => n.type === 'tab');
  const text = t.contextMenu;
  const show: Item[] = [];
  const arrange: Item[] = [];
  const properties: Item[] = [];
  const copy: Item[] = [];
  const close: Item[] = [];
  if (each.some((n) => (n.type === 'window' || n.type === 'tab') && !client.isOpen(n))) {
    show.push(
      { label: text.open, key: k.enter, run: () => client.openMany(ids) },
      otherLoadItem(client, (unloaded) => client.openMany(ids, { unloaded })),
    );
    // The setting is for windows: saved tabs of open windows open loaded by "Open".
    const savedTabInOpenWindow = each.some(
      (n) =>
        n.type === 'tab' &&
        !client.isOpen(n) &&
        windowOf(client.nodes, n.id)?.chromeWindowId != null,
    );
    if (client.openLoad === 'unloaded' && savedTabInOpenWindow) {
      show.push({
        label: text.openUnloaded,
        run: () => client.openMany(ids, { unloaded: true }),
      });
    }
  }
  const privately = each.filter((n) => n.type === 'window' || n.type === 'tab');
  if (privately.length > 0)
    show.push(
      privateItem(
        client,
        privately.map((n) => n.id),
        o,
      ),
    );
  show.push(...queueEntry(client, ids, o));
  show.push(...unloadItems(client, ids, text.unloadTabs));
  arrange.push(moveEntry(o));
  if (tabs.length > 0) {
    arrange.push(
      {
        label: text.moveToNewWindow,
        run: () => client.send({ type: 'new-window', nodeIds: tabs.map((t) => t.id) }),
      },
      { label: text.groupTogether, run: () => client.groupTabs(outerIds) },
    );
  }
  // Two tabs: side by side in Chrome's split view, or no longer.
  const pair = each.filter((n) => n.type === 'tab');
  if (pair.length === 2 && each.length === 2 && o.canSplit) {
    const [one, other] = pair as [(typeof pair)[0], (typeof pair)[0]];
    arrange.push(
      client.splitPartners(one.id).includes(other.id)
        ? { label: text.unsplit, run: () => client.send({ type: 'unsplit', nodeId: one.id }) }
        : {
            label: text.split,
            run: () => client.send({ type: 'split', nodeIds: [one.id, other.id] }),
          },
    );
  }
  if (windows.length > 1) {
    arrange.push({
      label: text.mergeWindows,
      run: () => client.mergeWindows(windows.map((w) => w.id)),
    });
  }
  arrange.push(...duplicateItems(client, outerIds));
  const markable = each.filter(canBeFavorite);
  if (markable.length > 0) {
    const allFavorites = markable.every((n) => n.favoriteAt !== undefined);
    properties.push({
      label: allFavorites ? text.unmarkFavorites : text.markFavorites,
      key: k.favorite,
      run: () => client.toggleFavorite(ids),
    });
  }
  properties.unshift(...keepItems(client, ids));
  properties.unshift(...fromArchiveItems(client, ids));
  if (windows.length > 0) {
    const allLocked = windows.every((w) => w.locked);
    properties.push({
      label: allLocked ? text.unlockMany : text.lockMany,
      run: () => client.toggleLocked(outerIds),
    });
  }
  properties.push(
    ...openAtStartItems(client, outerIds),
    ...openWithWindowItems(client, ids),
    ...againTitleItems(client, ids),
    ...missingTitleItems(client, ids),
  );
  if (client.tabsIn(outerIds).length > 0) {
    copy.push(
      { label: text.copy, key: k.copy, run: () => void client.copyTree(outerIds) },
      { label: text.copyAsCode, run: () => void client.copyAsCode(outerIds) },
      { label: text.copyAddresses, run: () => void client.copyAddresses(outerIds) },
    );
  }
  copy.push(...copyToListEntry(client, outerIds, o));
  // Del closes what is open and deletes the rest; the menu keeps the two apart.
  const anyOpen = each.some((n) => client.isOpen(n));
  // Private windows are never kept: there is only closing.
  const allPrivate = each.every((n) => neverStored(listOf(client.nodes, n.id)));
  if (each.some((n) => closesKept(client.nodes, n.id))) {
    close.push({ label: text.closeManyKeepSaved, run: () => client.saveAndClose(ids) });
  }
  if (client.closesOthers(ids)) {
    close.push({
      label: text.closeOthersKept,
      key: k.closeOthers,
      run: () => client.closeOthers(ids),
    });
  }
  close.push(...archiveItems(client, ids));
  close.push({
    label: allPrivate ? text.close : text.delete,
    key: anyOpen ? undefined : k.del,
    danger: true,
    run: () => client.delete(ids),
  });
  if (each.some((n) => client.worksThrough(n.id))) {
    close.push({
      label: text.deleteSkipNext,
      danger: true,
      run: () => client.delete(ids, { skipNext: true }),
    });
  }
  return [show, arrange, properties, copy, close];
}

/** The menu of an entry, or of the selection it is part of. */
function nodeGroups(client: MenuClient, id: NodeId, o: MenuOptions, k: Keys): Groups {
  const node = client.nodes.get(id);
  if (!node || node.type === 'root') return [];
  const text = t.contextMenu;
  const back: Item = {
    label: text.back,
    stay: true,
    run: () => o.choose(undefined),
  };
  const selection = menuSelection(client, node.id);
  const outer = selection.length > 0 ? client.targetsFor(node.id) : [];
  const acted = selection.length > 0 ? outer : [node.id];
  if (o.choosing === 'move') {
    return [
      moveItems(client, acted, k),
      toListItems(client, acted, false),
      ...moveTargetGroups(client, acted, o),
      [back],
    ];
  }
  if (o.choosing === 'moveOpen') {
    return [...moveTargetGroups(client, acted, o), [{ ...back, run: () => o.choose('move') }]];
  }
  const inWindow = moveInWindow(o.choosing);
  if (inWindow !== undefined) {
    const from = o.choosing?.startsWith('moveIn:moveOpen:') ? 'moveOpen' : 'move';
    return [moveInItems(client, acted, inWindow), [{ ...back, run: () => o.choose(from) }]];
  }
  if (o.choosing === 'queue') {
    return [...queueItems(client, selection.length > 0 ? selection : [node.id]), [back]];
  }
  if (o.choosing === 'copyTo') return [toListItems(client, acted, true), [back]];
  if (selection.length > 0 && o.choosing !== 'merge') {
    return selectionGroups(client, selection, outer, o, k);
  }
  const mergeTargets = mergeTargetsOf(client, node);
  const nodeId = node.id;
  const open = isOpen(node);
  const send = client.send.bind(client);
  if (o.choosing === 'tabByTab' && node.type === 'window') {
    // Tab by tab: one at random, or the next one after each closed tab.
    const mode = node.nextOnClose;
    return [
      [
        { label: text.openRandomTab, run: () => send({ type: 'open-random-tab', nodeId }) },
        {
          label: `${mode === 'order' ? '✓ ' : ''}${text.nextOnCloseOrder}`,
          run: () =>
            send({ type: 'set-next-on-close', nodeId, mode: mode === 'order' ? null : 'order' }),
        },
        {
          label: `${mode === 'random' ? '✓ ' : ''}${text.nextOnCloseRandom}`,
          run: () =>
            send({
              type: 'set-next-on-close',
              nodeId,
              mode: mode === 'random' ? null : 'random',
            }),
        },
      ],
      [back],
    ];
  }
  if (o.choosing === 'color') {
    return [
      [
        ...SECTION_COLORS.map((color) => ({
          label: text.colors[color],
          color,
          run: () => send({ type: 'set-color', nodeId, color }),
        })),
        ...(node.type === 'group'
          ? []
          : [{ label: text.noColor, run: () => send({ type: 'set-color', nodeId }) }]),
      ],
      [back],
    ];
  }
  if (o.choosing === 'merge') {
    return [
      mergeTargets.map((w) => ({
        label: `${windowLabel(client.nodes, w, client.windowLabel)}${isOpen(w) ? '' : text.savedSuffix}`,
        run: () => client.mergeWindows([w.id, nodeId]),
      })),
      [back],
    ];
  }
  const isSection = node.type === 'separator' && node.parentId === ROOT_ID;
  const archived = isArchivedWindow(node);
  const canSort =
    isSection && canSortIn(client, listOf(client.nodes, nodeId), { sectionId: nodeId });
  if (o.choosing === 'sort' && canSort) {
    return [...sortItems(client, listOf(client.nodes, nodeId), nodeId), [back]];
  }
  if (o.choosing === 'insert') {
    const insert: Item[] = [
      { label: text.insertNote, key: k.note, run: () => client.insertBelow('note', nodeId) },
      { label: text.insertNoteAbove, run: () => client.insertAbove(nodeId) },
      {
        label: text.insertSeparator,
        key: k.separator,
        run: () => client.insertBelow('separator', nodeId),
      },
    ];
    if (node.parentId === ROOT_ID && !isSection && !archived) {
      insert.push({ label: text.newSectionHere, run: () => client.startSectionAt(nodeId) });
    }
    if (node.parentId === ROOT_ID && !archived) {
      insert.push({
        label: text.openNewWindowHere,
        run: () => send({ type: 'new-window-after', afterId: nodeId }),
      });
    }
    return [insert, [back]];
  }

  const show: Item[] = [];
  const arrange: Item[] = [moveEntry(o)];
  const properties: Item[] = [];
  const insert: Item[] = [{ label: text.insert, stay: true, run: () => o.choose('insert') }];
  const copy: Item[] = [];
  const close: Item[] = [];
  const rename = (label: string, key?: string): Item => ({
    label,
    key,
    run: () => client.startRename(nodeId),
  });
  const color: Item = { label: text.color, stay: true, run: () => o.choose('color') };
  const favoriteItem = (on: boolean): Item => ({
    label: on ? text.unmarkFavorite : text.markFavorite,
    key: k.favorite,
    run: () => client.toggleFavorite([nodeId]),
  });

  if (node.type === 'note') {
    properties.push(rename(text.edit, k.rename));
  } else if (node.type === 'group') {
    const tabs = tabsOf(client.nodes, nodeId);
    if (tabs.some((t) => t.chromeTabId === null)) {
      show.push({
        label: open ? text.openRemainingTabs : text.open,
        key: k.enter,
        run: () => client.open(nodeId),
      });
      // Into its open window, behind the active tab.
      if (windowOf(client.nodes, nodeId)?.chromeWindowId != null) {
        show.push({
          label: text.openUnloaded,
          run: () => send({ type: 'restore', nodeId, unloaded: true }),
        });
      }
    } else if (open) {
      show.push({ label: text.show, key: k.enter, run: () => client.open(nodeId) });
    }
    if (open) show.push(...unloadItems(client, [nodeId], text.unloadTabs));
    properties.push(
      rename(text.rename),
      color,
      favoriteItem(node.favoriteAt !== undefined),
      ...missingTitleItems(client, [nodeId]),
    );
  } else if (node.type === 'separator') {
    if (isSection) {
      const windows = client
        .sectionWindows(nodeId)
        .map((id) => client.nodes.get(id)!)
        .filter(Boolean);
      const saved = windows.filter((w) => !client.isOpen(w));
      const opened = windows.filter((w) => client.isOpen(w));
      if (saved.length > 0) {
        show.push({
          label: text.openAllWindows,
          run: () => client.openMany(saved.map((w) => w.id)),
        });
      }
      if (opened.length > 0) {
        show.push({
          label: text.closeAllWindows,
          run: () => client.saveAndClose(opened.map((w) => w.id)),
        });
      }
      if (windows.length > 0) {
        show.push({
          label: node.collapsed ? text.expand : text.collapse,
          key: node.collapsed ? k.expand : k.collapse,
          run: () => send({ type: 'set-collapsed', nodeId, collapsed: !node.collapsed }),
        });
      }
      arrange.push({
        label: text.moveIntoWindowBelow,
        run: () => client.toggleSectionHeading(nodeId),
      });
      if (canSort) {
        arrange.push({ label: text.sortWindows, stay: true, run: () => o.choose('sort') });
      }
    } else if (client.nodes.get(node.parentId ?? '')?.type === 'window') {
      arrange.push({
        label: text.makeSection,
        run: () => client.toggleSectionHeading(nodeId),
      });
    }
    properties.push(rename(isSection ? text.rename : text.changeText, k.rename), color);
    if (isSection) properties.push(favoriteItem(node.favoriteAt !== undefined));
    properties.push(...openAtStartItems(client, [nodeId]));
  } else if (node.type === 'window') {
    if (node.locked) {
      // A locked window never opens as a whole: closed, it opens with its start tabs and,
      // tab by tab, its next tab, which the entry names (`oneByOneOpens`).
      const opens = open ? undefined : oneByOneOpens(client.nodes, nodeId);
      if (open) {
        show.push({
          label: text.bringToFront,
          key: k.enter,
          run: () => send({ type: 'activate', nodeId }),
        });
      } else if (opens && (opens.opens === 'next' || opens.opens === 'random' || opens.start)) {
        show.push({
          label:
            opens.opens === 'next'
              ? text.openWithNext
              : opens.opens === 'random'
                ? text.openWithRandom
                : opens.start === 'pinned'
                  ? text.openPinned
                  : text.openStartTabs,
          key: k.enter,
          run: () => send({ type: 'restore', nodeId }),
        });
      }
    } else if (open && hasSavedTab(client, nodeId)) {
      show.push(
        { label: text.openAllTabs, run: () => send({ type: 'open-all-tabs', nodeId }) },
        otherLoadItem(client, (unloaded) => send({ type: 'open-all-tabs', nodeId, unloaded })),
        { label: text.bringToFrontOnly, run: () => send({ type: 'activate', nodeId }) },
      );
    } else if (open) {
      show.push({
        label: text.bringToFront,
        key: k.enter,
        run: () => send({ type: 'activate', nodeId }),
      });
    } else {
      show.push(
        { label: text.open, key: k.enter, run: () => send({ type: 'restore', nodeId }) },
        otherLoadItem(client, (unloaded) => send({ type: 'restore', nodeId, unloaded })),
      );
    }
    const lastOpen = client.lastOpenTabs(nodeId).length;
    if (lastOpen > 0 && lastOpen < tabsOf(client.nodes, nodeId).length) {
      show.push({
        label: text.openLastOpen(lastOpen),
        key: k.lastOpen,
        run: () => client.openLastOpen(nodeId),
      });
    }
    show.push(privateItem(client, [nodeId], o));
    if (open) show.push(...unloadItems(client, [nodeId], text.unloadTabs));
    if (open) {
      show.push({
        label: text.newTabInWindow,
        run: () => send({ type: 'new-tab', windowNodeId: nodeId }),
      });
    }
    if (mergeTargets.length > 0) {
      arrange.push({
        label: text.mergeWith,
        stay: true,
        run: () => o.choose('merge'),
      });
    }
    arrange.push(...duplicateItems(client, [nodeId]));
    // Opened from the archive, closing would send it back: keeping it comes first then.
    const ghost = client.isGhost(nodeId);
    properties.push(
      rename(text.rename, k.rename),
      ...(ghost ? [] : keepItems(client, [nodeId])),
      {
        label: node.favoriteAt !== undefined ? text.unmarkFavorite : text.markFavorite,
        key: k.favorite,
        run: () => client.toggleFavorite([nodeId]),
      },
      {
        label: node.locked ? text.unlock : text.lock,
        run: () => client.toggleLocked([nodeId]),
      },
      ...openAtStartItems(client, [nodeId]),
      ...missingTitleItems(client, [nodeId]),
    );
    if (ghost) properties.unshift(...keepItems(client, [nodeId]));
    properties.unshift(...fromArchiveItems(client, [nodeId]));
    // Tab by tab: rarely used, so behind one entry.
    properties.push({
      label: text.tabByTab,
      stay: true,
      run: () => o.choose('tabByTab'),
    });
    if (hasQueue(client.nodes, nodeId)) {
      properties.push({
        label: text.clearQueue,
        run: () => send({ type: 'clear-queue', nodeId }),
      });
    }
  } else if (node.type === 'tab') {
    show.push(
      open
        ? { label: text.show, key: k.enter, run: () => send({ type: 'activate', nodeId }) }
        : { label: text.open, key: k.enter, run: () => send({ type: 'restore', nodeId }) },
      privateItem(client, [nodeId], o),
    );
    // Tab by tab: whether this saved tab opens next, or waits in the queue.
    show.push(...queueEntry(client, [nodeId], o));
    // Into its open window, behind the active tab.
    if (!open && windowOf(client.nodes, nodeId)?.chromeWindowId != null) {
      show.push({
        label: text.openUnloaded,
        run: () => send({ type: 'restore', nodeId, unloaded: true }),
      });
    }
    if (open) {
      show.push({
        label: text.newTabBelow,
        run: () => send({ type: 'new-tab-below', nodeId }),
      });
    }
    arrange.push({
      label: text.moveToNewWindow,
      run: () => send({ type: 'new-window', nodeIds: [nodeId] }),
    });
    if (client.groupOf(nodeId) === undefined) {
      arrange.push({ label: text.addToNewGroup, run: () => client.groupTabs([nodeId]) });
    }
    if (client.splitPartners(nodeId).length > 0) {
      arrange.push({ label: text.unsplit, run: () => send({ type: 'unsplit', nodeId }) });
    }
    // Sound: for the keyboard too, as the speaker in the row is no button.
    if (open && (node.audible || node.muted)) {
      show.push({
        label: node.muted ? text.unmute : text.mute,
        run: () => send({ type: 'set-muted', nodeId, muted: !node.muted }),
      });
    }
    // The active tab is shown, but not usable: the user sees it, so it stays loaded.
    if (open && node.active && !node.discarded) {
      show.push({
        label: text.unloadTab,
        disabled: true,
        hint: text.unloadActiveHint,
        run: () => undefined,
      });
    }
    if (open) show.push(...unloadItems(client, [nodeId], text.unloadTab));
    // Pinned: an open tab in the browser, a saved one when it opens again.
    arrange.push({
      label: node.pinned ? text.unpin : text.pin,
      run: () => send({ type: 'set-pinned', nodeId, pinned: !node.pinned }),
    });
    properties.push(
      rename(node.note ? text.editTabNote : text.addTabNote, k.rename),
      favoriteItem(node.favoriteAt !== undefined),
      ...openWithWindowItems(client, [nodeId]),
    );
    if (titleTargets(client.nodes, [nodeId], titlesOf(client, false)).length > 0) {
      properties.push({
        label: text.getTitle,
        run: () => send({ type: 'get-titles', nodeIds: [nodeId] }),
      });
    }
    copy.push({
      label: text.copyAddress,
      run: () => void client.copyAddress(nodeId),
    });
  }
  if (
    (node.type === 'window' || node.type === 'group' || node.type === 'tab') &&
    client.canFlatten(nodeId)
  ) {
    arrange.push({ label: text.flatten, run: () => client.flatten(nodeId) });
  }
  if (node.children.length > 0 && !isSection) {
    show.push({
      label: node.collapsed ? text.expand : text.collapse,
      key: node.collapsed ? k.expand : k.collapse,
      run: () => send({ type: 'set-collapsed', nodeId, collapsed: !node.collapsed }),
    });
  }
  copy.push(
    { label: text.copy, key: k.copy, run: () => void client.copyTree([nodeId]) },
    { label: text.copyAsCode, run: () => void client.copyAsCode([nodeId]) },
    ...copyToListEntry(client, [nodeId], o),
  );
  // Private windows are never kept: closing one deletes it.
  const keeps = closesKept(client.nodes, nodeId);
  if (keeps) {
    close.push({
      label: text.closeKeepSaved,
      key: k.del,
      run: () => send({ type: 'save-close', nodeId }),
    });
  }
  if (client.closesOthers([nodeId])) {
    close.push({
      label: text.closeOthersKept,
      key: k.closeOthers,
      run: () => client.closeOthers([nodeId]),
    });
  }
  close.push(...archiveItems(client, [nodeId]));
  close.push({
    label:
      node.type === 'group'
        ? text.ungroup
        : open
          ? keeps
            ? text.closeAndDelete
            : text.close
          : isSection && client.sectionWindows(nodeId).length > 0
            ? text.dissolveSection
            : text.delete,
    key: open || node.type === 'group' ? undefined : k.del,
    danger: node.type !== 'group',
    run: () => send({ type: 'delete', nodeId }),
  });
  // Tab by tab: done with it, but no next one now.
  if (client.worksThrough(nodeId)) {
    close.push({
      label: text.deleteSkipNext,
      danger: true,
      run: () => send({ type: 'delete', nodeId, skipNext: true }),
    });
  }
  if (
    (node.type === 'tab' || node.type === 'note' || node.type === 'group') &&
    node.children.length > 0
  ) {
    close.push({
      label:
        node.type === 'tab'
          ? text.deleteWithSubtabs
          : node.type === 'group'
            ? text.deleteGroupWithTabs
            : text.deleteWithChildren,
      key: k.delWithChildren,
      danger: true,
      run: () => send({ type: 'delete', nodeId, withChildren: true }),
    });
  }
  return [show, arrange, properties, insert, copy, close];
}

/**
 * "Sort windows ›" of a list's head or a section heading: only in an active list (not a
 * read-only one, not the private windows), and only with two windows or more to put in
 * order. Unlike "Move all windows to ›" it needs no other list.
 */
function canSortIn(client: MenuClient, listId: ListId, scope: SortScope): boolean {
  return (
    client.activeLists.some((list) => list.id === listId) && canSortWindows(client.nodes, scope)
  );
}

/**
 * The orders "Sort windows ›" offers, each in both directions as entries of their own (a
 * modifier key on the click would be reached by neither the keys nor a screen reader); each
 * sorts once. One group per order, so the two directions stand together. Below them the
 * switch that puts the favorites first with every order, and the groups alone, which need it.
 * That entry is there while the switch is off too, greyed, and says the same under its label
 * then as later: were the menu to grow or shrink with the switch, one that opens upwards would
 * move, and a second click would sort instead of turning the switch back.
 */
function sortItems(client: MenuClient, listId: ListId, sectionId?: NodeId): Groups {
  const text = t.contextMenu;
  const labels = {
    name: [text.sortByName, text.sortByNameReversed],
    tabs: [text.sortByTabs, text.sortByTabsReversed],
    used: [text.sortByUsed, text.sortByUsedReversed],
  };
  const favoritesFirst = client.sortFavoritesFirst;
  const sort = (by: SortOrder, reversed = false) =>
    client.send({
      type: 'sort-windows',
      listId,
      by,
      ...(reversed ? { reversed } : {}),
      ...(favoritesFirst ? { favoritesFirst } : {}),
      ...(sectionId !== undefined ? { sectionId } : {}),
    });
  const orders: Groups = SORT_WINDOWS_BYS.map((by) =>
    [false, true].map((reversed) => ({
      label: labels[by][reversed ? 1 : 0]!,
      run: () => sort(by, reversed),
    })),
  );
  const groups: Item[] = [
    {
      label: text.sortFavoritesFirst,
      checked: favoritesFirst,
      stay: true,
      run: () => client.setSortFavoritesFirst(!favoritesFirst),
    },
    {
      label: text.sortKeepOrder,
      disabled: !favoritesFirst,
      hint: text.sortKeepOrderHint,
      run: () => sort(KEEP_ORDER),
    },
  ];
  return [...orders, groups];
}

/** The menu of a list's head. */
export function listGroups(client: MenuClient, listId: ListId, o: MenuOptions): Groups {
  const text = t.contextMenu;
  const collapsed = client.collapsedLists.includes(listId);
  // All its windows into another list, as if all were dropped on that list's head. Only
  // for an active list: a read-only one stays as it is, and the private windows have
  // "Keep all" (moving them would close and open them again).
  const all = client.activeLists.some((list) => list.id === listId)
    ? wholeList(client.nodes, listId)
    : [];
  const targetLists = windowTargets(client, all);
  const canMove = targetLists.length > 0;
  const back: Item = { label: text.back, stay: true, run: () => o.choose(undefined) };
  const canSort = canSortIn(client, listId, { listId });
  if (canSort && o.choosing === 'sort') return [...sortItems(client, listId), [back]];
  if (canMove && (o.choosing === 'moveAll' || o.choosing === 'copyAll')) {
    // Only the names: the heading says what happens.
    const copy = o.choosing === 'copyAll';
    const targets = targetLists.map((list) => ({
      label: client.listLabel(list),
      run: () => client.moveToList(all, list.id, copy),
    }));
    return [targets, [back]];
  }
  const moveAll: Item[] = canMove
    ? [{ label: text.moveAllWindows, stay: true, run: () => o.choose('moveAll') }]
    : [];
  const copyAll: Item[] = canMove
    ? [{ label: text.copyAllWindows, stay: true, run: () => o.choose('copyAll') }]
    : [];
  // The private windows: take them all into a list, or close them all.
  const privateItems =
    listId === PRIVATE_LIST
      ? [
          {
            label: t.privateWindows.adoptAll,
            run: () => client.send({ type: 'private-adopt', windows: [] }),
          },
        ]
      : [];
  // Closing them all at the bottom, as everywhere.
  const closeAll =
    listId === PRIVATE_LIST
      ? [
          [
            {
              label: t.privateWindows.closeAll,
              danger: true,
              run: () => client.send({ type: 'private-close' }),
            },
          ],
        ]
      : [];
  return [
    [
      {
        label: listId === PRIVATE_LIST ? text.newPrivateWindow : text.newWindowInList,
        run: () => client.send({ type: 'new-window-in-list', listId }),
      },
      ...privateItems,
    ],
    [
      {
        label: collapsed ? text.expand : text.collapse,
        run: () => client.toggleList(listId),
      },
      ...moveAll,
      ...(canSort ? [{ label: text.sortWindows, stay: true, run: () => o.choose('sort') }] : []),
      { label: text.listSettings, run: () => void openOptions('lists') },
    ],
    copyAll,
    ...closeAll,
  ];
}
