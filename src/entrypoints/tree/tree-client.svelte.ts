import type { WindowLabelMode } from '@/lib/tree/labels';
import type { RemoteTree } from '@/lib/background/sync-engine';
import { inSidePanel, openSidePanel } from '@/lib/side-panel';
import { browserFeatures } from '@/lib/platform';
import { edgeTarget, flattenMoves } from '@/lib/tree/arrange';
import { clearOfBottom, scrollDelta, WINDOW_HEAD_HEIGHT } from '@/lib/tree/scroll-position';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { withChanges } from './node-map';
import { browser, type Browser } from 'wxt/browser';
import { downloadJson } from '@/lib/download';
import { diagnosticsFileName } from '@/lib/diagnostics';
import { iconFromSite } from '@/lib/favicon';
import { t } from '@/lib/i18n';
import type { AlreadyQuestion } from './link-ask';
import {
  TREE_VIEW_PORT,
  type CameTwiceNotice,
  type ConfirmableMessage,
  type FromViewMessage,
  answeredWithDone,
  type SentByView,
  type ToViewMessage,
  type LinkWaiting,
} from '@/lib/messages';
import { labsOf, type Labs } from '@/lib/labs';
import {
  clickModeSetting,
  labsSetting,
  linkMenuRecentSetting,
  linkTargetsUsedSetting,
  windowLabelSetting,
  partialWindowSetting,
  startWindowHintShownSetting,
  openLoadSetting,
  type ClickMode,
  type OpenLoadMode,
  type PartialWindowMode,
} from '@/lib/settings';
import type { BackupInfo } from '@/lib/storage/db';
import type { FilterResult } from '@/lib/tree/filter';
import type { StateFilter } from '@/lib/tree/state-filter';
import { snapshotChanges } from '@/lib/tree/snapshot';
import { parseMarkdown, toMarkdown } from '@/lib/tree/markdown';
import { isOneTabText, oneTabItems } from '@/lib/import/onetab';
import { importOptions } from '@/lib/tree-window';
import { decodeShareCode, encodeShareCode, isShareCode, toItems } from '@/lib/tree/share-code';
import { cleanupCandidates, cleanupDue, tabCount } from '@/lib/tree/cleanup';
import {
  cleanupAgeSetting,
  cleanupIntervalSetting,
  cleanupLastPrompt,
  searchModeSetting,
  searchPageTextSetting,
  searchWordsSetting,
  type SearchMode,
} from '@/lib/settings';
import { tick } from 'svelte';
import {
  foldedAway,
  jumpTarget,
  panelStart,
  revealPlan,
  nextOpenWindow,
  openWindows,
  windowJumpTarget,
  type CollapseScope,
  type WindowJump,
} from '@/lib/tree/navigation';
import { tabsOf } from '@/lib/tree/labels';
import { placeBelow, windowOf, type DropPosition } from '@/lib/tree/rules';
import {
  followWaits,
  nextTabShown,
  nextTabToShow,
  opensNextShown,
  type NextOpening,
} from '@/lib/tree/next-tab';
import { revealTarget } from '@/lib/tree/quick-list';
import { sectionMembers } from '@/lib/tree/sections';
import { isGhost } from '@/lib/tree/ghost';
import {
  closingOutcome,
  closingTitleOf,
  type ClosingOutcome,
  type ClosingTitle,
} from '@/lib/tree/closing';
import { listAt, listOf, topLevelOf, type ListInfo } from '@/lib/tree/lists';
import {
  keptPrivate,
  moveCrossing,
  neverStored,
  opensPrivately,
  privateCopyOf,
  privateListsPasteLeaves,
  type PrivateCopy,
} from '@/lib/tree/private-list';
import {
  collapsedListsSetting,
  sortFavoritesFirstSetting,
  privateMoveNoAskSetting,
  privateLeaveNoAskSetting,
  nextOnCloseKnownSetting,
  listsSetting,
  listStatusSetting,
  settingsWaiting,
  type ListStatus,
} from '@/lib/settings';
import { waitingNotice } from '@/lib/settings-waiting';
import {
  anyPrivateWindow,
  areaInUse,
  areaOfEntries,
  nextUndoPlace,
  UNDO_PLACE_AT_START,
  type UndoPlace,
  type UndoPlaceEvent,
} from '@/lib/undo-area';
import {
  HISTORY_AREAS,
  leavesUpTo,
  NO_HISTORY,
  stepCount,
  type HistoryArea,
  type UndoHistories,
} from '@/lib/undo-history';
import type { NamedStep } from '@/lib/undo-label';
import { openOptions } from '@/lib/options-link';
import {
  closeOrDeleteMessages,
  confirmOpenMessages,
  copyMessages,
  countsAsOpen,
  deleteMessages,
  favoriteMessages,
  lockChange,
  mergeMessages,
  mergeParts,
  moveMessages,
  movingIds,
  openManyMessages,
  openMessages,
  othersClosedKept,
  saveAndCloseMessages,
  savedTabCount,
  worksThrough,
} from '@/lib/tree/tree-actions';
import { canArchive, intoArchive } from '@/lib/tree/archive';
import { archiveDrop } from '@/lib/tree/archive-drop';
import { targetMoves } from '@/lib/tree/link-targets';
import { scrolledSince, type ScrollSpot } from '@/lib/ui/menu-keys';
import { askText } from '@/lib/ui/ask.svelte';
import {
  clearQueueChanges,
  placeOf,
  placeTyped,
  queueChanges,
  queuePlace,
  queueTakes,
  shownQueues,
  type ShownQueue,
} from '@/lib/tree/queue';
import { opensWithWindow } from '@/lib/tree/start-tabs';
import { inArchive, rowAfterLeaving, rowStillShown, visibleOrder } from '@/lib/tree/selection';
import {
  isArchivedWindow,
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type TreeNode,
} from '@/lib/tree/types';
import { TreeSearch, nextHit } from './tree-search.svelte';
import { splitPartners, TreeSelection } from './tree-selection.svelte';
import { followMarks, oneKey, RowIndex } from './row-marks.svelte';
import { DragAids } from './drag-aids.svelte';
import { asked, ViewRequests, whenLate } from './view-requests';

const RECONNECT_DELAY_MS = 500;

/** How long the background may take to send its tree before the view says that it does not. */
const NO_ANSWER_MS = 10_000;

/** How long a notice that only confirms something stays. */
const NOTICE_SECONDS = 4;

/**
 * Chrome stops an idle service worker after 30 seconds, which also cuts the connection to
 * this view. A message every 20 seconds keeps it running while the tree is open.
 */
const HEARTBEAT_INTERVAL_MS = 20_000;

const ARCHIVE_OPEN_KEY = 'tab-bat:archive-open';
const FOLLOW_ACTIVE_KEY = 'tab-bat:follow-active';
/** How long following waits for the new active tab after a window opened again. */
const FOLLOW_RELEASE_MS = 1000;

/** What the user agreed to for a move or copy, as the background wants it said. */
export interface MoveAnswer {
  /** Between private and normal windows: open entries close and open again. */
  reopen: boolean;
  /** Out of a private list into another. */
  leave: boolean;
}

/** A move or copy waiting for the user's yes: one question for all its reasons. */
export interface MoveQuestion {
  /** Into private windows (from normal ones), or out of them. */
  toPrivate: boolean;
  /** Into or out of the private windows, which keep nothing. */
  ephemeral: boolean;
  /** Between private and normal windows: open entries close and open again. */
  reload: boolean;
  /** Saved entries into the private windows, without a reload. */
  keptNowhere: boolean;
  /** The names of the private lists the entries leave. */
  leaving: string[];
  /** Whether they leave the private windows for a list that stores them. */
  leavingPrivateWindows: boolean;
  copy: boolean;
  /** Not a move or copy, but a paste, an undo or a redo that takes entries out. */
  verb?: LeaveVerb;
  /** Asked whatever "do not ask again" says, and without that choice. */
  always?: boolean;
  /** What is asked about, named above the question (a tab from the browser's menu). */
  subject?: string;
  /** What is asked about is in the target's window already: asked in the same question. */
  already?: AlreadyQuestion;
  run: (already?: 'anyway' | 'older') => void;
  /** What a no does, besides nothing. */
  cancel?: () => void;
}

/** What else than a move or copy can take entries out of a private list. */
export type LeaveVerb = 'paste' | 'undo' | 'redo';

/**
 * Who selects a row: the user, the view while it follows the active tab, or the view by itself
 * after an action (the row after a deleted one). Only the first two change what undo means.
 */
export type SelectedBy = 'user' | 'following' | 'itself';

/**
 * The tree view's copy of the tree. It is filled and kept current by the background
 * script and reconnects when the service worker restarts. It also holds the view's own
 * state: selection, keyboard focus, search, drag and drop.
 */
export class TreeClient {
  #nodes: SvelteMap<NodeId, TreeNode> = $state.raw(new SvelteMap());
  /**
   * The tree as the view has it. A patch that changes many entries replaces the map instead
   * of changing it entry by entry (see `withChanges`): read it from here each time, do not
   * keep it.
   */
  get nodes(): SvelteMap<NodeId, TreeNode> {
    return this.#nodes;
  }
  /**
   * What each row reads of the selection, the focus and their like, instead of the values
   * below themselves: a change is told to the rows it concerns, not to every row.
   */
  readonly rows = new RowIndex<NodeId>();

  constructor() {
    followMarks(this.rows, {
      selected: () => this.selection,
      focused: () => (this.showFocus ? oneKey(this.focusId) : []),
      tabStop: () => oneKey(this.tabStopId),
      menuTarget: () => oneKey(this.contextMenu?.nodeId),
      dragged: () => this.dragIds,
      dropTarget: () => oneKey(this.dropTarget?.id),
      currentHit: () => (this.inContext ? oneKey(this.currentHit) : []),
      renaming: () => oneKey(this.renamingId),
    });
  }

  /** True once the first snapshot arrived. Stays true while reconnecting. */
  loaded = $state(false);
  /**
   * The latest notice, until it is dismissed. Notices that only confirm something close by
   * themselves after a few seconds; warnings stay.
   */
  notice = $state<string | undefined>();
  /** A button in the notice, for notices that suggest something to do. */
  noticeAction = $state<{ label: string; run: () => void } | undefined>();
  /** A second button there. */
  noticeMore = $state<{ label: string; run: () => void } | undefined>();
  /** The notice is about this step: it goes once another is the latest. */
  private noticeStep: { id: string; message: string } | undefined;
  /** What closing a notice with its × means, for notices that ask (see `closeNotice`). */
  private noticeClose: { message: string; run: () => void } | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  /** The ping to the background while connected. */
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  /** The next look for a row that is to be shown (`whenShown`). */
  private shownTimer: ReturnType<typeof setTimeout> | undefined;
  /** The automatic backups, once asked for with `list-backups`. */
  backups = $state<BackupInfo[] | undefined>();
  /**
   * The window or separator whose name, or the note whose text, is being edited, and the
   * text typed so far. A note that ends up empty is deleted.
   */
  renamingId = $state<NodeId | undefined>();
  renameDraft = $state('');
  /**
   * The steps undo and redo can take back, the next one first, with the private lists each
   * would take entries out of (asked first): those of the private windows for themselves.
   */
  histories = $state.raw<UndoHistories>({ normal: NO_HISTORY, private: NO_HISTORY });
  /** What the user chose last and did last: which history undo and redo mean (`undo-area.ts`). */
  private undoPlace = $state.raw<UndoPlace>(UNDO_PLACE_AT_START);
  private readonly anyPrivate = $derived(
    stepCount(this.histories.private) > 0 || anyPrivateWindow(this.nodes),
  );
  readonly historyArea: HistoryArea = $derived(areaInUse(this.undoPlace, this.anyPrivate));
  /** For a screen reader: which history undo and redo are for now, once that changed. */
  areaSaid = $state('');
  private areaBefore: HistoryArea = 'normal';
  /**
   * How many changes were under way or waiting when the user chose something else: what these, the
   * oldest, do does not count then.
   */
  private passedOver = 0;
  /**
   * Undo and redo asked for while a change was under way, in their order (`takeBack`): the
   * history each means, the one in use then until a change that counts says another (`acted`),
   * and how many of the changes before it do not count.
   */
  private takingBack: { kind: 'undo' | 'redo'; area: HistoryArea; passedOver: number }[] = [];
  /** What undo would take back next, and redo would do again; undefined if nothing. */
  readonly undoLabel = $derived(this.histories[this.historyArea].undo[0]?.label);
  readonly redoLabel = $derived(this.histories[this.historyArea].redo[0]?.label);
  /**
   * The last copy out of a list kept private (see `PrivateCopy`): in this view's memory only,
   * never stored, sent or logged. A paste of the same text out of that list asks first.
   */
  private privateCopy: PrivateCopy | undefined;
  /** Settings that the view depends on, kept current while the view is open. */
  clickMode = $state<ClickMode>(clickModeSetting.fallback);
  /** How unnamed windows are labelled. */
  windowLabel = $state<WindowLabelMode>(windowLabelSetting.fallback);
  /** Each experiment's value in Labs; every one off until the choices are read. */
  labs = $state<Labs>(labsOf(undefined));
  /** Whether the choices in Labs were read: the tree waits for them, so it is drawn once. */
  labsReady = $state(false);
  /** The lists, how they are loaded here, and which heads are collapsed here. */
  lists = $state<ListInfo[]>(listsSetting.fallback);
  listStatus = $state<Record<string, ListStatus>>({});
  collapsedLists = $state<ListId[]>([]);
  readonly activeLists = $derived(
    this.lists.filter((list) => (this.listStatus[list.id] ?? 'active') === 'active'),
  );
  /** Whether private windows are open: their list is in the tree then. */
  readonly hasPrivate = $derived(
    (this.nodes.get(ROOT_ID)?.children ?? []).some((id) => neverStored(this.nodes.get(id)?.listId)),
  );
  /** The lists shown in the tree: the active ones, and the private windows if any are open. */
  readonly shownLists = $derived([
    ...this.activeLists,
    ...(this.hasPrivate ? [{ id: PRIVATE_LIST, name: '' }] : []),
  ]);
  /** Heads only when more than one list is in the tree. */
  readonly showListHeads = $derived(this.shownLists.length > 1);
  listLabel(list: ListInfo): string {
    if (list.id === PRIVATE_LIST) return t.tree.privateList;
    return list.name || t.tree.mainList;
  }
  toggleList(listId: ListId): void {
    const collapsed = this.collapsedLists.includes(listId)
      ? this.collapsedLists.filter((id) => id !== listId)
      : [...this.collapsedLists, listId];
    this.collapsedLists = collapsed;
    void collapsedListsSetting.setValue(collapsed);
  }
  /** Entries dropped on a list's head go to the end of that list. */
  moveToList(nodeIds: NodeId[], listId: ListId, copy = false): void {
    if (nodeIds.length === 0) return;
    this.acrossOrNot(
      nodeIds,
      listId,
      ({ reopen, leave }) =>
        this.send({
          type: 'move-to-list',
          nodeIds,
          listId,
          ...(copy ? { copy } : {}),
          ...(reopen ? { reopen } : {}),
          ...(leave ? { leave } : {}),
        }),
      { copy },
    );
  }
  partialWindow = $state<PartialWindowMode>(partialWindowSetting.fallback);
  /** How saved windows open by default: the menu offers the other way. */
  openLoad = $state<OpenLoadMode>(openLoadSetting.fallback);
  /**
   * The targets used last as stored (read through `usedTargetsOf`), and how many "Move ›"
   * shows: those of the browser's menu and the popup, one history for all.
   */
  usedTargets = $state<unknown>([]);
  recentTargets = $state<number>(linkMenuRecentSetting.fallback);
  /** The entries "Find a target …" of "Move ›" picks a target for, in the quick list. */
  movePicking = $state<NodeId[] | undefined>();
  /** Whether "Sort windows ›" puts the favorites first, then the named windows. */
  sortFavoritesFirst = $state(sortFavoritesFirstSetting.fallback);
  /** The windows whose duplicate tabs are asked for, until the clean-up takes them. */
  duplicatesAsked = $state.raw<readonly NodeId[] | undefined>();

