import type { WindowLabelMode } from '@/lib/tree/labels';
import type { RemoteTree } from '@/lib/background/sync-engine';
import { inSidePanel, openSidePanel } from '@/lib/side-panel';
import { browserFeatures } from '@/lib/platform';
import { loadPageTexts } from '@/lib/page-text';
import { edgeTarget, flattenMoves } from '@/lib/tree/arrange';
import { scrollDelta, WINDOW_HEAD_HEIGHT } from '@/lib/tree/scroll-position';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { browser, type Browser } from 'wxt/browser';
import { downloadJson } from '@/lib/download';
import { t } from '@/lib/i18n';
import {
  TREE_VIEW_PORT,
  type ConfirmableMessage,
  type FromViewMessage,
  type ToViewMessage,
} from '@/lib/messages';
import {
  clickModeSetting,
  windowLabelSetting,
  partialWindowSetting,
  type ClickMode,
  type PartialWindowMode,
} from '@/lib/settings';
import type { BackupInfo } from '@/lib/storage/db';
import { filterTree, lowerPageTexts } from '@/lib/tree/filter';
import { snapshotChanges } from '@/lib/tree/snapshot';
import { parseMarkdown, toMarkdown } from '@/lib/tree/markdown';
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
  jumpTarget,
  nextOpenWindow,
  openWindows,
  windowJumpTarget,
  type CollapseScope,
  type WindowJump,
} from '@/lib/tree/navigation';
import { tabsOf } from '@/lib/tree/labels';
import { canMove, placeBelow, windowOf, type DropPosition } from '@/lib/tree/rules';
import { revealTarget } from '@/lib/tree/quick-list';
import { sectionMembers, sectionOf } from '@/lib/tree/sections';
import { remoteHits, searchWords } from '@/lib/tree/remote-search';
import { listAt, listOf, type ListInfo } from '@/lib/tree/lists';
import { keptPrivate, opensPrivately, privateListsLeft } from '@/lib/tree/private-list';
import {
  collapsedListsSetting,
  privateMoveNoAskSetting,
  privateLeaveNoAskSetting,
  nextOnCloseKnownSetting,
  listsSetting,
  listStatusSetting,
  labsSetting,
  type ListStatus,
} from '@/lib/settings';
import { labsOf, type Labs } from '@/lib/labs';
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
  saveAndCloseMessages,
  savedTabCount,
  worksThrough,
} from '@/lib/tree/tree-actions';
import {
  eachSelected,
  inOrder,
  outermost,
  rangeBetween,
  tabStopRow,
  visibleOrder,
} from '@/lib/tree/selection';
import {
  PRIVATE_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type TreeNode,
} from '@/lib/tree/types';

const RECONNECT_DELAY_MS = 500;

/** How long the search waits after the last key before filtering. */
const SEARCH_DELAY_MS = 150;
const SEARCH_DELAY_SHORT_MS = 400;

/** How long a notice that only confirms something stays. */
const NOTICE_SECONDS = 4;

/**
 * Chrome stops an idle service worker after 30 seconds, which also cuts the connection to
 * this view. A message every 20 seconds keeps it running while the tree is open.
 */
const HEARTBEAT_INTERVAL_MS = 20_000;

const ARCHIVE_OPEN_KEY = 'tab-bat:archive-open';
const FOLLOW_ACTIVE_KEY = 'tab-bat:follow-active';

/** What the user agreed to for a move or copy, as the background wants it said. */
interface MoveAnswer {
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
  run: () => void;
}

/**
 * The tree view's copy of the tree. It is filled and kept current by the background
 * script and reconnects when the service worker restarts. It also holds the view's own
 * state: selection, keyboard focus, search, drag and drop.
 */
