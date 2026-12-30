/**
 * What the tree views ask of the background (out of the tracker): a table from each
 * message's type to its handler. A handler that returns an `Undoable` makes a step that undo
 * can take back. Requests that would open many tabs at once are asked about first.
 */
import { notice, type Undoable } from './commit';
import {
  isNamedStep,
  labelListsOf,
  namedLabel,
  type NamedStep,
  type NamedText,
} from '../undo-label';
import { areaMeant } from '../undo-history';
import { bringsTabsIn, cameTwice, meantTwice, windowsOfTabs } from '../tree/already-there';
import { nextTab } from '../tree/next-tab';
import { markOnSwitchOn } from '../tree/reading-mark';
import { clearQueueChanges, queueChanges, queueWindowOf, type QueueMove } from '../tree/queue';
import { droppedTabsToOpen } from '../tree/dropped-links';
import { cleanItems } from '../tree/markdown';
import { browser, type Browser } from 'wxt/browser';
import { isConfirmable, type FromViewMessage } from '../messages';
import { intlLocale, t } from '../i18n';
import { type DiagnosticsFile } from '../diagnostics';
import { isNodeId } from '../guards';
import { holdsJust } from '../tree/cleanup';
import { duplicateRequestOf, duplicatesStillGoing } from '../tree/duplicates';
import { tabsToUnload } from '../tree/discard';
import { canMove, windowOf } from '../tree/rules';
import { targetMoves } from '../tree/link-targets';
import { openedAlong, windowMovedInto, type MoveInto } from '../tree/opened-along';
import { listAt, listOf } from '../tree/lists';
import { looseIntoList, movesIntoList, neverStored, windowFits } from '../tree/private-list';
import {
  isListId,
  MAIN_LIST,
  type ListId,
  type NodeId,
  ROOT_ID,
  type SeparatorNode,
  type TabNode,
  type WindowNode,
} from '../tree/types';
import type { BrowserWindow } from '../tree/sync';
import { canOpenAtStart } from '../tree/start-windows';
import { KEEP_ORDER, canSortWindows, isSortWindowsBy, sortedTopLevel } from '../tree/sort-windows';
import { nextOnCloseKnownSetting } from '../settings';
import { canOpenWithWindow } from '../tree/start-tabs';
import { closeTabs, tellView } from './browser-io';
import type { createBrowserActions } from './browser-actions';
import type { Deletion } from './browser-actions/next-plan';
import type { StepNames } from './browser-actions/tabs';
import { acrossUndo, type AcrossUndo } from './browser-actions/move';
import type { Background } from './context';
import type { createPrivateWindowsController } from './private-windows-controller';
import type { LinkAnswer, LinkMenu } from './link-menu';
import { createOlderOne } from './older-one';
import { TITLES_ASK, type TitleRun } from './title-run';

type ViewHandler<M extends FromViewMessage> = (
  message: M,
  port: Browser.runtime.Port,
) => Promise<Undoable | void> | Undoable | void;

/** One handler for each type of message. */
type ViewHandlers = {
  [K in FromViewMessage['type']]: ViewHandler<Extract<FromViewMessage, { type: K }>>;
};

export interface ViewMessageDeps {
  actions: ReturnType<typeof createBrowserActions>;
  privateWindows: ReturnType<typeof createPrivateWindowsController>;
  /** The diagnostic log with the tree as it is now. */
  diagnosticsFile: () => DiagnosticsFile;
  /** "Add link to" in the browser's menu with its small window, and the popup's current tab. */
  links: Pick<
    LinkMenu,
    'view' | 'answer' | 'cancel' | 'moveTo' | 'entryOf' | 'tabToTarget' | 'asksFirst' | 'movesWith'
  >;
  /** Getting titles of saved tabs from their pages. */
  titles: Pick<TitleRun, 'start' | 'stop' | 'stopForUndo' | 'count' | 'fillsClosedList'>;
}

/**
 * The private lists a view says the user agreed to leave: only ids, anything else is none.
 * The private windows are one of them here, though no list id from outside (`isListId`).
 */
function agreedLists(leave: unknown): ListId[] {
  if (!Array.isArray(leave)) return [];
  return leave.filter((id: unknown): id is ListId => neverStored(id as ListId) || isListId(id));
}