  // --- Search (the state and its rules are in `TreeSearch`) --------------------------------

  private readonly search: TreeSearch = new TreeSearch(this);
  /** The search query, and the nodes it leaves visible (undefined while not searching). */
  get query(): string {
    return this.search.query;
  }
  /** Search in one's own words and in page texts, as switched on. */
  get searchWords(): boolean {
    return this.search.words;
  }
  set searchWords(on: boolean) {
    this.search.words = on;
  }
  get searchPageText(): boolean {
    return this.search.pageText;
  }
  set searchPageText(on: boolean) {
    this.search.pageText = on;
  }
  get filter(): FilterResult | undefined {
    return this.search.filter;
  }
  /** How the search shows its matches (see the setting). */
  get searchMode(): SearchMode {
    return this.search.mode;
  }
  set searchMode(mode: SearchMode) {
    this.search.mode = mode;
  }
  /** Whether a search is on and shows its matches in the whole list. */
  get inContext(): boolean {
    return this.search.inContext;
  }
  /** The match Next and Previous went to last. */
  get currentHit(): NodeId | undefined {
    return this.search.currentHit;
  }
  set currentHit(id: NodeId | undefined) {
    this.search.currentHit = id;
  }
  /**
   * What the search field shows. The search itself (`query`) follows shortly after typing
   * stops, so that a large tree is not filtered and drawn again for every letter.
   */
  get searchText(): string {
    return this.search.text;
  }
  /** The matches in list order, for Next and Previous. */
  get hitOrder(): NodeId[] {
    return this.search.hitOrder;
  }
  /** Matches in read-only lists and other computers, after the own ones. */
  get remoteHitOrder(): NodeId[] {
    return this.search.remoteHitOrder;
  }
  /** All matches, as Next and Previous go through them. */
  get allHits(): NodeId[] {
    return this.search.allHits;
  }

  setSearch(text: string, { now = false } = {}): void {
    this.search.type(text, now, (query) => this.keepingPlace(() => this.search.setQuery(query)));
  }

  /** The state filter next to the search: only open, saved or favorite entries, or all. */
  get stateFilter(): StateFilter {
    return this.search.state;
  }

  setStateFilter(state: StateFilter): void {
    this.keepingPlace(() => {
      this.search.state = state;
      this.search.currentHit = undefined;
    });
  }

  /** Clears the search and the state filter together (Esc in the search, its ✕). */
  clearSearch(): void {
    this.keepingPlace(() => {
      this.search.state = 'all';
      this.search.type('', true, (query) => this.search.setQuery(query));
    });
  }

  /**
   * Changes the search or the state filter. Ending the filtering keeps the place: the chosen
   * entry stays in view (with whatever hid it opened), or else the row that was at the top
   * of the list stays there.
   */
  private keepingPlace(change: () => void): void {
    // Only an entry the search showed: an old selection somewhere else does not count.
    const shown = (id: NodeId | undefined) =>
      id !== undefined && this.filter !== undefined && !this.searchHides(id) ? id : undefined;
    const before = this.filter !== undefined;
    const chosen = before ? (shown(this.focusId) ?? shown([...this.selection].at(-1))) : undefined;
    change();
    const clearing = before && this.filter === undefined;
    // The rows are drawn anew only after this step, so the top row is still the old one.
    const anchor = clearing && chosen === undefined ? topVisibleRow() : undefined;
    if (clearing && chosen !== undefined && this.nodes.has(chosen)) {
      void tick().then(() => this.reveal(chosen, { keepFocus: true, by: 'itself' }));
    } else if (anchor) {
      void tick().then(() => {
        const row = rowElement(anchor.id);
        if (row) window.scrollBy(0, row.getBoundingClientRect().top - anchor.top);
      });
    } else if (this.inContext) {
      // Like the browser's own search: the first match comes into view.
      const first = this.hitOrder[0];
      if (first !== undefined) void tick().then(() => scrollToRow(first));
    }
  }

  /** Switches between a filtering search and one in the whole list. */
  setSearchMode(mode: SearchMode): void {
    this.search.setMode(mode);
  }

  /** Goes to the next or previous match, from the last one or the current row. */
  goToHit(direction: 1 | -1, { keepFocus = false } = {}): void {
    const next = nextHit(this.allHits, this.order, this.currentHit ?? this.focusId, direction);
    if (next === undefined) return;
    this.currentHit = next;
    if (this.remoteHitOrder.includes(next)) {
      // A read-only row: only marked and brought into view.
      void tick().then(() => hitElement(next)?.scrollIntoView({ block: 'center' }));
      return;
    }
    // The search shows its matches already; only select and scroll, nothing is expanded.
    this.select(next);
    if (keepFocus) this.focusId = next;
    else this.focusRow(next, { show: false });
    void tick().then(() => placeRow(next));
  }

  /** Whether the search hides an entry (only when it filters). */
  searchHides(id: NodeId): boolean {
    return this.search.hides(id);
  }

  /** Whether an entry shows its children now: expanded, or opened by the search. */
  expandedNow(node: TreeNode): boolean {
    return this.search.expandedNow(node);
  }

  /**
   * Whether folding and unfolding an entry shows now: without a filter, and under a state
   * filter alone for what it shows folded as it is.
   */
  foldsNow(node: TreeNode): boolean {
    return this.search.folds(node);
  }
  /** Whether the archive is expanded. Remembered per browser profile. */
  archiveOpen = $state(readFlag(ARCHIVE_OPEN_KEY));
  /** The active tab of the browser window used last, and whether the list follows it. */
  activeTabId = $state<NodeId | undefined>();
  followActive = $state(readFlag(FOLLOW_ACTIVE_KEY));
  /** The lists hidden behind their collapsed head, if heads are shown. */
  private readonly hiddenLists: ReadonlySet<ListId> | undefined = $derived(
    // A plain lookup set, made anew with each change: no reactivity needed inside.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    this.showListHeads ? new Set(this.collapsedLists) : undefined,
  );
  /** All rows of the view from top to bottom, as the keyboard and range selection see them. */
  readonly order: NodeId[] = $derived(
    visibleOrder(this.nodes, {
      visible: this.filter?.visible,
      opened: this.filter?.opened,
      archiveOpen: this.archiveOpen,
      inContext: this.inContext,
      hiddenLists: this.hiddenLists,
    }),
  );

  // --- Selection, focus and moving (the state and its rules are in `TreeSelection`) ---------

  private readonly picked: TreeSelection = new TreeSelection(this);
  /** Selected nodes; the anchor is where a range selection (Shift) starts. */
  get selection(): SvelteSet<NodeId> {
    return this.picked.selected;
  }
  get anchorId(): NodeId | undefined {
    return this.picked.anchorId;
  }
  set anchorId(id: NodeId | undefined) {
    this.picked.anchorId = id;
  }
  /** The current row for the keyboard, and whether to show it (only after keyboard use). */
  get focusId(): NodeId | undefined {
    return this.picked.focusId;
  }
  set focusId(id: NodeId | undefined) {
    this.picked.focusId = id;
  }
  get showFocus(): boolean {
    return this.picked.showFocus;
  }
  set showFocus(show: boolean) {
    this.picked.showFocus = show;
  }
  /** The one row Tab reaches, so that the tree can be entered from the toolbar. */
  get tabStopId(): NodeId | undefined {
    return this.picked.tabStopId;
  }
  /** The nodes being dragged, and where they would land if dropped now. */
  get dragIds(): NodeId[] {
    return this.picked.dragIds;
  }
  set dragIds(ids: NodeId[]) {
    this.picked.dragIds = ids;
  }
  /** Whether Shift or Ctrl was held when the drag started: a section heading moves alone. */
  get dragAlone(): boolean {
    return this.picked.dragAlone;
  }
  set dragAlone(alone: boolean) {
    this.picked.dragAlone = alone;
  }
  get dropTarget(): { id: NodeId; position: DropPosition } | undefined {
    return this.picked.dropTarget;
  }
  set dropTarget(target: { id: NodeId; position: DropPosition } | undefined) {
    this.picked.dropTarget = target;
  }
  /** The entries being moved with Ctrl+X, until a click places them. */
  get moveIds(): NodeId[] {
    return this.picked.moveIds;
  }
  /**
   * Whether entries of the tree are being dragged with the mouse (not moved with Ctrl+X,
   * which marks them as dragged too): only then the helps for dragging apply.
   */
  get dragging(): boolean {
    return this.picked.dragIds.length > 0 && this.picked.moveIds.length === 0;
  }
  /** What a drag needs besides the place (its settings, the label, the scrolling), and Labs. */
  readonly drag = new DragAids();
  /** The open context menu, if any. */
  /** The context menu: for a row, or for a list's head (`listId`). */
  contextMenu = $state<
    | {
        nodeId: NodeId;
        listId?: ListId;
        x: number;
        y: number;
        /** Opens with the entries of this "›" (right-click on a place in the queue). */
        choosing?: 'queue';
      }
    | undefined
  >();
  /** The queued tab at whose place the dragged tabs would go into the queue (`queueDragWindow`). */
  queueTarget = $state<NodeId | undefined>();
  /** Whether the quick list is shown over the tree. */
  quickListOpen = $state(false);
  /** A request that would open many tabs at once, waiting for the user's answer. */
  confirmOpen = $state<{ count: number; request: ConfirmableMessage } | undefined>();
  /** A move or copy waiting for the user's yes; see `MoveQuestion`. */
  confirmAcross = $state<MoveQuestion | undefined>();
  /**
   * A link from the browser's menu, or the popup's page or tab: what waits under a token, as the
   * background said last (Tab-Bat's small window, or the question this view asks for it).
   */
  linkWaiting = $state<{ token: string; link?: LinkWaiting; added?: boolean } | undefined>();
  /**
   * The questions from the browser's menu this view asks instead of the small window, in the
   * order they came (`LinkQuestion`); the first is asked. Each with the connection it came
   * over: the background forgets them when that ends. In memory only.
   */
  linkQuestions = $state<{ token: string; connection: number }[]>([]);
  /** Counts the connections to the background: a new one means a new start there. */
  connection = $state(0);
  /**
   * Whether the connection is there now. Without it, what is meant for this connection only
   * (a pick in the small window) goes nowhere, so the small window says at once that its link
   * no longer waits.
   */
  connected = $state(false);
  /** Whether the question about moves between private and normal windows is switched off. */
  private acrossNoAsk = false;
  /** Whether the question about leaving a private list is switched off. */
  private leaveNoAsk = false;
  /** Tab by tab was used once: no hint when locking. */
  private nextOnCloseKnown = false;

  /**
   * What makes a list private, as a hover text; undefined for a normal list.
   */
  privacyOf(listId: ListId): string | undefined {
    if (listId === PRIVATE_LIST) return t.tree.privateWindowsHint;
    if (!keptPrivate(this.lists, listId)) return undefined;
    return this.opensPrivately(listId) ? t.tree.privateListOpensHint : t.tree.privateListHint;
  }

  /** Whether a list's windows are private windows. */
  opensPrivately(listId: ListId): boolean {
    return opensPrivately(this.lists, listId);
  }

  /** Whether a tab of the list, open or saved, may load its icon from its site. */
  iconFromSite(listId: ListId, open: boolean): boolean {
    return iconFromSite(
      { opensPrivately: this.opensPrivately(listId), keptPrivate: keptPrivate(this.lists, listId) },
      open,
    );
  }

