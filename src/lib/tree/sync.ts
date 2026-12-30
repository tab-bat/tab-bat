import {
  archiveSurplus,
  holdsKept,
  intoArchive,
  isFavoriteGroup,
  isKeptIn,
  emptiedArchived,
  keptNoLonger,
} from './archive';
import { closingOutcome, goingTabs } from './closing';
import { ghostClosing, ghostPrint, isGhost, KEPT_FROM_ARCHIVE } from './ghost';
import type { PastedItem } from './markdown';
import { isBlankPage, isNewTabPage } from './new-tab';
import { fitToOrder, longestIncreasing } from './fit-order';
import { pinnedFirst } from './pinned-first';
import { collapseChanges, type CollapseScope } from './navigation';
import { canContain, canMove, placeAt, placeBelow, windowOf, type DropPosition } from './rules';
import { newWindowIndex, sectionBlock, sectionDropIndex } from './sections';
import { openingTabs, opensWith } from './open-window';
import { canKeepInList, staysWhenClosed } from './start-windows';
import { groupLists, listOf, listTop, settleLists, topLevelOf } from './lists';
import { linkTarget } from './link-targets';
import { isWebUrl } from './openable';
import { matchOpened, type OpenedPrivately } from './opened-privately';
import { isAddressTitle } from './address-title';
import {
  listPrivacy,
  notInList,
  privateInNormalList,
  putBack,
  windowFits,
  type ListPrivacy,
  type WindowInList,
} from './private-list';
import { pairReopened, Reopened, type ClosedWindow } from './reopened';
import type { NewNode, Tree } from './tree';
import { pairSplit } from './split';
import {
  CLOSE_ANSWER_MS,
  CLOSE_LOOK_MS,
  openShape,
  type AskedTab,
  type AskedToClose,
  type CloseWish,
  type StayedOpen,
} from './still-open';
import {
  markOnFront,
  markOnOpening,
  readOnOpening,
  settleMarks,
  type MarkChange,
} from './reading-mark';
import {
  pairByPinned,
  pairByPinnedIntoPrivate,
  isPrivateForSure,
  mayBecome,
  pairIntoPrivate,
  pairWindows,
  tabsOnTheWay,
  unclearWindows,
  LAST_OPEN_MIN,
  type LastOpenRule,
  type MatchWindow,
  type PinnedMatchWindow,
} from './window-match';
import {
  canBeFavorite,
  isArchivedWindow,
  isOpen,
  MAIN_LIST,
  OPEN_TAB_STATES,
  PRIVATE_LIST,
  ROOT_ID,
  SECTION_COLORS,
  type GroupNode,
  type ListId,
  type NodeId,
  type NoteNode,
  type SectionColor,
  type SeparatorNode,
  type TabNode,
  type TreeNode,
  type WindowNode,
  type WindowState,
} from './types';
import type { WindowBounds } from '../screen';

export type { DropPosition } from './rules';

/** The parts of a browser tab that the tree cares about. */
export interface BrowserTab {
  id: number;
  windowId: number;
  url: string;
  title: string;
  favIconUrl?: string;
  pinned: boolean;
  active: boolean;
  /** The tab this one was opened from, if the browser knows it. */
  openerTabId?: number;
  /** The tab group the tab is in; -1 or undefined for none. */
  groupId?: number;
  /** When the tab was last used, if the browser says. */
  lastAccessed?: number;
  /** Chrome's split view: tabs side by side share this; -1 or undefined for none. */
  splitViewId?: number;
  /** Plays sound, and is muted. */
  audible?: boolean;
  muted?: boolean;
  /** Unloaded: in the tab strip, but its page is not in memory until it comes to the front. */
  discarded?: boolean;
  /** Firefox: the container it lives in (see `container.ts`). */
  container?: string;
}

/** A tab group of a browser window. */
export interface BrowserGroup {
  id: number;
  title?: string;
  color: SectionColor;
  collapsed: boolean;
}

/** What the browser has to do so that its tab groups match the tree (see `groupPlan`). */
export interface GroupPlan {
  /** Tabs to take out of their group. */
  ungroup: number[];
  /** Tabs to put into an existing browser group. */
  join: { groupId: number; tabIds: number[] }[];
  /** Saved groups with open tabs, which need a new browser group; link it with `linkGroup`. */
  create: {
    groupNodeId: NodeId;
    tabIds: number[];
    title: string;
    color: SectionColor;
    collapsed: boolean;
  }[];
}

/** A browser window with its tabs in tab strip order. */
export interface BrowserWindow {
  id: number;
  tabs: BrowserTab[];
  state?: WindowState | 'minimized';
  bounds?: WindowBounds;
  /** The window's tab groups; leave out where the browser has none. */
  groups?: BrowserGroup[];
  /** A private (incognito) window. */
  incognito?: boolean;
  /** A popup window (the browser's type `popup`); leave out for a normal one. */
  popup?: boolean;
}

/** A saved window that took over a browser window of only its pinned tabs (`pairByPinned`). */
export interface PinnedTakeOver {
  windowNodeId: NodeId;
  /** The browser tabs of blank pages beside the pinned ones when it was taken over. */
  blankTabIds: number[];
}

export type RestorePlan =
  | { kind: 'window'; windowNodeId: NodeId; tabs: TabNode[] }
  | {
      kind: 'tab';
      chromeWindowId: number;
      /** The open window's node. */
      windowNodeId: NodeId;
      /**
       * The group the tab is in, if any: the browser opens the tab outside any group,
       * so the caller then brings the window's groups in line (`groupPlan`), before the tree
       * follows the browser.
       */
      groupNodeId?: NodeId;
      tab: TabNode;
      /**
       * The open tabs right after and before this one in the tree, if any. The browser's
       * tab order can differ from the tree (nested tabs), so the new tab goes next to these.
       */
      nextTabId?: number;
      previousTabId?: number;
    };

/** What the browser has to close after nodes were deleted from the tree. */
export interface DeleteResult {
  windowIds: number[];
  tabIds: number[];
  /** The deleted nodes that were open, in tree order. */
  reopen: NodeId[];
}

/** What the browser has to do after a node moved in the tree. */
export type MoveResult =
  | { kind: 'none' }
  /** Move these tabs (in this order) into the window, next to the given neighbours. */
  | {
      kind: 'move-tabs';
      tabIds: number[];
      windowId: number;
      sameWindow: boolean;
      nextTabId?: number;
      previousTabId?: number;
    }
  /** Close these tabs; they are saved in the tree already. */
  | { kind: 'close-tabs'; tabIds: number[] }
  /** Open this saved window with these tabs, which stay open (keepOpen). */
  | { kind: 'open-window'; windowNodeId: NodeId; tabIds: number[] };

export interface SyncOptions {
  newId?: () => NodeId;
  now?: () => number;
  /** How many closed windows the archive keeps. 0 removes closed windows right away. */
  archiveSize?: number;
  /**
   * The list a window goes into that the browser opened: the list of the window it
   * came from, else the default list. Without a browser window: where pasted things go.
   */
  listForNewWindow?: (windowId?: number) => ListId;
  /** The order of the lists, to keep their entries together on the top level. */
  listOrder?: () => ListId[];
  /** A list's own archive size; undefined: the archive size for all. */
  archiveSizeOf?: (listId: ListId) => number | undefined;
  /**
   * The lists active here: an entry of another list never stays in the tree, where nothing
   * would show it (an imported backup, a deleted list); it goes to the fallback list.
   */
  activeLists?: () => ListId[];
  /**
   * What is private (see `ListPrivacy`): whose windows are private windows, which list is
   * never stored (a closed window of it is gone), and whose entries never go into a normal
   * list. Without it, only the private windows are private.
   */
  privacy?: ListPrivacy;
  /** Where new private windows go. */
  listForPrivateWindow?: () => ListId;
  /** Whether a window is known to be private from before the background slept. */
  isPrivateWindow?: (windowId: number) => boolean;
  /**
   * A new browser window is held back (see `TreeSync.holdsBack`): the caller reads it again
   * with `syncWindow` after `HOLD_SETTLE_MS`, so that it is decided.
   */
  onHeldBack?: (windowId: number) => void;
  /** A window held back is in the tree now, as a new one or as a saved one that came back. */
  onDecided?: (windowId: number) => void;
  /**
   * The caller is about to close this browser window, whose entry is saved or gone already: it
   * reads it again with `syncWindow` after `CLOSE_LOOK_MS`, as it may stay open.
   */
  onClosing?: (windowId: number) => void;
  /** What the browser's events said of new tabs, and the windows closed lately (`adoptReopened`). */
  reopened?: Reopened;
  /**
   * The browser brought back a window whose close is not finished yet: the caller finishes it
   * (`finishClosingOf`) as a step of its own and then reads `windowId` again, so that undo of
   * what was recognized finds the saved window closed.
   */
  onReopenedClosing?: (nodeId: NodeId, windowId: number) => void;
  /**
   * Labs on this device: whether the reading mark of a window worked tab by tab follows the
   * tab in front (`markOnFront`). Asked each time; without it, it does not.
   */
  marksFollowFront?: () => boolean;
}

/** What "Move to the archive" did (`TreeSync.moveToArchive`). */
export interface MovedToArchive {
  /** The windows that went to the archive. */
  archived: NodeId[];
  /** The windows that stayed as they are: the archive of their list keeps fewer. */
  full: NodeId[];
  /** How many of the entries given cannot go to the archive (`canArchive`), not yet there. */
  others: number;
  /** Browser windows to close now: they are saved in the tree already. */
  windowIds: number[];
  /** The windows that were open: undo opens them again. */
  reopen: NodeId[];
  /** How many of the oldest windows the archive deleted to keep its size. */
  dropped: number;
}

/** How long a held back window has to show the same tabs to be decided (`holdsBack`). */
export const HOLD_SETTLE_MS = 1000;

/** A new browser window that may be one of a private list, not in the tree yet (`holdsBack`). */
interface HeldBack {
  since: number;
  /** Its tabs and their addresses when read last, and since when they are these. */
  shape: string;
  changedAt: number;
  read: BrowserWindow;
  /** Held since the start's matching: matched by its rules once decided. */
  atStart: boolean;
  /** To be decided now, as it is. */
  now?: boolean;
  /** The list it goes into as a new window, chosen when it came. */
  listId: ListId;
  /** When it came to the front meanwhile. */
  focusedAt?: number;
  /** Its tabs Tab-Bat put below another meanwhile, with that other tab (`nestUnder`). */
  nested: [tabId: number, parentTabId: number][];
}

/** Archive size that keeps every closed window. */
export const UNLIMITED_ARCHIVE = -1;

export const DEFAULT_ARCHIVE_SIZE = 20;

/**
 * What undo puts back for a node, from its version before the step, right after it and now:
 * the fields the step changed as they were before it, every other field as it is now. A node
 * the step made or removed, or one gone since, gets its whole earlier version (or none).
 */
export function fieldsUndone(
  before: TreeNode | null,
  after: TreeNode | null,
  now: TreeNode | undefined,
): TreeNode | null {
  if (before === null || after === null || now === undefined || now.type !== before.type) {
    return before;
  }
  const next = new Map(Object.entries(now));
  const fields = new Map(Object.entries(before));
  const then = new Map(Object.entries(after));
  for (const key of new Set([...fields.keys(), ...then.keys()])) {
    const value = fields.get(key);
    if (JSON.stringify(value) === JSON.stringify(then.get(key))) continue;
    if (key === 'children')
      next.set(key, childrenUndone(before.children, after.children, now.children));
    else if (value === undefined) next.delete(key);
    else next.set(key, value);
  }
  return Object.fromEntries(next) as unknown as TreeNode;
}

/**
 * What undo makes of a list of children (the top level of all lists, a window's entries)
 * that a step changed, from the list before the step, right after it and now: only the
 * step's own changes are taken back, on the list as it is now.
 *
 * - The entries the step moved go back to their place before it: each right after the
 *   entry that was before it then (else before the one that was after it). Which ones the
 *   step moved: those outside the longest run that kept its order through the step.
 * - Every earlier entry that is gone now (taken out by the step, or gone since) gets its old
 *   place the same way, for the case that the undo brings it back; what the step put in goes.
 * - Which of two entries that changed places counts as moved is the longest run's choice;
 *   their order comes back either way, only an entry that came since between them may end
 *   up on either side.
 * - Everything else keeps its place of now: an entry that came since, and the order of
 *   entries the step did not move, changed since here or on another device.
 */
export function childrenUndone(
  before: readonly NodeId[],
  after: readonly NodeId[],
  now: readonly NodeId[],
): NodeId[] {
  const wasBefore = new Set(before);
  const wasAfter = new Set(after);
  const isNow = new Set(now);
  const position = new Map(before.map((id, i) => [id, i]));
  const kept = new Set(
    longestIncreasing(
      after.filter((id) => wasBefore.has(id)),
      (id) => position.get(id)!,
    ),
  );
  /**
   * Put back at its old place: moved by the step and still here, or gone now (taken out by the
   * step, or gone since). One that the undo does not bring back, or that hangs elsewhere now,
   * `repair` takes out again: it keeps only children that name this parent.
   */
  const back = new Set(
    before.filter((id) => !isNow.has(id) || (wasAfter.has(id) && !kept.has(id))),
  );
  const result = now.filter((id) => !back.has(id) && (wasBefore.has(id) || !wasAfter.has(id)));
  const placed = new Set(result);
  for (const [i, id] of before.entries()) {
    if (!back.has(id)) continue;
    let at = -1;
    for (let j = i - 1; j >= 0 && at < 0; j--) {
      if (placed.has(before[j]!)) at = result.indexOf(before[j]!) + 1;
    }
    for (let j = i + 1; j < before.length && at < 0; j++) {
      if (placed.has(before[j]!)) at = result.indexOf(before[j]!);
    }
    result.splice(at < 0 ? result.length : at, 0, id);
    placed.add(id);
  }
  return result;
}

/**
 * An earlier version of a node with what the browser has of it now, if it is the same open
 * tab: undo takes back what the user changed, never where the tab went since (its address,
 * title, icon, pinned, in front). With the old address, the next reconcile took it for
 * another page and split it in two.
 */
function withBrowserPart(earlier: TreeNode | null, now: TreeNode | undefined): TreeNode | null {
  if (earlier?.type !== 'tab' || now?.type !== 'tab') return earlier;
  if (earlier.chromeTabId === null || earlier.chromeTabId !== now.chromeTabId) return earlier;
  const next: TabNode = { ...earlier };
  for (const key of BROWSER_TAB_FIELDS) {
    if (now[key] === undefined) delete next[key];
    else Object.assign(next, { [key]: now[key] });
  }
  return next;
}

/**
 * An earlier version of a node, open as it is now: its browser id and what the browser has of
 * it. A tab stays in the window it is open in (`stays`).
 */
function withOpenPart(earlier: TreeNode, now: TreeNode, stays: boolean): TreeNode {
  if (earlier.type === 'window' && now.type === 'window') {
    const next: WindowNode = { ...earlier, chromeWindowId: now.chromeWindowId };
    delete next.archivedAt;
    if (now.closingSince === undefined) delete next.closingSince;
    else next.closingSince = now.closingSince;
    return next;
  }
  if (earlier.type === 'group' && now.type === 'group') {
    return { ...earlier, chromeGroupId: now.chromeGroupId };
  }
  if (earlier.type === 'tab' && now.type === 'tab') {
    const open = withBrowserPart({ ...earlier, chromeTabId: now.chromeTabId }, now)!;
    return stays ? { ...open, parentId: now.parentId } : open;
  }
  return earlier;
}

/** The fields of an open tab that the browser decides (see `updateTabProps`). */
const BROWSER_TAB_FIELDS = [
  'url',
  'title',
  'favIconUrl',
  'pinned',
  'active',
  'lastAccessed',
  'splitViewId',
  'audible',
  'muted',
  'discarded',
  'awaitsPage',
] as const satisfies readonly (keyof TabNode)[];

/**
 * Whether a browser tab still shows the entry's page: the same address, or none known because
 * the tab is unloaded (Chrome at times reports no address for a tab it unloaded right after
 * opening it). An unknown address is not another page.
 */
export function showsEntry(nodeUrl: string, tab: Pick<BrowserTab, 'url' | 'discarded'>): boolean {
  return tab.url === nodeUrl || (tab.discarded === true && tab.url === '');
}

/**
 * The address, title and icon an open tab shows in the tree. A title that only shows the
 * address (see `isAddressTitle`), or none at all, is not the page's own: the entry keeps its
 * title while the tab shows the entry's address (a page still loading or without a title, or
 * unloaded before its page came in). A tab that is unloaded tells nothing new when the browser
 * has nothing (a tab opened without loading never loaded its page: Chrome reports an empty
 * title, turned into the address, no icon, and at times not even the address), so the entry
 * keeps what it had; its title also when the address the browser reports differs from the
 * entry's (a redirect, or an address the browser writes another way). A loaded tab at another
 * address shows another page: its title counts, even a bare address.
 */
export function tabLook(
  node: Pick<TabNode, 'url' | 'title' | 'favIconUrl'>,
  tab: Pick<BrowserTab, 'url' | 'title' | 'favIconUrl' | 'discarded'>,
): { url: string; title: string; favIconUrl?: string } {
  const url = tab.discarded ? tab.url || node.url : tab.url;
  const ownTitle = tab.title !== '' && !isAddressTitle(tab.title, url);
  const keepTitle = !ownTitle && (tab.discarded === true || node.url === url);
  const title = keepTitle ? node.title || tab.title : tab.title;
  if (!tab.discarded || node.url !== url) return { url, title, favIconUrl: tab.favIconUrl };
  return { url, title, favIconUrl: tab.favIconUrl ?? node.favIconUrl };
}

/** Whether the browser reports a tab without an address of its own yet (Firefox, loading). */
function reportsNoAddress(url: string): boolean {
  return url === '' || url === 'about:blank';
}

/**
 * How an entry Tab-Bat opened a tab for looks while that tab has no address of its own yet
 * (`awaiting`): Firefox reports a tab it just created as `about:blank` (or empty) until its
 * page starts to load, and may say so in an update or in a
 * read of the window. Meanwhile the entry keeps its address, title and icon: taken over and
 * saved, a close in that moment would keep a blank page instead of the page, and a window of
 * such tabs would count as one of new tabs only. Otherwise as `tabLook`.
 */
export function lookWhileOpening(
  node: Pick<TabNode, 'url' | 'title' | 'favIconUrl'>,
  tab: Pick<BrowserTab, 'url' | 'title' | 'favIconUrl' | 'discarded'>,
  awaiting: boolean,
): { url: string; title: string; favIconUrl?: string } {
  if (awaiting && reportsNoAddress(tab.url)) {
    return { url: node.url, title: node.title, favIconUrl: node.favIconUrl };
  }
  return tabLook(node, tab);
}

/**
 * Keeps the tree in line with the windows and tabs that are open in the browser.
 *
 * It only works on plain data and never calls browser APIs itself, so the background
 * script decides what to query and this class decides what that means for the tree.
 */
export class TreeSync {
  private readonly tabNodes = new Map<number, NodeId>();
  private readonly windowNodes = new Map<number, NodeId>();
  private readonly groupNodes = new Map<number, NodeId>();
  /**
   * Windows and tabs the browser opened recently that the tree did not know, with the time.
   * Another program (Tabs Outliner, the browser's "reopen closed window") may be opening
   * something the tree has saved; for a short while, such windows and tabs are matched to
   * saved ones (see `syncWindow` and `tabUpdated`).
   */
  private readonly freshWindows = new Map<NodeId, number>();
  /**
   * Tab-Bat's own windows besides the Tab-Bat window (its small window of the browser's
   * menus), by browser id: never windows of the tree (`ownWindow`).
   */
  private readonly ownWindows = new Set<number>();
  private readonly freshTabs = new Map<NodeId, number>();
  /**
   * Saved tabs Tab-Bat is opening itself, with the time (`expectTab`). Only these may take
   * a new browser tab with their address (`savedTwin`): the browser may report the tab
   * before Tab-Bat links it, or its address only later. A tab the user opens by hand with
   * the address of a saved entry is a tab of its own; it never takes the entry over.
   */
  private readonly openingTabs = new Map<NodeId, number>();
  /**
   * Saved entries linked to a tab Tab-Bat opened for them (see `lookWhileOpening`), with the
   * time the tab first showed an address of its own, or `null` while it has shown none. Until
   * then a blank report of the tab keeps the entry's address, title and icon, however long
   * the page takes: ended by time alone, a slow page would be saved as a blank one. From
   * then on for `FRESH_MS` more: Firefox hands each event the tab as it was when it fired,
   * and one queued before the page came may be handled after a read that saw it. Those that
   * have shown none carry `awaitsPage`, by which a woken background goes on waiting
   * (`reconcile`); the timed rest is in memory only.
   */
  private readonly awaitingAddress = new Map<NodeId, number | null>();
  /**
   * Browser tabs whose entry let go of them recently, with that entry and the time, oldest
   * first: an entry let go because its tab looked gone may still get the tab that replaced
   * it (see `tabReplaced`).
   */
  private readonly unlinkedTabs = new Map<number, { nodeId: NodeId; at: number }>();
  /**
   * Entries `syncWindow` made for a browser tab it did not know, with that tab and the time,
   * oldest first. Kept through a reconcile, unlike `freshTabs`: only such an entry, still
   * linked to the same tab, is a double that may go when another entry takes the tab (see
   * `giveUpTab`).
   */
  private readonly madeForTabs = new Map<NodeId, { tabId: number; at: number }>();
  /**
   * Browser tabs whose close was reported recently, with the time, oldest first. A read of
   * the window right after (Firefox lists a tab while it is still closing) must not bring
   * such a tab back as a new entry; the browser does not give its ids again in a session.
   */
  private readonly closedTabs = new Map<number, { at: number }>();
  /** Saved windows that took over an open window since the last `takeAdopted`. */
  private adopted: NodeId[] = [];
  /** Browser windows held back, by their id (see `holdsBack`). */
  private readonly heldBack = new Map<number, HeldBack>();
  /** Browser windows that were held back and are decided: not held again. */
  private readonly decided = new Set<number>();
  /** Browser windows Tab-Bat opened itself: what they are is known (`openedByUs`). */
  private readonly ours = new Set<number>();
  /** The windows "Save all and quit" saved right before this session (see `onePageIsEnough`). */
  private savedAtQuit: ReadonlySet<NodeId> = new Set();
  /** The reconcile running now is the first of a new session, or the one on waking. */
  private starting: 'session' | 'waking' | undefined;
  /** Held back windows are going into the tree as they are (`admitHeldBack`). */
  private admitting = false;
  /** The same for windows of private lists that took over a new window of another list. */
  private adoptedPrivately: NodeId[] = [];
  /**
   * Saved windows that took over a browser window showing only their pinned tabs
   * (`pairByPinned`) since the last `takeTakenByPinned`, with the browser tabs of blank pages
   * that window showed then: for a window worked tab by tab, its next tab opens in their place.
   */
  private takenByPinned: PinnedTakeOver[] = [];
  /**
   * Browser windows Tab-Bat is closing itself (saved or deleted). Until the browser reports
   * them gone, a late event for one of them must not bring it back as a new window, which
   * would then take over the saved window again and end in the archive. One still there after
   * `CLOSE_LOOK_MS` stays open: it comes back (`takeBackStaying`).
   */
  private readonly closingByUs = new Map<number, AskedToClose>();
  /** Windows that stayed open, for an answer that comes later (`noteLateAnswer`). */
  private readonly stayed = new Map<number, StayedOpen>();
  /** What windows closing now become, by their entry, with their `closingSince` (`lateWish`). */
  private readonly lateWishes = new Map<NodeId, { wish: StayedOpen['wish']; since: number }>();
  /** The entries of the windows that stayed open, until told (`takeStayedOpen`). */
  private readonly stayedOpen = new Map<number, NodeId>();
  /** Browser tabs closed and kept a moment ago: their pages may ask as well. */
  private readonly askedTabs = new Map<number, AskedTab>();
  /** What the browser said of each window last: private or not (`windowSeen`). */
  private readonly kinds = new Map<number, boolean>();
  /** Windows that go to the private windows if they are private (`keepApart`). */
  private readonly apart = new Set<number>();
  /** Private windows let go of (`checkKinds`), until told (`takeLetGo`). */
  private letGo: WindowInList[] = [];
  private readonly newId: () => NodeId;
  private readonly now: () => number;

  constructor(
    readonly tree: Tree,
    options: SyncOptions = {},
  ) {
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.now = options.now ?? Date.now;
    this.archiveSize = options.archiveSize ?? DEFAULT_ARCHIVE_SIZE;
    this.listForNewWindow = options.listForNewWindow ?? (() => MAIN_LIST);
    this.listOrder = options.listOrder ?? (() => []);
    this.activeLists = options.activeLists;
    this.archiveSizeOf = options.archiveSizeOf ?? (() => undefined);
    this.privacy = options.privacy ?? listPrivacy(() => []);
    this.listForPrivateWindow = options.listForPrivateWindow ?? (() => PRIVATE_LIST);
    this.isPrivateWindow = options.isPrivateWindow ?? (() => false);
    this.onHeldBack = options.onHeldBack;
    this.onDecided = options.onDecided;
    this.onClosing = options.onClosing;
    this.reopened = options.reopened ?? new Reopened(this.now);
    this.onReopenedClosing = options.onReopenedClosing;
    this.marksFollowFront = options.marksFollowFront ?? (() => false);
    this.rebuildIndexes();
  }

  private readonly onHeldBack: ((windowId: number) => void) | undefined;
  private readonly onDecided: ((windowId: number) => void) | undefined;
  private readonly onClosing: ((windowId: number) => void) | undefined;
  private readonly reopened: Reopened;
  private readonly onReopenedClosing: ((nodeId: NodeId, windowId: number) => void) | undefined;
  private readonly privacy: ListPrivacy;
  private readonly listForPrivateWindow: () => ListId;
  private readonly isPrivateWindow: (windowId: number) => boolean;
  private readonly marksFollowFront: () => boolean;

  /**
   * The browser said whether a window is private, with a read of it or with an event of a tab in
   * it: before anything of that is taken into the tree.
   */
  windowSeen(windowId: number, incognito: boolean): void {
    this.kinds.set(windowId, incognito);
    const nodeId = this.windowNodes.get(windowId);
    if (nodeId !== undefined && incognito) this.checkKinds([this.tree.require(nodeId)]);
  }

  /**
   * If this window is private, it goes to the private windows, whichever list new ones go into
   * (`listForPrivateWindow`): the user asked for a normal one, or it stays open as its page is not
   * saved, and is told that nothing of it is stored.
   */
  keepApart(windowId: number): void {
    this.apart.add(windowId);
  }

