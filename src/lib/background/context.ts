/**
 * What the parts of the background share: the tree and its database once loaded, what
 * the settings say, and what Tab-Bat itself is doing to the browser right now (so that the
 * events it causes are not taken for the user's). `startTracker` makes one and wires the
 * browser's events to the parts; a test makes one with fakes.
 */
import type { ToViewMessage } from '../messages';
import type { PrivateCloseMode } from '../private-windows';
import type { MoveIntoSavedMode } from '../settings';
import type { TreeStore } from '../storage/db';
import type { OpenedPrivately } from '../tree/opened-privately';
import { Reopened } from '../tree/reopened';
import type { BrowserWindow, TreeSync } from '../tree/sync';
import type { NodeId } from '../tree/types';
import type { Commit } from './commit';
import type { ListsController } from './lists-controller';
import type { WindowLink } from './log-context';
import type { RemoteTree, SyncEngine } from './sync-engine';
import type { Timer } from './time-limit';

/**
 * The private windows that opened for saved windows of normal ones, as the browser opens every
 * window privately: kept with the private windows (`private-windows-controller.ts`).
 */
export interface OpenedInstead {
  of(nodeId: NodeId): Promise<{ windowId: number; opened: OpenedPrivately[] } | undefined>;
  note(nodeId: NodeId, windowId: number, opened: OpenedPrivately[]): Promise<void>;
}

export interface BackgroundState {
  /** The tree with its sync, and its database: there once the start loaded them. */
  sync: TreeSync;
  store: TreeStore;
  /** Sync with the other computers; set up once the tree is loaded. */
  syncEngine?: SyncEngine;
  /** Tabs Tab-Bat moved itself, so that they do not pull their own tabs along again. */
  following: Set<number>;
  /** The tab in front per window, as the browser said last: where Ctrl+T came from. */
  inFront: Map<number, number>;
  /** The tab Tab-Bat is opening a new tab below right now (Chrome leaves out the opener). */
  openingBelow?: number;
  /** Whether Tab-Bat is opening a tab at the end of a window right now: it stays there. */
  openingAtEnd: boolean;
  /** While the browser follows the room: new tabs are not placed as if opened here. */
  mirroring: boolean;
  /** Saved tabs Tab-Bat is opening right now: they are not placed as if opened here. */
  openingSaved: number;
  /** Tabs Tab-Bat closes itself (the sync, private windows): they open no next tab. */
  quietTabs: Set<number>;
  /**
   * Windows that went with their last open tab and open again with the next in a moment:
   * window → that next tab. Only shown in the views (`next-opening`), never stored.
   */
  nextOpening: Map<NodeId, NodeId>;
  /** Windows that close because their tabs went into a saved window, with their nodes. */
  movedAway: Map<number, NodeId>;
  /**
   * Those of `movedAway` that were merged into another window: with nothing left in them they go
   * when they close, whatever marks they still have.
   */
  mergedAway: Set<NodeId>;
  /** The browser window in front, as the browser said last. */
  focusedWindowId?: number;
  /** The active tab the views were told of last. */
  reportedActiveTab?: string;
  /** What tells a window of one page the browser brings back (see `reopened.ts`). */
  reopened: Reopened;
  /** Saved windows the browser opened in private windows of its own accord; set at the start. */
  openedInstead?: OpenedInstead;
  /** Members of a room: windows open on the others, as last read. */
  openOnOthers: Map<NodeId, string[]>;
  /** From the settings. */
  moveIntoSaved: MoveIntoSavedMode;
  /** Whether to say that a tab is in the target window already (`older-one.ts`). */
  sayAlreadyThere: boolean;
  arrangeTabStrip: boolean;
  newTabBelow: boolean;
  /** Open windows of a room follow the tab in front elsewhere. */
  mirrorActive: boolean;
  /** From how many tabs opening at once the view asks first. */
  openWarning: number;
  privateClose: PrivateCloseMode;
}

/** A fresh state, before the start: nothing loaded, the settings' defaults. */
export function newState(
  defaults: Pick<BackgroundState, 'moveIntoSaved' | 'openWarning'>,
): BackgroundState {
  return {
    sync: undefined as unknown as TreeSync,
    store: undefined as unknown as TreeStore,
    following: new Set(),
    inFront: new Map(),
    reopened: new Reopened(),
    openingAtEnd: false,
    mirroring: false,
    openingSaved: 0,
    quietTabs: new Set(),
    nextOpening: new Map(),
    movedAway: new Map(),
    mergedAway: new Set(),
    openOnOthers: new Map(),
    sayAlreadyThere: true,
    arrangeTabStrip: false,
    newTabBelow: false,
    mirrorActive: false,
    privateClose: 'discard',
    ...defaults,
  };
}

/** How the parts read the browser's windows. */
export interface WindowReader {
  /** One window with its tabs, or undefined if it is gone or not tracked. */
  window(windowId: number): Promise<BrowserWindow | undefined>;
  /** All tracked windows. */
  allWindows(): Promise<BrowserWindow[]>;
}

export interface NoticeOptions {
  /** It only confirms something. */
  transient?: boolean;
  /**
   * Said of what the queue's task does right now, which did not work or only in part: after a
   * move whose small window is closed, it must be seen (see `unseen-notices.ts`).
   */
  outcome?: 'failed' | 'partly';
}

export interface Background {
  state: BackgroundState;
  commit: Commit;
  lists: ListsController;
  read: WindowReader;
  /** Ends getting titles and closes its tabs (`title-run.ts`), as all windows are about to close. */
  endTitles(): Promise<void>;
  log(kind: string, data?: Record<string, unknown>): void;
  notify(message: string, options?: NoticeOptions): void;
  broadcast(message: ToViewMessage): void;
  /** For the tree window only; waits for it while it opens. */
  toTreeWindow(message: ToViewMessage): void;
  /** A message for the side panel of a browser window; one that is opening gets it then. */
  toPanel(windowId: number, message: ToViewMessage): void;
  /** Brings the tree window up (opens it if needed). */
  showTreeWindow(): Promise<unknown>;
  /** The other computers, the read-only lists. */
  allRemotes(): RemoteTree[];
  /** Which browser window each open window node is linked to, for the log. */
  windowLinks(): WindowLink[];
  /** The timer for time limits on browser calls (`time-limit.ts`); without it, the real one. */
  timer?: Timer;
  /**
   * Writes the diagnostic log at once instead of a moment later, for steps after which the
   * browser may quit before the log's timer runs.
   */
  flushLog?: () => Promise<void>;
  /** Drops the page texts kept for pages now in a private list (`PageTexts.dropPrivate`). */
  dropPrivateTexts(): Promise<unknown>;
  /**
   * Keeps which windows "Save all and quit" saved, for the next start (`session-start.ts`), in
   * place of those kept before; none clears them.
   */
  keepSavedAtQuit(nodeIds: readonly NodeId[]): Promise<void>;
}

/**
 * How long a closed window waits before it is really treated as closed by the user.
 * When the browser shuts down, it ends the extension well within this time.
 */
export const WINDOW_CLOSE_GRACE_MS = 2000;
