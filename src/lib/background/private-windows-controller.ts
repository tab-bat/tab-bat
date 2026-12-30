/**
 * Private windows, out of the tracker: which windows are private,
 * opening saved entries in a private window, closing private windows and tabs, keeping
 * their tabs when asked. What is private is in the private list (never stored); this part
 * only knows their ids, and which saved window a private one was opened from.
 */
import { errorForLog } from '../diagnostics';
import { browser } from 'wxt/browser';
import { createBackup } from '../backup';
import { isNodeId } from '../guards';
import { t } from '../i18n';
import { privateWindowsAsBackup, type PrivateWindow } from '../private-windows';
import { listOf } from '../tree/lists';
import { openingTabs, opensWith, type WindowOpening } from '../tree/open-window';
import { isOpenedPrivately, openedPrivately, type OpenedPrivately } from '../tree/opened-privately';
import { neverStored } from '../tree/private-list';
import { ROOT_ID, type ListId, type NodeId, type TabNode } from '../tree/types';
import type { Undoable } from './commit';
import { canOpenPrivately, closeTabs, closeWindows, gone, ignoreGone } from './browser-io';
import type { createBrowserActions } from './browser-actions';
import type { Background } from './context';

type Actions = Pick<
  ReturnType<typeof createBrowserActions>,
  'refuseLocked' | 'createWindowAt' | 'addFromBackup' | 'titleOf' | 'finishClosingLater'
>;