  /**
   * Runs a move or copy into the list `to`, or first asks, once for all its reasons: when it
   * goes between private and normal windows, into the private windows, or out of a private
   * list (`moveCrossing`). `run` gets whether the entries have to close and open again
   * (`reopen`) and whether they leave a private list (`leave`), as the background wants both
   * said. With `always` it asks even where "do not ask again" was chosen, and offers no such
   * choice ("Move to ›" in the popup); `cancel` runs when
   * the answer is no; `subject` names what is asked about. `already`: a second question for the
   * same dialog; without the first, `run` gets no answer to it and asks itself.
   */
  acrossOrNot(
    ids: NodeId[],
    to: ListId,
    run: (answer: MoveAnswer, already?: 'anyway' | 'older') => void,
    {
      copy = false,
      always = false,
      cancel,
      subject,
      already,
    }: {
      copy?: boolean;
      always?: boolean;
      cancel?: () => void;
      subject?: string;
      already?: AlreadyQuestion;
    } = {},
  ): void {
    const from = ids.map((id) => listOf(this.nodes, id));
    const crossing = moveCrossing(this.lists, from, to, { copy });
    const answer: MoveAnswer = { reopen: crossing.across, leave: crossing.left.length > 0 };
    // From a saved list that opens privately into the private windows: nothing to reopen,
    // but saved entries become ones kept nowhere. Asked all the same.
    const askMove = (crossing.across || crossing.keptNowhere) && (always || !this.acrossNoAsk);
    const askLeave = answer.leave && (always || !this.leaveNoAsk);
    if (!askMove && !askLeave) return run(answer);
    this.confirmAcross = {
      toPrivate: crossing.toPrivate,
      ephemeral: crossing.ephemeral,
      reload: crossing.across,
      keptNowhere: crossing.keptNowhere,
      ...this.leaving(crossing.left),
      copy,
      ...(always ? { always } : {}),
      ...(subject !== undefined ? { subject } : {}),
      ...(already ? { already } : {}),
      run: this.asNow((choice?: 'anyway' | 'older') => run(answer, choice)),
      ...(cancel ? { cancel } : {}),
    };
  }

  /** The private lists entries leave, as the question names them. */
  private leaving(
    left: readonly ListId[],
  ): Pick<MoveQuestion, 'leaving' | 'leavingPrivateWindows'> {
    return {
      leaving: left
        .filter((id) => !neverStored(id))
        .map((id) => this.listLabel(this.lists.find((l) => l.id === id) ?? { id, name: '' })),
      leavingPrivateWindows: left.some(neverStored),
    };
  }

  /**
   * Runs what takes entries out of the private lists `left` other than a move or copy (a
   * paste, an undo, a redo), or first asks, as a move out of them does: `run` gets whether
   * they leave (`leave`), as the background wants it said.
   */
  private leaveOrNot(
    left: readonly ListId[],
    verb: LeaveVerb,
    run: (leave: boolean) => void,
  ): void {
    if (left.length === 0) return run(false);
    if (this.leaveNoAsk) return run(true);
    this.confirmAcross = {
      toPrivate: false,
      ephemeral: false,
      reload: false,
      keptNowhere: false,
      ...this.leaving(left),
      copy: verb === 'paste',
      verb,
      run: () => run(true),
    };
  }

  /**
   * Takes back the latest step, or does the one taken back again; first asks when that takes
   * entries out of a private list, as any move out of it (the background refuses it otherwise).
   * `through`: from the history, every step up to and including the one with this id. Without,
   * the latest step of the history in use (`area`): with private windows, a change still under
   * way is waited for, as only then it is known which history has it.
   */
  takeBack(
    kind: 'undo' | 'redo',
    { through, area }: { through?: string; area?: HistoryArea } = {},
  ): void {
    if (through === undefined && this.anyPrivate && this.requests.changing > 0) {
      const { passedOver } = this;
      this.takingBack.push({ kind, area: area ?? this.historyArea, passedOver });
      return;
    }
    const of = area ?? this.historyArea;
    const steps = this.histories[of][kind];
    if (steps.length === 0) return;
    const at = through === undefined ? 0 : steps.findIndex((step) => step.id === through);
    // One question for the lists all of them leave. The yes counts for the lists it named:
    // the background goes on only while a step leaves no other (another step may be the
    // latest by the time it gets there), and stops at the first that does.
    const left = leavesUpTo(steps, at + 1);
    // Asked first: the answer is about the step latest now, not what is latest by then. Else the
    // button takes the latest there is: pressed twice, the views know the first one still.
    const meant = through ?? (left.length > 0 && !this.leaveNoAsk ? steps[0]!.id : undefined);
    this.leaveOrNot(left, kind, (leave) =>
      this.send({
        type: kind,
        ...(of === 'private' ? { area: of } : {}),
        ...(leave ? { leave: [...left] } : {}),
        ...(meant !== undefined ? { through: meant } : {}),
      }),
    );
  }

  /** The undo and redo that waited, one after another, as each is a change itself. */
  private takeBackWaiting(): void {
    while (this.takingBack.length > 0 && this.requests.changing === 0) {
      const { kind, area } = this.takingBack.shift()!;
      this.takeBack(kind, { area });
      // Nothing to take back: no answer comes that would count it.
      if (this.requests.changing === 0) this.changeOver();
      // A question is open: what was asked for after it was not about its answer.
      if (this.confirmAcross) {
        this.takingBack = [];
        this.passedOver = 0;
      }
    }
  }

  /** The oldest change is through: one less of those that do not count. */
  private changeOver(): void {
    this.passedOver = Math.max(0, this.passedOver - 1);
    for (const one of this.takingBack) one.passedOver = Math.max(0, one.passedOver - 1);
  }

  /** What undo and redo mean changes with this; said once it does. */
  private undoPlaceAfter(event: UndoPlaceEvent): void {
    if (event.type === 'acted' && this.passedOver > 0) return;
    if (event.type === 'chose') {
      this.passedOver = this.requests.changing + this.takingBack.length;
    }
    this.undoPlace = nextUndoPlace(this.undoPlace, event);
    this.sayArea();
  }

  private sayArea(): void {
    // Nothing private any more: what was chosen there does not come back with the next window.
    if (this.loaded && !this.anyPrivate) this.undoPlace = UNDO_PLACE_AT_START;
    const area = this.historyArea;
    if (area === this.areaBefore) return;
    this.areaBefore = area;
    this.areaSaid = area === 'private' ? t.tree.undoAreaPrivate : t.tree.undoAreaNormal;
  }
  /** The browser window used last (not the tree window), from its active tab. */
  readonly currentWindowId = $derived.by(() => {
    if (this.activeTabId === undefined) return undefined;
    return windowOf(this.nodes, this.activeTabId)?.chromeWindowId ?? undefined;
  });
  private port: Browser.runtime.Port | undefined;

  /**
   * The lists, also for the quick list popup: which are private, and whether a move between
   * them is asked about.
   */
  watchLists(): void {
    void listsSetting.getValue().then((value) => (this.lists = value));
    listsSetting.watch((value) => (this.lists = value));
    void privateMoveNoAskSetting.getValue().then((value) => (this.acrossNoAsk = value));
    privateMoveNoAskSetting.watch((value) => (this.acrossNoAsk = value));
    void privateLeaveNoAskSetting.getValue().then((value) => (this.leaveNoAsk = value));
    privateLeaveNoAskSetting.watch((value) => (this.leaveNoAsk = value));
  }

  /** The newest change from another device that waits and that a notice has said already. */
  private waitingShownUpTo = 0;

  /**
   * Settings from another device that wait for the user (decision 0013): a notice when one
   * comes, with the way to the settings where they are taken over or not.
   */
  private noticeWaiting(stored: unknown): void {
    const notice = waitingNotice(stored, this.waitingShownUpTo);
    if (!notice) return;
    this.waitingShownUpTo = notice.newest;
    this.showNotice(t.tree.settingsWaiting(notice.count), {
      action: {
        label: t.tree.settingsWaitingShow,
        run: () => void openOptions('transfer-waiting'),
      },
    });
  }

  /** Loads the settings and follows changes made on the settings page. */
  watchSettings(): void {
    this.watchLists();
    this.drag.watch();
    void settingsWaiting
      .getValue()
      .then((value) => this.noticeWaiting(value))
      // ignore: not readable: no notice; the settings page still shows what waits.
      .catch(() => undefined);
    settingsWaiting.watch((value) => this.noticeWaiting(value));
    void listStatusSetting.getValue().then((value) => (this.listStatus = value));
    void collapsedListsSetting.getValue().then((value) => (this.collapsedLists = value));
    void nextOnCloseKnownSetting.getValue().then((value) => (this.nextOnCloseKnown = value));
    nextOnCloseKnownSetting.watch((value) => (this.nextOnCloseKnown = value));
    listStatusSetting.watch((value) => (this.listStatus = value));
    collapsedListsSetting.watch((value) => (this.collapsedLists = value));
    void sortFavoritesFirstSetting.getValue().then((on) => (this.sortFavoritesFirst = on));
    sortFavoritesFirstSetting.watch((on) => (this.sortFavoritesFirst = on));
    void clickModeSetting.getValue().then((mode) => (this.clickMode = mode));
    void windowLabelSetting.getValue().then((mode) => (this.windowLabel = mode));
    clickModeSetting.watch((mode) => (this.clickMode = mode));
    windowLabelSetting.watch((mode) => (this.windowLabel = mode));
    void labsSetting
      .getValue()
      .then((value) => (this.labs = labsOf(value)))
      // ignore: not readable: every experiment stays off.
      .catch(() => undefined)
      .finally(() => (this.labsReady = true));
    labsSetting.watch((value) => (this.labs = labsOf(value)));
    void partialWindowSetting.getValue().then((mode) => (this.partialWindow = mode));
    partialWindowSetting.watch((mode) => (this.partialWindow = mode));
    void openLoadSetting.getValue().then((mode) => (this.openLoad = mode));
    openLoadSetting.watch((mode) => (this.openLoad = mode));
    void searchModeSetting.getValue().then((mode) => (this.searchMode = mode));
    searchModeSetting.watch((mode) => (this.searchMode = mode));
    // The targets used last of "Move ›", shared with the browser's menu and the popup (read only
    // here).
    this.watchTargets();
    for (const [setting, option] of [
      [searchWordsSetting, 'words'],
      [searchPageTextSetting, 'pageText'],
    ] as const) {
      void setting.getValue().then((on) => (this.search[option] = on));
      setting.watch((on) => this.search.setOption(option, on));
    }
  }

  /** The view closed (`stop`): it connects no more and starts no timer. */
  private stopped = false;
  /** The wait before connecting again after the background dropped the connection. */
  private reconnecting: ReturnType<typeof setTimeout> | undefined;
  /** What was asked of the background and has no word yet, also while it is away. */
  private readonly requests = new ViewRequests();
  /** The targets used last and how many to show; the popup reads only these. */
  watchTargets(): void {
    void linkTargetsUsedSetting.getValue().then((value) => (this.usedTargets = value));
    linkTargetsUsedSetting.watch((value) => (this.usedTargets = value));
    void linkMenuRecentSetting.getValue().then((count) => (this.recentTargets = count));
    linkMenuRecentSetting.watch((count) => (this.recentTargets = count));
  }

  /**
   * Why the tree does not come: the background has not sent it for `NO_ANSWER_MS`, or said
   * itself that it has none. Shown until it comes; nothing but text is taken meanwhile.
   */
  noAnswer = $state<string | undefined>();
  /**
   * What became of requests while the background was away, each once, until closed. Apart from
   * `notice`, which the background's first words after its return would replace at once.
   */
  requestNotices = $state<string[]>([]);
  private noAnswerTimer: ReturnType<typeof setTimeout> | undefined;

  /** Waits for the background's tree; the wait goes on over several connections. */
  private awaitAnswer(): void {
    this.noAnswerTimer ??= setTimeout(() => (this.noAnswer = t.tree.noAnswer), NO_ANSWER_MS);
  }

  private stopAwaiting(): void {
    clearTimeout(this.noAnswerTimer);
    this.noAnswerTimer = undefined;
    this.noAnswer = undefined;
  }

  private sayOfRequests(text: string): void {
    if (!this.requestNotices.includes(text)) this.requestNotices.push(text);
  }

  closeRequestNotice(text: string): void {
    this.requestNotices = this.requestNotices.filter((said) => said !== text);
  }

  /** Whether something asked still waits for the background: the popup stays open for it. */
  get holdsRequests(): boolean {
    return this.requests.holds;
  }

  /**
   * Whether the background still owes an answer to what was asked under this token: no more
   * once it is through with it, or when the request was refused, dropped or lost on the way.
   */
  stillAsks(token: string): boolean {
    return this.requests.asks(token);
  }

  connect(): void {
    if (this.stopped) return;
    if (this.panelWindowId === undefined) this.findPanelWindow();
    this.awaitAnswer();
    let port: Browser.runtime.Port;
    try {
      port = browser.runtime.connect({ name: TREE_VIEW_PORT });
    } catch {
      // ignore: no connection now: tried again, and said when it takes long.
      this.connectSoon();
      return;
    }
    this.port = port;
    this.connection++;
    this.connected = true;
    // Before anything is sent: a send that throws must not leave the view without them.
    port.onMessage.addListener((message: ToViewMessage) => this.receive(message));
    clearInterval(this.heartbeat);
    const heartbeat = setInterval(() => this.send({ type: 'ping' }), HEARTBEAT_INTERVAL_MS);
    this.heartbeat = heartbeat;
    port.onDisconnect.addListener(() => {
      clearInterval(heartbeat);
      if (this.heartbeat === heartbeat) this.heartbeat = undefined;
      this.port = undefined;
      this.connected = false;
      // A background that stopped opens nothing more; when it connects again it says anew.
      this.nextOpening = [];
      this.titles = undefined;
      this.followHeld = false;
      clearTimeout(this.followRelease);
      this.followRelease = undefined;
      if (this.stopped) return;
      this.takingBack = [];
      this.passedOver = 0;
      if (this.requests.ended()) this.sayOfRequests(t.tree.backgroundStopped);
      this.awaitAnswer();
      this.connectSoon();
    });
    this.announcePanel();
  }

  private connectSoon(): void {
    clearTimeout(this.reconnecting);
    this.reconnecting = setTimeout(() => this.connect(), RECONNECT_DELAY_MS);
  }

  /**
   * The view closes: nothing it started runs on (the connection and its reconnecting, the
   * ping, a notice closing, following the active tab, the wait for a row to be shown, the
   * search waiting for the typing to pause).
   */
  stop(): void {
    this.stopped = true;
    const port = this.port;
    this.port = undefined;
    this.connected = false;
    port?.disconnect();
    this.search.stop();
    clearTimeout(this.reconnecting);
    this.reconnecting = undefined;
    this.stopAwaiting();
    clearInterval(this.heartbeat);
    this.heartbeat = undefined;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = undefined;
    clearTimeout(this.followRelease);
    this.followRelease = undefined;
    clearTimeout(this.shownTimer);
    this.shownTimer = undefined;
    clearTimeout(this.queueTimer);
    this.queueWaits = undefined;
  }

