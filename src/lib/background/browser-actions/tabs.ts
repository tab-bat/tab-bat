/**
 * The browser actions on single tabs and on what is in front: new tabs below or at the end,
 * tabs pulled along in the tab strip, the active tab, bringing an entry to the front.
 */
import { browser, type Browser } from 'wxt/browser';
import { t } from '../../i18n';
import { listOf } from '../../tree/lists';
import { isNewTabPage } from '../../tree/new-tab';
import { windowOf } from '../../tree/rules';
import { CLOSE_LOOK_MS } from '../../tree/still-open';
import { HOLD_SETTLE_MS } from '../../tree/sync';
import { ROOT_ID, type NodeId } from '../../tree/types';
import { neverStored } from '../../tree/private-list';
import { labelListsOf, namedLabel, type NamedText } from '../../undo-label';
import { getTreeWindowId } from '../../tree-window';
import { fitAfterAction } from '../attach';
import type { Undoable } from '../commit';
import { closeWindows } from '../browser-io';
import { toBrowserTab } from '../browser-read';
import type { Background } from '../context';
import { movesWithin } from './move-index';

/** How a step reads, and what its label names (see `Undoable`). */
export type StepNames = Pick<Undoable, 'label' | 'labelLists' | 'labelPrivate'>;

export type TabActions = ReturnType<typeof createTabActions>;

