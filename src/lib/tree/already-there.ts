/**
 * Whether a tab that comes into a window is there already: the same address (as "Duplicate
 * tabs" compares it, `sameAddressKey` with what follows the ?) on another tab of that window, open
 * or saved, at any depth and in any tab group. Other windows do not count, nor do new tab and
 * blank pages. The one that was there before is the older one: it stays with its place and its
 * marks, and what the user put on the other goes to it. Pure.
 */
import { sameAddressKey } from './duplicates';
import { isBlankPage } from './new-tab';
import { tabsInOrder } from './next-tab';
import { windowOf } from './rules';
import { ROOT_ID, type NodeId, type TabNode, type TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** What an address is found by; none for a page that never counts. */
export function countedKey(url: string): string | undefined {
  return url === '' || isBlankPage(url) ? undefined : sameAddressKey(url, { withQuery: true });
}

/** Two tabs whose addresses count as the same. */
export function sameTab(a: TreeNode | undefined, b: TreeNode | undefined): boolean {
  if (a?.type !== 'tab' || b?.type !== 'tab') return false;
  const key = countedKey(a.url);
  return key !== undefined && key === countedKey(b.url);
}

/** A tab that came into a window, and the one that was there. */
export interface Twice {
  added: NodeId;
  older: NodeId;
}

/** What came into a window and was there already. */
export interface CameTwice {
  windowId: NodeId;
  /** How many tabs came into windows. */
  came: number;
  /** One for each of them that was there. */
  twice: Twice[];
  /** How often the window has the address of the first of them now. */
  times: number;
}

/** The window each tab is in. */
export function windowsOfTabs(nodes: Nodes): Map<NodeId, NodeId> {
  const windows = new Map<NodeId, NodeId>();
  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    if (nodes.get(id)?.type !== 'window') continue;
    for (const tab of tabsInOrder(nodes, id)) windows.set(tab.id, id);
  }
  return windows;
}

/** Of several, the one with the very same address (also after the #), else the first. */
function oldest(tabs: readonly TabNode[], url: string): TabNode | undefined {
  return tabs.find((tab) => tab.url === url) ?? tabs[0];
}

/** The tabs of a window by what their addresses are found by. */
function byKey(tabs: readonly TabNode[]): Map<string, TabNode[]> {
  const found = new Map<string, TabNode[]>();
  for (const tab of tabs) {
    const key = countedKey(tab.url);
    if (key === undefined) continue;
    const same = found.get(key);
    if (same) same.push(tab);
    else found.set(key, [tab]);
  }
  return found;
}

/**
 * What came into a window since `before` (`windowsOfTabs`) and was there already. A tab that
 * moved within its window did not come into it. `meant`: a tab the user copied within a window,
 * which is no duplicate by mistake.
 */
export function cameTwice(
  nodes: Nodes,
  before: ReadonlyMap<NodeId, NodeId>,
  meant: (windowId: NodeId, url: string) => boolean = () => false,
): CameTwice | undefined {
  let came = 0;
  const twice: Twice[] = [];
  let first: { windowId: NodeId; times: number } | undefined;
  for (const windowId of nodes.get(ROOT_ID)?.children ?? []) {
    if (nodes.get(windowId)?.type !== 'window') continue;
    const tabs = tabsInOrder(nodes, windowId);
    const added = tabs.filter((tab) => before.get(tab.id) !== windowId);
    if (added.length === 0) continue;
    came += added.length;
    const there = byKey(tabs.filter((tab) => before.get(tab.id) === windowId));
    for (const tab of added) {
      const key = countedKey(tab.url);
      const same = key === undefined ? [] : (there.get(key) ?? []);
      const older = oldest(same, tab.url);
      if (!older || meant(windowId, tab.url)) continue;
      twice.push({ added: tab.id, older: older.id });
      first ??= { windowId, times: tabs.filter((one) => countedKey(one.url) === key).length };
    }
  }
  return first && { ...first, came, twice };
}