  /** Shows a notice; a `transient` one closes by itself after a few seconds. */
  showNotice(
    message: string,
    {
      transient = false,
      action,
      more,
      onClose,
    }: {
      transient?: boolean;
      action?: { label: string; run: () => void };
      more?: { label: string; run: () => void };
      /** Closing it with its ×: the answer "no", for a notice that asks. */
      onClose?: () => void;
    } = {},
  ): void {
    clearTimeout(this.noticeTimer);
    this.notice = message;
    this.noticeAction = action;
    this.noticeMore = more;
    this.noticeStep = undefined;
    this.noticeClose = onClose ? { message, run: onClose } : undefined;
    if (transient && !this.stopped) {
      this.noticeTimer = setTimeout(() => {
        if (this.notice === message) this.notice = undefined;
      }, NOTICE_SECONDS * 1000);
    }
  }

  /**
   * Tabs that came into a window and were there already: the notice stays, with the way to keep
   * only the older ones, and undo, both about that step. It goes once another step came or this
   * one was taken back: its buttons would mean something else then.
   */
  private showTwice(message: string, { pairs, key, stepId }: CameTwiceNotice): void {
    const areaOfStep = () =>
      HISTORY_AREAS.find((area) => this.histories[area].undo.some(({ id }) => id === stepId));
    this.showNotice(message, {
      action: {
        label: t.alreadyThere.keepOlder(pairs.length),
        run: () => this.send({ type: 'keep-older', pairs, key }),
      },
      ...(stepId !== undefined
        ? {
            more: {
              label: t.tree.undo,
              run: () => this.takeBack('undo', { through: stepId, area: areaOfStep() }),
            },
          }
        : {}),
    });
    if (stepId !== undefined) this.noticeStep = { id: stepId, message };
    this.dropPastNotice();
  }

  private dropPastNotice(): void {
    const about = this.noticeStep;
    if (!about || HISTORY_AREAS.some((one) => this.histories[one].undo[0]?.id === about.id)) return;
    this.noticeStep = undefined;
    if (this.notice === about.message) this.notice = undefined;
  }

  /**
   * The × of the notice: it goes, and a notice that asks takes it as "no". Only for the notice
   * that asked: one that took its place since closes without an answer.
   */
  closeNotice(): void {
    const close = this.noticeClose;
    const message = this.notice;
    this.notice = undefined;
    this.noticeClose = undefined;
    if (close && close.message === message) close.run();
  }

  send(message: FromViewMessage): void {
    const waits = answeredWithDone(message) && !this.requests.open;
    if (waits && this.noAnswer !== undefined && whenLate(message) === undefined) {
      if (asked(message)) this.sayOfRequests(t.tree.notDone);
      return;
    }
    this.panelFollow(message);
    if (message.type === 'queue' || message.type === 'clear-queue') this.sayOnceQueued(message);
    // A plain copy: Firefox cannot send the proxies of reactive state (`$state`).
    const sent = { ...$state.snapshot(message), ...this.askFor(message) } as SentByView;
    if (waits) this.requests.wait(sent, Date.now());
    else this.post(sent);
  }

  private post(message: SentByView): void {
    if (!this.port) return;
    try {
      this.port.postMessage(message);
    } catch {
      // ignore: cannot be sent, now or later: said, and not counted as sent.
      if (answeredWithDone(message)) this.sayOfRequests(t.tree.notSent);
      return;
    }
    this.requests.went(message);
  }

  /** The tree came: what waited for it goes, as far as it is not too late for it. */
  private sendWaiting(): void {
    const { send, dropped } = this.requests.treeCame(Date.now());
    if (dropped > 0) this.sayOfRequests(t.tree.notDone);
    for (const message of send) this.post(message);
  }

  /** The `ask` of a move or delete from an entry of the menu chosen with the keys. */
  private askFor(message: FromViewMessage): Pick<SentByView, 'ask'> {
    if (this.actsOn === undefined || !movesOrDeletes(message)) return {};
    const ask = crypto.randomUUID();
    this.awaited = {
      ask,
      id: this.actsOn,
      order: this.order,
      at: { x: window.scrollX, y: window.scrollY },
      until: Date.now() + FOLLOWED_MS,
    };
    return { ask };
  }

  /** Several messages as one step that undo takes back as a whole. */
  // --- The list in the side panel ------------------------------------------------

  /**
   * Whether this view is the browser's side panel. It shows the whole tree, as the tree window
   * does, and starts at the window it is in.
   */
  readonly panel = inSidePanel();
  /** The other computers' trees, read-only. */
  remotes = $state<RemoteTree[]>([]);

  /** Windows open on other members of the room: node → their names. */
  openElsewhere = $state<Record<NodeId, string[]>>({});
  /** Windows that went with their last open tab and open again in a moment, with their next tab. */
  nextOpening = $state<NextOpening[]>([]);
  /** Titles of saved tabs being fetched: how many of how many. */
  titles = $state<{ done: number; total: number } | undefined>();
  /** Following the active tab waits for a window opening again (`followWaits`). */
  private followHeld = false;
  /** Shows the active tab when no report of a new one follows a window opening again. */
  private followRelease: ReturnType<typeof setTimeout> | undefined;
  /** The browser window the side panel is in. */
  panelWindowId = $state<number | undefined>();

  /** Tells the background which window this side panel is in, so that its shortcut can close it. */
  private announcePanel(): void {
    if (this.panel && this.panelWindowId !== undefined) {
      this.send({ type: 'panel-window', windowId: this.panelWindowId });
    }
  }

  /** Asks the browser which window the side panel is in. */
  private findPanelWindow(): void {
    if (!this.panel) return;
    void browser.windows
      .getCurrent()
      .then((window) => {
        this.panelWindowId = window.id;
        this.startUndoPlace();
        this.announcePanel();
        this.showPanelStart();
      })
      // ignore: unknown window: the side panel follows no window.
      .catch(() => undefined);
  }

  /** Whether the side panel knows which history it starts with. */
  private undoPlaceStarted = false;

  /**
   * In a private window the side panel starts with the history of what is done there, until the
   * user chooses. By the list of the window's entry: a private window of a private list has its
   * steps in the normal one.
   */
  private startUndoPlace(): void {
    if (this.undoPlaceStarted || this.panelWindowId === undefined) return;
    const entry = (this.nodes.get(ROOT_ID)?.children ?? []).find((id) => {
      const node = this.nodes.get(id);
      return node?.type === 'window' && node.chromeWindowId === this.panelWindowId;
    });
    if (entry === undefined) return;
    this.undoPlaceStarted = true;
    if (this.undoPlace !== UNDO_PLACE_AT_START) return;
    this.undoPlaceAfter({ type: 'followed', area: areaOfEntries(this.nodes, [entry]) });
  }

  /** Whether the side panel has been to its start already: only once, when it opens. */
  private panelStarted = false;

  /**
   * Runs once a row is in the page and shown: the rows appear once the background confirms an
   * expanding, and the list draws them in the next frame. Gives up after about a second. A newer
   * wait replaces one still going, so two rows are not placed against each other.
   */
  private whenShown(id: NodeId, then: () => void, tries = 20): void {
    clearTimeout(this.shownTimer);
    this.shownTimer = undefined;
    const row = rowElement(id);
    if (row && row.getBoundingClientRect().height > 0) then();
    else if (tries > 0) {
      this.shownTimer = setTimeout(() => this.whenShown(id, then, tries - 1), 50);
    }
  }

  /**
   * Opening, the side panel scrolls to the window it is in (its active tab), as far as that is
   * shown: it unfolds nothing, selects nothing and is no jump to come back from.
   */
  private showPanelStart(): void {
    if (!this.panel || this.panelStarted || !this.loaded || this.panelWindowId === undefined) {
      return;
    }
    this.panelStarted = true;
    const id = panelStart(this.nodes, this.panelWindowId, {
      archiveOpen: this.archiveOpen,
      hiddenLists: this.hiddenLists,
    });
    if (id !== undefined) this.whenShown(id, () => placeRow(id));
  }
  /** Until when a window opened for a saved one gets the side panel too (after a click). */
  private panelFollowUntil = 0;

  /**
   * Going from the side panel to another window takes the panel along. The browser lets it
   * open only right in the user's click, so it happens before the message goes (Chrome; in
   * Firefox the sidebar cannot be opened in another window).
   */
  private panelFollow(message: FromViewMessage): void {
    if (!this.panel || browserFeatures(browser).panel !== 'side-panel') return;
    const types: string[] = ['activate', 'restore', 'open-all-tabs'];
    const first =
      message.type === 'batch' ? message.messages.find((m) => types.includes(m.type)) : message;
    if (!first || !types.includes(first.type) || !('nodeId' in first)) return;
    let window = this.nodes.get(first.nodeId as NodeId);
    while (window && window.type !== 'window') window = this.nodes.get(window.parentId ?? '');
    if (window?.type !== 'window') return;
    if (window.chromeWindowId) {
      if (window.chromeWindowId !== this.panelWindowId) {
        openSidePanel(window.chromeWindowId, { toggle: false });
      }
    } else {
      // A window still to open: the panel follows when it is there, if the browser lets it.
      this.panelFollowUntil = Date.now() + 5000;
    }
  }

  /**
   * Sends messages as one step. `named`: the background names the entries in the step's
   * label (see the `batch` message); one entry it is `about` makes even a single message a
   * batch, as the message alone would be named after the entries it moves.
   */
  sendBatch(
    label: string,
    messages: FromViewMessage[],
    named?: { step: NamedStep; about?: NodeId[] },
  ): void {
    if (messages.length === 1 && named?.about === undefined) this.send(messages[0]!);
    else if (messages.length > 0) this.send({ type: 'batch', label, messages, ...named });
  }

  /** Deletes as one step, only once a backup for it is stored (clean-up). */
  sendAfterBackup(label: string, messages: FromViewMessage[]): void {
    if (messages.length > 0) this.send({ type: 'batch', label, messages, backupFirst: true });
  }

  toggleArchive(): void {
    this.archiveOpen = !this.archiveOpen;
    try {
      localStorage.setItem(ARCHIVE_OPEN_KEY, String(this.archiveOpen));
    } catch {
      // ignore: only a convenience; the archive still works without it.
    }
  }

  startRename(nodeId: NodeId): void {
    const node = this.nodes.get(nodeId);
    if (node?.type === 'window') this.renameDraft = node.name ?? '';
    else if (node?.type === 'note') this.renameDraft = node.text;
    else if (node?.type === 'separator') this.renameDraft = node.text ?? '';
    else if (node?.type === 'group') this.renameDraft = node.title ?? '';
    else if (node?.type === 'tab') this.renameDraft = node.note ?? '';
    else return;
    this.renamingId = nodeId;
  }

  finishRename(save: boolean): void {
    const nodeId = this.renamingId;
    if (nodeId === undefined) return;
    this.renamingId = undefined;
    const node = this.nodes.get(nodeId);
    const text = save ? this.renameDraft : node?.type === 'note' ? node.text : '';
    if (node?.type === 'note' && !text.trim()) {
      // An empty note is no note, also not a new one whose editing was cancelled.
      this.send({ type: 'delete', nodeId });
      return;
    }
    if (save) this.send({ type: 'rename', nodeId, name: this.renameDraft });
    // Back to the tree, so that the keyboard goes on from here.
    this.focusRow(nodeId, { show: this.showFocus });
  }

  /**
   * Adds a note or separator directly below a row (see `placeBelow`) and starts editing
   * it. Without a row, it goes to the very top.
   */
  insertBelow(type: 'note' | 'separator', rowId: NodeId | undefined): void {
    const { parentId, index } = placeBelow(this.nodes, rowId);
    this.insert(type, parentId, index);
  }

  /** Adds a note right above a row, on its level, and starts editing it. */
  insertAbove(rowId: NodeId): void {
    const row = this.nodes.get(rowId);
    if (!row || row.parentId === null) return;
    const index = this.nodes.get(row.parentId)?.children.indexOf(rowId) ?? -1;
    if (index !== -1) this.insert('note', row.parentId, index);
  }

  /** Starts a section at a top-level row: a separator right before it. */
  startSectionAt(rowId: NodeId): void {
    const index = this.nodes.get(ROOT_ID)?.children.indexOf(rowId) ?? -1;
    if (index === -1) return;
    this.insert('separator', ROOT_ID, index);
  }

  private insert(type: 'note' | 'separator', parentId: NodeId, index: number): void {
    if (this.requests.holdsNew(type)) return;
    const id = crypto.randomUUID();
    this.send({ type: 'insert', node: { id, type }, parentId, index });
    this.renameDraft = '';
    this.renamingId = id;
    this.clearSelection();
    this.focusId = id;
  }

  // --- Selection --------------------------------------------------------------------------

  /**
   * Selects a row like a file manager: alone, added or removed (`toggle`, Ctrl), or the
   * range from the anchor (`range`, Shift; with Ctrl added to the selection). `by`: who does.
   */
  select(
    id: NodeId,
    { by = 'user', ...options }: { toggle?: boolean; range?: boolean; by?: SelectedBy } = {},
  ): void {
    this.picked.select(id, options);
    this.choseSelection(by);
  }

  /** Replaces (or with `add`, extends) the selection, for example from the lasso. */
  selectAll(ids: Iterable<NodeId>, options: { add?: boolean } = {}): void {
    this.picked.selectAll(ids, options);
    this.choseSelection('user');
  }

  /**
   * The user leaves the selection and the row of the keyboard. That chooses nothing else: right
   * after an action, undo still means it.
   */
  selectNothing(): void {
    this.clearSelection();
    this.showFocus = false;
    this.undoPlaceAfter({ type: 'followed', area: 'normal' });
  }

  /** The user went to a row with the keyboard, without selecting it. */
  choseFocus(id: NodeId): void {
    if (this.selection.size > 0) return;
    this.undoPlaceAfter({ type: 'chose', area: areaOfEntries(this.nodes, [id]) });
  }

  private choseSelection(by: SelectedBy): void {
    if (by === 'itself') return;
    const area = areaOfEntries(this.nodes, this.selection);
    this.undoPlaceAfter({ type: by === 'user' ? 'chose' : 'followed', area });
  }

