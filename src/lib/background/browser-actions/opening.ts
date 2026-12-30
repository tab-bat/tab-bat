/**
 * The browser actions that open saved entries: a saved tab at its place, a saved window with
 * its tabs (finished on waking if the background stopped on the way), a saved group, and new
 * windows at their place.
 */
import { browser, type Browser } from 'wxt/browser';
import { errorForLog, errorKind } from '../../diagnostics';
import { t } from '../../i18n';
import { notOpenedReason, ownOrigin, placeholderUrl } from '../../placeholder';
import { isFirefox } from '../../platform';
import { openLoadMarkedSetting, openLoadSetting } from '../../settings';
import {
  hasAddress,
  opensUnloaded,
  staysUnloaded,
  windowLoads,
  type WindowLoads,
} from '../../tree/discard';
import { placeForOpening, workAreas, type WindowBounds } from '../../screen';
import { listOf } from '../../tree/lists';
import { isNewTabPage } from '../../tree/new-tab';
import { openingTabs, opensAsItWas, opensWith, type OpenBefore } from '../../tree/open-window';
import { openedPrivately } from '../../tree/opened-privately';
import { windowOf } from '../../tree/rules';
import type { BrowserTab, RestorePlan } from '../../tree/sync';
import type { GroupNode, ListId, NodeId, TabNode, WindowNode } from '../../tree/types';
import { fitAfterAction, openingWindow, placeForNewWindow } from '../attach';
import {
  closeTabs,
  closeWindows,
  containersAllowed,
  gone,
  ignoreGone,
  tabOpening,
} from '../browser-io';
import { toBrowserTab } from '../browser-read';
import type { Undoable } from '../commit';
import type { Background } from '../context';
import { inTime, realTimer, WINDOW_CREATE_MS, type InTime } from '../time-limit';
import type { GroupActions } from './groups';
import { firstTabToOpen, frontTab, type FirstTab } from './first-tab';
import type { TabActions } from './tabs';
import { createWindowAt as createWindowWith, type WindowExtra } from './window-create';

/**
 * A saved window being opened, kept in the session's memory until it is done: the
 * background can stop on the way, and then finishes it on waking (`resumeOpening`). Ids
 * only, no addresses or titles.
 */
interface OpeningWindow {
  windowNodeId: NodeId;
  /** The tab nodes to open. */
  tabs: NodeId[];
  /**
   * The browser window, once created, and the empty tab it came with; null: none, it was
   * created with a saved tab (`firstTabId`).
   */
  windowId?: number;
  emptyTabId?: number | null;
  firstTabId?: number;
  /**
   * Which of its tabs load (see `fillWindow`), decided when it began to open: asked for by the
   * user or by the settings, which may change before it goes on. Missing: all of them.
   */
  loads?: WindowLoads;
  /** The tab to bring to the front, if not the one that was in front when it closed. */
  front?: NodeId;
  /** A tab opened on its own, read tab by tab: it takes the reading mark (`restore`). */
  reading?: boolean;
  /**
   * When Tab-Bat gave up waiting for the browser window (`WINDOW_CREATE_MS`). It may still
   * come, also after the background stopped: kept until it came or a start has looked for it.
   */
  givenUpAt?: number;
}

/**
 * What happens to a window the browser did not create in time (`WINDOW_CREATE_MS`): told
 * when Tab-Bat gives up, and given the window if the browser answers after all.
 */
interface LateWindow {
  gaveUp(): void;
  answered(window: Browser.windows.Window | undefined): void;
}

const OPENING_SESSION_KEY = 'openingWindow';
/** The windows given up on that may still come, each an `OpeningWindow` with `givenUpAt`. */
const GIVEN_UP_SESSION_KEY = 'openingsGivenUp';
/**
 * How long after Tab-Bat gave up on a window a start still looks for it. Later, a window with
 * a page of it is more likely one the user opened.
 */
const LATE_WINDOW_MS = 120_000;
/** How long Chrome may take to know a new tab's address before it is unloaded; then it loads. */
const ADDRESS_WAIT_MS = 5000;

export type OpeningActions = ReturnType<typeof createOpeningActions>;

/** Chrome's tabs that unload once their addresses are known (see `unloadLater`). */
interface UnloadLater {
  add(tabId: number): void;
  finish(): Promise<void>;
}

