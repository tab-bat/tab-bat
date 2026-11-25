/**
 * What Tab-Bat does to the browser's windows and tabs (out of the tracker): opening
 * saved entries, closing them saved, moving tabs, groups and split views, undo and redo,
 * the next tab of a window that works through its tabs, imports. Each runs as a task in the
 * queue (or within one); the tree changes it makes are saved by the queue.
 */
import { isOldBackup, keyForPassphrase, openSealedList } from '../lists/sealed-backup';
import { type Task, type Undoable } from './commit';
import { nextTab } from '../tree/next-tab';
import { codeFromBytes, exportRaw, generateKey, keyFromCode } from '../sync/format';
import { loadListKey } from '../sync/keystore';
import { remoteCopy } from '../tree/remote-copy';
import { toBrowserTab } from './browser-read';
import { fitAfterAction, openingWindow, placeForNewWindow } from './attach';
import { browser, type Browser } from 'wxt/browser';
import { t } from '../i18n';
import {
  createBackup,
  importBackup,
  soundBackup,
  type BackupData,
  type ImportResult,
} from '../backup';
import { windowOf } from '../tree/rules';
import { isNewTabPage } from '../tree/new-tab';
import { movesToOrder, type RoomMirror } from '../shared/mirror';
import { listOf } from '../tree/lists';
import { neverStored, privateListsLeft } from '../tree/private-list';
import { droppedTabsToOpen } from '../tree/dropped-links';
import { followLimit } from '../settings';
import { errorForLog, PRIVATE_MARK } from '../diagnostics';
import {
  type BrowserTab,
  type DropPosition,
  type MoveResult,
  type RestorePlan,
} from '../tree/sync';
import {
  isListId,
  PRIVATE_LIST,
  type ListId,
  ROOT_ID,
  type GroupNode,
  type SectionColor,
  type NodeId,
  type TabNode,
  type WindowNode,
} from '../tree/types';
import { notOpenedReason, ownOrigin, placeholderUrl } from '../placeholder';
import { followableUrl, openableUrl } from '../tree/openable';
import { placeForOpening, workAreas, type WindowBounds } from '../screen';
import { getTreeWindowId } from '../tree-window';
import { canOpenPrivately, ignoreGone, tabOpening } from './browser-io';
import { WINDOW_CLOSE_GRACE_MS, type Background } from './context';

/**
 * A saved window being opened, kept in the session's memory until it is done: the
 * background can stop on the way, and then finishes it on waking (`resumeOpening`). Ids
 * only, no addresses or titles.
 */
interface OpeningWindow {
  windowNodeId: NodeId;
  /** The tab nodes to open. */
  tabs: NodeId[];
  /** The browser window, once created, and the empty tab it came with. */
  windowId?: number;
  emptyTabId?: number;
}

const OPENING_SESSION_KEY = 'openingWindow';