  clearSelection(): void {
    this.picked.clear();
  }

  /**
   * What an action on a row applies to: the whole selection (in view order, without nodes
   * inside other selected nodes) if the row is part of it, otherwise only the row.
   */
  targetsFor(id: NodeId): NodeId[] {
    return this.picked.targetsFor(id);
  }

  /** The other tabs in the same split view of Chrome. */
  splitPartners(id: NodeId): NodeId[] {
    return splitPartners(this.nodes, id);
  }

  /**
   * Like `targetsFor`, but for actions on each entry itself (open, close, delete): selected
   * tabs below a selected tab count, too (see `eachSelected`).
   */
  selectedFor(id: NodeId): NodeId[] {
    return this.picked.selectedFor(id);
  }

  /** Moves the keyboard focus to a row and puts the browser's focus on it, too. */
  focusRow(id: NodeId | undefined, { show = true } = {}): void {
    if (id === undefined) return;
    this.focusId = id;
    this.showFocus = show;
    queueMicrotask(() => focusClear(mainOf(rowElement(id))));
  }

  /** The row an entry of the menu chosen with the keys acts on, while it runs (`byKeys`). */
  private actsOn: NodeId | undefined;

  /**
   * The move or delete sent from an entry of the menu chosen with the keys: its `ask`, the row it
   * was chosen on, the rows and the scroll position as they were, and until when its change
   * still counts as just asked for. Until the user goes on (`goOn`).
   */
  private awaited:
    | { ask: string; id: NodeId; order: readonly NodeId[]; at: ScrollSpot; until: number }
    | undefined;

  /**
   * Runs an entry of the context menu chosen with the keys on the row `id`: what it sends that
   * moves or deletes is told from other changes, and the keyboard follows it (`keepFocus`).
   */
  byKeys(id: NodeId | undefined, run: () => void): void {
    const before = this.actsOn;
    this.actsOn = id;
    try {
      run();
    } finally {
      this.actsOn = before;
    }
  }

  /**
   * Runs `run` later, after a question or a pick, as part of the entry of the menu that led to it.
   */
  private asNow<A extends unknown[]>(run: (...args: A) => void): (...args: A) => void {
    const id = this.actsOn;
    return id === undefined ? run : (...args) => this.byKeys(id, () => run(...args));
  }

  /** The user goes on elsewhere: the keyboard does not follow the change any more. */
  goOn(): void {
    this.awaited = undefined;
  }

  /** The move or delete a patch `answers`, if the keyboard still waits for it; once. */
  private takeAwaited(answers: string | undefined): NodeId[] | undefined {
    const awaited = this.awaited;
    if (!awaited || answers !== awaited.ask) return undefined;
    this.awaited = undefined;
    const here = { x: window.scrollX, y: window.scrollY };
    if (Date.now() > awaited.until || scrolledSince(awaited.at, here)) return undefined;
    return [awaited.id, ...awaited.order];
  }

  /**
   * The tree changed while the row `id` had the browser's focus. A row that moves is taken out of
   * the page and put back, which leaves the focus on the page: it goes back to the row, without
   * moving the view. `acted`: the change is the move or delete just asked for with the keys in
   * the menu of a row (the first of these), with the rows as they were. Then the row comes into
   * view; if it is not shown any more (deleted, or moved out of sight), the keyboard goes on from
   * the row after it, as after the Delete key. A row that went for any other reason is not
   * replaced: the next key must not act on a row the user did not choose.
   */
  private keepFocus(id: NodeId, acted: readonly NodeId[] | undefined): void {
    if (document.activeElement !== document.body) return;
    if (this.focusId !== undefined && this.focusId !== id) return;
    const [from, ...before] = acted ?? [];
    const followed = from === id;
    if (this.order.includes(id)) {
      if (followed) this.focusRow(id);
      else this.giveFocusBack(id);
      return;
    }
    if (!followed) return;
    const next = rowStillShown(before, this.order, id);
    if (next === undefined) return;
    this.select(next, { by: 'itself' });
    this.focusRow(next);
  }

  /** The browser's focus back on a row: the view stays where it is, and the row's mark as it was. */
  private giveFocusBack(id: NodeId): void {
    const show = this.showFocus;
    mainOf(rowElement(id))?.focus({ preventScroll: true });
    this.showFocus = show;
  }

  /**
   * Puts the browser's focus on a list's head (the arrow keys stop there as on rows). The
   * keyboard's row stays what it was, without its mark while the head has the focus.
   */
  focusListHead(listId: ListId): void {
    this.showFocus = false;
    queueMicrotask(() => focusClear(listHeadElement(listId)));
  }

  // --- Actions on rows --------------------------------------------------------------------

  /** The windows of a section. */
  sectionWindows(separatorId: NodeId): NodeId[] {
    return sectionMembers(this.nodes, separatorId).filter(
      (id) => this.nodes.get(id)?.type === 'window',
    );
  }

  /** Whether a node counts as open; a window the browser is just closing does not. */
  isOpen(node: TreeNode): boolean {
    return countsAsOpen(node);
  }

  /** Saved tabs of an open window, which is then only partly open. */
  savedTabCount(id: NodeId): number {
    return savedTabCount(this.nodes, id);
  }

  /**
   * Open nodes come to the front, saved ones are opened again. A partly open window also
   * opens its saved tabs, unless the settings say otherwise. Notes and separators are
   * edited instead.
   */
  open(id: NodeId): void {
    const node = this.nodes.get(id);
    if (node?.type === 'note' || node?.type === 'separator') {
      this.startRename(id);
      return;
    }
    for (const message of openMessages(this.nodes, id, { partialWindow: this.partialWindow })) {
      this.send(message);
    }
  }

  /**
   * Opens the saved ones among several nodes, with `unloaded` without loading their tabs; a
   * single node is otherwise opened like with `open`.
   */
  openMany(ids: NodeId[], { unloaded }: { unloaded?: boolean } = {}): void {
    if (ids.length === 1 && unloaded === undefined) return this.open(ids[0]!);
    this.sendBatch(t.tree.undoOpen, openManyMessages(this.nodes, ids, { unloaded }), {
      step: 'opened',
    });
  }

  /** Closes the open ones among the nodes; they stay saved. */
  saveAndClose(ids: NodeId[]): void {
    const messages = saveAndCloseMessages(this.nodes, ids);
    this.sendBatch(t.tree.undoClosed(messages.length), messages, { step: 'closed' });
  }

  /** Whether "close the other tabs and keep them" would close anything for these nodes. */
  closesOthers(ids: readonly NodeId[]): boolean {
    return othersClosedKept(this.nodes, ids).close.length > 0;
  }

  /**
   * Keeps the open tabs among the nodes open and closes the other tabs of their windows,
   * which stay saved; the background decides which on the tree as it is then.
   */
  closeOthers(ids: NodeId[]): void {
    if (this.closesOthers(ids)) this.send({ type: 'save-close-others', nodeIds: ids });
  }

  delete(ids: NodeId[], { withChildren = false, skipNext = false } = {}): void {
    this.sendBatch(
      t.tree.undoDeleted(ids.length),
      deleteMessages(ids, { withChildren, skipNext }),
      {
        step: 'deleted',
      },
    );
  }

  /** Whether an open tab is in a window that works through its tabs. */
  worksThrough(id: NodeId): boolean {
    return worksThrough(this.nodes, id);
  }

  /** The Delete key: open nodes are closed (and stay saved), saved ones are deleted. */
  closeOrDelete(ids: NodeId[]): void {
    this.sendBatch(t.tree.undoClosedOrDeleted(ids.length), closeOrDeleteMessages(this.nodes, ids), {
      step: 'closedOrDeleted',
    });
  }

  /** Puts the tabs among the nodes into a new tab group and starts naming it. */
  groupTabs(ids: NodeId[]): void {
    const tabs = ids.filter((id) => this.nodes.get(id)?.type === 'tab');
    if (tabs.length === 0) return;
    const groupId = crypto.randomUUID();
    this.send({ type: 'group-tabs', nodeIds: tabs, groupId });
    this.renameDraft = '';
    this.renamingId = groupId;
    this.clearSelection();
    this.focusId = groupId;
  }

  /** The tab group a node is in, if any. */
  groupOf(id: NodeId): NodeId | undefined {
    for (let n = this.nodes.get(id); n && n.type !== 'window';) {
      if (n.type === 'group' && n.id !== id) return n.id;
      n = n.parentId === null ? undefined : this.nodes.get(n.parentId);
    }
    return undefined;
  }

  /** "Favorites first, then named" in "Sort windows ›": kept for the next time, on this device. */
  setSortFavoritesFirst(on: boolean): void {
    this.sortFavoritesFirst = on;
    void sortFavoritesFirstSetting.setValue(on);
  }

  setFollowActive(follow: boolean): void {
    this.followActive = follow;
    try {
      localStorage.setItem(FOLLOW_ACTIVE_KEY, String(follow));
    } catch {
      // ignore: only a convenience.
    }
    if (follow) this.send({ type: 'reveal-active' });
  }

  /** Sends the waiting request again, confirmed, or drops it. */
  answerConfirmOpen(open: boolean): void {
    const pending = this.confirmOpen;
    this.confirmOpen = undefined;
    // Every request the background asked about goes again, confirmed.
    for (const message of confirmOpenMessages(pending?.request, open)) this.send(message);
  }

  /**
   * The open windows opened from the archive and unchanged since: closing one sends it back
   * there (see `ghost.ts`). Worked out once per change of the tree, not per row: only windows
   * with a print are walked through.
   */
  private readonly ghostWindows: readonly NodeId[] = $derived.by(() => {
    const nodes = this.nodes;
    // A list, not a set: there are a few at most.
    return (nodes.get(ROOT_ID)?.children ?? []).filter((id) => {
      const node = nodes.get(id);
      if (node?.type !== 'window' || node.fromArchive === undefined) return false;
      if (node.chromeWindowId === null || node.closingSince !== undefined) return false;
      return isGhost((n) => nodes.get(n), id);
    });
  });

  /** Whether a window is open and opened from the archive, unchanged since (`ghostWindows`). */
  isGhost(windowId: NodeId): boolean {
    return this.ghostWindows.includes(windowId);
  }

  /**
   * The windows the browser just closed, during the moment before the tree decides what
   * becomes of them (`closingSince`), each with what closing will do (`closing.ts`).
   */
  private readonly closingWindows: ReadonlyMap<
    NodeId,
    { outcome: ClosingOutcome; title: ClosingTitle }
  > = $derived.by(() => {
    const nodes = this.nodes;
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- made anew on each change, not changed after
    const closing = new Map<NodeId, { outcome: ClosingOutcome; title: ClosingTitle }>();
    for (const id of nodes.get(ROOT_ID)?.children ?? []) {
      const node = nodes.get(id);
      if (node?.type !== 'window' || node.closingSince === undefined) continue;
      const listId = listOf(nodes, id);
      const size = this.archiveSizeOf(listId);
      // Labs: closing a window worked tab by tab keeps its open tabs, as the background does.
      const follows = this.labs.markFollowsFront;
      const outcome = closingOutcome(nodes, id, size, neverStored(listId), follows);
      if (outcome !== undefined) {
        closing.set(id, { outcome, title: closingTitleOf(outcome, size) });
      }
    }
    return closing;
  });

  /** What closing will do to a window the browser just closed, if it is one (`closingWindows`). */
  closingOutcome(windowId: NodeId): ClosingOutcome | undefined {
    return this.closingWindows.get(windowId)?.outcome;
  }

  /** Which tooltip the closing mark of such a window shows (`closingTitleOf`). */
  closingTitle(windowId: NodeId): ClosingTitle | undefined {
    return this.closingWindows.get(windowId)?.title;
  }

  /** Whether a window shows that it opens again with its next tab in a moment (`opensNextShown`). */
  opensNext(windowId: NodeId): boolean {
    return opensNextShown(this.nodes.get(windowId), this.nextOpening);
  }

  /** Whether a tab shows that it is the one that opens in a moment (`nextTabShown`). */
  opensAsNext(tabId: NodeId): boolean {
    return nextTabShown(this.nodes, tabId, this.nextOpening);
  }

  /** What the windows worked tab by tab show of their queue, worked out once for all rows. */
  private readonly queues: ReadonlyMap<NodeId, ShownQueue> = $derived(shownQueues(this.nodes));

  /**
   * Tab by tab: the place a saved tab shows among those that wait to be opened. The one that
   * opens next has 1, also by the window's order with nothing in the queue.
   */
  queuePlace(tabId: NodeId, windowId: NodeId | undefined): number | undefined {
    const queue = windowId === undefined ? undefined : this.queues.get(windowId);
    return queue?.next === tabId ? 1 : queue?.places.get(tabId);
  }

  /**
   * The entries being dragged, as the queue takes them: each selected one itself, also below
   * another selected tab, which moves with it in the tree.
   */
  readonly queueDragIds: readonly NodeId[] = $derived(
    this.dragging && this.dragIds[0] !== undefined ? this.selectedFor(this.dragIds[0]) : [],
  );
  /** The window whose queue takes them, if all of them may wait in it. */
  readonly queueDragWindow: NodeId | undefined = $derived(
    queueTakes(this.nodes, this.queueDragIds),
  );

  /**
   * Whether the place of a tab in the queue takes the dragged entries: in their window, also
   * below a dragged tab, which goes into the queue alone; not the place of one of them.
   */
  queueDrop(tabId: NodeId, windowId: NodeId | undefined): boolean {
    return (
      this.queueDragWindow !== undefined &&
      this.queueDragWindow === windowId &&
      !this.queueDragIds.includes(tabId) &&
      this.queuePlace(tabId, windowId) !== undefined &&
      !this.opensAsNext(tabId)
    );
  }

  /**
   * Whether a drop now goes to the marked place in the tree: not while the pointer is over a
   * place in the queue, or over something that takes nothing.
   */
  get dropLands(): boolean {
    return this.queueTarget === undefined && this.drag.refusal === undefined;
  }

  /** The place in the queue where the dragged entries land on the mark of this place. */
  queueLands(place: number): number {
    return placeOf(this.nodes, this.queueDragIds, place);
  }