export function createOpeningActions(
  bg: Background,
  {
    applyGroups,
    titleOf,
    unloadTab,
    naming,
    syncWindowById,
  }: Pick<GroupActions, 'applyGroups'> &
    Pick<TabActions, 'titleOf' | 'unloadTab' | 'naming' | 'syncWindowById'>,
) {
  const { state, commit, lists: listsCtl, log, notify, broadcast, toTreeWindow } = bg;
  const timer = bg.timer ?? realTimer;
  const privately = (id: ListId) => listsCtl.privately(id);
  /**
   * Which tabs of a window load as it opens: as the request says, else as the settings say
   * (see `windowLoads`). Read before the tree, which may change while it waits.
   */
  async function loadsOf(unloaded: boolean | undefined): Promise<WindowLoads> {
    const [openLoad, loadMarked] = await Promise.all([
      // ignore: unknown: the tabs load, as they did before the setting.
      openLoadSetting.getValue().catch(() => openLoadSetting.fallback),
      // ignore: unknown: the marked tabs load, the default.
      openLoadMarkedSetting.getValue().catch(() => openLoadMarkedSetting.fallback),
    ]);
    return windowLoads(unloaded, { openLoad, loadMarked });
  }

  /** Whether a tab stays unloaded as its window opens, in the window it is in now. */
  function unloadedIn(tab: TabNode, loads: WindowLoads, front = false): boolean {
    return staysUnloaded(tab, windowOf(state.sync.tree.map, tab.id), loads, front);
  }

  /**
   * A window set to one by one only that has nothing to open with it (no start tabs, not tab
   * by tab), or whose saved tabs are asked to open all at once: it shows in the tree instead,
   * with a note that its tabs open one by one and how to let a tab open with the window.
   */
  async function refuseLocked(nodeId: string): Promise<void> {
    log('locked', { node: nodeId });
    // Not waited for longer than for any window: one closed while it starts may never answer.
    await windowInTime(bg.showTreeWindow());
    toTreeWindow({ type: 'reveal', nodeId });
    toTreeWindow({ type: 'notice', message: t.background.lockedWindow(titleOf(nodeId)) });
  }

  /**
   * Opens saved tabs that were just added to a window open in the browser, each at its place
   * in the tab strip and in its group, in the background. Returns the ids that opened.
   * `withWindow`: they open as part of their window opening, so the settings say whether they
   * load; else all load.
   */
  async function openAddedTabs(
    ids: Iterable<NodeId>,
    { withWindow = false }: { withWindow?: boolean } = {},
  ): Promise<NodeId[]> {
    const loads = withWindow ? await loadsOf(undefined) : 'all';
    const later = unloadLater();
    const openWindow = (id: NodeId) => windowOf(state.sync.tree.map, id)?.chromeWindowId ?? null;
    const opened: NodeId[] = [];
    const staySaved: string[] = [];
    for (const id of ids) {
      const node = state.sync.tree.get(id);
      if (node?.type !== 'tab' || node.chromeTabId !== null || openWindow(id) === null) continue;
      const plan = state.sync.restorePlan(id);
      if (plan?.kind !== 'tab') continue;
      const index = await tabIndexFor(plan);
      const how = { unloaded: unloadedIn(plan.tab, loads), later };
      if (!(await openTab(plan.tab, plan.chromeWindowId, index, staySaved, how))) continue;
      opened.push(id);
      // Into its group.
      if (plan.groupNodeId !== undefined) await applyGroups(plan.windowNodeId);
    }
    await later.finish();
    tellStaySaved(staySaved, opened.length > 0);
    return opened;
  }

  /**
   * Opens tabs moved together into one window (from private into normal windows, or back), as
   * saved tabs of it: a closed window opens with just these, in an open one each opens at its
   * place. One comes to the front (`front`, else the first), and the window once. Which load is
   * decided as when a window opens, if they were one (`asWindow`) or its window opens with them;
   * moved into an open window, they all load, as before. Put back, not read: the reading mark
   * stays where it is.
   */
  async function openMovedTabs(
    ids: readonly NodeId[],
    { front, asWindow = false }: { front?: NodeId; asWindow?: boolean } = {},
  ): Promise<void> {
    const asSet = await loadsOf(undefined);
    const window = ids.map((id) => windowOf(state.sync.tree.map, id)).find(Boolean);
    if (!window) return;
    const tabs = state.sync.tree
      .descendantsOf(window.id)
      .filter(
        (n): n is TabNode => n.type === 'tab' && n.chromeTabId === null && ids.includes(n.id),
      );
    const [first] = tabs;
    if (!first) return;
    const inFront = tabs.find((tab) => tab.id === front) ?? first;
    log('open-moved', { node: window.id, tabCount: tabs.length });
    if (window.chromeWindowId === null) {
      const plan = { kind: 'window' as const, windowNodeId: window.id, tabs };
      return openWindowWith(plan, asSet, inFront.id);
    }
    const windowId = window.chromeWindowId;
    const loads = asWindow ? asSet : 'all';
    const later = unloadLater();
    const staySaved: string[] = [];
    const refused: string[] = [];
    let shown: BrowserTab | undefined;
    for (const tab of tabs) {
      const plan = state.sync.restorePlan(tab.id);
      if (plan?.kind !== 'tab') continue;
      const before = staySaved.length;
      const how = { unloaded: unloadedIn(plan.tab, loads, tab === inFront), later };
      const opened = await openTab(plan.tab, windowId, await tabIndexFor(plan), staySaved, how);
      if (!opened) {
        if (staySaved.length === before) refused.push(tab.title);
        continue;
      }
      if (tab === inFront || !shown) shown = opened.tab;
    }
    await later.finish();
    const outcome = shown ? 'partly' : 'failed';
    for (const title of refused) notify(t.background.tabNotOpened(title), { outcome });
    tellStaySaved(staySaved, shown !== undefined);
    if (!shown) return;
    await applyGroups(window.id);
    await ignoreGone(browser.tabs.update(shown.id, { active: true }));
    await ignoreGone(browser.windows.update(windowId, { focused: true }));
  }

  /**
   * Opens the saved tabs of an open window at their places, so that the window in the
   * browser matches the tree again, and brings it to the front.
   */
  async function openAllTabs(
    nodeId: string,
    { unloaded }: { unloaded?: boolean } = {},
  ): Promise<Undoable | void> {
    const loads = await loadsOf(unloaded);
    if (state.sync.blockedByLock(nodeId)) return refuseLocked(nodeId);
    const node = state.sync.tree.get(nodeId);
    if (node?.type !== 'window' || node.chromeWindowId === null) return;
    const opened: string[] = [];
    const staySaved: string[] = [];
    const later = unloadLater();
    // In tree order, so that each tab finds the ones before it already open.
    for (const tab of state.sync.tree.descendantsOf(nodeId)) {
      if (tab.type !== 'tab' || tab.chromeTabId !== null) continue;
      const plan = state.sync.restorePlan(tab.id);
      if (plan?.kind !== 'tab') continue;
      const index = await tabIndexFor(plan);
      // None of them comes to the front: each may stay unloaded.
      const how = { unloaded: unloadedIn(plan.tab, loads), later };
      if (await openTab(plan.tab, plan.chromeWindowId, index, staySaved, how)) {
        opened.push(tab.id);
      }
    }
    await later.finish();
    tellStaySaved(staySaved, opened.length > 0);
    await applyGroups(nodeId);
    await ignoreGone(browser.windows.update(node.chromeWindowId, { focused: true }));
    if (opened.length === 0) return;
    return {
      ...naming(
        [nodeId],
        (name) => t.background.tabsOpenedIn(name, opened.length),
        t.background.tabsOpened(opened.length),
      ),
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
      log('opening-record-error', { message: errorKind(error) });
      return false;
    }
  }

  /** The window being opened, as kept in the session. */
  async function keptOpening(): Promise<OpeningWindow | undefined> {
    // ignore: unknown counts as no window being opened; the tree keeps both, nothing is lost.
    const items = await browser.storage.session?.get(OPENING_SESSION_KEY).catch(() => undefined);
    return items?.[OPENING_SESSION_KEY] as OpeningWindow | undefined;
  }

  /** The windows given up on that may still come, as kept in the session. */
  async function keptGivenUp(): Promise<OpeningWindow[]> {
    // ignore: unknown counts as none: the tree keeps both windows, nothing is lost.
    const items = await browser.storage.session?.get(GIVEN_UP_SESSION_KEY).catch(() => undefined);
    const kept: unknown = items?.[GIVEN_UP_SESSION_KEY];
    return Array.isArray(kept) ? (kept as OpeningWindow[]) : [];
  }

  /** Whether a start still looks for a window given up on (`LATE_WINDOW_MS`). */
  const mayStillCome = ({ givenUpAt = 0 }: OpeningWindow) =>
    Math.abs(Date.now() - givenUpAt) <= LATE_WINDOW_MS;

  /** Whether a saved window is being opened, or one given up on may still come. */
  async function opensWindow(): Promise<boolean> {
    return (await keptOpening()) !== undefined || (await keptGivenUp()).some(mayStillCome);
  }

  /**
   * Tab-Bat gave up on the window being opened: kept beside the others that may still come, so
   * that the next window opened does not take its record. False if that failed.
   */
  async function rememberGivenUp(opening: OpeningWindow): Promise<boolean> {
    const others = (await keptGivenUp()).filter(
      (other) => other.windowNodeId !== opening.windowNodeId && mayStillCome(other),
    );
    try {
      await browser.storage.session?.set({
        [GIVEN_UP_SESSION_KEY]: [...others, { ...opening, givenUpAt: Date.now() }],
      });
      await browser.storage.session?.remove(OPENING_SESSION_KEY);
      return true;
    } catch (error) {
      log('opening-record-error', { message: errorKind(error) });
      return false;
    }
  }

  /**
   * Forgets the window being opened once the tree's links to it are saved: in a task of its
   * own, which runs after the current one's changes are written, and only once they are in
   * the database (a failed save waits for the next one that works). Forgotten before, a stop
   * would leave the opened window to come back as a new one, with every tab twice. Not if
   * another opening took its place meanwhile. Its record as one given up on goes too.
   */
  function forgetOpeningLater(windowNodeId: NodeId): void {
    commit.enqueue(() =>
      commit.whenSaved(async () => {
        const givenUp = await keptGivenUp();
        const others = givenUp.filter((other) => other.windowNodeId !== windowNodeId);
        if (others.length < givenUp.length) {
          // ignore: kept: the next start finds the saved window open, or looks once more.
          await browser.storage.session
            ?.set({ [GIVEN_UP_SESSION_KEY]: others })
            .catch(() => undefined);
        }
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
   * start's task, after `reconcile`. Those given up on are looked for too, once.
   */
  async function resumeOpening(newWindowIds: readonly number[]): Promise<void> {
    const opening = await keptOpening();
    if (opening) await resumeOne(opening, newWindowIds);
    for (const kept of await keptGivenUp()) {
      if (mayStillCome(kept)) await resumeOne(kept, newWindowIds);
      else forgetOpeningLater(kept.windowNodeId);
    }
  }

  /** Takes over the browser window of one saved window, if it is there (see `resumeOpening`). */
  async function resumeOne(kept: OpeningWindow, newWindowIds: readonly number[]): Promise<void> {
    try {
      const resumed = state.sync.resumeOpening(kept.windowNodeId, {
        windowId: kept.windowId,
        emptyTabId: kept.emptyTabId,
        firstTabId: kept.firstTabId,
        newWindowIds,
        // The user may have opened a window of their own meanwhile: an empty one is theirs.
        pageNeeded: kept.givenUpAt !== undefined,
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
        loads: kept.loads,
        front: kept.front,
        reading: kept.reading === true,
      });
    } finally {
      forgetOpeningLater(kept.windowNodeId);
    }
  }

  /**
   * The browser made a saved window's browser window after Tab-Bat had given up waiting for
   * it: the window is taken over as after a stop on the way (`resumeOpening`), so that its
   * tabs are not there twice, as a new window beside the saved one. In a task of its own,
   * after the events of the window, which came before the answer. Gone by then, or the saved
   * window opened again meanwhile: nothing to take over, the entries stay as they are.
   */
  function openedLate(
    opening: OpeningWindow,
    window: Browser.windows.Window | undefined,
    withFirstTab: boolean,
  ): void {
    const windowId = window?.id;
    // None made after all: nothing to wait for any more.
    if (windowId === undefined) return forgetOpeningLater(opening.windowNodeId);
    const firstTabId = window?.tabs?.[0]?.id;
    commit.enqueue(async () => {
      await syncWindowById(windowId);
      const record: OpeningWindow = {
        ...opening,
        windowId,
        emptyTabId: withFirstTab ? null : firstTabId,
        ...(withFirstTab && firstTabId !== undefined ? { firstTabId } : {}),
      };
      if (!(await rememberOpening(record))) return;
      await resumeOne(record, []);
    });
  }

  /**
   * A browser call that opens a window (or brings it up) in a queue task, given up after
   * `WINDOW_CREATE_MS` (see `time-limit.ts`): whether it answered in time. `late` gets the
   * answer if it comes after that.
   */
  async function windowInTime<T>(
    work: Promise<T>,
    late: (value: T) => void = () => undefined,
  ): Promise<InTime<T>> {
    const made = await inTime(work, WINDOW_CREATE_MS, { timer, late });
    if (!made.done) log('window-create-timeout', { ms: WINDOW_CREATE_MS });
    return made;
  }

  /**
   * Opens a saved entry. `asItWas`: Tab-Bat puts back a window it closed (undo, a move between
   * private and normal windows), and these tabs were open before: a one-by-one window opens
   * with them again, not as a click opens it. `atStart`: the browser start opens it, and
   * nobody asked for a next tab: that none is left is not said, and a tab it opens leaves the
   * reading mark where it is, as the start's windows do. `together`: one of several
   * entries opened at once.
   */
  async function restore(
    nodeId: string,
    {
      unloaded,
      asItWas,
      atStart = false,
      together = false,
    }: { unloaded?: boolean; asItWas?: OpenBefore; atStart?: boolean; together?: boolean } = {},
  ): Promise<void> {
    // Tab by tab, only a tab opened on its own is a step of reading that takes the reading
    // mark: by hand, or the next one after a tab is done. A whole window opening (a click,
    // the start's windows), several entries opened at once (the tabs open last, tabs moved
    // between private and normal windows), or Tab-Bat putting back what was open before
    // (undo, a confirmed move) leaves the mark where it is.
    const reading =
      !asItWas && !together && !atStart && state.sync.tree.get(nodeId)?.type === 'tab';
    openingAtStart = atStart;
    try {
      return await restoreEntry(nodeId, { unloaded, asItWas, atStart, reading });
    } finally {
      openingAtStart = false;
    }
  }

  /** Whether the browser start opens the entry opening now: one at a time, in the queue. */
  let openingAtStart = false;
  /** Whether it was said that the start's windows are private ones: once for all of them. */
  let saidAtStart = false;

  async function restoreEntry(
    nodeId: string,
    {
      unloaded,
      asItWas,
      atStart,
      reading,
    }: { unloaded?: boolean; asItWas?: OpenBefore; atStart: boolean; reading: boolean },
  ): Promise<void> {
    // Windows follow the setting; a tab alone comes to the front, so it loads unless asked not to.
    const loads = await loadsOf(unloaded);
    const node = state.sync.tree.get(nodeId);
    if (node?.type === 'window' && node.chromeWindowId === null) {
      const again = asItWas && opensAsItWas(state.sync.tree.map, node.id, asItWas);
      if (again) return openAsItWas(node.id, again, loads);
      if (node.locked) return openOneByOne(node.id, loads, { atStart });
    }
    const windowId = windowOf(state.sync.tree.map, nodeId)?.chromeWindowId ?? null;
    if (node?.type === 'group' && windowId !== null) {
      return restoreGroup(node, windowId, { unloaded: unloaded === true });
    }
    const plan = state.sync.restorePlan(nodeId);
    log('restore', {
      node: nodeId,
      plan: plan?.kind,
      // The browser window a tab opens in, or the node of the window that opens.
      ...(plan?.kind === 'tab'
        ? { window: plan.chromeWindowId }
        : { windowNode: plan?.windowNodeId }),
    });
    if (!plan) return;

    if (plan.kind === 'tab') {
      const staySaved: string[] = [];
      const unload = unloaded === true && opensUnloaded(plan.tab, false);
      const later = unloadLater();
      const opened = await openTab(
        plan.tab,
        plan.chromeWindowId,
        await tabIndexFor(plan),
        staySaved,
        { unloaded: unload, later, reading },
      );
      await later.finish();
      if (!opened) {
        if (staySaved.length > 0) return tellStaySaved(staySaved);
        return notify(t.background.tabNotOpened(plan.tab.title), { outcome: 'failed' });
      }
      // Into its group: the browser opens it outside, and the tree would follow that.
      if (plan.groupNodeId !== undefined) await applyGroups(plan.windowNodeId);
      // Unloaded, it stays where it is, behind the active tab.
      if (unload) return;
      await ignoreGone(browser.tabs.update(opened.tab.id, { active: true }));
      await ignoreGone(browser.windows.update(plan.chromeWindowId, { focused: true }));
      return;
    }

    return openWindowWith(plan, loads, undefined, reading);
  }

  /**
   * Opens a saved window with the planned tabs, remembered until done, in case the background
   * stops on the way. `front`: the tab to bring to the front.
   */
  async function openWindowWith(
    plan: Extract<RestorePlan, { kind: 'window' }>,
    loads: WindowLoads,
    front?: NodeId,
    reading = false,
  ): Promise<void> {
    const opening: OpeningWindow = {
      windowNodeId: plan.windowNodeId,
      tabs: plan.tabs.map((tab) => tab.id),
      ...(loads !== 'all' ? { loads } : {}),
      ...(front !== undefined ? { front } : {}),
      ...(reading ? { reading: true } : {}),
    };
    // Not opened at all when it cannot be remembered: the window stays saved.
    if (!(await rememberOpening(opening)))
      return notify(t.background.windowNotRemembered, { outcome: 'failed' });
    let gaveUp = false;
    try {
      gaveUp = await openSavedWindow(plan, opening);
    } finally {
      // Given up, the window may still come: if the background stops before the answer, the
      // next start finds it by this, instead of as a new window beside the saved one.
      const waits = gaveUp && (await rememberGivenUp(opening));
      if (!waits) forgetOpeningLater(opening.windowNodeId);
    }
  }

  /**
   * Opens a saved window set to one by one only, as `opensWith` says: with its start tabs
   * and, if it works tab by tab, its next tab, which comes to the front. Without either it is
   * refused; with no next tab left, that is said, unless the browser start opens it.
   */
  async function openOneByOne(
    windowId: NodeId,
    loads: WindowLoads,
    { atStart }: { atStart: boolean },
  ): Promise<void> {
    const opening = opensWith(state.sync.tree.map, windowId);
    if (opening?.kind === 'refused') return refuseLocked(windowId);
    if (opening?.kind !== 'tabs') return;
    const marked = opening.tabs.length - opening.pinned.length - (opening.next ? 1 : 0);
    log('one-by-one-open', {
      node: windowId,
      pinned: opening.pinned.length,
      ...(marked > 0 ? { marked } : {}),
      ...(opening.next ? { source: opening.next.source } : {}),
      ...(opening.through ? { through: true } : {}),
    });
    if (opening.through && !atStart) notify(t.background.nextTabDone, { transient: true });
    const tabs = openingTabs(opening)
      .map((id) => state.sync.tree.get(id))
      .filter((n): n is TabNode => n?.type === 'tab' && n.chromeTabId === null);
    if (tabs.length === 0) return;
    await openWindowWith({ kind: 'window', windowNodeId: windowId, tabs }, loads, opening.next?.id);
  }

  /** A window put back with the tabs that were open before (`opensAsItWas`). */
  async function openAsItWas(
    windowId: NodeId,
    again: { tabs: NodeId[]; front?: NodeId },
    loads: WindowLoads,
  ): Promise<void> {
    const tabs = again.tabs
      .map((id) => state.sync.tree.get(id))
      .filter((n): n is TabNode => n?.type === 'tab' && n.chromeTabId === null);
    log('window-again', { node: windowId, tabCount: tabs.length });
    await openWindowWith({ kind: 'window', windowNodeId: windowId, tabs }, loads, again.front);
  }

  /**
   * Opens a saved window with the planned tabs (see `restore`). Gives whether it gave up
   * waiting for the browser's window, which may still come.
   */
  async function openSavedWindow(
    plan: Extract<RestorePlan, { kind: 'window' }>,
    opening: OpeningWindow,
  ): Promise<boolean> {
    const windowNode = state.sync.tree.require(plan.windowNodeId) as WindowNode;
    // Open on another member of the room too: it will be mirrored.
    const elsewhere = state.openOnOthers.get(plan.windowNodeId);
    if (elsewhere) notify(t.background.windowMirrored(elsewhere.join(', ')), { transient: true });
    const areas = await workAreas();
    const place = areas ? placeForOpening(windowNode, areas) : windowNode.bounds;
    // A list that opens privately opens its windows as private windows.
    const incognito = privately(listOf(state.sync.tree.map, plan.windowNodeId));
    const extra = incognito ? { incognito } : {};
    if (!incognito && (await showPrivatelyOpen(plan, opening))) return false;
    // The browser did not answer in time: the window counts as not opened, its entries stay
    // saved; if it answers after all, the window it made is taken over (`openedLate`).
    let gaveUp = false;
    const notOpened = () => {
      notify(
        gaveUp
          ? t.background.windowSlow
          : incognito
            ? t.background.privateNotAllowed
            : t.background.windowNotOpened,
        { outcome: 'failed' },
      );
      return gaveUp;
    };
    const waited = (withFirstTab: boolean): LateWindow => ({
      gaveUp: () => (gaveUp = true),
      answered: (window) => openedLate(opening, window, withFirstTab),
    });
    // Created with the tab that comes to the front, so that no empty tab of the browser's
    // shows and closes again.
    const withFirst = await createWithFirstTab(
      place,
      extra,
      plan.tabs,
      incognito,
      opening.front,
      waited(true),
    );
    // Made without being handed back (a private window Tab-Bat may not see, or one the
    // browser did not answer for in time): not another.
    if (withFirst === 'not-handed') return notOpened();
    // Else as before: empty, the tabs one by one, then the empty tab closed (see `fillWindow`).
    const created =
      withFirst?.window ??
      // ignore: refused: said to the user right below; the window stays saved.
      (await createWindowAt(place, extra, { late: waited(false) }).catch(() => undefined));
    if (created?.id === undefined) return notOpened();
    if (created.incognito && !incognito) {
      await openInsteadPrivately(plan, opening, created, withFirst?.first.node);
      return false;
    }
    state.sync.linkWindow(plan.windowNodeId, created.id, { fromArchive: true });
    const firstTab =
      withFirst &&
      (await linkFirstTab(withFirst.first.node, withFirst.window, opening.reading === true));
    const first = withFirst && firstTab && { node: withFirst.first.node, tab: firstTab };
    // Not remembered with its browser window (logged): the record from before still names the
    // saved window, and a start after a stop finds its browser window among the new ones.
    // Created with a saved tab, it has no empty tab to close (null), only that tab.
    await rememberOpening({
      ...opening,
      windowId: created.id,
      emptyTabId: withFirst ? null : created.tabs?.[0]?.id,
      ...(firstTab ? { firstTabId: firstTab.id } : {}),
    });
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
      await ignoreGone(
        browser.windows.update(created.id, { state: fullscreen ? 'fullscreen' : 'maximized' }),
      );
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
      withFirstTab: withFirst !== undefined,
      result: result && {
        state: result.state,
        left: result.left,
        top: result.top,
        width: result.width,
        height: result.height,
      },
    });
    await fillWindow(
      plan.windowNodeId,
      created.id,
      plan.tabs,
      withFirst ? undefined : created.tabs?.[0]?.id,
      {
        loads: opening.loads,
        front: opening.front,
        first,
        reading: opening.reading === true,
      },
    );
    return false;
  }

  /**
   * The browser made a private window for a saved window whose list opens normal ones (it opens
   * every window privately): never linked to the entry, whose pages are stored (decision 0002).
   * The planned tabs open there as those of any private window, the entry stays saved, and that
   * is said. `first`: the entry whose tab the window came with; without it, an empty tab.
   */
  async function openInsteadPrivately(
    plan: Extract<RestorePlan, { kind: 'window' }>,
    opening: OpeningWindow,
    window: Browser.windows.Window,
    first: TabNode | undefined,
  ): Promise<void> {
    const windowId = window.id!;
    const ownTab = window.tabs?.[0]?.id;
    log('window-made-private', { tabCount: plan.tabs.length });
    broadcast({ type: 'window-opened', windowId });
    fitAfterAction(windowId);
    if (first?.pinned && ownTab !== undefined) {
      await ignoreGone(browser.tabs.update(ownTab, { pinned: true }));
    }
    const open = new Map<NodeId, number>();
    if (first && ownTab !== undefined) open.set(first.id, ownTab);
    const staySaved = await openTabsPrivately(plan, opening, windowId, open);
    if (!first && ownTab !== undefined && open.size > 0) await closeTabs(ownTab);
    await state.openedInstead?.note(plan.windowNodeId, windowId, entriesOpen(plan, open));
    // In the tree by its own kind, before the browser's events.
    await syncWindowById(windowId);
    if (!openingAtStart) notify(t.background.openedInsteadPrivately);
    else if (!saidAtStart) notify(t.background.openedInsteadAtStart);
    saidAtStart ||= openingAtStart;
    tellStaySaved(staySaved, open.size > 0);
  }

  /**
   * Whether a saved window is open already in the private window the browser made for it
   * (`openInsteadPrivately`): that one comes to the front, with what is asked for and not open
   * in it yet, instead of another private window with each click on the entry.
   */
  async function showPrivatelyOpen(
    plan: Extract<RestorePlan, { kind: 'window' }>,
    opening: OpeningWindow,
  ): Promise<boolean> {
    const there = await state.openedInstead?.of(plan.windowNodeId);
    if (!there) return false;
    const { windowId, opened } = there;
    // ignore: the window is gone: it opens anew.
    const tabs = await browser.tabs.query({ windowId }).catch(() => []);
    if (tabs.length === 0) return false;
    const now = new Set(tabs.map((tab) => tab.id));
    const open = new Map(opened.flatMap((o) => (now.has(o.tabId) ? [[o.id, o.tabId]] : [])));
    const staySaved = await openTabsPrivately(plan, opening, windowId, open);
    const known = new Set(opened.map((o) => o.id));
    const added = entriesOpen(plan, open).filter((entry) => !known.has(entry.id));
    if (added.length > 0) {
      await state.openedInstead?.note(plan.windowNodeId, windowId, [...opened, ...added]);
      await syncWindowById(windowId);
    }
    await ignoreGone(browser.windows.update(windowId, { focused: true }));
    notify(t.background.openPrivatelyAlready, { transient: true });
    tellStaySaved(staySaved, open.size > 0);
    return true;
  }

  /**
   * Opens the planned tabs that are not open yet (`open`: entry → tab, filled here) in a private
   * window without linking them, and brings one to the front. Gives the titles of those that
   * cannot open there.
   */
  async function openTabsPrivately(
    { tabs }: Extract<RestorePlan, { kind: 'window' }>,
    opening: OpeningWindow,
    windowId: number,
    open: Map<NodeId, number>,
  ): Promise<string[]> {
    const staySaved: string[] = [];
    const front = frontTab(tabs, opening.front);
    const later = unloadLater();
    // The tab the window came with has its place: those before it open to its left.
    const firstAt = open.size === 1 ? tabs.findIndex((tab) => open.has(tab.id)) : -1;
    let before = 0;
    for (const [at, tab] of tabs.entries()) {
      if (open.has(tab.id)) continue;
      const how = tabOpening(tab.url, { privateWindow: true, ownOrigin: ownOrigin() });
      const asleep = unloadedIn(tab, opening.loads ?? 'all', tab === front);
      state.openingSaved++;
      try {
        if (how === 'stay-saved') throw new Error('not in a private window');
        const made = await createTab(
          {
            windowId,
            index: at < firstAt ? before : undefined,
            url: isNewTabPage(tab.url) ? undefined : tab.url,
            pinned: tab.pinned,
            active: false,
          },
          asleep ? { title: tab.title, later } : undefined,
        );
        if (made.id !== undefined) open.set(tab.id, made.id);
        if (at < firstAt) before++;
      } catch {
        // ignore: said by the caller: it stays saved.
        staySaved.push(tab.title);
      } finally {
        state.openingSaved--;
      }
    }
    await later.finish();
    const shown = (front && open.get(front.id)) ?? tabs.flatMap((t) => open.get(t.id) ?? [])[0];
    if (shown !== undefined) await ignoreGone(browser.tabs.update(shown, { active: true }));
    return staySaved;
  }

  /** The planned entries that are open privately, for "Update the entry" on closing. */
  const entriesOpen = (
    { tabs }: Extract<RestorePlan, { kind: 'window' }>,
    open: ReadonlyMap<NodeId, number>,
  ) => {
    const there = tabs.filter((tab) => open.has(tab.id));
    return openedPrivately(
      there,
      there.map((tab) => ({ id: open.get(tab.id)! })),
    );
  };

  /**
   * Creates the window of a saved window with the tab that comes to the front (see
   * `firstTabToOpen`): its address, in Firefox its container. Undefined when there is no such
   * tab, or when the browser refuses it (the address, or the container): then the caller
   * creates the window empty, as before. 'not-handed': the browser made a window without
   * handing it back (Chrome, a private window without the right to them). That tab loads at
   * once (`windows.create` cannot open a tab unloaded); being the one in front, it would anyway.
   * If it is the first tab instead (the one in front cannot open with the window), it loads
   * also when the others open unloaded.
   */
  async function createWithFirstTab(
    place: WindowBounds | undefined,
    extra: WindowExtra,
    tabs: readonly TabNode[],
    privateWindow: boolean,
    front: NodeId | undefined,
    late: LateWindow,
  ): Promise<{ window: Browser.windows.Window; first: FirstTab } | 'not-handed' | undefined> {
    if (tabs.length === 0) return undefined;
    const first = firstTabToOpen(tabs, {
      front,
      privateWindow,
      ownOrigin: ownOrigin(),
      containers:
        !privateWindow && tabs.some((tab) => tab.container) && (await containersAllowed()),
    });
    if (!first) return undefined;
    state.openingSaved++;
    // The browser may report the tab before it is linked, or its address late (see `openTab`).
    state.sync.expectTab(first.node.id);
    try {
      const window = await createWindowAt(
        place,
        {
          ...extra,
          ...(first.url !== undefined ? { url: first.url } : {}),
          ...(first.cookieStoreId !== undefined ? { cookieStoreId: first.cookieStoreId } : {}),
        },
        // A refusal here is of the address or the container: the caller opens it empty.
        { elsewhere: false, late },
      );
      if (window === undefined) return 'not-handed';
      if (window.id !== undefined && window.tabs?.[0]?.id !== undefined) return { window, first };
      // Without its tab the window cannot be used as one created with it; closed, and the
      // caller opens one as before.
      if (window.id !== undefined) await closeWindows([window.id]);
      return undefined;
    } catch (error) {
      console.warn('Tab-Bat: could not create the window with its first tab', errorForLog(error));
      return undefined;
    } finally {
      state.openingSaved--;
    }
  }

  /**
   * Links the tab a saved window was created with to its entry, pinned first if the entry is:
   * `windows.create` cannot pin it. Linked as the browser has it after that, so that the entry
   * does not lose its pin meanwhile; if the browser refuses the pin, the entry keeps it.
   */
  async function linkFirstTab(
    node: TabNode,
    window: Browser.windows.Window,
    reading: boolean,
  ): Promise<BrowserTab | undefined> {
    const created = window.tabs?.[0];
    const tab = created && toBrowserTab(created);
    if (!tab) return undefined;
    const updated = node.pinned
      ? await gone(browser.tabs.update(tab.id, { pinned: true }))
      : undefined;
    const linked = { ...tab, pinned: node.pinned ? (updated?.pinned ?? true) : tab.pinned };
    state.sync.linkOpened(node.id, linked, { reading });
    return linked;
  }

  /**
   * Opens saved tabs in a window that is being opened, then takes away the browser's empty
   * tab, if it came with one (once there are others), and brings the groups back. `loads`:
   * which of the tabs load (see `windowLoads`); the others open unloaded where they can.
   * `first`: the tab the window was created with (see `createWithFirstTab`), linked already;
   * the tabs before it open to its left, the others after it.
   */
  async function fillWindow(
    windowNodeId: NodeId,
    windowId: number,
    tabs: readonly TabNode[],
    emptyTabId: number | undefined,
    {
      atPlace = false,
      loads = 'all',
      front: frontId,
      first,
      reading = false,
    }: {
      atPlace?: boolean;
      loads?: WindowLoads;
      front?: NodeId;
      first?: { node: TabNode; tab: BrowserTab };
      reading?: boolean;
    } = {},
  ): Promise<void> {
    // Tabs are opened one by one, so that one tab the browser refuses does not stop the
    // whole window. Such a tab opens as a placeholder page instead (in a normal window).
    const opened: BrowserTab[] = first ? [first.tab] : [];
    const placeholders: string[] = [];
    const staySaved: string[] = [];
    // The tab asked for, else the one that was in front when the window was closed.
    const front = frontTab(tabs, frontId);
    let frontOpened = first && first.node === front ? first.tab : undefined;
    // The tabs before the one the window was created with, opened so far: each goes next.
    const firstAt = first ? tabs.indexOf(first.node) : -1;
    let before = 0;
    const later = unloadLater();
    for (const [at, tabNode] of tabs.entries()) {
      if (at === firstAt) continue;
      // At its place among the tabs already open (after a stop on the way).
      const plan = atPlace ? state.sync.restorePlan(tabNode.id) : undefined;
      const index =
        plan?.kind === 'tab' ? await tabIndexFor(plan) : at < firstAt ? before : undefined;
      const how = {
        unloaded: unloadedIn(tabNode, loads, tabNode === front),
        later,
        reading,
      };
      const result = await openTab(tabNode, windowId, index, staySaved, how);
      if (!result) continue;
      opened.push(result.tab);
      if (at < firstAt) before++;
      if (tabNode === front) frontOpened = result.tab;
      if (result.placeholder) placeholders.push(tabNode.title);
    }
    await later.finish();

    if (opened.length > 0) {
      await ignoreGone(browser.tabs.update((frontOpened ?? opened[0]!).id, { active: true }));
    }
    // Only with other tabs: the last tab would take the window along.
    if (
      emptyTabId !== undefined &&
      // ignore: tabs unknown: the empty tab stays open.
      (await browser.tabs.query({ windowId }).catch(() => [])).some((tab) => tab.id !== emptyTabId)
    ) {
      await closeTabs(emptyTabId);
    }
    await applyGroups(windowNodeId);
    if (placeholders.length > 0) {
      notify(t.background.openedAsPlaceholders(placeholders), { outcome: 'partly' });
    }
    tellStaySaved(staySaved, opened.length > 0);
  }

  /**
   * Opens a saved group in its open window: its saved tabs open at their places, and the
   * browser group comes back. (A group in a saved window opens through `restore`.)
   */
  async function restoreGroup(
    group: GroupNode,
    chromeWindowId: number,
    { unloaded }: { unloaded: boolean },
  ): Promise<void> {
    const staySaved: string[] = [];
    let anyOpened = false;
    const later = unloadLater();
    for (const tab of state.sync.tree.descendantsOf(group.id)) {
      if (tab.type !== 'tab' || tab.chromeTabId !== null) continue;
      const plan = state.sync.restorePlan(tab.id);
      if (plan?.kind !== 'tab') continue;
      const how = { unloaded: unloaded && opensUnloaded(plan.tab, false), later };
      const index = await tabIndexFor(plan);
      if (await openTab(plan.tab, plan.chromeWindowId, index, staySaved, how)) anyOpened = true;
    }
    await later.finish();
    tellStaySaved(staySaved, anyOpened);
    await applyGroups(group.parentId!);
    await ignoreGone(browser.windows.update(chromeWindowId, { focused: true }));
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
   * Opens a new window at the given position; without one, on Tab-Bat's screen (see
   * `createWindowAt` in window-create.ts).
   */
  async function createWindowAt(
    bounds: WindowBounds | undefined,
    extra: WindowExtra = {},
    { late, ...options }: { elsewhere?: boolean; late?: LateWindow } = {},
  ) {
    const created = await openingWindow(() =>
      createWindowWith<Browser.windows.Window>(
        bounds,
        extra,
        {
          place: () => placeForNewWindow(),
          // Not waited for forever: Firefox does not answer for a window closed while it
          // starts, and the queue would wait with every later event and save. Given up, it
          // counts as made without being handed back: not created again.
          create: async (data) => {
            const made = await inTime(browser.windows.create(data), WINDOW_CREATE_MS, {
              timer,
              late: (window) => {
                log('window-create-late', { window: window?.id });
                if (window?.id !== undefined && !extra.incognito) state.sync.keepApart(window.id);
                late?.answered(window);
              },
            });
            if (made.done) return made.value;
            log('window-create-timeout', { ms: WINDOW_CREATE_MS });
            // The caller that waits for it says so; else it is said here, as it may still come.
            if (late) late.gaveUp();
            else notify(t.background.newWindowSlow, { outcome: 'failed' });
            return undefined;
          },
          maximize: (windowId) => browser.windows.update(windowId, { state: 'maximized' }),
          refused: (place, error) =>
            console.warn('Tab-Bat: window position rejected', place, errorForLog(error)),
        },
        options,
      ),
    );
    // Not one that comes back: in the tree at once, whatever it shows.
    if (created?.id !== undefined) {
      state.sync.openedByUs(created.id);
      // Private all the same, as the browser makes every window: with the private windows.
      if (!extra.incognito) state.sync.keepApart(created.id);
      // Not always the kind asked for (`openInsteadPrivately`); without it, not known yet.
      const { incognito } = created as { incognito?: boolean };
      if (incognito !== undefined) state.sync.windowSeen(created.id, incognito);
    }
    return created;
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
    return (await containersAllowed()) ? tabNode.container : undefined;
  }

  /**
   * Creates a tab, unloaded if asked: Firefox opens it so at once, with the entry's title;
   * Chrome opens it, and `later` unloads it once its address is known (see `unloadLater`).
   * Where that fails, it loads. The entry keeps its title and icon while the browser has none
   * (see `tabLook`).
   */
  async function createTab(
    properties: Browser.tabs.CreateProperties,
    unloaded: { title: string; later: UnloadLater } | undefined,
  ): Promise<Browser.tabs.Tab> {
    if (!unloaded) return browser.tabs.create(properties);
    if (isFirefox) {
      const title = unloaded.title ? { title: unloaded.title } : {};
      try {
        // Firefox's own properties, which Chrome's typings do not know.
        const asleep = { ...properties, discarded: true, ...title };
        return await browser.tabs.create(asleep as Browser.tabs.CreateProperties);
      } catch (error) {
        console.warn('Tab-Bat: could not open a tab unloaded', errorForLog(error));
        return browser.tabs.create(properties);
      }
    }
    const tab = await browser.tabs.create(properties);
    if (tab.id === undefined) return tab;
    unloaded.later.add(tab.id);
    // Linked as the unloaded tab it is about to be: the entry keeps its title and icon meanwhile.
    return { ...tab, title: '', discarded: true };
  }

  /**
   * Chrome's tabs opened to stay unloaded. Chrome must know a tab's address before it unloads
   * it, or the tab stays blank when it comes to the front; the address comes when the page
   * starts to come in. So the tabs open first, then `finish` waits for all of them together
   * and unloads each as soon as its address is there, within one time limit; a tab still
   * without one then loads, as if opened normally.
   */
  function unloadLater(): UnloadLater {
    const waiting = new Set<number>();
    return {
      add: (tabId) => void waiting.add(tabId),
      async finish() {
        const until = Date.now() + ADDRESS_WAIT_MS;
        // As the browser has it: a tab that loads after all loses the mark it was linked with.
        const show = (tab: Browser.tabs.Tab | undefined) => {
          const known = tab && toBrowserTab(tab);
          if (known) state.sync.tabUpdated(known);
        };
        while (waiting.size > 0) {
          let open: Map<number | undefined, Browser.tabs.Tab> | undefined;
          try {
            open = new Map((await browser.tabs.query({})).map((tab) => [tab.id, tab]));
          } catch {
            // ignore: tabs unknown this time: looked at again on the next round.
          }
          if (open) {
            const ready = [...waiting].filter((id) => {
              const tab = open.get(id);
              // Closed meanwhile: nothing to unload.
              if (!tab) waiting.delete(id);
              return tab !== undefined && hasAddress(tab);
            });
            await Promise.all(
              ready.map(async (id) => {
                waiting.delete(id);
                // ignore: refused: the tab loads, as if opened normally.
                const unloaded = await unloadTab(id).catch(() => undefined);
                show(unloaded ?? open.get(id));
              }),
            );
          }
          if (waiting.size > 0 && Date.now() > until) {
            for (const id of waiting) show(open?.get(id));
            return;
          }
          if (waiting.size > 0) await new Promise((resolve) => setTimeout(resolve, 100));
        }
      },
    };
  }

  /**
   * Opens a saved tab node and links it. If the browser refuses the URL, a placeholder
   * page opens in its place, which keeps the window complete and explains the problem; not
   * in a private window (see `tabOpening`): there such a tab stays saved, and its title goes
   * into `staySaved` for the caller to tell. `unloaded`: it opens without loading, if it is
   * not a placeholder (the caller asks `opensUnloaded`).
   */
  async function openTab(
    tabNode: TabNode,
    windowId: number,
    index?: number,
    staySaved: string[] = [],
    {
      unloaded = false,
      later = unloadLater(),
      reading = false,
    }: { unloaded?: boolean; later?: UnloadLater; reading?: boolean } = {},
  ): Promise<{ tab: BrowserTab; placeholder: boolean } | undefined> {
    const privateWindow = await intoPrivateWindow(tabNode, windowId);
    // Firefox: into its container again, if the user allowed it (see `containerToOpen`).
    const container = await containerToOpen(tabNode, privateWindow);
    // A blank new tab opens as this browser's own (Firefox refuses chrome://newtab).
    const create = async (url: string, cookieStoreId?: string, asleep = false) => {
      const how = asleep ? { title: tabNode.title, later } : undefined;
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
        if (cookieStoreId === undefined) return toBrowserTab(await createTab(properties, how));
        try {
          // Firefox's own property, which Chrome's typings do not know.
          const inContainer = { ...properties, cookieStoreId } as Browser.tabs.CreateProperties;
          return toBrowserTab(await createTab(inContainer, how));
        } catch (error) {
          // The container was removed meanwhile: the tab opens without it, and its entry
          // keeps the container it had.
          console.warn('Tab-Bat: container refused', errorForLog(error));
          return toBrowserTab(await createTab(properties, how));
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
        tab = await create(tabNode.url, container, unloaded);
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
      await closeTabs(tab.id);
      if (privateWindow) staySaved.push(tabNode.title);
      return undefined;
    }
    state.sync.linkOpened(tabNode.id, tab, { reading });
    return { tab, placeholder };
  }

  /** What `tellStaySaved` got while a caller says it itself (`collectStaySaved`). */
  let collected: string[] | undefined;

  /**
   * Tells which tabs stayed saved because they cannot open in a private window; `anyOpened`:
   * others of the same work did open.
   */
  function tellStaySaved(titles: readonly string[], anyOpened = false): void {
    if (titles.length === 0) return;
    if (collected) return void collected.push(...titles);
    const outcome = anyOpened ? 'partly' : 'failed';
    notify(t.background.notOpenedPrivately([...titles]), { outcome });
  }

  /**
   * Runs work in the queue that opens tabs; which of them could not open in a private window
   * is not said but given back: the caller knows whether they are saved now or still open
   * elsewhere.
   */
  async function collectStaySaved<T>(
    work: () => Promise<T>,
  ): Promise<{ value: T; staySaved: string[] }> {
    const staySaved: string[] = [];
    collected = staySaved;
    try {
      return { value: await work(), staySaved };
    } finally {
      collected = undefined;
    }
  }

  return {
    refuseLocked,
    openAddedTabs,
    openAllTabs,
    openMovedTabs,
    resumeOpening,
    opensWindow,
    restore,
    restoreGroup,
    screensForLog,
    windowInTime,
    tabIndexFor,
    createWindowAt,
    openTab,
    tellStaySaved,
    collectStaySaved,
  };
}