  /**
   * A tab said whether it is private, before anything of it is taken in: its window, and its own
   * entry, which may be in another window, by the rule of `checkKinds`.
   */
  tabSeen(tabId: number, windowId: number, incognito: boolean): void {
    this.windowSeen(windowId, incognito);
    const nodeId = this.tabNodes.get(tabId);
    if (nodeId !== undefined && incognito && !this.isPrivateNode(nodeId)) this.unlinkTab(nodeId);
  }

  /**
   * A private window is never followed as a window of a list that does not open privately
   * (decision 0002): its entry becomes a saved window as it is now, and the window counts as
   * closed by Tab-Bat (`takeLetGo`: the caller closes it once the entry is stored). Looks at the
   * tree as it is, not at what changed, so it holds however the link or the list came about: for
   * one window whenever it is read (on waking, all are), and before every save for all.
   */
  checkKinds(nodes: readonly TreeNode[] = this.tree.childrenOf(ROOT_ID)): void {
    const links = nodes.flatMap((n) =>
      n.type === 'window' && n.chromeWindowId !== null && n.closingSince === undefined
        ? [{ nodeId: n.id, windowId: n.chromeWindowId, listId: listOf(this.tree.map, n.id) }]
        : [],
    );
    const kind = (id: number) => this.kinds.get(id) ?? (this.isPrivateWindow(id) || undefined);
    const found = privateInNormalList(links, kind, this.privacy);
    if (found.length === 0) return;
    for (const link of found) {
      const elsewhere = this.tree
        .childrenOf(ROOT_ID)
        .some(
          (n) => n.type === 'window' && n.id !== link.nodeId && n.chromeWindowId === link.windowId,
        );
      // In the tree by its own kind already (an undo linked the entry again): it stays open.
      if (elsewhere) this.letGoOfWindow(link.nodeId);
      else {
        this.keepApart(link.windowId);
        this.saveWindow(link.nodeId);
        this.letGo.push(link);
      }
    }
    this.rebuildIndexes();
  }

  /** The windows `checkKinds` let go of since the last call. */
  takeLetGo(): WindowInList[] {
    return this.letGo.splice(0);
  }

  /**
   * Whether everything open in a window that is being closed is in its saved entries: a page it
   * went on to that the tree did not take in would be gone with it.
   */
  savedAsOpen(read: BrowserWindow): boolean {
    const before = this.closingByUs.get(read.id)?.before;
    if (!before) return false;
    const pages = new Map(
      [...before.values()].flatMap((n) => (n.type === 'tab' ? [[n.chromeTabId, n.url]] : [])),
    );
    return read.tabs.every((tab) => {
      const url = pages.get(tab.id);
      return (url !== undefined && showsEntry(url, tab)) || isBlankPage(tab.url);
    });
  }

  /** A window that was to close stays open after all: it is followed again, by its own kind. */
  leaveOpen(read: BrowserWindow): void {
    const asked = this.closingByUs.get(read.id);
    if (asked && this.takeBackStaying(read, asked, { atOnce: true })) this.followWindow(read);
  }

  /** Whether a node's windows are private windows. */
  private isPrivateNode(nodeId: NodeId): boolean {
    return this.privacy.opensPrivately(listOf(this.tree.map, nodeId));
  }

  /**
   * Whether one window may take over another's entries: within one list, or between two
   * normal lists. Never out of or into a private list or the private windows, as the entries
   * would cross into a list that is stored, synced or sealed differently.
   */
  private mayJoin(a: NodeId, b: NodeId): boolean {
    const from = listOf(this.tree.map, a);
    const to = listOf(this.tree.map, b);
    return from === to || (!this.privacy.keptPrivate(from) && !this.privacy.keptPrivate(to));
  }

  /**
   * Whether a window is one of a private list whose windows are normal windows. The browser
   * brings such a window back as it does any other, so it has to find its entry: but only by
   * the exact rules (`pairIntoPrivate`), as no other window may get into the list.
   */
  private comesBackPrivate(windowNodeId: NodeId): boolean {
    const listId = listOf(this.tree.map, windowNodeId);
    return this.privacy.keptPrivate(listId) && !this.privacy.opensPrivately(listId);
  }

  private readonly activeLists: (() => ListId[]) | undefined;
  private readonly archiveSizeOf: (listId: ListId) => number | undefined;

  /** How many closed windows a list's archive keeps. */
  private sizeOf(listId: ListId): number {
    const own = this.archiveSizeOf(listId);
    if (own === undefined) return this.archiveSize;
    return own < 0 ? UNLIMITED_ARCHIVE : Math.floor(own);
  }

  private readonly listForNewWindow: (windowId?: number) => ListId;
  private readonly listOrder: () => ListId[];

  /**
   * Keeps the lists in order: every entry on the top level has its list, and the
   * entries of each list stand together. Run after every change.
   */
  normalizeLists(fallback: ListId = this.listForNewWindow()): void {
    const active = this.activeLists?.();
    settleLists(this.tree, fallback, active && active.length > 0 ? new Set(active) : undefined);
    groupLists(this.tree, this.listOrder());
  }

  /**
   * Tab by tab: the reading marks the changes since the last save took away move on in the
   * same step (`settleMarks`): a marked tab deleted, moved out of its window or pinned; one
   * that leaves its window or is pinned leaves its queue as well. Run
   * before a save of this device's own changes; not for what came from elsewhere (the device
   * that made it moved the mark) nor for undo (which puts the marks back itself).
   */
  settleReadingMarks(): void {
    this.applyMarks(settleMarks(this.tree.pendingChanges().previous, this.tree.map));
  }

  /**
   * Windows in the archive that the changes since the last save took the last name or mark
   * from are the newest there (`keptNoLonger`), in the same step. As for the reading marks: not
   * for what came from elsewhere (that device sends the time with it) nor for undo.
   */
  settleArchiveTimes(): void {
    for (const id of keptNoLonger(this.tree.pendingChanges().previous, this.tree.map)) {
      this.tree.update<WindowNode>(id, { archivedAt: this.now() });
    }
  }

  /** Applies changes of the reading mark (`reading-mark.ts`) and of the queue (`queue.ts`). */
  private applyMarks(changes: readonly MarkChange[]): void {
    for (const { id, ...fields } of changes) {
      if (this.tree.get(id)?.type !== 'tab') continue;
      this.tree.update<TabNode>(id, fields);
    }
  }

  /**
   * Changes of the reading mark and the queue worked out on the tree as it is now ("Open this
   * tab next" and the other entries of "Queue ›", `queueChanges`; tab by tab switched on,
   * `markOnSwitchOn`).
   */
  setReadingMarks(changes: readonly MarkChange[]): void {
    this.applyMarks(changes);
  }

  /**
   * Whether a browser window may be one worked tab by tab: it is, or the tree does not know it
   * yet (a window still being matched or held back).
   */
  mayWorkTabByTab(windowId: number): boolean {
    const nodeId = this.windowNodes.get(windowId);
    if (nodeId === undefined) return true;
    const node = this.tree.get(nodeId);
    return node?.type === 'window' && Boolean(node.nextOnClose);
  }

  /**
   * Labs "the reading mark follows the tab in front": the tab in front of the browser window
   * takes the mark now, as `markOnFront` decides (nothing with the experiment off). The
   * background asks a moment after the front changed, so that quick switches write the mark once.
   */
  frontTakesMark(windowId: number): void {
    const nodeId = this.windowNodes.get(windowId);
    if (nodeId !== undefined) this.markFront(nodeId);
  }

  /** `frontTakesMark` for a window of the tree; also as it ends, before what it keeps is decided. */
  private markFront(windowNodeId: NodeId): void {
    this.applyMarks(markOnFront(this.tree.map, windowNodeId, this.marksFollowFront()));
  }

  /**
   * An archived window that this device's changes since the last save left empty (its last
   * tab dragged out or deleted) goes in the same step (`emptiedArchived`): it would only stand
   * there empty. Undo brings it back with what was in it. One that is kept by itself (moved
   * there with its name, for one) stays, as it does in the list. As for the marks: not for what
   * came from elsewhere, where a window can be empty for a round until its entries are back.
   * `step`: for undo and redo, the entries they put back: a window that comes back into the
   * archive while its entries stay open elsewhere.
   */
  dropEmptiedArchived(
    step: ReadonlyMap<NodeId, TreeNode | null> = this.tree.pendingChanges().previous,
  ): void {
    for (const id of emptiedArchived(step, this.tree.map)) {
      this.tree.remove(id);
    }
  }

  private archiveSize: number;

  /** Changes how many closed windows the archive keeps and drops the ones beyond. */
  setArchiveSize(size: number): void {
    this.archiveSize = size < 0 ? UNLIMITED_ARCHIVE : Math.floor(size);
    this.pruneArchive();
  }

  /**
   * Undoes a step by putting back the nodes as they were before it (see
   * `TreeChanges.previous`). Tabs and windows that are no longer open in the browser come
   * back as saved nodes; the caller can open them again. `lists`: the list each node was in
   * (see `TreeChanges.lists`), so that nothing lands in another list. `listsAfter`: the list
   * each node was in right after the step: an entry whose list changed since, by something
   * that was not this step (a list taken over the open windows, the confirmed move), stays
   * in the list it is in now; undo changes an entry's list only to take back the step's own
   * move. `after.nodes`: each node right after the step: of a node still there, only the
   * fields the step changed go back, so that what changed since (from another device, from
   * the browser) stays.
   */
  undo(
    previous: Map<NodeId, TreeNode | null>,
    lists: ReadonlyMap<NodeId, ListId> = new Map(),
    after: {
      lists?: ReadonlyMap<NodeId, ListId>;
      nodes?: ReadonlyMap<NodeId, TreeNode | null>;
      /** Tabs that go back to their earlier window also when they were opened anew since. */
      goesBack?: ReadonlySet<NodeId>;
      /** Tabs the step opened that stay open where they are (`Undoable.opened`). */
      staysOpen?: ReadonlySet<NodeId>;
      /** What was open and is closed for this undo or redo, without what it opens again. */
      closed?: ReadonlySet<NodeId>;
      /**
       * Entries that go back whole, as `previous` has them, with nothing they became since: over
       * the line between private windows and lists.
       */
      whole?: ReadonlySet<NodeId>;
    } = {},
  ): void {
    const listsAfter = after.lists ?? new Map<NodeId, ListId>();
    // Taken back or done again: what a window that stayed open was to become counts no more.
    for (const [windowId, { nodeIds }] of this.stayed) {
      if ([...previous.keys()].some((id) => nodeIds.has(id))) this.stayed.delete(windowId);
    }
    for (const id of previous.keys()) this.lateWishes.delete(id);
    /** What the step put into the archive, not opened from there before it. */
    const archived = new Set(
      [...previous].flatMap(([id, before]) =>
        before?.type === 'window' &&
        before.archivedAt === undefined &&
        before.fromArchive === undefined &&
        isArchivedWindow(after.nodes?.get(id) ?? undefined)
          ? [id]
          : [],
      ),
    );
    /**
     * Opened from the archive before the step. Its close for this redo took the print away, and
     * as the step left that as it was, `fieldsUndone` does not bring it back.
     */
    const wasGhost = new Set(
      [...previous].flatMap(([id, before]) =>
        before?.type === 'window' && this.archivesWhenClosed(before) ? [id] : [],
      ),
    );
    previous = new Map(
      [...previous].map(([id, before]) => [
        id,
        after.nodes?.has(id) && !after.whole?.has(id)
          ? fieldsUndone(before, after.nodes.get(id) ?? null, this.tree.get(id))
          : before,
      ]),
    );
    /** The browser id a node is linked to, as `tab:12`, or undefined. */
    const browserKey = (node: TreeNode | null | undefined): string | undefined => {
      if (node?.type === 'tab' && node.chromeTabId !== null) return `tab:${node.chromeTabId}`;
      if (node?.type === 'window' && node.chromeWindowId !== null) {
        return `window:${node.chromeWindowId}`;
      }
      if (node?.type === 'group' && node.chromeGroupId !== null) {
        return `group:${node.chromeGroupId}`;
      }
      return undefined;
    };
    const holderOf = (key: string): NodeId | undefined => {
      const [kind, value] = key.split(':') as [string, string];
      const index =
        kind === 'tab' ? this.tabNodes : kind === 'window' ? this.windowNodes : this.groupNodes;
      return index.get(Number(value));
    };
    /**
     * Whether a node may have its earlier browser id back: it still holds it, or the node
     * holding it now gets an earlier version without it from this same undo (the step had
     * handed the browser id over, for example from an open window to an imported one).
     */
    const mayKeep = (id: NodeId, key: string) => {
      const holder = holderOf(key);
      if (holder === id) return true;
      return (
        holder !== undefined && previous.has(holder) && browserKey(previous.get(holder)) !== key
      );
    };
    /** Browser ids that nodes get back from this undo. */
    const reclaimed = new Set(
      [...previous].flatMap(([id, node]) => {
        const key = browserKey(node);
        return key !== undefined && mayKeep(id, key) ? [key] : [];
      }),
    );

    /**
     * Whether a node still there is open by now under another browser id than the step knew:
     * it was closed and came back since (a window reopened with Ctrl+Shift+T). The undo
     * leaves it open where it is, else the browser's window would come back as a new one.
     */
    const openedSince = (id: NodeId, node: TreeNode | null): TreeNode | undefined => {
      const now = this.tree.get(id);
      const current = browserKey(now);
      if (now === undefined || current === undefined || reclaimed.has(current)) return undefined;
      const key = browserKey(node);
      // A tab group open now, a saved heading before: a tab opened in it since may keep it open,
      // and would else come in below a second heading.
      if (now.type === 'group' && key === undefined) return now;
      const lost = key !== undefined && !mayKeep(id, key);
      const since =
        after.staysOpen?.has(id) ||
        (after.nodes?.has(id) && browserKey(after.nodes.get(id)) !== current);
      return lost || (since && key !== current) ? now : undefined;
    };

    const adjusted = new Map<NodeId, TreeNode | null>();
    for (const [id, node] of previous) {
      const key = browserKey(node);
      const opened = node === null ? undefined : openedSince(id, node);
      if (node !== null && opened !== undefined) {
        // In the window it is open in, unless this undo takes that (or its group) away.
        const parent = opened.parentId === null ? undefined : this.tree.get(opened.parentId);
        const parentStays =
          after.goesBack?.has(id) !== true &&
          parent !== undefined &&
          (previous.get(parent.id) !== null || isOpen(parent));
        adjusted.set(id, withOpenPart(node, opened, parentStays));
      } else if (key !== undefined && !mayKeep(id, key)) {
        // Closed in the meantime: it comes back as a saved node.
        if (node?.type === 'tab') {
          adjusted.set(id, {
            ...node,
            chromeTabId: null,
            active: false,
            ...OPEN_TAB_STATES,
          });
        } else if (node?.type === 'window') {
          adjusted.set(id, { ...node, chromeWindowId: null, closingSince: undefined });
        } else if (node?.type === 'group') {
          // `groupPlan` makes a new browser group for the open tabs.
          adjusted.set(id, { ...node, chromeGroupId: null });
        }
      } else if (
        node === null &&
        this.tree.get(id) &&
        isOpen(this.tree.require(id)) &&
        !after.closed?.has(id)
      ) {
        // Never remove something that is open in the browser, unless the browser id goes
        // back to another node. What was closed for this counts as closed: in a private window
        // it is not saved first, so it still looks open here.
        const current = browserKey(this.tree.require(id));
        if (current === undefined || !reclaimed.has(current)) continue;
        adjusted.set(id, null);
      } else {
        adjusted.set(id, withBrowserPart(node, this.tree.get(id)));
      }
    }
    // A window that comes back closed never comes back as one from the archive: the
    // `reconcile` after an undo would send it back there (`settleGhosts`) and prune the
    // archive for it, deleting an older window only because an undo ran. Undo opens it
    // again, if at all, as a normal window.
    for (const [id, node] of adjusted) {
      if (node?.type === 'window' && node.chromeWindowId === null && node.fromArchive) {
        const rest: WindowNode = { ...node };
        delete rest.fromArchive;
        adjusted.set(id, rest);
      }
    }
    // The list each entry has to be in after the undo, and where those there now are.
    const wanted = new Map<NodeId, ListId>();
    const before = new Map<NodeId, TreeNode | null>();
    for (const [id, node] of adjusted) {
      const then = lists.get(id);
      const current = this.tree.get(id);
      before.set(id, current ?? null);
      if (node === null) continue;
      if (!current) {
        if (then !== undefined) wanted.set(id, then);
        continue;
      }
      const now = listOf(this.tree.map, id);
      const after = listsAfter.get(id) ?? now;
      wanted.set(id, then !== undefined && then !== after && now === after ? then : now);
    }
    this.tree.restore(adjusted, lists);
    this.keepLists(wanted, before);
    this.settleArchived(previous, archived, wasGhost, after.closed);
    this.rebuildIndexes();
  }

  /**
   * The archive mark of the windows an undo or redo puts back (`undone`: what it puts back).
   * - Open by now: never in the archive, which would delete it one day. It is as if it had been
   *   opened from there: closed, it goes back.
   * - Closed by this redo (`closed`), and opened from the archive before the undo (`wasGhost`;
   *   one that stays in the list by itself only if the step says so): there again.
   * - Put there by the step (`archived`) and opened from there since: one that stays
   *   in the list by itself does not count as from the archive any more. Any other goes there when
   *   it closes anyway, and only as from the archive it goes whole, with its saved tabs.
   */
  private settleArchived(
    undone: ReadonlyMap<NodeId, TreeNode | null>,
    archived: ReadonlySet<NodeId>,
    wasGhost: ReadonlySet<NodeId>,
    closed: ReadonlySet<NodeId> = new Set(),
  ): void {
    for (const [id, back] of undone) {
      const node = this.tree.get(id);
      if (back?.type !== 'window' || node?.type !== 'window') continue;
      const listId = listOf(this.tree.map, id);
      if (this.privacy.neverStored(listId)) {
        if (node.archivedAt !== undefined) {
          this.tree.update<WindowNode>(id, { archivedAt: undefined });
        }
      } else if (back.archivedAt !== undefined && node.chromeWindowId !== null) {
        const fromArchive = node.fromArchive ?? ghostPrint((each) => this.tree.get(each), id);
        this.tree.update<WindowNode>(id, { archivedAt: undefined, fromArchive });
      } else if (
        closed.has(id) &&
        node.chromeWindowId === null &&
        (this.archivesWhenClosed(back) ||
          (wasGhost.has(id) && !staysWhenClosed(this.tree.map, node))) &&
        this.sizeOf(listId) !== 0
      ) {
        this.tree.update<WindowNode>(id, this.inArchiveNow());
      } else if (archived.has(id) && staysWhenClosed(this.tree.map, node)) {
        this.tree.update<WindowNode>(id, { fromArchive: undefined });
      }
    }
  }

  /** Whether a window came from the archive, and nothing the user did since keeps it out. */
  private archivesWhenClosed({ fromArchive }: WindowNode): boolean {
    return fromArchive !== undefined && fromArchive !== KEPT_FROM_ARCHIVE;
  }

  /**
   * After an undo: every entry that is not in the list `wanted` says goes back into it, with
   * what is below it, where it was before the undo (`before`) or into a "found again" window
   * of that list. A few rounds: putting one back can take along what is below it.
   */
  private keepLists(
    wanted: ReadonlyMap<NodeId, ListId>,
    before: ReadonlyMap<NodeId, TreeNode | null>,
  ): void {
    let last = '';
    for (let round = 0; round < 10; round++) {
      const found = notInList(wanted, this.tree.map);
      const seen = JSON.stringify(found);
      if (found.length === 0 || seen === last) return;
      last = seen;
      putBack(this.tree, found, before, { id: () => this.newId(), now: this.now() });
    }
  }

  private rebuildIndexes(): void {
    this.tabNodes.clear();
    this.windowNodes.clear();
    this.groupNodes.clear();
    // An entry taken away (an undo) waits no more; one back with the same id starts anew.
    for (const nodeId of [...this.awaitingAddress.keys()]) {
      const node = this.tree.get(nodeId);
      if (node?.type !== 'tab' || node.chromeTabId === null) this.awaitingAddress.delete(nodeId);
    }
    for (const node of this.tree.all()) {
      if (node.type === 'tab' && node.chromeTabId !== null) {
        this.tabNodes.set(node.chromeTabId, node.id);
      } else if (node.type === 'window' && node.chromeWindowId !== null) {
        this.windowNodes.set(node.chromeWindowId, node.id);
      } else if (node.type === 'group' && node.chromeGroupId !== null) {
        this.groupNodes.set(node.chromeGroupId, node.id);
      }
    }
  }

  /**
   * Aligns the whole tree with the browser when the background script starts.
   *
   * Within one browser session, browser ids stay valid. They are still only trusted if they
   * point at the same page. Windows whose closing was pending are finished first.
   *
   * In a new browser session (`newSession`), old ids mean nothing. The windows that were
   * open when the browser ended are matched to the restored windows by their tab URLs, so
   * names and saved tabs carry over. Windows that find no match become saved windows.
   */
  /**
   * `waking`: the background woke up in the same browser session. Tab ids are still
   * the same tabs then: a tab keeps its node whatever its address is now (it navigated while
   * the background slept), and what is gone now keeps its link for the event that says so
   * (closed while asleep: the handler then deletes or archives it as usual). What has no
   * such event left is dropped a moment later by `dropStaleLinks`. `savedAtQuit`: in a new
   * session, the windows "Save all and quit" saved at the end of the last one. `broughtBack`: in
   * a new session, entries put back after a crash: the tree does not know whether they were open.
   * `linkedHere`: every link was made in this browser session and followed since (an undo), so an
   * open window or tab stays its entry whatever address either has: its page may load at this moment
   * (Firefox says `about:blank` until then). Never after a browser start, where ids prove nothing.
   */
  reconcile(
    windows: BrowserWindow[],
    {
      newSession = false,
      waking = false,
      savedAtQuit = [],
      broughtBack = new Set(),
      linkedHere = false,
    }: {
      newSession?: boolean;
      waking?: boolean;
      linkedHere?: boolean;
      savedAtQuit?: Iterable<NodeId>;
      broughtBack?: ReadonlySet<NodeId>;
    } = {},
  ): void {
    if (newSession) {
      this.heldBack.clear();
      this.decided.clear();
      this.ours.clear();
      this.closingByUs.clear();
      this.stayed.clear();
      this.stayedOpen.clear();
      this.lateWishes.clear();
      this.askedTabs.clear();
      this.kinds.clear();
      this.apart.clear();
      this.savedAtQuit = new Set(savedAtQuit);
    }
    for (const id of [...this.heldBack.keys()]) {
      if (!windows.some((w) => w.id === id)) this.heldBack.delete(id);
    }
    this.starting = newSession ? 'session' : waking ? 'waking' : undefined;
    // In a new session the old ids mean nothing: a new tab may get one of them.
    if (newSession) this.closedTabs.clear();
    // What is open at this point was open before; it is not being opened by someone else.
    this.reconciling = true;
    try {
      this.reconcileInner(
        windows.filter((w) => !this.ownWindows.has(w.id)),
        newSession,
        waking,
        broughtBack,
        linkedHere,
      );
      this.settleGhosts();
    } finally {
      this.reconciling = false;
      this.starting = undefined;
    }
    this.freshWindows.clear();
    this.freshTabs.clear();
    // In a new session the old ids mean nothing: a new tab may get one of them.
    if (newSession) {
      this.unlinkedTabs.clear();
      this.madeForTabs.clear();
    }
  }

  private reconciling = false;

  private reconcileInner(
    windows: BrowserWindow[],
    newSession: boolean,
    waking: boolean,
    broughtBack: ReadonlySet<NodeId>,
    linkedHere: boolean,
  ): void {
    if (newSession) {
      this.reconcileNewSession(windows, broughtBack);
      return;
    }

    this.finishPendingClosings();
    const browserTabs = new Map(windows.flatMap((w) => w.tabs.map((t) => [t.id, t])));
    // Entries whose tab the browser has nowhere: closed, or replaced by a tab with a new id
    // whose event is still to come.
    const missing = [...this.tabNodes]
      .filter(([tabId]) => !browserTabs.has(tabId))
      .map(([, nodeId]) => nodeId);

    for (const [tabId, nodeId] of [...this.tabNodes]) {
      const node = this.tree.require(nodeId) as TabNode;
      const browserTab = browserTabs.get(tabId);
      if (waking) {
        if (!browserTab) continue;
        // The background slept while the entry waited for its tab's address: it waits on. Any
        // other tab that is blank now went to a blank page meanwhile, and its entry follows it.
        if (node.awaitsPage) this.awaitingAddress.set(nodeId, null);
      } else if (
        !browserTab ||
        (!linkedHere && !this.showsOrAwaits(nodeId, node.url, browserTab))
      ) {
        this.unlinkTab(nodeId);
      }
    }

    for (const [windowId, nodeId] of [...this.windowNodes]) {
      const browserWindow = windows.find((w) => w.id === windowId);
      if (waking && !browserWindow) continue;
      // Still open, though the undo took the entry of its only tab elsewhere.
      if (linkedHere && browserWindow) continue;
      const stillHasOwnTab = browserWindow?.tabs.some((tab) => {
        const tabNodeId = this.tabNodes.get(tab.id);
        return tabNodeId !== undefined && this.windowOf(tabNodeId) === nodeId;
      });
      // A window the browser still has, whose tabs it has nowhere, keeps its entry: the
      // browser may have replaced them (Chrome unloading the window's only tab), and the new
      // tab then goes into this entry, where `tabReplaced` finds the old one.
      const awaitsItsTabs =
        browserWindow !== undefined && missing.some((id) => this.windowOf(id) === nodeId);
      if (!stillHasOwnTab && !awaitsItsTabs) this.unlinkWindow(nodeId);
    }

    // Groups not read (the browser refused, or has none) are unknown, not gone: their links
    // stay as they are.
    if (windows.every((w) => w.groups !== undefined)) {
      const browserGroups = new Set(windows.flatMap((w) => w.groups!.map((g) => g.id)));
      for (const [groupId, nodeId] of [...this.groupNodes]) {
        if (!browserGroups.has(groupId)) this.unlinkGroup(nodeId);
      }
    }

    for (const browserWindow of windows) this.syncWindow(browserWindow);
  }

  /**
   * Links to tabs and windows that are gone, kept on waking for their events: once
   * those had their time, what is still linked to nothing is saved as after a restart.
   */
  dropStaleLinks(windows: BrowserWindow[]): void {
    const tabs = new Set(windows.flatMap((w) => w.tabs.map((t) => t.id)));
    // The windows first: one that just closed remembers which of its tabs were open.
    for (const [windowId, nodeId] of [...this.windowNodes]) {
      if (windows.some((w) => w.id === windowId)) continue;
      // It ended unseen (the background was not running): Labs, the tab in front keeps the mark.
      this.markFront(nodeId);
      this.unlinkWindow(nodeId);
    }
    for (const [tabId, nodeId] of [...this.tabNodes]) {
      if (!tabs.has(tabId)) this.unlinkTab(nodeId);
    }
    this.settleGhosts();
  }