  /**
   * For screen readers: what the change of the queue just made here did, once the tree holds it
   * ("": nothing to say).
   */
  queueSaid = $state('');
  /** A change sent from here: the tabs it changes as they were, and what is said once it is there. */
  private queueWaits: { tabs: readonly TabNode[]; say: () => string } | undefined;
  private queueTimer: ReturnType<typeof setTimeout> | undefined;

  /** Says a change of the queue when it arrives; nothing for one that changes nothing or fails. */
  private sayOnceQueued(
    message: Extract<FromViewMessage, { type: 'queue' | 'clear-queue' }>,
  ): void {
    const changes =
      message.type === 'queue'
        ? queueChanges(this.nodes, message.nodeIds, message.move)
        : clearQueueChanges(this.nodes, message.nodeId);
    const tabs = changes.flatMap(({ id }) => {
      const tab = this.nodes.get(id);
      return tab?.type === 'tab' ? [tab] : [];
    });
    this.queueSaid = '';
    clearTimeout(this.queueTimer);
    this.queueWaits = undefined;
    if (tabs.length === 0) return;
    const say = () => {
      if (message.type === 'clear-queue') return t.treeItem.queueEmpty;
      const place = queuePlace(this.nodes, message.nodeIds[0]!)?.place;
      return place === undefined ? t.treeItem.queueNone : t.treeItem.queuePlaceTitle(place);
    };
    this.queueWaits = { tabs, say };
    // Not arrived by then: it failed, and a later change is not this one.
    this.queueTimer = setTimeout(() => (this.queueWaits = undefined), 5000);
  }

  /** After each change of the tree: says the change waited for, if it came with this one. */
  private sayQueued(): void {
    const waits = this.queueWaits;
    const arrived = waits?.tabs.some((was) => {
      const now = this.nodes.get(was.id);
      return (
        now?.type === 'tab' &&
        (now.queueOrder !== was.queueOrder || now.readingMark !== was.readingMark)
      );
    });
    if (!waits || !arrived) return;
    this.queueWaits = undefined;
    this.queueSaid = waits.say();
    clearTimeout(this.queueTimer);
    // Only this change, not the places moving up later.
    this.queueTimer = setTimeout(() => (this.queueSaid = ''), 2000);
  }

  /** "Move to place …": asks for the place in the queue; too large a number is its end. */
  async askQueuePlace(tabId: NodeId): Promise<void> {
    const at = queuePlace(this.nodes, tabId);
    if (!at) return;
    const typed = await askText({
      title: t.tree.queuePlaceTitle,
      label: t.tree.queuePlaceLabel(at.count),
      value: String(at.place),
      action: t.tree.queuePlaceAction,
    });
    if (typed === undefined) return;
    const place = placeTyped(typed);
    if (place === undefined) this.showNotice(t.tree.queuePlaceNoNumber, { transient: true });
    else this.send({ type: 'queue', nodeIds: [tabId], move: place });
  }

  /** Whether a tab's row shows that it opens with its window: marked so, where that counts. */
  opensWithWindow(tabId: NodeId, windowId: NodeId | undefined): boolean {
    const tab = this.nodes.get(tabId);
    if (tab?.type !== 'tab' || !tab.startTab || windowId === undefined) return false;
    const window = this.nodes.get(windowId);
    return window?.type === 'window' && opensWithWindow(tab, window);
  }

  /** Whether a window the browser just closed came from the archive, unchanged since. */
  isClosingGhost(windowId: NodeId): boolean {
    if (!this.closingWindows.has(windowId)) return false;
    return isGhost((n) => this.nodes.get(n), windowId);
  }

  /** "Keep in the list": windows opened from the archive stay as normal windows. */
  keepFromArchive(ids: NodeId[]): void {
    this.send({ type: 'keep-from-archive', nodeIds: ids });
  }

  /** "Keep in the list" for unnamed windows, or "Don't keep in the list". */
  setKeptInList(ids: NodeId[], on: boolean): void {
    this.send({ type: 'set-keep-in-list', nodeIds: ids, on });
  }

  /** How many windows the archive of a list keeps; without a size of its own never none. */
  private readonly archiveSizeOf = (listId: ListId): number =>
    this.lists.find((list) => list.id === listId)?.archiveSize ?? -1;

  /** The windows among the nodes that can go to the archive (`canArchive`). */
  archivable(ids: readonly NodeId[]): NodeId[] {
    return ids.filter((id) => canArchive((n) => this.nodes.get(n), id, this.archiveSizeOf));
  }

  /** The windows among the dragged entries that the archive takes (see `archive-drop.ts`). */
  readonly archiveDrop: readonly NodeId[] | undefined = $derived(
    this.dragIds.length === 0
      ? undefined
      : archiveDrop(this.nodes, this.dragIds, this.archiveSizeOf),
  );
  /** Whether the archive takes any of the dragged entries. */
  get archiveTakes(): boolean {
    return (this.archiveDrop?.length ?? 0) > 0;
  }

  /** The window the focus follows out of the archive, and the row of the list if it is not shown. */
  private focusFollows: { id: NodeId; else: NodeId | undefined } | undefined;

  /**
   * "Move back to the list": windows leave the archive without being opened. The keyboard goes
   * on in the archive, where the user is, from a row that stays; with none left, from its heading.
   * While searching the archive goes with its last match: then from the window itself, which the
   * list shows now, or from the nearest row there.
   */
  takeFromArchive(ids: readonly NodeId[]): void {
    const taken = ids.filter((id) => isArchivedWindow(this.nodes.get(id)));
    if (taken.length === 0) return;
    const folded = foldedAway(this.nodes, taken, this.hiddenLists, (listId) => {
      const list = this.shownLists.find((one) => one.id === listId);
      return list ? this.listLabel(list) : '';
    });
    this.send({ type: 'take-from-archive', nodeIds: taken, ...(folded ? { folded } : {}) });
    const focused = this.focusId === undefined ? undefined : topLevelOf(this.nodes, this.focusId);
    const from = focused && taken.includes(focused.id) ? focused.id : taken[0]!;
    const next = rowAfterLeaving(this.nodes, this.order, taken, from, { archive: true });
    this.clearSelection();
    if (next !== undefined) return this.focusRow(next, { show: this.showFocus });
    this.focusId = undefined;
    if (this.filter !== undefined) {
      this.focusFollows = { id: from, else: rowAfterLeaving(this.nodes, this.order, taken, from) };
      return;
    }
    queueMicrotask(() =>
      document.querySelector<HTMLElement>('[data-archive-head] button')?.focus(),
    );
  }

  /** After each change of the tree: the window is in the list now, and its row gets the focus. */
  private followFocus(): void {
    const follows = this.focusFollows;
    if (!follows || isArchivedWindow(this.nodes.get(follows.id))) return;
    this.focusFollows = undefined;
    // The user went on elsewhere meanwhile.
    if (this.focusId !== undefined) return;
    const show = this.showFocus;
    void tick().then(() => {
      this.focusRow(this.order.includes(follows.id) ? follows.id : follows.else, { show });
    });
  }

  /**
   * Windows go to the archive. They leave the selection, and the keyboard goes on from a row
   * that stays: a key pressed next must not act on windows out of sight in the archive. Those
   * the archive has no room for stay as they are (the background decides and says so).
   */
  moveToArchive(ids: readonly NodeId[]): void {
    const { go } = intoArchive((id) => this.nodes.get(id), ids, this.archiveSizeOf);
    this.send({ type: 'move-to-archive', nodeIds: [...ids] });
    if (go.length === 0) return;
    const focused = this.focusId === undefined ? undefined : topLevelOf(this.nodes, this.focusId);
    const from = focused && go.includes(focused.id) ? focused.id : go[0]!;
    const next = rowAfterLeaving(this.nodes, this.order, go, from);
    this.clearSelection();
    if (next === undefined) this.focusId = undefined;
    else this.focusRow(next, { show: this.showFocus });
  }

  /**
   * Locks the windows among the nodes, or unlocks them if all of them are locked
   * already. Returns false if there is no window among them.
   */
  toggleLocked(ids: NodeId[]): boolean {
    const change = lockChange(this.nodes, ids);
    if (!change) return false;
    this.send(change.message);
    // A locked window is often one to work through tab by tab: offered once. Otherwise it is
    // said which of its tabs open with it.
    const single = change.suggestNext;
    const locking = change.message.type === 'set-locked' && change.message.locked;
    if (locking && (single === undefined || this.nextOnCloseKnown)) {
      this.showNotice(t.tree.lockStartTabs, { transient: true });
    } else if (single !== undefined && !this.nextOnCloseKnown) {
      this.showNotice(t.tree.lockSuggestNext, {
        transient: true,
        action: {
          label: t.tree.lockSuggestNextButton,
          run: () => {
            this.send({ type: 'set-next-on-close', nodeId: single, mode: 'order' });
            this.notice = undefined;
          },
        },
      });
    }
    return true;
  }

  /**
   * Marks the windows among the nodes as favourites, or takes the mark away if all of them
   * are favourites already. Returns false if there is no window among them.
   */
  toggleFavorite(ids: NodeId[]): boolean {
    const messages = favoriteMessages(this.nodes, ids);
    for (const message of messages) this.send(message);
    return messages.length > 0;
  }

  /** The height of the page, to tell which windows do not fit into it. */
  viewportHeight = $state(800);

  /**
   * Jumps within the window of a row (by default the current one): to the window row, its
   * last tab or its active tab. Shows a note if there is nothing to jump to.
   */
  jumpInWindow(jump: WindowJump, from = this.focusId ?? this.anchorId): void {
    const target = from === undefined ? undefined : windowJumpTarget(this.nodes, from, jump);
    if (target === undefined) {
      this.showNotice(jump === 'active' ? t.tree.noActiveTab : t.tree.noWindowHere, {
        transient: true,
      });
      return;
    }
    this.reveal(target);
  }

  /** The active tab that following waits for, until it is in the tree here. */
  private waitingActive: NodeId | undefined;

  /** Shows the active tab following waited for, once it is here. */
  private revealWaitingActive(): void {
    const id = this.waitingActive;
    if (id === undefined || !this.nodes.has(id)) return;
    this.waitingActive = undefined;
    if (this.followActive && this.activeTabId === id) {
      this.revealActive({ remember: false, following: true });
    }
  }

  /** Asks the background for the active tab right now and shows it. */
  showActive(): void {
    this.send({ type: 'reveal-active' });
  }

  /**
   * Shows the active tab of the browser window used last: opens everything that hides it
   * (collapsed parents, a collapsed section, the archive, a search that does not find it),
   * selects it and scrolls it into the middle of the list. Following on its own leaves the
   * search and the state filter as they are: a tab they hide is not shown.
   */
  revealActive({ remember = true, following = false } = {}): void {
    const id = this.activeTabId;
    if (following && id !== undefined && !this.nodes.has(id)) {
      // Following: the tab may come with the next patch, as after an update when the
      // view connects while the background is still catching up. Shown then, no note.
      this.waitingActive = id;
      return;
    }
    if (id === undefined || !this.nodes.has(id)) {
      this.showNotice(t.tree.noActiveTab, { transient: true });
      return;
    }
    this.reveal(id, { remember, following });
  }

  /**
   * Jumps to the next or previous open window and shows its active tab the way
   * `revealActive` does. It goes on from the window of the current row, or else from what
   * the list shows; at the ends it starts over.
   */
  jumpToOpenWindow(direction: 1 | -1): void {
    const windows = openWindows(this.nodes);
    if (windows.length === 0) {
      this.showNotice(t.tree.noOpenWindows, { transient: true });
      return;
    }
    const current =
      this.focusId === undefined ? undefined : topLevelOf(this.nodes, this.focusId)?.id;
    // Without a current window: the open windows whose target (the active tab, else the
    // window) lies above the middle of the list. A window whose title is above but whose
    // active tab is far below still counts as ahead.
    const middle = window.innerHeight / 2;
    let before = 0;
    for (const id of windows) {
      const top = rowTop(jumpTarget(this.nodes, id)) ?? rowTop(id);
      if (top !== undefined && top >= middle) break;
      before++;
    }
    const next = nextOpenWindow(windows, direction, {
      current: current !== undefined && windows.includes(current) ? current : undefined,
      before,
    });
    if (next !== undefined) this.reveal(jumpTarget(this.nodes, next));
  }

  /**
   * Suggests a clean-up when it is due (see the settings) and there are old tabs. The first
   * start only sets the clock, so that a new user is not asked right away.
   */
  async suggestCleanup(open: () => void): Promise<void> {
    const [interval, age, last] = await Promise.all([
      cleanupIntervalSetting.getValue(),
      cleanupAgeSetting.getValue(),
      cleanupLastPrompt.getValue(),
    ]);
    const now = Date.now();
    if (last === null) {
      await cleanupLastPrompt.setValue(now);
      return;
    }
    if (!cleanupDue(last, now, interval)) return;
    await cleanupLastPrompt.setValue(now);
    const count = tabCount(cleanupCandidates(this.nodes, now, age).old);
    if (count === 0 || this.notice) return;
    this.showNotice(t.dialogs.cleanupSuggestion(count), {
      action: { label: t.dialogs.cleanupShow, run: open },
    });
  }

  // --- Jumping back ------------------------------------------------------------------

  /** Where the list was before the last jump, for S. */
  private spot: { y: number; id?: NodeId } | undefined;

  private rememberSpot(): void {
    this.spot = { y: window.scrollY, id: this.focusId };
  }

  /** S: back to where the list was before the last jump; a second S goes there again. */
  jumpBack(): void {
    const spot = this.spot;
    if (!spot) {
      this.showNotice(t.tree.noJumpBack, { transient: true });
      return;
    }
    this.rememberSpot();
    window.scrollTo(0, spot.y);
    if (spot.id !== undefined && this.nodes.has(spot.id)) {
      this.select(spot.id);
      this.focusId = spot.id;
      this.showFocus = false;
      rowElement(spot.id)?.querySelector<HTMLElement>('.main')?.focus({ preventScroll: true });
    }
  }

  // --- Arranging ---------------------------------------------------------------

