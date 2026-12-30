/**
 * The browser actions that close entries saved, and the next tab of a window that works
 * through its tabs (the plan for it is in next-plan.ts). Deleting everything is here too.
 */
import { browser } from 'wxt/browser';
import { errorForLog, errorKind } from '../../diagnostics';
import { explainError } from '../../errors';
import { t } from '../../i18n';
import type { SettingsAnswer } from '../../messages';
import type { BrowserWindow } from '../../tree/sync';
import { listOf } from '../../tree/lists';
import { isBlankPage } from '../../tree/new-tab';
import { nextOpenings } from '../../tree/next-tab';
import { isKeptIn } from '../../tree/archive';
import { openInPlaceOfBlank } from '../../tree/open-window';
import { markOnly } from '../../tree/reading-mark';
import { windowOf } from '../../tree/rules';
import { nextForStep, stepOn } from '../../tree/step-on';
import { closesKept, othersClosedKept } from '../../tree/tree-actions';
import { neverStored } from '../../tree/private-list';
import { ROOT_ID, type NodeId } from '../../tree/types';
import { closeTabs, closeWindows, ignoreGone } from '../browser-io';
import type { Undoable } from '../commit';
import { WINDOW_CLOSE_GRACE_MS, type Background } from '../context';
import { inTime, realTimer } from '../time-limit';
import {
  closedQuickly,
  frontAfterClosing,
  NEXT_IN_A_ROW,
  nextAfterClosing,
  nextsBeforeDeleting,
  windowToReopen,
  type Deletion,
  type NextPlan,
  type NextRun,
} from './next-plan';
import type { OpeningActions } from './opening';
import type { TabActions } from './tabs';

export type ClosingActions = ReturnType<typeof createClosingActions>;

/** How long "Save all and quit" waits for the diagnostic log to be written, each time. */
export const QUIT_LOG_FLUSH_MS = 1000;

/** How long after "Save all and quit" a window still open means that it did not quit. */
export const QUIT_OVER_MS = 10_000;

