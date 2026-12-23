/**
 * Unloading (discarding) open tabs, and opening saved ones without loading them: which tabs
 * an action takes, decided on the tree as plain data.
 */
import { isNewTabPage } from './new-tab';
import { windowOf } from './rules';
import { tabsOf } from './labels';
import { opensWithWindow } from './start-tabs';
import type { OpenLoadMode } from '../settings';
import type { NodeId, TabNode, TreeNode, WindowNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/** The tabs an unload takes, and how many it leaves loaded on purpose. */
export interface UnloadChoice {
  /** The tab entries to unload, in tree order. */
  tabs: TabNode[];
  /** Left loaded: the active tab of a window, which the user sees. */
  active: number;
  /** Left loaded: tabs that play sound, unless a single tab was asked for. */
  audible: number;
}

/** The open tabs an entry stands for: a tab itself, the open tabs of a window or group. */
function openTabsOf(nodes: Nodes, id: NodeId): TabNode[] {
  const node = nodes.get(id);
  if (node?.type === 'tab') return [node];
  if (node?.type === 'window' || node?.type === 'group') return tabsOf(nodes, id);
  return [];
}

/**
 * Which open tabs to unload for these entries: a tab itself, the tabs of a window or group,
 * or with `others` the other tabs of their windows. Already unloaded and saved tabs are left
 * out; so is the active tab of a window, which the user sees (Chrome refuses it in a window
 * in front, Firefox ignores it), and in more than one tab those that play sound, which would
 * fall silent. A tab that plays sound unloads when it is asked for alone. Pinned tabs unload
 * like the others: they stay in their place and load when they come to the front.
 */
export function tabsToUnload(
  nodes: Nodes,
  ids: readonly NodeId[],
  { others = false }: { others?: boolean } = {},
): UnloadChoice {
  const named = new Set(ids.flatMap((id) => openTabsOf(nodes, id)).map((tab) => tab.id));
  let candidates: TabNode[];
  if (others) {
    const windows = new Set(ids.flatMap((id) => windowOf(nodes, id)?.id ?? []));
    candidates = [...windows]
      .flatMap((windowId) => tabsOf(nodes, windowId))
      .filter((tab) => !named.has(tab.id));
  } else {
    candidates = [...named].map((id) => nodes.get(id) as TabNode);
  }
  const open = candidates.filter((tab) => tab.chromeTabId !== null && !tab.discarded);
  const alone = !others && ids.length === 1 && nodes.get(ids[0]!)?.type === 'tab';
  const choice: UnloadChoice = { tabs: [], active: 0, audible: 0 };
  for (const tab of open) {
    if (tab.active) choice.active++;
    else if (tab.audible && !alone) choice.audible++;
    else choice.tabs.push(tab);
  }
  return choice;
}

/**
 * Whether a saved tab can open without loading: an address on the web (Firefox refuses to
 * open a new tab page, `about:` and `file:` addresses unloaded), not pinned (Firefox refuses
 * that too), and not the tab that comes to the front, which the browser loads anyway.
 */
export function opensUnloaded(tab: Pick<TabNode, 'url' | 'pinned'>, front: boolean): boolean {
  return !front && !tab.pinned && !isNewTabPage(tab.url) && /^https?:/i.test(tab.url);
}

/**
 * Which tabs of a window load when it opens: every tab (`all`), only the one that comes to the
 * front (`front`), or that one and the tabs marked "Open with the window" where the mark
 * counts (`front-and-marked`). What cannot open unloaded loads in any case (`opensUnloaded`).
 */
export type WindowLoads = 'all' | 'front' | 'front-and-marked';

/**
 * Which tabs load when a window opens: as the user asked for this opening (`asked`: "Open
 * without loading" true, "Open and load all tabs" false), which goes before the settings and
 * takes the marked tabs too; else as the settings say.
 */
export function windowLoads(
  asked: boolean | undefined,
  { openLoad, loadMarked }: { openLoad: OpenLoadMode; loadMarked: boolean },
): WindowLoads {
  if (asked !== undefined) return asked ? 'front' : 'all';
  if (openLoad !== 'unloaded') return 'all';
  return loadMarked ? 'front-and-marked' : 'front';
}

/**
 * Whether a tab stays unloaded when its window opens, `front`: it is the one that comes to
 * the front. Anything but the two choices that leave tabs unloaded loads it.
 */
export function staysUnloaded(
  tab: Pick<TabNode, 'url' | 'pinned' | 'startTab'>,
  window: Pick<WindowNode, 'locked' | 'nextOnClose'> | undefined,
  loads: WindowLoads,
  front: boolean,
): boolean {
  if (loads !== 'front' && loads !== 'front-and-marked') return false;
  if (loads === 'front-and-marked' && opensWithWindow(tab, window)) return false;
  return opensUnloaded(tab, front);
}

/**
 * Whether the browser knows a new tab's address, so that it can load the page after it was
 * unloaded: Chrome reports none (or `about:blank`) until the page starts to come in, only a
 * pending one.
 */
export function hasAddress(tab: { url?: string }): boolean {
  return !!tab.url && tab.url !== 'about:blank';
}
