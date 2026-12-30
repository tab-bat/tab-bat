/**
 * Duplicate tabs: the same address in several places of the tree. Which addresses
 * count as the same, which entry of a group to keep, and what goes.
 */
import { isNodeId, isRecord } from '../guards';
import { isKeptIn } from './archive';
import { windowLabel } from './labels';
import { isBlankPage } from './new-tab';
import { neverStored } from './private-list';
import { staysWhenClosed } from './start-windows';
import {
  MAIN_LIST,
  ROOT_ID,
  type NodeId,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from './types';
import { lastUsedOf } from './cleanup';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

export interface DuplicateOptions {
  /** Whether `?…` counts too; off, `page?a=1` and `page?a=2` are the same. */
  withQuery: boolean;
  /** Only within these windows; without it, everywhere. */
  within?: DuplicateFilter;
}

/** Duplicates of some windows only. Windows of different lists are still compared apart. */
export interface DuplicateFilter {
  windowIds: readonly NodeId[];
  /** Also the copies in the other windows of the same list, of every address they have. */
  others: boolean;
}

/**
 * The address as compared: without the anchor `#…`, optionally without the query; the
 * host in lower case and an empty path as `/` (the browser's URL does both). Addresses it
 * cannot read are compared as they are, without the anchor.
 */
export function sameAddressKey(
  url: string,
  { withQuery }: Pick<DuplicateOptions, 'withQuery'>,
): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // ignore: not an address: compared as it is, without the anchor.
    return url.split('#')[0]!;
  }
  parsed.hash = '';
  if (!withQuery) parsed.search = '';
  return parsed.href;
}

/**
 * What an address is found by, here and for a tab that is in a window already
 * (`already-there.ts`); none for a new tab or blank page, of which any window may have several.
 */
export function countedKey(
  url: string,
  options: Pick<DuplicateOptions, 'withQuery'> = { withQuery: true },
): string | undefined {
  return isBlankPage(url) ? undefined : sameAddressKey(url, options);
}

/** One entry of a group of duplicates. */
export interface DuplicateTab {
  id: NodeId;
  title: string;
  url: string;
  windowId: NodeId;
  windowLabel: string;
  open: boolean;
  /**
   * In a window that stays: a saved one, or a kept (named or favourite) one. An open
   * unnamed window goes to the archive when it closes, and the archive empties itself.
   */
  stays: boolean;
  /**
   * A note, a favourite mark or "Open with the window" where that counts (`isKeptIn`):
   * something the user put there on purpose.
   */
  marked: boolean;
  /** In a window worked tab by tab: it carries the reading mark, or waits in the queue. */
  upNext: boolean;
  lastUsed?: number;
  /** Which tab of its window it is, counted from 1 in the order of the tree. */
  place: number;
  /** The tab or tab group it is below, if any. */
  below?: { type: 'tab' | 'group'; title: string };
  /** In one of the windows of the filter (without one, false). */
  chosen: boolean;
}

export interface DuplicateGroup {
  key: string;
  /** In the order of the tree. */
  tabs: DuplicateTab[];
  /** The entry suggested to keep. */
  keep: NodeId;
}

/**
 * The entry to keep: one that stays when its window closes before one that does not (keep
 * when in doubt), then open before saved, marked (`isKeptIn`: note, favourite, "Open with the
 * window") before not, then the one with the reading mark or a place in the queue, then the
 * one used last, then the first in the tree.
 */
export function suggestKeep(tabs: readonly DuplicateTab[]): NodeId {
  const rank = (tab: DuplicateTab) => [
    tab.stays ? 1 : 0,
    tab.open ? 1 : 0,
    tab.marked ? 1 : 0,
    tab.upNext ? 1 : 0,
    tab.lastUsed ?? -1,
  ];
  let best = tabs[0]!;
  for (const tab of tabs.slice(1)) {
    const [a, b] = [rank(tab), rank(best)];
    const i = a.findIndex((value, index) => value !== b[index]);
    if (i >= 0 && a[i]! > b[i]!) best = tab;
  }
  return best.id;
}