  /**
   * Takes every link to the browser away, as a new browser session does before matching:
   * for when the browser's windows could not be read at a start that may be a new session,
   * whose ids would hit other entries. Everything open becomes saved, nothing is deleted.
   */
  unlinkAll(): void {
    for (const nodeId of [...this.windowNodes.values()]) {
      // The browser ended without its close reaching the tree: Labs, as on a close
      // (`windowRemoved`), the tab in front keeps the mark.
      this.markFront(nodeId);
      this.unlinkWindow(nodeId);
    }
    // They closed in a session before this one.
    this.reopened.forgetClosings();
    for (const nodeId of [...this.tabNodes.values()]) this.unlinkTab(nodeId);
    for (const nodeId of [...this.groupNodes.values()]) this.unlinkGroup(nodeId);
    this.unlinkedTabs.clear();
    this.madeForTabs.clear();
  }

  private reconcileNewSession(windows: BrowserWindow[], broughtBack: ReadonlySet<NodeId>): void {
    // Brought back after a crash, and the browser restored a tab with its address: open then.
    const restored = new Set(windows.flatMap((w) => w.tabs.map((tab) => tab.url)));
    const wasOpen = (n: TabNode) =>
      n.chromeTabId !== null || (broughtBack.has(n.id) && restored.has(n.url));
    // Everything that was open when the browser ended, with the tabs it had open then.
    const wereOpen = [...this.windowNodes.values()].map((windowNodeId) => ({
      windowNodeId,
      tabs: this.tree
        .descendantsOf(windowNodeId)
        .filter((n): n is TabNode => n.type === 'tab' && wasOpen(n)),
    }));
    this.unlinkAll();

    const used = { windows: new Set<number>(), nodes: new Set<NodeId>() };
    // Those may pair also when they held only a new tab: the same window coming back (#284).
    this.matchRestoredWindows(windows, wereOpen, used, { blankPairs: true });

    this.matchClosed(
      windows.filter((w) => !w.incognito),
      used,
      (id) => !wereOpen.some((c) => c.windowNodeId === id),
    );

    for (const browserWindow of windows) this.syncWindow(browserWindow);
  }

  /**
   * The start's passes after the windows open when the browser ended, for normal windows:
   * also for one held back since (`holdsBack`), once its addresses are known. `keep`: which
   * closed windows the passes by pages weigh.
   */
  private matchClosed(
    normal: BrowserWindow[],
    used: { windows: Set<number>; nodes: Set<NodeId> },
    keep: (id: NodeId) => boolean = () => true,
  ): void {
    // A window can already count as closed although the browser restores it: when the
    // browser (or the computer) shut down slowly enough for the grace period to end, the
    // window became a saved or archived one. Such windows are matched by all their tabs,
    // and by those that were open when they closed (what the browser brings back).
    // Never a private window: the browser does not restore those, so one open now was open
    // before (an extension update), and a saved window of a list that opens privately whose
    // tabs it shares by half would take in its other tabs, stored in that list from then on.
    const saved = this.tree
      .childrenOf(ROOT_ID)
      .filter(
        (n): n is WindowNode =>
          n.type === 'window' && n.chromeWindowId === null && !used.nodes.has(n.id) && keep(n.id),
      )
      .map((n) => ({
        windowNodeId: n.id,
        tabs: this.tree.descendantsOf(n.id).filter((t): t is TabNode => t.type === 'tab'),
      }));
    // Those of a private list only by exactly their pages, and first: half the pages would
    // let a window of a normal list into the private one, and the other way round.
    this.matchIntoPrivate(normal, used);
    // One with tabs without an address yet that may be a private list's is left for later.
    normal = normal.filter((w) => !this.awaitsAddresses(w));
    // By the tabs open at close only with two pages in common at least: one page that was
    // open (a start page) proves nothing about which window it is.
    this.matchRestoredWindows(
      normal,
      saved.filter((c) => !this.privacy.keptPrivate(listOf(this.tree.map, c.windowNodeId))),
      used,
      { lastOpenRule: 'two' },
    );

    // Firefox brings back the pinned tabs of the last window that closed, beside a new tab,
    // also without the last session: one page in common, which the passes above do not take.
    // Exactly the pinned tabs of one saved window, all open when it closed, and nothing else
    // telling, are taken as that window (`pairByPinned`). Never a private window, as above.
    this.takeOverByPinned(
      normal.filter((w) => !used.windows.has(w.id)),
      used,
    );
  }

  /** Whether the start leaves a window for later (see `holdsBack`). */
  private awaitsAddresses(window: BrowserWindow): boolean {
    const held = this.heldBack.get(window.id);
    if (this.starting !== 'session' && held?.atStart !== true) return false;
    if (held && this.now() - held.since >= TreeSync.FRESH_MS) return false;
    return window.tabs.some(hasNoAddressYet) && this.mayBePrivate(window);
  }

  /**
   * The start's pass for the closed windows of private lists whose windows are normal ones:
   * each is linked to the restored window that shows exactly its pages (`pairIntoPrivate`).
   */
  private matchIntoPrivate(
    windows: BrowserWindow[],
    used: { windows: Set<number>; nodes: Set<NodeId> },
  ): void {
    const { own, normal } = this.savedForPrivate((id) => !used.nodes.has(id));
    const pairs = pairIntoPrivate(
      windows
        .filter((w) => !used.windows.has(w.id))
        .map((w) => ({
          key: w,
          urls: w.tabs.map((t) => t.url),
          unknown: w.tabs.filter(hasNoAddressYet).length,
        })),
      own,
      normal(),
      { minPages: (id) => this.fewestPages(id) },
    );
    for (const { open: browserWindow, saved: windowNodeId } of pairs) {
      this.linkRestored(browserWindow, { windowNodeId, tabs: this.tabsOf(windowNodeId) }, used);
      this.adoptedPrivately.push(windowNodeId);
    }
  }

  /**
   * How many different pages it takes at a start to know a private list's window by them. One
   * page (the browser's start page) proves nothing, except for a window that "Save all and
   * quit" saved right before, which the browser is about to bring back; never for one in the
   * archive.
   */
  private fewestPages(windowNodeId: NodeId): number {
    const node = this.tree.get(windowNodeId);
    const atQuit = this.savedAtQuit.has(windowNodeId);
    return atQuit && node?.type === 'window' && node.archivedAt === undefined ? 1 : LAST_OPEN_MIN;
  }

  /** Whether a closed window of a private list could still be this one (`mayBecome`). */
  private mayBePrivate(window: BrowserWindow): boolean {
    const open = {
      urls: window.tabs.map((t) => t.url),
      unknown: window.tabs.filter(hasNoAddressYet).length,
    };
    return this.closedPrivate(open.urls).some((n) => mayBecome(open, this.toMatch(n)));
  }

  /**
   * The closed windows of private lists whose windows are normal ones, closing ones too; with
   * pages among `urls`, only those that have one of them. Asked with every event of a new
   * window, so it goes by the windows' lists first and looks into few windows.
   */
  private closedPrivate(urls: readonly string[] = []): WindowNode[] {
    const pages = new Set(urls.filter((url) => url !== '' && !isBlankPage(url)));
    const ofList = new Map<ListId | undefined, boolean>();
    const comesBack = (n: WindowNode) => {
      const known = ofList.get(n.listId) ?? this.comesBackPrivate(n.id);
      ofList.set(n.listId, known);
      return known;
    };
    return this.tree
      .childrenOf(ROOT_ID)
      .filter(
        (n): n is WindowNode =>
          n.type === 'window' &&
          (n.chromeWindowId === null || n.closingSince !== undefined) &&
          comesBack(n) &&
          (pages.size === 0 ||
            this.tree.descendantsOf(n.id).some((t) => t.type === 'tab' && pages.has(t.url))),
      );
  }

  /**
   * Whether a browser window stays out of the tree for now, or as it is there: one that came a
   * moment ago, that nothing of the user's is on, and that a closed window of a private list
   * could still be (`mayBePrivate`). Its tabs come one by one, so at the first ones it is not
   * known which saved window it is, and what is in the tree goes into the database, the
   * backups, the sync and the page search. Decided once it shows the same tabs for
   * `HOLD_SETTLE_MS` (no address missing), at the latest after `FRESH_MS`, or at once when no
   * other saved window is possible; once decided it is not held again. Never one Tab-Bat opened
   * itself (`openedByUs`). Only in memory: after a stop, waking reads the browser's windows
   * anew and begins again. Gives `start` for one held since the start's matching.
   */
  private holdsBack(
    window: BrowserWindow,
    nodeId: NodeId | undefined,
  ): 'held' | 'decided' | 'start' | 'no' {
    const held = this.heldBack.get(window.id);
    const done = (answer: 'decided' | 'start' | 'no') => {
      this.heldBack.delete(window.id);
      if (answer === 'decided') this.decided.add(window.id);
      return answer === 'decided' && held?.atStart ? 'start' : answer;
    };
    if (window.incognito || this.admitting || this.ours.has(window.id)) return done('no');
    if (this.decided.has(window.id)) return 'no';
    const isNew =
      nodeId === undefined
        ? // The start's matching decided on every window whose addresses it knew.
          this.starting !== 'session' || window.tabs.some(hasNoAddressYet)
        : this.isFresh(this.freshWindows, nodeId) && this.isUntouchedWindow(nodeId);
    // A tab of another window of the tree: moved here by the user, not brought by the browser.
    const moved = window.tabs.some((t) => {
      const tabNodeId = this.tabNodes.get(t.id);
      return tabNodeId !== undefined && this.windowOf(tabNodeId) !== nodeId;
    });
    if (!isNew || moved || !this.mayBePrivate(window)) return done(held ? 'decided' : 'no');
    const now = this.now();
    const shape = JSON.stringify(window.tabs.map((t) => [t.id, t.url]));
    const entry: HeldBack = {
      since: held?.since ?? now,
      shape,
      changedAt: held?.shape === shape ? held.changedAt : now,
      read: window,
      atStart: held?.atStart ?? this.starting === 'session',
      listId: held?.listId ?? this.listForNewWindow(window.id),
      ...(held?.focusedAt === undefined ? {} : { focusedAt: held.focusedAt }),
      nested: held?.nested ?? [],
    };
    const unknown = window.tabs.filter(hasNoAddressYet).length;
    const settled =
      held?.now === true ||
      now - entry.since >= TreeSync.FRESH_MS ||
      (unknown === 0 && now - entry.changedAt >= HOLD_SETTLE_MS);
    if (settled) return done('decided');
    // On waking, a window Tab-Bat was opening itself is found first (`resumeOpening`).
    if (this.starting !== 'waking') {
      const { own, normal } = this.savedForPrivate(() => true, { closing: true });
      const open = { key: window.id, urls: window.tabs.map((t) => t.url), unknown };
      // The normal lists only where it is one at all: there may be thousands of windows.
      if (pairIntoPrivate([open], own, []).length > 0 && isPrivateForSure(open, own, normal())) {
        return done('decided');
      }
    }
    this.heldBack.set(window.id, entry);
    this.onHeldBack?.(window.id);
    return 'held';
  }

  /** The entry of a tab, unless its window is held back: whose page it shows is not known. */
  nodeOfSettledTab(tabId: number): TabNode | undefined {
    const held = [...this.heldBack.values()].some((h) => h.read.tabs.some((t) => t.id === tabId));
    return held ? undefined : this.nodeOfTab(tabId);
  }

  /** The browser windows held back now. */
  heldBackIds(): number[] {
    return [...this.heldBack.keys()];
  }

  /**
   * Decides the windows held back now, as they were read last (see `holdsBack`); with
   * `window`, only that one, as given.
   */
  decideHeldBack(window?: BrowserWindow): void {
    for (const [id, held] of [...this.heldBack]) {
      if (window && window.id !== id) continue;
      held.now = true;
      this.syncWindow(window ?? held.read);
    }
  }

  /**
   * Tab-Bat opened this window for a purpose of its own (a new window in a list, tabs of
   * another computer): it is no saved window that comes back, whatever it shows. Not held
   * back, and no private list's window takes it.
   */
  openedByUs(windowId: number): void {
    this.ours.add(windowId);
  }

  /** A tab left a window held back (closed, or in another window now): not read as its own. */
  private leftHeldBack(tabIds: readonly number[], exceptWindowId?: number): void {
    for (const [id, held] of [...this.heldBack]) {
      if (id === exceptWindowId || !held.read.tabs.some((t) => tabIds.includes(t.id))) continue;
      const tabs = held.read.tabs.filter((t) => !tabIds.includes(t.id));
      if (tabs.length > 0) held.read = { ...held.read, tabs };
      else this.heldBack.delete(id);
    }
  }

  /** What happened to a window while it was held back, on its entry now that it has one. */
  private afterHold(windowId: number, held: HeldBack): void {
    const nodeId = this.windowNodes.get(windowId);
    if (nodeId === undefined) return;
    const { lastFocusedAt = 0 } = this.tree.require(nodeId) as WindowNode;
    if (held.focusedAt !== undefined && held.focusedAt > lastFocusedAt) {
      this.tree.update<WindowNode>(nodeId, { lastFocusedAt: held.focusedAt });
    }
    for (const [tabId, parentTabId] of held.nested) this.nestUnder(tabId, parentTabId);
    this.onDecided?.(windowId);
  }

  /**
   * Puts the windows held back into the tree as new ones, undecided, for `resumeOpening`: the
   * record of an interrupted opening says which of them is the saved window. The others are
   * looked at again a moment later.
   */
  private admitHeldBack(): void {
    const held = [...this.heldBack.values()];
    this.admitting = true;
    try {
      for (const { read } of held) this.syncWindow(read);
    } finally {
      this.admitting = false;
    }
    for (const { read } of held) this.onHeldBack?.(read.id);
  }

  /**
   * The closed windows `pairIntoPrivate` weighs, archived ones too: those of private lists
   * whose windows are normal ones (`own`), used last first, and those of normal lists.
   * `closing`: also windows whose close is not finished yet, by the tabs they had open. The
   * normal ones only when asked for: there may be thousands, and mostly `own` settles it.
   */
  private savedForPrivate(
    keep: (id: NodeId) => boolean,
    { closing = false }: { closing?: boolean } = {},
  ): { own: MatchWindow<NodeId>[]; normal: () => MatchWindow<NodeId>[] } {
    const closed = this.tree
      .childrenOf(ROOT_ID)
      .filter(
        (n): n is WindowNode =>
          n.type === 'window' &&
          (n.chromeWindowId === null || (closing && n.closingSince !== undefined)) &&
          keep(n.id),
      );
    return {
      own: usedLastFirst(closed.filter((n) => this.comesBackPrivate(n.id))).map((n) =>
        this.toMatch(n),
      ),
      normal: () =>
        closed
          .filter((n) => !this.privacy.keptPrivate(listOf(this.tree.map, n.id)))
          .map((n) => this.toMatch(n)),
    };
  }

  /** A closed (or closing) window as `pairIntoPrivate` weighs it. */
  private toMatch(n: WindowNode): MatchWindow<NodeId> {
    const tabs = this.tabsOf(n.id);
    return {
      key: n.id,
      urls: tabs.map((t) => t.url),
      lastOpen:
        n.chromeWindowId === null
          ? lastOpenUrls(tabs)
          : tabs.filter((t) => t.chromeTabId !== null).map((t) => t.url),
    };
  }

  /**
   * Saved windows of private lists take over new windows that show exactly their pages (see
   * `pairIntoPrivate`), which landed in another list as they came: one of `openIds` that came
   * a moment ago (an older one is a window of that list, whatever it shows), is nothing but
   * open tabs, and not in a list whose windows are private windows. `asked`: only
   * these saved windows. What the new window holds beyond (blank pages) is made anew in the
   * saved one, so no entry moves between lists, and nothing of it stays in the other. Returns
   * the windows linked.
   */
  private adoptIntoPrivate(
    openIds: readonly NodeId[],
    { asked, minPages }: { asked?: ReadonlySet<NodeId>; minPages?: (id: NodeId) => number } = {},
  ): NodeId[] {
    const open = openIds.filter(
      (id) =>
        this.isFresh(this.freshWindows, id) &&
        !this.ours.has((this.tree.get(id) as WindowNode).chromeWindowId!) &&
        this.isUntouchedWindow(id) &&
        !this.privacy.opensPrivately(listOf(this.tree.map, id)) &&
        // Not worth a look at every saved window while it shows only blank pages.
        this.tabsOf(id).some((t) => !isBlankPage(t.url)),
    );
    const urls = open.flatMap((id) => this.tabsOf(id).map((t) => t.url));
    if (open.length === 0 || this.closedPrivate(urls).length === 0) return [];
    const { own, normal } = this.savedForPrivate(() => true, { closing: true });
    const pairsWith = (others: MatchWindow<NodeId>[]) =>
      pairIntoPrivate(
        open.map((id) => ({ key: id, urls: this.tabsOf(id).map((t) => t.url) })),
        own.filter((w) => !asked || asked.has(w.key)),
        others,
        minPages ? { minPages } : {},
      );
    // Windows of normal lists can only take pairs away.
    if (pairsWith([]).length === 0) return [];
    const pairs = pairsWith(normal()).filter((pair) => !this.mayJoin(pair.open, pair.saved));
    for (const { open: openId, saved: savedId } of pairs) {
      // Its close was not finished yet: it is the same window coming back.
      this.unlinkWindow(savedId);
      this.takeOverWindow(openId, savedId);
    }
    return pairs.map((pair) => pair.saved);
  }

  /** An open window of nothing but open tabs and tab groups, with nothing of the user's on it. */
  private isUntouchedWindow(nodeId: NodeId): boolean {
    const node = this.tree.require(nodeId) as WindowNode;
    if (staysWhenClosed(this.tree.map, node)) return false;
    return this.tree
      .descendantsOf(nodeId)
      .every((n) =>
        n.type === 'tab'
          ? n.chromeTabId !== null && !isKeptIn(n, node)
          : n.type === 'group' && n.chromeGroupId !== null && !isFavoriteGroup(n),
      );
  }

  /**
   * The start's late adoption for private lists: the given saved windows take over windows
   * that came back after the matching, by the start's rule. Returns how many were linked.
   */
  adoptPrivate(candidateIds: NodeId[]): number {
    const taken = this.adoptIntoPrivate([...this.windowNodes.values()], {
      asked: new Set(candidateIds),
      minPages: (id) => this.fewestPages(id),
    });
    this.adoptedPrivately.push(...taken);
    return taken.length;
  }

  /**
   * The start's pass by pinned tabs (see `pairByPinned`): links each saved window to the
   * restored window that shows only its pinned tabs, its pinned entries to those tabs. The
   * blank pages beside them become entries of the window with `syncWindow`.
   */
  private takeOverByPinned(
    windows: BrowserWindow[],
    used: { windows: Set<number>; nodes: Set<NodeId> },
  ): void {
    const open = windows.map((w) => ({ key: w, tabs: w.tabs }));
    const { own, normal } = this.savedForPinned((id) => !used.nodes.has(id));
    const intoPrivate = pairByPinnedIntoPrivate(open, own, normal);
    this.adoptedPrivately.push(...intoPrivate.map((pair) => pair.saved));
    const pairs = [...pairByPinned(open, normal), ...intoPrivate];
    for (const { open: browserWindow, saved: windowNodeId } of pairs) {
      used.windows.add(browserWindow.id);
      used.nodes.add(windowNodeId);
      this.linkWindow(windowNodeId, browserWindow.id);
      const pinned = this.tabsOf(windowNodeId).filter(
        (n) => n.pinned && n.openAtClose === true && n.chromeTabId === null,
      );
      for (const tab of browserWindow.tabs) {
        if (!tab.pinned || isBlankPage(tab.url)) continue;
        const index = pinned.findIndex((n) => n.url === tab.url);
        if (index === -1) continue;
        this.linkTab(pinned[index]!.id, tab);
        pinned.splice(index, 1);
      }
      this.takenByPinned.push({
        windowNodeId,
        blankTabIds: browserWindow.tabs
          .filter((t) => !t.pinned && isBlankPage(t.url))
          .map((t) => t.id),
      });
    }
  }

  /**
   * The saved windows the rules by pinned tabs weigh: every closed window on the top level
   * that `keep` lets through, of the normal lists (`normal`) and of the private lists whose
   * windows are normal ones (`own`, used last first; see `pairByPinnedIntoPrivate`). None
   * whose windows are private windows: the browser does not bring those back.
   */
  private savedForPinned(keep: (id: NodeId) => boolean): {
    own: PinnedMatchWindow<NodeId>[];
    normal: PinnedMatchWindow<NodeId>[];
  } {
    const closed = this.tree
      .childrenOf(ROOT_ID)
      .filter(
        (n): n is WindowNode => n.type === 'window' && n.chromeWindowId === null && keep(n.id),
      );
    const toMatch = (n: WindowNode) => ({ key: n.id, tabs: this.tabsOf(n.id) });
    return {
      own: usedLastFirst(closed.filter((n) => this.comesBackPrivate(n.id))).map(toMatch),
      normal: closed
        .filter((n) => !this.privacy.keptPrivate(listOf(this.tree.map, n.id)))
        .map(toMatch),
    };
  }

  /**
   * The start's late adoption by pinned tabs: the given saved windows take over plain open
   * windows that show only their pinned tabs (`pairByPinned`), as the start's pass does,
   * silently. Weighed against every closed window, not only the given ones: a window that is
   * not given but fits as well leaves the pair in doubt. Never an open window of a list kept
   * private, and for a saved one of a private list only a window that came since the start's
   * matching. Returns how many were linked.
   */
  adoptByPinned(candidateIds: NodeId[]): number {
    const open = [...this.windowNodes.values()]
      .filter(
        (nodeId) =>
          this.isPlainOpenWindow(nodeId) &&
          !this.privacy.keptPrivate(listOf(this.tree.map, nodeId)),
      )
      .map((nodeId) => ({ key: nodeId, tabs: this.tabsOf(nodeId) }));
    const asked = new Set(candidateIds);
    const { own, normal } = this.savedForPinned(() => true);
    const pairs = [
      ...pairByPinned(open, normal).filter((pair) => asked.has(pair.saved)),
      ...pairByPinnedIntoPrivate(
        open.filter((w) => this.isFresh(this.freshWindows, w.key)),
        own.filter((w) => asked.has(w.key)),
        normal,
      ),
    ];
    for (const { open: openId, saved: savedId } of pairs) {
      const blankTabIds = this.tabsOf(openId).flatMap((n) =>
        !n.pinned && n.chromeTabId !== null && isBlankPage(n.url) ? [n.chromeTabId] : [],
      );
      this.takeOverWindow(openId, savedId);
      this.adopted.push(savedId);
      this.takenByPinned.push({ windowNodeId: savedId, blankTabIds });
    }
    return pairs.length;
  }

  /**
   * Takes the entry of an open tab that still shows a blank page out of the tree, before
   * Tab-Bat closes the tab itself: its close then makes no undo step and brings no next tab.
   * Only a tab of `windowNodeId` without entries below it. Returns whether it went.
   */
  forgetBlankTab(windowNodeId: NodeId, tabId: number): boolean {
    const nodeId = this.tabNodes.get(tabId);
    const node = nodeId === undefined ? undefined : this.tree.get(nodeId);
    if (node?.type !== 'tab' || node.pinned || !isBlankPage(node.url)) return false;
    if (node.children.length > 0 || this.windowOf(node.id) !== windowNodeId) return false;
    this.removeNode(node.id);
    return true;
  }

  /** All tabs of a window, nested ones too, as they are in the tree now. */
  private tabsOf(windowNodeId: NodeId): TabNode[] {
    return this.tree.descendantsOf(windowNodeId).filter((n): n is TabNode => n.type === 'tab');
  }

  /**
   * Lets saved windows take over open windows with (mostly) the same tabs, for example after
   * importing a Tabs Outliner export while those windows are open. A saved window that
   * matches (see `pairWindows`) becomes the open window: it keeps its name, place and saved
   * entries, its tabs get linked by URL, and open tabs it does not have move into it. The
   * node that stood for the open window before goes away; a name it had stays if the saved
   * window has none. `preferred` windows win ties. Only unnamed open windows with nothing but
   * open tabs take part; others belong to the tree already. Returns how many were linked and
   * how many that share a page with a candidate were left without a clear match.
   * `lastOpenRule`: how a saved window counts by the tabs open when it closed (see
   * `MatchOptions`); the strictest unless the user asked for the link.
   */
  adoptOpenWindows(
    candidateIds: NodeId[],
    preferred: ReadonlySet<NodeId> = new Set(),
    { openIds, lastOpenRule = 'exact' }: { openIds?: NodeId[]; lastOpenRule?: LastOpenRule } = {},
  ): { linked: number; unclear: number } {
    const open = [...this.windowNodes]
      .filter(([, nodeId]) => !openIds || openIds.includes(nodeId))
      // Only windows that are nothing but open tabs, as the browser or another program just
      // opened them. A window with a name or saved entries is a tree window already, even if
      // a saved window shares a tab with it.
      .filter(([, nodeId]) => this.isPlainOpenWindow(nodeId))
      .map(([chromeWindowId, nodeId]) => ({
        chromeWindowId,
        nodeId,
        tabs: this.tree
          .descendantsOf(nodeId)
          .filter((n): n is TabNode => n.type === 'tab' && n.chromeTabId !== null),
      }));
    const candidates = candidateIds
      .map((id) => this.tree.get(id))
      .filter((n): n is WindowNode => n?.type === 'window' && n.chromeWindowId === null)
      .map((n) => ({
        node: n,
        tabs: this.tree.descendantsOf(n.id).filter((t): t is TabNode => t.type === 'tab'),
      }));
    const openWindows = open.map((o) => ({
      key: o.nodeId,
      urls: o.tabs.map((t) => t.url),
      bounds: (this.tree.get(o.nodeId) as WindowNode | undefined)?.bounds,
    }));
    const savedWindows = candidates.map((c) => ({
      key: c.node.id,
      urls: c.tabs.map((t) => t.url),
      lastOpen: lastOpenUrls(c.tabs),
      bounds: c.node.bounds,
    }));
    // A private window never takes a normal saved window, nor the other way, and a private
    // list's window none of another list.
    const mayPair = (openId: NodeId, savedId: NodeId) => this.mayJoin(openId, savedId);
    const pairs = pairWindows(openWindows, savedWindows, {
      mayPair,
      preferred: (savedId) => preferred.has(savedId),
      lastOpenRule,
    });
    const unclear = unclearWindows(openWindows, savedWindows, pairs, { mayPair }).length;
    for (const { open: openId, saved: savedId } of pairs) {
      this.takeOverWindow(openId, savedId);
      this.adopted.push(savedId);
    }
    return { linked: pairs.length, unclear };
  }

