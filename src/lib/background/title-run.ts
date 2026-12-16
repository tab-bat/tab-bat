/**
 * Getting titles of saved tabs, on request: each page opens for a moment in a muted tab in the
 * background (`title-tabs.ts`), and its title goes into the entry. The pages load outside the
 * background's queue; only writing a title is a task of it, a short one per tab, so that each
 * title is saved at once and stays when the rest is stopped. All titles of one run are one step
 * to undo. One run at a time: tabs asked for meanwhile join it.
 */
import { browser, type Browser } from 'wxt/browser';
import { t } from '../i18n';
import { listOf } from '../tree/lists';
import {
  lookAtPage,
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

/** Pages loading at the same time, at most. */
export const TITLES_AT_ONCE = 3;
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

export interface TitleProgress {
  done: number;
  total: number;
}

export interface TitleRunDeps {
  actions: Pick<TabActions, 'naming'>;
  tabs: Pick<TitleTabs, 'open' | 'close' | 'closeAll' | 'stateOf' | 'at'>;
  treeWindowId: () => Promise<number | null>;
  /** Each run's own key for its step to undo. */
  newKey?: () => string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface Run {
  key: string;
  waiting: NodeId[];
  /** Waiting or loading: one of these asked for again is done once. */
  pending: Set<NodeId>;
  total: number;
  done: number;
  stopped: boolean;
  noWindow: boolean;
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
    if (going && !going.stopped) {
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
      pending: new Set(found),
      total: found.length,
      done: 0,
      stopped: false,
      noWindow: false,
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

  /** Stops, and closes the pages at once: all windows are about to close. */
  async function end(): Promise<void> {
    stop();
    await tabs.closeAll();
  }

  async function work(own: Run): Promise<void> {
    const worker = async () => {
      while (!own.stopped && !own.noWindow) {
        const id = own.waiting.shift();
        if (id === undefined) return;
        await one(own, id).catch((error: unknown) => {
          own.counts.none++;
          console.error('Tab-Bat: getting a title failed', error instanceof Error && error.name);
        });
        own.pending.delete(id);
        if (own.stopped || own.noWindow) return;
        own.done++;
        if (run === own) tell();
      }
    };
    // Again for tabs that joined while the last pages were loading.
    do {
      await Promise.all(Array.from({ length: TITLES_AT_ONCE }, worker));
    } while (own.waiting.length > 0 && !own.stopped && !own.noWindow);
    const last = run === own;
    if (last) run = undefined;
    log('titles-done', { ...own.counts, stopped: own.stopped, noWindow: own.noWindow });
    const { counts, total, stopped, noWindow } = own;
    notify(t.background.titlesDone({ ...counts, total, stopped, noWindow }), {
      // What did not work stays until it is closed.
      transient: !noWindow && counts.elsewhere + counts.none + counts.left === 0,
    });
    if (last) tell();
  }

  /** One tab: its page opened, looked at until it has a title, and closed again. */
  async function one(own: Run, id: NodeId): Promise<void> {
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
    const container = node.container && (await containersAllowed()) ? node.container : undefined;
    const tabId = await tabs.open(id, {
      url: before.url,
      windowId,
      ...(container !== undefined ? { cookieStoreId: container } : {}),
    });
    if (tabId === undefined) {
      own.counts.none++;
      return;
    }
    let result: TitleResult | 'taken' | undefined;
    try {
      result = await watch(own, tabId, before.url);
    } finally {
      await tabs.close(tabId);
    }
    if (result === undefined) return;
    if (result === 'taken') own.counts.left++;
    else if (result.kind === 'title') {
      if (await write(own, id, before, result)) own.counts.titles++;
      else own.counts.left++;
    } else own.counts[result.kind]++;
  }

  /** Looks at the page until there is a result; undefined when the run was stopped. */
  async function watch(
    own: Run,
    tabId: number,
    asked: string,
  ): Promise<TitleResult | 'taken' | undefined> {
    const opened = now();
    let seen: PageSeen | undefined;
    for (;;) {
      await sleep(TITLE_LOOK_MS);
      if (own.stopped) return undefined;
      if (tabs.stateOf(tabId) === 'taken') return 'taken';
      const tab = await gone(browser.tabs.get(tabId));
      // Closed by the user, or by the browser, which made a download of it.
      if (!tab) return { kind: 'none' };
      tabs.at(tabId, tab.url ?? '');
      const look = lookAtPage(asked, tab, seen, { now: now(), waited: now() - opened });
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
        state.sync.tree.update<TabNode>(id, {
          title,
          ...(favIconUrl !== undefined ? { favIconUrl } : {}),
        });
        own.written.push(id);
        resolve(true);
        return {
          ...actions.naming(own.written, t.background.titlesFetched, t.background.getTitles),
          joins: own.key,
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

  return { start, stop, end, progress };
}