/** The actions, around the shared background; each part of it reads the tree from `bg.state`. */
export function createBrowserActions(bg: Background) {
  const { state, commit, lists: listsCtl, log, notify, broadcast, toTreeWindow, read } = bg;
  const enqueue = (task: Task) => commit.enqueue(task);
  const backup = (options?: { pinned?: boolean }) => commit.backup(options);
  const privately = (id: ListId) => listsCtl.privately(id);
  const readAllWindows = () => read.allWindows();
  const readWindow = (windowId: number) => read.window(windowId);
  const showTreeWindow = () => bg.showTreeWindow();
  const allRemotes = () => bg.allRemotes();
  const windowLinks = () => bg.windowLinks();
  /**
   * Split views that Tab-Bat's own moves take apart (Chrome ends one when a tab of it moves),
   * to put together again afterwards when the two still stand next to each other.
   */
  const splitsToKeep: [NodeId, NodeId][] = [];
  let resplitTimer: ReturnType<typeof setTimeout> | undefined;
  /** When a tab last followed an address from the room, to stop redirects going back and forth. */
  const navigatedAt = new Map<number, number>();
  const NAVIGATE_AGAIN_MS = 15_000;
  /** When a window last opened its next tab: tabs closed together open only one. */
  const nextOpenedAt = new Map<NodeId, number>();
  const NEXT_TOGETHER_MS = 600;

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
    enqueue(async () => {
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
        log('sync-close-kept', { windows: close.windows.length, tabs: count });
        return;
      }
      await backup({ pinned: true });
      for (const id of close.windows) await ignoreGone(browser.windows.remove(id));
      if (close.tabs.length > 0) {
        for (const id of close.tabs) state.quietTabs.add(id);
        await ignoreGone(browser.tabs.remove(close.tabs));
      }
    });
  }

  /** Right after the room's changes went into the tree, in the same queue. */
  function mirrorRoom(changes: RoomMirror): void {
    enqueue(async () => {
      state.mirroring = true;
      try {
        await followRoom(changes);
      } finally {
        state.mirroring = false;
      }
    });
  }

  /**
   * Opens saved tabs that were just added to a window open in the browser, each at its place
   * in the tab strip and in its group, in the background. Returns the ids that opened.
   */
  async function openAddedTabs(ids: Iterable<NodeId>): Promise<NodeId[]> {
    const openWindow = (id: NodeId) => windowOf(state.sync.tree.map, id)?.chromeWindowId ?? null;
    const opened: NodeId[] = [];
    const staySaved: string[] = [];
    for (const id of ids) {
      const node = state.sync.tree.get(id);
      if (node?.type !== 'tab' || node.chromeTabId !== null || openWindow(id) === null) continue;
      const plan = state.sync.restorePlan(id);
      if (plan?.kind !== 'tab') continue;
      if (!(await openTab(plan.tab, plan.chromeWindowId, await tabIndexFor(plan), staySaved))) {
        continue;
      }
      opened.push(id);
      // Into its group.
      if (plan.groupNodeId !== undefined) await applyGroups(plan.windowNodeId);
    }
    tellStaySaved(staySaved);
    return opened;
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

  /** A new tab right after a tab and below it in the tree. */
  async function openTabBelow(tabId: number): Promise<void> {
    // ignore: the tab is gone: no new tab below it.
    const parent = await browser.tabs.get(tabId).catch(() => undefined);
    // Private windows too: they are in the tree.
    if (parent?.id === undefined) return;
    state.openingBelow = parent.id;
    const created = await browser.tabs
      .create({
        windowId: parent.windowId,
        index: parent.index + 1,
        openerTabId: parent.id,
        active: true,
      })
      .finally(() => (state.openingBelow = undefined));
    enqueue(async () => {
      await syncWindowById(parent.windowId);
      if (created.id !== undefined) state.sync.nestUnder(created.id, parent.id!);
      return adoptedStep();
    });
    await browser.windows.update(parent.windowId, { focused: true });
  }

  /** A new tab at the end of the current window, flat (the other way than Ctrl+T). */
  /**
   * The tab in front of the browser window used last, private ones included: the
   * window that had the focus, else what the browser calls the last focused one (Firefox's
   * `lastFocusedWindow` query passes over private windows).
   */
  async function currentTab(): Promise<Browser.tabs.Tab | undefined> {
    const treeWindowId = await getTreeWindowId();
    if (state.focusedWindowId !== undefined && state.focusedWindowId !== treeWindowId) {
      const [tab] = await browser.tabs
        .query({ active: true, windowId: state.focusedWindowId })
        // ignore: the window is gone: the last focused one is asked next.
        .catch(() => []);
      if (tab) return tab;
    }
    const window = await browser.windows
      .getLastFocused({ windowTypes: ['normal'], populate: true })
      // ignore: no window: nothing to act on.
      .catch(() => undefined);
    return window?.tabs?.find((tab) => tab.active);
  }

  async function newTabAtEnd(): Promise<void> {
    const tab = await currentTab();
    if (!tab) return;
    state.openingAtEnd = true;
    await browser.tabs
      .create({ windowId: tab.windowId, active: true })
      .finally(() => (state.openingAtEnd = false));
  }

  async function newTabBelowCurrent(): Promise<void> {
    const tab = await currentTab();
    if (tab?.id !== undefined) await openTabBelow(tab.id);
  }

  /**
   * With the option on, a blank new tab (Ctrl+T) goes right next to the tab it came from
   * (the one in front until then) and below it. True if it did.
   */
  async function arrangeNewTab(tab: Browser.tabs.Tab, from: number | undefined): Promise<boolean> {
    if (!state.newTabBelow || tab.id === undefined || from === undefined) return false;
    const url = tab.pendingUrl || tab.url;
    // Firefox starts its new tab as about:blank; one no page opened is one, too.
    const blank = url === 'about:blank' && tab.openerTabId === undefined;
    if (!isNewTabPage(url) && !blank) return false;
    // ignore: the tab is gone: the new tab stays where it is.
    const opener = await browser.tabs.get(from).catch(() => undefined);
    if (!opener || opener.windowId !== tab.windowId) return false;
    // ignore: the tab is gone: nothing to arrange.
    const now = await browser.tabs.get(tab.id).catch(() => undefined);
    if (!now) return false;
    const index = opener.index + (now.index > opener.index ? 1 : 0);
    if (now.index !== index) {
      state.following.add(tab.id);
      await browser.tabs.move(tab.id, { index }).catch(() => state.following.delete(tab.id!));
    }
    await syncWindowById(tab.windowId);
    state.sync.nestUnder(tab.id, opener.id!);
    return true;
  }

  /**
   * With the option on, the tabs below a dragged tab come along in the tab strip,
   * as one block right after it. Not when it was dragged in among its own tabs.
   */
  async function pullTabsAlong(tabId: number): Promise<void> {
    const below = state.sync.openTabsBelow(tabId);
    if (below.length === 0) return;
    // While the tab is still being dragged, Chrome refuses every move: wait for the drop.
    // The queue waits along, so the tree keeps its nesting until then.
    if (!(await dropped(tabId))) return;
    // ignore: the tab is gone: nothing to pull along.
    const moved = await browser.tabs.get(tabId).catch(() => undefined);
    if (!moved) return;
    const tabs = await browser.tabs.query({ windowId: moved.windowId });
    const indexOf = new Map(tabs.map((tab) => [tab.id, tab.index]));
    const along = below.filter((id) => indexOf.has(id));
    if (along.length === 0) return;
    const before = along.filter((id) => indexOf.get(id)! < moved.index).length;
    // Already right behind it, in order, or dragged in among its own tabs: leave it.
    if (along.every((id, i) => indexOf.get(id) === moved.index + 1 + i)) return;
    if (before > 0 && before < along.length) return;
    for (const id of along) state.following.add(id);
    await browser.tabs
      .move(along, { index: moved.index - before + 1 })
      .catch(() => along.forEach((id) => state.following.delete(id)));
    setTimeout(() => along.forEach((id) => state.following.delete(id)), 2000);
  }

  /** Waits until a tab may be moved again (the drag is over); false if it is gone. */
  async function dropped(tabId: number): Promise<boolean> {
    const until = Date.now() + 60_000;
    while (Date.now() < until) {
      // ignore: the tab is gone: answered right below.
      const tab = await browser.tabs.get(tabId).catch(() => undefined);
      if (!tab) return false;
      // Moving it to where it is changes nothing, but fails during a drag.
      const error = await browser.tabs.move(tabId, { index: tab.index }).then(
        () => undefined,
        (e: unknown) => String(e),
      );
      if (error === undefined) return true;
      if (!/dragging/i.test(error)) return false;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return false;
  }

  /** The shortcuts for the current window or tab: of the normal window used last. */
  async function saveCloseCurrent(what: 'window' | 'tab'): Promise<Undoable | void> {
    const window = await browser.windows
      .getLastFocused({ windowTypes: ['normal'], populate: true })
      // ignore: no window: nothing is saved or closed.
      .catch(() => undefined);
    if (window?.id === undefined || window.incognito) return;
    const node =
      what === 'tab'
        ? state.sync.nodeOfTab(window.tabs?.find((tab) => tab.active)?.id ?? -1)
        : state.sync.tree
            .childrenOf(ROOT_ID)
            .find((n) => n.type === 'window' && n.chromeWindowId === window.id);
    if (!node) return;
    const title = titleOf(node.id);
    await saveAndClose(node.id);
    return { label: t.background.closed(title), reopen: [node.id] };
  }

  async function syncWindowById(windowId: number): Promise<void> {
    const window = await readWindow(windowId);
    if (window) state.sync.syncWindow(window);
  }

  /**
   * The tree node of the active tab in the normal browser window used last. The tree window
   * is a popup, so it never counts.
   */
  async function activeTab(): Promise<{ nodeId?: string }> {
    const window = await browser.windows
      .getLastFocused({ windowTypes: ['normal'], populate: true })
      // ignore: no window: no tab is shown as active.
      .catch(() => undefined);
    if (window?.id === undefined) return {};
    const windowNode = state.sync.tree
      .childrenOf(ROOT_ID)
      .find((n) => n.type === 'window' && n.chromeWindowId === window.id);
    if (!windowNode) return {};
    return {
      nodeId: state.sync.tree
        .descendantsOf(windowNode.id)
        .find((n) => n.type === 'tab' && n.chromeTabId !== null && n.active)?.id,
    };
  }

  /** Tells the views when the active tab changed, or always with `reveal` (the button). */
  async function reportActiveTab({ reveal = false } = {}): Promise<void> {
    const { nodeId } = await activeTab();
    const key = nodeId;
    if (key === state.reportedActiveTab && !reveal) return;
    state.reportedActiveTab = key;
    broadcast({
      type: 'active-tab',
      nodeId,
      ...(reveal ? { reveal } : {}),
    });
  }

  /** If the browser is still running after the grace period, the user closed the window. */
  function finishClosingLater(): void {
    setTimeout(
      () =>
        enqueue(() => {
          const closed = state.sync.finishPendingClosings(WINDOW_CLOSE_GRACE_MS);
          if (closed.length > 0) log('windows-closed', { nodes: closed });
          if (closed.length > 0) return { label: t.background.windowClosed, reopen: closed };
        }),
      WINDOW_CLOSE_GRACE_MS + 100,
    );
  }

  /**
   * A locked window does not open as a whole. It shows in the tree instead, with a
   * note that its tabs open one by one.
   */
  async function refuseLocked(nodeId: string): Promise<void> {
    log('locked', { node: nodeId });
    await showTreeWindow();
    toTreeWindow({ type: 'reveal', nodeId });
    toTreeWindow({ type: 'notice', message: t.background.lockedWindow(titleOf(nodeId)) });
  }

  /** Moves tabs into a new window, opening a browser window if any of them are open. */
  async function newWindow(nodeIds: string[]): Promise<Undoable | void> {
    // Only entries of the first one's list: nothing crosses between lists here.
    const lead = nodeIds.find((id) => state.sync.tree.get(id));
    const list = lead === undefined ? undefined : listOf(state.sync.tree.map, lead);
    const result = state.sync.newWindowWith(
      nodeIds.filter((id) => listOf(state.sync.tree.map, id) === list),
    );
    if (!result) return;
    if (result.openTabIds.length === 0) return { label: t.background.moveToNewWindow };
    const [first, ...rest] = result.openTabIds;
    const created = await createWindowAt(undefined, { tabId: first });
    if (created?.id === undefined) return;
    state.sync.linkWindow(result.windowNodeId, created.id);
    if (rest.length > 0) {
      await ignoreGone(browser.tabs.move(rest, { windowId: created.id, index: -1 }));
    }
    await applyGroups(result.windowNodeId);
  }

  /**
   * Puts tabs into a new group (with the id the view chose, so that it can start naming
   * it), and makes a browser group for the open ones.
   */
  async function groupTabs(nodeIds: string[], groupId?: string): Promise<Undoable | void> {
    const groupNodeId = state.sync.groupTabs(nodeIds, undefined, groupId);
    if (groupNodeId === undefined) return;
    const windowNodeId = windowOf(state.sync.tree.map, groupNodeId)?.id;
    if (windowNodeId !== undefined) await applyGroups(windowNodeId);
    return { label: t.background.groupTogether };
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
    const tabs = await browser.tabs.query({ windowId });
    const actual = new Map(
      tabs.flatMap((t) => (t.id === undefined ? [] : [[t.id, t.groupId ?? -1]])),
    );
    const plan = state.sync.groupPlan(windowNodeId, actual);
    if (plan.ungroup.length + plan.join.length + plan.create.length === 0) return;
    log('apply-groups', {
      window: windowId,
      ungroup: plan.ungroup,
      join: plan.join,
      // Without titles: the log holds no names.
      create: plan.create.map(({ groupNodeId, tabIds }) => ({ groupNodeId, tabIds })),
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
      notify(t.background.groupingRefused);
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
   * Moves a node in the tree, or merges a window into another, and brings the browser in
   * line. Only moves that stay inside the tree can be undone; moving tabs in the browser
   * back is not attempted.
   */
  /**
   * Whether entries would go between the private list and a normal one: the browser
   * cannot move tabs between private and normal windows. Says so, and refuses.
   */
  function crossesPrivate(nodeIds: readonly NodeId[], to: ListId): boolean {
    return nodeIds.some(
      (id) =>
        state.sync.tree.get(id) && privately(listOf(state.sync.tree.map, id)) !== privately(to),
    );
  }

  /**
   * Whether entries, moved or copied into the list `to`, would leave a private list (see
   * `privateListsLeft`): then stored and synced without its key. Only with the user's yes,
   * which the views ask for (`leave`); without it the move or copy does not happen.
   */
  function leavesPrivate(nodeIds: readonly NodeId[], to: ListId): boolean {
    const from = nodeIds
      .filter((id) => state.sync.tree.get(id))
      .map((id) => listOf(state.sync.tree.map, id));
    return privateListsLeft(listsCtl.lists, from, to).length > 0;
  }

  /**
   * A move the user asked for in the tree, between a private list whose windows are normal
   * windows and a normal list (nothing to reopen: the same kind of window): the user's own
   * move, so the guard of the save lets it through. Moves between private and normal
   * windows go through `moveAcross` instead.
   */
  function allowUserMove(nodeIds: readonly NodeId[], to: ListId): void {
    const into = listsCtl.keptPrivate(to);
    const crosses = nodeIds.some(
      (id) =>
        state.sync.tree.get(id) && listsCtl.keptPrivate(listOf(state.sync.tree.map, id)) !== into,
    );
    if (crosses) commit.allowCrossing('user-move');
  }

  /**
   * Moves an entry between private and normal windows, after the user agreed: the
   * browser cannot move tabs there, so what is open closes (saved), the entry moves, and it
   * opens again in the other kind of window. Not an undo step: the tabs are other ones now.
   */
  async function moveAcross(nodeId: NodeId, doMove: () => unknown): Promise<void> {
    const node = state.sync.tree.get(nodeId);
    if (!node) return;
    const openTabs = [node, ...state.sync.tree.descendantsOf(nodeId)].flatMap((n) =>
      n.type === 'tab' && n.chromeTabId !== null ? [{ id: n.id, tabId: n.chromeTabId }] : [],
    );
    const windowId = node.type === 'window' ? node.chromeWindowId : null;
    log('move-across', { node: nodeId, tabs: openTabs.length });
    commit.allowCrossing('confirmed-move');
    if (windowId !== null) {
      state.sync.saveWindow(nodeId);
      await ignoreGone(browser.windows.remove(windowId));
    } else if (openTabs.length > 0) {
      for (const tab of openTabs) state.sync.saveTab(tab.id);
      await ignoreGone(browser.tabs.remove(openTabs.map((tab) => tab.tabId)));
    }
    await doMove();
    if (windowId !== null) {
      await restore(nodeId);
      return;
    }
    // Tabs moved into an open window open there again; into a saved one they stay saved.
    for (const tab of openTabs) {
      if (state.sync.restorePlan(tab.id)?.kind === 'tab') await restore(tab.id);
    }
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
    resplitTimer = setTimeout(() => enqueue(resplit), 500);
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

  /**
   * Shows two tabs side by side: both open, next to each other in one window, then
   * Chrome's split view. The second comes to the first.
   */
  async function splitTabs([firstId, secondId]: [NodeId, NodeId]): Promise<Undoable | void> {
    if (!browser.tabs.createSplit) return;
    for (const id of [firstId, secondId]) {
      const node = state.sync.tree.get(id);
      if (node?.type !== 'tab') return;
      if (node.chromeTabId === null) await restore(id);
    }
    const first = state.sync.tree.get(firstId);
    const second = state.sync.tree.get(secondId);
    if (first?.type !== 'tab' || second?.type !== 'tab') return;
    if (first.chromeTabId === null || second.chromeTabId === null) return;
    const siblings = state.sync.tree.get(first.parentId ?? '')?.children ?? [];
    const together =
      siblings[siblings.indexOf(firstId) + 1] === secondId && first.children.length === 0;
    if (!together) {
      // Right after the first in the tab strip: next to it, or before its first child.
      const [below] = first.children;
      if (below === undefined) await move(secondId, firstId, 'after');
      else if (below !== secondId) await move(secondId, below, 'before');
    }
    log('split', { tabs: 2 });
    await browser.tabs
      .createSplit([first.chromeTabId, second.chromeTabId])
      .catch(() => notify(t.background.splitRefused));
  }

  async function move(
    nodeId: string,
    targetId: string,
    position: DropPosition,
    alone = false,
  ): Promise<Undoable | void> {
    const merging = state.sync.tree.get(nodeId)?.type === 'window' && position === 'inside';
    const sourceWindowId = windowOf(state.sync.tree.map, nodeId)?.id;
    await keepSplits([nodeId]);
    const result = state.sync.move(nodeId, targetId, position, {
      alone,
      keepOpen: state.moveIntoSaved !== 'close',
    });
    if (!result) return;
    if (result.kind === 'none') {
      return { label: merging ? t.background.mergeWindows : t.background.move };
    }
    if (result.kind === 'close-tabs') {
      await ignoreGone(browser.tabs.remove(result.tabIds));
      return;
    }
    if (result.kind === 'open-window') {
      const source = sourceWindowId === undefined ? undefined : state.sync.tree.get(sourceWindowId);
      if (
        source?.type === 'window' &&
        source.chromeWindowId !== null &&
        openTabIdsOf(source.id).length === 0
      ) {
        state.movedAway.set(source.chromeWindowId, source.id);
      }
      const moved = result.tabIds.flatMap((tabId) => state.sync.nodeOfTab(tabId)?.id ?? []);
      await openWindowWith(result.windowNodeId, result.tabIds);
      if (state.moveIntoSaved === 'open-all') await openAllTabs(result.windowNodeId);
      if (sourceWindowId !== undefined) await applyGroups(sourceWindowId);
      // Undo: the window closes again, the tabs go back and open where they were.
      return {
        label: merging ? t.background.mergeWindows : t.background.move,
        close: [result.windowNodeId],
        reopen: moved,
      };
    }
    const destinationId = merging ? targetId : windowOf(state.sync.tree.map, nodeId)?.id;
    try {
      if (result.sameWindow) await moveWithin(result);
      else {
        await browser.tabs.move(result.tabIds, {
          windowId: result.windowId,
          index: await moveIndex(result),
        });
      }
    } catch (error) {
      console.warn('Tab-Bat: could not move tabs', errorForLog(error));
      notify(t.background.movingRefused);
      // Let the tree follow the browser again.
      for (const window of await readAllWindows()) state.sync.syncWindow(window);
      return;
    }
    resplitSoon();
    // Tabs moved into, out of or between groups.
    if (destinationId !== undefined) await applyGroups(destinationId);
    if (sourceWindowId !== undefined && sourceWindowId !== destinationId) {
      await applyGroups(sourceWindowId);
    }
  }

  /**
   * Opens a saved window with open tabs moved into it, which stay open as they are (not
   * loaded again); its other tabs stay closed.
   */
  async function openWindowWith(windowNodeId: NodeId, tabIds: number[]): Promise<void> {
    const windowNode = state.sync.tree.get(windowNodeId);
    const [first, ...rest] = tabIds;
    if (windowNode?.type !== 'window' || first === undefined) return;
    const areas = await workAreas();
    const place = areas ? placeForOpening(windowNode, areas) : windowNode.bounds;
    // ignore: refused: said below, and the tree reads the windows again.
    const created = await createWindowAt(place, { tabId: first }).catch(() => undefined);
    if (created?.id === undefined) {
      notify(t.background.movingRefused);
      for (const window of await readAllWindows()) state.sync.syncWindow(window);
      return;
    }
    state.sync.linkWindow(windowNodeId, created.id);
    log('open-window-with', { node: windowNodeId, tabs: tabIds.length });
    broadcast({ type: 'window-opened', windowId: created.id });
    fitAfterAction(created.id);
    if (windowNode.state === 'maximized') {
      await browser.windows.update(created.id, { state: 'maximized' });
    }
    if (rest.length > 0) {
      await ignoreGone(browser.tabs.move(rest, { windowId: created.id, index: -1 }));
    }
    await applyGroups(windowNodeId);
  }

  /**
   * Moves tabs within their window one by one: Chrome moves several at once one after
   * another, each to the index plus its place, which mixes them up when they go to the right.
   */
  async function moveWithin(result: Extract<MoveResult, { kind: 'move-tabs' }>): Promise<void> {
    const strip = (await browser.tabs.query({ windowId: result.windowId })).map((tab) => tab.id!);
    const index = await moveIndex(result);
    const moving = new Set(result.tabIds);
    const wanted = strip.filter((id) => !moving.has(id));
    wanted.splice(index < 0 ? wanted.length : index, 0, ...result.tabIds);
    for (const move of movesToOrder(strip, wanted)) {
      state.following.add(move.id);
      setTimeout(() => state.following.delete(move.id), 2000);
      await browser.tabs.move(move.id, { index: move.index });
    }
  }

  /**
   * The index for `tabs.move`: before the next open neighbour, or after the previous one.
   * Within one window, the moved tabs that stand before that spot shift it to the left.
   */
  async function moveIndex(result: Extract<MoveResult, { kind: 'move-tabs' }>): Promise<number> {
    // ignore: the tab is gone: the next neighbour counts.
    const indexOf = async (tabId: number | undefined) =>
      tabId === undefined
        ? undefined
        : (await browser.tabs.get(tabId).catch(() => undefined))?.index;
    const next = await indexOf(result.nextTabId);
    const previous = await indexOf(result.previousTabId);
    const spot = next ?? (previous === undefined ? undefined : previous + 1);
    if (spot === undefined) return -1;
    if (!result.sameWindow) return spot;
    const movedIndexes = await Promise.all(result.tabIds.map(indexOf));
    return spot - movedIndexes.filter((i) => i !== undefined && i < spot).length;
  }

  /**
   * Takes back the latest step of a list: undo takes back a step, redo takes back an undo.
   * Tabs and windows the step closed come back in their old place and are opened again.
   * The result goes onto the other list, with what to reopen and close swapped.
   */
  async function takeBack(kind: 'undo' | 'redo'): Promise<Undoable | void> {
    // Off the list only once taken back in the tree: a step that fails before stays.
    const step = commit.latest(kind);
    if (!step) return;
    // Close what the step opened first; otherwise the tabs would be found again as new ones.
    for (const nodeId of step.close ?? []) await saveAndClose(nodeId);
    // Without the label, which names tabs and windows. The entries of private windows by the
    // list the step remembers: one deleted then is not in the tree to tell when logging.
    const shown = (id: NodeId) =>
      neverStored(step.lists.get(id) ?? listOf(state.sync.tree.map, id)) ? PRIVATE_MARK : id;
    log(kind, {
      nodes: [...step.previous.keys()].map(shown),
      reopen: (step.reopen ?? []).map(shown),
      close: (step.close ?? []).map(shown),
    });
    // A step that crossed between private and normal with leave may cross back; no other.
    if (step.crossing) commit.allowCrossing('undo-of-crossing');
    state.sync.undo(step.previous, step.lists, {
      lists: step.listsAfter,
      nodes: step.nodesAfter,
    });
    // Taken back in the tree: off the list now, also if the browser part fails below.
    commit.taken(kind, step);
    // Groups as they were: the browser follows the tree before the tree follows the browser.
    for (const node of state.sync.tree.childrenOf(ROOT_ID)) {
      if (node.type === 'window' && node.chromeWindowId !== null) await applyGroups(node.id);
    }
    // Bring order and links in line with the browser again after the restore.
    state.sync.reconcile(await readAllWindows());
    for (const nodeId of step.reopen ?? []) await restore(nodeId);
    notify(kind === 'undo' ? t.background.undone(step.label) : t.background.redone(step.label), {
      transient: true,
    });
    return { label: step.label, reopen: step.close, close: step.reopen, kind };
  }

  function titleOf(nodeId: string): string {
    const node = state.sync.tree.get(nodeId);
    if (node?.type === 'tab') return node.title;
    if (node?.type === 'window') return node.name ?? t.background.window;
    if (node?.type === 'note') return node.text.split('\n')[0] || t.background.note;
    if (node?.type === 'separator') return node.text ?? t.background.separator;
    if (node?.type === 'group') return node.title || t.background.group;
    return '';
  }

  async function activate(nodeId: string): Promise<void> {
    const node = state.sync.tree.get(nodeId);
    if (node?.type === 'window' && node.chromeWindowId !== null) {
      await browser.windows.update(node.chromeWindowId, { focused: true });
      fitAfterAction(node.chromeWindowId);
    } else if (node?.type === 'tab' && node.chromeTabId !== null) {
      const tab = await browser.tabs.update(node.chromeTabId, { active: true });
      if (tab?.windowId !== undefined) {
        await browser.windows.update(tab.windowId, { focused: true });
        fitAfterAction(tab.windowId);
      }
    }
  }

  /** The open tabs in a node (with what is below it, unless only the node goes). */
  function openTabIdsOf(nodeId: NodeId, withChildren = true): NodeId[] {
    const node = state.sync.tree.get(nodeId);
    if (!node) return [];
    const all = withChildren ? [node, ...state.sync.tree.descendantsOf(nodeId)] : [node];
    return all.flatMap((n) => (n.type === 'tab' && n.chromeTabId !== null ? [n.id] : []));
  }

  /** Whether a tab is the only open one of its window. */
  function onlyOpenTab(tabId: NodeId): boolean {
    const window = windowOf(state.sync.tree.map, tabId);
    return window !== undefined && openTabIdsOf(window.id).length === 1;
  }

  /**
   * Deleting tabs in Tab-Bat: in a window that works through its tabs, the next one
   * opens before they go, so that the window stays even when they were its last ones.
   */
  async function openNextFirst(tabIds: NodeId[]): Promise<void> {
    const first = tabIds[0];
    const window = first === undefined ? undefined : windowOf(state.sync.tree.map, first);
    if (window?.type !== 'window' || !window.nextOnClose || window.chromeWindowId === null) return;
    // Several deleted together open only one.
    if (Date.now() - (nextOpenedAt.get(window.id) ?? 0) < NEXT_TOGETHER_MS) return;
    const exclude = new Set(tabIds);
    const id = nextTab(state.sync.tree.map, window.id, window.nextOnClose, tabIds.at(-1), exclude);
    if (id === undefined) return notify(t.background.nextTabDone, { transient: true });
    nextOpenedAt.set(window.id, Date.now());
    log('next-tab', { window: window.id, mode: window.nextOnClose });
    await restore(id);
  }

  /**
   * The next tab for a tab the user deleted, worked out while the tab is still in
   * its place. Nothing when its window does not work through its tabs, or when it opened
   * one just now: tabs closed together open only one.
   */
  function nextFor(tabId: NodeId): { windowId: NodeId; next?: NodeId } | undefined {
    const window = windowOf(state.sync.tree.map, tabId);
    if (window?.type !== 'window' || !window.nextOnClose || window.chromeWindowId === null) {
      return undefined;
    }
    if (Date.now() - (nextOpenedAt.get(window.id) ?? 0) < NEXT_TOGETHER_MS) return undefined;
    nextOpenedAt.set(window.id, Date.now());
    const next = nextTab(
      state.sync.tree.map,
      window.id,
      window.nextOnClose,
      tabId,
      new Set([tabId]),
    );
    return { windowId: window.id, next };
  }

  /** Opens the next tab in its window, which is still open. */
  async function openNext(plan: { windowId: NodeId; next?: NodeId }): Promise<void> {
    const window = state.sync.tree.get(plan.windowId);
    if (window?.type !== 'window' || !window.nextOnClose) return;
    if (plan.next === undefined) return notify(t.background.nextTabDone, { transient: true });
    const next = state.sync.tree.get(plan.next);
    if (next?.type !== 'tab' || next.chromeTabId !== null) return;
    log('next-tab', { window: plan.windowId, mode: window.nextOnClose });
    await restore(plan.next);
  }

  /**
   * The window went with its last open tab: it opens again right away with the next,
   * and the closed tab goes from the list, as one step to undo. Not when the browser is
   * ending: it closes every window at once, and then everything stays as it was.
   */
  async function reopenWithNext(
    plan: { windowId: NodeId; next?: NodeId },
    closedId: NodeId,
  ): Promise<void> {
    const window = state.sync.tree.get(plan.windowId);
    if (window?.type !== 'window' || window.closingSince === undefined) {
      return log('next-tab-skip', { reason: 'not-closing' });
    }
    const closingSince = window.closingSince;
    const closingTogether = [...state.sync.tree.all()].some(
      (n) =>
        n.type === 'window' &&
        n.id !== window.id &&
        n.closingSince !== undefined &&
        Math.abs(n.closingSince - closingSince) < 1500,
    );
    if (closingTogether) return log('next-tab-skip', { reason: 'closing-together' });
    // ignore: windows unknown: no next tab opens; the tree is not changed.
    if ((await browser.windows.getAll().catch(() => [])).length === 0) {
      return log('next-tab-skip', { reason: 'no-window' });
    }
    if (plan.next === undefined) return notify(t.background.nextTabDone, { transient: true });
    const closed = state.sync.tree.get(closedId);
    // Kept as saved for a moment, so that closing the window keeps it and undo finds it.
    if (closed?.type === 'tab' && closed.chromeTabId !== null) state.sync.saveTab(closedId);
    state.sync.finishClosingOf(window.id);
    log('next-tab', { window: window.id, mode: window.nextOnClose ?? 'order' });
    await restore(plan.next);
    enqueue(() => {
      const tab = state.sync.tree.get(closedId);
      if (tab?.type !== 'tab' || tab.chromeTabId !== null) return;
      state.sync.deleteNode(closedId);
      return { label: t.background.tabClosed(tab.title), reopen: [closedId] };
    });
  }

  async function saveAndClose(nodeId: string): Promise<void> {
    const node = state.sync.tree.get(nodeId);
    // The private list is never saved: its entries only close.
    if (node && listOf(state.sync.tree.map, nodeId) === PRIVATE_LIST) {
      if (node.type === 'tab' && node.chromeTabId !== null) {
        await ignoreGone(browser.tabs.remove(node.chromeTabId));
      } else if (node.type === 'window' && node.chromeWindowId !== null) {
        await ignoreGone(browser.windows.remove(node.chromeWindowId));
      }
      return;
    }
    if (node?.type === 'tab' && node.chromeTabId !== null) {
      const tabId = node.chromeTabId;
      state.sync.saveTab(nodeId);
      await ignoreGone(browser.tabs.remove(tabId));
    } else if (node?.type === 'window' && node.chromeWindowId !== null) {
      const windowId = node.chromeWindowId;
      state.sync.saveWindow(nodeId);
      await ignoreGone(browser.windows.remove(windowId));
    }
  }

  /**
   * The tree window stays open, so the browser keeps running.
   * Returns the nodes of the windows that were closed.
   */
  /**
   * Closes all windows, saved, and then every other window too, Tab-Bat's own among them:
   * with no window left, the browser quits. The rest waits for the step to be saved.
   */
  async function saveCloseQuit(): Promise<Undoable> {
    const reopen = await saveAndCloseAll();
    log('save-close-quit', { windows: reopen.length });
    // Next in the queue: after this step's changes are written.
    enqueue(async () => {
      // ignore: windows unknown: none closed, the browser stays open; the windows are saved.
      const left = await browser.windows.getAll().catch(() => []);
      await Promise.all(left.map((w) => ignoreGone(browser.windows.remove(w.id!))));
    });
    return { label: t.background.allWindowsClosed, reopen };
  }

  async function saveAndCloseAll(): Promise<string[]> {
    const windowIds: number[] = [];
    const nodeIds: string[] = [];
    for (const node of state.sync.tree.childrenOf(ROOT_ID)) {
      if (node.type === 'window' && node.chromeWindowId !== null) {
        windowIds.push(node.chromeWindowId);
        // A private window only closes.
        if (node.listId === PRIVATE_LIST) continue;
        nodeIds.push(node.id);
        state.sync.saveWindow(node.id);
      }
    }
    await Promise.all(windowIds.map((id) => ignoreGone(browser.windows.remove(id))));
    return nodeIds;
  }

  /**
   * Opens the saved tabs of an open window at their places, so that the window in the
   * browser matches the tree again, and brings it to the front.
   */
  async function openAllTabs(nodeId: string): Promise<Undoable | void> {
    if (state.sync.blockedByLock(nodeId, { all: true })) return refuseLocked(nodeId);
    const node = state.sync.tree.get(nodeId);
    if (node?.type !== 'window' || node.chromeWindowId === null) return;
    const opened: string[] = [];
    const staySaved: string[] = [];
    // In tree order, so that each tab finds the ones before it already open.
    for (const tab of state.sync.tree.descendantsOf(nodeId)) {
      if (tab.type !== 'tab' || tab.chromeTabId !== null) continue;
      const plan = state.sync.restorePlan(tab.id);
      if (plan?.kind !== 'tab') continue;
      if (await openTab(plan.tab, plan.chromeWindowId, await tabIndexFor(plan), staySaved)) {
        opened.push(tab.id);
      }
    }
    tellStaySaved(staySaved);
    await applyGroups(nodeId);
    await browser.windows.update(node.chromeWindowId, { focused: true });
    if (opened.length === 0) return;
    return {
      label: t.background.tabsOpened(opened.length),
      close: opened,
    };
  }

  /**
   * Keeps the window being opened in the session; false if that failed (the session's
   * memory is full, say): logged, and a stop on the way would bring the window back as a
   * new one with every tab twice.
   */
  async function rememberOpening(opening: OpeningWindow): Promise<boolean> {
    try {
      await browser.storage.session?.set({ [OPENING_SESSION_KEY]: opening });
      return true;
    } catch (error) {
      log('opening-record-error', { message: error instanceof Error ? error.name : 'error' });
      return false;
    }
  }

  /** The window being opened, as kept in the session. */
  async function keptOpening(): Promise<OpeningWindow | undefined> {
    // ignore: unknown counts as no window being opened; the tree keeps both, nothing is lost.
    const items = await browser.storage.session?.get(OPENING_SESSION_KEY).catch(() => undefined);
    return items?.[OPENING_SESSION_KEY] as OpeningWindow | undefined;
  }

  /**
   * Forgets the window being opened once the tree's links to it are saved: in a task of its
   * own, which runs after the current one's changes are written, and only once they are in
   * the database (a failed save waits for the next one that works). Forgotten before, a stop
   * would leave the opened window to come back as a new one, with every tab twice. Not if
   * another opening took its place meanwhile.
   */
  function forgetOpeningLater(windowNodeId: NodeId): void {
    enqueue(() =>
      commit.whenSaved(async () => {
        if ((await keptOpening())?.windowNodeId !== windowNodeId) return;
        // ignore: kept: the next start finds the window it names already linked.
        await browser.storage.session?.remove(OPENING_SESSION_KEY).catch(() => undefined);
      }),
    );
  }

  /**
   * On waking: a saved window the background was opening when it stopped is linked to
   * the browser window it opened in (see `TreeSync.resumeOpening`), and its remaining tabs
   * open. `newWindowIds`: browser windows the tree did not know before waking. Runs in the
   * start's task, after `reconcile`.
   */
  async function resumeOpening(newWindowIds: readonly number[]): Promise<void> {
    const kept = await keptOpening();
    if (!kept) return;
    try {
      const resumed = state.sync.resumeOpening(kept.windowNodeId, {
        windowId: kept.windowId,
        emptyTabId: kept.emptyTabId,
        newWindowIds,
      });
      log('resume-opening', {
        node: kept.windowNodeId,
        known: kept.windowId !== undefined,
        window: resumed?.windowId,
      });
      if (!resumed) return;
      const tabs = kept.tabs
        .map((id) => state.sync.tree.get(id))
        .filter((n): n is TabNode => n?.type === 'tab' && n.chromeTabId === null);
      await fillWindow(kept.windowNodeId, resumed.windowId, tabs, resumed.emptyTabId, {
        atPlace: true,
      });
    } finally {
      forgetOpeningLater(kept.windowNodeId);
    }
  }

  async function restore(nodeId: string): Promise<void> {
    if (state.sync.blockedByLock(nodeId)) return refuseLocked(nodeId);
    const node = state.sync.tree.get(nodeId);
    const windowId = windowOf(state.sync.tree.map, nodeId)?.chromeWindowId ?? null;
    if (node?.type === 'group' && windowId !== null) return restoreGroup(node, windowId);
    const plan = state.sync.restorePlan(nodeId);
    log('restore', {
      node: nodeId,
      plan: plan?.kind,
      window: plan?.kind === 'tab' ? plan.chromeWindowId : plan?.windowNodeId,
    });
    if (!plan) return;

    if (plan.kind === 'tab') {
      const staySaved: string[] = [];
      const opened = await openTab(
        plan.tab,
        plan.chromeWindowId,
        await tabIndexFor(plan),
        staySaved,
      );
      if (!opened) {
        if (staySaved.length > 0) return tellStaySaved(staySaved);
        return notify(t.background.tabNotOpened(plan.tab.title));
      }
      // Into its group: the browser opens it outside, and the tree would follow that.
      if (plan.groupNodeId !== undefined) await applyGroups(plan.windowNodeId);
      await browser.tabs.update(opened.tab.id, { active: true });
      await browser.windows.update(plan.chromeWindowId, { focused: true });
      return;
    }

    // Remembered until done, in case the background stops on the way.
    const opening: OpeningWindow = {
      windowNodeId: plan.windowNodeId,
      tabs: plan.tabs.map((tab) => tab.id),
    };
    // Not opened at all when it cannot be remembered: the window stays saved.
    if (!(await rememberOpening(opening))) return notify(t.background.windowNotRemembered);
    try {
      await openSavedWindow(plan, opening);
    } finally {
      forgetOpeningLater(opening.windowNodeId);
    }
  }

  /** Opens a saved window with the planned tabs (see `restore`). */
  async function openSavedWindow(
    plan: Extract<RestorePlan, { kind: 'window' }>,
    opening: OpeningWindow,
  ): Promise<void> {
    const windowNode = state.sync.tree.require(plan.windowNodeId) as WindowNode;
    // Open on another member of the room too: it will be mirrored.
    const elsewhere = state.openOnOthers.get(plan.windowNodeId);
    if (elsewhere) notify(t.background.windowMirrored(elsewhere.join(', ')), { transient: true });
    const areas = await workAreas();
    const place = areas ? placeForOpening(windowNode, areas) : windowNode.bounds;
    // A list that opens privately opens its windows as private windows.
    const incognito = privately(listOf(state.sync.tree.map, plan.windowNodeId));
    // ignore: refused: said to the user right below; the window stays saved.
    const created = await createWindowAt(place, incognito ? { incognito } : {}).catch(
      () => undefined,
    );
    if (created?.id === undefined) {
      return notify(incognito ? t.background.privateNotAllowed : t.background.windowNotOpened);
    }
    state.sync.linkWindow(plan.windowNodeId, created.id);
    // Not remembered with its browser window (logged): the record from before still names the
    // saved window, and a start after a stop finds its browser window among the new ones.
    await rememberOpening({ ...opening, windowId: created.id, emptyTabId: created.tabs?.[0]?.id });
    // A side panel the user went here from comes along; docking, if on.
    broadcast({ type: 'window-opened', windowId: created.id });
    fitAfterAction(created.id);
    if (windowNode.state === 'maximized' || windowNode.state === 'fullscreen') {
      // Full screen comes back as such only on a Mac, where it is an ordinary way to work
      // (a Space of its own); elsewhere it is F11, which would hide the browser's controls.
      const fullscreen =
        windowNode.state === 'fullscreen' &&
        // ignore: unknown system: maximized instead of full screen.
        (await browser.runtime.getPlatformInfo().catch(() => undefined))?.os === 'mac';
      await browser.windows.update(created.id, { state: fullscreen ? 'fullscreen' : 'maximized' });
    }
    // Screen coordinates only, so that wrong positions can be traced (no titles).
    // ignore: the window is gone: logged without its place.
    const result = await browser.windows.get(created.id).catch(() => undefined);
    log('window-placed', {
      node: plan.windowNodeId,
      state: windowNode.state,
      bounds: windowNode.bounds,
      maximizedBounds: windowNode.maximizedBounds,
      screens: await screensForLog(),
      requested: place,
      result: result && {
        state: result.state,
        left: result.left,
        top: result.top,
        width: result.width,
        height: result.height,
      },
    });
    await fillWindow(plan.windowNodeId, created.id, plan.tabs, created.tabs?.[0]?.id);
  }

  /**
   * Opens saved tabs in a window that is being opened, then takes away the browser's empty
   * tab (once there are others) and brings the groups back.
   */
  async function fillWindow(
    windowNodeId: NodeId,
    windowId: number,
    tabs: readonly TabNode[],
    emptyTabId: number | undefined,
    { atPlace = false }: { atPlace?: boolean } = {},
  ): Promise<void> {
    // Tabs are opened one by one, so that one tab the browser refuses does not stop the
    // whole window. Such a tab opens as a placeholder page instead (in a normal window).
    const opened: BrowserTab[] = [];
    const placeholders: string[] = [];
    const staySaved: string[] = [];
    // The tab that was in front when the window was closed comes to the front again.
    const front = tabs.find((tab) => tab.active) ?? tabs[0];
    let frontTab: BrowserTab | undefined;
    for (const tabNode of tabs) {
      // At its place among the tabs already open (after a stop on the way).
      const plan = atPlace ? state.sync.restorePlan(tabNode.id) : undefined;
      const index = plan?.kind === 'tab' ? await tabIndexFor(plan) : undefined;
      const result = await openTab(tabNode, windowId, index, staySaved);
      if (!result) continue;
      opened.push(result.tab);
      if (tabNode === front) frontTab = result.tab;
      if (result.placeholder) placeholders.push(tabNode.title);
    }

    if (opened.length > 0) await browser.tabs.update((frontTab ?? opened[0]!).id, { active: true });
    // Only with other tabs: the last tab would take the window along.
    if (
      emptyTabId !== undefined &&
      // ignore: tabs unknown: the empty tab stays open.
      (await browser.tabs.query({ windowId }).catch(() => [])).some((tab) => tab.id !== emptyTabId)
    ) {
      await ignoreGone(browser.tabs.remove(emptyTabId));
    }
    await applyGroups(windowNodeId);
    if (placeholders.length > 0) {
      notify(t.background.openedAsPlaceholders(placeholders));
    }
    tellStaySaved(staySaved);
  }

  /**
   * Opens a saved group in its open window: its saved tabs open at their places, and the
   * browser group comes back. (A group in a saved window opens through `restore`.)
   */
  async function restoreGroup(group: GroupNode, chromeWindowId: number): Promise<void> {
    const staySaved: string[] = [];
    for (const tab of state.sync.tree.descendantsOf(group.id)) {
      if (tab.type !== 'tab' || tab.chromeTabId !== null) continue;
      const plan = state.sync.restorePlan(tab.id);
      if (plan?.kind === 'tab')
        await openTab(plan.tab, plan.chromeWindowId, await tabIndexFor(plan), staySaved);
    }
    tellStaySaved(staySaved);
    await applyGroups(group.parentId!);
    await browser.windows.update(chromeWindowId, { focused: true });
  }

  /**
   * When a window that something else opened (Tabs Outliner, the browser's "reopen closed
   * window") took on a saved window, this says so and makes it a step undo can take back.
   */
  function adoptedStep(): Undoable | undefined {
    const adopted = state.sync.takeAdopted();
    if (adopted.length === 0) return undefined;
    log('adopted', { nodes: adopted, links: windowLinks() });
    const names = adopted.map((id) => t.background.quoted(titleOf(id))).join(', ');
    notify(t.background.windowAdopted(names), { transient: true });
    return { label: t.background.windowsRecognized(names) };
  }

  /** The screens as the browser sees them, for the log. */
  async function screensForLog(): Promise<unknown> {
    try {
      return (await browser.system.display.getInfo()).map((d) => ({
        bounds: d.bounds,
        workArea: d.workArea,
        dpi: d.dpiX,
        primary: d.isPrimary,
      }));
    } catch {
      // ignore: screens unknown: the log entry goes without them.
      return undefined;
    }
  }

  /** Where in the browser's tab strip a restored tab goes: before its next open neighbour. */
  async function tabIndexFor(plan: { nextTabId?: number; previousTabId?: number }) {
    try {
      if (plan.nextTabId !== undefined) return (await browser.tabs.get(plan.nextTabId)).index;
      if (plan.previousTabId !== undefined) {
        return (await browser.tabs.get(plan.previousTabId)).index + 1;
      }
    } catch {
      // ignore: the neighbour closed meanwhile: appended instead.
    }
    return undefined;
  }

  /**
   * Opens a new window at the given position; without one, on Tab-Bat's screen. If
   * the browser rejects the position (it can when screens changed and could not be
   * checked), the window opens where the browser likes instead of not at all.
   */
  async function createWindowAt(
    bounds: WindowBounds | undefined,
    extra: Browser.windows.CreateData = {},
  ) {
    return openingWindow(async () => {
      let maximized = false;
      if (!bounds) {
        const place = await placeForNewWindow();
        if (place) {
          ({ maximized, ...bounds } = place);
        }
      }
      let created: Browser.windows.Window | undefined;
      if (bounds) {
        try {
          created = await browser.windows.create({ focused: true, ...extra, ...bounds });
        } catch (error) {
          console.warn('Tab-Bat: window position rejected', bounds, errorForLog(error));
        }
      }
      created ??= await browser.windows.create({ focused: true, ...extra });
      if (maximized && created?.id !== undefined) {
        // ignore: the window is gone: nothing to maximize.
        await browser.windows.update(created.id, { state: 'maximized' }).catch(() => undefined);
      }
      return created;
    });
  }

  /**
   * Whether a tab opens into a private window: by the list of the tab, and by what the
   * browser says of the window. A window it cannot tell about counts as private, which at
   * most keeps a tab saved.
   */
  async function intoPrivateWindow(tabNode: TabNode, windowId: number): Promise<boolean> {
    if (privately(listOf(state.sync.tree.map, tabNode.id))) return true;
    // ignore: unknown counts as private (below), which at most keeps a tab saved.
    const window = await browser.windows.get(windowId).catch(() => undefined);
    return window === undefined || window.incognito;
  }

  /**
   * The container a saved tab opens in again (Firefox): its own, unless it goes into a private
   * window, which has none, or the user has not allowed opening tabs in containers (the
   * permission `cookies`, which Firefox asks for to pass a container).
   */
  async function containerToOpen(
    tabNode: TabNode,
    privateWindow: boolean,
  ): Promise<string | undefined> {
    // Chrome has no containers and never holds this permission (an entry from a Firefox
    // backup opens without it there).
    if (privateWindow || !tabNode.container) return undefined;
    const allowed = await browser.permissions
      .contains({ permissions: ['cookies'] })
      // ignore: unknown counts as not allowed: the tab opens without its container.
      .catch(() => false);
    return allowed ? tabNode.container : undefined;
  }

  /**
   * Opens a saved tab node and links it. If the browser refuses the URL, a placeholder
   * page opens in its place, which keeps the window complete and explains the problem; not
   * in a private window (see `tabOpening`): there such a tab stays saved, and its title goes
   * into `staySaved` for the caller to tell.
   */
  async function openTab(
    tabNode: TabNode,
    windowId: number,
    index?: number,
    staySaved: string[] = [],
  ): Promise<{ tab: BrowserTab; placeholder: boolean } | undefined> {
    const privateWindow = await intoPrivateWindow(tabNode, windowId);
    // Firefox: into its container again, if the user allowed it (see `containerToOpen`).
    const container = await containerToOpen(tabNode, privateWindow);
    // A blank new tab opens as this browser's own (Firefox refuses chrome://newtab).
    const create = async (url: string, cookieStoreId?: string) => {
      state.openingSaved++;
      // The browser may report the tab before it is linked below, or its address late.
      state.sync.expectTab(tabNode.id);
      try {
        const properties: Browser.tabs.CreateProperties = {
          windowId,
          index,
          url: isNewTabPage(url) ? undefined : url,
          pinned: tabNode.pinned,
          active: false,
        };
        if (cookieStoreId === undefined) return toBrowserTab(await browser.tabs.create(properties));
        try {
          // Firefox's own property, which Chrome's typings do not know.
          const inContainer = { ...properties, cookieStoreId } as Browser.tabs.CreateProperties;
          return toBrowserTab(await browser.tabs.create(inContainer));
        } catch (error) {
          // The container was removed meanwhile: the tab opens without it, and its entry
          // keeps the container it had.
          console.warn('Tab-Bat: container refused', errorForLog(error));
          return toBrowserTab(await browser.tabs.create(properties));
        }
      } finally {
        state.openingSaved--;
      }
    };
    const how = tabOpening(tabNode.url, { privateWindow, ownOrigin: ownOrigin() });
    if (how === 'stay-saved') {
      staySaved.push(tabNode.title);
      return undefined;
    }
    let tab: BrowserTab | undefined;
    let placeholder = false;
    // An address that could run code or that someone else may have set: the
    // placeholder page, where one click opens it anyway.
    if (how === 'placeholder') {
      try {
        tab = await create(
          placeholderUrl(tabNode.url, tabNode.title, notOpenedReason(tabNode.url)),
        );
        placeholder = true;
      } catch {
        // ignore: refused: the caller leaves the tab saved.
        return undefined;
      }
    } else {
      try {
        tab = await create(tabNode.url, container);
      } catch (error) {
        console.warn('Tab-Bat: could not open a tab', errorForLog(error));
        if (privateWindow) {
          staySaved.push(tabNode.title);
          return undefined;
        }
        const fileAccess =
          tabNode.url.startsWith('file:') && !(await browser.extension.isAllowedFileSchemeAccess());
        try {
          tab = await create(
            placeholderUrl(tabNode.url, tabNode.title, fileAccess ? 'file-access' : 'blocked'),
          );
          placeholder = true;
        } catch {
          // ignore: refused: the caller leaves the tab saved.
          return undefined;
        }
      }
    }
    if (!tab) return undefined;
    // Not where it was asked for: the tree would follow it into another window, and with it
    // into another list. For an entry that must stay private, it is closed at once and the
    // entry stays saved where it is.
    if (
      tab.windowId !== windowId &&
      (privateWindow || listsCtl.keptPrivate(listOf(state.sync.tree.map, tabNode.id)))
    ) {
      console.warn('Tab-Bat: a tab opened in another window than asked for');
      await ignoreGone(browser.tabs.remove(tab.id));
      if (privateWindow) staySaved.push(tabNode.title);
      return undefined;
    }
    state.sync.linkTab(tabNode.id, tab);
    return { tab, placeholder };
  }

  /** Tells which tabs stayed saved because they cannot open in a private window. */
  function tellStaySaved(titles: readonly string[]): void {
    if (titles.length > 0) notify(t.background.notOpenedPrivately([...titles]));
  }

  /** Adds the windows of a backup as saved windows and reports what was added. */
  /** Deletes everything as a step undo can take back, and says so. */
  async function clearAllStep(): Promise<Undoable> {
    await clearAll();
    notify(t.background.allDeleted);
    return { label: t.background.everythingDeleted };
  }

  /**
   * Deletes everything in the tree, after an automatic backup of it. Windows open in the
   * browser come back as new, unnamed entries.
   */
  async function clearAll(): Promise<void> {
    await backup({ pinned: true });
    log('clear-all', { nodes: state.sync.tree.map.size });
    state.sync.clearAll();
    state.sync.reconcile(await readAllWindows());
  }

  /**
   * Adds the windows of a backup as saved windows and reports what was added. Imported
   * windows with the same tabs as open ones take those over, so that nothing is doubled.
   */
  /**
   * Whether a tree shown read only is a private list (also one that only private windows
   * open): `list:<id>` for the lists read only here.
   */
  function privateRemote(machineId: string): boolean {
    const listId = /^list:(.+)$/.exec(machineId)?.[1];
    return isListId(listId) && listsCtl.keptPrivate(listId);
  }

  /**
   * Opens tabs of another computer or of a list read only here: as a new window, or each
   * as a tab in the current window. Those of a private list open only in a new private
   * window, and only web pages: in a normal window, the tabs would become entries of a
   * normal list. Addresses Tab-Bat does not open by itself open as the placeholder page.
   */
  async function openFromRemote(
    machineId: string,
    tabs: readonly { url: string; title: string }[],
    asWindow: boolean,
  ): Promise<void> {
    if (tabs.length === 0) return;
    if (privateRemote(machineId)) {
      const urls = [...new Set(tabs.map((tab) => tab.url).filter((url) => canOpenPrivately(url)))];
      if (urls.length === 0) return notify(t.background.privateNothing);
      try {
        await createWindowAt(undefined, { incognito: true, url: urls });
      } catch (error) {
        console.warn('Tab-Bat: private window refused', error);
        return notify(t.background.privateNotAllowed);
      }
      const left = tabs.filter((tab) => !canOpenPrivately(tab.url)).map((tab) => tab.title);
      return tellStaySaved(left);
    }
    const safe = (url: string) =>
      openableUrl(url, ownOrigin()) ? url : placeholderUrl(url, url, notOpenedReason(url));
    if (asWindow) {
      await browser.windows
        .create({ url: tabs.map((tab) => safe(tab.url)), focused: true })
        // ignore: refused: nothing opens; the tree is not changed.
        .catch(() => undefined);
      return;
    }
    for (const tab of tabs) {
      // ignore: refused: this one does not open; the tree is not changed.
      await browser.tabs.create({ url: safe(tab.url) }).catch(() => undefined);
    }
  }

  /**
   * Copies windows (or tabs) of another computer's tree into this one, as saved entries
   * after the existing ones. Nothing of them is linked to windows open here.
   */
  function copyFromRemote(machineId: string, nodeIds: string[]): Undoable | void {
    const remote = allRemotes().find((r) => r.machine.id === machineId);
    if (!remote) return;
    // What is in a private list never goes into another one by a copy.
    if (privateRemote(machineId)) return notify(t.background.remoteCopyPrivate);
    const nodes = remoteCopy(remote.nodes, nodeIds, remote.machine.name, Date.now());
    try {
      const added = importBackup(state.sync.tree, soundBackup(createBackup(nodes)));
      return { label: t.background.remoteCopied(remote.machine.name, added.windows, added.tabs) };
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * Adds the windows of a backup (or replaces everything with them) and says what was
   * added. Gives whether anything was imported: false when it failed and nothing changed.
   */
  async function addFromBackup(
    load: () => BackupData | Promise<BackupData>,
    target?: ListId | 'keep',
    codes: string[] = [],
    {
      replace = false,
      listKeys = {},
    }: { replace?: boolean; listKeys?: Record<string, string> } = {},
  ): Promise<boolean> {
    let added: ImportResult;
    let locked: number;
    let keptSaved: number;
    let repaired: number;
    /** Everything was cleared for the import, which has not gone through yet. */
    let cleared = false;
    try {
      const sealed = await openPrivateLists(await load(), codes, listKeys);
      locked = sealed.locked;
      // Made sound, also what was sealed and what came from the store.
      const data = soundBackup(sealed.data);
      repaired = data.repaired ?? 0;
      if (replace) {
        // Everything goes only for a file that can take its place, whole.
        if (locked > 0) throw new Error(t.background.replaceLocked);
        const top = data.nodes.find((node) => node.id === ROOT_ID)?.children.length ?? 0;
        if (top === 0) throw new Error(t.background.replaceEmpty);
      }
      // Before anything is deleted: this writes keys and lists and can fail.
      const into = await listsCtl.importTarget(data, target, sealed.keys);
      if (replace) {
        await clearAll();
        cleared = true;
      }
      added = importBackup(state.sync.tree, data, undefined, into);
      // More archived windows than an archive keeps: the rest as saved windows, not left for
      // the next closed window to delete without a backup.
      keptSaved = state.sync.keepArchiveSurplus(added.windowIds);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (!cleared) {
        notify(reason);
        return false;
      }
      // Cleared, and then it failed: everything back as it was, in the same task, so that
      // the tree is never saved empty. What this task changed is all the clear's and the
      // import's (each task's changes are saved before the next one runs).
      log('replace-undone', { message: error instanceof Error ? error.name : 'error' });
      const changed = state.sync.tree.pendingChanges();
      state.sync.undo(changed.previous, changed.lists);
      notify(t.background.replaceFailed(reason));
      return false;
    }
    const linked = await linkOpenWindows(added.windowIds, added.wasOpen);
    const parts = [
      added.windows === 0
        ? t.background.noNewWindows
        : t.background.windowsAdded(added.windows, added.tabs),
      ...(linked > 0 ? [t.background.ofThemLinked(linked)] : []),
      ...(added.merged > 0 ? [t.background.alreadyPresent(added.merged)] : []),
      ...(added.differed > 0 ? [t.background.twinsDiffer(added.differed)] : []),
      ...(added.filled > 0 ? [t.background.tabsFilledIn(added.filled)] : []),
      ...(locked > 0 ? [t.background.privateListsLocked(locked)] : []),
      ...(added.left > 0 ? [t.background.privateEntriesLeft(added.left)] : []),
      ...(keptSaved > 0 ? [t.background.archivedKeptSaved(keptSaved)] : []),
      ...(repaired > 0 ? [t.background.entriesRepaired(repaired)] : []),
    ];
    notify(`${parts.join(', ')}.`);
    return true;
  }

  /**
   * Opens the private lists sealed in a backup with the keys given, or the ones on
   * this device; a list sealed with a passphrase (taken along when leaving it) with one of
   * the codes as its passphrase. Those nothing opens stay out (`locked`). A list taken
   * along by passphrase or in the clear becomes a new private list with a key of its own.
   * A list sealed before 0.41 that a key fits refuses the whole backup (`isOldBackup`).
   */
  async function openPrivateLists(
    data: BackupData,
    codes: string[],
    listKeys: Record<string, string> = {},
  ): Promise<{ data: BackupData; keys: Map<ListId, CryptoKey>; locked: number }> {
    const given = (await Promise.all(codes.map((code) => keyFromCode(code)))).filter(
      (key): key is CryptoKey => key !== undefined,
    );
    const keys = new Map<ListId, CryptoKey>();
    let locked = 0;
    for (const entry of data.sealed ?? []) {
      const { listId } = entry;
      if (entry.passphrase) {
        let opened = false;
        for (const code of codes) {
          try {
            data = await openSealedList(data, listId, (await keyForPassphrase(entry, code))!);
            keys.set(listId, (await generateKey()).key);
            opened = true;
            break;
          } catch (error) {
            // A backup too old to read is said as a whole, before anything changes.
            if (isOldBackup(error)) throw error;
            // Otherwise not this passphrase; a list none opens counts as locked below.
          }
        }
        if (!opened) locked++;
        continue;
      }
      const own = await loadListKey(listId);
      let opened = false;
      for (const key of [...given, ...(own ? [own] : [])]) {
        try {
          data = await openSealedList(data, listId, key);
          keys.set(listId, key);
          opened = true;
          break;
        } catch (error) {
          if (isOldBackup(error)) throw error;
          // Otherwise not this key; a list none opens counts as locked below.
        }
      }
      if (!opened) locked++;
    }
    // Opened before (see `unsealForImport`): with the key it had then. Taken along in the
    // clear: private again, with a new key.
    for (const list of data.lists ?? []) {
      if (!list.private || keys.has(list.id)) continue;
      const known = Object.hasOwn(listKeys, list.id) ? listKeys[list.id] : undefined;
      keys.set(
        list.id,
        (known ? await keyFromCode(known) : undefined) ?? (await generateKey()).key,
      );
    }
    const rest = { ...data };
    delete rest.sealed;
    return { data: rest, keys, locked };
  }

  /**
   * The private lists of an import file opened for choosing its windows: the opened file,
   * how many stayed locked, and each opened list's key as a code, which the import then
   * gives back so the list keeps it (a list taken along by passphrase keeps the new one).
   */
  async function unsealForImport(
    data: BackupData,
    codes: string[],
  ): Promise<{ data: BackupData; locked: number; listKeys: Record<string, string> }> {
    const opened = await openPrivateLists(data, codes);
    const listKeys: Record<string, string> = {};
    for (const [listId, key] of opened.keys) {
      const raw = await exportRaw(key);
      if (raw) listKeys[listId] = codeFromBytes(raw);
    }
    return { data: opened.data, locked: opened.locked, listKeys };
  }

  /**
   * Lets saved windows take over open windows with the same tabs (see
   * `TreeSync.adoptOpenWindows`), then brings order and links in line with the browser.
   */
  async function linkOpenWindows(
    candidateIds: string[],
    preferred: ReadonlySet<string> = new Set(),
    { loose = false }: { loose?: boolean } = {},
  ): Promise<number> {
    const linked = state.sync.adoptOpenWindows(candidateIds, preferred, { loose });
    // Reported by the caller; not a step of its own.
    state.sync.takeAdopted();
    log('link-open-windows', { candidates: candidateIds.length, linked, links: windowLinks() });
    if (linked > 0) state.sync.reconcile(await readAllWindows());
    return linked;
  }

  return {
    mirrorRoom,
    closeDeletedElsewhere,
    openAddedTabs,
    resumeOpening,
    followRoom,
    openTabBelow,
    currentTab,
    newTabAtEnd,
    newTabBelowCurrent,
    arrangeNewTab,
    pullTabsAlong,
    dropped,
    saveCloseCurrent,
    syncWindowById,
    activeTab,
    reportActiveTab,
    finishClosingLater,
    refuseLocked,
    newWindow,
    groupTabs,
    applyGroups,
    updateBrowserGroup,
    crossesPrivate,
    leavesPrivate,
    allowUserMove,
    moveAcross,
    keepSplits,
    resplitSoon,
    resplit,
    splitTabs,
    move,
    openWindowWith,
    moveWithin,
    moveIndex,
    takeBack,
    titleOf,
    activate,
    openTabIdsOf,
    onlyOpenTab,
    openNextFirst,
    nextFor,
    openNext,
    reopenWithNext,
    saveAndClose,
    saveCloseQuit,
    saveAndCloseAll,
    openAllTabs,
    restore,
    restoreGroup,
    adoptedStep,
    screensForLog,
    tabIndexFor,
    createWindowAt,
    openTab,
    clearAllStep,
    clearAll,
    copyFromRemote,
    openFromRemote,
    addFromBackup,
    openPrivateLists,
    unsealForImport,
    linkOpenWindows,
  };
}