  /** An open window without a name that holds only open tabs. */
  private isPlainOpenWindow(nodeId: NodeId): boolean {
    const node = this.tree.require(nodeId) as WindowNode;
    if (staysWhenClosed(this.tree.map, node)) return false;
    return this.tree.descendantsOf(nodeId).every((n) => n.type === 'tab' && n.chromeTabId !== null);
  }

  /** Moves an open window's browser links and remaining entries to a saved window node. */
  private takeOverWindow(openId: NodeId, savedId: NodeId): void {
    const openNode = this.tree.require(openId) as WindowNode;
    const chromeWindowId = openNode.chromeWindowId!;
    const unused = this.tree
      .descendantsOf(savedId)
      .filter((n): n is TabNode => n.type === 'tab' && n.chromeTabId === null)
      // Of two entries with one address, the one that was open when the window closed.
      .sort((a, b) => Number(b.openAtClose === true) - Number(a.openAtClose === true));
    for (const tab of this.tree.descendantsOf(openId)) {
      if (tab.type !== 'tab' || tab.chromeTabId === null) continue;
      // Not a twin whose note is another one: both notes stay, each with its entry.
      const fits = (n: TabNode) =>
        n.url === tab.url && (!n.note || !tab.note || n.note === tab.note);
      // A pinned tab takes a pinned entry with its address first, wherever it stands.
      const pinnedIndex = tab.pinned ? unused.findIndex((n) => n.pinned && fits(n)) : -1;
      const index = pinnedIndex !== -1 ? pinnedIndex : unused.findIndex(fits);
      if (index === -1) continue;
      const target = unused.splice(index, 1)[0]!;
      // What the user put on the open tab and the saved one lacks goes along.
      const marks: Partial<TabNode> = {};
      if (!target.note && tab.note) marks.note = tab.note;
      if (target.favoriteAt === undefined && tab.favoriteAt !== undefined) {
        marks.favoriteAt = tab.favoriteAt;
      }
      if (target.keptAt === undefined && tab.keptAt !== undefined) marks.keptAt = tab.keptAt;
      if (tab.startTab && !target.startTab) marks.startTab = true;
      if (Object.keys(marks).length > 0) this.tree.update<TabNode>(target.id, marks);
      const browserTab: BrowserTab = {
        id: tab.chromeTabId,
        windowId: chromeWindowId,
        url: tab.url,
        title: tab.title,
        favIconUrl: tab.favIconUrl,
        pinned: tab.pinned,
        active: tab.active,
        audible: tab.audible,
        muted: tab.muted,
        discarded: tab.discarded,
      };
      // The old node lets go of the tab; its nested entries take its place.
      this.unlinkTab(tab.id);
      this.liftChildren(tab.id);
      this.tree.remove(tab.id);
      this.linkTab(target.id, browserTab);
    }
    // Whatever is left (open tabs without a match, notes, groups) moves along.
    if (this.mayJoin(openId, savedId)) {
      for (const childId of [...this.tree.require(openId).children]) {
        this.tree.move(childId, savedId);
      }
    } else {
      this.remakeOpenTabs(openId, savedId);
    }
    const saved = this.tree.require(savedId) as WindowNode;
    if (!saved.name && openNode.name)
      this.tree.update<WindowNode>(savedId, { name: openNode.name });
    if (openNode.locked) this.tree.update<WindowNode>(savedId, { locked: true });
    if ((openNode.lastFocusedAt ?? 0) > (saved.lastFocusedAt ?? 0)) {
      this.tree.update<WindowNode>(savedId, { lastFocusedAt: openNode.lastFocusedAt });
    }
    if (saved.favoriteAt === undefined && openNode.favoriteAt !== undefined)
      this.tree.update<WindowNode>(savedId, { favoriteAt: openNode.favoriteAt });
    this.updateWindowGeometry(savedId, {
      id: chromeWindowId,
      tabs: [],
      state: openNode.state,
      bounds: openNode.bounds,
    });
    if (openNode.maximizedBounds) {
      this.tree.update<WindowNode>(savedId, { maximizedBounds: openNode.maximizedBounds });
    }
    this.windowNodes.delete(chromeWindowId);
    this.freshWindows.delete(openId);
    this.tree.remove(openId);
    this.linkWindow(savedId, chromeWindowId);
  }

  /**
   * Makes a window's open tabs anew in a window of another list, for a window that is the
   * private list's though it landed elsewhere: an entry never moves into or out of a private
   * list by itself (the guard of every save puts it back, see `crossings`). Its tab groups
   * go; the next `syncWindow` reads them again.
   */
  private remakeOpenTabs(openId: NodeId, savedId: NodeId): void {
    for (const tab of this.tabsOf(openId)) {
      this.liftChildren(tab.id);
      this.removeNode(tab.id);
      // `insert` sets the parent and starts it without entries below.
      const newId = this.newId();
      this.tree.insert({ ...tab, id: newId }, savedId);
      if (tab.chromeTabId !== null) this.tabNodes.set(tab.chromeTabId, newId);
    }
    for (const left of this.tree.childrenOf(openId)) this.removeNode(left.id);
  }

  /**
   * Links a saved window to the browser window it was being opened in when the background
   * stopped. The tabs opened so far came back from `reconcile` as a new unnamed
   * window; the saved window takes it over as `takeOverWindow` does: its saved tabs get
   * linked by address, nothing is there twice, and what is still saved stays saved for the
   * caller to open. `windowId` is the browser window if the background got to know it;
   * otherwise exactly one of `newWindowIds` (browser windows the tree did not know before
   * waking) has to fit: nothing but blank pages and addresses of the saved window, and, with
   * `pageNeeded`, at least one of those: an empty window may be the user's own.
   *
   * The empty tab the browser opens with a new window (`emptyTabId`; unknown, the window's
   * first tab if it is a blank page; null, none: the window was created with a saved tab,
   * `firstTabId`, which a new tab page may be) leaves the tree, so that it does not take a saved
   * entry's place; the caller closes it once the window has other tabs. Returns the browser
   * window and that tab, or undefined when nothing fits (then the tree stays as it is).
   */
  resumeOpening(
    windowNodeId: NodeId,
    {
      windowId,
      emptyTabId,
      newWindowIds,
      firstTabId,
      pageNeeded = false,
    }: {
      windowId?: number;
      emptyTabId?: number | null;
      firstTabId?: number;
      newWindowIds: readonly number[];
      pageNeeded?: boolean;
    },
  ): { windowId: number; emptyTabId?: number } | undefined {
    const saved = this.tree.get(windowNodeId);
    if (saved?.type !== 'window' || saved.chromeWindowId !== null) return undefined;
    this.admitHeldBack();
    const savedUrls = new Set(
      this.tree
        .descendantsOf(windowNodeId)
        .flatMap((n) => (n.type === 'tab' && n.chromeTabId === null ? [n.url] : [])),
    );
    const fits = (chromeWindowId: number, strict: boolean): boolean => {
      const openId = this.windowNodes.get(chromeWindowId);
      if (openId === undefined || !this.isPlainOpenWindow(openId)) return false;
      if (this.isPrivateNode(openId) !== this.isPrivateNode(windowNodeId)) return false;
      if (!strict) return true;
      const inside = this.tree.descendantsOf(openId);
      const isPage = (n: TreeNode) =>
        n.type === 'tab' && !isBlankPage(n.url) && savedUrls.has(n.url);
      if (pageNeeded && !inside.some(isPage)) return false;
      return inside.every((n) => isPage(n) || (n.type === 'tab' && isBlankPage(n.url)));
    };
    const candidates =
      windowId !== undefined
        ? [windowId].filter((id) => fits(id, false))
        : newWindowIds.filter((id) => fits(id, true));
    if (candidates.length !== 1) return undefined;
    const chromeWindowId = candidates[0]!;
    const openId = this.windowNodes.get(chromeWindowId)!;

    const first = this.tree.childrenOf(openId)[0];
    // Created with a saved tab that still showed Firefox's `about:blank` when the background
    // stopped: its address unknown, it would stay as an entry beside the saved one, which
    // opens again. It goes as an empty tab would; the saved entry opens it anew.
    const firstBlank =
      firstTabId !== undefined ? this.tree.get(this.tabNodes.get(firstTabId) ?? '') : undefined;
    const empty =
      emptyTabId === null
        ? firstBlank?.type === 'tab' && firstBlank.url === 'about:blank'
          ? firstBlank.id
          : undefined
        : emptyTabId !== undefined
          ? this.tabNodes.get(emptyTabId)
          : first?.type === 'tab' && isBlankPage(first.url)
            ? first.id
            : undefined;
    const emptyNode = empty === undefined ? undefined : this.tree.get(empty);
    let closeTabId: number | undefined;
    if (
      emptyNode?.type === 'tab' &&
      emptyNode.parentId === openId &&
      emptyNode.children.length === 0 &&
      isBlankPage(emptyNode.url)
    ) {
      closeTabId = emptyNode.chromeTabId ?? undefined;
      this.removeNode(emptyNode.id);
    }
    // Opened from the archive, it is a ghost of what it held there (see `ghost.ts`).
    const print =
      saved.archivedAt !== undefined
        ? ghostPrint((id) => this.tree.get(id), windowNodeId)
        : undefined;
    this.takeOverWindow(openId, windowNodeId);
    if (print !== undefined) this.tree.update<WindowNode>(windowNodeId, { fromArchive: print });
    return { windowId: chromeWindowId, emptyTabId: closeTabId };
  }

  /**
   * Removes everything from the tree. Windows open in the browser come back as new nodes
   * with the next `reconcile`.
   */
  clearAll(): void {
    for (const id of [...this.tree.root.children]) this.removeNode(id);
    this.freshWindows.clear();
    this.freshTabs.clear();
    this.unlinkedTabs.clear();
    this.madeForTabs.clear();
    this.awaitingAddress.clear();
  }

  /**
   * Adds pasted items (see `parseMarkdown`) as saved entries below a row. Windows and
   * sections go to the top level after the row's window (or entry); anything else goes
   * directly below the row (see `placeBelow`). Tabs that would end up outside a window get a
   * new window. With `endOf` (pasted on a list's head) and no row, all of it goes to the end
   * of that list instead. Returns how many entries were added.
   */
  paste(
    items: PastedItem[],
    rowId: NodeId | undefined,
    position?: DropPosition,
    endOf?: ListId,
  ): number {
    const atEnd = rowId === undefined ? endOf : undefined;
    const added = this.pasteInto(items, rowId, position, atEnd !== undefined);
    // What landed on the top level belongs to the list of the row (or the one given).
    const rowList =
      rowId !== undefined && this.tree.get(rowId) ? listOf(this.tree.map, rowId) : undefined;
    settleLists(this.tree, atEnd ?? rowList ?? this.listForNewWindow());
    return added;
  }

  /**
   * Adds a link as a saved tab at the end of a target (a window, or a tab group in one; see
   * `linkTarget`), in a container if given. Returns the new tab's id, or undefined if the
   * target is none (gone, archived, closing). The caller opens it where it should open.
   */
  addLink(
    targetId: NodeId,
    link: { url: string; title: string; container?: string },
  ): NodeId | undefined {
    if (!linkTarget(this.tree.map, targetId)) return undefined;
    const id = this.newId();
    this.tree.insert(
      {
        id,
        type: 'tab',
        chromeTabId: null,
        url: link.url,
        title: link.title,
        pinned: false,
        active: false,
        ...(link.container ? { container: link.container } : {}),
      },
      targetId,
    );
    return id;
  }

  /**
   * `position`: at a drop mark on the row, instead of below it. `atEnd`: without a row, on
   * the top level after everything (the list is given by the caller).
   */
  private pasteInto(
    items: PastedItem[],
    rowId: NodeId | undefined,
    position?: DropPosition,
    atEnd = false,
  ): number {
    let added = 0;
    const topIndexAfter = (id: NodeId | undefined) => {
      const topId = id === undefined ? undefined : topLevelOf(this.tree.map, id)?.id;
      if (topId === undefined && atEnd) return this.tree.root.children.length;
      if (topId === undefined) {
        return newWindowIndex(this.tree.map, this.listForNewWindow(), this.listOrder());
      }
      return this.tree.root.children.indexOf(topId) + 1;
    };
    const newWindow = (index: number, name?: string) => {
      const id = this.newId();
      this.tree.insert(
        {
          id,
          type: 'window',
          chromeWindowId: null,
          createdAt: this.now(),
          ...(name ? { name } : {}),
        },
        ROOT_ID,
        index,
      );
      added++;
      return id;
    };
    /** Inserts an item with its children; what may not go there goes in its place. */
    const insert = (item: PastedItem, parentId: NodeId, index?: number): number => {
      const id = this.newId();
      const node =
        item.kind === 'tab'
          ? {
              id,
              type: 'tab' as const,
              chromeTabId: null,
              url: item.url!,
              title: item.text ?? item.url!,
              pinned: item.pinned === true,
              active: false,
              ...(item.note ? { note: item.note } : {}),
            }
          : item.kind === 'separator'
            ? {
                id,
                type: 'separator' as const,
                ...(item.text ? { text: item.text } : {}),
                ...(item.color ? { color: item.color } : {}),
              }
            : item.kind === 'group'
              ? {
                  id,
                  type: 'group' as const,
                  chromeGroupId: null,
                  color: item.color ?? ('grey' as const),
                  ...(item.text ? { title: item.text } : {}),
                }
              : { id, type: 'note' as const, text: item.text ?? '' };
      const probe = { ...node, parentId, children: [] } as TreeNode;
      if (item.kind === 'window' || !canContain(this.tree.map, parentId, probe)) {
        // Not possible here (a group outside a window): its children take its place.
        let at = index;
        for (const child of item.children) {
          const count = insert(child, parentId, at);
          if (at !== undefined) at += count;
        }
        return item.children.length;
      }
      this.tree.insert(node, parentId, index);
      added++;
      for (const child of item.children) insert(child, id);
      return 1;
    };

    const needsWindow = (item: PastedItem) =>
      item.kind === 'tab' || item.kind === 'group' || item.children.some(needsWindow);
    const hasTopLevel = items.some(
      (item) => item.kind === 'window' || (item.kind === 'separator' && item.section),
    );

    if (hasTopLevel) {
      let index = topIndexAfter(rowId);
      let loose: number | undefined;
      for (const item of items) {
        if (item.kind === 'window') {
          const windowId = newWindow(index++, item.text);
          for (const child of item.children) insert(child, windowId);
          loose = undefined;
        } else if (needsWindow(item)) {
          // Tabs between windows: into a new window, together with the next ones.
          loose ??= index;
          const windowId = loose === index ? newWindow(index++) : this.tree.root.children[loose]!;
          insert(item, windowId);
        } else {
          index += insert(item, ROOT_ID, index);
          loose = undefined;
        }
      }
      return added;
    }

    const { parentId, index } =
      (position && rowId !== undefined ? placeAt(this.tree.map, rowId, position) : undefined) ??
      (atEnd && rowId === undefined
        ? { parentId: ROOT_ID, index: this.tree.root.children.length }
        : placeBelow(this.tree.map, rowId));
    const fits = items.every((item) =>
      canContain(this.tree.map, parentId, {
        id: '',
        type: needsWindow(item) ? 'tab' : 'note',
        parentId,
        children: [],
      } as unknown as TreeNode),
    );
    if (fits) {
      let at = index;
      for (const item of items) at += insert(item, parentId, at);
      return added;
    }
    const windowId = newWindow(topIndexAfter(rowId));
    for (const item of items) insert(item, windowId);
    return added;
  }

  /**
   * Adds saved tabs next to or into a target (from the private windows); with
   * `asWindow`, as a new saved window next to a top-level target, or into a window. Returns
   * the new tabs, which the caller opens if their window is open.
   */
  placeSavedTabs(
    tabs: { url: string; title: string }[],
    targetId: NodeId,
    position: DropPosition,
    { asWindow = false }: { asWindow?: boolean } = {},
  ): NodeId[] {
    const target = this.tree.get(targetId);
    if (!target || target.type === 'root' || target.parentId === null) return [];
    let parentId: NodeId;
    let index: number | undefined;
    if (asWindow && position !== 'inside') {
      const top = this.tree.root.children;
      const windowId = this.newId();
      this.tree.insert(
        {
          id: windowId,
          type: 'window',
          chromeWindowId: null,
          createdAt: this.now(),
          listId: listOf(this.tree.map, targetId),
        },
        ROOT_ID,
        top.indexOf(targetId) + (position === 'after' ? 1 : 0),
      );
      parentId = windowId;
    } else if (position === 'inside') {
      parentId = targetId;
    } else {
      parentId = target.parentId;
      index =
        this.tree.require(parentId).children.indexOf(targetId) + (position === 'after' ? 1 : 0);
    }
    const added: NodeId[] = [];
    for (const tab of tabs) {
      const id = this.newId();
      const node = {
        id,
        type: 'tab' as const,
        chromeTabId: null,
        url: tab.url,
        title: tab.title || tab.url,
        pinned: false,
        active: false,
      };
      if (!canContain(this.tree.map, parentId, { ...node, parentId, children: [] })) break;
      this.tree.insert(node, parentId, index);
      if (index !== undefined) index++;
      added.push(id);
    }
    return added;
  }

  /** Saved windows that took over open ones since the last call, for undo and notices. */
  takeAdopted(): NodeId[] {
    const adopted = this.adopted;
    this.adopted = [];
    return adopted;
  }

  /**
   * Saved windows of private lists that took over a new window since the last call, for a
   * notice. No step of undo: taking it back would put their pages into a normal list.
   */
  takeAdoptedPrivately(): NodeId[] {
    const adopted = this.adoptedPrivately;
    this.adoptedPrivately = [];
    return adopted;
  }

  /** Saved windows that took over a window of only their pinned tabs since the last call. */
  takeTakenByPinned(): PinnedTakeOver[] {
    const taken = this.takenByPinned;
    this.takenByPinned = [];
    return taken;
  }

  /** How long new windows and tabs are matched to saved ones. */
  private static readonly FRESH_MS = 15_000;

  private isFresh(map: Map<NodeId, number>, nodeId: NodeId): boolean {
    const since = map.get(nodeId);
    if (since === undefined) return false;
    if (this.now() - since <= TreeSync.FRESH_MS) return true;
    map.delete(nodeId);
    return false;
  }

  /**
   * A window the browser opened recently takes on a saved window with the same tabs, as
   * soon as enough of them are there (another program opens them one by one). Archived
   * windows are left out: they are kept for a while only and should not catch new windows.
   * Before that, a window of a private list that comes back (Ctrl+Shift+T, or late after a
   * start) takes it if it shows exactly its pages, two at least: a new window that goes to
   * one page is more likely the user's own. Archived ones too, as a window of such a list
   * closed a moment ago is there. Returns whether one did.
   */
  private adoptIfFresh(windowNodeId: NodeId): boolean {
    if (this.admitting || !this.isFresh(this.freshWindows, windowNodeId)) return false;
    const taken = this.adoptIntoPrivate([windowNodeId]);
    if (taken.length > 0) {
      this.adoptedPrivately.push(...taken);
      return true;
    }
    const since = this.freshWindows.get(windowNodeId)!;
    const chromeWindowId = (this.tree.get(windowNodeId) as WindowNode).chromeWindowId;
    // While it shows only blank pages it matches no saved window: not worth a look at all.
    const telling = this.tree
      .descendantsOf(windowNodeId)
      .some((n) => n.type === 'tab' && n.chromeTabId !== null && !isBlankPage(n.url));
    if (!telling) return false;
    const candidates = this.tree
      .childrenOf(ROOT_ID)
      .flatMap((n) =>
        n.type === 'window' && n.chromeWindowId === null && n.archivedAt === undefined
          ? [n.id]
          : [],
      );
    const adopted = this.adoptOpenWindows(candidates, new Set(), {
      openIds: [windowNodeId],
      lastOpenRule: 'exact',
    });
    if (adopted.linked === 0) {
      return false;
    }
    // The window may still be filling in (another program opens its tabs one by one, or the
    // browser brings back those open at close): its saved tabs that may still come take the
    // tabs that come with their addresses, while the window is new. Only those: a tab the
    // user opens in a window reopened from the browser's history must not take a saved entry.
    const savedId = chromeWindowId === null ? undefined : this.windowNodes.get(chromeWindowId);
    if (savedId === undefined) return false;
    const tabs = this.tree
      .descendantsOf(savedId)
      .filter((n): n is TabNode => n.type === 'tab')
      .map((n) => ({
        key: n.id,
        url: n.url,
        open: n.chromeTabId !== null,
        openAtClose: n.openAtClose === true,
      }));
    for (const id of tabsOnTheWay(tabs)) this.openingTabs.set(id, since);
    return false;
  }

  /**
   * A saved window that had one tab open when it closed takes over the window the browser
   * brings it back as (`pairReopened`): an untouched one of a single tab that came a moment
   * ago, also where the window woke the background. Archived windows and those of private
   * lists do not take it but leave doubt, so that it then stays a new window. While another
   * closed window had the page open beside others, their tabs may still be coming: looked at
   * again a moment later. Returns whether one did; `waits`: it is decided in a moment, and no
   * weaker rule decides before.
   */
  private adoptReopened(windowNodeId: NodeId): 'taken' | 'waits' | false {
    if (this.reconciling || this.admitting) return false;
    const node = this.tree.require(windowNodeId) as WindowNode;
    const [tab, more] = this.tabsOf(windowNodeId);
    if (!tab || more || tab.chromeTabId === null) return false;
    const tabId = tab.chromeTabId;
    const cameAt = this.reopened.cameAt(tabId);
    const chromeWindowId = node.chromeWindowId!;
    if (cameAt === undefined || this.ours.has(chromeWindowId)) return false;
    // A window open for longer that has only this tab left is no window coming back.
    if (!this.reopened.windowIsNew(chromeWindowId)) return false;
    if (
      !this.isPlainOpenWindow(windowNodeId) ||
      this.privacy.keptPrivate(listOf(this.tree.map, windowNodeId))
    )
      return false;
    const { saved, maybeMore } = pairReopened(
      { ...node, url: tab.url, pinned: tab.pinned },
      this.closedForReopened(),
      (page) => this.reopened.broughtBack(tabId, page),
    );
    if (saved === undefined) return false;
    if (maybeMore && this.now() - cameAt < HOLD_SETTLE_MS) {
      this.onHeldBack?.(chromeWindowId);
      return 'waits';
    }
    if ((this.tree.require(saved) as WindowNode).chromeWindowId !== null) {
      this.onReopenedClosing?.(saved, chromeWindowId);
      return 'waits';
    }
    this.takeOverWindow(windowNodeId, saved);
    this.reopened.taken(tabId, saved);
    this.adopted.push(saved);
    return 'taken';
  }

  /** The closed windows `pairReopened` weighs, also those whose close is not finished yet. */
  private closedForReopened(): ClosedWindow<NodeId>[] {
    const closings = this.reopened.closings();
    const lately = new Set(closings.map((c) => c.nodeId));
    const closed = this.tree.childrenOf(ROOT_ID).flatMap((n): ClosedWindow<NodeId>[] => {
      if (n.type !== 'window') return [];
      const closing = n.chromeWindowId !== null;
      if (closing && n.closingSince === undefined) return [];
      const listId = listOf(this.tree.map, n.id);
      const ownList = this.privacy.keptPrivate(listId);
      const stays =
        n.archivedAt === undefined &&
        (!closing ||
          (!this.isGhost(n.id) &&
            closingOutcome(
              this.tree.map,
              n.id,
              this.sizeOf(listId),
              false,
              this.marksFollowFront(),
            ) === 'keep'));
      const tabs = this.tabsOf(n.id).filter((t) =>
        closing ? t.chromeTabId !== null : t.openAtClose === true,
      );
      const { id: key, state, bounds, maximizedBounds } = n;
      return [
        {
          ...{ key, state, bounds, maximizedBounds, tabs, count: tabs.length },
          lately: ownList ? 'unknown' : lately.has(n.id),
          takes: stays && !ownList,
        },
      ];
    });
    // What closed and is not there as it was: gone, or its open tabs went to the archive.
    const asItWas = new Map(closed.map((w) => [w.key, w.count]));
    const others = closings
      .filter((c) => asItWas.get(c.nodeId) !== c.count)
      .map((c) => ({ ...c, key: c.nodeId, lately: true, takes: false }));
    return [...closed, ...others];
  }

  /**
   * The saved tab a new browser tab stands for: a saved tab with the same address in the
   * same window that Tab-Bat is opening right now (see `openingTabs`).
   */
  private savedTwin(windowNodeId: NodeId, url: string): TabNode | undefined {
    return this.tree
      .descendantsOf(windowNodeId)
      .find(
        (n): n is TabNode =>
          n.type === 'tab' &&
          n.chromeTabId === null &&
          n.url === url &&
          this.isFresh(this.openingTabs, n.id),
      );
  }

  /**
   * The saved entry of a tab that was closed and kept a moment ago and is still there, as its
   * page asks before it is left: the entry takes its own tab back, with its note and place,
   * instead of a second one being made.
   */
  private stillAsked(tab: BrowserTab, windowNodeId: NodeId): TabNode | undefined {
    const asked = this.askedTabs.get(tab.id);
    if (asked?.url !== tab.url || this.now() - asked.at > CLOSE_ANSWER_MS) return undefined;
    const node = this.tree.get(asked.nodeId);
    if (node?.type !== 'tab' || node.chromeTabId !== null) return undefined;
    return this.windowOf(node.id) === windowNodeId ? node : undefined;
  }

  /**
   * Whether an open tab is one that was closed and kept a moment ago (up to `until`), its page
   * asking first: when it closes, it is saved, and not done with as a tab the user closes.
   */
  isClosedKept(tabId: number, until = this.now()): boolean {
    const asked = this.askedTabs.get(tabId);
    const node = this.nodeOfTab(tabId);
    return (
      asked !== undefined &&
      node?.id === asked.nodeId &&
      node.url === asked.url &&
      until - asked.at <= CLOSE_ANSWER_MS
    );
  }

  /** The close of a window is finished: the tabs of it closed and kept before are saved. */
  private keepAskedTabs(windowNodeId: NodeId, closedAt: number): void {
    for (const { id, chromeTabId } of this.openTabsOf(windowNodeId)) {
      if (chromeTabId === null) continue;
      if (this.isClosedKept(chromeTabId, closedAt)) this.unlinkTab(id);
      this.askedTabs.delete(chromeTabId);
    }
  }

  /** An open tab is closed and kept: what it was, should its page ask (`stillAsked`). */
  noteAskedTab(nodeId: NodeId): void {
    const node = this.tree.get(nodeId);
    if (node?.type !== 'tab' || node.chromeTabId === null) return;
    const asked = { nodeId, at: this.now(), url: node.url };
    remember(this.askedTabs, node.chromeTabId, asked, CLOSE_ANSWER_MS);
  }