/** The tabs of an entry (itself and below it) and which of them a window has already. */
export function wouldBeTwice(
  nodes: Nodes,
  entryId: NodeId,
  windowId: NodeId,
): { tabs: NodeId[]; twice: Twice[] } {
  const own: TabNode[] = [];
  const stack = [entryId];
  while (stack.length > 0) {
    const node = nodes.get(stack.pop()!);
    if (!node) continue;
    if (node.type === 'tab') own.push(node);
    stack.push(...[...node.children].reverse());
  }
  const tabs = own.map((tab) => tab.id);
  const there = tabsInOrder(nodes, windowId);
  // In that window already: moved within it.
  if (there.some((tab) => tab.id === entryId)) return { tabs, twice: [] };
  const found = byKey(there);
  const twice = own.flatMap((tab) => {
    const key = countedKey(tab.url);
    const older = key === undefined ? undefined : oldest(found.get(key) ?? [], tab.url);
    return older ? [{ added: tab.id, older: older.id }] : [];
  });
  return { tabs, twice };
}

/** The tab of a window that has an address already. */
export function tabWithAddress(nodes: Nodes, windowId: NodeId, url: string): TabNode | undefined {
  const key = countedKey(url);
  if (key === undefined) return undefined;
  return oldest(byKey(tabsInOrder(nodes, windowId)).get(key) ?? [], url);
}

/** The place of a tab among those of its window, counted from 1. */
export function placeOf(nodes: Nodes, windowId: NodeId, id: NodeId): { at: number; of: number } {
  const tabs = tabsInOrder(nodes, windowId);
  return { at: tabs.findIndex((tab) => tab.id === id) + 1, of: tabs.length };
}

/**
 * Two addresses that count as the same but differ after the #, to show both; without the
 * protocol, which is the same.
 */
export function differingAnchors(
  here: string,
  there: string,
): { here: string; there: string } | undefined {
  if (here === there) return undefined;
  const [a, b] = [here, there].map((url) => url.split('#').slice(1).join('#'));
  if (a === b) return undefined;
  const short = (url: string) => url.replace(/^https?:\/\//, '');
  return { here: short(here), there: short(there) };
}

/**
 * What the older tab gets so that nothing the user put on the one that goes is lost: its note,
 * its star and "Open with the window". `both-notes`: each has a note of its own, so both stay.
 */
export function marksForOlder(
  added: TabNode,
  older: TabNode,
): Partial<Pick<TabNode, 'note' | 'favoriteAt' | 'startTab'>> | 'both-notes' {
  if (added.note && older.note && added.note !== older.note) return 'both-notes';
  return {
    ...(added.note && !older.note ? { note: added.note } : {}),
    ...(added.favoriteAt !== undefined && older.favoriteAt === undefined
      ? { favoriteAt: added.favoriteAt }
      : {}),
    ...(added.startTab && !older.startTab ? { startTab: true } : {}),
  };
}

/** What a view's message can bring into a window: tabs moved, copied, pasted or dropped. */
const BRINGS_IN: ReadonlySet<string> = new Set(['move', 'copy', 'paste', 'move-to-target']);

type Asked = { type: string; messages?: readonly Asked[] } & Record<string, unknown>;

/** Whether a view's message can bring tabs into a window of the tree. */
export function bringsTabsIn(message: { type: string }): boolean {
  const { type, messages } = message as Asked;
  return BRINGS_IN.has(type) || (messages?.some(bringsTabsIn) ?? false);
}

/**
 * The tabs a message copies within a window, on the tree before it runs: what the user means to
 * have twice. A copied entry by its addresses, pasted text by the windows it was copied from.
 */
export function meantTwice(
  nodes: Nodes,
  message: { type: string },
): (windowId: NodeId, url: string) => boolean {
  const copied = new Set<string>();
  const from = new Set<unknown>();
  const look = (one: { type: string }): void => {
    const { type, messages, nodeId, targetId, from: windows } = one as Asked;
    messages?.forEach(look);
    if (type === 'paste' && Array.isArray(windows)) for (const id of windows) from.add(id);
    if (type !== 'copy') return;
    const windowId = windowOf(nodes, nodeId as NodeId)?.id;
    if (windowId === undefined || windowOf(nodes, targetId as NodeId)?.id !== windowId) return;
    for (const url of addressesIn(nodes, nodeId as NodeId)) {
      copied.add(`${windowId} ${countedKey(url)}`);
    }
  };
  look(message);
  return (windowId, url) => from.has(windowId) || copied.has(`${windowId} ${countedKey(url)}`);
}

function addressesIn(nodes: Nodes, id: NodeId): string[] {
  const node = nodes.get(id);
  if (!node) return [];
  const below = node.children.flatMap((child) => addressesIn(nodes, child));
  return node.type === 'tab' ? [node.url, ...below] : below;
}
