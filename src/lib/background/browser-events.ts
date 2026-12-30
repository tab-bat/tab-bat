/**
 * What the background does with the browser's events about windows and tabs (out of
 * the tracker, which only wires them): each becomes a task in the queue, and a note in the
 * diagnostic log, except for private windows: those are in the private list and never
 * in the log, nor read for the page search.
 */
import { browser, type Browser } from 'wxt/browser';
import { t } from '../i18n';
import { isFirefox } from '../platform';
import { listOf } from '../tree/lists';
import { neverStored } from '../tree/private-list';
import { windowOf } from '../tree/rules';
import { ROOT_ID, type NodeId, type WindowNode } from '../tree/types';
import { holdsOnlyTreePage } from '../tree-window';
import { toBrowserTab } from './browser-read';
import type { createBrowserActions } from './browser-actions';
import type { Background } from './context';
import type { TreeSync } from '../tree/sync';
import type { TitleTabs } from './title-tabs';
import { createFrontTabs } from './front-tabs';
import { keepReopened } from './keep-reopened';
import { holdsUnpin, UNPIN_WAIT_MS, unpinApplies } from './unpin';
import {
  browserSession,
  type createPrivateWindowsController,
  type SessionStore,
} from './private-windows-controller';

export interface BrowserEventDeps {
  actions: ReturnType<typeof createBrowserActions>;
  privateWindows: ReturnType<typeof createPrivateWindowsController>;
  /** Reads a page's text for the search, if switched on; never for private tabs. */
  readPageText: (tabId: number, url: string | undefined) => Promise<void>;
  /** The id of Tab-Bat's own window, if open. */
  treeWindowId: () => Promise<number | null>;
  /** Firefox has no `windows.onBoundsChanged`: there a window's place is read on leaving it. */
  hasBoundsEvent: boolean;
  /** The browser's "no window" in `onFocusChanged`. */
  noWindow: number;
  /** Where the tab in front of each window outlives the background going to sleep. */
  session?: SessionStore;
  /** The tabs opened to get a title: their events end here (`title-tabs.ts`). */
  titleTabs: TitleTabs;
  /** Chrome reports `pinned: false` just before it closes a pinned tab; Firefox does not. */
  unpinsBeforeClose?: boolean;
  /**
   * Whether the reading mark may follow the tab in front (Labs, or not known yet): then a
   * change of the front asks the tree a moment later (`frontLater`), which decides.
   */
  marksFollowFront?: () => boolean;
}

/** The browser's tab as far as the events need it. */
type Tab = Browser.tabs.Tab;

/** After a window's last open tab closed, the window opens again with the next this much later. */
export const REOPEN_MS = 200;
/**
 * How long a window kept open by tabs opened for titles may take to close: the browser closes
 * it only once those are gone too, which `title-tabs.ts` does a moment later.
 */
export const REOPEN_WAIT_MS = 5000;
/**
 * Labs "the reading mark follows the tab in front": the mark goes to the tab in front once the
 * front has rested this long, so that switching through tabs writes (and syncs) it once. A
 * window that ends before sets it as it ends (`TreeSync.windowRemoved`, `saveWindow`).
 */
export const MARK_FOLLOW_MS = 1500;