  /** Tab-Bat is about to open a browser tab for this saved tab (see `openingTabs`). */
  expectTab(nodeId: NodeId): void {
    this.openingTabs.set(nodeId, this.now());
  }

  /**
   * Links restored browser windows to window nodes with (mostly) the same tabs, by the rule
   * of `pairWindows`: windows without a clear match stay apart. Tabs are linked by URL.
   */
  private matchRestoredWindows(
    windows: BrowserWindow[],
    candidates: { windowNodeId: NodeId; tabs: TabNode[] }[],
    used: { windows: Set<number>; nodes: Set<NodeId> },
    {
      blankPairs = false,
      lastOpenRule,
    }: { blankPairs?: boolean; lastOpenRule?: LastOpenRule } = {},
  ): void {
    const free = windows.filter((browserWindow) => !used.windows.has(browserWindow.id));
    const pairs = pairWindows(
      free.map((browserWindow) => ({
        key: browserWindow,
        urls: browserWindow.tabs.map((t) => t.url),
        bounds: browserWindow.bounds,
      })),
      candidates.map((candidate) => ({
        key: candidate,
        urls: candidate.tabs.map((t) => t.url),
        // Only where a rule for it is given: the windows open before are known by the tabs
        // that were open, all of `tabs` (their flags, taken before the unlinking, may be old).
        lastOpen: lastOpenRule ? lastOpenUrls(candidate.tabs) : undefined,
        bounds: (this.tree.get(candidate.windowNodeId) as WindowNode | undefined)?.bounds,
      })),
      {
        mayPair: (browserWindow, candidate) =>
          windowFits(this.privacy, listOf(this.tree.map, candidate.windowNodeId), browserWindow),
        blankPairs,
        lastOpenRule,
      },
    );

    for (const { open: browserWindow, saved: candidate } of pairs) {
      if (used.nodes.has(candidate.windowNodeId)) continue;
      this.linkRestored(browserWindow, candidate, used);
    }
  }

  /** Links a restored browser window to its entry, and its tabs to the entries by address. */
  private linkRestored(
    browserWindow: BrowserWindow,
    candidate: { windowNodeId: NodeId; tabs: TabNode[] },
    used: { windows: Set<number>; nodes: Set<NodeId> },
  ): void {
    used.windows.add(browserWindow.id);
    used.nodes.add(candidate.windowNodeId);
    this.linkWindow(candidate.windowNodeId, browserWindow.id);
    const unusedTabs = [...candidate.tabs];
    const unknown: BrowserTab[] = [];
    for (const tab of browserWindow.tabs) {
      const index = unusedTabs.findIndex((node) => node.url === tab.url);
      if (index === -1) {
        // Only an unloaded tab is unknown: a loaded one without an address is a new tab
        // that has none yet, and would write its empty address into the entry.
        if (hasNoAddressYet(tab)) unknown.push(tab);
        continue;
      }
      this.linkTab(unusedTabs[index]!.id, tab);
      unusedTabs.splice(index, 1);
    }
    // Unloaded tabs without an address take the entries left over, in order, rather than
    // becoming new entries without one; only when there are as many of each, so that no
    // entry takes a tab that may turn out to show another page. Only entries that were open
    // when the window closed: a saved entry that was not open (in a window that already
    // counted as closed) is no tab the browser restores, and stays saved with its address.
    // (Read from the tree: the candidates were taken before their windows were unlinked.)
    const leftOpen = unusedTabs.filter(
      (node) => (this.tree.get(node.id) as TabNode | undefined)?.openAtClose === true,
    );
    if (unknown.length === leftOpen.length) {
      unknown.forEach((tab, i) => this.linkTab(leftOpen[i]!.id, tab));
    }
  }

  /**
   * Brings one window in line with the browser: creates missing nodes, moves tabs that
   * came from other windows or groups and restores the tab order.
   */
  syncWindow(read: BrowserWindow): void {
    if (this.ownWindows.has(read.id)) return;
    this.windowSeen(read.id, read.incognito === true);
    const asked = this.closingByUs.get(read.id);
    if (asked === undefined) return this.followWindow(read);
    if (!this.takeBackStaying(read, asked)) return;
    this.followWindow(read);
    const nodeId = this.windowNodes.get(read.id);
    if (nodeId === undefined) return;
    this.stayedOpen.set(read.id, nodeId);
    if (nodeId !== asked.nodeId || asked.wish === 'delete') return;
    const nodes = [this.tree.require(nodeId), ...this.tree.descendantsOf(nodeId)];
    this.stayed.set(read.id, {
      nodeId,
      at: asked.at,
      wish: asked.wish,
      shape: openShape(nodes),
      nodeIds: new Set(nodes.map((n) => n.id)),
    });
  }

  /** A window that is closing could not be read: it is looked at again a moment later. */
  lookAgain(windowId: number): void {
    this.onClosing?.(windowId);
  }

  /** Whether Tab-Bat asked the browser to close this window, and it is not known to be gone. */
  isClosing(windowId: number): boolean {
    return this.closingByUs.has(windowId);
  }

  /**
   * Whether one of these open windows and tabs is one Tab-Bat closes: on its way out (also one
   * whose entries are stored first, `checkKinds`), or its page may still ask its user ("Leave
   * site?"), for `CLOSE_ANSWER_MS`. Its entry is a saved one by then, or what it becomes with a
   * late answer is known in memory only.
   */
  mayBeAsked(windowIds: readonly number[], tabIds: readonly number[]): boolean {
    const lately = (asked: { at: number } | undefined) =>
      asked !== undefined && this.now() - asked.at <= CLOSE_ANSWER_MS;
    return (
      windowIds.some((id) => this.closingByUs.has(id) || lately(this.stayed.get(id))) ||
      tabIds.some((id) => lately(this.askedTabs.get(id)))
    );
  }

  /** The entries of those of these windows that stayed open though Tab-Bat closed them. */
  takeStayedOpen(windowIds: readonly number[]): NodeId[] {
    return windowIds.flatMap((windowId) => {
      const nodeId = this.stayedOpen.get(windowId);
      this.stayedOpen.delete(windowId);
      return nodeId !== undefined && this.tree.get(nodeId) ? [nodeId] : [];
    });
  }

  /** A window is about to be closed by Tab-Bat: how its entries are now, before that. */
  private noteAsked(nodeId: NodeId, windowId: number, wish: CloseWish): AskedToClose {
    const listId = listOf(this.tree.map, nodeId);
    const asked: AskedToClose = {
      nodeId,
      at: this.now(),
      wish,
      listId,
      keptPrivate: this.privacy.keptPrivate(listId),
      before: this.withDescendants(nodeId),
      top: this.tree.root.children,
      after: new Map(),
      topAfter: [],
    };
    this.stayed.delete(windowId);
    this.stayedOpen.delete(windowId);
    this.closingByUs.set(windowId, asked);
    return asked;
  }

  /** The same right after the change that lets go of the window. */
  private noteAskedAfter(asked: AskedToClose, wish = asked.wish): void {
    asked.wish = wish;
    asked.after = this.withDescendants(asked.nodeId);
    asked.topAfter = this.tree.root.children;
  }

  private withDescendants(nodeId: NodeId): Map<NodeId, TreeNode> {
    const node = this.tree.get(nodeId);
    const nodes = node ? [node, ...this.tree.descendantsOf(nodeId)] : [];
    return new Map(nodes.map((n) => [n.id, n]));
  }

  /**
   * A window Tab-Bat asked the browser to close is still there. Within `CLOSE_LOOK_MS` it is
   * closing, and nothing happens (false). After that it stays open, as a page asks before it
   * is left: its entries are again as they were, with what the user changed in them since, and
   * linked to it. Where they went their own way meanwhile (opened anew, deleted), it comes in
   * as a window of its own; but never across the border of a private list, in either direction:
   * then it stays out of the tree, as its pages would get into a list stored differently. A
   * private window comes in then as any private window does: never into a normal list.
   */
  private takeBackStaying(
    read: BrowserWindow,
    asked: AskedToClose,
    { atOnce = false }: { atOnce?: boolean } = {},
  ): boolean {
    if (!atOnce && this.now() - asked.at < CLOSE_LOOK_MS) return false;
    const entry = this.tree.get(asked.nodeId);
    const listId = entry ? listOf(this.tree.map, asked.nodeId) : asked.listId;
    const active = this.activeLists?.();
    if (
      this.privacy.keptPrivate(listId) !== asked.keptPrivate ||
      (asked.keptPrivate && listId !== asked.listId)
    ) {
      if (!read.incognito) return false;
      this.closingByUs.delete(read.id);
      this.reopened.forgetClosing(read.id);
      return true;
    }
    const saved = entry?.type === 'window' && entry.chromeWindowId === null;
    const wasDeleted = asked.wish === 'delete' && entry === undefined;
    const back =
      !this.windowNodes.has(read.id) &&
      (saved || (wasDeleted && (active === undefined || active.includes(listId)))) &&
      windowFits(this.privacy, listId, read);
    if (!back && asked.keptPrivate && !read.incognito) return false;
    this.closingByUs.delete(read.id);
    this.reopened.forgetClosing(read.id);
    if (!back) return true;
    const restored = new Map<NodeId, TreeNode>();
    for (const [id, before] of asked.before) {
      const now = this.tree.get(id);
      if (wasDeleted ? now !== undefined : now === undefined) continue;
      // Moved out of the window since: it stays there, and its tab gets an entry here.
      if (now !== undefined && id !== asked.nodeId && this.windowOf(id) !== asked.nodeId) continue;
      const after = asked.after.get(id);
      const node =
        now === undefined
          ? before
          : after === undefined
            ? withOpenPart(now, before, true)
            : fieldsUndone(before, after, now)!;
      restored.set(id, this.linkedIfOpen(node, read));
    }
    if (wasDeleted) {
      const { root } = this.tree;
      const children = childrenUndone(asked.top, asked.topAfter, root.children);
      restored.set(ROOT_ID, { ...root, children });
    }
    const lists = new Map([...restored.keys()].map((id) => [id, listId] as const));
    lists.delete(ROOT_ID);
    this.tree.restore(restored, lists);
    this.rebuildIndexes();
    this.waitForPagesAgain(restored);
    // Put into the archive since: an open window is never there, but goes back when it closes.
    if ((this.tree.require(asked.nodeId) as WindowNode).archivedAt !== undefined) {
      this.linkWindow(asked.nodeId, read.id, { fromArchive: true });
    }
    return true;
  }

  /** An entry linked to its tab or group, or saved if the window as read has that no more. */
  private linkedIfOpen(node: TreeNode, read: BrowserWindow): TreeNode {
    if (node.type === 'tab' && node.chromeTabId !== null) {
      const { chromeTabId } = node;
      const open = read.tabs.some((tab) => tab.id === chromeTabId);
      if (open && !this.tabNodes.has(chromeTabId)) return node;
      return { ...node, chromeTabId: null, active: false, ...OPEN_TAB_STATES };
    }
    if (node.type === 'group' && node.chromeGroupId !== null) {
      const { chromeGroupId } = node;
      const open = read.groups?.some((group) => group.id === chromeGroupId) ?? true;
      return open && !this.groupNodes.has(chromeGroupId) ? node : { ...node, chromeGroupId: null };
    }
    return node;
  }

  /**
   * A window that stayed open closes after all, its question answered with "Leave" only now:
   * once the close is finished, it becomes what the user wanted when closing it (`lateWish`).
   * Only marked here, as the browser may be quitting: the next session then finds the window
   * as it was. Only while its tabs are the same; and never deleted, as nobody can tell this
   * from a window the user stayed in and closes now: it goes as any other then.
   */
  private noteLateAnswer(windowId: number, nodeId: NodeId): void {
    const stayed = this.stayed.get(windowId);
    this.stayed.delete(windowId);
    if (stayed?.nodeId !== nodeId || this.now() - stayed.at > CLOSE_ANSWER_MS) return;
    if (openShape(this.withDescendants(nodeId).values()) !== stayed.shape) return;
    this.lateWishes.set(nodeId, { wish: stayed.wish, since: this.now() });
  }

  /** What a window whose close is finished now is to become (`noteLateAnswer`), once. */
  private lateWish({ id, closingSince }: WindowNode): StayedOpen['wish'] | undefined {
    const late = this.lateWishes.get(id);
    this.lateWishes.delete(id);
    // Open again since and closed anew: another close.
    return late?.since === closingSince ? late?.wish : undefined;
  }

  /**
   * An undo is about to open entries again (`nodeIds`): the browser windows Tab-Bat asked to
   * close for them, which may still be open, with the time they were asked.
   */
  closingFor(nodeIds: Iterable<NodeId>): { nodeId: NodeId; windowId: number; at: number }[] {
    const wanted = new Set(nodeIds);
    return [...this.closingByUs].flatMap(([windowId, { nodeId, at }]) =>
      wanted.has(nodeId) ? [{ nodeId, windowId, at }] : [],
    );
  }

  /** The same for the tabs closed and kept: they come back with the next read of their window. */
  keptTabsFor(nodeIds: Iterable<NodeId>): { nodeId: NodeId; tabId: number; at: number }[] {
    const wanted = new Set(nodeIds);
    return [...this.askedTabs].flatMap(([tabId, { nodeId, at }]) => {
      const node = wanted.has(nodeId) ? this.tree.get(nodeId) : undefined;
      return node?.type === 'tab' && node.chromeTabId === null ? [{ nodeId, tabId, at }] : [];
    });
  }

  /**
   * The user takes the close back while the window is still open: it is at once as before, its
   * window or the tab closed in it. `listId`: the list the entry is in once that is done. Never
   * where that list opens in the other kind of window: a private window would be linked to an
   * entry that is stored, or a normal one to an entry of the private windows.
   */
  takeCloseBack(read: BrowserWindow, listId: ListId): void {
    if (!windowFits(this.privacy, listId, read)) return;
    const asked = this.closingByUs.get(read.id);
    if (!asked) return this.syncWindow(read);
    if (this.takeBackStaying(read, asked, { atOnce: true })) this.followWindow(read);
  }

  /** The browser is asked to close these windows only now (several at once): the time counts anew. */
  closingNow(windowIds: readonly number[]): void {
    for (const id of windowIds) {
      const asked = this.closingByUs.get(id);
      if (asked) asked.at = this.now();
    }
  }

  /** Brings a window that is not being closed in line with the browser (see `syncWindow`). */
  private followWindow(read: BrowserWindow): void {
    const browserWindow = this.withoutClosedTabs(read);
    let windowNodeId = this.windowNodes.get(browserWindow.id);
    if (this.heldBack.size > 0) {
      this.leftHeldBack(
        browserWindow.tabs.map((t) => t.id),
        browserWindow.id,
      );
    }
    const heldUntilNow = this.heldBack.get(browserWindow.id);
    const hold = this.holdsBack(browserWindow, windowNodeId);
    if (hold === 'held') return;
    if (hold === 'start' && windowNodeId === undefined) {
      this.matchClosed([browserWindow], { windows: new Set(), nodes: new Set() });
      windowNodeId = this.windowNodes.get(browserWindow.id);
    }
    if (windowNodeId === undefined) {
      if (browserWindow.tabs.length === 0) return;
      windowNodeId = this.newId();
      // A tab torn off into a new window, or a link opened into one: the window goes into
      // the list that tab came from.
      const openerId = browserWindow.tabs
        .flatMap((tab) => [tab.id, tab.openerTabId])
        .map((id) => (id === undefined ? undefined : this.tabNodes.get(id)))
        .find((id) => id !== undefined);
      const openerList = openerId === undefined ? undefined : listOf(this.tree.map, openerId);
      const listId =
        browserWindow.incognito && this.apart.has(browserWindow.id)
          ? PRIVATE_LIST
          : openerList !== undefined && windowFits(this.privacy, openerList, browserWindow)
            ? openerList
            : browserWindow.incognito
              ? this.listForPrivateWindow()
              : (heldUntilNow?.listId ?? this.listForNewWindow(browserWindow.id));
      this.tree.insert(
        {
          id: windowNodeId,
          type: 'window',
          chromeWindowId: browserWindow.id,
          createdAt: this.now(),
          listId,
        },
        ROOT_ID,
        newWindowIndex(this.tree.map, listId, this.listOrder()),
      );
      this.windowNodes.set(browserWindow.id, windowNodeId);
      if (!this.reconciling || hold === 'decided') this.freshWindows.set(windowNodeId, this.now());
    }

    this.updateWindowGeometry(windowNodeId, browserWindow);
    this.syncGroups(windowNodeId, browserWindow);

    for (const [index, tab] of browserWindow.tabs.entries()) {
      const nodeId = this.tabNodes.get(tab.id);
      const groupNodeId =
        tab.groupId !== undefined && tab.groupId >= 0
          ? this.groupNodes.get(tab.groupId)
          : undefined;
      if (nodeId === undefined) {
        const twin =
          this.stillAsked(tab, windowNodeId) ??
          (tab.openerTabId === undefined ? this.savedTwin(windowNodeId, tab.url) : undefined);
        if (twin) {
          this.linkTab(twin.id, tab);
        } else {
          const created = this.createTab(
            tab,
            this.parentForNewTab(tab, groupNodeId ?? windowNodeId, browserWindow.tabs[index - 1]),
          );
          this.freshTabs.set(created, this.now());
          remember(this.madeForTabs, created, { tabId: tab.id, at: this.now() }, TreeSync.FRESH_MS);
        }
        continue;
      }
      this.updateTabProps(nodeId, tab);
      if (this.windowOf(nodeId) !== windowNodeId) {
        // The browser moves only this tab; its nested tabs stay in the old window.
        this.liftChildren(nodeId);
        this.tree.move(nodeId, groupNodeId ?? windowNodeId);
      } else if (this.groupOf(nodeId) !== groupNodeId) {
        // Into or out of a group; nested tabs stay where they are.
        const oldGroupId = this.groupOf(nodeId);
        this.liftChildren(nodeId);
        if (groupNodeId !== undefined) {
          this.tree.move(nodeId, groupNodeId);
        } else {
          const index = this.tree.require(windowNodeId).children.indexOf(oldGroupId!);
          this.tree.move(nodeId, windowNodeId, index + 1);
        }
      }
    }

    this.dropStaleGroups(windowNodeId, browserWindow);
    const inPlace = pinnedFirst(this.tree, windowNodeId);
    this.restoreTabOrder(windowNodeId, browserWindow);
    this.fitNesting(windowNodeId, browserWindow, inPlace);
    // Once more for the private window that took it: its tab groups and the order of its tabs.
    if (!this.adoptReopened(windowNodeId) && this.adoptIfFresh(windowNodeId)) {
      this.syncWindow(read);
    }
    if (heldUntilNow) this.afterHold(browserWindow.id, heldUntilNow);
  }

  /**
   * The window as read, without the tabs whose close was reported already and that have no
   * entry any more: a read that came too late, not tabs to take in again.
   */
  private withoutClosedTabs(browserWindow: BrowserWindow): BrowserWindow {
    const tabs = browserWindow.tabs.filter((tab) => !this.isClosedTab(tab.id));
    return tabs.length === browserWindow.tabs.length ? browserWindow : { ...browserWindow, tabs };
  }

  private isClosedTab(tabId: number): boolean {
    const closed = this.closedTabs.get(tabId);
    return (
      closed !== undefined &&
      this.now() - closed.at <= TreeSync.FRESH_MS &&
      !this.tabNodes.has(tabId)
    );
  }

  /**
   * Links the browser's groups of a window to group nodes and takes over title, colour and
   * collapsed state. A group the tree does not know yet is matched to a saved group of the
   * window whose tabs it holds (after a restart, or after its tabs were opened again);
   * otherwise it gets a new node. A group moved from another window moves along.
   */
  private syncGroups(windowNodeId: NodeId, browserWindow: BrowserWindow): void {
    for (const group of browserWindow.groups ?? []) {
      let nodeId = this.groupNodes.get(group.id);
      if (nodeId === undefined) {
        const members = new Set(
          browserWindow.tabs.filter((t) => t.groupId === group.id).map((t) => t.id),
        );
        const candidates = this.tree
          .childrenOf(windowNodeId)
          .filter((n): n is GroupNode => n.type === 'group' && n.chromeGroupId === null)
          .map((n) => ({
            node: n,
            score: this.tree
              .descendantsOf(n.id)
              .filter(
                (t) => t.type === 'tab' && t.chromeTabId !== null && members.has(t.chromeTabId),
              ).length,
          }))
          .filter((c) => c.score > 0)
          .sort((a, b) => b.score - a.score);
        nodeId = candidates[0]?.node.id;
        if (nodeId === undefined) {
          nodeId = this.newId();
          this.tree.insert(
            { id: nodeId, type: 'group', chromeGroupId: group.id, color: group.color },
            windowNodeId,
          );
        }
        this.linkGroup(nodeId, group.id);
      } else if (this.windowOf(nodeId) !== windowNodeId) {
        this.tree.move(nodeId, windowNodeId);
      }
      this.tree.update<GroupNode>(nodeId, {
        title: group.title || undefined,
        color: group.color,
        collapsed: group.collapsed || undefined,
      });
    }
  }

  /**
   * Groups of the window the browser no longer has are kept as saved groups; empty groups
   * go away.
   */
  private dropStaleGroups(windowNodeId: NodeId, browserWindow: BrowserWindow): void {
    const current = new Set((browserWindow.groups ?? []).map((g) => g.id));
    for (const node of this.tree.childrenOf(windowNodeId)) {
      if (node.type !== 'group') continue;
      if (node.chromeGroupId !== null && browserWindow.groups && !current.has(node.chromeGroupId)) {
        this.unlinkGroup(node.id);
      }
      if (this.tree.require(node.id).children.length === 0) this.removeNode(node.id);
    }
  }

  /**
   * What the browser has to do so that its groups match the tree for one open window:
   * every open tab belongs to the group node it is in, or to none. `actual` holds each open
   * tab's current browser group (-1 for none), `there` the browser's groups of the window: a
   * group moved here from another window is a new one, as the browser takes the old one apart
   * when its tabs move between windows.
   */
  groupPlan(
    windowNodeId: NodeId,
    actual: ReadonlyMap<number, number>,
    there?: ReadonlySet<number>,
  ): GroupPlan {
    const plan: GroupPlan = { ungroup: [], join: [], create: [] };
    const window = this.tree.get(windowNodeId);
    if (window?.type !== 'window' || window.chromeWindowId === null) return plan;
    for (const node of this.tree.descendantsOf(windowNodeId)) {
      if (node.type !== 'tab' || node.chromeTabId === null) continue;
      const tabId = node.chromeTabId;
      const current = actual.get(tabId) ?? -1;
      const groupNodeId = this.groupOf(node.id);
      const group =
        groupNodeId === undefined ? undefined : (this.tree.require(groupNodeId) as GroupNode);
      if (!group) {
        if (current !== -1) plan.ungroup.push(tabId);
      } else if (
        group.chromeGroupId === null ||
        (there !== undefined && !there.has(group.chromeGroupId))
      ) {
        let entry = plan.create.find((c) => c.groupNodeId === group.id);
        if (!entry) {
          entry = {
            groupNodeId: group.id,
            tabIds: [],
            title: group.title ?? '',
            color: group.color,
            collapsed: group.collapsed ?? false,
          };
          plan.create.push(entry);
        }
        entry.tabIds.push(tabId);
      } else if (current !== group.chromeGroupId) {
        let entry = plan.join.find((j) => j.groupId === group.chromeGroupId);
        if (!entry) {
          entry = { groupId: group.chromeGroupId, tabIds: [] };
          plan.join.push(entry);
        }
        entry.tabIds.push(tabId);
      }
    }
    return plan;
  }

  /** Connects a group node to a browser group. */
  linkGroup(nodeId: NodeId, groupId: number): void {
    const node = this.tree.get(nodeId);
    if (node?.type !== 'group') return;
    if (node.chromeGroupId !== null) this.groupNodes.delete(node.chromeGroupId);
    this.tree.update<GroupNode>(nodeId, { chromeGroupId: groupId });
    this.groupNodes.set(groupId, nodeId);
  }

  /**
   * Puts tabs of one window (the window of the first) into a new group node at the place of
   * the first tab. The group starts out saved; the caller asks `groupPlan` what to do in the
   * browser. Returns the group node, or undefined if none of the nodes is a tab.
   */
  groupTabs(nodeIds: NodeId[], color?: SectionColor, id = this.newId()): NodeId | undefined {
    const windowNodeId = nodeIds
      .filter((id) => this.tree.get(id)?.type === 'tab')
      .map((id) => this.windowOf(id))[0];
    if (windowNodeId === undefined) return undefined;
    const tabs = nodeIds.filter(
      (id) => this.tree.get(id)?.type === 'tab' && this.windowOf(id) === windowNodeId,
    );
    const used = new Set(
      this.tree.childrenOf(windowNodeId).flatMap((n) => (n.type === 'group' ? [n.color] : [])),
    );
    if (this.tree.get(id)) return undefined;
    // At the place of the first tab's entry directly in the window.
    let anchor = tabs[0]!;
    while (this.tree.require(anchor).parentId !== windowNodeId) {
      anchor = this.tree.require(anchor).parentId!;
    }
    const anchorNode = this.tree.require(anchor);
    if (anchorNode.type === 'group') {
      // Tabs of a group go into a new group after it.
      this.tree.insert(
        { id, type: 'group', chromeGroupId: null, color: color ?? nextColor(used) },
        windowNodeId,
        this.tree.require(windowNodeId).children.indexOf(anchor) + 1,
      );
    } else {
      this.tree.insert(
        { id, type: 'group', chromeGroupId: null, color: color ?? nextColor(used) },
        windowNodeId,
        this.tree.require(windowNodeId).children.indexOf(anchor),
      );
    }
    for (const tabId of tabs) {
      if (!tabs.some((other) => other !== tabId && this.isAncestor(other, tabId))) {
        this.tree.move(tabId, id);
      }
    }
    return id;
  }

  private isAncestor(ancestorId: NodeId, nodeId: NodeId): boolean {
    for (let n = this.tree.get(nodeId); n && n.parentId !== null; n = this.tree.get(n.parentId)) {
      if (n.parentId === ancestorId) return true;
    }
    return false;
  }

  /**
   * Turns an open group and its tabs into saved ones. The caller then closes the tabs. A window
   * opened from the archive is kept when it closes next, as with `saveTab`.
   */
  saveGroup(nodeId: NodeId): number[] {
    const node = this.tree.get(nodeId);
    if (node?.type !== 'group') return [];
    this.keepNextClosing(nodeId);
    const tabIds: number[] = [];
    for (const n of this.tree.descendantsOf(nodeId)) {
      if (n.type === 'tab' && n.chromeTabId !== null) {
        tabIds.push(n.chromeTabId);
        this.noteAskedTab(n.id);
        this.unlinkTab(n.id);
      }
    }
    this.unlinkGroup(nodeId);
    return tabIds;
  }

