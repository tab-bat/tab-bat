/**
 * The browser actions that move entries: in the tree and the tab strip (the index rule is
 * in move-index.ts), into a new window, between private and normal windows, and side by side
 * in a split view.
 */
import { browser } from 'wxt/browser';
import { errorForLog } from '../../diagnostics';
import { t } from '../../i18n';
import { placeForOpening, workAreas, type WindowBounds } from '../../screen';
import { listAt, listOf } from '../../tree/lists';
import { landingOf, openTabsIn, type Landing } from '../../tree/landing';
import { openBefore } from '../../tree/open-window';
import { neverStored, privateListsLeft, type MoveIntoList } from '../../tree/private-list';
import { canMove, windowOf } from '../../tree/rules';
import type { DropPosition, MoveResult } from '../../tree/sync';
import { ROOT_ID, type ListId, type NodeId, type TreeNode } from '../../tree/types';
import { fitAfterAction } from '../attach';
import type { TabMove } from '../../shared/mirror';
import { ignoreGone } from '../browser-io';
import type { Undoable } from '../commit';
import type { Background } from '../context';
import type { ClosingActions } from './closing';
import type { GroupActions } from './groups';
import { moveIndex as indexToMoveTo, movesLikeTree, movesWithin } from './move-index';
import type { OpeningActions } from './opening';
import type { TabActions } from './tabs';

type MoveTabs = Extract<MoveResult, { kind: 'move-tabs' }>;

/** What undo closes and opens again after a move between private and normal windows. */
export interface AcrossUndo {
  /** Open now in the other kind of window: closed (saved) before the entries go back. */
  close: NodeId[];
  /** Open before the move: opened again in their old kind of window after it. */
  reopen: NodeId[];
}

/** What undo closes and opens again after moves between private and normal windows. */
export function acrossUndo(parts: readonly AcrossUndo[]): Pick<Undoable, 'close' | 'reopen'> {
  const close = parts.flatMap((part) => part.close);
  const reopen = parts.flatMap((part) => part.reopen);
  return { ...(close.length > 0 ? { close } : {}), ...(reopen.length > 0 ? { reopen } : {}) };
}

/** What the user agreed to for a move, as a view or Tab-Bat's small window says it. */
export interface MoveAgreed {
  alone?: boolean;
  /** Between private and normal windows: closed and opened again in the other kind. */
  reopen?: boolean;
  /** Out of a private list into another (see privateListsLeft). */
  leave?: boolean;
}

