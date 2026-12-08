/**
 * The browser following what other devices did to a list: their new tabs open here, their
 * addresses and order are taken over, and what they deleted closes here.
 */
import { browser } from 'wxt/browser';
import { t } from '../../i18n';
import { followLimit } from '../../settings';
import { movesToOrder, type RoomMirror } from '../../shared/mirror';
import { droppedTabsToOpen } from '../../tree/dropped-links';
import { isNewTabPage } from '../../tree/new-tab';
import { followableUrl } from '../../tree/openable';
import { windowOf } from '../../tree/rules';
import { ROOT_ID } from '../../tree/types';
import { ignoreGone } from '../browser-io';
import { toBrowserTab } from '../browser-read';
import type { Background } from '../context';
import type { GroupActions } from './groups';
import type { OpeningActions } from './opening';

export function createFollowActions(
  bg: Background,
  {
    openAddedTabs,
    keepSplits,
    resplitSoon,
  }: Pick<OpeningActions, 'openAddedTabs'> & Pick<GroupActions, 'keepSplits' | 'resplitSoon'>,
) {
  const { state, commit, log, notify } = bg;
  /** When a tab last followed an address from the room, to stop redirects going back and forth. */
  const navigatedAt = new Map<number, number>();
  const NAVIGATE_AGAIN_MS = 15_000;

  /**
   * Windows and tabs deleted elsewhere and open here: closed in the browser (their entries
   * wait, saved, until it did), after a pinned backup, as before any other closing that
   * deletes. More tabs at once than opening may without asking stay open (and saved): one
   * event per window from another participant would else close all of them, on every device.
   * A backup that fails closes nothing. What stays open keeps its entry, waiting, saved,
   * until the user closes it (then it goes here too, as elsewhere).
   */
  function closeDeletedElsewhere(close: { windows: number[]; tabs: number[] }): void {
    if (close.windows.length === 0 && close.tabs.length === 0) return;
    commit.enqueue(async () => {
      const tree = state.sync.tree;
      const windows = new Set(close.windows);
      const inWindows = [...tree.all()].filter(
        (node) =>
          node.type === 'tab' &&
          node.chromeTabId !== null &&
          windows.has(windowOf(tree.map, node.id)?.chromeWindowId ?? -1),
      ).length;
      const count = inWindows + close.tabs.length;
      if (count > followLimit(state.openWarning)) {
        notify(t.background.syncedCloseKept(count));
        log('sync-close-kept', { windowCount: close.windows.length, tabCount: count });
        return;
      }
      await commit.backup({ pinned: true });
      for (const id of close.windows) await ignoreGone(browser.windows.remove(id));
      if (close.tabs.length > 0) {
        for (const id of close.tabs) state.quietTabs.add(id);
        await ignoreGone(browser.tabs.remove(close.tabs));
      }
    });
  }

  /** Right after the room's changes went into the tree, in the same queue. */
  function mirrorRoom(changes: RoomMirror): void {
    commit.enqueue(async () => {
      state.mirroring = true;
      try {
        await followRoom(changes);
      } finally {
        state.mirroring = false;
      }
    });
  }

  async function followRoom(changes: RoomMirror): Promise<void> {
    // New tabs in a window open here open here too; more than the user lets open at once
    // without asking stay saved (another participant chose them), said once.
    const limit = followLimit(state.openWarning);
    const wanted = droppedTabsToOpen(state.sync.tree.map, changes.added, 0);
    const toOpen = droppedTabsToOpen(state.sync.tree.map, changes.added, limit);
    if (toOpen.length < wanted.length) {
      notify(t.background.syncedTabsNotOpened(wanted.length));
      log('sync-tabs-not-opened', { count: wanted.length });
    }
    const opened = (await openAddedTabs(toOpen)).length;
    // Addresses changed there: as many tabs follow in one round, at most.
    let navigated = 0;
    for (const id of changes.navigated) {
      if (navigated >= limit) break;
      const node = state.sync.tree.get(id);
      if (node?.type !== 'tab' || node.chromeTabId === null) continue;
      const tabId = node.chromeTabId;
      if (Date.now() - (navigatedAt.get(tabId) ?? 0) < NAVIGATE_AGAIN_MS) continue;
      // ignore: the tab is gone: nothing to follow.
      const tab = await browser.tabs.get(tabId).catch(() => undefined);
      const shown = tab && toBrowserTab(tab)?.url;
      if (!tab || shown === node.url) continue;
      // The blank new tab of another browser is this one's own.
      if (isNewTabPage(shown) && isNewTabPage(node.url)) continue;
      // Sent somewhere by itself only to a web page.
      if (!followableUrl(node.url)) continue;
      navigatedAt.set(tabId, Date.now());
      // ignore: the tab is gone: nothing to follow.
      await browser.tabs.update(tabId, { url: node.url }).catch(() => undefined);
      navigated++;
    }
    // The tab strip in the tree's order (not in windows with tab groups: moving a tab
    // there can put it into a group).
    let moved = 0;
    for (const windowNode of state.sync.tree.childrenOf(ROOT_ID)) {
      if (windowNode.type !== 'window' || windowNode.chromeWindowId === null) continue;
      const below = state.sync.tree.descendantsOf(windowNode.id);
      if (below.some((n) => n.type === 'group' && n.chromeGroupId !== null)) continue;
      const wanted = below.flatMap((n) =>
        n.type === 'tab' && n.chromeTabId !== null ? [n.chromeTabId] : [],
      );
      const strip = (await browser.tabs.query({ windowId: windowNode.chromeWindowId })).map(
        (tab) => tab.id!,
      );
      const moves = movesToOrder(strip, wanted);
      if (moves.length > 0) {
        await keepSplits([windowNode.id]);
        resplitSoon();
      }
      for (const move of moves) {
        state.following.add(move.id);
        setTimeout(() => state.following.delete(move.id), 2000);
        // ignore: the tab is gone: nothing to move.
        await browser.tabs.move(move.id, { index: move.index }).catch(() => undefined);
        moved++;
      }
    }
    // The tab in front, if wished.
    if (state.mirrorActive) {
      for (const id of changes.activated) {
        const windowNode = state.sync.tree.get(id);
        if (windowNode?.type !== 'window' || !windowNode.activeTab) continue;
        const tab = state.sync.tree.get(windowNode.activeTab);
        if (tab?.type !== 'tab' || tab.chromeTabId === null || tab.active) continue;
        // ignore: the tab is gone: nothing to show.
        await browser.tabs.update(tab.chromeTabId, { active: true }).catch(() => undefined);
      }
    }
    if (opened + navigated + moved > 0) log('rooms-followed', { opened, navigated, moved });
  }

  return { closeDeletedElsewhere, mirrorRoom, followRoom };
}