  /** The browser group a node is in, following parents up to its window. */
  groupOf(nodeId: NodeId): NodeId | undefined {
    for (let n = this.tree.get(nodeId); n && n.type !== 'window';) {
      if (n.type === 'group' && n.id !== nodeId) return n.id;
      n = n.parentId === null ? undefined : this.tree.get(n.parentId);
    }
    return undefined;
  }

  /**
   * Updates a known tab. Returns false if the tab is unknown, in which case the caller
   * should sync its whole window.
   */
  tabUpdated(tab: BrowserTab): boolean {
    const nodeId = this.tabNodes.get(tab.id);
    if (nodeId === undefined) return false;
    const node = this.tree.require(nodeId) as TabNode;
    // A new window that may be one of a private list: read as a whole (`holdsBack`).
    if (node.url !== tab.url && this.mayHoldBack(this.windowOf(nodeId))) return false;
    if (
      node.url !== tab.url &&
      this.isFresh(this.freshTabs, nodeId) &&
      node.children.length === 0
    ) {
      // A new tab got its address only now: it may stand for a saved tab after all.
      const windowNodeId = this.windowOf(nodeId)!;
      const twin = this.savedTwin(windowNodeId, tab.url);
      if (twin) {
        this.freshTabs.delete(nodeId);
        this.unlinkTab(nodeId);
        this.tree.remove(nodeId);
        this.linkTab(twin.id, tab);
        return true;
      }
      this.updateTabProps(nodeId, tab);
      if (!this.adoptReopened(windowNodeId)) this.adoptIfFresh(windowNodeId);
      return true;
    }
    this.updateTabProps(nodeId, tab);
    return true;
  }

  /**
   * Whether a tab may be the only one of a window the browser is bringing back: then the
   * window is read again with each of its updates, as its place may come last.
   */
  mayBeReopened(tabId: number): boolean {
    if (this.reopened.cameAt(tabId) === undefined) return false;
    const nodeId = this.tabNodes.get(tabId);
    const windowNodeId = nodeId === undefined ? undefined : this.windowOf(nodeId);
    return windowNodeId !== undefined && this.tabsOf(windowNodeId).length === 1;
  }

  /** Whether `holdsBack` may have a say on a window of the tree: a new one, untouched. */
  private mayHoldBack(windowNodeId: NodeId | undefined): boolean {
    return (
      windowNodeId !== undefined &&
      this.isFresh(this.freshWindows, windowNodeId) &&
      !this.settledAlready(windowNodeId) &&
      this.isUntouchedWindow(windowNodeId) &&
      this.closedPrivate().length > 0
    );
  }

  /** Whether what a window is is settled: it was held back before, or Tab-Bat opened it. */
  private settledAlready(windowNodeId: NodeId): boolean {
    const id = (this.tree.get(windowNodeId) as WindowNode).chromeWindowId;
    return id !== null && (this.decided.has(id) || this.ours.has(id));
  }

  tabActivated(windowId: number, tabId: number): void {
    const windowNodeId = this.windowNodes.get(windowId);
    if (windowNodeId === undefined) return;
    // Saved tabs of the window lose the mark, too: the active one is open now.
    for (const node of this.tree.descendantsOf(windowNodeId)) {
      if (node.type === 'tab') {
        this.tree.update<TabNode>(node.id, { active: node.chromeTabId === tabId });
      }
    }
  }

  /**
   * The browser swapped a tab for another one with a new id: after prerendering, and in
   * Chrome when it unloads a tab (Tab-Bat opening without loading, the browser's memory
   * saver). The entry of the old id takes the new one, with its place, nesting and marks.
   * Other events may have brought the new tab first: an entry made meanwhile for it goes
   * into the old one (see `linkTab`), and an entry let go meanwhile because its tab looked
   * gone takes the new tab back while it is still in the window the tab is in.
   */
  tabReplaced(addedTab: BrowserTab, removedTabId: number): void {
    // In a window held back: the one it swaps is not there any more when that is decided.
    for (const held of this.heldBack.values()) {
      if (!held.read.tabs.some((t) => t.id === removedTabId)) continue;
      const tabs = held.read.tabs.map((t) => (t.id === removedTabId ? addedTab : t));
      held.read = { ...held.read, tabs };
    }
    const nodeId = this.tabNodes.get(removedTabId) ?? this.letGoOf(removedTabId, addedTab);
    if (nodeId === undefined) return;
    this.linkTab(nodeId, addedTab);
  }

  /** The saved entry that let go of a browser tab recently, in the window of `tab`. */
  private letGoOf(tabId: number, tab: BrowserTab): NodeId | undefined {
    const recent = this.unlinkedTabs.get(tabId);
    if (recent === undefined || this.now() - recent.at > TreeSync.FRESH_MS) return undefined;
    const node = this.tree.get(recent.nodeId);
    if (node?.type !== 'tab' || node.chromeTabId !== null) return undefined;
    const windowNodeId = this.windowNodes.get(tab.windowId);
    if (windowNodeId === undefined || this.windowOf(node.id) !== windowNodeId) return undefined;
    return node.id;
  }

  /**
   * A tab was closed in the browser. Tabs that close because their window closes are left
   * to `windowRemoved`, which decides whether they are kept.
   */
  tabRemoved(tabId: number, { isWindowClosing = false }: { isWindowClosing?: boolean } = {}): void {
    remember(this.closedTabs, tabId, { at: this.now() }, TreeSync.FRESH_MS);
    // One closed and kept with its window: saved once that close is finished (`keepAskedTabs`).
    if (isWindowClosing) return;
    // The last open tab takes the window along: what was in it is known only now.
    const nodeId = this.tabNodes.get(tabId);
    const windowNodeId = nodeId === undefined ? undefined : this.windowOf(nodeId);
    if (windowNodeId !== undefined && this.openTabsOf(windowNodeId).length === 1) {
      this.noteClosing(windowNodeId);
    }
    // Closed and kept a while ago, its page's question answered only now: it stays saved.
    const kept = nodeId !== undefined && this.isClosedKept(tabId);
    this.askedTabs.delete(tabId);
    if (kept) {
      this.leftHeldBack([tabId]);
      this.unlinkTab(nodeId);
      return;
    }
    this.dropTab(tabId);
  }

  /**
   * A tab now shows Tab-Bat's own page, which is not part of the tree: its entry goes as on a
   * close, but the tab is still open and not noted as closed, so that it comes back at once
   * when it goes to another page.
   */
  tabUntracked(tabId: number): void {
    this.dropTab(tabId);
  }

  /**
   * Tab by tab: an open tab that closes is done. It keeps neither the reading mark nor a place
   * in the queue, though its entry may stay saved (a note, a favorite mark).
   */
  doneReading(nodeId: NodeId): void {
    const tab = this.tree.get(nodeId);
    if (tab?.type !== 'tab') return;
    const done: Partial<TabNode> = {};
    if (tab.readingMark) done.readingMark = undefined;
    if (tab.queueOrder !== undefined) done.queueOrder = undefined;
    if (Object.keys(done).length > 0) this.tree.update<TabNode>(nodeId, done);
  }

  /** The entry of a tab that is gone from the tree: kept as saved where it is kept, else removed. */
  private dropTab(tabId: number): void {
    this.leftHeldBack([tabId]);
    const nodeId = this.tabNodes.get(tabId);
    if (nodeId === undefined) return;
    const node = this.tree.get(nodeId);
    const window = windowOf(this.tree.map, nodeId);
    if (node && isKeptIn(node, window)) {
      // A tab with a note (as in TO), a star or the mark "Open with the window" is kept. Tab by tab it is done all the same:
      // its reading mark goes, and moves on (`settleReadingMarks`), and it waits no more.
      if (window?.nextOnClose) this.doneReading(nodeId);
      this.unlinkTab(nodeId);
      return;
    }
    // A tab of a ghost stays as the saved entry it was in the archive.
    const windowNodeId = this.windowOf(nodeId);
    if (windowNodeId !== undefined && this.isGhost(windowNodeId)) {
      this.unlinkTab(nodeId);
      return;
    }
    // Nested tabs are still open in the browser: they take the closed tab's place.
    this.liftChildren(nodeId);
    this.removeNode(nodeId);
  }

  /**
   * A window was closed in the browser. That can be the user closing one window or the
   * browser shutting down, which closes every window. The two look the same at first, so
   * the window is only marked as closing here. If the browser keeps running, the caller
   * finishes the closing a moment later with `finishPendingClosings`. If the browser ends
   * first, the next session's `reconcile` finds the window still marked and keeps it.
   */
  windowRemoved(windowId: number): void {
    this.kinds.delete(windowId);
    this.apart.delete(windowId);
    this.closingByUs.delete(windowId);
    this.stayedOpen.delete(windowId);
    this.ownWindows.delete(windowId);
    this.heldBack.delete(windowId);
    this.decided.delete(windowId);
    this.ours.delete(windowId);
    const nodeId = this.windowNodes.get(windowId);
    if (nodeId === undefined) {
      this.stayed.delete(windowId);
      return;
    }
    this.noteLateAnswer(windowId, nodeId);
    // The window ends: a mark that follows the tab in front and was not written yet (the
    // background writes it a moment after a switch) is set now, so that the tab in front
    // opens first next time; also when the browser is ending.
    this.markFront(nodeId);
    this.noteClosing(nodeId);
    this.tree.update<WindowNode>(nodeId, { closingSince: this.now() });
  }

  /**
   * A private window closed: nothing of it stays, at once (no grace period: a private
   * window is not kept for the next session anyway). Gives its node as it was, or undefined.
   */
  privateWindowClosed(windowId: number): NodeId | undefined {
    const nodeId = this.windowNodes.get(windowId);
    if (nodeId === undefined || !this.privacy.neverStored(listOf(this.tree.map, nodeId)))
      return undefined;
    this.kinds.delete(windowId);
    this.apart.delete(windowId);
    // Nor of what it was when Tab-Bat closed it before (it stayed open).
    this.closingByUs.delete(windowId);
    this.stayed.delete(windowId);
    this.stayedOpen.delete(windowId);
    this.removeNode(nodeId);
    for (const [tabId, asked] of this.askedTabs) {
      if (!this.tree.get(asked.nodeId)) this.askedTabs.delete(tabId);
    }
    return nodeId;
  }

  /**
   * Tab-Bat opened this window for itself (its small window of the browser's menus): it is
   * no window of the tree, not now, not after a later read or a reconcile, until it closes.
   * Firefox shows its page as a blank tab first, which may already have made it one: that
   * goes (`forgetWindow`), so its blank tab reaches neither storage nor sync for good, and
   * its close is no step to undo.
   */
  ownWindow(windowId: number): void {
    this.ownWindows.add(windowId);
    this.forgetWindow(windowId);
  }

  /**
   * A browser window turned out to be one Tab-Bat does not track (its own tree window:
   * Firefox shows its page as a blank tab first). Its node goes away, unless it holds
   * something saved, which then stays as a saved window: what closing keeps (`finishClosing`),
   * saved entries, an open tab that is kept (`isKeptIn`), a favourite group.
   */
  forgetWindow(windowId: number): void {
    const nodeId = this.windowNodes.get(windowId);
    if (nodeId === undefined) return;
    const node = this.tree.require(nodeId) as WindowNode;
    const keep =
      staysWhenClosed(this.tree.map, node) ||
      this.tree
        .descendantsOf(nodeId)
        .some((n) => !isOpen(n) || isKeptIn(n, node) || isFavoriteGroup(n));
    if (keep) this.unlinkWindow(nodeId);
    else this.removeNode(nodeId);
  }

  /**
   * Finishes the closing of windows that were marked at least `minAgeMs` ago. Returns the
   * ids of those windows (some of which no longer exist afterwards).
   */
  finishPendingClosings(minAgeMs = 0): NodeId[] {
    const cutoff = this.now() - minAgeMs;
    const finished: NodeId[] = [];
    for (const node of [...this.tree.all()]) {
      if (
        node.type === 'window' &&
        node.closingSince !== undefined &&
        node.closingSince <= cutoff
      ) {
        this.finishClosing(node.id);
        finished.push(node.id);
      }
    }
    return finished;
  }

  /** Finishes the closing of one window now, without waiting. */
  finishClosingOf(nodeId: NodeId): void {
    const node = this.tree.get(nodeId);
    if (node?.type === 'window' && node.closingSince !== undefined) this.finishClosing(nodeId);
  }

  /**
   * A window the user closed goes to the archive, unless it is kept (named, a favourite,
   * one by one only, marked "Open at start" by itself or with its section) or holds saved tabs, notes, separators or tabs with a note or a star.
   * One of new tab pages only goes away instead.
   * A kept window stays with all its tabs. Any other window keeps only those entries; its
   * other open tabs go to the archive as a window of their own. What happens is decided by
   * `closingOutcome`, which the tree also shows while the window is closing.
   */
  private finishClosing(nodeId: NodeId): void {
    const listId = listOf(this.tree.map, nodeId);
    // A window of a list kept in memory only: nothing of it stays.
    if (this.privacy.neverStored(listId)) {
      this.removeNode(nodeId);
      return;
    }
    const closing = this.tree.require(nodeId) as WindowNode;
    const wish = this.lateWish(closing);
    this.keepAskedTabs(nodeId, closing.closingSince ?? this.now());
    this.tree.update<WindowNode>(nodeId, { closingSince: undefined });
    if (wish !== undefined) {
      this.letGoOfWindow(nodeId);
      if (wish === 'archive') this.moveToArchive([nodeId]);
      return;
    }
    if (this.closeGhost(nodeId)) return;
    const node = this.tree.require(nodeId) as WindowNode;
    const follows = this.marksFollowFront();
    const outcome = closingOutcome(this.tree.map, nodeId, this.sizeOf(listId), false, follows);
    if (outcome === 'keep') {
      this.unlinkWindow(nodeId);
      return;
    }
    if (outcome === 'remove') {
      // Nothing of it stays: no archive, no entries, or new tab pages only (`closing.ts`).
      this.removeNode(nodeId);
      return;
    }
    if (outcome === 'archive') {
      this.archive(nodeId);
      return;
    }
    const descendants = this.tree.descendantsOf(nodeId);
    // The open tabs do not just go: into the archive, as a window of their own, like a
    // window of open tabs only. Saved entries below them stay in the window, in their place.
    const open: NodeId[] = [];
    for (const n of goingTabs(descendants, node, follows)) {
      if (this.tree.get(n.id)) {
        this.liftChildren(n.id);
        open.push(n.id);
      }
    }
    if (outcome === 'trim') {
      // No archive, or new tab pages only (`closing.ts`): they go.
      for (const id of open) this.removeNode(id);
    } else if (open.length > 0) {
      const rescueId = this.newId();
      const index = this.tree.root.children.indexOf(nodeId) + 1;
      this.tree.insert(
        {
          id: rescueId,
          type: 'window',
          chromeWindowId: null,
          createdAt: this.now(),
          ...(node.listId !== undefined ? { listId: node.listId } : {}),
        },
        ROOT_ID,
        index,
      );
      for (const id of open) {
        this.unlinkTab(id);
        this.tree.move(id, rescueId);
      }
      this.archive(rescueId);
    }
    for (const n of descendants) {
      if (n.type === 'group' && this.tree.get(n.id)?.children.length === 0) this.removeNode(n.id);
    }
    this.unlinkWindow(nodeId);
  }

  private archive(nodeId: NodeId): void {
    // A window whose tabs were all moved elsewhere is not worth keeping.
    const listId = this.tree.require(nodeId).listId ?? MAIN_LIST;
    if (this.sizeOf(listId) === 0 || this.tree.require(nodeId).children.length === 0) {
      this.removeNode(nodeId);
      return;
    }
    this.unlinkWindow(nodeId);
    this.tree.update<WindowNode>(nodeId, this.inArchiveNow());
    // Only its own list: another list's archive is trimmed when its own windows close or
    // its size shrinks (after a backup), not by a window closing elsewhere.
    this.pruneArchive([listId]);
  }

  /**
   * The archived windows pruning would delete: the oldest beyond the archive size, in each
   * list (or in `lists`). What the user chose to keep is never among them (see `archive.ts`).
   */
  archiveSurplus(lists?: Iterable<ListId>, first?: ReadonlySet<NodeId>): NodeId[] {
    return archiveSurplus(
      this.tree.all(),
      (id) => this.tree.get(id),
      (listId) => this.sizeOf(listId),
      lists === undefined ? undefined : new Set(lists),
      first,
    );
  }

  /**
   * "Move to the archive": windows, open or saved, go to the top of the archive of their list
   * whole, with everything in them and their marks (a name and a star stay, and the archive
   * never deletes such a window). Decided on the tree as it is now (`intoArchive`): the windows
   * that find no room stay as they are. The oldest windows beyond the archive's size go, never
   * one that was just moved there. The caller then closes `windowIds` in the browser.
   */
  moveToArchive(nodeIds: readonly NodeId[]): MovedToArchive {
    const { go, full } = intoArchive(
      (id) => this.tree.get(id),
      nodeIds,
      (listId) => this.sizeOf(listId),
    );
    const asked = new Set(
      nodeIds.filter((id) => this.tree.get(id) && !isArchivedWindow(this.tree.get(id))),
    );
    const moved: MovedToArchive = {
      archived: go,
      full,
      others: asked.size - go.length - full.length,
      windowIds: [],
      reopen: [],
      dropped: 0,
    };
    const lists = new Set<ListId>();
    for (const id of go) {
      const { chromeWindowId } = this.tree.require(id) as WindowNode;
      if (chromeWindowId !== null) {
        moved.windowIds.push(chromeWindowId);
        moved.reopen.push(id);
      }
      this.saveWindow(id);
      this.tree.update<WindowNode>(id, this.inArchiveNow());
      const asked = chromeWindowId === null ? undefined : this.closingByUs.get(chromeWindowId);
      if (asked) this.noteAskedAfter(asked, 'archive');
      lists.add(listOf(this.tree.map, id));
    }
    const surplus = this.archiveSurplus(lists, new Set(go));
    for (const id of surplus) this.tree.remove(id);
    moved.dropped = surplus.length;
    return moved;
  }

  /** The fields of a window that goes to the archive now: taken back once no longer counts. */
  private inArchiveNow(): Partial<WindowNode> {
    return { archivedAt: this.now(), keepInList: undefined };
  }

  /**
   * "Move back to the list": windows leave the archive without being opened, with everything in
   * them, and stay in the list when they are closed later (`keepInList`). Each stands where it
   * stood on the top level of its list all along. Gives the windows that were in the archive.
   */
  takeFromArchive(nodeIds: readonly NodeId[]): NodeId[] {
    const taken = [...new Set(nodeIds)].filter((id) => isArchivedWindow(this.tree.get(id)));
    for (const id of taken) {
      this.tree.update<WindowNode>(id, { archivedAt: undefined, keepInList: true });
    }
    return taken;
  }

  /**
   * An entry of the top level goes to the end of a list ("Move to list ›", a drop on its head):
   * last on the top level, where the lists are grouped. A window from the archive is taken back.
   */
  moveToListEnd(nodeId: NodeId, listId: ListId): void {
    if (this.tree.get(nodeId)?.parentId !== ROOT_ID) return;
    this.tree.move(nodeId, ROOT_ID);
    this.tree.update(nodeId, { listId });
    this.takeFromArchive([nodeId]);
  }

  /** Deletes the oldest archived windows beyond the archive size, in each list (or in `lists`). */
  pruneArchive(lists?: Iterable<ListId>): void {
    for (const id of this.archiveSurplus(lists)) this.tree.remove(id);
  }

  /**
   * Imported archived windows beyond the archive size of their list come in as saved
   * windows, the oldest first: the next window closing would delete them otherwise, without
   * a backup or a word. Gives how many.
   */
  keepArchiveSurplus(imported: Iterable<NodeId>): number {
    const ids = new Set(imported);
    const lists = new Set<ListId>();
    for (const id of ids) {
      const node = this.tree.get(id);
      if (isArchivedWindow(node)) {
        lists.add(node.listId ?? MAIN_LIST);
      }
    }
    if (lists.size === 0) return 0;
    const surplus = this.archiveSurplus(lists);
    // How many each list is over, taken from its imported windows, the oldest first.
    const over = new Map<ListId, number>();
    for (const id of surplus) {
      const listId = this.tree.get(id)?.listId ?? MAIN_LIST;
      over.set(listId, (over.get(listId) ?? 0) + 1);
    }
    const candidates = [...ids]
      .map((id) => this.tree.get(id))
      .filter(
        (n): n is WindowNode & { archivedAt: number } =>
          n?.type === 'window' &&
          n.archivedAt !== undefined &&
          // One the archive never deletes takes no room: taking it out would make none.
          !holdsKept((id) => this.tree.get(id), n.id),
      )
      .sort((a, b) => a.archivedAt - b.archivedAt);
    let count = 0;
    for (const node of candidates) {
      const listId = node.listId ?? MAIN_LIST;
      const left = over.get(listId) ?? 0;
      if (left === 0) continue;
      over.set(listId, left - 1);
      this.tree.update<WindowNode>(node.id, { archivedAt: undefined });
      count++;
    }
    return count;
  }

  /**
   * Moves a node in the tree, as with drag and drop, and says what the browser has to do
   * to match. A window moved inside another one is merged into it (see `merge`). What may
   * go where is decided by `canMove`; moves that are not allowed return undefined.
   */
  move(
    nodeId: NodeId,
    targetId: NodeId,
    position: DropPosition,
    { alone = false, keepOpen = false }: { alone?: boolean; keepOpen?: boolean } = {},
  ): MoveResult | undefined {
    const listId = this.tree.get(targetId) ? listOf(this.tree.map, targetId) : undefined;
    const result = this.moveWithin(nodeId, targetId, position, { alone, keepOpen });
    // On the top level, an entry belongs to the list it landed in.
    const node = this.tree.get(nodeId);
    // A window the user moved is one to keep: no longer a ghost (see `ghost.ts`). One with a tab
    // closed and kept stays whole when it closes, also after a move.
    if (
      result &&
      node?.type === 'window' &&
      node.fromArchive !== undefined &&
      node.fromArchive !== KEPT_FROM_ARCHIVE
    ) {
      this.tree.update<WindowNode>(nodeId, { fromArchive: undefined });
    }
    if (result && node && listId !== undefined) {
      if (node.parentId === ROOT_ID && node.listId !== listId) this.tree.update(nodeId, { listId });
      if (node.parentId !== ROOT_ID && node.listId !== undefined) {
        this.tree.update(nodeId, { listId: undefined });
      }
    }
    // Dragged out of the archive, it is in the list, where it was dropped.
    if (result) this.takeFromArchive([nodeId]);
    return result;
  }

  private moveWithin(
    nodeId: NodeId,
    targetId: NodeId,
    position: DropPosition,
    { alone = false, keepOpen = false }: { alone?: boolean; keepOpen?: boolean } = {},
  ): MoveResult | undefined {
    if (!canMove(this.tree.map, nodeId, targetId, position, { alone })) return undefined;
    const node = this.tree.require(nodeId);
    if (node.type === 'window' && position === 'inside') {
      return this.merge(nodeId, targetId, { keepOpen });
    }
    if (node.type === 'separator' && node.parentId === ROOT_ID && !alone) {
      return this.moveSection(nodeId, targetId, position);
    }

    const sourceWindowId = this.windowOf(nodeId);
    this.placeNode(nodeId, targetId, position);

    // The moved node and everything below it, as far as it is open in the browser.
    const moved = [node, ...this.tree.descendantsOf(nodeId)];
    const openTabIds = moved.flatMap((n) =>
      n.type === 'tab' && n.chromeTabId !== null ? [n.chromeTabId] : [],
    );
    if (openTabIds.length === 0 || node.type === 'window') return { kind: 'none' };
    const destination = this.tree.require(this.windowOf(nodeId)!) as WindowNode;

    if (destination.chromeWindowId === null && keepOpen) {
      // Into a saved window that opens with them: they stay open.
      return { kind: 'open-window', windowNodeId: destination.id, tabIds: openTabIds };
    }
    if (destination.chromeWindowId === null) {
      // Into a saved window: the tabs close in the browser and stay saved in the tree.
      for (const n of moved) if (n.type === 'tab' && n.chromeTabId !== null) this.unlinkTab(n.id);
      for (const n of moved) if (n.type === 'group') this.unlinkGroup(n.id);
      return { kind: 'close-tabs', tabIds: openTabIds };
    }

    const inOrder = this.tree.descendantsOf(destination.id);
    const first = inOrder.findIndex((n) => n.id === nodeId);
    const openTabId = (n: TreeNode) =>
      n.type === 'tab' ? (n.chromeTabId ?? undefined) : undefined;
    return {
      kind: 'move-tabs',
      tabIds: openTabIds,
      windowId: destination.chromeWindowId,
      sameWindow: sourceWindowId === destination.id,
      nextTabId: inOrder
        .slice(first + moved.length)
        .map(openTabId)
        .find((id) => id !== undefined),
      previousTabId: inOrder
        .slice(0, first)
        .map(openTabId)
        .findLast((id) => id !== undefined),
    };
  }

  /**
   * Moves a section (its separator with the entries up to the next one) as a whole, see
   * `sectionDropIndex`. Nothing changes in the browser.
   */
  private moveSection(
    separatorId: NodeId,
    targetId: NodeId,
    position: DropPosition,
  ): MoveResult | undefined {
    const index = sectionDropIndex(this.tree.map, separatorId, targetId, position);
    if (index === undefined) return undefined;
    const block = sectionBlock(this.tree.map, separatorId);
    // The index counts within the section's list: put the block before the entry
    // of that list that stands there, or after the list's last entry.
    const listRest = listTop(this.tree.map, separatorId).filter((id) => !block.includes(id));
    const rest = this.tree.root.children.filter((id) => !block.includes(id));
    const anchor = listRest[index];
    const at =
      anchor !== undefined
        ? rest.indexOf(anchor)
        : listRest.length > 0
          ? rest.indexOf(listRest.at(-1)!) + 1
          : this.tree.root.children.indexOf(block[0]!);
    rest.splice(at, 0, ...block);
    this.tree.reorderChildren(ROOT_ID, rest);
    return { kind: 'none' };
  }