export function createClosingActions(
  bg: Background,
  {
    restore,
    openAddedTabs,
    naming,
    settleHeldBack,
    settledEntry,
    adoptedStep,
    syncWindowById,
    closeAsked,
  }: Pick<OpeningActions, 'restore' | 'openAddedTabs'> &
    Pick<
      TabActions,
      'naming' | 'settleHeldBack' | 'settledEntry' | 'adoptedStep' | 'syncWindowById' | 'closeAsked'
    >,
) {
  const { state, commit, log, notify } = bg;
  /**
   * The next tab each window opens in a moment, for a tab closed in the browser. A tab of the
   * window that closes before it opened went together with the first: its plan takes the place
   * of the one before, so that only one tab opens.
   * With the browser window it was made for: a plan left when that window closed whole says
   * nothing about the window the entry opens in later.
   */
  const nextPlanned = new Map<NodeId, { plan: NextPlan; windowId: number | null }>();
  /** Plans another one took the place of. */
  const overtaken = new WeakSet<NextPlan>();
  /** The next tabs opened in a row in each window (see `NEXT_IN_A_ROW`). */
  const nextRuns = new Map<NodeId, NextRun>();

  /** The open tabs in a node (with what is below it, unless only the node goes). */
  function openTabIdsOf(nodeId: NodeId, withChildren = true): NodeId[] {
    const node = state.sync.tree.get(nodeId);
    if (!node) return [];
    const all = withChildren ? [node, ...state.sync.tree.descendantsOf(nodeId)] : [node];
    return all.flatMap((n) => (n.type === 'tab' && n.chromeTabId !== null ? [n.id] : []));
  }

  /**
   * Deleting entries in Tab-Bat, all that go in one step: in a window that works through its
   * tabs, when its last open ones are among them, the next one opens before they go, so that
   * the window stays. Gives the tabs it opened, for the step (`Undoable.opened`).
   */
  async function openNextFirst(deletions: readonly Deletion[]): Promise<NodeId[]> {
    const opened: NodeId[] = [];
    for (const plan of nextsBeforeDeleting(state.sync.tree.map, deletions)) {
      if (plan.next === undefined) {
        notify(t.background.nextTabDone, { transient: true });
        continue;
      }
      log('next-tab', { node: plan.windowId, mode: plan.mode, ...wrappedFlag(plan) });
      nextRuns.delete(plan.windowId);
      await restore(plan.next);
      nextOpened(plan.windowId);
      tellWrapped(plan);
      const next = state.sync.tree.get(plan.next);
      if (next?.type === 'tab' && next.chromeTabId !== null) opened.push(next.id);
    }
    return opened;
  }

  /** A next tab opened in the window: one more in a row. */
  function nextOpened(windowId: NodeId): void {
    const count = (nextRuns.get(windowId)?.count ?? 0) + 1;
    nextRuns.set(windowId, { openedAt: Date.now(), count });
  }

  /**
   * Another next tab takes the place of the one planned for a window, which opens no more; what
   * the views show of it goes. Gives the plan with the browser window it was made for.
   */
  function overtake(windowId: NodeId) {
    if (state.nextOpening.delete(windowId)) tellNextOpening();
    const planned = nextPlanned.get(windowId);
    if (planned) overtaken.add(planned.plan);
    nextPlanned.delete(windowId);
    return planned;
  }

  /** Whether a planned next tab still opens: no other tab of its window closed since. */
  function nextDue(plan: NextPlan): boolean {
    if (nextPlanned.get(plan.windowId)?.plan === plan) nextPlanned.delete(plan.windowId);
    return !overtaken.has(plan);
  }

  /**
   * The flags the log notes of a next tab: how it was chosen (by the reading mark, from the
   * queue, in order or at random), and whether it came from the top of the window.
   */
  function wrappedFlag(plan: NextPlan): { wrapped?: true; source?: NextPlan['source'] } {
    return {
      ...(plan.source ? { source: plan.source } : {}),
      ...(plan.wrapped ? { wrapped: true as const } : {}),
    };
  }

  /** In order, no saved tab followed: the next came from the top of the window, which is said. */
  function tellWrapped(plan: NextPlan): void {
    if (plan.wrapped) notify(t.background.nextTabWrapped, { transient: true });
  }

  /**
   * The next tab for a tab the user closed, worked out while the tab is still in
   * its place. Nothing when its window does not work through its tabs or keeps another tab
   * open that is no start tab, nor when too many next tabs in a row closed at once
   * (`NEXT_IN_A_ROW`). It takes the place of a plan not carried out yet (`nextPlanned`). A plan
   * means the tab was the window's last open one, start tabs (`isStartTab`) aside: the window
   * stays with those (`openNext`), else the
   * tab takes the window along (`awaitReopen`).
   */
  function nextFor(tabId: NodeId): NextPlan | undefined {
    const plan = nextAfterClosing(state.sync.tree.map, tabId);
    if (!plan) return undefined;
    const window = state.sync.tree.get(plan.windowId);
    const windowId = window?.type === 'window' ? window.chromeWindowId : null;
    const planned = overtake(plan.windowId);
    const before = planned?.windowId === windowId ? planned.plan : undefined;
    const run = nextRuns.get(plan.windowId);
    if (!closedQuickly(run, Date.now())) nextRuns.delete(plan.windowId);
    else if (run.count >= NEXT_IN_A_ROW) {
      log('next-tab-skip', { reason: 'too-many' });
      return undefined;
    }
    if (before?.stays) plan.overtakes = true;
    nextPlanned.set(plan.windowId, { plan, windowId });
    return plan;
  }

  /**
   * The tab in front closed beside several other open tabs of a window that works through
   * its tabs: the one its rule brings to the front instead (`frontAfterClosing`), worked out
   * while the closed tab is still in its place.
   */
  function frontFor(tabId: NodeId): NodeId | undefined {
    return frontAfterClosing(state.sync.tree.map, tabId);
  }

  /** Brings a tab to the front of its window, if it is still open. */
  async function bringToFront(nodeId: NodeId): Promise<void> {
    const tab = state.sync.tree.get(nodeId);
    if (tab?.type !== 'tab' || tab.chromeTabId === null) return;
    await ignoreGone(browser.tabs.update(tab.chromeTabId, { active: true }));
  }

  /** Opens the next tab in its window, which stays open with its start tabs. */
  async function openNext(plan: NextPlan): Promise<void> {
    if (!nextDue(plan)) return;
    const window = state.sync.tree.get(plan.windowId);
    if (window?.type !== 'window' || !window.nextOnClose || window.chromeWindowId === null) return;
    // The user closed the window right after the tab.
    if (window.closingSince !== undefined) return;
    if (plan.next === undefined) return notify(t.background.nextTabDone, { transient: true });
    const next = state.sync.tree.get(plan.next);
    if (next?.type !== 'tab' || next.chromeTabId !== null) return;
    log('next-tab', { node: plan.windowId, mode: window.nextOnClose, ...wrappedFlag(plan) });
    await restore(plan.next);
    nextOpened(plan.windowId);
    tellWrapped(plan);
  }

  /**
   * Windows the browser brought back with only their pinned tabs, beside a new tab, that took
   * their saved window over (`pairByPinned`): one whose tabs open one by one opens its tabs
   * marked "Open with the window" and its next tab (`openInPlaceOfBlank`), as opening it from
   * Tab-Bat would, and the new tab closes, only if it is still a blank page in that window by
   * then. Opened as the start's windows open, so the reading mark stays.
   */
  async function nextInPlaceOfBlankPages(): Promise<void> {
    for (const { windowNodeId, blankTabIds } of state.sync.takeTakenByPinned()) {
      const opens = openInPlaceOfBlank(state.sync.tree.map, windowNodeId);
      if (opens === undefined) continue;
      const marked = opens.beside.length + (opens.next ? 0 : 1);
      log('pinned-next', { node: windowNodeId, ...(marked > 0 ? { marked } : {}) });
      // The one for the front first, then the others behind it, each at its place.
      await restore(opens.front, { atStart: true });
      if (opens.next) nextOpened(windowNodeId);
      await openAddedTabs(opens.beside, { withWindow: true });
      const window = state.sync.tree.get(windowNodeId);
      // None opened: the blank pages stay, so that the window keeps a tab besides its pinned.
      if (window?.type !== 'window' || window.chromeWindowId === null) continue;
      const opened = [opens.front, ...opens.beside].some((id) => {
        const tab = state.sync.tree.get(id);
        return tab?.type === 'tab' && tab.chromeTabId !== null;
      });
      if (!opened) continue;
      for (const tabId of blankTabIds) {
        // ignore: the tab is gone: nothing to close.
        const tab = await browser.tabs.get(tabId).catch(() => undefined);
        if (!tab) continue;
        // Moved to another window, pinned, or showing a page by now: the user's. The window
        // as it is after the wait.
        const now = state.sync.tree.get(windowNodeId);
        if (now?.type !== 'window' || tab.windowId !== now.chromeWindowId) continue;
        if (tab.pinned) continue;
        if (!isBlankPage(tab.url || tab.pendingUrl || '')) continue;
        // Its entry goes first: the close makes no undo step the user did not cause, and
        // brings no next tab of its own.
        if (!state.sync.forgetBlankTab(windowNodeId, tabId)) continue;
        await closeTabs(tabId);
      }
    }
  }

  /** Tells the views which windows open again with their next tab in a moment. */
  function tellNextOpening(): void {
    bg.broadcast({ type: 'next-opening', windows: nextOpenings(state.nextOpening) });
  }

  /**
   * The window went with its last open tab and opens again with the next in a moment
   * (`reopenWithNext`): the views show it until then. Nothing when no saved tab is left.
   */
  function awaitReopen(plan: NextPlan): void {
    if (plan.next === undefined || state.nextOpening.has(plan.windowId)) return;
    state.nextOpening.set(plan.windowId, plan.next);
    tellNextOpening();
  }

  /**
   * The window went with its last open tab: it opens again right away with the next,
   * and the closed tab goes from the list, or stays saved if it is kept, as one step to undo.
   * Not when the browser is ending: it closes every window at once, and then everything stays
   * as it was. Whatever happens, the views stop showing that it opens again (`awaitReopen`).
   */
  async function reopenWithNext(plan: NextPlan, closedId: NodeId): Promise<void> {
    // Another tab of the window closed since: its own plan opens the next, and says so.
    if (!nextDue(plan)) return;
    try {
      await reopenWindowWithNext(plan, closedId);
    } finally {
      if (state.nextOpening.delete(plan.windowId)) tellNextOpening();
    }
  }

  async function reopenWindowWithNext(plan: NextPlan, closedId: NodeId): Promise<void> {
    const reopen = windowToReopen(state.sync.tree.all(), state.sync.tree.get(plan.windowId));
    if ('skip' in reopen) return log('next-tab-skip', { reason: reopen.skip });
    const { window } = reopen;
    // ignore: windows unknown: no next tab opens; the tree is not changed.
    if ((await browser.windows.getAll().catch(() => [])).length === 0) {
      return log('next-tab-skip', { reason: 'no-window' });
    }
    if (plan.next === undefined) return notify(t.background.nextTabDone, { transient: true });
    const closed = state.sync.tree.get(closedId);
    // Kept as saved for a moment, so that closing the window keeps it and undo finds it.
    if (closed?.type === 'tab' && closed.chromeTabId !== null) {
      state.sync.saveTab(closedId);
      // One that stays saved is not deleted below: saving it is the step to undo, stored by
      // itself before the window opens again, as that is none of it.
      // It is done, so it does not wait in the queue again; its mark goes to the next tab.
      if (isKeptIn(closed, window)) {
        if (closed.queueOrder !== undefined) state.sync.doneReading(closedId);
        await commit.flush(closedStep(closedId));
      }
    }
    state.sync.finishClosingOf(window.id);
    log('next-tab', {
      node: window.id,
      mode: window.nextOnClose ?? 'order',
      ...wrappedFlag(plan),
    });
    await restore(plan.next);
    nextOpened(plan.windowId);
    tellWrapped(plan);
    commit.enqueue(() => {
      const tab = state.sync.tree.get(closedId);
      if (tab?.type !== 'tab' || tab.chromeTabId !== null) return;
      // Kept (a note, a star, "Open with the window"): it stays saved in its place. Its close
      // is a step already (above, or where the browser told it alone).
      if (isKeptIn(tab, windowOf(state.sync.tree.map, closedId))) return;
      const step = closedStep(closedId);
      state.sync.deleteNode(closedId);
      return step;
    });
  }

  /** A tab closed in the browser, as a step, named while it is there: undo opens it again. */
  function closedStep(id: NodeId): Undoable {
    return {
      ...naming([id], t.background.tabClosed, t.background.tabClosedPlain),
      reopen: [id],
    };
  }

  /**
   * Closes an entry in the browser, saved first. `movesOn`: undo puts it elsewhere right after,
   * so that an entry of the private windows, which only closes otherwise, must be saved in the
   * tree as well: its tab is gone then, and it is opened again where it goes.
   */
  async function saveAndClose(
    nodeId: string,
    { movesOn = false }: { movesOn?: boolean } = {},
  ): Promise<void> {
    const node = state.sync.tree.get(nodeId);
    // The private list is never saved: its entries only close.
    if (node && !movesOn && neverStored(listOf(state.sync.tree.map, nodeId))) {
      if (node.type === 'tab' && node.chromeTabId !== null) {
        await closeTabs(node.chromeTabId);
      } else if (node.type === 'window' && node.chromeWindowId !== null) {
        await closeAsked([node.chromeWindowId]);
      } else if (node.type === 'group') {
        const tabIds = state.sync.tree
          .descendantsOf(nodeId)
          .flatMap((n) => (n.type === 'tab' && n.chromeTabId !== null ? [n.chromeTabId] : []));
        await closeTabs(tabIds);
      }
      return;
    }
    if (node?.type === 'tab' && node.chromeTabId !== null) {
      const tabId = node.chromeTabId;
      state.sync.saveTab(nodeId);
      await closeTabs(tabId);
    } else if (node?.type === 'window' && node.chromeWindowId !== null) {
      const windowId = node.chromeWindowId;
      state.sync.saveWindow(nodeId);
      await closeAsked([windowId]);
    }
  }

  /**
   * The two buttons of the popup in a window worked tab by tab: the next tab opens in its window
   * and comes to the front, whatever else is open there, and takes the reading mark; then, with
   * `close`, the tab the popup showed (`nodeId`) closes and stays saved, out of the queue. The
   * next is the one the popup named (`shown`). One that does not open leaves everything as it
   * is. Each part is saved before the next begins, so that a stop in between loses no tab; both
   * are one step to undo.
   */
  async function goOn(
    nodeId: NodeId,
    { close, shown }: { close: boolean; shown?: NodeId },
  ): Promise<Undoable | void> {
    const { tree } = state.sync;
    const at = stepOn(tree.map, nodeId);
    if (!at) return notify(t.background.notTabByTab, { outcome: 'failed' });
    const next = nextForStep(tree.map, at.windowId, shown);
    if (!next) return notify(t.background.nextTabNone, { outcome: 'failed' });
    log('step-on', { node: at.windowId, close, source: next.source });
    // Open since the popup named it (another tab closed): shown, and not opened by this step.
    const wasOpen = openTabIdsOf(next.id, false).length > 0;
    if (wasOpen) await bringToFront(next.id);
    else await restore(next.id);
    // Refused, which is said already.
    if (openTabIdsOf(next.id, false).length === 0) return;
    // A tab of the window closed just before: this is the next one for it too.
    overtake(at.windowId);
    if (!wasOpen) {
      nextRuns.delete(at.windowId);
      nextOpened(at.windowId);
    }
    if (windowOf(tree.map, next.id)?.id === at.windowId) {
      state.sync.setReadingMarks(markOnly(tree.map, at.windowId, next.id));
    }
    if (next.wrapped) notify(t.background.nextTabWrapped, { transient: true });
    const joins = crypto.randomUUID();
    const first: Undoable = {
      ...naming([next.id], t.background.opened, t.background.tabsOpened(1)),
      close: [next.id],
      joins,
    };
    if (wasOpen && !close) return;
    if (!close) return { ...first, back: nodeId };
    if (!wasOpen) await commit.flush(first);
    // The tab as it is now: gone, pinned or in another window meanwhile, it stays as it is.
    const now = stepOn(tree.map, nodeId);
    const tab = tree.get(nodeId);
    if (now?.windowId !== at.windowId || tab?.type !== 'tab' || tab.chromeTabId === null) return;
    if (now.close !== 'keep' && now.close !== 'discard') return;
    const tabId = tab.chromeTabId;
    const step: Undoable = {
      ...naming([nodeId], t.background.closedNamed, t.background.closeStep),
      reopen: [nodeId],
      // Undo leaves the next one open, as after a delete.
      opened: [next.id],
      joins,
    };
    if (now.close === 'discard' && (await showsBlank(tabId))) {
      state.sync.deleteNode(nodeId);
    } else {
      state.sync.doneReading(nodeId);
      state.sync.saveTab(nodeId);
    }
    await commit.flush(step);
    await closeTabs(tabId);
  }

  /** Whether the browser's tab shows an empty page also now; unknown counts as a page. */
  async function showsBlank(tabId: number): Promise<boolean> {
    // ignore: the tab is gone or unknown: its entry stays saved.
    const tab = await browser.tabs.get(tabId).catch(() => undefined);
    return tab !== undefined && isBlankPage(tab.pendingUrl || tab.url || '');
  }

  /**
   * "Close the other tabs and keep them": decided on the tree as it is now (`othersClosedKept`),
   * each tab closed by `saveAndClose` like "Close and keep", as one step to undo. A kept tab
   * comes to the front first where the tab in front closes.
   */
  async function saveCloseOthers(entryIds: readonly NodeId[]): Promise<Undoable | void> {
    const keepIds: NodeId[] = [];
    for (const id of entryIds) keepIds.push(await settledEntry(id));
    const { close, front } = othersClosedKept(state.sync.tree.map, keepIds);
    if (close.length === 0) return;
    for (const id of front) {
      const tab = state.sync.tree.get(id);
      if (tab?.type === 'tab' && tab.chromeTabId !== null) {
        await ignoreGone(browser.tabs.update(tab.chromeTabId, { active: true }));
      }
    }
    // Each is looked at again after the awaits before it: one closed meanwhile, or in a list
    // that became private meanwhile, is left as it is.
    const closed: NodeId[] = [];
    for (const id of close) {
      if (!closesKept(state.sync.tree.map, id)) continue;
      await saveAndClose(id);
      closed.push(id);
    }
    if (closed.length === 0) return;
    log('save-close-others', { tabCount: closed.length });
    return {
      ...naming(closed, t.background.closedNamed, t.background.othersClosed(closed.length)),
      reopen: closed,
    };
  }

  /**
   * The shortcut for "close the other tabs and keep them": in the normal window used last,
   * its selected tabs (or the one in front) stay open.
   */
  async function saveCloseOthersCurrent(): Promise<Undoable | void> {
    const window = await browser.windows
      .getLastFocused({ windowTypes: ['normal'], populate: true })
      // ignore: no window: nothing is saved or closed.
      .catch(() => undefined);
    if (window?.id === undefined || window.incognito) return;
    await settleHeldBack(window.id);
    const keep = (window.tabs ?? [])
      .filter((tab) => tab.highlighted || tab.active)
      .flatMap((tab) => {
        const node = tab.id === undefined ? undefined : state.sync.nodeOfTab(tab.id);
        return node ? [node.id] : [];
      });
    return saveCloseOthers(keep);
  }

  /** The shortcuts for the current window or tab: of the normal window used last. */
  async function saveCloseCurrent(what: 'window' | 'tab'): Promise<Undoable | void> {
    const window = await browser.windows
      .getLastFocused({ windowTypes: ['normal'], populate: true })
      // ignore: no window: nothing is saved or closed.
      .catch(() => undefined);
    if (window?.id === undefined || window.incognito) return;
    await settleHeldBack(window.id);
    const node =
      what === 'tab'
        ? state.sync.nodeOfTab(window.tabs?.find((tab) => tab.active)?.id ?? -1)
        : state.sync.tree
            .childrenOf(ROOT_ID)
            .find((n) => n.type === 'window' && n.chromeWindowId === window.id);
    if (!node) return;
    const named = naming([node.id], t.background.closedNamed, t.background.closeStep);
    await saveAndClose(node.id);
    return { ...named, reopen: [node.id] };
  }

  /**
   * Closes all windows, saved, and then every other window too, Tab-Bat's own among them:
   * with no window left, the browser quits. The rest waits for the step to be saved.
   */
  async function saveCloseQuit(): Promise<Undoable> {
    log('save-close-quit', {});
    await flushLogInTime();
    const reopen = await saveAndCloseAll((ids) => {
      savedAtQuit = true;
      setTimeout(() => void forgetIfStillOpen(), QUIT_OVER_MS);
      // ignore: not kept: the next start asks for two pages of each window.
      return bg.keepSavedAtQuit(ids).catch(() => undefined);
    });
    log('save-close-quit-closed', { windowCount: reopen.length });
    // Next in the queue: after this step's changes are written.
    commit.enqueue(async () => {
      // ignore: windows unknown: none closed, the browser stays open; the windows are saved.
      const left = await browser.windows.getAll().catch(() => []);
      // The browser quits with the last window, before the log's timer would write it.
      await flushLogInTime();
      // Those asked to close already, a page of theirs asking the user now, are not asked again.
      const ids = left.flatMap(({ id }) =>
        id === undefined || state.sync.isClosing(id) ? [] : [id],
      );
      await closeWindows(ids);
    });
    return { label: t.background.allWindowsClosed, reopen };
  }

  /** Which windows "Save all and quit" saved is kept for the next start. */
  let savedAtQuit = false;

  /**
   * The browser did not quit after all (a page asked to stay, a new window opened): which
   * windows were saved for it says nothing about the next start any more.
   */
  async function didNotQuit(): Promise<void> {
    if (!savedAtQuit) return;
    savedAtQuit = false;
    // ignore: not cleared: the next start of the background takes them out, quit or not.
    await bg.keepSavedAtQuit([]).catch(() => undefined);
  }

  /** Some time after "Save all and quit": a window still open means it did not quit. */
  async function forgetIfStillOpen(): Promise<void> {
    // ignore: windows unknown: counts as not quit, so two pages are asked of each window.
    const open = await browser.windows.getAll().catch(() => undefined);
    if (open?.length !== 0) await didNotQuit();
  }

  /**
   * Writes the diagnostic log now, waiting no longer than `QUIT_LOG_FLUSH_MS`: a write that
   * fails or hangs never holds up the quit.
   */
  async function flushLogInTime(): Promise<void> {
    if (!bg.flushLog) return;
    await inTime(bg.flushLog(), QUIT_LOG_FLUSH_MS, {
      timer: bg.timer ?? realTimer,
      late: () => undefined,
    })
      // ignore: the log not written: the quit goes on all the same.
      .catch(() => undefined);
  }

  /**
   * Closes every open window, saved (the tree window stays open, so the browser keeps
   * running). Returns the nodes of the windows that were closed. `saved` gets them before the
   * browser closes the first.
   */
  async function saveAndCloseAll(
    saved: (nodeIds: readonly string[]) => Promise<void> = () => Promise.resolve(),
  ): Promise<string[]> {
    await bg.endTitles();
    // One that came a moment ago may not be in the tree yet: it would stay open, unsaved.
    await settleHeldBack();
    const windowIds: number[] = [];
    const nodeIds: string[] = [];
    for (const node of state.sync.tree.childrenOf(ROOT_ID)) {
      if (node.type === 'window' && node.chromeWindowId !== null) {
        windowIds.push(node.chromeWindowId);
        // A private window only closes.
        if (neverStored(node.listId)) continue;
        nodeIds.push(node.id);
        state.sync.saveWindow(node.id);
      }
    }
    await saved(nodeIds);
    await closeWindows(windowIds);
    return nodeIds;
  }

  /** If the browser is still running after the grace period, the user closed the window. */
  function finishClosingLater(): void {
    setTimeout(
      () =>
        commit.enqueue(() => {
          return windowsClosed(state.sync.finishPendingClosings(WINDOW_CLOSE_GRACE_MS));
        }),
      WINDOW_CLOSE_GRACE_MS + 100,
    );
  }

  /** The step for windows whose close was finished: undo opens them again. */
  function windowsClosed(closed: NodeId[]): Undoable | undefined {
    if (closed.length === 0) return undefined;
    log('windows-closed', { nodes: closed });
    return {
      ...naming(closed, t.background.closedNamed, t.background.windowClosed),
      reopen: closed,
    };
  }

  /**
   * The browser brought a window back (`windowId`) before its close was finished: the close is
   * finished first, as a step of its own, then the window is recognized. In one step, undo
   * would find the saved window open in a browser window that is gone.
   */
  function finishBroughtBack(nodeId: NodeId, windowId: number): void {
    commit.enqueue(() => {
      const node = state.sync.tree.get(nodeId);
      if (node?.type !== 'window' || node.closingSince === undefined) return;
      state.sync.finishClosingOf(nodeId);
      return windowsClosed([nodeId]);
    });
    commit.enqueue(async () => {
      await syncWindowById(windowId);
      return adoptedStep();
    });
  }

  /**
   * Deletes everything as a step undo can take back, and says so. `failed` gets why nothing
   * was deleted, which is said here too.
   */
  async function clearAllStep(
    failed: (reason: string) => void = () => undefined,
  ): Promise<Undoable | undefined> {
    const windows = await windowsForClearing(failed);
    if (!windows) return undefined;
    try {
      clearAll(windows);
    } catch (error) {
      log('clear-all-undone', { message: errorKind(error) });
      putBack();
      const reason = t.background.clearFailed(explainError(error));
      failed(reason);
      notify(reason);
      return undefined;
    }
    notify(t.background.allDeleted);
    return { label: t.background.everythingDeleted };
  }

  /** The same for the settings page, which gets whether it was done, or why not. */
  function clearAllAsked(): Promise<SettingsAnswer<null>> {
    return new Promise((resolve) => {
      commit.enqueue(async () => {
        let answer: SettingsAnswer<null> = { ok: true, value: null };
        try {
          return await clearAllStep((error) => (answer = { ok: false, error }));
        } catch (error) {
          answer = { ok: false, error: explainError(error) };
          throw error;
        } finally {
          resolve(answer);
        }
      });
    });
  }

  /**
   * What clearing needs before it starts: a stored automatic backup, then the browser's
   * windows. Undefined when either failed, which is said: then nothing may be deleted.
   */
  async function windowsForClearing(
    failed: (reason: string) => void = () => undefined,
  ): Promise<BrowserWindow[] | undefined> {
    return commit.afterPinnedBackup(async () => {
      try {
        return await bg.read.allWindows();
      } catch (error) {
        log('clear-all-stopped', { message: errorForLog(error) });
        const reason = t.background.clearFailed(explainError(error));
        failed(reason);
        notify(reason);
        return undefined;
      }
    }, failed);
  }

  /**
   * Deletes everything in the tree and takes the browser's open `windows` in as new, unnamed
   * entries, in one go: nothing is waited for in between, so that the tree is never left
   * empty. One that throws is followed by `putBack`, in the same task.
   */
  function clearAll(windows: BrowserWindow[]): void {
    log('clear-all', { nodeCount: state.sync.tree.map.size });
    state.sync.clearAll();
    state.sync.reconcile(windows);
  }

  /**
   * Everything back as it was before `clearAll`, in the same task, so that the tree is never
   * saved empty. What this task changed is all the clearing's and what followed it (each
   * task's changes are saved before the next one runs).
   */
  function putBack(): void {
    const changed = state.sync.tree.pendingChanges();
    state.sync.undo(changed.previous, changed.lists);
  }

  return {
    finishBroughtBack,
    openTabIdsOf,
    openNextFirst,
    nextFor,
    frontFor,
    bringToFront,
    openNext,
    nextInPlaceOfBlankPages,
    awaitReopen,
    reopenWithNext,
    goOn,
    saveAndClose,
    saveCloseCurrent,
    saveCloseOthers,
    saveCloseOthersCurrent,
    saveCloseQuit,
    didNotQuit,
    saveAndCloseAll,
    finishClosingLater,
    clearAllStep,
    clearAllAsked,
    windowsForClearing,
    clearAll,
    putBack,
  };
}
