/**
 * Getting titles of saved tabs, on request: the pages open in a muted tab in the background
 * (`title-tabs.ts`), and each title goes into its entry. By default one tab goes through all
 * pages of a run, one after another, and closes at the end: the browser's list of recently
 * closed tabs gets one entry, not one per page. Two experiments (Labs) change that: a few pages
 * at once, each in a tab of its own ("parallel"), and a minimized private window instead of
 * the user's windows, where nothing reaches the history or that list ("private window").
 * The pages load outside the background's queue; only writing a title is a task of it, a short
 * one per tab, so that each title is saved at once and stays when the rest is stopped. All
 * titles of one run are one step to undo. One run at a time: tabs asked for meanwhile join it.
 */
import { browser, type Browser } from 'wxt/browser';
import { t } from '../i18n';
import { listOf } from '../tree/lists';
import {
  lookAtPage,
  pageArrived,
  startsNoLoad,
  TITLE_WAIT_MS,
  titleTargets,
  windowForTitles,
  type PageSeen,
  type TitleResult,
} from '../tree/page-title';
import type { NodeId, TabNode } from '../tree/types';
import { containersAllowed, gone } from './browser-io';
import type { TabActions } from './browser-actions/tabs';
import type { Undoable } from './commit';
import type { Background } from './context';
import type { TitleTabs } from './title-tabs';

/** Pages loading at the same time, at most, with the experiment "parallel". */
export const TITLES_AT_ONCE = 3;
/**
 * From this many pages on, Tab-Bat asks first where each page leaves an entry in the browser's
 * list of recently closed tabs: as many as Chrome and Firefox keep there, so such a run leaves
 * none of the user's own in there.
 */
export const TITLES_ASK = 25;

/** How the pages open, as chosen in Labs. */
export interface TitleWay {
  /** A few pages at once, each in a tab of its own. */
  parallel: boolean;
  /** In a minimized private window, where Tab-Bat may use one. */
  privateWindow: boolean;
}
/** How often a page is looked at. */
export const TITLE_LOOK_MS = 250;

/** What became of the tabs of a run. */
export interface TitleCounts {
  /** Titles in the tree now (also one that was right already). */
  titles: number;
  /** The page went to another address. */
  elsewhere: number;
  /** No title in time, a page that did not load, or a tab the browser did not open. */
  none: number;
  /** The entry was opened, changed, moved or deleted meanwhile, or the user took the tab. */
  left: number;
}

/** The tab a worker sends from page to page, while it has one. */
interface Slot {
  tabId?: number;
  container?: string;
  /** The page it read last, with what came of it: the same page once more gets the same. */
  last?: { url: string; result: TitleResult };
  /** Its tab before, at the next page already: closed once the new one is open. */
  retired?: number;
}

export interface TitleProgress {
  done: number;
  total: number;
}