  /**
   * Merges a window into another: its tabs, with their nested tabs, go to the end of the
   * target window, and the source window goes away. The target keeps its name, or takes the
   * source's name if it has none. Says what the browser has to do to match, like `move`.
   *
   * An open source window stays in the tree, empty, until the browser closes it after its
   * last tab has left; as an empty window it is then dropped instead of archived.
   */
  merge(
    sourceId: NodeId,
    targetId: NodeId,
    { keepOpen = false }: { keepOpen?: boolean } = {},
  ): MoveResult | undefined {
    const source = this.tree.get(sourceId);
    const target = this.tree.get(targetId);
    if (source?.type !== 'window' || target?.type !== 'window' || sourceId === targetId) {
      return undefined;
    }
    const openTabId = (n: TreeNode) =>
      n.type === 'tab' ? (n.chromeTabId ?? undefined) : undefined;
    const previousTabId = this.tree
      .descendantsOf(targetId)
      .map(openTabId)
      .findLast((id) => id !== undefined);
    const moved = this.tree.descendantsOf(sourceId);

    for (const childId of [...source.children]) this.tree.move(childId, targetId);
    if (source.name) {
      if (!target.name) this.tree.update<WindowNode>(targetId, { name: source.name });
      this.tree.update<WindowNode>(sourceId, { name: undefined });
    }
    if (source.locked) this.tree.update<WindowNode>(targetId, { locked: true });
    if (source.keepInList && target.archivedAt === undefined) {
      this.tree.update<WindowNode>(targetId, { keepInList: true });
    }
    if (source.favoriteAt !== undefined) {
      if (target.favoriteAt === undefined)
        this.tree.update<WindowNode>(targetId, { favoriteAt: source.favoriteAt });
      this.tree.update<WindowNode>(sourceId, { favoriteAt: undefined });
    }
    if (source.chromeWindowId === null) this.removeNode(sourceId);

    const openTabIds = moved.map(openTabId).filter((id) => id !== undefined);
    if (openTabIds.length === 0) return { kind: 'none' };
    if (target.chromeWindowId === null && keepOpen) {
      return { kind: 'open-window', windowNodeId: targetId, tabIds: openTabIds };
    }
    if (target.chromeWindowId === null) {
      for (const n of moved) if (n.type === 'tab' && n.chromeTabId !== null) this.unlinkTab(n.id);
      return { kind: 'close-tabs', tabIds: openTabIds };
    }
    return {
      kind: 'move-tabs',
      tabIds: openTabIds,
      windowId: target.chromeWindowId,
      sameWindow: false,
      previousTabId,
    };
  }

  /**
   * Moves tabs (with their nested tabs) into a new window right after the window of the
   * first one. The new window starts out saved; if any of the tabs are open, the caller
   * opens a browser window for them and links it with `linkWindow`. Returns the new window
   * and the open tabs in tree order, or undefined if none of the nodes is a tab.
   */
  newWindowWith(nodeIds: NodeId[]): { windowNodeId: NodeId; openTabIds: number[] } | undefined {
    const tabs = nodeIds.filter((id) => {
      const type = this.tree.get(id)?.type;
      return type === 'tab' || type === 'group';
    });
    if (tabs.length === 0) return undefined;
    const sourceWindowId = this.windowOf(tabs[0]!)!;
    const index = this.tree.root.children.indexOf(sourceWindowId) + 1;
    const windowNodeId = this.newId();
    this.tree.insert(
      {
        id: windowNodeId,
        type: 'window',
        chromeWindowId: null,
        createdAt: this.now(),
        listId: listOf(this.tree.map, sourceWindowId),
      },
      ROOT_ID,
      index,
    );
    for (const id of tabs) this.tree.move(id, windowNodeId);
    const openTabIds = this.tree
      .descendantsOf(windowNodeId)
      .flatMap((n) => (n.type === 'tab' && n.chromeTabId !== null ? [n.chromeTabId] : []));
    return { windowNodeId, openTabIds };
  }

  /**
   * Moves entries from inside windows (see `looseIntoList`) into a new saved window at the
   * end of a list: put on the list's head. What is open of them opens that window with them
   * (`keepOpen`) or closes and stays saved there, as moving tabs into a saved window does.
   * Undefined unless all of them are inside a window.
   */
  newWindowInList(
    nodeIds: readonly NodeId[],
    listId: ListId,
    { keepOpen = false }: { keepOpen?: boolean } = {},
  ): { windowNodeId: NodeId; result: MoveResult } | undefined {
    const windowNodeId = this.windowAtEnd(nodeIds, listId);
    if (windowNodeId === undefined) return undefined;
    for (const id of nodeIds) this.tree.move(id, windowNodeId);
    const moved = this.tree.descendantsOf(windowNodeId);
    const tabIds = moved.flatMap((n) =>
      n.type === 'tab' && n.chromeTabId !== null ? [n.chromeTabId] : [],
    );
    if (tabIds.length === 0) return { windowNodeId, result: { kind: 'none' } };
    if (keepOpen) return { windowNodeId, result: { kind: 'open-window', windowNodeId, tabIds } };
    for (const n of moved) if (n.type === 'tab' && n.chromeTabId !== null) this.unlinkTab(n.id);
    for (const n of moved) if (n.type === 'group') this.unlinkGroup(n.id);
    return { windowNodeId, result: { kind: 'close-tabs', tabIds } };
  }

  /**
   * Copies entries from inside windows (see `looseIntoList`) with everything below them into
   * a new saved window at the end of a list, as saved entries. Gives the window's id.
   */
  copyIntoNewWindow(nodeIds: readonly NodeId[], listId: ListId): NodeId | undefined {
    const windowNodeId = this.windowAtEnd(nodeIds, listId);
    if (windowNodeId === undefined) return undefined;
    for (const id of nodeIds) {
      this.tree.move(this.cloneBeside(id, this.tree.require(id).parentId!), windowNodeId);
    }
    return windowNodeId;
  }

  /** A new saved window at the end of a list, if all the entries are inside windows. */
  private windowAtEnd(nodeIds: readonly NodeId[], listId: ListId): NodeId | undefined {
    const inside = (id: NodeId) => {
      const node = this.tree.get(id);
      return node !== undefined && node.type !== 'window' && this.windowOf(id) !== undefined;
    };
    if (nodeIds.length === 0 || !nodeIds.every(inside)) return undefined;
    const windowNodeId = this.newId();
    this.tree.insert(
      { id: windowNodeId, type: 'window', chromeWindowId: null, createdAt: this.now(), listId },
      ROOT_ID,
    );
    return windowNodeId;
  }

  private placeNode(nodeId: NodeId, targetId: NodeId, position: DropPosition): void {
    if (position === 'inside') {
      this.tree.move(nodeId, targetId);
      return;
    }
    const target = this.tree.require(targetId);
    const parentId = target.parentId!;
    // Take the node out first, so that the target's index is the one after the move.
    const siblings = this.tree.require(parentId).children.filter((id) => id !== nodeId);
    const index = siblings.indexOf(targetId) + (position === 'after' ? 1 : 0);
    this.tree.move(nodeId, parentId, index > siblings.length ? undefined : index);
  }

  /**
   * Marks windows as favourites or takes the mark away. Returns how many changed; a window
   * that is a favourite already keeps the time it was marked.
   */
  setFavorite(nodeIds: NodeId[], favorite: boolean): number {
    let changed = 0;
    for (const id of nodeIds) {
      const node = this.tree.get(id);
      if (!node || !canBeFavorite(node) || (node.favoriteAt !== undefined) === favorite) continue;
      this.tree.update<WindowNode | TabNode | GroupNode | SeparatorNode>(id, {
        favoriteAt: favorite ? this.now() : undefined,
        ...(node.type === 'window' ? this.leavesArchive(node, favorite) : {}),
      });
      // A favourite group keeps its window: out of the archive with it.
      const window = node.type === 'group' ? this.tree.get(this.windowOf(id) ?? '') : undefined;
      if (favorite && window?.type === 'window') {
        this.tree.update<WindowNode>(window.id, this.leavesArchive(window, true));
      }
      changed++;
    }
    return changed;
  }

  /** Remembers when a browser window came to the front (for the quick list). */
  windowFocused(windowId: number): void {
    const held = this.heldBack.get(windowId);
    if (held) held.focusedAt = this.now();
    const nodeId = this.windowNodes.get(windowId);
    if (nodeId !== undefined) this.tree.update<WindowNode>(nodeId, { lastFocusedAt: this.now() });
  }

  /**
   * An archived window that is named, starred or set to one by one only leaves the
   * archive: it is kept like a window closed that way (and pruning would skip it anyway).
   * Only a mark it did not have: one moved there with its name stays when it gets another.
   */
  private leavesArchive(node: WindowNode, kept: unknown): Partial<WindowNode> {
    return kept && node.archivedAt !== undefined ? { archivedAt: undefined } : {};
  }

  /** Locks windows or unlocks them. Returns how many changed. */
  setLocked(nodeIds: NodeId[], locked: boolean): number {
    let changed = 0;
    for (const id of nodeIds) {
      const node = this.tree.get(id);
      if (node?.type !== 'window' || Boolean(node.locked) === locked) continue;
      this.tree.update<WindowNode>(id, {
        locked: locked || undefined,
        ...this.leavesArchive(node, locked),
      });
      changed++;
    }
    return changed;
  }

  /**
   * Whether opening all saved tabs of a window open in part would open a window set to one
   * by one only as a whole. Its tabs and groups still open; the saved window itself opens as
   * `opensWith` says.
   */
  blockedByLock(nodeId: NodeId): boolean {
    const node = this.tree.get(nodeId);
    return node?.type === 'window' && Boolean(node.locked);
  }

  /**
   * How many tabs opening a node would open: a saved window or group all its saved tabs (a
   * window set to one by one only those `opensWith` gives), a saved tab one. With `all`, the
   * saved tabs of a partly open window.
   */
  tabsToOpen(nodeId: NodeId, { all = false }: { all?: boolean } = {}): number {
    const node = this.tree.get(nodeId);
    if (!node) return 0;
    if (!all && node.type === 'window' && node.locked && node.chromeWindowId === null) {
      return openingTabs(opensWith(this.tree.map, nodeId)).length;
    }
    const saved = () =>
      this.tree.descendantsOf(nodeId).filter((n) => n.type === 'tab' && n.chromeTabId === null)
        .length;
    if (all) return node.type === 'window' && node.chromeWindowId !== null ? saved() : 0;
    // A saved group in an open window opens its tabs there.
    if (node.type === 'group') return saved();
    const plan = this.restorePlan(nodeId);
    if (!plan) return 0;
    return plan.kind === 'tab' ? 1 : plan.tabs.length;
  }

  /**
   * Sets the text of a node: the name of a window, the text of a note or separator. An
   * empty name or separator text removes it; a note keeps its line breaks.
   */
  rename(nodeId: NodeId, text: string): void {
    const node = this.tree.get(nodeId);
    if (node?.type === 'window') {
      const name = text.trim() || undefined;
      this.tree.update<WindowNode>(nodeId, {
        name,
        ...this.leavesArchive(node, name && !node.name),
      });
    } else if (node?.type === 'separator') {
      this.tree.update<SeparatorNode>(nodeId, { text: text.trim() || undefined });
    } else if (node?.type === 'group') {
      this.tree.update<GroupNode>(nodeId, { title: text.trim() || undefined });
    } else if (node?.type === 'tab') {
      this.tree.update<TabNode>(nodeId, { note: text.trim() || undefined });
    } else if (node?.type === 'note') {
      if (isSeparatorText(text) && node.children.length === 0) {
        // A note of just "---", "===" or "..." becomes a separator, as in TO.
        const separator: SeparatorNode = {
          id: node.id,
          type: 'separator',
          parentId: node.parentId,
          children: [],
        };
        this.tree.changeType(separator);
      } else {
        this.tree.update<NoteNode>(nodeId, { text: text.trim() });
      }
    }
  }

  /** Gives a separator (a section) a colour, or takes it away; a group always has one. */
  setColor(nodeId: NodeId, color: SectionColor | undefined): void {
    const type = this.tree.get(nodeId)?.type;
    if (type === 'separator') this.tree.update<SeparatorNode>(nodeId, { color });
    else if (type === 'group' && color) this.tree.update<GroupNode>(nodeId, { color });
  }

  /**
   * Adds a note or separator as child of a node, at an index (appended without one).
   * Returns false if it may not go there.
   */
  insertNode(
    node: Extract<NewNode, { type: 'note' | 'separator' }>,
    parentId: NodeId,
    index?: number,
  ): boolean {
    const probe = { ...node, parentId, children: [] } as TreeNode;
    if (this.tree.get(node.id) || !canContain(this.tree.map, parentId, probe)) return false;
    this.tree.insert(node, parentId, index);
    return true;
  }

  /** Keeps tabs in a clean-up: they count as used now and are not suggested for a while. */
  keepTabs(nodeIds: readonly NodeId[], now: number): number {
    let kept = 0;
    for (const id of nodeIds) {
      if (this.tree.get(id)?.type !== 'tab') continue;
      this.tree.update<TabNode>(id, { keptAt: now });
      kept++;
    }
    return kept;
  }

  /** Collapses or expands all windows or all sections; returns the changed entries. */
  collapseAll(scope: CollapseScope, collapsed: boolean): NodeId[] {
    const ids = collapseChanges(this.tree.map, scope, collapsed);
    for (const id of ids) this.tree.update(id, { collapsed: collapsed || undefined });
    return ids;
  }

  setCollapsed(nodeId: NodeId, collapsed: boolean): void {
    const node = this.tree.get(nodeId);
    if (!node || node.type === 'root') return;
    this.tree.update(nodeId, { collapsed: collapsed || undefined });
  }

  /**
   * Turns an open tab into a saved one. The caller then closes it in the browser. A window
   * opened from the archive is kept when it closes next (`keepNextClosing`).
   */
  saveTab(nodeId: NodeId): void {
    this.keepNextClosing(nodeId);
    this.noteAskedTab(nodeId);
    this.unlinkTab(nodeId);
  }

  /**
   * "Close and keep" on something in a window opened from the archive: the window is no ghost
   * any more and stays whole when it closes next (`KEPT_FROM_ARCHIVE`). Then it is a saved
   * window like any other, as after "Close and keep" on the window itself (`saveWindow`).
   */
  private keepNextClosing(nodeId: NodeId): void {
    const windowId = this.windowOf(nodeId);
    if (windowId === undefined || !this.isGhost(windowId)) return;
    this.tree.update<WindowNode>(windowId, { fromArchive: KEPT_FROM_ARCHIVE });
  }

  /** Turns an open window and its tabs into saved ones. The caller then closes the window. */
  saveWindow(nodeId: NodeId): void {
    const windowId = (this.tree.get(nodeId) as WindowNode | undefined)?.chromeWindowId;
    const asked =
      windowId !== null && windowId !== undefined
        ? this.noteAsked(nodeId, windowId, 'keep')
        : undefined;
    this.letGoOfWindow(nodeId);
    if (!asked) return;
    this.noteAskedAfter(asked);
    this.onClosing?.(windowId!);
  }

  /** The entries of an open window become saved ones (`saveWindow`). */
  private letGoOfWindow(nodeId: NodeId): void {
    // "Close and keep" keeps: a window opened from the archive stays whole as a normal saved
    // window, not back into the archive (where it could be pruned); also when it is closed
    // to move it between private and normal windows.
    const node = this.tree.get(nodeId);
    if (node?.type === 'window' && node.fromArchive !== undefined) {
      this.tree.update<WindowNode>(nodeId, { fromArchive: undefined });
    }
    // As when the browser closes it (`windowRemoved`): the tab in front keeps the mark.
    this.markFront(nodeId);
    this.unlinkWindow(nodeId);
  }

  /** A window Tab-Bat was about to close (`saveWindow`) stays open: the tree follows it again. */
  staysOpen(windowId: number): void {
    this.closingByUs.delete(windowId);
  }

  /**
   * Takes a change of the running task back: every entry is again as `before` had it, also
   * linked to its browser tab or window (the caller knows those are still open). Unless the
   * change was `saved` meanwhile, it leaves nothing to save and no step.
   */
  takeChangeBack(before: ReadonlyMap<NodeId, TreeNode>, { saved }: { saved: boolean }): void {
    const now = this.tree.map;
    const changed = new Map<NodeId, TreeNode | null>();
    for (const [id, node] of before) if (now.get(id) !== node) changed.set(id, node);
    for (const id of now.keys()) if (!before.has(id)) changed.set(id, null);
    const lists = new Map<NodeId, ListId>();
    for (const [id, node] of changed) {
      if (node && id !== ROOT_ID) lists.set(id, listOf(before, id));
    }
    this.tree.restore(changed, lists);
    this.rebuildIndexes();
    this.waitForPagesAgain(changed);
    if (!saved) this.tree.forgetUnchanged();
  }

  /**
   * A tab linked again that had shown no page yet waits for it again: the next blank report
   * would be taken for its page.
   */
  private waitForPagesAgain(changed: ReadonlyMap<NodeId, TreeNode | null>): void {
    for (const [id, node] of changed) {
      if (node?.type === 'tab' && node.awaitsPage && !this.awaitingAddress.has(id)) {
        this.awaitingAddress.set(id, null);
      }
    }
  }

  /**
   * Open tabs whose entries moved away stay open in their browser window after all: the
   * entries come back into it. A window without an entry by now gets a new one, in the list
   * the tabs were in (`before`), never in another.
   */
  takeTabsBack(
    read: BrowserWindow,
    entries: readonly { id: NodeId; tabId: number }[],
    before: ReadonlyMap<NodeId, TreeNode>,
  ): void {
    const here = entries.flatMap(({ id, tabId }) => {
      const tab = read.tabs.find((one) => one.id === tabId);
      return tab ? [{ id, tab }] : [];
    });
    const [first] = here;
    if (!first) return this.syncWindow(read);
    if (!this.windowNodes.has(read.id)) {
      const id = this.newId();
      const listId = listOf(before, first.id);
      const createdAt = this.now();
      this.tree.insert(
        { id, type: 'window', chromeWindowId: read.id, createdAt, listId },
        ROOT_ID,
        newWindowIndex(this.tree.map, listId, this.listOrder()),
      );
      this.windowNodes.set(read.id, id);
    }
    for (const { id, tab } of here) this.linkTab(id, tab);
    this.syncWindow(read);
  }

  /**
   * Connects a saved window node to a browser window that was opened for it. With `fromArchive`
   * (the user opens it), an archived window remembers what it held: a ghost (see `ghost.ts`).
   */
  linkWindow(
    nodeId: NodeId,
    windowId: number,
    { fromArchive = false }: { fromArchive?: boolean } = {},
  ): void {
    const node = this.tree.get(nodeId);
    const print =
      fromArchive && node?.type === 'window' && node.archivedAt !== undefined
        ? ghostPrint((id) => this.tree.get(id), nodeId)
        : undefined;
    // Still linked to a browser window that is gone, its close not reported yet (undo right
    // after a move emptied it): left there, the next `reconcile` would find that id without
    // a window and unlink the entry from the new one too.
    const old = node?.type === 'window' ? node.chromeWindowId : null;
    if (old !== null && this.windowNodes.get(old) === nodeId) this.windowNodes.delete(old);
    this.tree.update<WindowNode>(nodeId, {
      chromeWindowId: windowId,
      closingSince: undefined,
      archivedAt: undefined,
      // Left over in the archive by an older version, which does not know it.
      ...(node?.type === 'window' && node.archivedAt !== undefined
        ? { keepInList: undefined }
        : {}),
      ...(print !== undefined ? { fromArchive: print } : {}),
    });
    this.windowNodes.set(windowId, nodeId);
  }

  /** Whether a window is a ghost now (see `ghost.ts`). */
  isGhost(nodeId: NodeId): boolean {
    return isGhost((id) => this.tree.get(id), nodeId);
  }

  /**
   * "Keep in the list": windows opened from the archive stop being ghosts and stay whole as
   * saved windows whenever they close, on every device, like those taken back without opening
   * them (`keepInList`, see `takeFromArchive`). Returns how many changed.
   */
  keepFromArchive(nodeIds: readonly NodeId[]): number {
    return this.setKeptInList(
      nodeIds.filter((id) => this.isGhost(id)),
      true,
    ).length;
  }

  /**
   * The switch "Keep in the list" in the context menu: on, windows stay whole in the list
   * whenever they close, on every device, like a named one; off, an unnamed window goes to the
   * archive again when it closes. For unnamed windows outside the archive (`canKeepInList`);
   * switched on, also for windows opened from the archive (`keepFromArchive`). Either way the
   * window forgets a print from the archive: it was a choice about this window, so it is no
   * ghost afterwards, also where the field came from another device. Gives the windows changed.
   */
  setKeptInList(nodeIds: readonly NodeId[], on: boolean): NodeId[] {
    const changed: NodeId[] = [];
    for (const id of new Set(nodeIds)) {
      const node = this.tree.get(id);
      if (node?.type !== 'window') continue;
      // What the menu offers, nothing more.
      if (!canKeepInList(this.tree.map, id) && !(on && this.isGhost(id))) continue;
      // Off only takes the field away: a window from the archive without it stays one.
      if (!on && !node.keepInList) continue;
      if (on && node.keepInList && node.fromArchive === undefined) continue;
      this.tree.update<WindowNode>(id, {
        keepInList: on || undefined,
        ...(node.fromArchive !== undefined ? { fromArchive: undefined } : {}),
      });
      changed.push(id);
    }
    return changed;
  }

  /**
   * A ghost that is no longer open goes back to the archive whole, at its top, with its tabs
   * as saved entries; one with a tab closed and kept stays whole as a saved window (see `ghostClosing`).
   * Any other window with a print that is no longer open forgets it. Returns whether the
   * window has been dealt with.
   */
  private closeGhost(nodeId: NodeId): boolean {
    const node = this.tree.get(nodeId);
    if (node?.type !== 'window' || node.fromArchive === undefined) return false;
    const listId = node.listId ?? MAIN_LIST;
    const outcome = ghostClosing((id) => this.tree.get(id), nodeId, this.sizeOf(listId));
    if (outcome === undefined) {
      this.tree.update<WindowNode>(nodeId, { fromArchive: undefined });
      return false;
    }
    this.unlinkWindow(nodeId);
    this.tree.update<WindowNode>(nodeId, {
      fromArchive: undefined,
      ...(outcome === 'archive' ? this.inArchiveNow() : {}),
    });
    if (outcome === 'archive') this.pruneArchive([listId]);
    return true;
  }

  /** Ghosts that are no longer open (and not closing): see `closeGhost`. */
  private settleGhosts(): void {
    for (const node of this.tree.childrenOf(ROOT_ID)) {
      if (
        node.type === 'window' &&
        node.fromArchive !== undefined &&
        node.chromeWindowId === null &&
        node.closingSince === undefined
      ) {
        this.closeGhost(node.id);
      }
    }
  }

  /**
   * Links a saved entry to the tab Tab-Bat just opened for it: until that tab shows an
   * address of its own, the entry keeps its address (see `lookWhileOpening`).
   */
  linkOpened(
    nodeId: NodeId,
    tab: BrowserTab,
    { reading = false }: { reading?: boolean } = {},
  ): void {
    const node = this.tree.require(nodeId) as TabNode;
    if (!isBlankPage(node.url)) this.awaitingAddress.set(nodeId, null);
    this.linkTab(nodeId, tab);
    // Tab by tab: a tab opened on its own (`reading`), alone in its window, is the tab being
    // read now. Not a whole window opening, nor what Tab-Bat puts back (undo).
    if (reading) this.applyMarks(markOnOpening(this.tree.map, nodeId));
    this.applyMarks(readOnOpening(this.tree.map, nodeId));
  }

  /**
   * Connects a tab node to a browser tab: a saved one to the tab opened for it, an open one
   * to the tab that replaced its own. One entry per browser tab: another entry that has the
   * tab gives it up first (see `giveUpTab`).
   */
  linkTab(nodeId: NodeId, tab: BrowserTab): void {
    const holder = this.tabNodes.get(tab.id);
    if (holder !== undefined && holder !== nodeId) this.giveUpTab(tab.id, holder, nodeId);
    const before = (this.tree.require(nodeId) as TabNode).chromeTabId;
    if (before !== null && before !== tab.id && this.tabNodes.get(before) === nodeId) {
      this.tabNodes.delete(before);
    }
    this.openingTabs.delete(nodeId);
    this.tree.update<TabNode>(nodeId, { chromeTabId: tab.id });
    this.tabNodes.set(tab.id, nodeId);
    this.updateTabProps(nodeId, tab);
  }

  /**
   * Another entry holds the browser tab `keepId` takes. It goes only when it is the double an
   * early event makes: an entry `syncWindow` made for this very tab within the last
   * `FRESH_MS` (an event about the new tab came before the browser said it replaced the tab
   * of `keepId`, or the browser reported a tab before Tab-Bat linked the one it opened), with
   * no note, star or keep mark, in a list `keepId` may take from; what is nested in it moves
   * into `keepId`. Any other entry only lets go of the tab and stays as a saved entry.
   */
  private giveUpTab(tabId: number, holderId: NodeId, keepId: NodeId): void {
    const holder = this.tree.get(holderId);
    if (holder?.type !== 'tab') {
      this.tabNodes.delete(tabId);
      return;
    }
    const made = this.madeForTabs.get(holderId);
    const double =
      made !== undefined &&
      made.tabId === tabId &&
      holder.chromeTabId === tabId &&
      this.now() - made.at <= TreeSync.FRESH_MS &&
      !isKeptIn(holder, windowOf(this.tree.map, holderId)) &&
      holder.keptAt === undefined &&
      this.mayJoin(holderId, keepId) &&
      !this.isAncestor(holderId, keepId);
    this.madeForTabs.delete(holderId);
    if (!double) {
      this.unlinkTab(holderId);
      return;
    }
    for (const childId of [...holder.children]) this.tree.move(childId, keepId);
    this.freshTabs.delete(holderId);
    this.removeNode(holderId);
  }

  /**
   * Deletes a node from the tree. The children of a tab or note move up into its place
   * unless `withChildren` is set; a window always goes with everything in it. Returns what the
   * browser has to close, and the deleted nodes that were open (for undo to reopen), or
   * undefined if there is no such node.
   */
  deleteNode(
    nodeId: NodeId,
    { withChildren = false }: { withChildren?: boolean } = {},
  ): DeleteResult | undefined {
    const node = this.tree.get(nodeId);
    if (!node || node.type === 'root') return undefined;
    if (node.type !== 'window' && !withChildren) this.liftChildren(nodeId);

    const removed = [node, ...this.tree.descendantsOf(nodeId)];
    const result: DeleteResult = { windowIds: [], tabIds: [], reopen: [] };
    let asked: AskedToClose | undefined;
    if (node.type === 'window') {
      if (node.chromeWindowId !== null) {
        this.noteClosing(nodeId);
        asked = this.noteAsked(nodeId, node.chromeWindowId, 'delete');
        result.windowIds.push(node.chromeWindowId);
        result.reopen.push(nodeId);
      }
    } else {
      for (const n of removed) {
        if (n.type === 'tab' && n.chromeTabId !== null) {
          result.tabIds.push(n.chromeTabId);
          result.reopen.push(n.id);
        }
      }
    }
    this.removeNode(nodeId);
    if (asked) {
      this.noteAskedAfter(asked);
      for (const windowId of result.windowIds) this.onClosing?.(windowId);
    }
    return result;
  }

