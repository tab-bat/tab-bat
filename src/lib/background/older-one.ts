/**
 * "Keep only the older one": of a tab that came into a window and the one that was there with the
 * same address (`already-there.ts`), the one that came goes and the older one stays, with what
 * the user put on both. From the notice in the tree after a move or copy, and from the popup's
 * question instead of a move. The tab closes first, and its entry goes only once it is gone, so
 * that a page that asks before it is left keeps both. It is not the user being done with a tab:
 * no next one opens for it.
 */
import { browser } from 'wxt/browser';
import { t } from '../i18n';
import type { AlreadyThere } from '../messages';
import {
  differingAnchors,
  marksForOlder,
  placeOf,
  sameTab,
  type CameTwice,
  type Twice,
} from '../tree/already-there';
import { windowLabel } from '../tree/labels';
import { listOf } from '../tree/lists';
import { tabsInOrder } from '../tree/next-tab';
import { neverStored } from '../tree/private-list';
import { markOnly } from '../tree/reading-mark';
import { canMove, windowOf } from '../tree/rules';
import type { NodeId, TabNode, TreeNode } from '../tree/types';
import { CLOSE_WAIT_MS, closeTabs, gone } from './browser-io';
import type { ClosingActions } from './browser-actions/closing';
import type { MoveActions, MoveAgreed } from './browser-actions/move';
import type { TabActions } from './browser-actions/tabs';
import type { Undoable } from './commit';
import type { Background } from './context';

/** How often a window that closes is looked at until its tab is gone. */
const CLOSED_CHECK_MS = 100;

/** The step the removal belongs to: the move or copy that brought the tabs in. */
export interface StepBefore extends Pick<
  Undoable,
  'close' | 'reopen' | 'moveBack' | 'front' | 'joins'
> {
  /** The entries as they were before it, where it changed them. */
  previous?: ReadonlyMap<NodeId, TreeNode | null>;
}

export interface OlderKept {
  /** Undefined: nothing went. */
  step?: Undoable;
  /** What to say of it. */
  said: string;
  /** Whether every one of them went. */
  all: boolean;
}

