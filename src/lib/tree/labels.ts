import { t } from '../i18n';
import type { NodeId, TabNode, TreeNode, WindowNode } from './types';

/** All tabs below a node, including nested ones and those in groups or below notes, in tree order. */
export function tabsOf(nodes: ReadonlyMap<NodeId, TreeNode>, id: NodeId): TabNode[] {
  const tabs: TabNode[] = [];
  const visit = (ids: NodeId[]) => {
    for (const childId of ids) {
      const child = nodes.get(childId);
      if (child?.type === 'tab') tabs.push(child);
      if (child?.type === 'tab' || child?.type === 'note' || child?.type === 'group') {
        visit(child.children);
      }
    }
  };
  visit(nodes.get(id)?.children ?? []);
  return tabs;
}

/**
 * How unnamed windows are labelled: after the sites in them (the default), with their
 * icons (in the list; elsewhere as sites), or after the active tab as before.
 */
export type WindowLabelMode = 'domains' | 'favicons' | 'active-tab';

/** What a label needs of a tab: saved and open ones, private ones, other computers' ones. */
export interface LabelTab {
  url: string;
  title?: string;
  active?: boolean;
}

/** The host of a web address without a leading www., or undefined for other addresses. */
export function hostOf(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
    return parsed.hostname.replace(/^www\./, '') || undefined;
  } catch {
    // ignore: not an address: no host.
    return undefined;
  }
}

/**
 * The sites of tabs, each once, the most frequent first (ties in tab order), with the first
 * tab of each, e.g. to show its icon.
 */
export function sitesOf<T extends LabelTab>(tabs: T[]): { host: string; tab: T }[] {
  const sites = new Map<string, { host: string; tab: T; count: number }>();
  for (const tab of tabs) {
    const host = hostOf(tab.url);
    if (!host) continue;
    const site = sites.get(host);
    if (site) site.count++;
    else sites.set(host, { host, tab, count: 1 });
  }
  // Map keeps the order of first appearance; a stable sort keeps it among equals.
  return [...sites.values()]
    .sort((a, b) => b.count - a.count)
    .map(({ host, tab }) => ({ host, tab }));
}

/** How many sites a label names before "+n". */
const SITES_SHOWN = 2;

/** "github.com · svelte.dev +2", or undefined if no tab is a web page. */
export function sitesLabel(tabs: LabelTab[]): string | undefined {
  const hosts = sitesOf(tabs).map((site) => site.host);
  if (hosts.length === 0) return undefined;
  const shown = hosts.slice(0, SITES_SHOWN).join(' · ');
  return hosts.length > SITES_SHOWN ? `${shown} +${hosts.length - SITES_SHOWN}` : shown;
}

/**
 * All sites of a window, one per line with their number of tabs, for the tooltip of a
 * label that names only the first two.
 */
export function sitesList(tabs: LabelTab[]): string | undefined {
  const counts = new Map<string, number>();
  for (const tab of tabs) {
    const host = hostOf(tab.url);
    if (host) counts.set(host, (counts.get(host) ?? 0) + 1);
  }
  if (counts.size === 0) return undefined;
  return sitesOf(tabs)
    .map(({ host }) => {
      const count = counts.get(host)!;
      return count > 1 ? `${host} (${count})` : host;
    })
    .join('\n');
}

/**
 * The label of an unnamed window: its sites, or (as chosen, and when no tab is a web page)
 * its active or first tab.
 */
export function autoWindowLabel(tabs: LabelTab[], mode: WindowLabelMode = 'domains'): string {
  const active = (tabs.find((tab) => tab.active) ?? tabs[0])?.title || undefined;
  if (mode !== 'active-tab') {
    const sites = sitesLabel(tabs);
    if (sites) return sites;
  }
  return active ?? t.background.window;
}

/** The name of a window, or its automatic label. */
export function windowLabel(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  window: WindowNode,
  mode: WindowLabelMode = 'domains',
): string {
  return window.name ?? autoWindowLabel(tabsOf(nodes, window.id), mode);
}