export function createViewMessages(
  bg: Background,
  { actions, privateWindows, diagnosticsFile, links, titles }: ViewMessageDeps,
) {
  const { state, commit, log, notify, toTreeWindow, toPanel } = bg;
  const {
    openTabBelow,
    reportActiveTab,
    newWindow,
    groupTabs,
    applyGroups,
    updateBrowserGroup,
    leavesPrivate,
    allowUserMove,
    moveAcross,
    intoNewWindow,
    splitTabs,
    moveEntry,
    takeBack,
    naming,
    namingBut,
    activate,
    openNextFirst,
    closeAsked,
    closingTogether,
    saveAndClose,
    goOn,
    settledEntry,
    saveCloseOthers,
    saveCloseQuit,
    saveAndCloseAll,
    openAllTabs,
    restore,
    createWindowAt,
    windowInTime,
    clearAllStep,
    copyFromRemote,
    openFromRemote,
    remoteTabsToOpen,
    addFromBackup,
    linkOpenWindows,
  } = actions;
  const older = createOlderOne(bg, actions);
  const { closePrivate, adoptPrivate, privateWindowsNow, openPrivate, privateTabsOf } =
    privateWindows;
  const privately = (id: ListId) => bg.lists.privately(id);
  /**
   * Whether a new window goes into a list: only one of its kind. The browser may have made a
   * private one all the same: that stays with the private windows, and it is said.
   */
  const fitsList = (window: BrowserWindow, id: ListId) => {
    const fits = windowFits({ opensPrivately: privately }, id, window);
    if (!fits) notify(t.background.newWindowPrivate);
    return fits;
  };
  /** Whether a list is one of this device's lists (the private windows among them). */
  const listKnown = (id: ListId) =>
    id === MAIN_LIST || neverStored(id) || bg.lists.lists.some((list) => list.id === id);
  const backup = (options?: { pinned?: boolean }) => commit.backup(options);
  const showTreeWindow = () => bg.showTreeWindow();
  const readWindow = (windowId: number) => bg.read.window(windowId);
  /** A step named after its menu entry (`label`), with the entries it changed. */
  const withEntries =
    (label: string): NamedText =>
    (name, more) =>
      t.background.withEntries(label, name, more);
  /** A step on entries named after its menu entry, `label` without any. */
  const entriesStep = (ids: readonly NodeId[], label: string) =>
    naming(ids, withEntries(label), label);

  /** What was done to a queue, in the log: not of a private window, nothing of which reaches it. */
  function logQueue(ids: readonly NodeId[], move: QueueMove | 'clear'): void {
    if (ids.some((id) => neverStored(listOf(state.sync.tree.map, id)))) return;
    log('queue', { node: ids[0], count: ids.length, move });
  }

  /** The step of a change of the queue, named as its entry in the menu. */
  function queueLabel(move: QueueMove, count: number): string {
    const text = t.contextMenu;
    switch (move) {
      case 'next':
        return count === 1 ? text.openNext : text.openTheseNext;
      case 'end':
        return text.addToQueue;
      case 'remove':
        return text.leaveQueue;
      default:
        return t.background.queueStep;
    }
  }

  /** The texts of the steps on a selection a view asks to name (`batch`). */
  function namedStepText(step: NamedStep): NamedText {
    const texts: Record<NamedStep, NamedText> = {
      moved: t.background.moved,
      copied: t.background.copiedNamed,
      deleted: t.background.deletedNamed,
      closed: t.background.closedNamed,
      closedOrDeleted: t.background.closedOrDeletedNamed,
      opened: t.background.opened,
      merged: t.background.mergedInto,
      flattened: t.background.flattened,
    };
    return texts[step];
  }

  /**
   * How many tabs a request from a view would open at once. A request that opens tabs is
   * counted here and is one of `CONFIRMABLE` (each kind: `many-tabs.test.ts`).
   */
  function tabsOpenedBy(message: FromViewMessage): number {
    const parts = message.type === 'batch' ? message.messages : [message];
    // Together: several entries moved into one window open its tabs once.
    const along =
      state.moveIntoSaved === 'open-all'
        ? openedAlong(state.sync.tree.map, parts.flatMap(movesInto)).size
        : 0;
    return parts.reduce((count, part) => count + tabsAskedFor(part), along);
  }

  /** What a request moves into a window, as far as it can go there. */
  function movesInto(message: FromViewMessage): MoveInto[] {
    const { map } = state.sync.tree;
    if (message.type === 'move') {
      const { nodeId, targetId, position, alone } = message;
      if (!canMove(map, nodeId, targetId, position, { alone })) return [];
      const windowId = windowMovedInto(map, targetId, position);
      return windowId === undefined ? [] : [{ ids: [nodeId], windowId }];
    }
    if (message.type === 'move-to-target' || (message.type === 'tab-to-target' && !message.copy)) {
      const windowId = windowOf(map, message.targetId)?.id;
      const moving =
        message.type === 'move-to-target'
          ? message.nodeIds
          : (state.sync.nodeOfTab(message.tabId)?.id ?? []);
      const ids = targetMoves(map, [moving].flat(), message.targetId);
      return windowId === undefined ? [] : [{ ids, windowId }];
    }
    if (message.type === 'move-to-list' && !message.copy) {
      const loose = looseIntoList(map, message.nodeIds, message.listId, privately);
      return [{ ids: loose.map((entry) => entry.id) }];
    }
    return [];
  }

  /** The tabs a request opens by itself, besides those that open along with moved ones. */
  function tabsAskedFor(message: FromViewMessage): number {
    if (message.type === 'restore') {
      return state.sync.tabsToOpen(message.nodeId);
    }
    if (message.type === 'open-all-tabs') {
      return state.sync.blockedByLock(message.nodeId)
        ? 0
        : state.sync.tabsToOpen(message.nodeId, { all: true });
    }
    if (message.type === 'open-private') return privateTabsOf(message.nodeIds).length;
    if (message.type === 'remote-open') {
      return remoteTabsToOpen(message.machineId, message.tabs).length;
    }
    return 0;
  }

  /** What a view agreed to, checked again here. */
  function linkAnswerOf(message: Extract<FromViewMessage, { type: 'link-add' }>): LinkAnswer {
    const { already } = message;
    return {
      leave: message.leave === true,
      reopen: message.reopen === true,
      confirmed: message.confirmed === true,
      ...(already === 'anyway' || already === 'older' ? { already } : {}),
    };
  }

  /**
   * Whether a request would open more tabs at once than the setting allows without asking.
   * Then the view asks the user and sends it again, confirmed.
   */
  async function askBeforeOpening(
    message: FromViewMessage,
    port: Browser.runtime.Port,
  ): Promise<boolean> {
    if (!isConfirmable(message)) return false;
    if (message.type === 'get-titles') {
      const count = titles.count(message.nodeIds, { missing: message.missing === true });
      // Asked only where each page leaves an entry in the browser's recently closed tabs.
      if (message.confirmed || count < TITLES_ASK) return false;
      if (!(await titles.fillsClosedList())) return false;
      log('confirm-titles', { count });
      tellView(port, { type: 'confirm-open', count, request: message });
      return true;
    }
    if (state.openWarning === 0) return false;
    let asked: FromViewMessage = message;
    if (message.type === 'link-add') {
      // The popup's tab, whose other questions are answered now; `confirmed` is about those.
      const { token, targetId } = message;
      const tabId = links.movesWith(token, targetId, linkAnswerOf(message));
      if (message.openMany || tabId === undefined) return false;
      asked = { type: 'tab-to-target', token, tabId, targetId };
    } else if (message.confirmed) return false;
    else if (message.type === 'tab-to-target' && (await links.asksFirst(message))) return false;
    const count = tabsOpenedBy(asked);
    if (count <= state.openWarning) return false;
    log('confirm-open', { count });
    tellView(port, { type: 'confirm-open', count, request: message });
    return true;
  }

  /**
   * "Move to the archive": the windows are saved in the archive in one go, then the open ones
   * close, as one step to undo. Said to the view that asked: the rows going is no sign for a
   * screen reader, and what the archive deleted or had no room for is not to be missed.
   */
  async function moveToArchive(
    nodeIds: readonly NodeId[],
    port: Browser.runtime.Port,
  ): Promise<Undoable | void> {
    // A window may be held back: its entry once it is decided.
    const ids: NodeId[] = [];
    for (const id of nodeIds) ids.push(await settledEntry(id));
    const moved = state.sync.moveToArchive(ids);
    const { archived, full, others, dropped } = moved;
    // First the windows: what is said comes last, when nothing can be left half done any more.
    await closeAsked(moved.windowIds);
    if (archived.length + full.length > 0) {
      // Counts only: nothing of the windows.
      log('move-to-archive', {
        windowCount: archived.length,
        open: moved.reopen.length,
        full: full.length,
        others,
        dropped,
      });
      const text = t.background.movedToArchive(archived.length, dropped, full.length, others);
      tellView(port, notice(text, { transient: full.length === 0 }));
    }
    if (archived.length === 0) return;
    return { ...entriesStep(archived, t.contextMenu.moveToArchive), reopen: moved.reopen };
  }

  type DeleteMessage = Extract<FromViewMessage, { type: 'delete' }>;

  /**
   * The deletes of the batch that runs, until the first of them opened the next tabs for all,
   * and those tabs.
   */
  let together: { deletes: DeleteMessage[]; opened: NodeId[] } | undefined;

  /**
   * Runs a batch whose deletes go together: the first of them opens one next tab for each window
   * worked tab by tab, which none of them deletes. Each on its own would open one that the
   * following deletes again.
   */
  async function deletingTogether(
    messages: readonly FromViewMessage[],
    run: () => Promise<Undoable | void>,
  ): Promise<Undoable | void> {
    const all = { deletes: messages.filter((message) => message.type === 'delete'), opened: [] };
    together = all;
    try {
      return withOpened(await run(), all.opened);
    } finally {
      together = undefined;
    }
  }

  /** A step with the next tabs it opened, which undo leaves open. */
  const withOpened = (step: Undoable | void, opened: NodeId[]): Undoable | void =>
    step && opened.length > 0 ? { ...step, opened } : step;

  /** The next tabs for a delete, or for all of its batch, on the tree as it is now. */
  async function nextBeforeDeletes(message: DeleteMessage): Promise<NodeId[]> {
    if (!together) return openNextFirst(deletionsOf(message));
    const { deletes } = together;
    together.deletes = [];
    together.opened.push(...(await openNextFirst(deletes.flatMap(deletionsOf))));
    return [];
  }

  /** What a delete takes away, for the next tab; nothing where none is wanted. */
  function deletionsOf(message: DeleteMessage): Deletion[] {
    if (message.skipNext) return [];
    const just = message.onlyIfJust;
    return just && !holdsJust(state.sync.tree.map, message.nodeId, just)
      ? just.map((id) => ({ id }))
      : [{ id: message.nodeId, withChildren: message.withChildren }];
  }

  /** The entry the popup's "Show in Tab-Bat" is about: its tab, else the entry it names. */
  async function shownEntry(message: {
    tabId?: number;
    nodeId?: NodeId;
  }): Promise<NodeId | undefined> {
    const tab = message.tabId === undefined ? undefined : await links.entryOf(message.tabId);
    return tab?.id ?? message.nodeId;
  }

  const handlers: ViewHandlers = {
    // Answered by its arrival alone, before the queue (see the port's listener).
    ping: () => undefined,
    'panel-window': () => undefined,
    activate: async (message) => activate(message.nodeId),
    'save-close': async (message) => {
      // Its window may be held back: the entry to close once it is decided.
      const nodeId = await settledEntry(message.nodeId);
      const named = naming([nodeId], t.background.closedNamed, t.background.closeStep);
      // A group in the private windows only closes (see saveAndClose): it is never kept.
      if (
        state.sync.tree.get(nodeId)?.type === 'group' &&
        !neverStored(listOf(state.sync.tree.map, nodeId))
      ) {
        const tabIds = state.sync.saveGroup(nodeId);
        await closeTabs(tabIds);
        return { ...named, reopen: [nodeId] };
      }
      await saveAndClose(nodeId);
      return { ...named, reopen: [nodeId] };
    },
    'step-on': async (message) =>
      goOn(await settledEntry(message.nodeId), {
        close: message.close === true,
        ...(isNodeId(message.next) ? { shown: message.next } : {}),
      }),
    'save-close-others': async (message) => saveCloseOthers(message.nodeIds),
    'save-close-all': async () => ({
      label: t.background.allWindowsClosed,
      reopen: await saveAndCloseAll(),
    }),
    'save-close-quit': async () => saveCloseQuit(),
    restore: async (message) =>
      restore(message.nodeId, { unloaded: message.unloaded, together: message.together }),
    'open-all-tabs': async (message) => openAllTabs(message.nodeId, { unloaded: message.unloaded }),
    delete: async (message, port) => {
      // Before anything is gone: the next tab opens first, so that its window stays.
      const opened = await nextBeforeDeletes(message);
      const just = message.onlyIfJust;
      if (just && !holdsJust(state.sync.tree.map, message.nodeId, just)) {
        // Something came into the window since the clean-up looked: only its tabs go.
        let named: Pick<Undoable, 'label' | 'labelLists' | 'labelPrivate'> | undefined;
        const reopen: string[] = [];
        for (const nodeId of just) {
          const part = await handlers.delete({ type: 'delete', nodeId, skipNext: true }, port);
          if (!part) continue;
          named ??= {
            label: part.label,
            ...(part.labelLists ? { labelLists: part.labelLists } : {}),
            ...(part.labelPrivate ? { labelPrivate: part.labelPrivate } : {}),
          };
          reopen.push(...(part.reopen ?? []));
        }
        return named === undefined ? undefined : withOpened({ ...named, reopen }, opened);
      }
      const withChildren = message.withChildren ?? false;
      // Named before it is gone.
      const named = naming(
        [message.nodeId],
        withChildren ? t.background.deletedWithChildren : t.background.deletedNamed,
        t.background.deleteStep,
      );
      // Deleted from the tree first, so that the close events find nothing to change.
      const windowNodeId = windowOf(state.sync.tree.map, message.nodeId)?.id;
      const result = state.sync.deleteNode(message.nodeId, { withChildren });
      if (!result) return;
      await closeAsked(result.windowIds);
      await closeTabs(result.tabIds);
      // A dissolved group lets go of its tabs in the browser, too.
      if (windowNodeId !== undefined) await applyGroups(windowNodeId);
      return withOpened({ ...named, reopen: result.reopen }, opened);
    },
    rename: async (message) => {
      const type = state.sync.tree.get(message.nodeId)?.type;
      state.sync.rename(message.nodeId, message.name);
      await updateBrowserGroup(message.nodeId);
      // By its new name: the one the tree shows now.
      return type === 'note'
        ? naming([message.nodeId], t.background.noteEdited, t.background.editNote)
        : naming([message.nodeId], t.background.renamed, t.background.rename);
    },
    insert: async (message) => {
      const { id, type, text } = message.node;
      const inserted = state.sync.insertNode(
        type === 'note' ? { id, type, text: text ?? '' } : { id, type, text: text || undefined },
        message.parentId,
        message.index,
      );
      if (!inserted) return;
      // A new note is named by its text; an empty one, and a separator, are not.
      if (type === 'note' && text?.trim()) {
        return naming([id], t.background.noteInserted, t.background.insertNote);
      }
      return {
        label: type === 'note' ? t.background.insertNote : t.background.insertSeparator,
      };
    },
    'set-color': async (message) => {
      state.sync.setColor(message.nodeId, message.color);
      await updateBrowserGroup(message.nodeId);
      return entriesStep([message.nodeId], t.background.changeColor);
    },
    'set-collapsed': async (message) => {
      state.sync.setCollapsed(message.nodeId, message.collapsed);
      await updateBrowserGroup(message.nodeId);
      return;
    },
    'keep-tabs': async (message) => {
      if (state.sync.keepTabs(message.nodeIds, Date.now()) === 0) return;
      return entriesStep(message.nodeIds, t.background.keepTabs);
    },
    'remove-duplicates': (message, port) => {
      const request = duplicateRequestOf(message);
      if (!request || request.remove.length === 0) return;
      return commit.afterPinnedBackup(async () => {
        // Looked at now: the backup took its time, and the dialog was open longer.
        const going = duplicatesStillGoing(state.sync.tree.map, request);
        // Gone meanwhile (deleted elsewhere) is not one that stays.
        const there = [...new Set(request.remove)].filter((id) => state.sync.tree.get(id));
        const stayed = there.length - going.length;
        // Counts only: nothing of the pages.
        log('remove-duplicates', { count: going.length, stayed });
        const step = await batch(
          t.dialogs.duplicatesUndo(going.length),
          // Cleaning up reads nothing to its end: no next tab opens for it.
          going.map((nodeId) => ({ type: 'delete' as const, nodeId, skipNext: true })),
          port,
        );
        if (stayed > 0) tellView(port, notice(t.background.duplicatesStayed(stayed)));
        return step;
      });
    },
    'collapse-all': async (message) => {
      const changed = state.sync.collapseAll(message.scope, message.collapsed);
      if (changed.length === 0) return;
      for (const id of changed) await updateBrowserGroup(id);
      return { label: message.collapsed ? t.background.collapseAll : t.background.expandAll };
    },
    'sort-windows': (message, port) => {
      // Not the private windows (no list id), as "Move all windows to ›" is not offered
      // there.
      // Only a real `true` groups the windows; without groups there is no order to keep.
      const favoritesFirst = message.favoritesFirst === true;
      const { by } = message;
      if (!isListId(message.listId)) return;
      if (!isSortWindowsBy(by) && !(by === KEEP_ORDER && favoritesFirst)) return;
      const { sectionId } = message;
      // A section only in the list the view named; anything else as a section names no
      // heading of the tree (`sortedTopLevel`).
      if (sectionId !== undefined && listOf(state.sync.tree.map, sectionId) !== message.listId) {
        return;
      }
      // Decided and done in this one step, on the tree as it is now: one save, one undo step.
      const scope = sectionId === undefined ? { listId: message.listId } : { sectionId };
      // Nothing to put in order (the menu offers it only when there is): without a word.
      if (!canSortWindows(state.sync.tree.map, scope)) return;
      // Only a real `true` turns the order around.
      const reversed = message.reversed === true;
      const way = { by, reversed, favoritesFirst };
      const next = sortedTopLevel(state.sync.tree.map, scope, way, intlLocale());
      // Said to the view that asked, also when nothing moves: the rows moving are no sign for
      // a screen reader, and an order that is already right would look like an entry that
      // does nothing.
      const say = (text: string) => tellView(port, notice(text, { transient: true }));
      if (!next) {
        say(t.background.windowsAlreadySorted);
        return;
      }
      state.sync.tree.reorderChildren(ROOT_ID, next);
      const text = t.background;
      let label: string = text.sortedInGroups;
      if (by !== KEEP_ORDER) {
        label = (reversed ? text.sortedByReversed : text.sortedBy)[by];
        if (favoritesFirst) label = text.sortedFavoritesFirst(label);
      }
      say(`${label}.`);
      return { label };
    },
    'link-open-windows': async () => {
      const saved = state.sync.tree
        .childrenOf(ROOT_ID)
        .flatMap((n) => (n.type === 'window' && n.chromeWindowId === null ? [n.id] : []));
      // The same rule as at a browser start: when in doubt, no link.
      const { linked, unclear } = await linkOpenWindows(saved);
      notify(t.background.windowsLinked(linked, unclear), {
        transient: linked > 0 && unclear === 0,
      });
      if (linked > 0) return { label: t.background.linkOpenWindows };
      return;
    },
    'new-tab-below': async (message) => {
      const node = state.sync.tree.get(message.nodeId);
      if (node?.type !== 'tab' || node.chromeTabId === null) return;
      await openTabBelow(node.chromeTabId);
      return;
    },
    'new-tab': async (message) => {
      const windowNode = state.sync.tree.get(message.windowNodeId);
      if (windowNode?.type !== 'window' || windowNode.chromeWindowId === null) return;
      await browser.tabs.create({ windowId: windowNode.chromeWindowId, active: true });
      await browser.windows.update(windowNode.chromeWindowId, { focused: true });
      return;
    },
    'new-window-after': async (message) => {
      // In a list that opens privately, a private window.
      const incognito = privately(listAt(state.sync.tree.map, message.afterId));
      // ignore: refused: a private window says so below; else nothing opens.
      // Taking long is said as such, not as private windows not allowed.
      let slow = false;
      const late = {
        gaveUp: () => {
          slow = true;
          notify(t.background.newWindowSlow);
        },
        answered: () => undefined,
      };
      const created = await createWindowAt(undefined, incognito ? { incognito } : {}, {
        late,
        // ignore: refused: a private window says so below; else nothing opens.
      }).catch(() => undefined);
      if (incognito && created === undefined && !slow) {
        return notify(t.background.privateNotAllowed);
      }
      if (created?.id === undefined) return;
      const window = await readWindow(created.id);
      if (!window) return;
      // Put the entry in place right away, before the browser's events add it at the end.
      state.sync.syncWindow(window);
      const nodeId = state.sync.tree
        .childrenOf(ROOT_ID)
        .find((n) => n.type === 'window' && n.chromeWindowId === created.id)?.id;
      if (nodeId === undefined) return;
      if (!fitsList(window, listAt(state.sync.tree.map, message.afterId))) return;
      state.sync.move(nodeId, message.afterId, 'after', { alone: true });
      return;
    },
    paste: async (message) => {
      const before = new Set(state.sync.tree.map.keys());
      // Checked again here: the background does not take a view's word for the shape.
      // On a list's head: at the end of that list (a list no longer here goes where new
      // windows go, as anything of a list that is not in the tree).
      const endOf = isListId(message.listId) ? message.listId : undefined;
      const items = cleanItems(message.items);
      const added = state.sync.paste(items, message.rowId, message.position, endOf);
      if (added === 0) return;
      // Links dropped on a window open in the browser open there.
      const opened = message.open
        ? await actions.openAddedTabs(
            droppedTabsToOpen(
              state.sync.tree.map,
              [...state.sync.tree.map.keys()].filter((id) => !before.has(id)),
              state.openWarning,
            ),
          )
        : [];
      // Lines left out of OneTab's list are said with it, and the notice stays until closed.
      const skipped = skippedLines(message.skipped);
      if (skipped > 0) {
        notify(`${t.background.itemsPasted(added)} ${t.dialogs.importSkippedLines(skipped)}`);
      } else notify(t.background.itemsPasted(added), { transient: true });
      // Named by the entries pasted on the top, not a window made around them; with the
      // lists of everything that came in.
      const names = items.map((item) => item.text || item.url || '');
      return {
        label: namedLabel(t.background.pasted, t.background.paste, names),
        ...labelListsOf(
          [...state.sync.tree.map.keys()]
            .filter((id) => !before.has(id))
            .map((id) => listOf(state.sync.tree.map, id)),
        ),
        ...(opened.length > 0 ? { close: opened } : {}),
      };
    },
    'link-ask': (message, port) => {
      tellView(port, links.view(message.token));
    },
    'link-add': async (message, port) =>
      links.answer(message.token, message.targetId, linkAnswerOf(message), port),
    'link-cancel': (message) => {
      links.cancel(message.token);
    },
    'tab-to-target': async (message, port) =>
      links.tabToTarget(
        {
          token: message.token,
          tabId: message.tabId,
          targetId: message.targetId,
          copy: message.copy === true,
        },
        port,
      ),
    'backup-now': async () => {
      // An empty tree is not stored: not "saved".
      if (!(await backup())) return notify(t.background.backupNothing, { transient: true });
      const count = (await state.store.listBackups()).length;
      notify(t.background.backupSaved(count), { transient: true });
      return;
    },
    'reveal-active': async () => {
      await reportActiveTab({ reveal: true });
      return;
    },
    'private-close': async (message) => {
      await closePrivate(message.windowId, message.tabId);
      return;
    },
    'private-adopt': async (message) => {
      // Without windows: all of the private list.
      return adoptPrivate(message.windows.length > 0 ? message.windows : privateWindowsNow());
    },
    'open-private': async (message) => openPrivate(message.nodeIds),
    'private-update': async (message) => {
      const done = state.sync.updateSavedWindow(
        message.nodeId,
        message.window.tabs,
        message.opened ?? [],
      );
      if (!done) return;
      log('private-update', { node: message.nodeId, tabCount: message.window.tabs.length });
      return naming(
        [message.nodeId],
        t.background.privateUpdated,
        t.background.privateUpdatedPlain,
      );
    },
    'sync-now': async () => {
      void state.syncEngine?.now();
      return;
    },
    'remote-copy': async (message) => copyFromRemote(message.machineId, message.nodeIds),
    'remote-open': async (message) =>
      openFromRemote(message.machineId, message.tabs, message.asWindow, message.front),
    'set-next-on-close': async (message) => {
      const node = state.sync.tree.get(message.nodeId);
      if (node?.type !== 'window') return;
      const switchedOn = !node.nextOnClose && message.mode !== null;
      state.sync.tree.update<WindowNode>(message.nodeId, {
        nextOnClose: message.mode ?? undefined,
      });
      // On again in an open window: the reading mark anew, on the tab in front.
      if (switchedOn) {
        state.sync.setReadingMarks(markOnSwitchOn(state.sync.tree.map, message.nodeId));
      }
      // Known now: the hint when locking is not needed any more.
      if (message.mode) void nextOnCloseKnownSetting.setValue(true);
      return entriesStep([message.nodeId], t.background.nextOnCloseStep);
    },
    'set-open-at-start': async (message) => {
      // What may carry the mark is decided on the tree as it is now.
      const ids = message.nodeIds.filter((id) => canOpenAtStart(state.sync.tree.map, id));
      for (const id of ids) {
        state.sync.tree.update<WindowNode | SeparatorNode>(id, {
          openAtStart: message.on || undefined,
        });
      }
      if (ids.length === 0) return;
      return entriesStep(
        ids,
        message.on ? t.contextMenu.openAtStart : t.contextMenu.notOpenAtStart,
      );
    },
    split: async (message) => splitTabs(message.nodeIds),
    unsplit: async (message) => {
      const node = state.sync.tree.get(message.nodeId);
      if (node?.type !== 'tab' || node.splitViewId === undefined || !browser.tabs.unsplit) {
        return;
      }
      // ignore: the split view is gone already.
      await browser.tabs.unsplit(node.splitViewId).catch(() => undefined);
      return;
    },
    unload: async (message) => {
      // Decided on the tree as it is now; a tab the browser replaces to unload it is followed
      // at once (`unloadTab`), the rest by the browser's events.
      const choice = tabsToUnload(state.sync.tree.map, message.nodeIds, {
        others: message.others,
      });
      let unloaded = 0;
      for (const tab of choice.tabs) {
        if (tab.chromeTabId === null) continue;
        try {
          await actions.unloadTab(tab.chromeTabId);
          unloaded++;
        } catch {
          // ignore: closed meanwhile, or refused by the browser: the tab stays as it is, and
          // the notice below counts it.
        }
      }
      // Counts only: nothing of the tabs.
      log('unload', { unloaded, of: choice.tabs.length, active: choice.active });
      if (choice.tabs.length > 0 || choice.audible > 0) {
        notify(t.background.tabsUnloaded(unloaded, choice.tabs.length - unloaded, choice.audible), {
          transient: true,
        });
      }
      return;
    },
    'get-titles': (message) => {
      titles.start(message.nodeIds, { missing: message.missing === true });
    },
    'stop-titles': () => {
      titles.stop();
    },
    'set-muted': async (message) => {
      const node = state.sync.tree.get(message.nodeId);
      if (node?.type !== 'tab' || node.chromeTabId === null) return;
      // ignore: the tab is gone: nothing to mute.
      await browser.tabs.update(node.chromeTabId, { muted: message.muted }).catch(() => undefined);
      return;
    },
    'set-pinned': async (message) => {
      const node = state.sync.tree.get(message.nodeId);
      if (node?.type !== 'tab') return;
      if (node.chromeTabId !== null) {
        // The browser moves it to the pinned ones; the tree follows its events.
        await browser.tabs
          .update(node.chromeTabId, { pinned: message.pinned })
          // ignore: the tab is gone: nothing to pin.
          .catch(() => undefined);
        return;
      }
      state.sync.tree.update<TabNode>(message.nodeId, { pinned: message.pinned });
      return entriesStep(
        [message.nodeId],
        message.pinned ? t.contextMenu.pin : t.contextMenu.unpin,
      );
    },
    'set-start-tab': (message) => {
      // Decided on the tree as it is now: where the mark counts, and only what changes. The
      // reading mark of a tab marked so moves on in the same step (`settleReadingMarks`).
      const ids = message.nodeIds.filter((id) => {
        const node = state.sync.tree.get(id);
        if (node?.type !== 'tab' || Boolean(node.startTab) === message.on) return false;
        return canOpenWithWindow(state.sync.tree.map, id);
      });
      if (ids.length === 0) return;
      for (const id of ids) {
        state.sync.tree.update<TabNode>(id, { startTab: message.on || undefined });
      }
      return entriesStep(
        ids,
        message.on ? t.contextMenu.openWithWindow : t.contextMenu.notOpenWithWindow,
      );
    },
    'open-random-tab': async (message) => {
      // Chance only: the reading mark does not count here.
      const next = nextTab(state.sync.tree.map, message.nodeId, 'random', { ignoreMark: true });
      if (next === undefined) return notify(t.background.nextTabNone, { transient: true });
      await restore(next.id);
      return;
    },
    queue: (message) => {
      // Decided on the tree as it is now: not offered (any more) changes nothing.
      const ids = message.nodeIds.filter((id) => queueWindowOf(state.sync.tree.map, id));
      const changes = queueChanges(state.sync.tree.map, ids, message.move);
      if (changes.length === 0) return;
      state.sync.setReadingMarks(changes);
      logQueue(ids, message.move);
      return entriesStep(ids, queueLabel(message.move, ids.length));
    },
    'clear-queue': (message) => {
      const changes = clearQueueChanges(state.sync.tree.map, message.nodeId);
      if (changes.length === 0) return;
      state.sync.setReadingMarks(changes);
      logQueue([message.nodeId], 'clear');
      return entriesStep([message.nodeId], t.contextMenu.clearQueue);
    },
    'set-locked': async (message) => {
      if (state.sync.setLocked(message.nodeIds, message.locked) === 0) return;
      return entriesStep(message.nodeIds, message.locked ? t.background.lock : t.background.unlock);
    },
    'keep-from-archive': async (message) => {
      if (state.sync.keepFromArchive(message.nodeIds) === 0) return;
      return entriesStep(message.nodeIds, t.background.keepFromArchive);
    },
    'set-keep-in-list': (message) => {
      const changed = state.sync.setKeptInList(message.nodeIds, message.on);
      if (changed.length === 0) return;
      return entriesStep(
        changed,
        message.on ? t.contextMenu.keepFromArchive : t.contextMenu.notKeepInList,
      );
    },
    'move-to-archive': async (message, port) => moveToArchive(message.nodeIds, port),
    'take-from-archive': (message, port) => {
      const taken = state.sync.takeFromArchive(message.nodeIds);
      if (taken.length === 0) return;
      // Counts only: nothing of the windows.
      log('take-from-archive', { windowCount: taken.length });
      // Said to the view that asked: rows going are no sign for a screen reader.
      tellView(
        port,
        notice(t.background.takenFromArchive(taken.length, message.folded), { transient: true }),
      );
      return entriesStep(taken, t.contextMenu.takeFromArchive);
    },
    'set-favorite': async (message) => {
      if (state.sync.setFavorite(message.nodeIds, message.favorite) === 0) return;
      return entriesStep(
        message.nodeIds,
        message.favorite ? t.background.markFavorite : t.background.unmarkFavorite,
      );
    },
    'show-in-tree': async (message) => {
      // Not waited for forever (see `windowInTime`); the reveal waits for the window itself.
      await windowInTime(showTreeWindow());
      const nodeId = await shownEntry(message);
      if (nodeId !== undefined) toTreeWindow({ type: 'reveal', nodeId });
      return;
    },
    'show-in-panel': async (message) => {
      const nodeId = await shownEntry(message);
      if (nodeId !== undefined) toPanel(message.windowId, { type: 'reveal', nodeId });
      return;
    },
    'group-tabs': async (message) => groupTabs(message.nodeIds, message.groupId),
    'get-diagnostics': async (message, port) => {
      tellView(port, { type: 'diagnostics', data: diagnosticsFile() });
      return;
    },
    import: async (message) => {
      // Replacing deletes only once the file is read, opened and sound.
      const imported = await addFromBackup(() => message.data, message.target, message.keys, {
        replace: message.replace === true,
        ...(message.listKeys ? { listKeys: message.listKeys } : {}),
      });
      // Failed: nothing changed (a failed replace was put back), no step to undo.
      if (!imported) return;
      return {
        label: message.replace ? t.background.importReplacing : t.background.importStep,
      };
    },
    'clear-all': async () => clearAllStep(),
    'list-backups': async (message, port) => listBackups(port),
    'restore-backup': async (message) => {
      // Each entry back into its list.
      const imported = await addFromBackup(async () => {
        const data = await state.store.getBackup(message.id);
        if (!data) throw new Error(t.background.backupGone);
        return data;
      }, 'keep');
      if (!imported) return;
      return { label: t.background.addBackup };
    },
    undo: async (message) => {
      titles.stopForUndo();
      return takeBack('undo', {
        area: areaMeant(message.area),
        leave: agreedLists(message.leave),
        through: message.through,
      });
    },
    'clear-history': (message) => {
      log('clear-history');
      commit.forgetSteps(areaMeant(message.area));
    },
    redo: async (message) => {
      titles.stopForUndo();
      return takeBack('redo', {
        area: areaMeant(message.area),
        leave: agreedLists(message.leave),
        through: message.through,
      });
    },
    move: async (message) => {
      const { step } = await moveEntry(message.nodeId, message.targetId, message.position, {
        alone: message.alone,
        reopen: message.reopen,
        leave: message.leave,
      });
      return step;
    },
    // Said to the view that asked: where the entries went is no sign for a screen reader, and
    // their rows are gone from where the user was.
    'move-to-target': async (message, port) =>
      links.moveTo(
        message.nodeIds,
        message.targetId,
        { reopen: message.reopen === true, leave: message.leave === true },
        (text) => tellView(port, notice(text, { transient: true })),
      ),
    'new-window-in-list': async (message) => {
      // A private window goes into the private list by itself.
      if (neverStored(message.listId)) {
        await createWindowAt(undefined, { incognito: true }).catch(() =>
          notify(t.background.privateNotAllowed),
        );
        return;
      }
      const incognito = privately(message.listId);
      const created = await createWindowAt(undefined, incognito ? { incognito } : {}).catch(
        () => void notify(t.background.privateNotAllowed),
      );
      if (created?.id === undefined) return;
      const window = await readWindow(created.id);
      if (!window) return;
      // Put the entry into the list right away, before the browser's events place it.
      state.sync.syncWindow(window);
      const nodeId = state.sync.tree
        .childrenOf(ROOT_ID)
        .find((n) => n.type === 'window' && n.chromeWindowId === created.id)?.id;
      if (nodeId === undefined || !fitsList(window, message.listId)) return;
      state.sync.tree.update(nodeId, { listId: message.listId });
      return;
    },
    'move-to-list': async (message) => {
      if (!message.leave && leavesPrivate(message.nodeIds, message.listId)) return;
      // Named before: the entries as they are in the list they come from.
      const named = message.copy
        ? naming(message.nodeIds, t.background.copiedNamed, t.background.copied)
        : naming(message.nodeIds, t.background.moved, t.background.move);
      if (message.copy) {
        // Copies as saved entries at the end of that list; also out of the private
        // windows into a normal list.
        // Tabs and what else is inside windows go into a new saved window there.
        const loose = looseIntoList(
          state.sync.tree.map,
          message.nodeIds,
          message.listId,
          privately,
        );
        let copied = 0;
        for (const id of message.nodeIds) {
          // Only entries of the top level; the list may be empty, the entry the only one.
          if (state.sync.copyToList(id, message.listId) !== undefined) copied++;
        }
        const ids = loose.map((entry) => entry.id);
        if (ids.length > 0 && state.sync.copyIntoNewWindow(ids, message.listId)) copied++;
        if (copied === 0) return;
        return named;
      }
      // A list gone while the question was open: nothing moves, before anything closes.
      if (!listKnown(message.listId)) {
        notify(t.background.moveTargetGone);
        return;
      }
      // Only what changes between private and normal windows closes and opens again; the
      // rest moves as it is, open windows stay open, and what is in that list already stays.
      // Tabs and what else is inside windows go into one new saved window at its end.
      const moves = movesIntoList(state.sync.tree.map, message.nodeIds, message.listId, privately);
      const loose = looseIntoList(state.sync.tree.map, message.nodeIds, message.listId, privately);
      if ([...moves, ...loose].some((entry) => entry.reopen) && !message.reopen) return;
      allowUserMove(
        [...moves, ...loose].filter((entry) => !entry.reopen).map((entry) => entry.id),
        message.listId,
      );
      // At the end of that list: last on the top level, then grouped in.
      const toEnd = (id: NodeId) => state.sync.moveToListEnd(id, message.listId);
      const across: AcrossUndo[] = [];
      for (const entry of moves) {
        if (entry.reopen) across.push(await moveAcross(entry.id, () => toEnd(entry.id)));
        else toEnd(entry.id);
      }
      if (loose.length > 0) across.push(await intoNewWindow(loose, message.listId));
      // Nothing moved: no step either, `Commit.flush` adds none without changes.
      return { ...named, ...acrossUndo(across) };
    },
    copy: async (message) => {
      const to = listAt(state.sync.tree.map, message.targetId);
      if (!message.leave && leavesPrivate([message.nodeId], to)) return;
      const named = naming([message.nodeId], t.background.copiedNamed, t.background.copied);
      if (!state.sync.copy(message.nodeId, message.targetId, message.position)) return;
      return named;
    },
    batch: async (message, port) => {
      const run = () =>
        deletingTogether(message.messages, () =>
          batch(message.label, message.messages, port, named(message)),
        );
      return message.backupFirst ? commit.afterPinnedBackup(run) : run();
    },
    'new-window': async (message) => newWindow(message.nodeIds),
    'keep-older': async (message, port) => {
      const pairs = message.pairs.filter((pair) => isNodeId(pair?.added) && isNodeId(pair?.older));
      if (pairs.length === 0) return;
      // Part of the step the tabs came with, if nothing came after it.
      const latest = commit.latestMade();
      const before = latest?.joins === message.key ? latest : undefined;
      if (before?.crossing) commit.allowCrossing(before.crossing);
      const kept = await older.keepOlder(pairs, {
        sameWindow: true,
        ...(before ? { before } : {}),
      });
      tellView(port, notice(kept.said, { transient: kept.all }));
      return kept.step;
    },
  };

  /**
   * The label of a batch a view asks to name (`step`), on the tree as it is before it runs:
   * the entries it is `about`, else those its parts act on. Without a step the view's label.
   */
  function named(
    message: Extract<FromViewMessage, { type: 'batch' }>,
  ): ((refused: readonly NodeId[]) => StepNames) | undefined {
    if (!isNamedStep(message.step)) return undefined;
    // A delete of several with their child tabs says so, as the delete of one does.
    const withChildren =
      message.step === 'deleted' &&
      message.messages.length > 0 &&
      message.messages.every((part) => part.type === 'delete' && part.withChildren === true);
    const about = Array.isArray(message.about) ? message.about.filter(isNodeId) : undefined;
    const ids =
      about ??
      message.messages.flatMap((part) =>
        'nodeId' in part && isNodeId(part.nodeId) ? [part.nodeId] : [],
      );
    const text = withChildren ? t.background.deletedWithChildren : namedStepText(message.step);
    return namingBut(ids, text, message.label);
  }

  /**
   * What a view asked for, and after what can bring tabs into a window, whether they were there
   * already: said to that view by what came of it, whatever the way in, once for all of them and
   * after the save, with the step to take back or to go on with.
   */
  async function handleViewMessage(
    message: FromViewMessage,
    port: Browser.runtime.Port,
  ): Promise<Undoable | void> {
    if (!state.sayAlreadyThere || !bringsTabsIn(message)) return handle(message, port);
    const before = windowsOfTabs(state.sync.tree.map);
    const meant = meantTwice(state.sync.tree.map, message);
    const step = await handle(message, port);
    const came = cameTwice(state.sync.tree.map, before, meant);
    if (!came) return step;
    const skipped = message.type === 'paste' ? skippedLines(message.skipped) : 0;
    const said = [
      ...(skipped > 0 ? [t.dialogs.importSkippedLines(skipped)] : []),
      older.sayTwice(came),
    ].join(' ');
    const key = crypto.randomUUID();
    commit.enqueue(() => {
      const latest = commit.latestMade();
      tellView(port, {
        ...notice(said),
        twice: {
          pairs: came.twice,
          key,
          ...(latest?.joins === key ? { stepId: latest.id } : {}),
        },
      });
    });
    return step && { ...step, joins: key };
  }

  /** Lines of OneTab's list a paste left out. */
  const skippedLines = (skipped: unknown): number =>
    typeof skipped === 'number' && skipped > 0 ? Math.floor(skipped) : 0;

  async function handle(
    message: FromViewMessage,
    port: Browser.runtime.Port,
  ): Promise<Undoable | void> {
    const handler = handlers[message.type] as ViewHandler<FromViewMessage>;
    return handler(message, port);
  }

  /**
   * Runs the messages of a batch one after another. The batch is one undo step if each
   * part could be undone on its own; tabs to reopen or close again add up.
   */
  async function batch(
    label: string,
    messages: FromViewMessage[],
    port: Browser.runtime.Port,
    names?: (refused: readonly NodeId[]) => StepNames,
  ): Promise<Undoable | void> {
    // Undo and redo are steps of their own (several of them save each one as it goes), never
    // part of another.
    const parts = messages.filter(
      (message) => message.type !== 'batch' && message.type !== 'undo' && message.type !== 'redo',
    );
    const steps: (Undoable | void)[] = [];
    await closingTogether(async () => {
      for (const message of parts) steps.push(await handle(message, port));
    });
    // A part that could not be undone keeps the batch from being a step; a delete of an
    // entry that is gone by now (elsewhere, another view) and a refused move do not.
    const blocking = steps.some((step, i) => !step && parts[i]?.type !== 'delete');
    if (blocking || steps.every((step) => !step)) return;
    const done = steps.filter((step): step is Undoable => Boolean(step));
    const moveBack = done.flatMap((step) => step.moveBack ?? []);
    const refused = parts.flatMap((part, i) =>
      steps[i]?.refused && 'nodeId' in part && isNodeId(part.nodeId) ? [part.nodeId] : [],
    );
    return {
      ...(names?.(refused) ?? { label }),
      reopen: done.flatMap((step) => step.reopen ?? []),
      close: done.flatMap((step) => step.close ?? []),
      ...(moveBack.length > 0 ? { moveBack } : {}),
      ...(done.every((step) => step.onlyInOthers) ? { onlyInOthers: true } : {}),
    };
  }

  async function listBackups(port: Browser.runtime.Port): Promise<void> {
    tellView(port, { type: 'backups', backups: await state.store.listBackups() });
  }

  return {
    tabsOpenedBy,
    askBeforeOpening,
    handleViewMessage,
    batch,
    listBackups,
    /** The messages it handles, at run time: the privacy tests check their table by it. */
    messageTypes: Object.keys(handlers) as FromViewMessage['type'][],
  };
}