export function createOlderOne(
  bg: Pick<Background, 'state' | 'lists' | 'log'>,
  actions: Pick<MoveActions, 'moveEntry' | 'keepBrowserOpen' | 'emptiedByClosing'> &
    Pick<TabActions, 'namingBut'> &
    Pick<ClosingActions, 'saveAndClose'>,
) {
  const { state, log } = bg;
  const map = () => state.sync.tree.map;
  const tabOf = (id: NodeId) => map().get(id) as TabNode | undefined;
  const name = (tab: TabNode) => tab.title || tab.url;

  /** The notice in the tree. A window kept private is not named, nor what is in it. */
  function sayTwice({ windowId, came, twice, times }: CameTwice): string {
    const texts = t.alreadyThere;
    const window = map().get(windowId);
    const label =
      window?.type === 'window' && !bg.lists.keptPrivate(listOf(map(), windowId))
        ? windowLabel(map(), window)
        : undefined;
    if (twice.length > 1) {
      return label === undefined
        ? texts.severalHere(twice.length, came)
        : texts.several(twice.length, came, label);
    }
    const [added, older] = [tabOf(twice[0]!.added)!, tabOf(twice[0]!.older)!];
    if (label === undefined) return texts.twiceHere(times);
    const said = texts.twice(name(added), label, times);
    const differ = differingAnchors(added.url, older.url);
    if (!differ) return said;
    return `${said} ${texts.differ} ${texts.here(differ.here)}. ${texts.there(differ.there)}`;
  }

  /** What the question before a move or an add names; only for Tab-Bat's own surfaces. */
  function askTwice(
    windowId: NodeId,
    olderId: NodeId,
    { url, tabs, twice }: { url: string; tabs: number; twice: number },
  ): AlreadyThere | undefined {
    const window = map().get(windowId);
    const older = tabOf(olderId);
    if (window?.type !== 'window' || !older) return undefined;
    const differ = tabs === 1 ? differingAnchors(url, older.url) : undefined;
    return {
      window: windowLabel(map(), window),
      title: name(older),
      ...placeOf(map(), windowId, olderId),
      open: older.chromeTabId !== null,
      tabs,
      twice,
      ...(differ ? { differ } : {}),
    };
  }

  /**
   * Closes a tab that goes; whether it is gone. The last open one of the older one's window
   * takes that window along, which came open with it: that closes as "Close and keep" does, so
   * that it stays where it is in the list. Any other window a tab takes along closes without a
   * step of its own, as one a move emptied. Where it is all the browser has open, the Tab-Bat
   * window opens first: the browser would quit in the middle of the step.
   */
  async function closed(tab: TabNode, older: TabNode): Promise<boolean> {
    const window = windowOf(map(), tab.id);
    const last =
      window !== undefined &&
      !neverStored(window.listId) &&
      windowOf(map(), older.id)?.id === window.id &&
      !tabsInOrder(map(), window.id).some((one) => one.chromeTabId !== null && one.id !== tab.id);
    const tabId = tab.chromeTabId!;
    // ignore: gone already: it takes no window along.
    const windowId = (await gone(browser.tabs.get(tabId)))?.windowId;
    await actions.keepBrowserOpen({ tabIds: [tabId], windowIds: [] });
    if (last) await actions.saveAndClose(window.id);
    else {
      if (windowId !== undefined) actions.emptiedByClosing([windowId], [tabId]);
      await closeTabs(tabId);
    }
    // Chrome answers for a window before its tabs are gone, and also while a page still asks.
    for (let waited = 0; ; waited += CLOSED_CHECK_MS) {
      if ((await gone(browser.tabs.get(tabId))) === undefined) return true;
      if (!last) {
        // Its page asks: a "Leave" that comes later closes and keeps it, and is not the user
        // being done with it. Its window is not empty after all.
        state.sync.noteAskedTab(tab.id);
        if (windowId !== undefined) state.movedAway.delete(windowId);
        return false;
      }
      if (waited >= CLOSE_WAIT_MS) return false;
      await new Promise((resolve) => setTimeout(resolve, CLOSED_CHECK_MS));
    }
  }

  const depthOf = (id: NodeId): number => {
    const parent = map().get(id)?.parentId;
    return parent ? 1 + depthOf(parent) : 0;
  };

  /**
   * Removes the tabs that came (`added`), as far as each still has the address of its older one.
   * `before`: the step they came with, which this goes on with, so that one undo takes back
   * both. Tabs below one that goes move below its older one. `sameWindow`: only while both are
   * in one window, as after a move or copy; one of them can have gone elsewhere since.
   */
  async function keepOlder(
    twice: readonly Twice[],
    {
      agreed = {},
      before = {},
      sameWindow = false,
    }: { agreed?: MoveAgreed; before?: StepBefore; sameWindow?: boolean } = {},
  ): Promise<OlderKept> {
    const { tree } = state.sync;
    const names = actions.namingBut(
      twice.map((pair) => pair.added),
      t.background.keptOlder,
      t.background.keptOlderPlain,
    );
    const removed: NodeId[] = [];
    const reopen = new Set(before.reopen ?? []);
    const moveBack = new Set(before.moveBack ?? []);
    let [notes, asked, changed] = [0, 0, 0];
    // From the inside out, so that one below another finds its own older one first.
    for (const pair of [...twice].sort((a, b) => depthOf(b.added) - depthOf(a.added))) {
      const [added, older] = [tabOf(pair.added), tabOf(pair.older)];
      const apart =
        sameWindow && windowOf(map(), pair.added)?.id !== windowOf(map(), pair.older)?.id;
      if (!added || !older || added.id === older.id || apart || !sameTab(added, older)) {
        changed++;
        continue;
      }
      const marks = marksForOlder(added, older);
      if (marks === 'both-notes') {
        notes++;
        continue;
      }
      const was = before.previous?.has(added.id) ? before.previous.get(added.id) : added;
      const wasOpen =
        was?.type === 'tab' && was.chromeTabId !== null && !before.close?.includes(added.id);
      if (added.chromeTabId !== null && !(await closed(added, older))) {
        asked++;
        continue;
      }
      if (Object.keys(marks).length > 0) tree.update<TabNode>(older.id, marks);
      giveMarkBack(added.id, before);
      for (const child of [...tree.require(added.id).children]) {
        if (!canMove(map(), child, older.id, 'inside')) continue;
        const { step } = await actions.moveEntry(child, older.id, 'inside', agreed);
        for (const id of step?.reopen ?? []) reopen.add(id);
        for (const id of step?.moveBack ?? []) moveBack.add(id);
      }
      state.sync.deleteNode(added.id);
      removed.push(added.id);
      if (wasOpen) reopen.add(added.id);
    }
    // Counts only: nothing of the tabs.
    log('keep-older', { of: twice.length, removed: removed.length, notes, asked, changed });
    const texts = t.alreadyThere;
    const said =
      notes > 0
        ? texts.bothNotes(notes)
        : asked > 0
          ? texts.bothAsked
          : changed > 0
            ? texts.bothChanged
            : texts.olderKept(twice.length);
    const all = removed.length === twice.length;
    if (removed.length === 0) return { said, all };
    // A window the step opened that closed again with the tab stays out: redo would open it,
    // with all its tabs.
    const close = (before.close ?? []).filter((id) => {
      const node = map().get(id);
      const closedAgain = node?.type === 'window' && node.chromeWindowId === null;
      return !closedAgain && !removed.includes(id);
    });
    const back = [...moveBack].filter((id) => !removed.includes(id));
    return {
      said,
      all,
      step: {
        ...names(twice.map((pair) => pair.added).filter((id) => !removed.includes(id))),
        ...(close.length > 0 ? { close } : {}),
        ...(reopen.size > 0 ? { reopen: [...reopen] } : {}),
        ...(back.length > 0 ? { moveBack: back } : {}),
        ...(before.front ? { front: before.front } : {}),
        ...(before.joins ? { joins: before.joins } : {}),
      },
    };
  }

  /**
   * The reading mark a tab that goes took from another of its window as it came in goes back
   * there, instead of on to the next.
   */
  function giveMarkBack(id: NodeId, before: StepBefore): void {
    const window = windowOf(map(), id);
    if (!window || !tabOf(id)?.readingMark) return;
    const had = [...(before.previous ?? [])].find(
      ([other, node]) =>
        other !== id &&
        node?.type === 'tab' &&
        node.readingMark &&
        windowOf(map(), other)?.id === window.id,
    );
    if (had) state.sync.setReadingMarks(markOnly(map(), window.id, had[0]));
  }

  return { sayTwice, askTwice, keepOlder };
}

export type OlderOne = ReturnType<typeof createOlderOne>;
