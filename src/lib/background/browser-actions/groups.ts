/**
 * The browser actions on tab groups and split views: the browser's groups brought in line
 * with the tree, and split views kept together across Tab-Bat's own moves.
 */
import { browser } from 'wxt/browser';
import { errorForLog } from '../../diagnostics';
import { t } from '../../i18n';
import { windowOf } from '../../tree/rules';
import type { NodeId, SectionColor } from '../../tree/types';
import { gone, ignoreGone } from '../browser-io';
import type { Undoable } from '../commit';
import type { Background } from '../context';
import type { TabActions } from './tabs';

export type GroupActions = ReturnType<typeof createGroupActions>;

export function createGroupActions(
  bg: Background,
  { syncWindowById, naming }: Pick<TabActions, 'syncWindowById' | 'naming'>,
) {
  const { state, commit, log, notify } = bg;
  /**
   * Split views that Tab-Bat's own moves take apart (Chrome ends one when a tab of it moves),
   * to put together again afterwards when the two still stand next to each other.
   */
  const splitsToKeep: [NodeId, NodeId][] = [];
  let resplitTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Puts tabs into a new group (with the id the view chose, so that it can start naming
   * it), and makes a browser group for the open ones.
   */
  async function groupTabs(nodeIds: string[], groupId?: string): Promise<Undoable | void> {
    const named = naming(nodeIds, t.background.grouped, t.background.groupTogether);
    const groupNodeId = state.sync.groupTabs(nodeIds, undefined, groupId);
    if (groupNodeId === undefined) return;
    const windowNodeId = windowOf(state.sync.tree.map, groupNodeId)?.id;
    if (windowNodeId !== undefined) await applyGroups(windowNodeId);
    return named;
  }

  /**
   * Brings the browser's groups of an open window in line with the tree (see
   * `TreeSync.groupPlan`). Pinned tabs cannot be grouped; the browser refuses those.
   */
  async function applyGroups(windowNodeId: string): Promise<void> {
    const windowNode = state.sync.tree.get(windowNodeId);
    if (!browser.tabGroups || windowNode?.type !== 'window' || windowNode.chromeWindowId === null) {
      return;
    }
    const windowId = windowNode.chromeWindowId;
    const tabs = await gone(browser.tabs.query({ windowId }));
    // The window closed meanwhile: no groups to bring in line, and the tree hears of it.
    if (!tabs) return;
    const actual = new Map(
      tabs.flatMap((t) => (t.id === undefined ? [] : [[t.id, t.groupId ?? -1]])),
    );
    let plan = state.sync.groupPlan(windowNodeId, actual);
    if (plan.join.length > 0) {
      // A group whose tabs all came from another window is not there any more to join.
      // ignore: without an answer, the groups the tabs say they are in.
      const groups = await browser.tabGroups.query({ windowId }).catch(() => []);
      const there = new Set([...groups.map((group) => group.id), ...actual.values()]);
      plan = state.sync.groupPlan(windowNodeId, actual, there);
    }
    if (plan.ungroup.length + plan.join.length + plan.create.length === 0) return;
    log('apply-groups', {
      window: windowId,
      ungroupTabs: plan.ungroup,
      join: plan.join.map(({ groupId, tabIds }) => ({ group: groupId, tabs: tabIds })),
      // Without titles: the log holds no names.
      create: plan.create.map(({ groupNodeId, tabIds }) => ({ node: groupNodeId, tabs: tabIds })),
    });
    try {
      if (plan.ungroup.length > 0)
        await browser.tabs.ungroup(plan.ungroup as [number, ...number[]]);
      for (const { groupId, tabIds } of plan.join) {
        await browser.tabs.group({ groupId, tabIds: tabIds as [number, ...number[]] });
      }
      for (const create of plan.create) {
        const groupId = await browser.tabs.group({
          tabIds: create.tabIds as [number, ...number[]],
          createProperties: { windowId },
        });
        state.sync.linkGroup(create.groupNodeId, groupId);
        await browser.tabGroups.update(groupId, {
          title: create.title,
          color: create.color,
          collapsed: create.collapsed,
        });
      }
    } catch (error) {
      console.warn('Tab-Bat: could not group tabs', errorForLog(error));
      notify(t.background.groupingRefused, { outcome: 'partly' });
    }
    // Let the tree follow wherever the browser put the tabs.
    await syncWindowById(windowId);
  }

  /** Sends a group's title, colour and collapsed state to its browser group. */
  async function updateBrowserGroup(nodeId: string): Promise<void> {
    const node = state.sync.tree.get(nodeId);
    if (node?.type !== 'group' || node.chromeGroupId === null || !browser.tabGroups) return;
    await ignoreGone(
      browser.tabGroups.update(node.chromeGroupId, {
        title: node.title ?? '',
        color: node.color as SectionColor,
        collapsed: node.collapsed ?? false,
      }),
    );
  }

  /**
   * Remembers the split views among these entries and below them, and ends them for the
   * moment: Chrome moves a tab of a split view unpredictably (sometimes not at all),
   * a plain tab exactly. `resplitSoon` puts them together again.
   */
  async function keepSplits(nodeIds: readonly NodeId[]): Promise<void> {
    const ended = new Set<number>();
    for (const id of nodeIds) {
      const node = state.sync.tree.get(id);
      if (!node) continue;
      for (const tab of [node, ...state.sync.tree.descendantsOf(id)]) {
        if (tab.type !== 'tab' || tab.splitViewId === undefined) continue;
        const window = windowOf(state.sync.tree.map, tab.id);
        const partner = window
          ? state.sync.tree
              .descendantsOf(window.id)
              .find((n) => n.type === 'tab' && n.id !== tab.id && n.splitViewId === tab.splitViewId)
          : undefined;
        if (!partner) continue;
        if (!splitsToKeep.some((pair) => pair.includes(tab.id))) {
          splitsToKeep.push([tab.id, partner.id]);
        }
        if (ended.has(tab.splitViewId) || !browser.tabs.unsplit) continue;
        ended.add(tab.splitViewId);
        // ignore: the split view is gone already.
        await browser.tabs.unsplit(tab.splitViewId).catch(() => undefined);
      }
    }
  }

  /** Puts the remembered split views together again, once the moves are done. */
  function resplitSoon(): void {
    clearTimeout(resplitTimer);
    resplitTimer = setTimeout(() => commit.enqueue(resplit), 500);
  }

  async function resplit(): Promise<void> {
    for (const pair of splitsToKeep.splice(0)) {
      const tabs = await Promise.all(
        pair.map((id) => {
          const node = state.sync.tree.get(id);
          // ignore: the tab is gone: its split view ends.
          return node?.type === 'tab' && node.chromeTabId !== null
            ? browser.tabs.get(node.chromeTabId).catch(() => undefined)
            : Promise.resolve(undefined);
        }),
      );
      const [one, other] = tabs;
      // Moved apart on purpose, or one closed: the split view ends.
      if (!one || !other || one.windowId !== other.windowId) continue;
      if (Math.abs(one.index - other.index) !== 1) continue;
      if ((one.splitViewId ?? -1) >= 0 && one.splitViewId === other.splitViewId) continue;
      const [first, second] = one.index < other.index ? [one, other] : [other, one];
      // ignore: a tab is gone: the split view stays ended.
      await browser.tabs.createSplit?.([first.id!, second.id!]).catch(() => undefined);
    }
  }

  return { groupTabs, applyGroups, updateBrowserGroup, keepSplits, resplitSoon, resplit };
}
