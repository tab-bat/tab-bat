/** Undo and redo of a step, with the browser brought in line afterwards. */
import { browser } from 'wxt/browser';
import { PRIVATE_MARK } from '../../diagnostics';
import { t } from '../../i18n';
import { listOf } from '../../tree/lists';
import { openBefore } from '../../tree/open-window';
import { tabsInOrder } from '../../tree/next-tab';
import { neverStored } from '../../tree/private-list';
import { windowOf } from '../../tree/rules';
import { CLOSE_GONE_MS } from '../../tree/still-open';
import type { BrowserWindow } from '../../tree/sync';
import { ROOT_ID, type ListId, type NodeId } from '../../tree/types';
import type { Undoable, UndoStep } from '../commit';
import { closeTabs, gone, ignoreGone } from '../browser-io';
import type { Background } from '../context';
import { heldToBring, leaveBehind, openedAcross } from '../private-steps';
import type { ClosingActions } from './closing';
import type { GroupActions } from './groups';
import type { MoveActions } from './move';
import type { OpeningActions } from './opening';
import type { TabActions } from './tabs';

/** Whether a tab was pinned before a step and not after it. */
function lostPin(step: UndoStep, id: NodeId): boolean {
  const before = step.previous.get(id);
  const after = step.nodesAfter.get(id);
  return before?.type === 'tab' && before.pinned && after?.type === 'tab' && !after.pinned;
}