/**
 * The groups of tabs with the same address within one list, in the order of their first
 * entry in the tree. Archived windows do not count: the archive empties itself. Neither do
 * the private windows: kept nowhere, they would be suggested to keep over a saved entry.
 * Lists are compared each on its own, so that clean-up never removes an entry of one list
 * (a shared or private one) because another list has the address. With `within`, only what
 * its windows hold, or with `others` the addresses they hold.
 */
export function findDuplicates(nodes: Nodes, options: DuplicateOptions): DuplicateGroup[] {
  const { within } = options;
  const byKey = new Map<string, DuplicateTab[]>();
  for (const { key, tab } of comparedTabs(nodes, options)) {
    if (within && !within.others && !tab.chosen) continue;
    const group = byKey.get(key);
    if (group) group.push(tab);
    else byKey.set(key, [tab]);
  }
  return [...byKey]
    .filter(([, tabs]) => tabs.length > 1 && (!within || tabs.some((tab) => tab.chosen)))
    .map(([key, tabs]) => ({ key, tabs, keep: suggestKeep(tabs) }));
}

/** Every tab that is compared, with the key its duplicates share, in the order of the tree. */
function comparedTabs(
  nodes: Nodes,
  options: DuplicateOptions,
): { key: string; tab: DuplicateTab }[] {
  const chosen = new Set(options.within?.windowIds);
  const found: { key: string; tab: DuplicateTab }[] = [];
  for (const windowId of nodes.get(ROOT_ID)?.children ?? []) {
    const window = nodes.get(windowId);
    if (!canHoldDuplicates(window)) continue;
    const listId = window.listId ?? MAIN_LIST;
    const label = windowLabel(nodes, window);
    // A saved window stays as it is; an open one only if it is kept when closed.
    const stays = window.chromeWindowId === null || staysWhenClosed(nodes, window);
    let place = 0;
    // One step after another (no recursion), in tree order.
    const stack = [...window.children].reverse();
    while (stack.length > 0) {
      const node = nodes.get(stack.pop()!);
      if (!node) continue;
      stack.push(...[...node.children].reverse());
      if (node.type !== 'tab') continue;
      place++;
      const key = countedKey(node.url, options);
      if (key === undefined) continue;
      const below = placedBelow(nodes, node);
      found.push({
        key: `${listId}|${key}`,
        tab: {
          id: node.id,
          title: node.title,
          url: node.url,
          windowId: window.id,
          windowLabel: label,
          open: node.chromeTabId !== null,
          stays,
          marked: isKeptIn(node, window),
          upNext:
            window.nextOnClose !== undefined &&
            (node.readingMark === true || node.queueOrder !== undefined),
          lastUsed: lastUsedOf(node),
          place,
          ...(below ? { below } : {}),
          chosen: chosen.has(window.id),
        },
      });
    }
  }
  return found;
}

/**
 * Whether duplicates are looked for in a window: not in the archive, which empties itself, nor
 * in the private windows, which are kept nowhere.
 */
export function canHoldDuplicates(node: TreeNode | undefined): node is WindowNode {
  return (
    node?.type === 'window' &&
    node.archivedAt === undefined &&
    !neverStored(node.listId ?? MAIN_LIST)
  );
}

/** The next tab or tab group above a tab in its window. */
function placedBelow(nodes: Nodes, tab: TabNode): DuplicateTab['below'] {
  let node = nodes.get(tab.parentId ?? '');
  while (node && node.type !== 'window') {
    if (node.type === 'tab') return { type: 'tab', title: node.title || node.url };
    if (node.type === 'group') return { type: 'group', title: node.title ?? '' };
    node = nodes.get(node.parentId ?? '');
  }
  return undefined;
}