export class TreeClient {
  readonly nodes = new SvelteMap<NodeId, TreeNode>();
  /** True once the first snapshot arrived. Stays true while reconnecting. */
  loaded = $state(false);
  /**
   * The latest notice, until it is dismissed. Notices that only confirm something close by
   * themselves after a few seconds; warnings stay.
   */
  notice = $state<string | undefined>();
  /** A button in the notice, for notices that suggest something to do. */
  noticeAction = $state<{ label: string; run: () => void } | undefined>();
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  /** The automatic backups, once asked for with `list-backups`. */
  backups = $state<BackupInfo[] | undefined>();
  /**
   * The window or separator whose name, or the note whose text, is being edited, and the
   * text typed so far. A note that ends up empty is deleted.
   */
  renamingId = $state<NodeId | undefined>();
  renameDraft = $state('');
  /** What undo would take back next, and redo would do again; undefined if nothing. */
  undoLabel = $state<string | undefined>();
  redoLabel = $state<string | undefined>();
  /** Settings that the view depends on, kept current while the view is open. */
  clickMode = $state<ClickMode>(clickModeSetting.fallback);
  /** How unnamed windows are labelled. */
  windowLabel = $state<WindowLabelMode>(windowLabelSetting.fallback);
  /** The lists, how they are loaded here, and which heads are collapsed here. */
  lists = $state<ListInfo[]>(listsSetting.fallback);
  listStatus = $state<Record<string, ListStatus>>({});
  collapsedLists = $state<ListId[]>([]);
  readonly activeLists = $derived(
    this.lists.filter((list) => (this.listStatus[list.id] ?? 'active') === 'active'),
  );
  /** Whether private windows are open: their list is in the tree then. */
  readonly hasPrivate = $derived(
    (this.nodes.get(ROOT_ID)?.children ?? []).some(
      (id) => this.nodes.get(id)?.listId === PRIVATE_LIST,
    ),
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
  /** The search query, and the nodes it leaves visible (undefined while not searching). */
  query = $state('');
  /** Search in one's own words and in page texts, as switched on. */
  searchWords = $state(false);
  searchPageText = $state(false);
  /** The page texts by address in lower case, loaded when a search starts (stage 3). */
  private pageTexts = $state<ReadonlyMap<string, string> | undefined>();
  readonly filter = $derived(
    filterTree(this.nodes, this.query, {
      smart: this.searchWords,
      pageText: this.searchPageText ? this.pageTexts : undefined,
    }),
  );
  /** How the search shows its matches (see the setting). */
  searchMode = $state<SearchMode>(searchModeSetting.fallback);
  /** Whether a search is on and shows its matches in the whole list. */
  readonly inContext = $derived(this.filter !== undefined && this.searchMode === 'context');
  /** The match Next and Previous went to last. */
  currentHit = $state<NodeId | undefined>();
  /**
   * What the search field shows. The search itself (`query`) follows shortly after typing
   * stops, so that a large tree is not filtered and drawn again for every letter.
   */
  searchText = $state('');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  setSearch(text: string, { now = false } = {}): void {
    this.searchText = text;
    clearTimeout(this.searchTimer);
    if (now) this.applyQuery(text);
    else {
      // A single letter matches almost everything and is mostly on the way to a word.
      const delay = text.trim().length === 1 ? SEARCH_DELAY_SHORT_MS : SEARCH_DELAY_MS;
      this.searchTimer = setTimeout(() => this.applyQuery(text), delay);
    }
  }

  /**
   * Runs the search. Clearing it keeps the place: the chosen entry stays in view (with
   * whatever hid it opened), or else the row that was at the top of the list stays there.
   */
  private applyQuery(text: string): void {
    const clearing = this.query.trim() !== '' && text.trim() === '';
    // Only an entry the search showed: an old selection somewhere else does not count.
    const shown = (id: NodeId | undefined) =>
      id !== undefined && this.filter !== undefined && !this.searchHides(id) ? id : undefined;
    const chosen = clearing
      ? (shown(this.focusId) ?? shown([...this.selection].at(-1)))
      : undefined;
    const anchor = clearing && chosen === undefined ? topVisibleRow() : undefined;
    this.query = text;
    this.currentHit = undefined;
    this.prepareSearch(text);
    if (chosen !== undefined && this.nodes.has(chosen)) {
      void tick().then(() => this.reveal(chosen, { keepFocus: true }));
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
  /** Page texts are loaded when a search starts. */
  private prepareSearch(text: string): void {
    if (!text.trim()) {
      this.pageTexts = undefined;
      return;
    }
    if (this.searchPageText && !this.pageTexts) {
      void loadPageTexts()
        .then((texts) => (this.pageTexts = lowerPageTexts(texts)))
        // ignore: not readable: the search goes by title and address only.
        .catch(() => undefined);
    }
  }

  setSearchMode(mode: SearchMode): void {
    this.searchMode = mode;
    void searchModeSetting.setValue(mode);
    this.currentHit = undefined;
  }

  /** Goes to the next or previous match, from the last one or the current row. */
  goToHit(direction: 1 | -1, { keepFocus = false } = {}): void {
    const hits = this.allHits;
    if (hits.length === 0) return;
    const from = this.currentHit ?? this.focusId;
    let index = from === undefined ? -1 : hits.indexOf(from);
    if (index === -1 && from !== undefined) {
      // From a row that is no match: the next match below it, or the one above.
      const at = this.order.indexOf(from);
      const after = hits.findIndex((id) => this.order.indexOf(id) > at);
      index =
        direction > 0
          ? (after === -1 ? hits.length : after) - 1
          : after === -1
            ? hits.length
            : after;
    }
    const next = hits[(index + direction + hits.length) % hits.length]!;
    this.currentHit = next;
    if (this.remoteHitOrder.includes(next)) {
      // A read-only row: only marked and brought into view.
      void tick().then(() =>
        document
          .querySelector(`[data-hit="${CSS.escape(next)}"]`)
          ?.scrollIntoView({ block: 'center' }),
      );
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
    return this.filter !== undefined && !this.inContext && !this.filter.visible.has(id);
  }

  /** Whether an entry shows its children now: expanded, or opened by the search. */
  expandedNow(node: TreeNode): boolean {
    if (!node.collapsed) return true;
    if (!this.filter) return false;
    return !this.inContext || this.filter.visible.has(node.id);
  }
  /** Whether the archive is expanded. Remembered per browser profile. */
  archiveOpen = $state(readFlag(ARCHIVE_OPEN_KEY));
  /** The active tab of the browser window used last, and whether the list follows it. */
  activeTabId = $state<NodeId | undefined>();
  followActive = $state(readFlag(FOLLOW_ACTIVE_KEY));
  /** All rows of the view from top to bottom, as the keyboard and range selection see them. */
  readonly order = $derived(
    visibleOrder(this.nodes, {
      visible: this.filter?.visible,
      archiveOpen: this.archiveOpen,
      inContext: this.searchMode === 'context',
      // A plain lookup set, made anew with each change: no reactivity needed inside.
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      hiddenLists: this.showListHeads ? new Set(this.collapsedLists) : undefined,
    }),
  );
  /** The matches in list order, for Next and Previous. */
  readonly hitOrder = $derived.by(() => {
    const filter = this.filter;
    if (!filter) return [];
    const hits = this.order.filter((id) => filter.hits.has(id));
    // Searching in one's own words: the best match first.
    const scores = filter.scores;
    if (!scores) return hits;
    return hits
      .map((id, index) => ({ id, index, score: scores.get(id) ?? 1 }))
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map(({ id }) => id);
  });
  /** Selected nodes; the anchor is where a range selection (Shift) starts. */
  readonly selection = new SvelteSet<NodeId>();
  anchorId = $state<NodeId | undefined>();
  /** The current row for the keyboard, and whether to show it (only after keyboard use). */
  focusId = $state<NodeId | undefined>();
  showFocus = $state(false);
  /** The one row Tab reaches, so that the tree can be entered from the toolbar. */
  readonly tabStopId = $derived(tabStopRow(this.order, this.focusId, this.selection));
  /** The nodes being dragged, and where they would land if dropped now. */
  dragIds = $state<NodeId[]>([]);
  /** Whether Shift or Ctrl was held when the drag started: a section heading moves alone. */
  dragAlone = false;
  dropTarget = $state<{ id: NodeId; position: DropPosition } | undefined>();
  /** The open context menu, if any. */
  /** The context menu: for a row, or for a list's head (`listId`). */
  contextMenu = $state<{ nodeId: NodeId; listId?: ListId; x: number; y: number } | undefined>();
  /** Whether the quick list is shown over the tree. */
  quickListOpen = $state(false);
  /** A request that would open many tabs at once, waiting for the user's answer. */
  confirmOpen = $state<{ count: number; request: ConfirmableMessage } | undefined>();
  /** A move or copy waiting for the user's yes; see `MoveQuestion`. */
  confirmAcross = $state<MoveQuestion | undefined>();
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

  /**
   * Runs a move or copy into the list `to`, or first asks, once for all its reasons: when it
   * goes between private and normal windows, into the private windows, or out of a private
   * list. `run` gets whether the entries have to close and open again (`reopen`) and whether
   * they leave a private list (`leave`), as the background wants both said.
   */
  private acrossOrNot(
    ids: NodeId[],
    to: ListId,
    run: (answer: MoveAnswer) => void,
    { copy = false }: { copy?: boolean } = {},
  ): void {
    const from = ids.map((id) => listOf(this.nodes, id));
    const toPrivate = this.opensPrivately(to);
    // A copy is a new saved entry: nothing closes or opens again.
    const across = !copy && from.some((list) => this.opensPrivately(list) !== toPrivate);
    // From a saved list that opens privately into the private windows: nothing to reopen,
    // but saved entries become ones kept nowhere. Asked all the same.
    const keptNowhere =
      !copy && !across && to === PRIVATE_LIST && from.some((list) => list !== PRIVATE_LIST);
    const left = privateListsLeft(this.lists, from, to);
    const answer: MoveAnswer = { reopen: across, leave: left.length > 0 };
    const askMove = (across || keptNowhere) && !this.acrossNoAsk;
    const askLeave = answer.leave && !this.leaveNoAsk;
    if (!askMove && !askLeave) return run(answer);
    this.confirmAcross = {
      toPrivate,
      ephemeral: keptNowhere || (across && (to === PRIVATE_LIST || from.includes(PRIVATE_LIST))),
      reload: across,
      keptNowhere,
      leaving: left
        .filter((id) => id !== PRIVATE_LIST)
        .map((id) => this.listLabel(this.lists.find((l) => l.id === id) ?? { id, name: '' })),
      leavingPrivateWindows: left.includes(PRIVATE_LIST),
      copy,
      run: () => run(answer),
    };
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

  /**
   * The experiments switched on (Settings → Labs), and whether they are known yet: the
   * tree is drawn only then, so that a large tree is not first drawn whole and then again.
   */
  labs = $state<Labs>(labsOf(undefined));
  labsKnown = $state(false);

  /** Loads the settings and follows changes made on the settings page. */
  watchSettings(): void {
    this.watchLists();
    void labsSetting
      .getValue()
      .then((value) => (this.labs = labsOf(value)))
      // ignore: not readable: the experiments keep their defaults.
      .catch(() => undefined)
      .finally(() => (this.labsKnown = true));
    labsSetting.watch((value) => (this.labs = labsOf(value)));
    void listStatusSetting.getValue().then((value) => (this.listStatus = value));
    void collapsedListsSetting.getValue().then((value) => (this.collapsedLists = value));
    void nextOnCloseKnownSetting.getValue().then((value) => (this.nextOnCloseKnown = value));
    nextOnCloseKnownSetting.watch((value) => (this.nextOnCloseKnown = value));
    listStatusSetting.watch((value) => (this.listStatus = value));
    collapsedListsSetting.watch((value) => (this.collapsedLists = value));
    void clickModeSetting.getValue().then((mode) => (this.clickMode = mode));
    void windowLabelSetting.getValue().then((mode) => (this.windowLabel = mode));
    clickModeSetting.watch((mode) => (this.clickMode = mode));
    windowLabelSetting.watch((mode) => (this.windowLabel = mode));
    void partialWindowSetting.getValue().then((mode) => (this.partialWindow = mode));
    partialWindowSetting.watch((mode) => (this.partialWindow = mode));
    void searchModeSetting.getValue().then((mode) => (this.searchMode = mode));
    searchModeSetting.watch((mode) => (this.searchMode = mode));
    for (const [setting, key] of [
      [searchWordsSetting, 'searchWords'],
      [searchPageTextSetting, 'searchPageText'],
    ] as const) {
      void setting.getValue().then((on) => (this[key] = on));
      setting.watch((on) => {
        this[key] = on;
        this.pageTexts = undefined;
        this.prepareSearch(this.query);
      });
    }
  }

  connect(): void {
    if (this.panelWindowId === undefined) this.findPanelWindow();
    const port = browser.runtime.connect({ name: TREE_VIEW_PORT });
    this.port = port;
    port.onMessage.addListener((message: ToViewMessage) => this.receive(message));
    const heartbeat = setInterval(() => this.send({ type: 'ping' }), HEARTBEAT_INTERVAL_MS);
    port.onDisconnect.addListener(() => {
      clearInterval(heartbeat);
      this.port = undefined;
      setTimeout(() => this.connect(), RECONNECT_DELAY_MS);
    });
  }

  /** Shows a notice; a `transient` one closes by itself after a few seconds. */
  showNotice(
    message: string,
    {
      transient = false,
      action,
    }: { transient?: boolean; action?: { label: string; run: () => void } } = {},
  ): void {
    clearTimeout(this.noticeTimer);
    this.notice = message;
    this.noticeAction = action;
    if (transient) {
      this.noticeTimer = setTimeout(() => {
        if (this.notice === message) this.notice = undefined;
      }, NOTICE_SECONDS * 1000);
    }
  }

  send(message: FromViewMessage): void {
    this.panelFollow(message);
    // A plain copy: Firefox cannot send the proxies of reactive state (`$state`).
    this.port?.postMessage($state.snapshot(message));
  }

  /** Several messages as one step that undo takes back as a whole. */
  // --- The list in the side panel ------------------------------------------------

  /** Whether this view is the browser's side panel, which shows only its own window. */
  readonly panel = inSidePanel();
  /** The other computers' trees, read-only. */
  remotes = $state<RemoteTree[]>([]);
  /** Matches in read-only lists and other computers, after the own ones. */
  readonly remoteHitOrder = $derived(
    remoteHits(this.remotes, searchWords(this.query)).map((hit) => hit.key),
  );
  /** All matches, as Next and Previous go through them. */
  readonly allHits = $derived([...this.hitOrder, ...this.remoteHitOrder]);

  /** Windows open on other members of the room: node → their names. */
  openElsewhere = $state<Record<NodeId, string[]>>({});
  /** The browser window the side panel is in. */
  panelWindowId = $state<number | undefined>();

  /** Asks the browser which window the side panel is in. */
  private findPanelWindow(): void {
    if (!this.panel) return;
    void browser.windows
      .getCurrent()
      .then((window) => (this.panelWindowId = window.id))
      // ignore: unknown window: the side panel follows no window.
      .catch(() => undefined);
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

  sendBatch(label: string, messages: FromViewMessage[]): void {
    if (messages.length === 1) this.send(messages[0]!);
    else if (messages.length > 1) this.send({ type: 'batch', label, messages });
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
   * range from the anchor (`range`, Shift; with Ctrl added to the selection).
   */
  select(id: NodeId, { toggle = false, range = false } = {}): void {
    if (range && this.anchorId !== undefined) {
      if (!toggle) this.selection.clear();
      for (const rowId of rangeBetween(this.order, this.anchorId, id)) this.selection.add(rowId);
    } else if (toggle) {
      if (this.selection.has(id)) this.selection.delete(id);
      else this.selection.add(id);
      this.anchorId = id;
    } else {
      this.selection.clear();
      this.selection.add(id);
      this.anchorId = id;
    }
    this.focusId = id;
  }

  /** Replaces (or with `add`, extends) the selection, for example from the lasso. */
  selectAll(ids: Iterable<NodeId>, { add = false } = {}): void {
    if (!add) this.selection.clear();
    for (const id of ids) this.selection.add(id);
  }

  clearSelection(): void {
    this.selection.clear();
    this.anchorId = undefined;
  }

  /**
   * What an action on a row applies to: the whole selection (in view order, without nodes
   * inside other selected nodes) if the row is part of it, otherwise only the row.
   */
  targetsFor(id: NodeId): NodeId[] {
    const ids =
      !this.selection.has(id) || this.selection.size === 1
        ? [id]
        : outermost(this.nodes, inOrder(this.order, this.selection));
    // A tab in a split view goes with its partner.
    const partners = ids.flatMap((one) => this.splitPartners(one));
    return partners.length === 0
      ? ids
      : outermost(this.nodes, inOrder(this.order, new SvelteSet([...ids, ...partners])));
  }

  /** The other tabs in the same split view of Chrome. */
  splitPartners(id: NodeId): NodeId[] {
    const node = this.nodes.get(id);
    if (node?.type !== 'tab' || node.splitViewId === undefined || node.chromeTabId === null) {
      return [];
    }
    const window = windowOf(this.nodes, id)?.id;
    return [...this.nodes.values()].flatMap((other) =>
      other.type === 'tab' &&
      other.id !== id &&
      other.splitViewId === node.splitViewId &&
      windowOf(this.nodes, other.id)?.id === window
        ? [other.id]
        : [],
    );
  }

  /**
   * Like `targetsFor`, but for actions on each entry itself (open, close, delete): selected
   * tabs below a selected tab count, too (see `eachSelected`).
   */
  selectedFor(id: NodeId): NodeId[] {
    if (!this.selection.has(id) || this.selection.size === 1) return [id];
    return eachSelected(this.nodes, inOrder(this.order, this.selection));
  }

  /** Moves the keyboard focus to a row and puts the browser's focus on it, too. */
  focusRow(id: NodeId | undefined, { show = true } = {}): void {
    if (id === undefined) return;
    this.focusId = id;
    this.showFocus = show;
    queueMicrotask(() => rowElement(id)?.querySelector<HTMLElement>('.main')?.focus());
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

  /** Opens the saved ones among several nodes; a single node is opened like with `open`. */
  openMany(ids: NodeId[]): void {
    if (ids.length === 1) return this.open(ids[0]!);
    this.sendBatch(t.tree.undoOpen, openManyMessages(this.nodes, ids));
  }

  /** Closes the open ones among the nodes; they stay saved. */
  saveAndClose(ids: NodeId[]): void {
    const messages = saveAndCloseMessages(this.nodes, ids);
    this.sendBatch(t.tree.undoClosed(messages.length), messages);
  }

  delete(ids: NodeId[], { withChildren = false, skipNext = false } = {}): void {
    this.sendBatch(t.tree.undoDeleted(ids.length), deleteMessages(ids, { withChildren, skipNext }));
  }

  /** Whether an open tab is in a window that works through its tabs. */
  worksThrough(id: NodeId): boolean {
    return worksThrough(this.nodes, id);
  }

  /** The Delete key: open nodes are closed (and stay saved), saved ones are deleted. */
  closeOrDelete(ids: NodeId[]): void {
    this.sendBatch(t.tree.undoClosedOrDeleted(ids.length), closeOrDeleteMessages(this.nodes, ids));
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
   * Locks the windows among the nodes, or unlocks them if all of them are locked
   * already. Returns false if there is no window among them.
   */
  toggleLocked(ids: NodeId[]): boolean {
    const change = lockChange(this.nodes, ids);
    if (!change) return false;
    this.send(change.message);
    // A locked window is often one to work through tab by tab: offered once.
    const single = change.suggestNext;
    if (single !== undefined && !this.nextOnCloseKnown) {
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
    if (this.followActive && this.activeTabId === id) this.revealActive({ remember: false });
  }

  /** Asks the background for the active tab right now and shows it. */
  showActive(): void {
    this.send({ type: 'reveal-active' });
  }

  /**
   * Shows the active tab of the browser window used last: opens everything that hides it
   * (collapsed parents, a collapsed section, the archive, a search that does not find it),
   * selects it and scrolls it into the middle of the list.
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
    this.reveal(id, { remember });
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
    const current = this.focusId === undefined ? undefined : topLevelOf(this.nodes, this.focusId);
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
    const target = edgeTarget(this.nodes, ids, edge);
    if (target) this.moveMany(ids, target.targetId, target.position);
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

  /** The entries being moved with Ctrl+X, until a click places them. */
  moveIds = $state<NodeId[]>([]);

  /** Starts moving entries: they look as if dragged, and a click places them. */
  startMoving(ids: NodeId[]): void {
    if (ids.length === 0) return;
    this.contextMenu = undefined;
    this.moveIds = ids;
    this.dragIds = ids;
    this.dragAlone = false;
    this.showNotice(t.tree.moveModeNotice(ids.length), {
      action: { label: t.tree.moveModeCancel, run: () => this.cancelMoving() },
    });
  }

  cancelMoving(): void {
    if (this.moveIds.length === 0) return;
    this.moveIds = [];
    this.dragIds = [];
    this.dropTarget = undefined;
    if (this.noticeAction?.label === t.tree.moveModeCancel) this.notice = undefined;
  }

  /** Places the moving entries where the mark is, or next to the focus (Enter, Ctrl+V). */
  finishMoving(where: 'mark' | 'focus' = 'mark'): void {
    const target = where === 'mark' ? this.dropTarget : this.targetAtFocus();
    const ids = this.moveIds;
    this.cancelMoving();
    if (target && ids.length > 0) this.moveMany(ids, target.id, target.position);
  }

  /** For the keyboard: after the focused row, else into it, else after its window. */
  private targetAtFocus(): { id: NodeId; position: DropPosition } | undefined {
    const focus = this.focusId;
    const first = this.moveIds[0];
    if (focus === undefined || first === undefined || this.moveIds.includes(focus)) return;
    for (const [id, position] of [
      [focus, 'after'],
      [focus, 'inside'],
      [topLevelOf(this.nodes, focus), 'after'],
    ] as const) {
      if (id !== undefined && canMove(this.nodes, first, id, position)) return { id, position };
    }
    return undefined;
  }

  /** Collapses or expands all windows or all sections, as one undo step. */
  collapseAll(scope: CollapseScope, collapsed: boolean): void {
    this.send({ type: 'collapse-all', scope, collapsed });
  }

  /**
   * Shows an entry: opens everything that hides it (collapsed parents, a collapsed section,
   * the archive, a search that does not find it), selects it and scrolls it into the middle
   * of the list.
   */
  reveal(
    id: NodeId,
    { keepFocus = false, remember = true }: { keepFocus?: boolean; remember?: boolean } = {},
  ): void {
    if (remember) this.rememberSpot();
    if (this.filter && !this.filter.visible.has(id)) this.setSearch('', { now: true });
    let top: NodeId = id;
    for (let n = this.nodes.get(id); n && n.parentId !== null;) {
      const parent = this.nodes.get(n.parentId);
      if (parent && parent.type !== 'root' && parent.collapsed) {
        this.send({ type: 'set-collapsed', nodeId: parent.id, collapsed: false });
      }
      if (parent?.type === 'root') top = n.id;
      n = parent;
    }
    const section = sectionOf(this.nodes, top);
    if (section?.collapsed)
      this.send({ type: 'set-collapsed', nodeId: section.id, collapsed: false });
    const window = this.nodes.get(top);
    if (window?.type === 'window' && window.archivedAt !== undefined && !this.archiveOpen) {
      this.toggleArchive();
    }
    this.select(id);
    // The rows appear once the background confirms the expanding; wait for them.
    const scroll = (tries: number) => {
      const row = rowElement(id);
      // Rows stay in the page while hidden; wait until it is really shown.
      if (row && row.getBoundingClientRect().height > 0) {
        placeRow(id);
        if (keepFocus) this.focusId = id;
        else this.focusRow(id, { show: false });
      } else if (tries > 0) {
        setTimeout(() => scroll(tries - 1), 50);
      }
    };
    scroll(20);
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
      ),
    );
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
    this.showNotice(t.tree.addressesCopied(tabs.length), {
      transient: true,
    });
  }

  /**
   * Copies the nodes with everything below them as Markdown (see `toMarkdown`), which
   * reads well elsewhere and can be pasted back into the tree.
   */
  async copyTree(ids: NodeId[]): Promise<void> {
    if (ids.length === 0) return;
    await navigator.clipboard.writeText(toMarkdown(this.nodes, ids));
    this.showNotice(t.tree.entriesCopied(ids.length), {
      transient: true,
    });
  }

  /** The nodes with everything below them as a code to pass on. */
  async copyAsCode(ids: NodeId[]): Promise<void> {
    if (ids.length === 0) return;
    await navigator.clipboard.writeText(await encodeShareCode(toItems(this.nodes, ids)));
    this.showNotice(t.tree.codeCopied(ids.length), { transient: true });
  }

  /** Pastes a code, Markdown or a list of addresses below the current row. */
  paste(text: string): boolean {
    if (isShareCode(text)) {
      const rowId = this.focusId ?? this.anchorId;
      void decodeShareCode(text).then((items) => {
        if (!items || items.length === 0) this.showNotice(t.tree.codeDamaged);
        else this.send({ type: 'paste', items, rowId });
      });
      return true;
    }
    const items = parseMarkdown(text);
    if (items.length === 0) return false;
    this.send({ type: 'paste', items, rowId: this.focusId ?? this.anchorId });
    return true;
  }

  private receive(message: ToViewMessage): void {
    switch (message.type) {
      case 'snapshot': {
        // Replace the tree in place, so that a reconnect does not empty the view; only what
        // differs, so that thousands of unchanged rows are not drawn again.
        const { changed, gone } = snapshotChanges(this.nodes, message.nodes);
        for (const id of gone) this.forget(id);
        for (const node of changed) this.nodes.set(node.id, node);
        this.loaded = true;
        this.revealWaitingActive();
        break;
      }
      case 'patch':
        for (const node of message.upserts) this.nodes.set(node.id, node);
        for (const id of message.deletes) this.forget(id);
        this.revealWaitingActive();
        break;
      case 'notice':
        this.showNotice(message.message, { transient: message.transient });
        break;
      case 'backups':
        this.backups = message.backups;
        break;
      case 'undo-state':
        this.undoLabel = message.label;
        this.redoLabel = message.redoLabel;
        break;
      case 'reveal':
        this.quickListOpen = false;
        this.reveal(revealTarget(this.nodes, message.nodeId));
        break;
      case 'quick-list':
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
              run: () => this.send({ type: 'private-update', nodeId: sourceId, window: closed }),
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
      case 'remotes':
        this.remotes = message.remotes;
        break;
      case 'presence':
        this.openElsewhere = message.open;
        break;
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
        if (!again || message.reveal) this.waitingActive = undefined;
        if (message.reveal || (this.followActive && message.nodeId && !again)) {
          // Following on its own is no jump to come back from.
          this.revealActive({ remember: Boolean(message.reveal), following: !message.reveal });
        }
        break;
      }
      case 'diagnostics': {
        // A one-off value for the file name, not state.
        // eslint-disable-next-line svelte/prefer-svelte-reactivity
        const stamp = new Date(message.data.createdAt)
          .toISOString()
          .slice(0, 16)
          .replace(/[-:T]/g, '');
        downloadJson(message.data, `tab-bat-diagnose-${stamp}.json`);
        this.showNotice(t.tree.diagnosticsSaved, { transient: true });
        break;
      }
    }
  }

  /** Drops a deleted node, also from the selection. */
  private forget(id: NodeId): void {
    this.nodes.delete(id);
    this.selection.delete(id);
    if (this.anchorId === id) this.anchorId = undefined;
    if (this.focusId === id) this.focusId = undefined;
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

/** The entry on the top level that holds an entry (itself if it is on the top level). */
function topLevelOf(nodes: ReadonlyMap<NodeId, TreeNode>, id: NodeId): NodeId | undefined {
  for (let node = nodes.get(id); node; node = nodes.get(node.parentId ?? '')) {
    if (node.parentId === ROOT_ID) return node.id;
  }
  return undefined;
}

/**
 * The virtual tree (Settings → Labs) has only the rows near the view in the page; it brings
 * a row into the page when asked, and tells where a row is that is not.
 */
export interface VirtualRows {
  /** Puts the row into the page (at its place, wherever that is); whether it is a row. */
  materialize(id: NodeId): boolean;
  /** Where the row's top is, from the top of the view (estimated if it is not drawn). */
  rowTop(id: NodeId): number | undefined;
}

let virtualRows: VirtualRows | undefined;

/** The virtual tree, while it is shown. */
export function setVirtualRows(rows: VirtualRows | undefined): void {
  virtualRows = rows;
}

function findRow(id: NodeId): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(id)}"]`);
}

/** The row of an entry in the page; the virtual tree puts it there first if needed. */
function rowElement(id: NodeId): HTMLElement | null {
  const row = findRow(id);
  if (row || !virtualRows?.materialize(id)) return row;
  return findRow(id);
}

/** Where a row's top is in the view, without bringing it into the page. */
function rowTop(id: NodeId): number | undefined {
  const row = findRow(id);
  if (row) return row.getBoundingClientRect().top;
  return virtualRows?.rowTop(id);
}

/** Scrolls a row into view, if it is not in view already. */
function scrollToRow(id: NodeId): void {
  const row = rowElement(id);
  if (!row) return;
  const rect = row.getBoundingClientRect();
  if (rect.top >= 0 && rect.bottom <= window.innerHeight) return;
  placeRow(id);
}

/**
 * Scrolls the list to a row: a window near the top with a little above it in view,
 * a tab together with its window if it fits, else into the middle (see scrollDelta).
 */
function placeRow(id: NodeId): void {
  const row = rowElement(id);
  if (!row) return;
  const box = row.getBoundingClientRect();
  const windowRow = row
    .closest('li.window-item')
    ?.querySelector<HTMLElement>(':scope > .row')
    ?.getBoundingClientRect();
  const delta = scrollDelta({
    viewTop: document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0,
    viewBottom: window.innerHeight,
    row: { top: box.top, bottom: box.bottom },
    windowRow: windowRow ? { top: windowRow.top } : undefined,
    stickyHeight: WINDOW_HEAD_HEIGHT,
  });
  window.scrollBy(0, delta);
}

/** The first row of the list that is fully in view, below the toolbar, and where it is. */
function topVisibleRow(): { id: NodeId; top: number } | undefined {
  const toolbar =
    document.querySelector('.toolbar-area, .search')?.getBoundingClientRect().bottom ?? 0;
  for (const row of document.querySelectorAll<HTMLElement>('main .row[data-id]')) {
    const rect = row.getBoundingClientRect();
    if (rect.height > 0 && rect.top >= toolbar) return { id: row.dataset.id!, top: rect.top };
  }
  return undefined;
}