export function createBrowserEvents(
  bg: Background,
  {
    actions,
    privateWindows,
    readPageText,
    treeWindowId,
    hasBoundsEvent,
    noWindow,
    titleTabs,
    session = browserSession,
    unpinsBeforeClose = !isFirefox,
    marksFollowFront = () => false,
  }: BrowserEventDeps,
) {
  const { state, commit, log } = bg;
  const enqueue = commit.enqueue.bind(commit);
  const { isPrivate, whenKnown, whenAllKnown } = privateWindows;
  /**
   * Notes an event of a browser window in the log, unless the window is private. Asked once
   * the private windows from before the background slept are known: an event that wakes it
   * comes first.
   */
  const logUnlessPrivate = (windowId: number, kind: string, data: Record<string, unknown>) =>
    whenKnown(() => {
      if (!isPrivate(windowId)) log(kind, data);
    });
  keepReopened(state.reopened, session);
  /** The tab in front of each window, also as it was before the background slept. */
  const fronts = createFrontTabs(session);
  /** What waits for a browser window to close, by window (`watchClose`). */
  const closeWaiters = new Map<number, Set<() => void>>();
  /** Per browser window, the timer that gives the reading mark to its tab in front (`frontLater`). */
  const frontTimers = new Map<number, ReturnType<typeof setTimeout>>();

  /**
   * Tabs that came into another window whose read did not show them there yet, with that
   * window. Firefox opens the window for a tab taken out first and gives no tabs for it until
   * the tab is in it, some 30 ms after `onAttached`. Changed and asked in the queue. Only in
   * memory: a background that starts reads every window anyway.
   */
  const onTheWay = new Map<number, number>();

  /**
   * Whether the tree does not have a tab in the window it came into yet: its entry is in
   * another window, or it has none (its old window closed meanwhile) and neither has the
   * window. Not for a tab that gets no entry (Tab-Bat's own page) in a window that is there.
   */
  function isOnTheWay(tabId: number, windowId: number): boolean {
    const { tree } = state.sync;
    const node = state.sync.nodeOfTab(tabId);
    if (node) return windowOf(tree.map, node.id)?.chromeWindowId !== windowId;
    return !tree
      .childrenOf(ROOT_ID)
      .some((n) => n.type === 'window' && n.chromeWindowId === windowId);
  }

  /**
   * Moved by the user in the browser: the tree follows, also between a private list whose
   * windows are normal windows and a normal list. The browser cannot move a tab between
   * private and normal windows. Gives the tabs the read showed.
   */
  async function followInto(windowId: number): Promise<ReadonlySet<number>> {
    const window = await bg.read.window(windowId);
    if (!window) return new Set();
    commit.allowCrossing('browser-move');
    state.sync.syncWindow(window);
    return new Set(window.tabs.map((tab) => tab.id));
  }

  /**
   * Reads a window again that tabs are on their way into, with an event of a tab there; false
   * when there are none. Reads it as a whole: several tabs taken out together come at once.
   */
  async function arrivedIn(windowId: number): Promise<boolean> {
    const awaited = [...onTheWay].flatMap(([tabId, to]) => (to === windowId ? [tabId] : []));
    if (awaited.length === 0) return false;
    const shown = await followInto(windowId);
    for (const tabId of awaited) if (shown.has(tabId)) onTheWay.delete(tabId);
    return true;
  }

  /**
   * Labs: the front of a window changed (another tab, or the tab in front shows another page):
   * once it rested for `MARK_FOLLOW_MS`, the tree gives the mark to the tab in front then, as
   * it decides (`TreeSync.frontTakesMark`). Another tab in front starts the wait anew; a new
   * address of the same tab (`again: false`) does not, so that a page that keeps changing its
   * address while it is read does not hold the mark up. Only for windows that may be worked tab
   * by tab (`mayWorkTabByTab`; the tree not loaded yet after waking: asked all the same).
   */
  function frontLater(windowId: number, { again = true }: { again?: boolean } = {}): void {
    if (!marksFollowFront()) return;
    const sync = state.sync as TreeSync | undefined;
    if (sync && !sync.mayWorkTabByTab(windowId)) return;
    if (!again && frontTimers.has(windowId)) return;
    clearTimeout(frontTimers.get(windowId));
    const timer = setTimeout(() => {
      if (frontTimers.get(windowId) !== timer) return;
      frontTimers.delete(windowId);
      enqueue(() => state.sync.frontTakesMark(windowId));
    }, MARK_FOLLOW_MS);
    frontTimers.set(windowId, timer);
  }

  /**
   * Waits for a window that tabs opened for titles keep open after its last open tab closed:
   * the window opens again with the next once it closed (its close is in the queue by then),
   * not after a fixed time, which came too early at times. Started as the tab's event comes, so
   * that a close the queue has not got to yet is not missed.
   */
  function watchClose(windowId: number): { then(run: () => void): void; drop(): void } {
    let closed = false;
    let run: (() => void) | undefined;
    let limit: ReturnType<typeof setTimeout> | undefined;
    const waiters = closeWaiters.get(windowId) ?? new Set<() => void>();
    closeWaiters.set(windowId, waiters);
    const drop = () => {
      waiters.delete(onClose);
      if (waiters.size === 0 && closeWaiters.get(windowId) === waiters) {
        closeWaiters.delete(windowId);
      }
    };
    const fire = () => {
      const go = run;
      run = undefined;
      clearTimeout(limit);
      drop();
      go?.();
    };
    function onClose(): void {
      closed = true;
      if (run) fire();
    }
    waiters.add(onClose);
    return {
      then(next) {
        run = next;
        if (closed) return fire();
        // It may not close after all (a tab the user took over): then nothing opens.
        limit = setTimeout(fire, REOPEN_WAIT_MS);
      },
      drop,
    };
  }

  function tabCreated(
    tab: Tab,
    // The browser says so before it brings the new tab to the front.
    from = state.openingAtEnd || state.mirroring || state.openingSaved > 0
      ? undefined
      : (state.openingBelow ?? tab.openerTabId ?? state.inFront.get(tab.windowId)),
  ): void {
    if (titleTabs.created(tab, from)) return;
    // Private tabs: in the private list, never in the diagnostic log.
    if (tab.incognito) privateWindows.tabSeen(tab);
    else
      log('tab-created', {
        tab: tab.id,
        window: tab.windowId,
        index: tab.index,
        openerTab: tab.openerTabId,
      });
    if (!tab.incognito) state.reopened.tabCreated(tab);
    enqueue(async () => {
      // Known as one of these only now: the event woke the background.
      if (titleTabs.stateOf(tab.id ?? -1) === 'ours') return;
      if (!(await actions.arrangeNewTab(tab, from))) await actions.syncWindowById(tab.windowId);
      return actions.adoptedStep();
    });
  }

  function tabUpdated(tabId: number, changeInfo: Browser.tabs.OnUpdatedInfo, tab: Tab): void {
    if (titleTabs.updated(tabId, changeInfo, tab)) return;
    if (!tab.incognito) state.reopened.tabUpdated(tab);
    // Private pages are never read for the search. Asked in the queue, after what came
    // before: the tab's entry is in the tree then, and its list says whether it is read
    // (never a tab of a private list). The reading itself does not hold the queue up.
    if (changeInfo.status === 'complete' && !tab.incognito) {
      enqueue(() => {
        void readPageText(tabId, tab.url);
      });
    }
    if (
      !tab.incognito &&
      (changeInfo.url !== undefined ||
        changeInfo.groupId !== undefined ||
        changeInfo.pinned !== undefined)
    ) {
      log('tab-updated', {
        tab: tabId,
        window: tab.windowId,
        // That the address changed, never which address, not even as a hash.
        ...(changeInfo.url !== undefined ? { urlChanged: true } : {}),
        ...(changeInfo.groupId !== undefined ? { group: changeInfo.groupId } : {}),
        ...(changeInfo.pinned !== undefined ? { pinned: changeInfo.pinned } : {}),
      });
    }
    // The tab in front shows another page (a new tab page that got an address): Labs.
    if (changeInfo.url !== undefined && tab.active) frontLater(tab.windowId, { again: false });
    enqueue(async () => {
      state.sync.tabSeen(tabId, tab.windowId, tab.incognito);
      const browserTab = toBrowserTab(tab);
      // Chrome unpins a tab just before it closes it: the entry keeps its pin until the
      // tab is seen unpinned after a moment (see `unpin.ts`). The timer starts here, in
      // the queue, after what came before.
      const entry = browserTab && state.sync.nodeOfTab(tabId);
      const held =
        browserTab && holdsUnpin(changeInfo, entry, unpinsBeforeClose) ? entry : undefined;
      if (held) setTimeout(() => enqueue(() => unpinLater(tabId, held.id)), UNPIN_WAIT_MS);
      if (!browserTab) {
        // The tab now shows the tree view itself, which is not part of the tree.
        state.sync.tabUntracked(tabId);
      } else if (
        changeInfo.groupId !== undefined ||
        !state.sync.tabUpdated(held ? { ...browserTab, pinned: true } : browserTab) ||
        // It may be a window the browser brings back: its address, its pin and its place come
        // one after the other (Firefox).
        (!held && state.sync.mayBeReopened(tabId))
      ) {
        await actions.syncWindowById(tab.windowId);
      }
      await arrivedIn(tab.windowId);
      return actions.adoptedStep();
    });
  }

  /** A held unpin, after the wait: counts only for the same entry, the tab still open. */
  async function unpinLater(tabId: number, heldFor: NodeId): Promise<void> {
    // ignore: the tab is gone: it closed, the entry keeps its pin.
    const read = await browser.tabs.get(tabId).catch(() => undefined);
    const tab = read && toBrowserTab(read);
    if (unpinApplies(tab, { heldFor, linked: state.sync.nodeOfTab(tabId)?.id })) {
      state.sync.tabUpdated(tab);
    }
  }

  function tabRemoved(
    tabId: number,
    { isWindowClosing, windowId }: { isWindowClosing: boolean; windowId: number },
  ): void {
    // Asked before the tab is forgotten: whether tabs opened for titles keep its window open.
    const closing = titleTabs.inWindow(windowId) ? watchClose(windowId) : undefined;
    if (titleTabs.removed(tabId, { windowId, isWindowClosing })) {
      closing?.drop();
      return;
    }
    logUnlessPrivate(windowId, 'tab-removed', {
      tab: tabId,
      window: windowId,
      windowClosing: isWindowClosing,
    });
    // Whether it was in front, as the events said up to now (the browser says that the tab
    // closed before it says which one it brings to the front instead), or, when no event of
    // the window came since the background woke, as it was before it slept.
    const inFront = fronts.wasInFront(windowId, tabId, state.inFront.get(windowId));
    enqueue(async () => {
      const wasInFront = typeof inFront === 'boolean' ? inFront : await inFront;
      const sync = state.sync;
      const node = sync.nodeOfTab(tabId);
      // Closed before the window it was taken out into showed it: its entry is still in the
      // window it came from, whose rules for a closed tab do not apply. With its new window it
      // stays as saved, as the page of a window that closes does; the browser may be ending.
      const strayed = onTheWay.delete(tabId) && node && isOnTheWay(tabId, windowId);
      // Firefox reports it as closed also when the new window closed before the tab left the
      // old one: it is still there, though `tabs.get` does not know it any more.
      const from = strayed && windowOf(sync.tree.map, node.id)?.chromeWindowId;
      const left = from ? await bg.read.window(from) : undefined;
      if (left?.tabs.some((tab) => tab.id === tabId)) {
        closing?.drop();
        return;
      }
      if (strayed && isWindowClosing && !neverStored(listOf(sync.tree.map, node.id))) {
        closing?.drop();
        sync.saveTab(node.id);
        return;
      }
      // The tab goes from the list: done with it. Only the window's last open tab, start
      // tabs aside, brings the next one. With start tabs left, the window stays and the next opens in it;
      // else the tab takes the window along (the browser does not always say so), which then
      // opens again with the next.
      const quiet = node !== undefined && state.quietTabs.delete(tabId);
      // Closed and kept in Tab-Bat a while ago, its page's question answered only now: saved,
      // not done with, and its close is a step already.
      const kept = sync.isClosedKept(tabId);
      const plan = node && !quiet && !strayed && !kept ? actions.nextFor(node.id) : undefined;
      if (plan?.stays) {
        closing?.drop();
        if (!isWindowClosing) enqueue(() => actions.openNext(plan));
      } else if (plan && node && !(isWindowClosing && plan.overtakes)) {
        const closedId = node.id;
        actions.awaitReopen(plan);
        const reopen = () => enqueue(() => actions.reopenWithNext(plan, closedId));
        if (closing) {
          logUnlessPrivate(windowId, 'next-tab-wait', { window: windowId });
          closing.then(reopen);
        } else setTimeout(reopen, REOPEN_MS);
      } else closing?.drop();
      // The tab in front closed beside several other open tabs: the window's rule, not the
      // browser, picks the one that comes to the front, right after the browser's own choice.
      const front =
        node && !quiet && !strayed && !kept && !plan && wasInFront && !isWindowClosing
          ? actions.frontFor(node.id)
          : undefined;
      if (front !== undefined) {
        logUnlessPrivate(windowId, 'next-front', { window: windowId });
        enqueue(() => actions.bringToFront(front));
      }
      // Named before: with the lists the label tells of, as long as the entry is there.
      const named =
        node && actions.naming([node.id], t.background.tabClosed, t.background.tabClosedPlain);
      sync.tabRemoved(tabId, { isWindowClosing: isWindowClosing && !strayed });
      if (node && !isWindowClosing && !kept) return { ...named!, reopen: [node.id] };
    });
  }

  function tabMoved(
    tabId: number,
    { windowId, fromIndex, toIndex }: { windowId: number; fromIndex: number; toIndex: number },
  ): void {
    if (titleTabs.moved(tabId, windowId)) return;
    logUnlessPrivate(windowId, 'tab-moved', {
      tab: tabId,
      window: windowId,
      from: fromIndex,
      to: toIndex,
    });
    enqueue(async () => {
      // Moved by Tab-Bat itself: it only follows.
      if (state.following.delete(tabId)) return actions.syncWindowById(windowId);
      if (state.arrangeTabStrip) await actions.pullTabsAlong(tabId);
      state.sync.tabMoved(tabId);
      return actions.syncWindowById(windowId);
    });
  }

  function tabAttached(
    tabId: number,
    { newWindowId, newPosition }: { newWindowId: number; newPosition: number },
  ): void {
    if (titleTabs.attached(tabId)) return;
    privateWindows.tabAttached(tabId, newWindowId);
    logUnlessPrivate(newWindowId, 'tab-attached', {
      tab: tabId,
      window: newWindowId,
      index: newPosition,
    });
    enqueue(async () => {
      await followInto(newWindowId);
      if (isOnTheWay(tabId, newWindowId)) onTheWay.set(tabId, newWindowId);
      else onTheWay.delete(tabId);
      return actions.adoptedStep();
    });
  }

  /** The tab in front goes to the room, if wished. */
  function mirrorFront(windowId: number, tabId: number): void {
    if (!state.mirrorActive) return;
    const { sync } = state;
    const windowNode = sync.tree
      .childrenOf(ROOT_ID)
      .find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    const tab = sync.nodeOfTab(tabId);
    if (windowNode?.type === 'window' && tab && windowNode.activeTab !== tab.id) {
      sync.tree.update<WindowNode>(windowNode.id, { activeTab: tab.id });
    }
  }

  function tabActivated({ tabId, windowId }: { tabId: number; windowId: number }): void {
    if (titleTabs.activated({ tabId, windowId })) return;
    state.inFront.set(windowId, tabId);
    fronts.activated(windowId);
    whenAllKnown(() => fronts.keep(state.inFront, isPrivate));
    frontLater(windowId);
    enqueue(async () => {
      const arrived = await arrivedIn(windowId);
      state.sync.tabActivated(windowId, tabId);
      mirrorFront(windowId, tabId);
      await actions.reportActiveTab();
      if (arrived) return actions.adoptedStep();
    });
  }

  // Focus moving between browser windows changes which tab is "the active one".
  // Firefox has no onBoundsChanged, so there the size and place of a window are taken
  // when the focus leaves it: moving or resizing a window mostly ends with that.
  function focusChanged(windowId: number): void {
    // A private window opened for titles: not the user's, and in no list.
    if (titleTabs.focused(windowId)) return;
    const left = state.focusedWindowId;
    state.focusedWindowId = windowId === noWindow ? undefined : windowId;
    bg.lists.noteFocusedList(state.focusedWindowId);
    if (!hasBoundsEvent && left !== undefined && left !== windowId) {
      // ignore: the window is gone: its own events bring the tree up to date.
      enqueue(() => actions.syncWindowById(left).catch(() => undefined));
    }
    if (windowId === noWindow) return;
    // Tab-Bat's window to the front: the other computers' trees fresh.
    void treeWindowId().then((id) => {
      if (id === windowId) state.syncEngine?.refresh();
    });
    enqueue(() => {
      state.sync.windowFocused(windowId);
      return actions.reportActiveTab();
    });
  }

  function tabReplaced(addedTabId: number, removedTabId: number): void {
    if (titleTabs.replaced(addedTabId, removedTabId)) return;
    privateWindows.tabReplaced(addedTabId, removedTabId);
    enqueue(async () => {
      const tab = await browser.tabs.get(addedTabId);
      // Private tabs: never in the diagnostic log, not even their ids (before,
      // this one event noted them).
      if (!tab.incognito) log('tab-replaced', { addedTab: addedTabId, removedTab: removedTabId });
      const added = toBrowserTab(tab);
      state.sync.windowSeen(tab.windowId, tab.incognito);
      if (added) state.sync.tabReplaced(added, removedTabId);
    });
  }

  /**
   * The tree window may have been taken for a browser window before its id was known: its entry
   * goes. Never that of a window with other pages in it, whatever made it the tree window.
   */
  function treeWindowKnown(windowId: number | null): void {
    if (windowId === null) return;
    enqueue(async () => {
      if (await holdsOnlyTreePage(windowId)) state.sync.forgetWindow(windowId);
    });
  }

  function boundsChanged(window: { id?: number }): void {
    const id = window.id;
    if (id !== undefined && !titleTabs.hidesWindow({ id })) {
      enqueue(() => actions.syncWindowById(id));
    }
  }

  /** Tab groups. Firefox before version 139 has none. */
  const groupChanged = (kind: string) => (group: { id: number; windowId: number }) => {
    logUnlessPrivate(group.windowId, kind, { group: group.id, window: group.windowId });
    enqueue(() => actions.syncWindowById(group.windowId));
  };

  /**
   * A window held back is in the tree now (`TreeSync.holdsBack`): what its focus and its tab in
   * front set elsewhere is made up for, and a saved window that came back is said, whichever
   * event decided it.
   */
  function windowDecided(windowId: number): void {
    if (state.focusedWindowId === windowId) bg.lists.noteFocusedList(windowId);
    const tabId = state.inFront.get(windowId);
    enqueue(async () => {
      if (tabId !== undefined && state.inFront.get(windowId) === tabId) {
        mirrorFront(windowId, tabId);
      }
      await actions.reportActiveTab();
      return actions.adoptedStep();
    });
  }

  function windowCreated(window: { id?: number; incognito: boolean }): void {
    // A private window opened for titles, or one that may be it: not for the tree (yet).
    if (titleTabs.windowCreated(window)) return;
    // A window after "Save all and quit": the browser goes on.
    void actions.didNotQuit();
    if (window.id !== undefined && !window.incognito) state.reopened.windowCreated(window.id);
    privateWindows.windowCreated(window);
  }

  function windowRemoved(windowId: number): void {
    // A private window opened for titles: nothing of it in the tree or the log.
    if (titleTabs.windowRemoved(windowId)) return;
    state.inFront.delete(windowId);
    fronts.windowGone(windowId);
    // The tree sets the mark as the window ends (`TreeSync.windowRemoved`).
    clearTimeout(frontTimers.get(windowId));
    frontTimers.delete(windowId);
    // A private window that closes while the background sleeps: still known as private.
    whenKnown(() => {
      windowGone(windowId);
      // After its close is in the queue: what waited for it comes after that.
      for (const closed of [...(closeWaiters.get(windowId) ?? [])]) closed();
    });
  }

  function windowGone(windowId: number): void {
    if (privateWindows.windowRemoved(windowId)) return;
    log('window-removed', { window: windowId });
    // Emptied by moving its tabs into a saved window: closed at once, not a step of
    // its own (undoing the move brings its tabs back).
    const emptied = state.movedAway.get(windowId);
    if (emptied !== undefined) {
      state.movedAway.delete(windowId);
      enqueue(() => {
        state.sync.windowRemoved(windowId);
        const merged = state.mergedAway.delete(emptied);
        // Not empty after all (a tab whose page kept it open): a window closed as any.
        const open = state.sync.tree
          .descendantsOf(emptied)
          .some((n) => n.type === 'tab' && n.chromeTabId !== null);
        if (open) return actions.finishClosingLater();
        if (merged && state.sync.tree.get(emptied)?.children.length === 0) {
          state.sync.deleteNode(emptied);
        } else state.sync.finishClosingOf(emptied);
      });
      return;
    }
    // The grace counts from the mark: started before, a queue held up longer than the timer's
    // margin (the start of a woken background) left the window marked, never finished.
    enqueue(() => {
      state.sync.windowRemoved(windowId);
      actions.finishClosingLater();
    });
  }

  return {
    tabCreated,
    tabUpdated,
    tabRemoved,
    tabMoved,
    tabAttached,
    tabActivated,
    focusChanged,
    tabReplaced,
    treeWindowKnown,
    boundsChanged,
    groupChanged,
    windowCreated,
    windowDecided,
    windowRemoved,
  };
}