  /** Moves entries to the start or the end of their level (a window: of the list). */
  moveToEdge(ids: NodeId[], edge: 'start' | 'end'): void {
    // Windows in the archive have no place there: they stay.
    const moving = ids.filter((id) => !isArchivedWindow(this.nodes.get(id)));
    const target = edgeTarget(this.nodes, moving, edge);
    if (target) this.moveMany(moving, target.targetId, target.position);
  }

  /** Whether flattening the hierarchy below a node changes anything. */
  canFlatten(id: NodeId): boolean {
    return flattenMoves(this.nodes, id).length > 0;
  }

  /** Brings everything nested below a node up to one level, as one undo step. */
  flatten(id: NodeId): void {
    this.sendBatch(
      t.tree.undoFlatten,
      flattenMoves(this.nodes, id).map((move) => ({ type: 'move', ...move })),
      { step: 'flattened', about: [id] },
    );
  }

  // --- Last open tabs ----------------------------------------------------------------

  /** The saved tabs of a saved window that were open when it was closed last. */
  lastOpenTabs(id: NodeId): TabNode[] {
    const node = this.nodes.get(id);
    if (node?.type !== 'window' || this.isOpen(node)) return [];
    return tabsOf(this.nodes, id).filter((tab) => tab.openAtClose && tab.chromeTabId === null);
  }

  /** Opens just the tabs that were open when the window was closed last. */
  openLastOpen(id: NodeId): void {
    const tabs = this.lastOpenTabs(id);
    if (tabs.length === 0) {
      this.showNotice(t.tree.noLastOpen, { transient: true });
      return;
    }
    this.openMany(tabs.map((tab) => tab.id));
  }

  // --- Moving without dragging -------------------------------------------------------

  /** Starts moving entries: they look as if dragged, and a click places them. */
  startMoving(ids: NodeId[]): void {
    if (ids.length === 0) return;
    this.contextMenu = undefined;
    this.picked.startMoving(ids);
    // With the lists' heads shown, a head is a place too (for an empty list the only one), and
    // so is the archive's heading for windows.
    this.showNotice(t.tree.moveModeNotice(ids.length, this.showListHeads, this.archiveTakes), {
      action: { label: t.tree.moveModeCancel, run: () => this.cancelMoving() },
    });
  }

  cancelMoving(): void {
    if (!this.picked.stopMoving()) return;
    if (this.noticeAction?.label === t.tree.moveModeCancel) this.notice = undefined;
  }

  /**
   * Places the moving entries where the mark is, or next to the focus (Enter, Ctrl+V: after
   * the focused row, else into it, else after its window).
   */
  finishMoving(where: 'mark' | 'focus' = 'mark'): void {
    // With the focus in the archive, windows go to its top, whatever the row.
    if (where === 'focus' && this.archiveTakes && this.focusId !== undefined) {
      if (inArchive(this.nodes, this.focusId)) return this.finishMovingIntoArchive();
    }
    const target = this.picked.moveTarget(where);
    const ids = this.moveIds;
    this.cancelMoving();
    if (target && ids.length > 0) this.moveMany(ids, target.id, target.position);
  }

  /**
   * Places the moving entries at the end of a list (a click on its head, or Ctrl+V with
   * its head focused), as dropping them on the head does: also into an empty list.
   */
  finishMovingIntoList(listId: ListId): void {
    const ids = this.moveIds;
    this.cancelMoving();
    if (ids.length > 0) this.moveToList(ids, listId);
  }

  /**
   * The moving windows go to the archive (a click in it, Enter or Ctrl+V with the focus there), as
   * dropping them on it does. Nothing where it takes none of them.
   */
  finishMovingIntoArchive(): void {
    const ids = this.moveIds;
    const takes = this.archiveTakes;
    this.cancelMoving();
    if (takes) this.moveToArchive(ids);
  }

  /** Collapses or expands all windows or all sections, as one undo step. */
  collapseAll(scope: CollapseScope, collapsed: boolean): void {
    this.send({ type: 'collapse-all', scope, collapsed });
  }

  /**
   * Shows an entry: opens everything that hides it (collapsed parents, a collapsed section,
   * the archive, a search that does not find it), selects it and scrolls it into the middle
   * of the list. Without `select`, it only scrolls there: the selection and the focus stay.
   * With `following` (following the active tab on its own, not asked for at that moment),
   * the search and the state filter stay as the user set them: an entry they hide is not
   * shown.
   */
  reveal(
    id: NodeId,
    {
      keepFocus = false,
      remember = true,
      select = true,
      following = false,
      by = following ? 'following' : 'user',
    }: {
      keepFocus?: boolean;
      remember?: boolean;
      select?: boolean;
      following?: boolean;
      by?: SelectedBy;
    } = {},
  ): void {
    // Following: only what the search or filter hides stays unshown; a search in the whole
    // list draws every row, so its non-matches are followed (without clearing it).
    if (following && this.searchHides(id)) return;
    const hidden = !following && this.filter !== undefined && !this.filter.visible.has(id);
    const plan = revealPlan(this.nodes, id, {
      archiveOpen: this.archiveOpen,
      hiddenLists: this.hiddenLists,
    });
    // Gone meanwhile (for example deleted on another device): nothing to show.
    if (!plan) return;
    if (remember) this.rememberSpot();
    if (hidden) this.clearSearch();
    for (const nodeId of plan.unfold) {
      this.send({ type: 'set-collapsed', nodeId, collapsed: false });
    }
    if (plan.openArchive) this.toggleArchive();
    if (plan.openList !== undefined) this.toggleList(plan.openList);
    if (select) this.select(id, { by });
    this.whenShown(id, () => {
      placeRow(id);
      // Only brought into view: the focus stays where it is.
      if (!select) return;
      if (keepFocus) this.focusId = id;
      else this.focusRow(id, { show: false });
    });
  }

  /** Asks for the diagnostic log; it is saved as a file when it arrives. */
  saveDiagnostics(): void {
    this.send({ type: 'get-diagnostics' });
  }

  /** Merges the windows among the nodes into the first of them. */
  mergeWindows(ids: NodeId[]): void {
    const parts = mergeParts(this.nodes, ids);
    if (!parts) return;
    const into = listOf(this.nodes, parts.target);
    // The browser cannot move tabs between private and normal windows: such windows do
    // not merge (the background refuses it too).
    const sources = parts.sources.filter(
      (id) => this.opensPrivately(listOf(this.nodes, id)) === this.opensPrivately(into),
    );
    if (sources.length === 0) return;
    this.acrossOrNot(sources, into, ({ leave }) =>
      this.sendBatch(
        t.tree.undoMergeWindows,
        mergeMessages(this.nodes, [parts.target, ...sources], { leave }),
        { step: 'merged', about: [parts.target] },
      ),
    );
  }

  /**
   * Moves nodes next to or into a target, keeping their order. Nodes that may not go there
   * (see `canMove`), such as windows next to tabs, stay where they are.
   */
  moveMany(
    ids: NodeId[],
    targetId: NodeId,
    position: DropPosition,
    { alone = false }: { alone?: boolean } = {},
  ): void {
    const ordered = movingIds(this.nodes, ids, targetId, position, { alone });
    this.acrossOrNot(ordered, listAt(this.nodes, targetId), (answer) =>
      this.sendBatch(
        t.tree.undoMove,
        moveMessages(ordered, targetId, position, { alone, ...answer }),
        { step: 'moved' },
      ),
    );
  }

  /**
   * Moves entries to the end of a target of "Move ›" (a window or a tab group), as dropping
   * them there does, with the same question; one step. The background keeps the target among
   * the targets used last.
   */
  moveToTarget(ids: NodeId[], targetId: NodeId): void {
    const moving = targetMoves(this.nodes, ids, targetId);
    if (moving.length === 0) return;
    this.acrossOrNot(moving, listAt(this.nodes, targetId), ({ reopen, leave }) =>
      this.send({
        type: 'move-to-target',
        nodeIds: moving,
        targetId,
        ...(reopen ? { reopen } : {}),
        ...(leave ? { leave } : {}),
      }),
    );
  }

  /** The window all the entries are in, as a set: not a target of theirs. */
  ownWindowOf(ids: readonly NodeId[]): ReadonlySet<NodeId> | undefined {
    const [first, ...rest] = ids.map((id) => windowOf(this.nodes, id)?.id);
    if (first === undefined || rest.some((id) => id !== first)) return undefined;
    return new SvelteSet([first]);
  }

  /** "Find duplicate tabs …" of these windows: the clean-up dialog opens for them. */
  findDuplicates(windowIds: readonly NodeId[]): void {
    this.duplicatesAsked = [...windowIds];
  }

  /** "Find a target …" of "Move ›": the quick list's search picks the target. */
  findMoveTarget(ids: NodeId[]): void {
    this.contextMenu = undefined;
    this.quickListOpen = false;
    this.movePicking = [...ids];
    this.pickTarget = this.asNow((targetId: NodeId) => this.moveToTarget(ids, targetId));
  }

  /** Moves what "Find a target …" was opened for to the target picked. */
  private pickTarget: ((targetId: NodeId) => void) | undefined;

  /**
   * The target picked in the quick list of "Find a target …": the entries it was opened for go
   * there (`moveToTarget`), and the quick list closes. The focus is on the row again before a
   * question opens, whose dialog gives it back to what had it.
   */
  pickMoveTarget(targetId: NodeId): void {
    if (this.movePicking === undefined) return;
    this.movePicking = undefined;
    if (this.focusId !== undefined) this.giveFocusBack(this.focusId);
    this.pickTarget?.(targetId);
    this.pickTarget = undefined;
  }

  /** Copies nodes next to or into a target as saved entries (Ctrl+drag). */
  copyMany(ids: NodeId[], targetId: NodeId, position: DropPosition): void {
    this.acrossOrNot(
      movingIds(this.nodes, ids, targetId, position),
      listAt(this.nodes, targetId),
      ({ leave }) =>
        this.sendBatch(
          t.tree.undoCopy,
          copyMessages(this.nodes, ids, targetId, position, { leave }),
          { step: 'copied' },
        ),
      { copy: true },
    );
  }

  /**
   * Turns a section heading into a separator at the top of the window below it, so that the
   * section ends; or the other way round, a separator at the top of a window into a section
   * heading before the window.
   */
  toggleSectionHeading(id: NodeId): void {
    const node = this.nodes.get(id);
    if (node?.type !== 'separator' || node.parentId === null) return;
    if (node.parentId === ROOT_ID) {
      const top = this.nodes.get(ROOT_ID)?.children ?? [];
      const below = top.slice(top.indexOf(id) + 1).find((other) => {
        const n = this.nodes.get(other);
        return n?.type === 'window' && n.archivedAt === undefined;
      });
      const window = below === undefined ? undefined : this.nodes.get(below);
      if (!window) return;
      const first = window.children[0];
      this.moveMany([id], first ?? window.id, first === undefined ? 'inside' : 'before', {
        alone: true,
      });
    } else if (this.nodes.get(node.parentId)?.type === 'window') {
      this.moveMany([id], node.parentId, 'before', { alone: true });
    }
  }

  /** The tabs among the nodes, with the tabs in windows and below notes, in tree order. */
  tabsIn(ids: NodeId[]): TabNode[] {
    return ids.flatMap((id) => {
      const node = this.nodes.get(id);
      if (node?.type === 'tab') return [node];
      return node ? tabsOf(this.nodes, id) : [];
    });
  }

  /** Copies the addresses of the tabs among the nodes, one per line. */
  async copyAddresses(ids: NodeId[]): Promise<void> {
    const tabs = this.tabsIn(ids);
    const text = tabs.map((tab) => tab.url).join('\n');
    await navigator.clipboard.writeText(text);
    this.copied(text, ids);
    this.showNotice(t.tree.addressesCopied(tabs.length), {
      transient: true,
    });
  }

  /** Copies the address of one tab ("Copy address"), remembered as the other copies are. */
  async copyAddress(id: NodeId): Promise<void> {
    const node = this.nodes.get(id);
    if (node?.type !== 'tab') return;
    await navigator.clipboard.writeText(node.url);
    this.copied(node.url, [id]);
  }

  /**
   * Copies the nodes with everything below them as Markdown (see `toMarkdown`), which
   * reads well elsewhere and can be pasted back into the tree.
   */
  async copyTree(ids: NodeId[]): Promise<void> {
    if (ids.length === 0) return;
    const text = toMarkdown(this.nodes, ids);
    await navigator.clipboard.writeText(text);
    this.copied(text, ids);
    this.showNotice(t.tree.entriesCopied(ids.length), {
      transient: true,
    });
  }

  /** The nodes with everything below them as a code to pass on. */
  async copyAsCode(ids: NodeId[]): Promise<void> {
    if (ids.length === 0) return;
    const text = await encodeShareCode(toItems(this.nodes, ids));
    await navigator.clipboard.writeText(text);
    this.copied(text, ids);
    this.showNotice(t.tree.codeCopied(ids.length), { transient: true });
  }

  /** What was copied here last, in memory only, and the windows it came out of. */
  private lastCopy: { text: string; windows: NodeId[] } | undefined;

  /**
   * A copy is on the clipboard: remembered, in memory only, if it came out of a list kept
   * private (see `PrivateCopy`); any other copy forgets the last one.
   */
  private copied(text: string, ids: readonly NodeId[]): void {
    const windows = ids.flatMap((id) => windowOf(this.nodes, id)?.id ?? []);
    this.lastCopy = { text, windows: windows.filter((id, i) => windows.indexOf(id) === i) };
    this.privateCopy = privateCopyOf(
      this.lists,
      text,
      ids.filter((id) => this.nodes.has(id)).map((id) => listOf(this.nodes, id)),
    );
  }