/** Session storage, where what must outlive the background going to sleep is kept. */
export interface SessionStore {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export const browserSession: SessionStore | undefined = browser.storage.session && {
  get: (key) => browser.storage.session.get(key),
  set: (items) => browser.storage.session.set(items),
};

export function createPrivateWindowsController(
  bg: Background,
  actions: Actions,
  session: SessionStore | undefined = browserSession,
  /** Windows that are none of the user's: the private windows opened to get titles. */
  hidden: (windowId: number) => boolean = () => false,
) {
  const { state, log, notify, toTreeWindow, lists: listsCtl } = bg;
  const { refuseLocked, createWindowAt, addFromBackup } = actions;
  const listName = (id: ListId) => listsCtl.listName(id);
  const activeDefault = () => listsCtl.activeDefault();

  // Private windows. They never reach the database, backups or the diagnostic log; they
  // are in the tree, in the private list. Undo (kept in memory only) puts their entries
  // back into the private list, never into another one (see `Tree.repair`).
  const privateWindowIds = new Set<number>();

  const isPrivate = (windowId: number | undefined) =>
    windowId !== undefined && privateWindowIds.has(windowId);

  // Their ids are kept in the session's memory too: an event that wakes the background
  // (a private window closing, say) comes before anything else is known, and must still be
  // recognized as private, for the diagnostic log and for "keep its tabs?".
  const keepPrivateIds = () =>
    // ignore: in memory only: after a sleep, private windows are known again by their events.
    void session?.set({ privateWindowIds: [...privateWindowIds] }).catch(() => undefined);
  /**
   * Saved windows opened privately, by their private window, with the entries that opened
   * there: kept in memory only, so that closing it can offer to update the entry instead of
   * adding a second one. `instead`: not asked for by the user, but by the browser, which opens
   * every window privately (`state.openedInstead`).
   */
  const privateSources = new Map<
    number,
    { nodeId: NodeId; opened: OpenedPrivately[]; instead?: boolean }
  >();
  // Kept in the session's memory, so that waking up does not lose it. By ids, no address.
  const keepPrivateSources = () =>
    void session
      ?.set({
        privateSources: [...privateSources].map(([windowId, { nodeId, opened, instead }]) => [
          windowId,
          nodeId,
          opened,
          ...(instead ? [true] : []),
        ]),
      })
      // ignore: in memory only: after a sleep, closing the window adds a new entry instead.
      .catch(() => undefined);

  /**
   * Takes over the sources from before the background slept. One that does not say what
   * opened (a version before kept none) says so with no entry: the update then removes none.
   */
  function takeSources(stored: unknown): void {
    if (!Array.isArray(stored)) return;
    for (const source of stored as unknown[]) {
      if (!Array.isArray(source)) continue;
      const [windowId, nodeId, opened, instead] = source as unknown[];
      if (!Number.isSafeInteger(windowId) || !isNodeId(nodeId)) continue;
      if (privateSources.has(windowId as number)) continue;
      privateSources.set(windowId as number, {
        nodeId,
        opened: Array.isArray(opened) ? opened.filter(isOpenedPrivately) : [],
        ...(instead === true ? { instead } : {}),
      });
    }
  }

  const load = (key: string): Promise<Record<string, unknown>> =>
    // ignore: not readable: only what is seen from now on is known.
    (session?.get(key) ?? Promise.resolve({})).catch(() => ({}));

  let idsKnown = false;
  const idsLoaded: Promise<void> = Promise.all([load('privateWindowIds'), load('privateSources')])
    .then(([stored, { privateSources: sources }]) => {
      takeSources(sources);
      const ids = stored.privateWindowIds;
      if (!Array.isArray(ids)) return;
      for (const id of ids) if (Number.isSafeInteger(id)) privateWindowIds.add(id as number);
    })
    .finally(() => (idsKnown = true));

  /**
   * Runs `step` once the private windows saved before the background slept are known: at once
   * when they are, else right after loading them, in the order of the calls.
   */
  function whenKnown(step: () => void): void {
    if (idsKnown) step();
    else void idsLoaded.then(step);
  }

  function notePrivate(windowId: number): void {
    if (privateWindowIds.has(windowId) || hidden(windowId)) return;
    privateWindowIds.add(windowId);
    keepPrivateIds();
  }

  state.openedInstead = {
    async of(nodeId) {
      await idsLoaded;
      const found = [...privateSources].find(([, of]) => of.instead && of.nodeId === nodeId);
      return found && { windowId: found[0], opened: found[1].opened };
    },
    async note(nodeId, windowId, opened) {
      await idsLoaded;
      notePrivate(windowId);
      privateSources.set(windowId, { nodeId, opened, instead: true });
      keepPrivateSources();
    },
  };

  /** A window opened: private ones are noted. */
  function windowCreated(window: { id?: number; incognito: boolean }): void {
    if (window.incognito && window.id !== undefined) notePrivate(window.id);
  }

  /** A tab of a private window showed up. */
  function tabSeen(tab: { windowId: number; incognito: boolean }): void {
    if (tab.incognito) notePrivate(tab.windowId);
  }

  /**
   * A private window closed: gone for good; only if so set, the tree window offers to
   * keep its tabs. False if it was no private window. Asked inside `whenKnown`.
   */
  function windowRemoved(windowId: number): boolean {
    if (!isPrivate(windowId)) return false;
    privateWindowIds.delete(windowId);
    keepPrivateIds();
    const from = privateSources.get(windowId);
    privateSources.delete(windowId);
    keepPrivateSources();
    // In the queue: an event that woke the background comes before the tree is there.
    bg.commit.enqueue(() => {
      const closed = privateWindowOf(windowId);
      // A window of a list kept in memory only goes at once. One of a saved list that
      // opens privately is closed like any other window: kept, after the grace; nothing to
      // offer then, and its tabs never go into another list by an offer.
      if (state.sync.privateWindowClosed(windowId) === undefined) {
        state.sync.windowRemoved(windowId);
        actions.finishClosingLater();
        return;
      }
      // Opened from a saved window: offer to update that one, whatever the setting.
      const source = from && state.sync.tree.get(from.nodeId);
      const fromSaved = source?.type === 'window' && source.chromeWindowId === null;
      if (closed && closed.tabs.length > 0 && fromSaved) {
        toTreeWindow({
          type: 'private-closed',
          window: closed,
          sourceId: source.id,
          sourceTitle: actions.titleOf(source.id),
          opened: notElsewhere(from!.opened, closed),
        });
      } else if (state.privateClose === 'ask' && closed && closed.tabs.length > 0) {
        toTreeWindow({ type: 'private-closed', window: closed });
      }
    });
    return true;
  }

  /** Without entries whose tab is open in another window now: it did not close with this one. */
  function notElsewhere(opened: OpenedPrivately[], closed: PrivateWindow): OpenedPrivately[] {
    const here = new Set(closed.tabs.map((tab) => tab.id));
    const open = new Set(
      [...state.sync.tree.all()].flatMap((n) => (n.type === 'tab' ? [n.chromeTabId] : [])),
    );
    return opened.filter(({ tabId }) => here.has(tabId) || !open.has(tabId));
  }

  /**
   * A tab came into a window from another one. One that opened in a private window here is not
   * closed with that window, whichever of the two closes first: its entry counts as not opened.
   */
  function tabAttached(tabId: number, windowId: number): void {
    whenKnown(() => {
      for (const [sourceWindowId, source] of privateSources) {
        if (sourceWindowId === windowId) continue;
        const left = source.opened.filter((entry) => entry.tabId !== tabId);
        if (left.length === source.opened.length) continue;
        source.opened = left;
        keepPrivateSources();
      }
    });
  }

  /** The browser swapped a tab for another one with a new id: its entry's tab is that one now. */
  function tabReplaced(addedTabId: number, removedTabId: number): void {
    whenKnown(() => {
      for (const { opened } of privateSources.values()) {
        const entry = opened.find(({ tabId }) => tabId === removedTabId);
        if (!entry) continue;
        entry.tabId = addedTabId;
        keepPrivateSources();
      }
    });
  }

  /** The last asking of the browser for its private windows (`refreshPrivate`). */
  let refreshed: Promise<void> = Promise.resolve();

  function refreshPrivate(): Promise<void> {
    refreshed = (async () => {
      // ignore: windows unknown: those already noted stay private.
      const all = await browser.windows.getAll().catch(() => []);
      for (const window of all) {
        if (window.incognito && window.id !== undefined) notePrivate(window.id);
      }
    })();
    return refreshed;
  }

  /**
   * Forgets windows noted before it was known that they are none of the user's: the private
   * windows a run for titles left behind, known only once the start read its records.
   */
  async function forgetHidden(): Promise<void> {
    await Promise.all([idsLoaded, refreshed]);
    const ids = [...privateWindowIds].filter(hidden);
    for (const id of ids) privateWindowIds.delete(id);
    if (ids.length > 0) keepPrivateIds();
  }

  /**
   * Runs `step` once every private window open now is known: those from before the background
   * slept, and those the browser named when asked (after the extension started with private
   * windows open, no event names them). For what is stored: nothing of a private window may
   * slip through before the browser answered.
   */
  function whenAllKnown(step: () => void): void {
    whenKnown(() => void refreshed.then(step));
  }

  /** A private window as the tree has it: its open tabs, for "keep its tabs". */
  function privateWindowOf(windowId: number): PrivateWindow | undefined {
    const node = state.sync.tree
      .childrenOf(ROOT_ID)
      .find((n) => n.type === 'window' && n.chromeWindowId === windowId);
    if (!node) return undefined;
    return {
      id: windowId,
      focused: false,
      tabs: state.sync.tree.descendantsOf(node.id).flatMap((n) =>
        n.type === 'tab' && n.chromeTabId !== null
          ? [
              {
                id: n.chromeTabId,
                title: n.title,
                url: n.url,
                favIconUrl: n.favIconUrl,
                active: n.active,
              },
            ]
          : [],
      ),
    };
  }

  /** All private windows as the tree has them. */
  function privateWindowsNow(): PrivateWindow[] {
    return state.sync.tree
      .childrenOf(ROOT_ID)
      .flatMap((n) =>
        n.type === 'window' &&
        n.chromeWindowId !== null &&
        neverStored(listOf(state.sync.tree.map, n.id))
          ? [privateWindowOf(n.chromeWindowId)!]
          : [],
      );
  }

  /**
   * Closes a private tab, a private window, or all private windows. A view names the id; one
   * that is not of a private window is left alone, so that a mistake in a view never closes
   * a normal window or tab.
   */
  async function closePrivate(windowId?: number, tabId?: number): Promise<void> {
    await idsLoaded;
    if (tabId !== undefined) {
      const tab = await gone(browser.tabs.get(tabId));
      if (!isPrivate(tab?.windowId)) return;
      state.quietTabs.add(tabId);
      return closeTabs(tabId);
    }
    if (windowId !== undefined && !isPrivate(windowId)) return;
    const ids = windowId !== undefined ? [windowId] : [...privateWindowIds];
    await closeWindows(ids);
  }

  /**
   * The tabs that opening entries privately opens: of a window or group all, else the tab; of
   * a window set to one by one only those that opening it opens (`opensWith`). `decided`: what
   * opening each window does, decided already: a window at random draws its tab once.
   */
  function privateTabsOf(
    nodeIds: readonly NodeId[],
    decided: ReadonlyMap<NodeId, WindowOpening | undefined> = new Map(),
  ): TabNode[] {
    const seen = new Set<NodeId>();
    const tabs: TabNode[] = [];
    const map = state.sync.tree.map;
    for (const nodeId of nodeIds) {
      const node = state.sync.tree.get(nodeId);
      if (!node) continue;
      const found =
        node.type === 'tab'
          ? [node]
          : node.type === 'window' && node.locked
            ? openingTabs(
                decided.has(nodeId)
                  ? decided.get(nodeId)
                  : opensWith(map, nodeId, { asClosed: true }),
              )
                .map((id) => map.get(id))
                .filter((n): n is TabNode => n?.type === 'tab')
            : node.type === 'window' || node.type === 'group'
              ? state.sync.tree.descendantsOf(nodeId).filter((n): n is TabNode => n.type === 'tab')
              : [];
      for (const tab of found) {
        if (seen.has(tab.id) || !canOpenPrivately(tab.url)) continue;
        seen.add(tab.id);
        tabs.push(tab);
      }
    }
    return tabs;
  }

  /**
   * Opens entries in a new private window: only their addresses, nothing of the
   * normal session. The entries stay as they are. Without the right to private windows,
   * Chrome still opens it (Tab-Bat then does not see it); Firefox refuses.
   */
  async function openPrivate(nodeIds: NodeId[]): Promise<void> {
    // A window set to one by one only opens privately with the tabs opening it opens; with
    // none of them it is refused, and with no next tab left that is said.
    const openings = nodeIds.map((id) => ({
      id,
      opening: opensWith(state.sync.tree.map, id, { asClosed: true }),
    }));
    const refused = openings.find(({ opening }) => opening?.kind === 'refused');
    if (refused !== undefined) return refuseLocked(refused.id);
    const through = openings.some(({ opening }) => opening?.kind === 'tabs' && opening.through);
    if (through) notify(t.background.nextTabDone, { transient: true });
    const tabs = privateTabsOf(nodeIds, new Map(openings.map(({ id, opening }) => [id, opening])));
    if (tabs.length === 0) return through ? undefined : notify(t.background.privateNothing);
    // A one-by-one window opens as it does here: its pinned start tabs pinned, its next tab in front.
    const oneByOne = openings.flatMap(({ opening }) => (opening?.kind === 'tabs' ? [opening] : []));
    const pinned = new Set(oneByOne.flatMap((opening) => opening.pinned));
    const next = oneByOne.find((opening) => opening.next)?.next?.id;
    const activeIndex = Math.max(
      0,
      next !== undefined
        ? tabs.findIndex((tab) => tab.id === next)
        : tabs.findIndex((tab) => tab.active),
    );
    // As they are now: what opens is these addresses, whatever becomes of the entries meanwhile.
    const entries = tabs.map(({ id, url }) => ({ id, url }));
    log('open-private', { nodeCount: nodeIds.length, tabCount: tabs.length });
    let created: Browser.windows.Window | undefined;
    try {
      created = await createWindowAt(undefined, {
        incognito: true,
        url: tabs.map((tab) => tab.url),
      });
    } catch (error) {
      console.warn('Tab-Bat: private window refused', errorForLog(error));
      return notify(t.background.privateNotAllowed);
    }
    if (created?.id === undefined) return;
    const single = nodeIds.length === 1 ? state.sync.tree.get(nodeIds[0]!) : undefined;
    // One of the private windows itself has no saved entry to update.
    if (single?.type === 'window' && !neverStored(listOf(state.sync.tree.map, single.id))) {
      privateSources.set(created.id, {
        nodeId: single.id,
        opened: openedPrivately(entries, created.tabs),
      });
      keepPrivateSources();
    }
    for (const [index, tab] of tabs.entries()) {
      const id = created.tabs?.[index]?.id;
      if (pinned.has(tab.id) && id !== undefined) {
        await ignoreGone(browser.tabs.update(id, { pinned: true }));
      }
    }
    const activeTab = created.tabs?.[activeIndex];
    if (activeIndex > 0 && activeTab?.id !== undefined) {
      await ignoreGone(browser.tabs.update(activeTab.id, { active: true }));
    }
  }

  /**
   * Keeps private windows' tabs in the list new windows go into. Open ones from the tree,
   * and only those of the private windows: a window of any other list is where it belongs
   * already (and one of a private list must never be copied into a normal one). Without one
   * open, the windows as the view sent them: those the tree window was offered on closing.
   */
  async function adoptPrivate(windows: PrivateWindow[]): Promise<Undoable | void> {
    const withTabs = windows.filter((window) => window.tabs.length > 0);
    if (withTabs.length === 0) return;
    // From the tree: with names, nesting and notes, as saved windows.
    const ids = new Set(withTabs.map((window) => window.id));
    const open = state.sync.tree
      .childrenOf(ROOT_ID)
      .filter((n) => n.type === 'window' && n.chromeWindowId !== null && ids.has(n.chromeWindowId));
    const tops = open.filter((n) => neverStored(listOf(state.sync.tree.map, n.id)));
    if (open.length > 0 && tops.length === 0) return;
    const nodes = tops.flatMap((n) => [n, ...state.sync.tree.descendantsOf(n.id)]);
    await addFromBackup(() =>
      tops.length > 0
        ? createBackup([{ ...state.sync.tree.root, children: tops.map((n) => n.id) }, ...nodes])
        : privateWindowsAsBackup(withTabs),
    );
    // Where they went: the list new windows go into.
    notify(t.background.privateAdoptedInto(listName(activeDefault())), { transient: true });
    return { label: t.background.privateAdopted };
  }

  return {
    isPrivate,
    whenKnown,
    whenAllKnown,
    windowCreated,
    tabSeen,
    windowRemoved,
    tabAttached,
    tabReplaced,
    refreshPrivate,
    forgetHidden,
    privateWindowOf,
    privateWindowsNow,
    closePrivate,
    privateTabsOf,
    openPrivate,
    adoptPrivate,
  };
}