/** A window with duplicates within it, and how many addresses it has more than once. */
export interface WindowWithDuplicates {
  id: NodeId;
  label: string;
  count: number;
}

/** The windows that hold an address more than once, in the order of the tree. */
export function windowsWithDuplicates(
  nodes: Nodes,
  { withQuery }: Pick<DuplicateOptions, 'withQuery'>,
): WindowWithDuplicates[] {
  const windows = new Map<NodeId, { label: string; seen: Map<string, number> }>();
  for (const { key, tab } of comparedTabs(nodes, { withQuery })) {
    let window = windows.get(tab.windowId);
    if (!window) windows.set(tab.windowId, (window = { label: tab.windowLabel, seen: new Map() }));
    window.seen.set(key, (window.seen.get(key) ?? 0) + 1);
  }
  return [...windows].flatMap(([id, { label, seen }]) => {
    const count = [...seen.values()].filter((times) => times > 1).length;
    return count > 0 ? [{ id, label, count }] : [];
  });
}

/** Chosen instead of an entry: none of the group stays (except marked ones). */
export const KEEP_NONE = '';

/**
 * What goes when the chosen groups are cleaned up: every entry but the one kept (all with
 * `KEEP_NONE`). Marked entries (a note, a favourite, "Open with the window") stay, so that
 * nothing the user put there is lost unseen. A group without its chosen entry (gone, or on
 * another page by now) stays as it is: with it, no copy at all would be left.
 */
export function duplicatesToRemove(
  groups: readonly DuplicateGroup[],
  chosen: ReadonlyMap<string, NodeId>,
): NodeId[] {
  const remove: NodeId[] = [];
  for (const group of groups) {
    const keep = chosen.get(group.key);
    if (keep === undefined) continue;
    if (keep !== KEEP_NONE && !group.tabs.some((tab) => tab.id === keep)) continue;
    for (const tab of group.tabs) if (tab.id !== keep && !tab.marked) remove.push(tab.id);
  }
  return remove;
}

/** What the clean-up asks to be removed: how it looked, what it keeps, what it showed as going. */
export interface DuplicateRequest extends DuplicateOptions {
  /** Per address (the key of its group) the entry that stays, or `KEEP_NONE`. */
  keep: readonly (readonly [key: string, keep: NodeId])[];
  /** The entries shown as going: nothing else goes. */
  remove: readonly NodeId[];
}

/**
 * What of a request goes, by the tree as it is now: only entries shown as going that are
 * still duplicates of one that stays, by the same rules. One that got a note, went on to
 * another page or lost its last copy meanwhile stays.
 */
export function duplicatesStillGoing(nodes: Nodes, request: DuplicateRequest): NodeId[] {
  const shown = new Set(request.remove);
  return duplicatesToRemove(findDuplicates(nodes, request), new Map(request.keep)).filter((id) =>
    shown.has(id),
  );
}

/**
 * A request as a view sent it, or undefined for one that is none. Windows that are no windows
 * never make it one without a filter, which would reach further than what was shown.
 */
export function duplicateRequestOf(value: unknown): DuplicateRequest | undefined {
  if (!isRecord(value) || typeof value.withQuery !== 'boolean') return undefined;
  const { withQuery, within, keep, remove } = value;
  if (!Array.isArray(keep) || !keep.every(isChoice)) return undefined;
  if (!Array.isArray(remove) || !remove.every(isNodeId)) return undefined;
  if (within === undefined) return { withQuery, keep, remove };
  if (!isRecord(within) || typeof within.others !== 'boolean') return undefined;
  const { windowIds, others } = within;
  if (!Array.isArray(windowIds) || !windowIds.every(isNodeId)) return undefined;
  return { withQuery, within: { windowIds, others }, keep, remove };
}

function isChoice(value: unknown): value is [string, NodeId] {
  if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== 'string') return false;
  return value[1] === KEEP_NONE || isNodeId(value[1]);
}