export function createTabActions(bg: Background) {
  const { state, commit, log, notify, broadcast, read } = bg;

  async function syncWindowById(windowId: number): Promise<void> {
    const window = await read.window(windowId);
    if (window) state.sync.syncWindow(window);
  }

  /**
   * Unloads a browser tab and gives the browser's answer (Firefox gives none). Chrome may
   * unload a tab by replacing it, with a new id: the entry follows the new tab at once,
   * before any event about it can make another one. Fails as `tabs.discard` does.
   */
  async function unloadTab(tabId: number): Promise<Browser.tabs.Tab | undefined> {
    const unloaded = (await browser.tabs.discard(tabId)) ?? undefined;
    const replacing = unloaded && toBrowserTab(unloaded);
    if (replacing && replacing.id !== tabId) state.sync.tabReplaced(replacing, tabId);
    return unloaded;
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

  /**
   * The name an entry has of its own, for a step's label: none for an entry without one
   * (an unnamed window, an empty note), whose placeholder would read like a name.
   */
  function ownName(nodeId: NodeId): string {
    const node = state.sync.tree.get(nodeId);
    if (node?.type === 'tab') return node.title;
    if (node?.type === 'window') return node.name ?? '';
    if (node?.type === 'note') return node.text.split('\n')[0] ?? '';
    if (node?.type === 'separator' || node?.type === 'group') {
      return (node.type === 'group' ? node.title : node.text) ?? '';
    }
    return '';
  }

  /** Entries in the order of the tree, top to bottom. */
  function inTreeOrder(ids: readonly NodeId[]): NodeId[] {
    if (ids.length < 2) return [...ids];
    const position = new Map<NodeId, number>();
    const walk = (id: NodeId) => {
      position.set(id, position.size);
      for (const child of state.sync.tree.get(id)?.children ?? []) walk(child);
    };
    walk(ROOT_ID);
    return [...ids].sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0));
  }

  /**
   * A step's label naming entries as they are now (`namedLabel`: `plain` without any), the
   * first in the tree first, with the lists of those entries, which keep the step out of the
   * session's memory when one is kept private (`labelLists`), and those of the private
   * windows, whose names go when their window closes (`labelPrivate`). Entries no longer in
   * the tree are left out.
   */
  function naming(ids: readonly NodeId[], text: NamedText, plain: string): StepNames {
    return namingBut(ids, text, plain)([]);
  }

  /**
   * As `naming`, on the tree as it is now, for a step of several parts whose names are read
   * before it runs: called after it with the entries that did not move, which it leaves out.
   */
  function namingBut(
    ids: readonly NodeId[],
    text: NamedText,
    plain: string,
  ): (refused: readonly NodeId[]) => StepNames {
    const present = inTreeOrder([...new Set(ids)].filter((id) => state.sync.tree.get(id))).map(
      (id) => ({ id, name: ownName(id), list: listOf(state.sync.tree.map, id) }),
    );
    return (refused) => {
      const named = present.filter(({ id }) => !refused.includes(id));
      const ofPrivate = named.filter(({ list }) => neverStored(list)).map(({ id }) => id);
      return {
        label: namedLabel(
          text,
          plain,
          named.map(({ name }) => name),
        ),
        ...labelListsOf(named.map(({ list }) => list)),
        ...(ofPrivate.length > 0 ? { labelPrivate: { entries: ofPrivate, plain } } : {}),
      };
    };
  }

  /**
   * When a window that something else opened (Tabs Outliner, the browser's "reopen closed
   * window") took on a saved window, this says so and makes it a step undo can take back.
   */
  function adoptedStep(): Undoable | undefined {
    sayAdoptedPrivately();
    const adopted = state.sync.takeAdopted();
    if (adopted.length === 0) return undefined;
    log('adopted', { nodes: adopted, links: bg.windowLinks() });
    const names = adopted.map((id) => t.background.quoted(titleOf(id))).join(', ');
    notify(t.background.windowAdopted(names), { transient: true });
    return { label: t.background.windowsRecognized(names) };
  }

  /**
   * Says which windows of private lists took over a new window (or their own one at a start):
   * no step (see `takeAdoptedPrivately`). `say`: how, where no view is open yet.
   */
  function sayAdoptedPrivately(
    say: (message: string) => void = (message) => notify(message, { transient: true }),
  ): void {
    const own = state.sync.takeAdoptedPrivately();
    if (own.length === 0) return;
    // In a normal list for a while when its tabs came slowly: what was read then goes.
    void bg.dropPrivateTexts();
    log('adopted', { nodes: own, links: bg.windowLinks() });
    say(t.background.windowAdopted(own.map((id) => t.background.quoted(titleOf(id))).join(', ')));
  }

  /** The timers of windows held back, by browser window. */
  const heldBackTimers = new Map<number, ReturnType<typeof setTimeout>>();

  /**
   * A new window that may be one of a private list is not in the tree yet
   * (`TreeSync.holdsBack`): read again once its tabs had time to come, so that it is decided.
   */
  function lookAgainAt(windowId: number): void {
    clearTimeout(heldBackTimers.get(windowId));
    heldBackTimers.set(
      windowId,
      setTimeout(() => {
        heldBackTimers.delete(windowId);
        commit.enqueue(async () => {
          await syncWindowById(windowId);
          return adoptedStep();
        });
      }, HOLD_SETTLE_MS),
    );
  }

  /**
   * Several entries are closed as one step: their browser windows, closed at its end (`close`),
   * and those to look at then (`look`), also ones closed on the way.
   */
  interface ClosedAtOnce {
    close: number[];
    look: number[];
  }
  let atOnce: ClosedAtOnce | undefined;

  /**
   * Closes a browser window whose entry is saved or gone already: now, or with the others at the
   * end of `closingTogether`.
   */
  async function closeAsked(windowIds: readonly number[]): Promise<void> {
    if (atOnce) atOnce.close.push(...windowIds);
    else await closeWindows(windowIds);
  }

  /**
   * Runs work that closes several entries one after another, and asks the browser to close
   * their windows together at its end: where pages ask first, the queue waits once and not for
   * each window, and one notice tells of those that stay (`lookWhetherClosed`).
   */
  async function closingTogether<T>(work: () => Promise<T>): Promise<T> {
    if (atOnce) return work();
    const { close, look } = (atOnce = {
      close: [],
      look: [],
    } satisfies ClosedAtOnce as ClosedAtOnce);
    try {
      return await work();
    } finally {
      atOnce = undefined;
      // Also when a part failed: their entries say closed already.
      state.sync.closingNow(close);
      for (const id of look) lookWhetherClosed(id);
      if (close.length > 0) await closeWindows(close);
    }
  }

  /** Browser windows Tab-Bat closes in the running step, to look at together later. */
  let closedNow: number[] | undefined;

  /**
   * Tab-Bat closes this browser window, and its entry says so already. A page can ask before it
   * is left, and the user can stay: no event tells of it. So one still there a moment later is
   * read again and comes back into the tree (`TreeSync.syncWindow`), which is said once for all
   * windows closed together.
   */
  function lookWhetherClosed(windowId: number): void {
    if (atOnce) return void atOnce.look.push(windowId);
    if (closedNow) return void closedNow.push(windowId);
    const together = (closedNow = [windowId]);
    queueMicrotask(() => (closedNow = undefined));
    // By the timer alone: it can fire a little before its time by the clock, and a window
    // passed over then would never be looked at again.
    setTimeout(() => commit.enqueue(() => followStillOpen(together)), CLOSE_LOOK_MS + 100);
  }

  async function followStillOpen(windowIds: readonly number[]): Promise<Undoable | undefined> {
    for (const windowId of windowIds) {
      if (state.sync.isClosing(windowId)) await syncWindowById(windowId);
    }
    const open = state.sync.takeStayedOpen(windowIds);
    if (open.length > 0) {
      log('window-stayed-open', { windowCount: open.length });
      notify(t.background.windowsStayedOpen(open.length), { transient: true });
    }
    return adoptedStep();
  }

  /**
   * Decides the windows held back now (with `windowId`, only that one), as the browser has
   * them: before an action of the user that is about them, so that none is passed over.
   */
  async function settleHeldBack(windowId?: number): Promise<void> {
    for (const id of state.sync.heldBackIds()) {
      if (windowId !== undefined && id !== windowId) continue;
      // ignore: the window is gone: its own event follows.
      const window = await read.window(id).catch(() => undefined);
      if (window) state.sync.decideHeldBack(window);
    }
  }

  /**
   * The entry an action on this one is about, once its window is decided if it is held back:
   * a saved window that came back has taken its place then.
   */
  async function settledEntry(nodeId: NodeId): Promise<NodeId> {
    const node = state.sync.tree.get(nodeId);
    const windowId = windowOf(state.sync.tree.map, nodeId)?.chromeWindowId;
    if (!node || windowId == null || !state.sync.heldBackIds().includes(windowId)) return nodeId;
    await settleHeldBack(windowId);
    if (state.sync.tree.get(nodeId)) return nodeId;
    const now =
      node.type === 'tab' && node.chromeTabId !== null
        ? state.sync.nodeOfTab(node.chromeTabId)
        : [...state.sync.tree.all()].find((n) =>
            node.type === 'group'
              ? n.type === 'group' && n.chromeGroupId === node.chromeGroupId
              : n.type === 'window' && n.chromeWindowId === windowId,
          );
    return now?.id ?? nodeId;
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
    commit.enqueue(async () => {
      await syncWindowById(parent.windowId);
      if (created.id !== undefined) state.sync.nestUnder(created.id, parent.id!);
      return adoptedStep();
    });
    await browser.windows.update(parent.windowId, { focused: true });
  }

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

  /** A new tab at the end of the current window, flat (the other way than Ctrl+T). */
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
    // One by one (see `movesWithin`): several at once mix up when they go to the right.
    const strip = tabs.map((tab) => tab.id!);
    for (const move of movesWithin(strip, along, moved.index - before + 1)) {
      state.following.add(move.id);
      const done = await browser.tabs.move(move.id, { index: move.index }).then(
        () => true,
        () => false,
      );
      // Refused: the tree follows the strip as it is.
      if (!done) {
        state.following.delete(move.id);
        return;
      }
      setTimeout(() => state.following.delete(move.id), 2000);
    }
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

  return {
    syncWindowById,
    unloadTab,
    titleOf,
    naming,
    namingBut,
    adoptedStep,
    sayAdoptedPrivately,
    lookAgainAt,
    lookWhetherClosed,
    closeAsked,
    closingTogether,
    settleHeldBack,
    settledEntry,
    openTabBelow,
    currentTab,
    newTabAtEnd,
    newTabBelowCurrent,
    arrangeNewTab,
    pullTabsAlong,
    dropped,
    activeTab,
    reportActiveTab,
    activate,
  };
}
