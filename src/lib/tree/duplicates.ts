/**
 * Duplicate tabs: the same address in several places of the tree. Which addresses
 * count as the same, which entry of a group to keep, and what goes.
 */
import { isKeptIn } from './archive';
import { windowLabel } from './labels';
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
}

/**
 * The address as compared: without the anchor `#…`, optionally without the query; the
 * host in lower case and an empty path as `/` (the browser's URL does both). Addresses it
 * cannot read are compared as they are, without the anchor.
 */
export function sameAddressKey(url: string, { withQuery }: DuplicateOptions): string {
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
  lastUsed?: number;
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
 * window") before not, then the one used last, then the first in the tree.
 */
export function suggestKeep(tabs: readonly DuplicateTab[]): NodeId {
  const rank = (tab: DuplicateTab) => [
    tab.stays ? 1 : 0,
    tab.open ? 1 : 0,
    tab.marked ? 1 : 0,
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
 * (a shared or private one) because another list has the address.
 */
export function findDuplicates(nodes: Nodes, options: DuplicateOptions): DuplicateGroup[] {
  const byKey = new Map<string, DuplicateTab[]>();
  for (const windowId of nodes.get(ROOT_ID)?.children ?? []) {
    const window = nodes.get(windowId);
    if (window?.type !== 'window' || window.archivedAt !== undefined) continue;
    const listId = window.listId ?? MAIN_LIST;
    if (neverStored(listId)) continue;
    const label = windowLabel(nodes, window as WindowNode);
    // A saved window stays as it is; an open one only if it is kept when closed.
    const stays =
      (window as WindowNode).chromeWindowId === null ||
      staysWhenClosed(nodes, window as WindowNode);
    // One step after another (no recursion), in tree order.
    const stack = [...window.children].reverse();
    while (stack.length > 0) {
      const node = nodes.get(stack.pop()!);
      if (!node) continue;
      stack.push(...[...node.children].reverse());
      if (node.type !== 'tab' || node.url === '') continue;
      const tab = node as TabNode;
      const key = `${listId}|${sameAddressKey(tab.url, options)}`;
      const open = tab.chromeTabId !== null;
      const entry: DuplicateTab = {
        id: tab.id,
        title: tab.title,
        url: tab.url,
        windowId: window.id,
        windowLabel: label,
        open,
        stays,
        marked: isKeptIn(tab, window),
        lastUsed: lastUsedOf(tab),
      };
      const group = byKey.get(key);
      if (group) group.push(entry);
      else byKey.set(key, [entry]);
    }
  }
  return [...byKey]
    .filter(([, tabs]) => tabs.length > 1)
    .map(([key, tabs]) => ({ key, tabs, keep: suggestKeep(tabs) }));
}

/** Chosen instead of an entry: none of the group stays (except marked ones). */
export const KEEP_NONE = '';

/**
 * What goes when the chosen groups are cleaned up: every entry but the one kept (all with
 * `KEEP_NONE`). Marked entries (a note, a favourite, "Open with the window") stay, so that
 * nothing the user put there is lost unseen.
 */
export function duplicatesToRemove(
  groups: readonly DuplicateGroup[],
  chosen: ReadonlyMap<string, NodeId>,
): NodeId[] {
  const remove: NodeId[] = [];
  for (const group of groups) {
    const keep = chosen.get(group.key);
    if (keep === undefined) continue;
    for (const tab of group.tabs) if (tab.id !== keep && !tab.marked) remove.push(tab.id);
  }
  return remove;
}
