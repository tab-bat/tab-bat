/**
 * What of a saved window opened in a private window ("Open in a private window"), and which of
 * its entries stand for which tabs once that window closed ("Update the entry"). Not every
 * entry opens there: a window that opens one by one opens in part, and some addresses open in
 * no private window. Only an entry known to have opened there can count as closed there.
 * Pure; `TreeSync.updateSavedWindow` applies it.
 */
import { isNodeId, isRecord } from '../guards';
import { fnv1a } from './ghost';
import type { NodeId, TabNode } from './types';

/**
 * An entry that opened in a private window, and the browser's tab it opened as. Kept in the
 * session's memory, so without an address: a print of it (a short hash) tells whether the
 * entry still is the page that opened.
 */
export interface OpenedPrivately {
  id: NodeId;
  tabId: number;
  print: string;
}

/** A tab of the closed private window. */
export interface PrivatelyOpenTab {
  id: number;
  url: string;
}

export function isOpenedPrivately(value: unknown): value is OpenedPrivately {
  return (
    isRecord(value) &&
    isNodeId(value.id) &&
    Number.isSafeInteger(value.tabId) &&
    typeof value.print === 'string'
  );
}

/**
 * The entries with the tabs the browser says it opened for them, in the order asked for. Empty
 * when it does not name one tab for each address: then no entry is known to have opened.
 */
export function openedPrivately(
  entries: readonly Pick<TabNode, 'id' | 'url'>[],
  tabs: readonly { id?: number }[] | undefined,
): OpenedPrivately[] {
  if (tabs?.length !== entries.length) return [];
  return entries.flatMap(({ id, url }, i) => {
    const tabId = tabs[i]!.id;
    return tabId === undefined ? [] : [{ id, tabId, print: fnv1a(url) }];
  });
}

/**
 * Which saved entry each tab stands for, and which entries' tabs are gone.
 * - The tab an entry opened as is that entry's, wherever it went since.
 * - Any other tab takes an entry of the same address, first one whose own tab is gone.
 * - Gone are only entries that opened there and no tab stands for. One that shows another
 *   address than it opened with was changed since: it counts as not opened.
 */
export function matchOpened(
  entries: readonly TabNode[],
  tabs: readonly PrivatelyOpenTab[],
  opened: readonly OpenedPrivately[],
): { entryOf: Map<number, NodeId>; gone: NodeId[] } {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const known = opened.filter(({ id, print }) => {
    const entry = byId.get(id);
    return entry !== undefined && fnv1a(entry.url) === print;
  });
  const entryOfTab = new Map(known.map(({ id, tabId }) => [tabId, id]));
  const entryOf = new Map<number, NodeId>();
  const taken = new Set<NodeId>();
  const take = (tab: PrivatelyOpenTab, id: NodeId) => {
    entryOf.set(tab.id, id);
    taken.add(id);
  };
  for (const tab of tabs) {
    const id = entryOfTab.get(tab.id);
    if (id !== undefined && !taken.has(id)) take(tab, id);
  }
  const knownIds = new Set(known.map(({ id }) => id));
  const byAddress = [
    ...entries.filter(({ id }) => knownIds.has(id)),
    ...entries.filter(({ id }) => !knownIds.has(id)),
  ];
  for (const tab of tabs) {
    if (entryOf.has(tab.id)) continue;
    const match = byAddress.find(({ id, url }) => !taken.has(id) && url === tab.url);
    if (match) take(tab, match.id);
  }
  return { entryOf, gone: [...knownIds].filter((id) => !taken.has(id)) };
}