  /**
   * Brings a saved window up to date with the tabs a private window had when it closed
   * (opened privately from this entry; `opened`: its entries that opened there, and as which
   * tab). An entry whose tab is still there stays, with its notes and place, and takes the
   * address its tab went on to; new tabs come after the tab before them. Entries that opened
   * and whose tab is gone go (their children move up), unless they stay saved whenever their
   * tab closes (`isKeptIn`); every other entry stays, as nothing says that its page was closed. Returns false if the window is not a saved window (any more).
   */
  updateSavedWindow(
    windowNodeId: NodeId,
    tabs: readonly {
      id: number;
      url: string;
      title: string;
      favIconUrl?: string;
      active: boolean;
    }[],
    opened: readonly OpenedPrivately[],
  ): boolean {
    const windowNode = this.tree.get(windowNodeId);
    if (windowNode?.type !== 'window' || windowNode.chromeWindowId !== null) return false;
    const existing = this.tree
      .descendantsOf(windowNodeId)
      .filter((n): n is TabNode => n.type === 'tab' && n.chromeTabId === null);
    const { entryOf, gone } = matchOpened(existing, tabs, opened);
    // One tab was in front: an entry that did not open there is not it any more.
    if (tabs.some((tab) => tab.active)) {
      for (const entry of existing) {
        if (entry.active) this.tree.update<TabNode>(entry.id, { active: false });
      }
    }
    let previous: NodeId | undefined;
    for (const tab of tabs) {
      const match = entryOf.get(tab.id);
      if (match !== undefined) {
        this.takePrivateTab(match, tab);
        previous = match;
        continue;
      }
      const parentId =
        previous === undefined ? windowNodeId : this.tree.require(previous).parentId!;
      const siblings = this.tree.childrenOf(parentId);
      let index = previous === undefined ? 0 : siblings.findIndex((n) => n.id === previous) + 1;
      // Behind the pinned entries there, as in a browser window.
      for (let at = siblings[index]; at?.type === 'tab' && at.pinned; at = siblings[index]) index++;
      const id = this.newId();
      this.tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: null,
          url: tab.url,
          title: tab.title || tab.url,
          ...(tab.favIconUrl ? { favIconUrl: tab.favIconUrl } : {}),
          pinned: false,
          active: tab.active,
        },
        parentId,
        index,
      );
      previous = id;
    }
    for (const id of gone) {
      // What stays saved when its tab closes anywhere else stays here, too.
      if (isKeptIn(this.tree.require(id), windowNode)) continue;
      this.liftChildren(id);
      this.removeNode(id);
    }
    return true;
  }

  /**
   * An entry takes what its tab in the closed private window showed. A tab without a page of
   * its own (still blank, a page of the browser) says nothing about the entry's page.
   */
  private takePrivateTab(
    nodeId: NodeId,
    tab: { url: string; title: string; favIconUrl?: string; active: boolean },
  ): void {
    const node = this.tree.require(nodeId) as TabNode;
    this.tree.update<TabNode>(nodeId, { active: tab.active });
    const samePage = tab.url === node.url;
    if (!samePage && !isWebUrl(tab.url, { file: true })) return;
    const titled = tab.title !== '' && !isAddressTitle(tab.title, tab.url);
    this.tree.update<TabNode>(nodeId, {
      url: tab.url,
      // Closed before the page had a title: the one it had stays.
      title: titled || !samePage ? tab.title || tab.url : node.title,
      // Another page's icon does not stay.
      favIconUrl: tab.favIconUrl || (samePage ? node.favIconUrl : undefined),
    });
  }

  /**
   * Works out what restoring a saved node means:
   * - a saved window opens with all its saved tabs,
   * - a saved tab in a saved window opens that window with only this tab,
   * - a saved tab in an open window opens in that window at its place in the tree.
   */
  restorePlan(nodeId: NodeId): RestorePlan | undefined {
    const node = this.tree.get(nodeId);
    if (!node || node.type === 'root' || isOpen(node)) return undefined;
    if (node.type === 'note' || node.type === 'separator') return undefined;

    if (node.type === 'group') {
      // A saved group in a saved window opens that window with only the group's tabs.
      const windowNodeId = this.windowOf(nodeId);
      const windowNode = windowNodeId === undefined ? undefined : this.tree.get(windowNodeId);
      if (windowNode?.type !== 'window' || windowNode.chromeWindowId !== null) return undefined;
      const tabs = this.tree
        .descendantsOf(nodeId)
        .filter((n): n is TabNode => n.type === 'tab' && n.chromeTabId === null);
      return { kind: 'window', windowNodeId: windowNode.id, tabs };
    }

    if (node.type === 'window') {
      const tabs = this.tree
        .descendantsOf(nodeId)
        .filter((n): n is TabNode => n.type === 'tab' && n.chromeTabId === null);
      return { kind: 'window', windowNodeId: nodeId, tabs };
    }

    const windowNodeId = this.windowOf(nodeId);
    if (windowNodeId === undefined) return undefined;
    const windowNode = this.tree.require(windowNodeId) as WindowNode;
    if (windowNode.chromeWindowId === null) {
      return { kind: 'window', windowNodeId, tabs: [node] };
    }
    const inOrder = this.tree.descendantsOf(windowNodeId);
    const position = inOrder.findIndex((n) => n.id === nodeId);
    const openTabId = (n: TreeNode) =>
      n.type === 'tab' ? (n.chromeTabId ?? undefined) : undefined;
    const nextTabId = inOrder
      .slice(position + 1)
      .map(openTabId)
      .find((id) => id !== undefined);
    const previousTabId = inOrder
      .slice(0, position)
      .map(openTabId)
      .findLast((id) => id !== undefined);
    return {
      kind: 'tab',
      chromeWindowId: windowNode.chromeWindowId,
      windowNodeId,
      groupNodeId: this.groupOf(nodeId),
      tab: node,
      nextTabId,
      previousTabId,
    };
  }

  /** Looks up the tree node of an open browser tab. */
  nodeOfTab(tabId: number): TabNode | undefined {
    const nodeId = this.tabNodes.get(tabId);
    return nodeId === undefined ? undefined : (this.tree.require(nodeId) as TabNode);
  }

  /**
   * Remembers state and position. Bounds are only taken from normal windows, so that a
   * maximized window still knows where it was before. Minimized windows change nothing.
   */
  private updateWindowGeometry(nodeId: NodeId, browserWindow: BrowserWindow): void {
    const { state, bounds } = browserWindow;
    if (!state || state === 'minimized') return;
    const node = this.tree.require(nodeId) as WindowNode;
    const same = (a: WindowBounds | undefined) =>
      !bounds ||
      (a !== undefined &&
        a.left === bounds.left &&
        a.top === bounds.top &&
        a.width === bounds.width &&
        a.height === bounds.height);
    this.tree.update<WindowNode>(nodeId, {
      state,
      ...(state === 'normal' && !same(node.bounds) ? { bounds } : {}),
      ...(state !== 'normal' && !same(node.maximizedBounds) ? { maximizedBounds: bounds } : {}),
    });
  }

  /**
   * A new tab goes below the tab it was opened from, like in Tabs Outliner, as long as
   * that tab is in the same window and group, and the browser put the new tab right after
   * it or after the tabs below it. Otherwise (other tabs lie between) it goes next to the
   * opener, or as far up as needed for the browser's order to fit the tree: into the
   * closest entry around the opener that the tab before it belongs to; at most directly
   * into the window or its group (`containerId`).
   */
  private parentForNewTab(
    tab: BrowserTab,
    containerId: NodeId,
    before: BrowserTab | undefined,
  ): NodeId {
    // A blank new tab (Ctrl+T) goes flat into the window, whatever was in front.
    if (tab.openerTabId === undefined || isNewTabPage(tab.url)) return containerId;
    const openerId = this.tabNodes.get(tab.openerTabId);
    if (openerId === undefined) return containerId;
    const container = this.tree.require(containerId);
    const windowNodeId = container.type === 'group' ? container.parentId! : containerId;
    const groupNodeId = container.type === 'group' ? containerId : undefined;
    if (this.windowOf(openerId) !== windowNodeId || this.groupOf(openerId) !== groupNodeId) {
      return containerId;
    }
    const beforeId = before === undefined ? undefined : this.tabNodes.get(before.id);
    if (beforeId === undefined) return containerId;
    const parentOf = (id: NodeId) => this.tree.get(id)?.parentId ?? null;
    const within = (id: NodeId, ancestor: NodeId) => {
      for (let at: NodeId | null = id; at !== null && at !== containerId; at = parentOf(at)) {
        if (at === ancestor) return true;
      }
      return false;
    };
    // Below the opener if it comes right after it; else next to it, or further up: the
    // closest entry around the opener that the tab before the new one belongs to.
    for (let at: NodeId | null = openerId; at !== null && at !== containerId; at = parentOf(at)) {
      if (within(beforeId, at)) return at;
    }
    return containerId;
  }

  /** Moves the children of a node up into its parent, right after the node. */
  private liftChildren(nodeId: NodeId): void {
    const node = this.tree.require(nodeId);
    const parentId = node.parentId!;
    const index = this.tree.require(parentId).children.indexOf(nodeId);
    node.children.forEach((childId, i) => this.tree.move(childId, parentId, index + 1 + i));
  }

  private createTab(tab: BrowserTab, parentId: NodeId): NodeId {
    const id = this.newId();
    this.tree.insert(
      {
        id,
        type: 'tab',
        chromeTabId: tab.id,
        url: tab.url,
        title: tab.title,
        favIconUrl: tab.favIconUrl,
        pinned: tab.pinned,
        active: tab.active,
        ...(tab.lastAccessed !== undefined ? { lastAccessed: Math.round(tab.lastAccessed) } : {}),
        ...(tab.container ? { container: tab.container } : {}),
        ...(tab.discarded ? { discarded: true } : {}),
        ...splitOf(tab),
      },
      parentId,
    );
    this.tabNodes.set(tab.id, id);
    this.pairWithSplitPartner(id);
    return id;
  }

  private updateTabProps(nodeId: NodeId, tab: BrowserTab): void {
    const awaiting = this.awaitsAddress(nodeId, tab);
    this.tree.update<TabNode>(nodeId, {
      ...lookWhileOpening(this.tree.require(nodeId) as TabNode, tab, awaiting),
      pinned: tab.pinned,
      active: tab.active,
      ...(tab.lastAccessed !== undefined ? { lastAccessed: Math.round(tab.lastAccessed) } : {}),
      // A tab never changes its container. One opened without it (the container was removed,
      // or the access to open into containers is off) keeps the one it had: it is not lost.
      ...(tab.container ? { container: tab.container } : {}),
      splitViewId: splitOf(tab).splitViewId,
      audible: tab.audible || undefined,
      muted: tab.muted || undefined,
      discarded: tab.discarded || undefined,
      awaitsPage: this.awaitingAddress.get(nodeId) === null || undefined,
    });
    this.pairWithSplitPartner(nodeId);
  }

  /**
   * Whether a linked tab is still the entry's: it shows the entry's page, or it is still
   * blank while the entry waits for its address (a tab Tab-Bat opened for it).
   */
  private showsOrAwaits(nodeId: NodeId, nodeUrl: string, tab: BrowserTab): boolean {
    if (showsEntry(nodeUrl, tab)) return true;
    return this.awaitingAddress.has(nodeId) && reportsNoAddress(tab.url);
  }

  /**
   * Whether an entry still waits for its tab's address (see `awaitingAddress`). The first
   * address of its own the tab shows starts the timed rest of the wait; its page shown does
   * not end it at once, since a blank report handled after it is an old one.
   */
  private awaitsAddress(nodeId: NodeId, tab: BrowserTab): boolean {
    if (!this.awaitingAddress.has(nodeId)) return false;
    const shownAt = this.awaitingAddress.get(nodeId);
    if (shownAt === null) {
      if (!reportsNoAddress(tab.url)) this.awaitingAddress.set(nodeId, this.now());
      return true;
    }
    if (shownAt !== undefined && this.now() - shownAt <= TreeSync.FRESH_MS) return true;
    this.awaitingAddress.delete(nodeId);
    return false;
  }

  /** A tab in a split view stands next to its partner, not below it. */
  private pairWithSplitPartner(nodeId: NodeId): void {
    const node = this.tree.get(nodeId);
    if (node?.type !== 'tab' || node.splitViewId === undefined) return;
    const windowId = this.windowOf(nodeId);
    const partner = this.tree
      .descendantsOf(windowId ?? nodeId)
      .find((n) => n.type === 'tab' && n.id !== nodeId && n.splitViewId === node.splitViewId);
    if (partner) pairSplit(this.tree, nodeId, partner.id);
  }

  /**
   * Puts the open tabs of a window into browser order; an open group counts where its first
   * tab is, and its own tabs are put in order, too. Saved entries keep their slots, so only
   * the positions that hold open tabs and groups are refilled.
   */
  /**
   * The nesting of the open tabs fits the browser's order: a tab dragged in the tab
   * strip moves in the tree too, in the window and within each open group.
   */
  /**
   * Puts a tab right below another one, as its first child (a new tab below the
   * current one). Only within one window and group; false if that cannot be.
   */
  nestUnder(tabId: number, parentTabId: number): boolean {
    for (const held of this.heldBack.values()) {
      if (held.read.tabs.some((t) => t.id === tabId)) held.nested.push([tabId, parentTabId]);
    }
    const nodeId = this.tabNodes.get(tabId);
    const parentId = this.tabNodes.get(parentTabId);
    if (nodeId === undefined || parentId === undefined || nodeId === parentId) return false;
    if (this.windowOf(nodeId) !== this.windowOf(parentId)) return false;
    if (this.groupOf(nodeId) !== this.groupOf(parentId)) return false;
    if (this.tree.descendantsOf(nodeId).some((d) => d.id === parentId)) return false;
    this.tree.move(nodeId, parentId, 0);
    return true;
  }

  /** The open tabs below a tab, in tree order (they follow it when it is dragged). */
  openTabsBelow(tabId: number): number[] {
    const nodeId = this.tabNodes.get(tabId);
    if (nodeId === undefined) return [];
    return this.tree
      .descendantsOf(nodeId)
      .flatMap((node) =>
        node.type === 'tab' && node.chromeTabId !== null ? [node.chromeTabId] : [],
      );
  }

  /**
   * Copies a node with everything below it to a place, as saved entries (Ctrl+drag).
   * The copy goes where a move would put it, by the same rules. Gives the copy's id.
   */
  copy(nodeId: NodeId, targetId: NodeId, position: DropPosition): NodeId | undefined {
    const node = this.tree.get(nodeId);
    if (!node || node.type === 'root' || node.parentId === null) return undefined;
    // A section heading is copied without the windows below it.
    const alone = node.type === 'separator' && node.parentId === ROOT_ID;
    if (!canMove(this.tree.map, nodeId, targetId, position, { alone })) return undefined;
    const copyId = this.cloneBeside(nodeId, node.parentId);
    if (!this.move(copyId, targetId, position, { alone })) {
      this.tree.remove(copyId);
      return undefined;
    }
    return copyId;
  }

  /**
   * Copies an entry of the top level with everything below it to the end of a list, as
   * saved entries ("Copy into list"). Needs no neighbour there: the list may be empty, and
   * the entry may be the only one of the tree. Gives the copy's id.
   */
  copyToList(nodeId: NodeId, listId: ListId): NodeId | undefined {
    if (this.tree.get(nodeId)?.parentId !== ROOT_ID) return undefined;
    const copyId = this.cloneBeside(nodeId, ROOT_ID);
    this.tree.move(copyId, ROOT_ID);
    this.tree.update(copyId, { listId });
    return copyId;
  }

  /** A copy of a node with everything below it, as saved entries, right after it. */
  private cloneBeside(nodeId: NodeId, parentOf: NodeId): NodeId {
    // The reading mark and the queue belong to their window: a copy of the whole window keeps
    // them, a tab copied without it does not (it would open next, or wait, as a duplicate).
    const withWindow = this.tree.require(nodeId).type === 'window';
    const clone = (id: NodeId, parentId: NodeId, index?: number): NodeId => {
      const original = this.tree.require(id);
      const fields: Record<string, unknown> = { ...original, id: this.newId() };
      for (const key of [
        'parentId',
        'children',
        'favoriteAt',
        'archivedAt',
        'lastFocusedAt',
        // A copy would open a second time at the browser start.
        'openAtStart',
      ] as const) {
        delete fields[key];
      }
      if (original.type === 'window') fields.chromeWindowId = null;
      if (original.type === 'tab') {
        Object.assign(fields, {
          chromeTabId: null,
          active: false,
          ...OPEN_TAB_STATES,
        });
        if (!withWindow) {
          delete fields.readingMark;
          delete fields.queueOrder;
        }
      }
      if (original.type === 'group') fields.chromeGroupId = null;
      const created = this.tree.insert(fields as unknown as NewNode, parentId, index);
      for (const child of original.children) clone(child, created.id);
      return created.id;
    };
    const siblings = this.tree.require(parentOf).children;
    return clone(nodeId, parentOf, siblings.indexOf(nodeId) + 1);
  }

  /** Tabs the browser reported as moved, for the next fitting. */
  private readonly movedTabs = new Set<number>();

  /** The browser moved a tab (dragged in the tab strip): it is the one to move in the tree. */
  tabMoved(tabId: number): void {
    this.movedTabs.add(tabId);
  }

  /** `inPlace`: tabs just put where the browser has them (`pinnedFirst`), not to move again. */
  private fitNesting(
    windowNodeId: NodeId,
    browserWindow: BrowserWindow,
    inPlace: ReadonlySet<NodeId>,
  ): void {
    const isOpenTab = (node: TreeNode) => node.type === 'tab' && node.chromeTabId !== null;
    const idsOf = (tabs: BrowserTab[]) =>
      tabs.flatMap((tab) => {
        const id = this.tabNodes.get(tab.id);
        return id === undefined ? [] : [id];
      });
    const moved = new Set(idsOf(browserWindow.tabs.filter((tab) => this.movedTabs.has(tab.id))));
    for (const tab of browserWindow.tabs) this.movedTabs.delete(tab.id);
    for (const id of inPlace) moved.delete(id);
    const loose = browserWindow.tabs.filter((tab) => tab.groupId === undefined || tab.groupId < 0);
    fitToOrder(
      this.tree,
      windowNodeId,
      idsOf(loose),
      isOpenTab,
      (node) => node.type !== 'group',
      moved,
    );
    for (const group of this.tree.childrenOf(windowNodeId)) {
      if (group.type !== 'group' || group.chromeGroupId === null) continue;
      const members = browserWindow.tabs.filter((tab) => tab.groupId === group.chromeGroupId);
      fitToOrder(this.tree, group.id, idsOf(members), isOpenTab, () => true, moved);
    }
    // A split view dragged in the tab strip stays a pair of neighbours.
    for (const node of this.tree.descendantsOf(windowNodeId)) {
      if (node.type === 'tab' && node.splitViewId !== undefined) this.pairWithSplitPartner(node.id);
    }
  }

  private restoreTabOrder(windowNodeId: NodeId, browserWindow: BrowserWindow): void {
    this.reorderOpenChildren(windowNodeId, browserWindow);
    for (const child of this.tree.childrenOf(windowNodeId)) {
      if (child.type === 'group' && child.chromeGroupId !== null) {
        this.reorderOpenChildren(child.id, browserWindow);
      }
    }
  }

  private reorderOpenChildren(parentId: NodeId, browserWindow: BrowserWindow): void {
    const children = this.tree.require(parentId).children;
    const isOpenItem = (id: NodeId) => {
      const node = this.tree.require(id);
      return (
        (node.type === 'tab' && node.chromeTabId !== null) ||
        (node.type === 'group' && node.chromeGroupId !== null)
      );
    };
    const slots = children.flatMap((id, index) => (isOpenItem(id) ? [index] : []));
    const browserOrder: NodeId[] = [];
    for (const tab of browserWindow.tabs) {
      const tabNodeId = this.tabNodes.get(tab.id);
      const groupNodeId =
        tab.groupId !== undefined && tab.groupId >= 0
          ? this.groupNodes.get(tab.groupId)
          : undefined;
      const item =
        tabNodeId !== undefined && children.includes(tabNodeId)
          ? tabNodeId
          : groupNodeId !== undefined && children.includes(groupNodeId)
            ? groupNodeId
            : undefined;
      if (item !== undefined && !browserOrder.includes(item)) browserOrder.push(item);
    }
    // Open children the browser did not list keep their relative order at the end.
    const rest = children.filter((id) => isOpenItem(id) && !browserOrder.includes(id));
    const ordered = [...browserOrder, ...rest];

    const reordered = [...children];
    slots.forEach((slot, i) => (reordered[slot] = ordered[i]!));
    this.tree.reorderChildren(parentId, reordered);
  }

  /** The window node that contains a node, following parents upwards. */
  private windowOf(nodeId: NodeId): NodeId | undefined {
    return windowOf(this.tree.map, nodeId)?.id;
  }

  private unlinkTab(nodeId: NodeId): void {
    this.awaitingAddress.delete(nodeId);
    const node = this.tree.require(nodeId) as TabNode;
    if (node.chromeTabId !== null) {
      if (this.tabNodes.get(node.chromeTabId) === nodeId) this.tabNodes.delete(node.chromeTabId);
      this.noteUnlinked(node.chromeTabId, nodeId);
    }
    // The active mark stays: a saved window remembers its front tab. A split view does not.
    // Neither does sound, nor being unloaded.
    this.tree.update<TabNode>(nodeId, {
      chromeTabId: null,
      splitViewId: undefined,
      ...OPEN_TAB_STATES,
    });
  }

  /** Remembers for a while which entry let go of a browser tab (see `unlinkedTabs`). */
  private noteUnlinked(tabId: number, nodeId: NodeId): void {
    remember(this.unlinkedTabs, tabId, { nodeId, at: this.now() }, TreeSync.FRESH_MS);
  }

  private unlinkWindow(nodeId: NodeId): void {
    const node = this.tree.require(nodeId) as WindowNode;
    if (node.chromeWindowId !== null) {
      if (!this.reopened.hasClosing(node.chromeWindowId)) this.noteClosing(nodeId);
      // Which tabs were open when the window closed, to open just those again.
      for (const tab of this.tree.descendantsOf(nodeId)) {
        if (tab.type !== 'tab') continue;
        this.tree.update<TabNode>(tab.id, { openAtClose: tab.chromeTabId !== null || undefined });
      }
    }
    if (node.chromeWindowId !== null) this.windowNodes.delete(node.chromeWindowId);
    this.tree.update<WindowNode>(nodeId, { chromeWindowId: null, closingSince: undefined });
    for (const descendant of this.tree.descendantsOf(nodeId)) {
      if (descendant.type === 'tab' && descendant.chromeTabId !== null) {
        this.unlinkTab(descendant.id);
      } else if (descendant.type === 'group') {
        this.unlinkGroup(descendant.id);
      }
    }
  }

  /**
   * Notes the close of an open window for `adoptReopened`, with what is open in it and its
   * place: also of one that goes, as the browser can bring it back all the same. Nothing
   * of a private list.
   */
  private noteClosing(nodeId: NodeId): void {
    const { chromeWindowId, state, bounds, maximizedBounds } = this.tree.require(
      nodeId,
    ) as WindowNode;
    if (chromeWindowId === null) return;
    if (this.privacy.keptPrivate(listOf(this.tree.map, nodeId))) return;
    const tabs = this.openTabsOf(nodeId).map(({ url, title, pinned }) => ({ url, title, pinned }));
    if (tabs.length === 0) return;
    this.reopened.windowClosed(chromeWindowId, {
      ...{ nodeId, at: this.now(), count: tabs.length, tabs, state, bounds, maximizedBounds },
    });
  }

  private openTabsOf(windowNodeId: NodeId): TabNode[] {
    return this.tabsOf(windowNodeId).filter((t) => t.chromeTabId !== null);
  }

  private unlinkGroup(nodeId: NodeId): void {
    const node = this.tree.require(nodeId) as GroupNode;
    if (node.chromeGroupId !== null) this.groupNodes.delete(node.chromeGroupId);
    this.tree.update<GroupNode>(nodeId, { chromeGroupId: null });
  }

  private removeNode(nodeId: NodeId): void {
    const node = this.tree.require(nodeId);
    for (const n of [node, ...this.tree.descendantsOf(nodeId)]) {
      this.awaitingAddress.delete(n.id);
      if (n.type === 'tab' && n.chromeTabId !== null) this.tabNodes.delete(n.chromeTabId);
      if (n.type === 'window' && n.chromeWindowId !== null) {
        this.windowNodes.delete(n.chromeWindowId);
      }
      if (n.type === 'group' && n.chromeGroupId !== null) this.groupNodes.delete(n.chromeGroupId);
    }
    this.tree.remove(nodeId);
  }
}

/** The first colour no other group of the window uses, as Chrome picks them. */
function nextColor(used: Set<SectionColor>): SectionColor {
  return SECTION_COLORS.find((color) => !used.has(color)) ?? 'grey';
}

/** Whether a note's text is only a line of dashes, equals signs or dots. */
export function isSeparatorText(text: string): boolean {
  return /^\s*(-{3,}|={3,}|\.{3,})\s*$/.test(text);
}

/** A tab's split view, only while it is in one. */
function splitOf(tab: BrowserTab): { splitViewId?: number } {
  return tab.splitViewId !== undefined && tab.splitViewId >= 0
    ? { splitViewId: tab.splitViewId }
    : {};
}

/**
 * Notes a value with its time in a map kept oldest first, and drops what is older than
 * `maxAgeMs` from its front, so that the map stays small.
 */
function remember<K, V extends { at: number }>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxAgeMs: number,
): void {
  map.delete(key);
  map.set(key, value);
  for (const [k, { at }] of map) {
    if (value.at - at <= maxAgeMs) break;
    map.delete(k);
  }
}

/** An unloaded tab the browser restored without its address yet. */
function hasNoAddressYet(tab: BrowserTab): boolean {
  return tab.discarded === true && tab.url === '';
}

/** Windows in the order they were in front last, the latest first. */
function usedLastFirst(windows: readonly WindowNode[]): WindowNode[] {
  return [...windows].sort((a, b) => (b.lastFocusedAt ?? 0) - (a.lastFocusedAt ?? 0));
}

/**
 * The addresses of a saved window's tabs that were open when it closed, for matching (see
 * `MatchWindow.lastOpen`); none where it remembers none.
 */
function lastOpenUrls(tabs: readonly TabNode[]): string[] | undefined {
  const open = tabs.filter((t) => t.openAtClose === true);
  return open.length > 0 ? open.map((t) => t.url) : undefined;
}