export function createMoveActions(
  bg: Background,
  {
    applyGroups,
    keepSplits,
    resplitSoon,
    restore,
    openMovedTabs,
    collectStaySaved,
    tellStaySaved,
    openAllTabs,
    createWindowAt,
    windowInTime,
    openTabIdsOf,
    naming,
  }: Pick<GroupActions, 'applyGroups' | 'keepSplits' | 'resplitSoon'> &
    Pick<
      OpeningActions,
      | 'restore'
      | 'openMovedTabs'
      | 'collectStaySaved'
      | 'tellStaySaved'
      | 'openAllTabs'
      | 'createWindowAt'
      | 'windowInTime'
    > &
    Pick<ClosingActions, 'openTabIdsOf'> &
    Pick<TabActions, 'naming'>,
) {
  const { state, commit, lists: listsCtl, log, notify, broadcast, read } = bg;

  /** Moves tabs into a new window, opening a browser window if any of them are open. */
  async function newWindow(nodeIds: string[]): Promise<Undoable | void> {
    // Only entries of the first one's list: nothing crosses between lists here.
    const lead = nodeIds.find((id) => state.sync.tree.get(id));
    const list = lead === undefined ? undefined : listOf(state.sync.tree.map, lead);
    const moving = nodeIds.filter((id) => listOf(state.sync.tree.map, id) === list);
    const named = naming(moving, t.background.movedToNewWindow, t.background.moveToNewWindow);
    const before = new Map(state.sync.tree.map);
    const result = state.sync.newWindowWith(moving);
    if (!result) return;
    const [first, ...rest] = result.openTabIds;
    if (first === undefined) return named;
    const created = await windowForTab(undefined, first, () =>
      // Nothing moved: no window made in the tree either.
      state.sync.takeChangeBack(before, { saved: false }),
    );
    if (created?.id === undefined) return;
    state.sync.linkWindow(result.windowNodeId, created.id);
    if (rest.length > 0) {
      await ignoreGone(moveToWindow(rest, created.id, -1));
    }
    await applyGroups(result.windowNodeId);
  }

  /**
   * A browser window made with an open tab, which moves into it. Without one (refused, not
   * handed back, or not made in time) that is said, `failed` takes back what the caller did for
   * it, and the tree follows the browser again: the tabs are where they were, or already in a
   * window it made all the same. For a tab of a private window the call says so: Chrome goes by
   * that alone, not by the tab, and refuses a tab of the other kind (Firefox takes both, when
   * they agree).
   */
  async function windowForTab(
    place: WindowBounds | undefined,
    tabId: number,
    failed: () => void = () => undefined,
  ): ReturnType<typeof createWindowAt> {
    let slow = false;
    // One that comes late has the tab: its events bring it into the tree.
    const late = { gaveUp: () => void (slow = true), answered: () => undefined };
    const node = state.sync.nodeOfTab(tabId);
    // As the tab is: its list may open privately only since its window opened.
    // ignore: not readable: as its list opens.
    const tab = await browser.tabs.get(tabId).catch(() => undefined);
    const incognito =
      tab?.incognito ?? (!!node && listsCtl.privately(listOf(state.sync.tree.map, node.id)));
    const extra = { tabId, ...(incognito ? { incognito } : {}) };
    // ignore: refused: said below, and the tree reads the windows again.
    const created = await createWindowAt(place, extra, { late }).catch(() => undefined);
    if (created?.id !== undefined) return created;
    notify(slow ? t.background.newWindowSlow : t.background.movingRefused, { outcome: 'failed' });
    failed();
    for (const window of await read.allWindows()) state.sync.syncWindow(window);
    // A window that has its tabs again is not emptied by the move: closed later, it is a
    // window closed as any, with its own step.
    for (const [windowId, id] of state.movedAway) {
      if (openTabIdsOf(id).length > 0) state.movedAway.delete(windowId);
    }
    return undefined;
  }

  /**
   * Whether entries would go between the private list and a normal one: the browser
   * cannot move tabs between private and normal windows. Says so, and refuses.
   */
  function crossesPrivate(nodeIds: readonly NodeId[], to: ListId): boolean {
    return nodeIds.some(
      (id) =>
        state.sync.tree.get(id) &&
        listsCtl.privately(listOf(state.sync.tree.map, id)) !== listsCtl.privately(to),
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

  /** Open tabs, or a whole window with them, that change between private and normal windows. */
  interface ChangingKind {
    tabs: { id: NodeId; tabId: number }[];
    /** The browser window that closes as a whole; null: only the tabs close. */
    windowId: number | null;
    /** The browser windows they are in. */
    sources: number[];
    /** Other open tabs move in the same change: it cannot be taken back as a whole. */
    withOthers?: boolean;
  }

  /** What did not change its kind of window (`changeKind`). */
  interface NotChanged {
    /** None opened: the whole change is taken back, as if it had not been asked for. */
    back: boolean;
    /** The tabs still open where they were, their entries with them. */
    stayed: ReadonlySet<NodeId>;
  }

  /**
   * Moves what is open between private and normal windows, in the order that loses nothing:
   * `change` moves the entries in the tree (as saved ones; the browser still has their tabs),
   * they are stored, `open` opens them in their new kind of window, and only then the old tabs
   * close. So the browser is never left without a window, with which it would quit in the
   * middle, and a stop on the way leaves a page open or stored, at worst both. `open` says
   * whether anything was to open.
   *
   * In the private windows entries are never stored, and a save can fail. Then an old tab
   * closes only if its new one opened: the others stay open where they are, with their
   * entries; if none opened, nothing has changed (`NotChanged`).
   */
  async function changeKind(
    old: ChangingKind,
    change: () => unknown,
    open: () => Promise<boolean>,
  ): Promise<NotChanged> {
    const { tabs, windowId } = old;
    const before = new Map(state.sync.tree.map);
    const exists = (id: NodeId) => state.sync.tree.get(id) !== undefined;
    const keptNowhere = (id: NodeId) => neverStored(listOf(state.sync.tree.map, id));
    let unsaved = false;
    let saved = false;
    let wanted: boolean;
    let refused: string[];
    try {
      await change();
      if (tabs.some(({ id }) => exists(id) && !keptNowhere(id))) {
        // A save that fails is tried again with the task's own, and said there.
        saved = await commit.saveConfirmedMove();
        unsaved = !saved;
      }
      ({ value: wanted, staySaved: refused } = await collectStaySaved(open));
    } catch (error) {
      await stayOpen(
        old,
        before,
        tabs.filter(({ id }) => exists(id) && !isOpenNow(id)),
        saved,
      );
      throw error;
    }
    const staying = tabs.filter(
      ({ id }) => exists(id) && !isOpenNow(id) && (unsaved || (wanted && keptNowhere(id))),
    );
    const outcome = tabs.some(({ id }) => isOpenNow(id)) ? 'partly' : 'failed';
    const titles = new Set(staying.map(({ id }) => titleOf(id)));
    const result = await stayOpen(old, before, staying, saved);
    // Said as it is: still open there, or saved where it went.
    const stillOpen = refused.filter((title) => titles.has(title));
    if (stillOpen.length > 0) notify(t.background.notMovedPrivately(stillOpen), { outcome });
    if (result.back) return result;
    tellStaySaved(
      refused.filter((title) => !titles.has(title)),
      outcome === 'partly',
    );
    const closing = tabs.filter(({ id }) => !result.stayed.has(id)).map(({ tabId }) => tabId);
    const whole = windowId !== null && result.stayed.size === 0;
    await keepBrowserOpen({ tabIds: closing, windowIds: whole ? [windowId] : [] });
    if (!whole) emptiedByClosing(old.sources, closing);
    if (whole) await ignoreGone(browser.windows.remove(windowId));
    else if (closing.length > 0) await ignoreGone(browser.tabs.remove(closing));
    return result;
  }

  const titleOf = (id: NodeId) => {
    const node = state.sync.tree.get(id);
    return node?.type === 'tab' ? node.title : '';
  };

  /**
   * Tabs that were to close stay open after all (`staying`). All of them: the tree goes back
   * to how it was `before`, with the name and the saved tabs of their window, and a window
   * opened for them closes again. Some: their entries go back to the window they are open in.
   */
  async function stayOpen(
    { tabs, windowId, sources, withOthers = false }: ChangingKind,
    before: ReadonlyMap<NodeId, TreeNode>,
    staying: readonly { id: NodeId; tabId: number }[],
    saved: boolean,
  ): Promise<NotChanged> {
    const stayed = new Set(staying.map(({ id }) => id));
    if (staying.length === 0) return { back: false, stayed };
    const closing = new Set(tabs.filter(({ id }) => !stayed.has(id)).map(({ tabId }) => tabId));
    const back = closing.size === 0 && !withOthers;
    if (windowId !== null) state.sync.staysOpen(windowId);
    if (back) {
      const opened = [...state.sync.tree.map.values()].flatMap((node) => {
        if (node.type !== 'window' || node.chromeWindowId === null) return [];
        const then = before.get(node.id);
        const same = then?.type === 'window' && then.chromeWindowId === node.chromeWindowId;
        return same ? [] : [{ id: node.id, windowId: node.chromeWindowId }];
      });
      for (const window of opened) state.sync.saveWindow(window.id);
      state.sync.takeChangeBack(before, { saved });
      for (const window of opened) await ignoreGone(browser.windows.remove(window.windowId));
    }
    for (const id of sources) {
      const window = await read.window(id);
      if (!window) continue;
      // Those that close now are not taken in again.
      const left = { ...window, tabs: window.tabs.filter((tab) => !closing.has(tab.id)) };
      if (back) state.sync.syncWindow(left);
      else state.sync.takeTabsBack(left, staying, before);
    }
    log('move-across-stayed', { tabCount: staying.length, back });
    return { back, stayed };
  }

  /**
   * Before old tabs close in a move between private and normal windows: a normal
   * window of `windowIds` whose last open tabs they are closes with them, without a step of its
   * own (see `emptiedBy`). A private window's steps go with it anyway.
   */
  function emptiedByClosing(windowIds: readonly number[], tabIds: readonly number[]): void {
    const closing = new Set(tabIds);
    for (const node of state.sync.tree.childrenOf(ROOT_ID)) {
      if (node.type !== 'window' || node.chromeWindowId === null) continue;
      if (!windowIds.includes(node.chromeWindowId) || neverStored(node.listId)) continue;
      const open = openTabIdsOf(node.id).flatMap((id) => tabIdOf(id) ?? []);
      if (open.every((id) => closing.has(id))) emptied(node.chromeWindowId, node.id);
    }
  }

  /**
   * Before tabs or windows close in the middle of a move: when they are all the browser has
   * open, the Tab-Bat window opens first, as the browser quits with its last window and the
   * rest of the move (what opens after it, its step, what only the session keeps) would be gone.
   */
  async function keepBrowserOpen(closing: {
    tabIds: readonly number[];
    windowIds: readonly number[];
  }): Promise<void> {
    if (closing.tabIds.length + closing.windowIds.length === 0) return;
    const stays = (await read.allWindows()).some(
      (window) =>
        !closing.windowIds.includes(window.id) &&
        window.tabs.some((tab) => !closing.tabIds.includes(tab.id)),
    );
    if (stays) return;
    await windowInTime(bg.showTreeWindow()).catch((error: unknown) =>
      log('tree-window-error', { message: errorForLog(error) }),
    );
  }

  /** Whether an entry is open in the browser now. */
  function isOpenNow(id: NodeId): boolean {
    const now = state.sync.tree.get(id);
    return (
      (now?.type === 'window' && now.chromeWindowId !== null) ||
      (now?.type === 'tab' && now.chromeTabId !== null)
    );
  }

  /**
   * Moves an entry between private and normal windows, after the user agreed: the
   * browser cannot move tabs there, so the entry moves as saved, opens in the other kind of
   * window, and what was open closes (`changeKind`). It opens in an open window there, in a
   * closed one as "Open tabs moved into a closed window" says (as `move` does between normal
   * windows). A window merged into another goes by the same rule: its entry is gone then, and
   * its tabs are tabs moved into the target. The caller makes sure first that the move can
   * happen: what closes here is not put back.
   * Gives what undo needs for it (see `takeBack`): what is open now in the other kind of
   * window, to close (saved) before the entry goes back, and what was open before, to open
   * again in its old kind of window afterwards.
   */
  async function moveAcross(nodeId: NodeId, doMove: () => unknown): Promise<AcrossUndo> {
    const node = state.sync.tree.get(nodeId);
    if (!node) return { close: [], reopen: [] };
    const openTabs = openTabsOf(nodeId);
    const windowId = node.type === 'window' ? node.chromeWindowId : null;
    const source = windowOf(state.sync.tree.map, nodeId)?.chromeWindowId ?? null;
    // A one-by-one window opens again with the tabs open now (see `restore`).
    const asItWas = openBefore([node, ...state.sync.tree.descendantsOf(nodeId)]);
    log('move-across', { node: nodeId, tabCount: openTabs.length });
    commit.allowCrossing('confirmed-move');
    // What did not open again (refused, gone) stays saved where it went: nothing to close.
    // `saveAndClose` would skip it anyway; filtered here so that the undo does not rely on that.
    let undo: AcrossUndo = { close: [], reopen: [] };
    const { back, stayed } = await changeKind(
      { tabs: openTabs, windowId, sources: source === null ? [] : [source] },
      () => {
        if (windowId !== null) state.sync.saveWindow(nodeId);
        else for (const tab of openTabs) state.sync.saveTab(tab.id);
        return doMove();
      },
      async () => {
        const merged = windowId !== null && !state.sync.tree.get(nodeId);
        if (windowId !== null && !merged) {
          await restore(nodeId, { asItWas });
          undo = { close: [nodeId].filter(isOpenNow), reopen: [nodeId] };
          return true;
        }
        const moved = openTabs.map((tab) => tab.id);
        // Undo of a merge brings the window's entry back, and opens it as a whole.
        const reopen = merged ? [nodeId] : moved;
        undo = { close: [], reopen };
        const into = windowOf(state.sync.tree.map, moved[0] ?? nodeId);
        const intoClosed = into !== undefined && into.chromeWindowId === null;
        // Into a closed window: it opens with them, or with all its tabs, or they stay saved there.
        if (intoClosed && state.moveIntoSaved === 'close') return false;
        await openMovedTabs(moved, {
          front: moved.find((id) => asItWas.front.has(id)),
          asWindow: merged,
        });
        if (intoClosed && isOpenNow(into.id)) {
          if (state.moveIntoSaved === 'open-all') await openAllTabs(into.id);
          // Undo closes the window again, as after a move between normal windows.
          undo = { close: [into.id], reopen };
        } else undo = { close: moved.filter(isOpenNow), reopen };
        return true;
      },
    );
    if (back) return { close: [], reopen: [] };
    if (stayed.size === 0) return undo;
    // Still open where they were: undo opens only the others there.
    return {
      ...undo,
      reopen: openTabs.flatMap((tab) => (stayed.has(tab.id) ? [] : [tab.id])),
    };
  }

  /** The open tabs of an entry and everything below it, with their browser ids. */
  function openTabsOf(id: NodeId): { id: NodeId; tabId: number }[] {
    return [state.sync.tree.get(id), ...state.sync.tree.descendantsOf(id)].flatMap((n) =>
      n?.type === 'tab' && n.chromeTabId !== null ? [{ id: n.id, tabId: n.chromeTabId }] : [],
    );
  }

  /**
   * Moves entries from inside windows (see `looseIntoList`) into a new saved window at the
   * end of a list: put on the list's head. Open tabs open that window with them or close and
   * stay saved there, as the setting for moving into a saved window says. Those that change
   * between private and normal windows (agreed by the user) close first and open again in
   * it, as the browser cannot move them there. Gives what undo closes and opens again: the
   * window if it opened, and every tab that was open before, back where it was.
   */
  async function intoNewWindow(
    entries: readonly MoveIntoList[],
    listId: ListId,
  ): Promise<AcrossUndo> {
    const ids = entries.map((entry) => entry.id);
    await keepSplits(ids);
    const map = new Map(state.sync.tree.map);
    const sources = [...new Set(ids.flatMap((id) => windowOf(map, id)?.id ?? []))];
    const wereOpen = ids.flatMap((id) => openTabsOf(id).map((tab) => tab.id));
    const crossing = entries.filter((entry) => entry.reopen);
    // The move the user agreed to (the handler checked `reopen`), saved tabs too: as in
    // `moveAcross`, the mark does not depend on what is open.
    if (crossing.length > 0) commit.allowCrossing('confirmed-move');
    const across = crossing.flatMap((entry) => openTabsOf(entry.id));
    if (across.length > 0) log('move-across', { tabCount: across.length });
    const keepOpen = state.moveIntoSaved !== 'close';
    let made: ReturnType<typeof state.sync.newWindowInList>;
    const { stayed } = await changeKind(
      {
        tabs: across,
        withOthers: wereOpen.length > across.length,
        windowId: null,
        sources: sources.flatMap((id) => {
          const source = state.sync.tree.get(id);
          return source?.type === 'window' && source.chromeWindowId !== null
            ? [source.chromeWindowId]
            : [];
        }),
      },
      () => {
        for (const tab of across) state.sync.saveTab(tab.id);
        // It refuses only entries that are not inside a window, which `looseIntoList` never
        // gives, and a list the caller checked (`listKnown`).
        made = state.sync.newWindowInList(ids, listId, { keepOpen });
      },
      async () => {
        if (!made) return false;
        const { windowNodeId, result } = made;
        log('move-into-new-window', { node: windowNodeId, tabCount: wereOpen.length });
        if (result.kind === 'close-tabs') await ignoreGone(browser.tabs.remove(result.tabIds));
        if (result.kind === 'open-window') {
          for (const id of sources) {
            const source = state.sync.tree.get(id);
            if (
              source?.type === 'window' &&
              source.chromeWindowId !== null &&
              openTabIdsOf(id).length === 0
            ) {
              emptied(source.chromeWindowId, id);
            }
          }
          await openWindowWith(windowNodeId, result.tabIds, () => {
            // Back whole, each at its place, with what hangs below it: those that move as they
            // are. The others are saved here by now, and open in the window below.
            const back = entries.filter((entry) => !entry.reopen && state.sync.tree.get(entry.id));
            const places = back.map(({ id }) => {
              const parentId = map.get(id)!.parentId!;
              return { id, parentId, index: map.get(parentId)!.children.indexOf(id) };
            });
            for (const { id, parentId, index } of places.sort((a, b) => a.index - b.index)) {
              state.sync.tree.move(id, parentId, index);
            }
          });
          // No window came, and everything went back: none is left empty here.
          const window = state.sync.tree.get(windowNodeId);
          if (window?.type !== 'window') return false;
          if (window.chromeWindowId === null && window.children.length === 0) {
            state.sync.deleteNode(windowNodeId);
            state.sync.tree.forgetUnchanged();
            return false;
          }
        }
        if (!keepOpen) return false;
        // Those that change between private and normal windows open in it.
        if (across.length > 0) await openMovedTabs(across.map((tab) => tab.id));
        if (state.moveIntoSaved === 'open-all') await openAllTabs(windowNodeId);
        return true;
      },
    );
    if (!made) return { close: [], reopen: wereOpen };
    const { windowNodeId } = made;
    for (const id of sources) await applyGroups(id);
    const window = state.sync.tree.get(windowNodeId);
    const opened = window?.type === 'window' && window.chromeWindowId !== null;
    // Those still open where they were (see `changeKind`) are not opened again by undo.
    return {
      close: opened ? [windowNodeId] : [],
      reopen: wereOpen.filter((id) => !stayed.has(id)),
    };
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
    log('split', { tabCount: 2 });
    await browser.tabs
      .createSplit([first.chromeTabId, second.chromeTabId])
      .catch(() => notify(t.background.splitRefused));
  }

  /**
   * Moves a node in the tree, or merges a window into another, and brings the browser in
   * line. One step to undo, but for open tabs of the private windows. Open tabs moved within
   * their window, to another open window or with a window merged into another are moved back by
   * undo as they are, open (`moveBack`), so they keep their history and what was typed in them.
   * A window the move empties closes without a step of its own: undoing the move brings it back.
   */
  async function move(
    nodeId: string,
    targetId: string,
    position: DropPosition,
    alone = false,
  ): Promise<Undoable | void> {
    const merging = state.sync.tree.get(nodeId)?.type === 'window' && position === 'inside';
    // Named before the move: a merged window is gone after it.
    const named = merging
      ? naming([targetId], t.background.mergedInto, t.background.mergeWindows)
      : naming([nodeId], t.background.moved, t.background.move);
    const sourceWindowId = windowOf(state.sync.tree.map, nodeId)?.id;
    const openMoved = openTabNodes(nodeId);
    await keepSplits([nodeId]);
    const before = new Map(state.sync.tree.map);
    const result = state.sync.move(nodeId, targetId, position, {
      alone,
      keepOpen: state.moveIntoSaved !== 'close',
    });
    if (!result) return;
    if (result.kind === 'none') {
      return named;
    }
    if (result.kind === 'close-tabs') {
      emptiedBy(sourceWindowId, merging);
      await ignoreGone(browser.tabs.remove(result.tabIds));
      // Undo: they go back, saved, and open again where they were; a merged window as a whole.
      if (merging) return { ...named, reopen: [nodeId] };
      return { ...named, ...(openMoved.length > 0 ? { reopen: openMoved } : {}) };
    }
    if (result.kind === 'open-window') {
      emptiedBy(sourceWindowId, merging);
      const moved = result.tabIds.flatMap((tabId) => state.sync.nodeOfTab(tabId)?.id ?? []);
      const opened = await openWindowWith(result.windowNodeId, result.tabIds, () =>
        // Nothing moved: what hangs below the tabs, and a window merged, are as they were.
        state.sync.takeChangeBack(before, { saved: false }),
      );
      if (!opened) return { ...named, onlyInOthers: true, refused: true };
      if (state.moveIntoSaved === 'open-all') await openAllTabs(result.windowNodeId);
      if (sourceWindowId !== undefined) await timed('move-groups', sourceWindowId, applyGroups);
      // Undo: the window closes again, the tabs go back and open where they were.
      return {
        ...named,
        close: [result.windowNodeId],
        reopen: moved,
      };
    }
    const destinationId = merging ? targetId : windowOf(state.sync.tree.map, nodeId)?.id;
    if (!result.sameWindow) emptiedBy(sourceWindowId, merging);
    try {
      if (result.sameWindow) await moveWithin(result);
      else await moveToWindow(result.tabIds, result.windowId, await moveIndex(result));
    } catch (error) {
      console.warn('Tab-Bat: could not move tabs', errorForLog(error));
      notify(t.background.movingRefused, { outcome: 'failed' });
      // Not emptied after all: closed later, it is a window closed as any.
      const source = sourceWindowId === undefined ? undefined : state.sync.tree.get(sourceWindowId);
      if (source?.type === 'window' && source.chromeWindowId !== null) {
        state.movedAway.delete(source.chromeWindowId);
      }
      // Nothing moved: a window merged has its name and marks again, saved entries are where
      // they were. Then the tree follows the browser, also for tabs that did move.
      state.sync.takeChangeBack(before, { saved: false });
      for (const window of await read.allWindows()) state.sync.syncWindow(window);
      // Back to where they were, those the browser did move before it refused.
      return { ...named, moveBack: openMoved, onlyInOthers: true, refused: true };
    }
    resplitSoon();
    // Tabs moved into, out of or between groups.
    if (destinationId !== undefined) await timed('move-groups', destinationId, applyGroups);
    if (sourceWindowId !== undefined && sourceWindowId !== destinationId) {
      await timed('move-groups', sourceWindowId, applyGroups);
    }
    // The browser can keep tabs elsewhere (a pinned one stays left), and a pinned one loses its
    // pin in another window: that is the step then, and undo pins it again.
    if (destinationId !== undefined) await followStrip(destinationId, openMoved);
    // Undo moves them back, open. Within the private windows no step of its own: the browser
    // keeps its order there, and the tree follows. In a move with others it must not cost
    // those their step: a normal tab moved into a private window would be lost with it.
    const landed = merging ? targetId : nodeId;
    if (neverStored(listOf(state.sync.tree.map, landed))) {
      return { ...named, moveBack: openMoved, onlyInOthers: true };
    }
    return { ...named, moveBack: openMoved };
  }

  /**
   * The tree follows the browser where its strip has a window's tabs in another order, or the
   * tabs `moved` there pinned or not.
   */
  async function followStrip(windowNodeId: NodeId, moved: readonly NodeId[]): Promise<void> {
    const node = state.sync.tree.get(windowNodeId);
    if (node?.type !== 'window' || node.chromeWindowId === null) return;
    const window = await read.window(node.chromeWindowId);
    if (!window) return;
    const strip = window.tabs.map((tab) => tab.id);
    const order = openTabIdsOf(windowNodeId).flatMap((id) => tabIdOf(id) ?? []);
    const known = new Set(order);
    const there = strip.filter((id) => known.has(id));
    const wanted = order.filter((id) => strip.includes(id));
    const pinned = new Map(window.tabs.map((tab) => [tab.id, tab.pinned]));
    const pinOther = moved.some((id) => {
      const tab = state.sync.tree.get(id);
      const now = tab?.type === 'tab' ? pinned.get(tab.chromeTabId ?? -1) : undefined;
      return tab?.type === 'tab' && now !== undefined && now !== tab.pinned;
    });
    if (pinOther || there.some((id, i) => id !== wanted[i])) state.sync.syncWindow(window);
  }

  /** The browser's id of an entry's tab, null when it is not open. */
  function tabIdOf(id: NodeId): number | null {
    const node = state.sync.tree.get(id);
    return node?.type === 'tab' ? node.chromeTabId : null;
  }

  /** A browser window the move emptied (`merged`: into another window, see `mergedAway`). */
  function emptied(windowId: number, nodeId: NodeId, merged = false): void {
    state.movedAway.set(windowId, nodeId);
    if (merged) state.mergedAway.add(nodeId);
    else state.mergedAway.delete(nodeId);
  }

  /**
   * An open window that the move just made (in the tree) has no open tab left: when the
   * browser closes it, it is no step of its own ("Window closed"), so that undo takes back the
   * move first and brings the window back with it.
   */
  function emptiedBy(sourceWindowId: NodeId | undefined, merged = false): void {
    const source = sourceWindowId === undefined ? undefined : state.sync.tree.get(sourceWindowId);
    if (
      source?.type === 'window' &&
      source.chromeWindowId !== null &&
      openTabIdsOf(source.id).length === 0
    ) {
      emptied(source.chromeWindowId, source.id, merged);
    }
  }

  /**
   * Undo and redo of a move of open tabs (`Undoable.moveBack`), with the tree already
   * taken back: the tabs that are still open go where the tree has them now, without loading
   * again (history, scroll and what was typed stay), in the tree's order; into a window that
   * has closed meanwhile, it opens with them. A window they empty closes without a step of its
   * own; one of `notBefore` (it was not there before what is taken back: a window merged, on
   * redo) goes then. Those in `pinned` lost their pin by the move (the browser takes it between
   * windows) and get it back. Returns those the browser refused to move to another window: the caller
   * closes them saved and opens them again. Refused within their window, they stay open where
   * they are, and the tree follows.
   */
  async function moveBack(
    nodeIds: readonly NodeId[],
    {
      notBefore = new Set(),
      pinned = new Set(),
    }: { notBefore?: ReadonlySet<NodeId>; pinned?: ReadonlySet<NodeId> } = {},
  ): Promise<NodeId[]> {
    const failed: NodeId[] = [];
    // A split view moves tab by tab, too.
    await keepSplits(nodeIds);
    const byWindow = new Map<NodeId, NodeId[]>();
    for (const id of nodeIds) {
      const node = state.sync.tree.get(id);
      // Closed or gone since: nothing open to move.
      if (node?.type !== 'tab' || node.chromeTabId === null) continue;
      const window = windowOf(state.sync.tree.map, id);
      if (!window) continue;
      byWindow.set(window.id, [...(byWindow.get(window.id) ?? []), id]);
    }
    // The windows the tabs leave, by the browser's window ids: one left without an open tab
    // in the tree closes without a step of its own, as after the move itself (`emptiedBy`).
    // Otherwise, after a redo, its closing would be a step "Window closed" that also clears
    // the redo list, and the next undo would take back that instead of the move.
    const leaving = new Map<number, NodeId[]>();
    for (const id of [...byWindow.values()].flat()) {
      const tabId = tabIdOf(id);
      // ignore: a tab gone meanwhile leaves no window; its move below fails and is said.
      const tab = tabId === null ? undefined : await browser.tabs.get(tabId).catch(() => undefined);
      if (tab?.windowId === undefined) continue;
      leaving.set(tab.windowId, [...(leaving.get(tab.windowId) ?? []), id]);
    }
    for (const windowId of leaving.keys()) {
      const source = state.sync.tree
        .childrenOf(ROOT_ID)
        .find((n) => n.type === 'window' && n.chromeWindowId === windowId);
      if (source && openTabIdsOf(source.id).length === 0) {
        emptied(windowId, source.id, notBefore.has(source.id));
      }
    }
    /** A tab that stays where it is: its window is not emptied after all. */
    const stays = (id: NodeId) => {
      for (const [windowId, ids] of leaving) {
        if (ids.includes(id)) state.movedAway.delete(windowId);
      }
    };
    for (const [windowNodeId, ids] of byWindow) {
      const window = state.sync.tree.get(windowNodeId);
      if (window?.type !== 'window') continue;
      const open =
        window.chromeWindowId !== null &&
        (await browser.windows.get(window.chromeWindowId).then(
          () => true,
          () => false,
        ));
      if (!open) {
        // In the tree's order: the window opens with them, linked to its entry.
        const ordered = openTabIdsOf(windowNodeId).filter((id) => ids.includes(id));
        const tabIds = ordered.flatMap((id) => tabIdOf(id) ?? []);
        await openWindowWith(windowNodeId, tabIds);
        const now = state.sync.tree.get(windowNodeId);
        // Refused: said, and the tree follows the browser again (`openWindowWith`), so the
        // tabs stay open where they are, not closed and loaded anew there.
        if (now?.type !== 'window' || now.chromeWindowId === null) ordered.forEach(stays);
        else await orderBack(windowNodeId, now.chromeWindowId, ids, pinned);
        continue;
      }
      const here = new Set(leaving.get(window.chromeWindowId!));
      // Each at its place among the window's open tabs, in the tree's order.
      for (const id of openTabIdsOf(windowNodeId)) {
        if (!ids.includes(id) || here.has(id)) continue;
        const tabId = tabIdOf(id);
        const index = openTabIdsOf(windowNodeId).indexOf(id);
        if (tabId === null) continue;
        try {
          await moveToWindow([tabId], window.chromeWindowId!, index);
        } catch (error) {
          console.warn('Tab-Bat: could not move a tab back', errorForLog(error));
          stays(id);
          failed.push(id);
        }
      }
      await orderBack(windowNodeId, window.chromeWindowId!, ids, pinned);
    }
    resplitSoon();
    if (byWindow.size > 0) log('move-back', { tabCount: nodeIds.length - failed.length });
    return failed;
  }

  /**
   * The tabs `ids` of an open window back to where the tree has them, within its strip, those
   * in `pinned` pinned again first.
   */
  async function orderBack(
    windowNodeId: NodeId,
    windowId: number,
    ids: readonly NodeId[],
    pinned: ReadonlySet<NodeId>,
  ): Promise<void> {
    const tabs = await browser.tabs.query({ windowId });
    for (const tab of tabs) {
      const node = state.sync.nodeOfTab(tab.id!);
      if (!node || tab.pinned || !ids.includes(node.id) || !pinned.has(node.id)) continue;
      await ignoreGone(browser.tabs.update(tab.id!, { pinned: true }));
    }
    const strip = (await browser.tabs.query({ windowId })).map((tab) => tab.id!);
    const order = openTabIdsOf(windowNodeId).flatMap((id) => tabIdOf(id) ?? []);
    const moving = new Set(ids.flatMap((id) => tabIdOf(id) ?? []));
    try {
      await moveInStrip(movesLikeTree(strip, order, moving));
    } catch (error) {
      // Still open where they are: nothing to close and load again for their order.
      console.warn('Tab-Bat: could not move a tab back', errorForLog(error));
      notify(t.background.movingRefused, { outcome: 'partly' });
    }
  }

  /**
   * Moves open tabs to another window. Pinned ones are unpinned first: Chrome takes the pin
   * anyway, and Firefox leaves a pinned tab where it is, without an error, when its place is
   * behind tabs that are not pinned. Refused, they have their pin again.
   */
  async function moveToWindow(
    tabIds: readonly number[],
    windowId: number,
    index: number,
  ): Promise<void> {
    const pinned = tabIds.filter((id) => state.sync.nodeOfTab(id)?.pinned === true);
    for (const id of pinned) await ignoreGone(browser.tabs.update(id, { pinned: false }));
    try {
      await browser.tabs.move([...tabIds], { windowId, index });
    } catch (error) {
      for (const id of pinned) await ignoreGone(browser.tabs.update(id, { pinned: true }));
      throw error;
    }
  }

  /** Moves within a strip, one after another; their events only follow (`following`). */
  async function moveInStrip(moves: readonly TabMove[]): Promise<void> {
    for (const move of moves) {
      state.following.add(move.id);
      setTimeout(() => state.following.delete(move.id), 2000);
      await browser.tabs.move(move.id, { index: move.index });
    }
  }

  /** The open tabs of a node and everything below it, by their entries. */
  function openTabNodes(nodeId: NodeId): NodeId[] {
    const node = state.sync.tree.get(nodeId);
    if (!node) return [];
    return [node, ...state.sync.tree.descendantsOf(nodeId)].flatMap((n) =>
      n.type === 'tab' && n.chromeTabId !== null ? [n.id] : [],
    );
  }

  /**
   * A move the user asked for (a drop, "Move ›", "Move to ›" in the popup): out of a private list
   * only with `leave`, between private and normal windows only with `reopen` (closed and
   * opened again in the other kind, `moveAcross`); refused otherwise, as the question was not
   * answered. A move that is refused, or that the browser refused and that was taken back, is
   * no step, but costs the others it was asked with none either (`onlyInOthers`): a normal tab
   * that went into a private window with them would be lost with that window.
   * Gives the step and where the entry arrived (`landingOf`).
   */
  async function moveEntry(
    nodeId: NodeId,
    targetId: NodeId,
    position: DropPosition,
    agreed: MoveAgreed = {},
  ): Promise<{ step: Undoable | void; landing: Landing }> {
    const { map } = state.sync.tree;
    const windowId = windowOf(map, nodeId)?.id;
    const before = { ...(windowId ? { windowId } : {}), open: openTabsIn(map, nodeId) };
    const across = crossesPrivate([nodeId], listAt(map, targetId));
    const keepsClosed = state.moveIntoSaved === 'close';
    const step = await moveAgreed(nodeId, targetId, position, agreed);
    const refused = !step || step.refused === true;
    const landing = landingOf(state.sync.tree.map, nodeId, before, {
      refused,
      across,
      keepsClosed,
    });
    return { step, landing };
  }

  /** The move of `moveEntry`. */
  async function moveAgreed(
    nodeId: NodeId,
    targetId: NodeId,
    position: DropPosition,
    { alone, reopen = false, leave = false }: MoveAgreed = {},
  ): Promise<Undoable | void> {
    // Decided before anything moves: a target gone while the
    // question was open, or a place the entry may not go, moves nothing, and is said.
    const refused: Undoable = { label: t.background.move, onlyInOthers: true, refused: true };
    if (!state.sync.tree.get(nodeId)) return refused;
    if (!canMove(state.sync.tree.map, nodeId, targetId, position, { alone })) {
      notify(t.background.moveTargetGone, { outcome: 'failed' });
      return refused;
    }
    const to = listAt(state.sync.tree.map, targetId);
    if (!leave && leavesPrivate([nodeId], to)) return refused;
    if (crossesPrivate([nodeId], to)) {
      const named = naming([nodeId], t.background.moved, t.background.move);
      if (!reopen) return refused;
      const across = await moveAcross(nodeId, () => move(nodeId, targetId, position, alone));
      // Still open where it was, as the browser did not open it in the other kind of window.
      const stayed =
        state.sync.tree.get(nodeId) !== undefined &&
        neverStored(listOf(state.sync.tree.map, nodeId)) !== neverStored(to);
      return { ...named, ...acrossUndo([across]), ...(stayed ? { refused: true } : {}) };
    }
    allowUserMove([nodeId], to);
    return move(nodeId, targetId, position, alone);
  }

  /**
   * Opens a saved window with open tabs moved into it, which stay open as they are (not
   * loaded again); its other tabs stay closed. Gives whether it opened; if not, `failed` takes
   * the move in the tree back (see `windowForTab`).
   */
  async function openWindowWith(
    windowNodeId: NodeId,
    tabIds: number[],
    failed?: () => void,
  ): Promise<boolean> {
    const windowNode = state.sync.tree.get(windowNodeId);
    const [first, ...rest] = tabIds;
    if (windowNode?.type !== 'window' || first === undefined) return false;
    const areas = await workAreas();
    const place = areas ? placeForOpening(windowNode, areas) : windowNode.bounds;
    const created = await windowForTab(place, first, failed);
    if (created?.id === undefined) return false;
    state.sync.linkWindow(windowNodeId, created.id);
    log('open-window-with', { node: windowNodeId, tabCount: tabIds.length });
    broadcast({ type: 'window-opened', windowId: created.id });
    fitAfterAction(created.id);
    const windowId = created.id;
    if (windowNode.state === 'maximized') {
      await timed('move-maximized', windowNodeId, () =>
        ignoreGone(browser.windows.update(windowId, { state: 'maximized' })),
      );
    }
    if (rest.length > 0) {
      await ignoreGone(moveToWindow(rest, windowId, -1));
    }
    await timed('move-groups', windowNodeId, applyGroups);
    return true;
  }

  /**
   * A step of a move that waits for the browser, with how long it took in the log: only the
   * window's entry and the time.
   */
  async function timed(
    kind: 'move-maximized' | 'move-groups',
    node: NodeId,
    step: (node: NodeId) => Promise<void>,
  ): Promise<void> {
    const started = Date.now();
    await step(node);
    log(kind, { node, ms: Date.now() - started });
  }

  /**
   * Moves tabs within their window one by one (see `movesWithin`): several at once mix up
   * when they go to the right.
   */
  async function moveWithin(result: MoveTabs): Promise<void> {
    const strip = (await browser.tabs.query({ windowId: result.windowId })).map((tab) => tab.id!);
    const index = await moveIndex(result);
    await moveInStrip(movesWithin(strip, result.tabIds, index));
  }

  /** The index for `tabs.move` (see `moveIndex` in move-index.ts), read from the browser. */
  async function moveIndex(result: MoveTabs): Promise<number> {
    // ignore: the tab is gone: the next neighbour counts.
    const indexOf = async (tabId: number | undefined) =>
      tabId === undefined
        ? undefined
        : (await browser.tabs.get(tabId).catch(() => undefined))?.index;
    const next = await indexOf(result.nextTabId);
    const previous = await indexOf(result.previousTabId);
    const moved =
      result.sameWindow && (next !== undefined || previous !== undefined)
        ? await Promise.all(result.tabIds.map(indexOf))
        : [];
    return indexToMoveTo({ next, previous, sameWindow: result.sameWindow, moved });
  }

  return {
    newWindow,
    crossesPrivate,
    leavesPrivate,
    allowUserMove,
    moveAcross,
    keepBrowserOpen,
    intoNewWindow,
    splitTabs,
    move,
    moveEntry,
    openWindowWith,
    moveBack,
    moveWithin,
    moveIndex,
  };
}

export type MoveActions = ReturnType<typeof createMoveActions>;