  /**
   * Pastes a code, Markdown, OneTab's export or a list of addresses below the current row,
   * or at the end of the list `intoList` (pasted on its head). Text copied here out of a
   * private list asks first when it would leave it, as a copy does.
   */
  paste(text: string, intoList?: ListId): boolean {
    // Copied here: a copy back into the same window is meant, and not said to be there already.
    const from = this.lastCopy?.text === text ? { from: this.lastCopy.windows } : {};
    const rowId = intoList === undefined ? (this.focusId ?? this.anchorId) : undefined;
    const to =
      intoList ??
      (rowId !== undefined && this.nodes.has(rowId) ? listOf(this.nodes, rowId) : undefined);
    const left = privateListsPasteLeaves(this.lists, this.privateCopy, text, to);
    const where = intoList === undefined ? { rowId } : { listId: intoList };
    if (isShareCode(text)) {
      this.leaveOrNot(left, 'paste', () => {
        void decodeShareCode(text).then((items) => {
          if (!items || items.length === 0) this.showNotice(t.tree.codeDamaged);
          else this.send({ type: 'paste', items, ...where, ...from });
        });
      });
      return true;
    }
    // OneTab's export keeps its titles and groups; anything else is read as Markdown.
    const { items, skipped } = isOneTabText(text, { titles: true })
      ? oneTabItems(text, importOptions())
      : { items: parseMarkdown(text), skipped: 0 };
    if (items.length === 0) return false;
    this.leaveOrNot(left, 'paste', () =>
      this.send({ type: 'paste', items, ...where, ...from, ...(skipped > 0 ? { skipped } : {}) }),
    );
    return true;
  }

  private receive(message: ToViewMessage): void {
    switch (message.type) {
      case 'close-panel':
        if (this.panel) window.close();
        break;
      case 'snapshot': {
        // Take in only what differs, so that a reconnect does not empty the view and
        // thousands of unchanged rows are not drawn again (unchanged entries stay the same).
        const { changed, gone } = snapshotChanges(this.nodes, message.nodes);
        this.take(changed, gone);
        this.loaded = true;
        this.stopAwaiting();
        this.sendWaiting();
        this.revealWaitingActive();
        this.showPanelStart();
        break;
      }
      case 'done':
        if (this.requests.done()) this.changeOver();
        this.takeBackWaiting();
        break;
      case 'patch':
        this.take(message.upserts, message.deletes, message.answers);
        this.revealWaitingActive();
        break;
      case 'no-tree':
        // It answered: nothing to wait for. Its own words, until a tree comes after all.
        this.stopAwaiting();
        this.noAnswer = message.message;
        break;
      case 'notice':
        if (message.twice) this.showTwice(message.message, message.twice);
        else this.showNotice(message.message, { transient: message.transient });
        break;
      case 'start-window-closed':
        this.showNotice(t.tree.startWindowClosed, {
          action: {
            label: t.tree.startWindowClosedSetting,
            run: () => void openOptions('window'),
          },
        });
        // Noted once shown, so that a start without a tree view says it the next time.
        // ignore: not noted: the next closed start window says it once more.
        void startWindowHintShownSetting.setValue(true).catch(() => undefined);
        break;
      case 'backups':
        this.backups = message.backups;
        break;
      case 'undo-state':
        this.histories = {
          normal: { undo: message.undo, redo: message.redo },
          private: message.private ?? NO_HISTORY,
        };
        this.dropPastNotice();
        this.sayArea();
        break;
      case 'acted':
        // What was asked for right after a change means this one.
        for (const waiting of this.takingBack) {
          if (waiting.passedOver === 0) waiting.area = message.area;
        }
        this.undoPlaceAfter(message);
        break;
      case 'reveal':
        this.quickListOpen = false;
        this.reveal(revealTarget(this.nodes, message.nodeId));
        break;
      case 'quick-list':
        this.movePicking = undefined;
        this.quickListOpen = message.toggle ? !this.quickListOpen : true;
        break;
      case 'private-closed': {
        const closed = message.window;
        const sourceId = message.sourceId;
        if (sourceId !== undefined) {
          // Opened privately from a saved window: update it rather than add a copy.
          this.showNotice(t.privateWindows.closedFromNotice(message.sourceTitle ?? ''), {
            action: {
              label: t.privateWindows.update,
              run: () =>
                this.send({
                  type: 'private-update',
                  nodeId: sourceId,
                  window: closed,
                  opened: message.opened,
                }),
            },
          });
          break;
        }
        this.showNotice(t.privateWindows.closedNotice(closed.tabs.length), {
          action: {
            label: t.privateWindows.adopt,
            run: () => this.send({ type: 'private-adopt', windows: [closed] }),
          },
        });
        break;
      }
      case 'confirm-open':
        this.confirmOpen = { count: message.count, request: message.request };
        break;
      case 'close-quick-list':
        // Only the popup gets this.
        window.close();
        break;
      case 'link':
        // The small window of a link, or the view asking its question.
        this.linkWaiting = { token: message.token, link: message.link, added: message.added };
        break;
      case 'link-question':
        this.linkQuestions = [
          ...this.linkQuestions,
          { token: message.token, connection: this.connection },
        ];
        break;
      case 'remotes':
        this.remotes = message.remotes;
        break;
      case 'presence':
        this.openElsewhere = message.open;
        break;
      case 'next-opening': {
        const shown = nextTabToShow(this.nodes, this.nextOpening, message.windows);
        this.nextOpening = message.windows;
        // Following the active tab: the next tab is where it will be in a moment. Brought into
        // view only, not selected and no jump to come back from; following selects it then.
        if (this.followActive && shown !== undefined) {
          this.reveal(shown, { select: false, remember: false, following: true });
        }
        // Following waited for a window opening again; it does not wait any more. The
        // background says so as soon as it opened the window, before the browser reports its
        // new tab as the active one: following waits a moment for that report, and shows the
        // active tab only if none comes (no next tab opened).
        if (this.followHeld && !followWaits(this.nodes, this.nextOpening, this.activeTabId)) {
          this.followHeld = false;
          clearTimeout(this.followRelease);
          this.followRelease = setTimeout(() => {
            this.followRelease = undefined;
            if (this.followActive && this.activeTabId) {
              this.revealActive({ remember: false, following: true });
            }
          }, FOLLOW_RELEASE_MS);
        }
        break;
      }
      case 'title-progress': {
        const { done, total } = message;
        this.titles = done !== undefined && total !== undefined ? { done, total } : undefined;
        break;
      }
      case 'window-opened':
        if (this.panel && Date.now() < this.panelFollowUntil) {
          openSidePanel(message.windowId, { toggle: false });
        }
        break;
      case 'active-tab': {
        // The same tab again (the background woke up, often as this window comes to the
        // front): following has shown it already; the list stays where it was scrolled to.
        const again = message.nodeId === this.activeTabId;
        this.activeTabId = message.nodeId;
        // The report following waited for after a window opened again: it decides now.
        clearTimeout(this.followRelease);
        this.followRelease = undefined;
        if (!again || message.reveal) this.waitingActive = undefined;
        // A window that works through its tabs opens again with the next one: the list stays
        // with it rather than following the tab of another window for that moment.
        this.followHeld =
          !message.reveal && followWaits(this.nodes, this.nextOpening, message.nodeId);
        if (this.followHeld) break;
        if (message.reveal || (this.followActive && message.nodeId && !again)) {
          // Following on its own is no jump to come back from.
          this.revealActive({ remember: Boolean(message.reveal), following: !message.reveal });
        }
        break;
      }
      case 'diagnostics': {
        downloadJson(message.data, diagnosticsFileName(message.data.createdAt));
        this.showNotice(t.tree.diagnosticsSaved, { transient: true });
        break;
      }
    }
  }

  /**
   * Takes in new and changed nodes and drops deleted ones; many at once in one step (see
   * `withChanges`). A deleted entry (also one deleted on another device) leaves everything
   * that pointed at it: the selection and the moves (`TreeSelection.forget`), its renaming
   * (no rename is sent for it, and the focus does not go back to it), its context menu and
   * the search's current match.
   */
  private take(upserts: readonly TreeNode[], deletes: readonly NodeId[], answers?: string): void {
    const acted = this.takeAwaited(answers);
    const focused = document.activeElement;
    const focusedId = focused?.matches('.row > .main')
      ? focused.closest<HTMLElement>('.row')?.dataset.id
      : undefined;
    if (focusedId !== undefined) void tick().then(() => this.keepFocus(focusedId, acted));
    this.#nodes = withChanges(this.#nodes, upserts, deletes);
    this.sayQueued();
    this.startUndoPlace();
    this.sayArea();
    this.followFocus();
    if (deletes.length === 0) return;
    for (const id of deletes) this.picked.forget(id);
    const gone = (id: NodeId | undefined) => id !== undefined && deletes.includes(id);
    if (gone(this.renamingId)) this.renamingId = undefined;
    if (gone(this.contextMenu?.nodeId)) this.contextMenu = undefined;
    if (gone(this.currentHit)) this.currentHit = undefined;
  }
}

/** How long after it was asked for in the menu the keyboard follows a move or delete. */
const FOLLOWED_MS = 5000;

/** Whether a message moves or deletes entries (or asks for it among others, as one step). */
function movesOrDeletes(message: FromViewMessage): boolean {
  switch (message.type) {
    case 'delete':
    case 'move':
    case 'move-to-target':
    case 'new-window':
      return true;
    case 'move-to-list':
      return message.copy !== true;
    case 'batch':
      return message.messages.some(movesOrDeletes);
    default:
      return false;
  }
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true';
  } catch {
    // ignore: no storage: the default.
    return false;
  }
}

/**
 * The tree is a virtual list: only the rows near the view are in the page; it brings a row
 * into the page when asked, and tells where a row is that is not. The main list, the archive
 * and the other devices' trees each have their own.
 */
export interface VirtualRows {
  /**
   * Puts the row into the page (at its place, wherever that is); whether it is a row there.
   * Takes an entry's id, or a match's key in the other devices' trees.
   */
  materialize(id: string): boolean;
  /** Where the row's top is, from the top of the view (estimated if it is not drawn). */
  rowTop(id: NodeId): number | undefined;
}

// Not state: the lists are asked when needed, nothing draws from this.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const virtualRows = new Set<VirtualRows>();

/** A virtual list, while it is shown: until the returned function is called. */
export function addVirtualRows(rows: VirtualRows): () => void {
  virtualRows.add(rows);
  return () => virtualRows.delete(rows);
}

/** Asks the virtual lists to put a row into the page; whether one did. */
function materialize(id: string): boolean {
  for (const rows of virtualRows) if (rows.materialize(id)) return true;
  return false;
}

function findRow(id: NodeId): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(id)}"]`);
}

/** The part of a row that takes the focus. */
const mainOf = (row: HTMLElement | null) => row?.querySelector<HTMLElement>('.main');

/** The row of an entry in the page; the virtual tree puts it there first if needed. */
function rowElement(id: NodeId): HTMLElement | null {
  const row = findRow(id);
  if (row || !materialize(id)) return row;
  return findRow(id);
}

/** The button of a list's head in the page; the virtual tree puts it there first if needed. */
function listHeadElement(listId: ListId): HTMLElement | null {
  const find = () =>
    document.querySelector<HTMLElement>(`[data-list-head="${CSS.escape(listId)}"] .list-toggle`);
  const head = find();
  // The virtual tree knows a head by its row's key (see `flatRows`).
  if (head || !materialize(`list:${listId}`)) return head;
  return find();
}

/** The row of a match in the other devices' trees; put into the page first if needed. */
function hitElement(key: string): HTMLElement | null {
  const find = () => document.querySelector<HTMLElement>(`[data-hit="${CSS.escape(key)}"]`);
  const row = find();
  if (row || !materialize(key)) return row;
  return find();
}

/** Where a row's top is in the view, without bringing it into the page. */
function rowTop(id: NodeId): number | undefined {
  const row = findRow(id);
  if (row) return row.getBoundingClientRect().top;
  for (const rows of virtualRows) {
    const top = rows.rowTop(id);
    if (top !== undefined) return top;
  }
  return undefined;
}

/**
 * Where the list's view begins: below the part that stays at the top (toolbar, search, the
 * line of what is new). A row above it is covered.
 */
function viewTop(): number {
  return document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0;
}

/**
 * Scrolls an element up above a notice at the bottom of the page, if one covers it: the
 * browser scrolls only what is outside the window, and the notice floats inside it.
 */
export function keepClearOfNotice(element: Element | null | undefined): void {
  // The topmost, with one above the other.
  const notice = document.querySelector('.notice');
  if (!element || !notice) return;
  const delta = clearOfBottom(
    element.getBoundingClientRect(),
    notice.getBoundingClientRect().top,
    viewTop(),
  );
  if (delta > 0) window.scrollBy(0, delta);
}

/** Focuses an element, and keeps it clear of a notice at the bottom. */
function focusClear(element: HTMLElement | null | undefined): void {
  element?.focus();
  keepClearOfNotice(element);
}

/** Scrolls a row into view, if it is not in view already (not covered by the top). */
function scrollToRow(id: NodeId): void {
  const row = rowElement(id);
  if (!row) return;
  const rect = row.getBoundingClientRect();
  if (rect.top >= viewTop() && rect.bottom <= window.innerHeight) return;
  placeRow(id);
}

/**
 * Scrolls the list to a row: a window near the top with a little above it in view,
 * a tab together with its window if it fits, else into the middle (see scrollDelta).
 */
function placeRow(id: NodeId): void {
  let row = rowElement(id);
  if (!row) return;
  // The rows are siblings, and each names its window. That row may not be in the page: it is
  // brought in to be measured (its place is only estimated otherwise), and then the row
  // itself again, which may have left the page for it.
  const windowId = row.closest<HTMLElement>('li.flat')?.dataset.window;
  let windowTop: number | undefined;
  if (windowId !== undefined) {
    windowTop = (windowId === id ? row : rowElement(windowId))?.getBoundingClientRect().top;
    row = rowElement(id);
    if (!row) return;
  }
  const box = row.getBoundingClientRect();
  const delta = scrollDelta({
    viewTop: viewTop(),
    viewBottom: window.innerHeight,
    row: { top: box.top, bottom: box.bottom },
    windowRow: windowTop === undefined ? undefined : { top: windowTop },
    stickyHeight: WINDOW_HEAD_HEIGHT,
  });
  window.scrollBy(0, delta);
}

/** The first row of the list that is fully in view, below the top, and where it is. */
function topVisibleRow(): { id: NodeId; top: number } | undefined {
  const toolbar = viewTop();
  for (const row of document.querySelectorAll<HTMLElement>('main .row[data-id]')) {
    const rect = row.getBoundingClientRect();
    if (rect.height > 0 && rect.top >= toolbar) return { id: row.dataset.id!, top: rect.top };
  }
  return undefined;
}