export function createUndoActions(
  bg: Background,
  {
    closingTogether,
    saveAndClose,
    applyGroups,
    restore,
    moveBack,
    keepBrowserOpen,
  }: Pick<TabActions, 'closingTogether'> &
    Pick<ClosingActions, 'saveAndClose'> &
    Pick<GroupActions, 'applyGroups'> &
    Pick<OpeningActions, 'restore'> &
    Pick<MoveActions, 'moveBack' | 'keepBrowserOpen'>,
) {
  const { state, commit, log, notify, broadcast } = bg;

  /**
   * Takes back the latest step of a list: undo takes back a step, redo takes back an undo.
   * Tabs and windows the step closed come back in their old place and are opened again.
   * The result goes onto the other list, with what to reopen and close swapped. A step that
   * moved entries between private and normal windows (`moveAcross`) names what it reopened
   * to close (saved where it is first) and what was open before to open again: they go back
   * into their list and open in their old kind of window. Open tabs a step moved between open
   * windows or within one (`moveBack`) go back as they are, open; only those the browser does
   * not let go to another window are closed (saved) and opened again.
   */
  async function takeOne(
    kind: 'undo' | 'redo',
    leave: readonly ListId[],
  ): Promise<Undoable | 'refused' | undefined> {
    // Off the list only once taken back in the tree: a step that fails before stays.
    const step = commit.latest(kind);
    if (!step) return undefined;
    // Out of a private list only with the user's yes, as any move (decision 0002), and only
    // out of the lists the question named. The view asked on what it was told last (another
    // step may be the latest by now, or a list private since): it is told again what the
    // step would leave now, and asks again.
    const leaves = commit.leavesOf(kind);
    if (leaves.some((listId) => !leave.includes(listId))) {
      broadcast(commit.undoState());
      return 'refused';
    }
    // Before anything closes below: a move between private and normal windows names the same
    // entries to close and to open, and what closes now is not to come back.
    await stillOpenFor(step);
    // Close what the step opened first; otherwise the tabs would be found again as new ones.
    // Between private and normal windows the entries then open in another window: until it is
    // there, the browser must not be left without one.
    const across = openedAcross(step, state.sync.tree.map);
    const close = [...(step.close ?? []), ...across];
    if (step.crossing) await keepBrowserOpen(openOf(close));
    const movesOn = step.crossing !== undefined;
    // The last open tabs of a window that others open in again below close after those, so that
    // the window stays, and with it the browser.
    const later = movesOn ? [] : closesLast(close, step);
    const laterTabs = openOf(later).tabIds;
    await closingTogether(async () => {
      for (const nodeId of close) {
        if (later.includes(nodeId)) state.sync.saveTab(nodeId);
        else await saveAndClose(nodeId, { movesOn });
      }
    });
    // Without the label, which names tabs and windows. The entries of private windows by the
    // list the step remembers: one deleted then is not in the tree to tell when logging.
    const shown = (id: NodeId) =>
      neverStored(step.lists.get(id) ?? listOf(state.sync.tree.map, id)) ? PRIVATE_MARK : id;
    log(kind, {
      nodes: [...step.previous.keys()].map(shown),
      reopenNodes: (step.reopen ?? []).map(shown),
      closeNodes: close.map(shown),
      moveBackNodes: (step.moveBack ?? []).map(shown),
    });
    // A step that crossed between private and normal with leave may cross back, and one the
    // user agreed to take out of a private list (the question and this mark decided by
    // `leavesOf` alike); no other.
    if (step.crossing) commit.allowCrossing('undo-of-crossing');
    else if (leaves.length > 0) commit.allowCrossing('confirmed-undo');
    // What came below them since stays in the list it is in now.
    leaveBehind(state.sync.tree, step, { id: () => crypto.randomUUID(), now: Date.now() });
    // What went into the private windows with the entries it moved, and is gone or elsewhere.
    const lost = heldToBring(step, state.sync.tree.map);
    const previous = new Map([
      ...lost.map(([id, { node }]) => [id, node] as const),
      ...step.previous,
    ]);
    const lists = new Map([...lost.map(([id, { list }]) => [id, list] as const), ...step.lists]);
    state.sync.undo(previous, lists, {
      lists: step.listsAfter,
      nodes: step.nodesAfter,
      goesBack: new Set(step.moveBack),
      closed: new Set(close.filter((id) => !step.reopen?.includes(id))),
    });
    // The copies of a restored list went with it, or are back.
    for (const listId of step.restored ?? []) commit.holdCopies(listId, kind === 'redo');
    // Taken back in the tree: off the list now, also if the browser part fails below.
    commit.taken(kind, step);
    // Moved back open, where the tree has them now, before the tree follows the browser.
    const notBefore = new Set([...step.previous].flatMap(([id, n]) => (n === null ? [id] : [])));
    const pinned = new Set((step.moveBack ?? []).filter((id) => lostPin(step, id)));
    const refused = step.moveBack ? await moveBack(step.moveBack, { notBefore, pinned }) : [];
    for (const nodeId of refused) await saveAndClose(nodeId);
    // Groups as they were: the browser follows the tree before the tree follows the browser.
    for (const node of state.sync.tree.childrenOf(ROOT_ID)) {
      if (node.type === 'window' && node.chromeWindowId !== null) await applyGroups(node.id);
    }
    // Bring order and links in line with the browser again after the restore.
    const windows = withoutTabs(await bg.read.allWindows(), laterTabs);
    dropClosed(windows, new Set([...(step.reopen ?? []), ...refused]));
    state.sync.reconcile(windows, { linkedHere: true });
    // Back in the archive, but its entries stay in the window they were opened in since; or
    // made there by a close that this undo finished.
    const { previous: changed } = state.sync.tree.pendingChanges();
    state.sync.dropEmptiedArchived(new Map([...changed, ...step.previous]));
    // As they were before: a one-by-one window opens with the tabs open then, not as a click
    // opens it.
    // Redo opens what the step had open, not the other saved tabs of a window it opened.
    const asItWas = { ...openBefore(step.previous.values()), exact: kind === 'redo' };
    for (const nodeId of [...(step.reopen ?? []), ...refused]) {
      await restore(nodeId, { asItWas });
    }
    await closeTabs(laterTabs);
    const inFront = step.front ?? (kind === 'undo' ? step.back : undefined);
    const front = inFront === undefined ? undefined : state.sync.tree.get(inFront);
    if (front?.type === 'tab' && front.chromeTabId !== null) {
      await ignoreGone(browser.tabs.update(front.chromeTabId, { active: true }));
    }
    return {
      label: step.label,
      // The names stay with the step taken back: so does the rule for the session's memory.
      ...(step.labelLists ? { labelLists: step.labelLists } : {}),
      ...(step.labelPrivate ? { labelPrivate: step.labelPrivate } : {}),
      reopen: across.length > 0 ? close : step.close,
      close: step.reopen,
      ...(step.moveBack ? { moveBack: step.moveBack } : {}),
      ...(step.front ? { front: step.front } : {}),
      ...(step.back ? { back: step.back } : {}),
      kind,
    };
  }

  /**
   * What the step closed and is to open again may still be open, as a page asks before it is
   * left: then its window or tab is in the tree again at once, instead of a second one opening.
   * One that is only slow to close gets the time to go first (`CLOSE_GONE_MS`).
   */
  async function stillOpenFor({ reopen = [], lists }: UndoStep): Promise<void> {
    /** The list the entry is in once the step is taken back. */
    const listThen = (id: NodeId) => lists.get(id) ?? listOf(state.sync.tree.map, id);
    for (const { nodeId, windowId, at } of state.sync.closingFor(reopen)) {
      let window = await bg.read.window(windowId);
      while (window && Date.now() - at < CLOSE_GONE_MS) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        window = await bg.read.window(windowId);
      }
      if (window) state.sync.takeCloseBack(window, listThen(nodeId));
    }
    for (const { nodeId, tabId, at } of state.sync.keptTabsFor(reopen)) {
      let tab = await gone(browser.tabs.get(tabId));
      while (tab && Date.now() - at < CLOSE_GONE_MS) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        tab = await gone(browser.tabs.get(tabId));
      }
      const window = tab && (await bg.read.window(tab.windowId));
      if (window) state.sync.takeCloseBack(window, listThen(nodeId));
    }
  }

  /**
   * Private windows the browser has closed by now, the event still to come (what was taken back
   * took their last tab): gone at once, as the event does it. `reconcile` would leave them as
   * closed windows no event ever takes out. The same for a normal window left without any entry:
   * its close is finished as after the move itself, else an empty closed window would stay. Not
   * one that opens again with an entry of `reopen`.
   */
  function dropClosed(windows: readonly BrowserWindow[], reopen: ReadonlySet<NodeId>): void {
    const open = new Set(windows.map((window) => window.id));
    for (const node of state.sync.tree.childrenOf(ROOT_ID)) {
      if (node.type !== 'window' || node.chromeWindowId === null || open.has(node.chromeWindowId)) {
        continue;
      }
      const inside = [node, ...state.sync.tree.descendantsOf(node.id)];
      if (inside.some(({ id }) => reopen.has(id))) continue;
      if (state.sync.privateWindowClosed(node.chromeWindowId) || inside.length > 1) continue;
      state.sync.windowRemoved(node.chromeWindowId);
      state.sync.finishClosingOf(node.id);
    }
  }

  /**
   * Those of the entries to close that are the last open tabs of a window in which `step` opens
   * others again; not of a private window, whose entries go with their tabs.
   */
  function closesLast(close: readonly NodeId[], step: UndoStep): NodeId[] {
    const opensIn = new Set((step.reopen ?? []).map((id) => windowThen(step, id)));
    return close.filter((id) => {
      const node = state.sync.tree.get(id);
      if (node?.type !== 'tab' || node.chromeTabId === null) return false;
      const window = windowOf(state.sync.tree.map, id);
      if (!window || neverStored(window.listId) || !opensIn.has(window.id)) return false;
      return !tabsInOrder(state.sync.tree.map, window.id).some(
        (tab) => tab.chromeTabId !== null && !close.includes(tab.id),
      );
    });
  }

  /** The window an entry is in (or is) once the step is taken back. */
  function windowThen({ previous }: UndoStep, id: NodeId): NodeId | undefined {
    const at = (one: NodeId) => previous.get(one) ?? state.sync.tree.get(one);
    for (let node = at(id); node; node = node.parentId ? at(node.parentId) : undefined) {
      if (node.type === 'window') return node.id;
    }
    return undefined;
  }

  /** The browser's windows without tabs that are about to close, which are in no entry any more. */
  function withoutTabs(windows: BrowserWindow[], tabIds: readonly number[]): BrowserWindow[] {
    if (tabIds.length === 0) return windows;
    return windows.map((window) => ({
      ...window,
      tabs: window.tabs.filter((tab) => !tabIds.includes(tab.id)),
    }));
  }

  /** The browser's tabs and windows entries are open as. */
  function openOf(ids: readonly NodeId[]): { tabIds: number[]; windowIds: number[] } {
    const nodes = ids.map((id) => state.sync.tree.get(id));
    return {
      tabIds: nodes.flatMap((n) => (n?.type === 'tab' ? (n.chromeTabId ?? []) : [])),
      windowIds: nodes.flatMap((n) => (n?.type === 'window' ? (n.chromeWindowId ?? []) : [])),
    };
  }

  /**
   * Takes back the latest step of a list (see `takeOne`), or every step from the latest to the
   * one with the id `through`, one after another (the history). The view names the step it
   * means, not how many: steps about a private window can go from the middle before its message
   * is handled. If that step is gone, nothing is taken back, and the notice says so. Each is saved as a step of its own, so that it can be redone (or
   * undone) on its own again, with one notice for all. Each step asks as it would alone: one
   * that would take entries out of a private list not in `leave` stops there, and the notice
   * says so.
   */
  async function takeBack(
    kind: 'undo' | 'redo',
    { leave = [], through }: { leave?: readonly ListId[]; through?: string } = {},
  ): Promise<Undoable | void> {
    // The steps chosen: one of them can close a private window, and the steps about it go with it.
    const chosen = through === undefined ? undefined : commit.through(kind, through);
    if (through !== undefined && !chosen) {
      broadcast(commit.undoState());
      notify(t.background.stepGone(kind), { outcome: 'failed' });
      return;
    }
    if (!chosen || chosen.size === 1) {
      const taken = await takeOne(kind, leave);
      if (taken === undefined || taken === 'refused') return;
      say(kind, [taken.label], false);
      return taken;
    }
    const labels: string[] = [];
    let refused = false;
    try {
      for (;;) {
        const next = commit.latest(kind);
        if (!next || !chosen.has(next)) break;
        const taken = await takeOne(kind, leave);
        if (taken === undefined) break;
        if (taken === 'refused') {
          refused = true;
          break;
        }
        labels.push(taken.label);
        // Saved as its own step before the next is taken back.
        await commit.flush(taken);
      }
    } finally {
      // Also when one fails on the way: what was taken back is said.
      if (labels.length > 0) say(kind, labels, refused);
    }
  }

  /** One notice for what was taken back; `refused`: a step was left as it is, asked alone. */
  function say(kind: 'undo' | 'redo', labels: readonly string[], refused: boolean): void {
    const text =
      labels.length === 1
        ? kind === 'undo'
          ? t.background.undone(labels[0]!)
          : t.background.redone(labels[0]!)
        : kind === 'undo'
          ? t.background.undoneSteps(labels.length)
          : t.background.redoneSteps(labels.length);
    notify(refused ? `${text} ${t.background.stoppedAtPrivate(kind)}` : text, {
      transient: !refused,
    });
  }

  return { takeBack };
}