export interface TitleRunDeps {
  actions: Pick<TabActions, 'naming'>;
  tabs: Pick<
    TitleTabs,
    | 'open'
    | 'openWindow'
    | 'removeWindow'
    | 'navigate'
    | 'loads'
    | 'hasWindow'
    | 'usersOwn'
    | 'usedByUser'
    | 'seenUsed'
    | 'release'
    | 'close'
    | 'closeAll'
    | 'stateOf'
    | 'at'
    | 'wentWithWindow'
  >;
  treeWindowId: () => Promise<number | null>;
  /** How the pages open (Labs); without it, one tab in the user's windows. */
  way?: () => TitleWay;
  /** Whether Tab-Bat may use private windows. */
  privateAllowed?: () => Promise<boolean>;
  /** Each run's own key for its step to undo. */
  newKey?: () => string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface Run {
  key: string;
  waiting: NodeId[];
  /** Those whose window closed while they loaded: tried once more in another. */
  again: Set<NodeId>;
  /** Undo or redo ended it, which may have taken its titles back. */
  forUndo: boolean;
  /** The title written last, for the notice on a single tab. */
  title: string;
  /** Waiting or loading: one of these asked for again is done once. */
  pending: Set<NodeId>;
  total: number;
  done: number;
  stopped: boolean;
  over: boolean;
  noWindow: boolean;
  /** The browser did not open the private window: the run ends. */
  privateRefused: boolean;
  /** The user has a private window of their own open: the run ends, or does not begin. */
  privateInUse: boolean;
  /** Several tabs at once, each closed after its page. */
  parallel: boolean;
  /** In a private window of its own; decided as the run starts. */
  inPrivate: boolean;
  /** That window, once open, and while it opens. */
  privateWindow?: number;
  windowOpening?: Promise<number | undefined>;
  counts: TitleCounts;
  /** The entries whose titles changed, for the step's name. */
  written: NodeId[];
}

export type TitleRun = ReturnType<typeof createTitleRun>;

export function createTitleRun(
  bg: Background,
  {
    actions,
    tabs,
    treeWindowId,
    way = () => ({ parallel: false, privateWindow: false }),
    privateAllowed = () => browser.extension.isAllowedIncognitoAccess(),
    newKey = () => crypto.randomUUID(),
    now = Date.now,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }: TitleRunDeps,
) {
  const { state, commit, lists, log, notify, broadcast } = bg;
  let run: Run | undefined;

  /** What may be fetched, by the tree and the lists as they are now. */
  const targets = (ids: readonly NodeId[], missing: boolean) =>
    titleTargets(state.sync.tree.map, ids, {
      missing,
      keptPrivate: (listId) => lists.keptPrivate(listId),
    });

  function progress(): TitleProgress | undefined {
    return run && { done: run.done, total: run.total };
  }

  function tell(): void {
    broadcast({ type: 'title-progress', ...progress() });
  }

  /**
   * Starts getting titles: of these saved tabs, or with `missing` of those in and among these
   * entries that show only their address. In a task of the queue, which it does not hold.
   */
  function start(ids: readonly NodeId[], { missing }: { missing: boolean }): void {
    const found = targets(ids, missing);
    if (found.length === 0) return;
    log('get-titles', { tabCount: found.length, missing });
    const going = run;
    if (going && !going.stopped && !going.over) {
      for (const id of found) {
        if (going.pending.has(id)) continue;
        going.pending.add(id);
        going.waiting.push(id);
        going.total++;
      }
      tell();
      return;
    }
    const next: Run = {
      key: newKey(),
      waiting: found,
      again: new Set(),
      forUndo: false,
      title: '',
      pending: new Set(found),
      total: found.length,
      done: 0,
      stopped: false,
      over: false,
      noWindow: false,
      privateRefused: false,
      privateInUse: false,
      parallel: way().parallel,
      inPrivate: false,
      counts: { titles: 0, elsewhere: 0, none: 0, left: 0 },
      written: [],
    };
    run = next;
    tell();
    void work(next);
  }

  function stop(): void {
    if (run) run.stopped = true;
  }

  /**
   * Undo and redo end it: a title written after that would be a new step, named after titles
   * just taken back, and take the steps to redo away.
   */
  function stopForUndo(): void {
    if (!run) return;
    run.stopped = true;
    run.forUndo = true;
  }

  /**
   * Whether each page of a run leaves an entry in the browser's list of recently closed tabs:
   * several at once, not in a private window. Only then many pages are asked about first.
   */
  async function fillsClosedList(): Promise<boolean> {
    const { parallel, privateWindow } = way();
    return parallel && !(privateWindow && (await mayUsePrivate()));
  }

  /** Whether Tab-Bat may open private windows; not known counts as no. */
  const mayUsePrivate = (): Promise<boolean> =>
    Promise.resolve()
      .then(privateAllowed)
      // ignore: not known: not in a private window, as where it is not allowed.
      .catch(() => false);

  /**
   * A window closed: the private window of the run is all that is left. It would keep the
   * browser running after the user closed the last of theirs, so the run ends and it closes.
   */
  async function windowGone(): Promise<void> {
    if (!run?.inPrivate || run.privateWindow === undefined) return;
    const all = await gone(browser.windows.getAll());
    if (!all || !all.every((window) => window.id !== undefined && tabs.hasWindow(window.id))) {
      return;
    }
    log('titles-window-alone');
    await end();
  }

  /**
   * Whether the user has a private window of their own open. All private windows share one
   * session: a page loaded in the run's window then shows what it shows with the user's private
   * logins, and its title would be stored. Not known counts as yes.
   */
  async function privateInUse(): Promise<boolean> {
    const all = await gone(browser.windows.getAll());
    if (!all) return true;
    for (const { id, incognito } of all) {
      if (incognito && (id === undefined || !(await notTheirs(id)))) return true;
    }
    return false;
  }

  /**
   * Whether a private window is the run's own without a tab of the user's, or only holds what a
   * page of the run opened (which closes at once).
   */
  async function notTheirs(windowId: number): Promise<boolean> {
    if (tabs.hasWindow(windowId)) return !(await tabs.usedByUser(windowId));
    const inside = await gone(browser.tabs.query({ windowId }));
    if (!inside || inside.length > 0) return inside !== undefined && !inside.some(tabs.usersOwn);
    // Closed again by now, as one a page opened is; still there, it may be the user's.
    const all = await gone(browser.windows.getAll());
    return all !== undefined && !all.some((window) => window.id === windowId);
  }

  /** Ends a run in a private window for a private window of the user's; nothing more is stored. */
  async function endForPrivate(own: Run): Promise<void> {
    own.privateInUse = true;
    log('titles-private-in-use');
    await tabs.closeAll();
  }

  /**
   * A window opened: a private one that is not the run's ends a run in a private window at once.
   * While the run's own window opens, the browser has not said which one it is: looked at then
   * (`openTab`).
   */
  async function windowOpened(window: { id?: number; incognito: boolean }): Promise<void> {
    const own = run;
    if (!window.incognito || !own?.inPrivate || own.over || own.privateInUse) return;
    if (own.windowOpening !== undefined || own.privateWindow === undefined) return;
    if (window.id !== undefined && (await notTheirs(window.id))) return;
    if (!own.over && !own.privateInUse) await endForPrivate(own);
  }

  /** How many pages `start` would open. */
  function count(ids: readonly NodeId[], { missing }: { missing: boolean }): number {
    return targets(ids, missing).length;
  }

  /** Stops, and closes the pages at once: all windows are about to close. */
  async function end(): Promise<void> {
    stop();
    await tabs.closeAll();
  }

  const ends = (own: Run) => own.stopped || own.noWindow || own.privateRefused || own.privateInUse;

  async function work(own: Run): Promise<void> {
    own.inPrivate = way().privateWindow && (await mayUsePrivate());
    // Not in the user's windows instead: the history and their logins are what they chose to avoid.
    if (own.inPrivate) own.privateInUse = await privateInUse();
    // One tab goes from page to page, except for several at once in the user's windows.
    const reuse = !own.parallel || own.inPrivate;
    const worker = async () => {
      const slot: Slot = {};
      try {
        while (!ends(own)) {
          const id = own.waiting.shift();
          if (id === undefined) return;
          const over = await one(own, id, reuse ? slot : undefined).catch((error: unknown) => {
            own.counts.none++;
            console.error('Tab-Bat: getting a title failed', error instanceof Error && error.name);
          });
          if (over === 'again') {
            own.again.add(id);
            own.waiting.unshift(id);
            continue;
          }
          own.pending.delete(id);
          if (ends(own)) return;
          own.done++;
          if (run === own) tell();
        }
      } finally {
        if (slot.retired !== undefined) await tabs.close(slot.retired);
        if (slot.tabId !== undefined) await tabs.close(slot.tabId);
      }
    };
    // Again for tabs that joined while the last pages were loading.
    do {
      await Promise.all(Array.from({ length: own.parallel ? TITLES_AT_ONCE : 1 }, worker));
    } while (own.waiting.length > 0 && !ends(own));
    // With all its tabs: one that a page opened there, say.
    if (own.privateWindow !== undefined) await closeWindow(own, own.privateWindow);
    // Tabs asked for from now on are a run of their own.
    own.over = true;
    // In the queue: after an undo that ended it.
    commit.enqueue(() => finish(own));
  }

  /** Closes the run's window, with all in it; one the user has a tab in stays, without ours. */
  async function closeWindow(own: Run, windowId: number): Promise<void> {
    if (!tabs.hasWindow(windowId)) return;
    if (!(await tabs.usedByUser(windowId))) return tabs.removeWindow(windowId);
    own.privateInUse = true;
    await tabs.closeAll();
    tabs.release(windowId);
  }

  /** The user opened a tab in the run's window: as another private window of theirs. */
  const windowUsed = (own: Run) =>
    own.privateWindow !== undefined && tabs.seenUsed(own.privateWindow);

  function finish(own: Run): void {
    const last = run === own;
    if (last) run = undefined;
    // Its step was taken back, and all its titles with it.
    if (own.forUndo && !commit.holdsStep(own.key)) own.counts.titles -= own.written.length;
    const { counts, total, stopped, noWindow, privateRefused, privateInUse } = own;
    log('titles-done', {
      ...counts,
      stopped,
      noWindow,
      privateRefused,
      privateInUse,
      inPrivate: own.inPrivate,
    });
    notify(
      t.background.titlesDone({
        ...counts,
        total,
        stopped,
        noWindow,
        privateRefused,
        privateInUse,
        title: own.title,
      }),
      {
        // What did not work stays until it is closed.
        transient:
          !noWindow &&
          !privateRefused &&
          !privateInUse &&
          counts.elsewhere + counts.none + counts.left === 0,
      },
    );
    if (last) tell();
  }

  /**
   * One tab: its page opened, looked at until it has a title, and closed again; with a `slot`,
   * in the tab that showed the page before, which stays open for the next. `again`: its window
   * closed meanwhile, which says nothing about the page.
   */
  async function one(own: Run, id: NodeId, slot?: Slot): Promise<'again' | void> {
    // As it is now: it may have been opened, moved into a private list or deleted since.
    const node = targets([id], false).length > 0 ? state.sync.tree.get(id) : undefined;
    if (node?.type !== 'tab') {
      own.counts.left++;
      return;
    }
    const before = asWas(node);
    const windowId = await windowNow();
    if (windowId === undefined) {
      own.noWindow = true;
      return;
    }
    // A private window has no containers.
    const container =
      !own.inPrivate && node.container && (await containersAllowed()) ? node.container : undefined;
    const result = await read(own, id, before, windowId, container, slot);
    if (result === undefined || own.privateInUse) return;
    if (result === 'window-closed') {
      // The run's private window: closed by the user, which ends the run instead of opening
      // another one for each page.
      if (own.inPrivate) {
        own.stopped = true;
        return;
      }
      if (!own.again.has(id)) return 'again';
      own.counts.none++;
    } else if (result === 'taken') own.counts.left++;
    else if (result.kind === 'title') {
      // Once more before it is stored: the event of the user's window may still be to come.
      if (own.inPrivate && (await privateInUse())) return endForPrivate(own);
      if (await write(own, id, before, result)) own.counts.titles++;
      else if (!own.forUndo && !own.privateInUse) own.counts.left++;
    } else own.counts[result.kind]++;
  }

  /**
   * What the page of an entry shows; undefined when there is none (no tab, or the run stopped).
   * With a `slot`, a page the same up to the part after # as the one read just before gets that
   * result: it is the same document, and the tab would start no load there.
   */
  async function read(
    own: Run,
    id: NodeId,
    before: ReturnType<typeof asWas>,
    windowId: number,
    container: string | undefined,
    slot?: Slot,
  ): Promise<TitleResult | 'taken' | 'window-closed' | undefined> {
    if (slot?.last && slot.container === container && startsNoLoad(slot.last.url, before.url)) {
      return slot.last.result;
    }
    const sent = slot && (await sendOn(own, slot, id, before.url, container));
    const tabId = sent ? slot!.tabId : await openTab(own, id, before.url, windowId, container);
    // Only now, so that the private window keeps a tab and stays open.
    if (slot?.retired !== undefined) {
      await tabs.close(slot.retired);
      slot.retired = undefined;
    }
    if (tabId === undefined) {
      if (!own.stopped && !own.privateInUse) own.counts.none++;
      return undefined;
    }
    if (slot && !sent) Object.assign(slot, { tabId, container });
    let result: TitleResult | 'taken' | 'window-closed' | undefined;
    try {
      result = await watch(own, tabId, before, sent || undefined);
    } finally {
      // A tab sent on from page to page closes at the end of the run.
      if (!slot) await tabs.close(tabId);
    }
    if (slot) {
      slot.last = typeof result === 'object' ? { url: before.url, result } : undefined;
    }
    return result;
  }

  /**
   * Sends the slot's tab on to the next page; what it showed before and how many loads it had
   * started then, or undefined when there is no such tab (any more) and a new one opens.
   */
  async function sendOn(
    own: Run,
    slot: Slot,
    id: NodeId,
    url: string,
    container: string | undefined,
  ): Promise<{ previous: string; loads: number } | undefined> {
    const tabId = slot.tabId;
    if (tabId === undefined) return undefined;
    const usable =
      tabs.stateOf(tabId) === 'ours' &&
      slot.container === container &&
      (!own.inPrivate || (own.privateWindow !== undefined && tabs.hasWindow(own.privateWindow)));
    const tab = usable ? await gone(browser.tabs.get(tabId)) : undefined;
    const loads = tabs.loads(tabId);
    slot.tabId = undefined;
    // At that page already (up to the part after #, after a redirect, say): a new tab, and this
    // one closes after it opened.
    if (tab && startsNoLoad(tab.url ?? '', url)) {
      slot.retired = tabId;
      return undefined;
    }
    if (tab && (await tabs.navigate(tabId, id, url))) {
      slot.tabId = tabId;
      return { previous: tab.url ?? '', loads };
    }
    // Gone, the user's, or in another container than the next page needs.
    await tabs.close(tabId);
    return undefined;
  }

  /** A new tab for a page: in the user's window, or in the run's private window. */
  async function openTab(
    own: Run,
    id: NodeId,
    url: string,
    windowId: number,
    container: string | undefined,
  ): Promise<number | undefined> {
    if (!own.inPrivate) {
      return tabs.open(id, {
        url,
        windowId,
        ...(container !== undefined ? { cookieStoreId: container } : {}),
      });
    }
    // Refused once: not asked again by a page that was on its way meanwhile.
    if (own.privateRefused || own.privateInUse) return undefined;
    // Its first page opens the window; others meanwhile wait for it (asked without a pause in
    // between, so that only one opens it).
    if (own.privateWindow !== undefined || own.windowOpening !== undefined) {
      const open = own.privateWindow ?? (await own.windowOpening);
      if (open !== undefined && tabs.hasWindow(open)) {
        return tabs.open(id, { url, windowId: open });
      }
      // Closed meanwhile (by the user): the run ends, and no other window opens.
      if (open !== undefined) own.stopped = true;
      return undefined;
    }
    const opening = tabs.openWindow(id, url);
    own.windowOpening = opening.then((made) => made?.windowId);
    const made = await opening;
    own.windowOpening = undefined;
    if (!made) {
      own.privateRefused = true;
      return undefined;
    }
    own.privateWindow = made.windowId;
    // The user may have opened a private window, or closed the last of theirs, while it opened.
    if (await privateInUse()) {
      await endForPrivate(own);
      return undefined;
    }
    await windowGone();
    return own.stopped ? undefined : made.tabId;
  }

  /**
   * Looks at the page until there is a result; undefined when the run was stopped. `sent`: the
   * tab showed another page before (`pageArrived`).
   */
  async function watch(
    own: Run,
    tabId: number,
    entry: { url: string; title: string },
    sent?: { previous: string; loads: number },
  ): Promise<TitleResult | 'taken' | 'window-closed' | undefined> {
    const opened = now();
    let seen: PageSeen | undefined;
    let arrived = sent === undefined;
    for (;;) {
      await sleep(TITLE_LOOK_MS);
      if (own.stopped || own.privateInUse) return undefined;
      if (windowUsed(own)) {
        await endForPrivate(own);
        return undefined;
      }
      if (tabs.stateOf(tabId) === 'taken') return 'taken';
      const tab = await gone(browser.tabs.get(tabId));
      // Closed by the user, or by the browser, which made a download of it.
      if (!tab) return tabs.wentWithWindow(tabId) ? 'window-closed' : { kind: 'none' };
      tabs.at(tabId, tab.url ?? '');
      arrived ||= pageArrived(entry.url, sent?.previous, tab, tabs.loads(tabId) > sent!.loads);
      if (!arrived) {
        if (now() - opened >= TITLE_WAIT_MS) return { kind: 'none' };
        continue;
      }
      const look = lookAtPage(entry, tab, seen, { now: now(), waited: now() - opened });
      seen = look.seen;
      if (look.result) return look.result;
    }
  }

  const asWas = (node: TabNode) => ({
    url: node.url,
    title: node.title,
    parentId: node.parentId,
    listId: listOf(state.sync.tree.map, node.id),
  });

  /**
   * Writes a title, and the icon if the page brought one, in a task of its own; false when the
   * entry is not as it was when its page opened (open, at another address, renamed by another
   * device, moved, deleted, or in a list kept private by now): then it is left as it is.
   */
  function write(
    own: Run,
    id: NodeId,
    before: ReturnType<typeof asWas>,
    { title, favIconUrl }: { title: string; favIconUrl?: string },
  ): Promise<boolean> {
    return new Promise((resolve) => {
      commit.enqueue((): Undoable | void => {
        const node = state.sync?.tree.get(id);
        const now = node?.type === 'tab' ? asWas(node) : undefined;
        const same =
          now !== undefined &&
          targets([id], false).length > 0 &&
          now.url === before.url &&
          now.title === before.title &&
          now.parentId === before.parentId &&
          now.listId === before.listId;
        if (!same) return resolve(false);
        // Stopped for an undo that came before this task: it makes no new step.
        if (own.forUndo) return resolve(false);
        // The user opened a private window meanwhile: see `privateInUse`.
        if (own.privateInUse || windowUsed(own)) return resolve(false);
        own.title = title;
        const icon = favIconUrl ?? (node as TabNode).favIconUrl;
        if (title === now.title && icon === (node as TabNode).favIconUrl) return resolve(true);
        state.sync.tree.update<TabNode>(id, {
          title,
          ...(favIconUrl !== undefined ? { favIconUrl } : {}),
        });
        own.written.push(id);
        resolve(true);
        return {
          ...actions.naming(own.written, t.background.titlesFetched, t.background.getTitles),
          joins: own.key,
          quiet: true,
        };
      });
    });
  }

  /** The browser window that takes the next tab, or undefined without one. */
  async function windowNow(): Promise<number | undefined> {
    const treeId = await treeWindowId();
    const windowTypes = ['normal'] as `${Browser.windows.WindowType}`[];
    const windows = await gone(browser.windows.getAll({ windowTypes }));
    const last = await gone(browser.windows.getLastFocused({ windowTypes }));
    return windowForTitles(windows ?? [], [state.focusedWindowId, last?.id], treeId);
  }

  return {
    start,
    stop,
    stopForUndo,
    end,
    progress,
    count,
    fillsClosedList,
    windowGone,
    windowOpened,
  };
}
