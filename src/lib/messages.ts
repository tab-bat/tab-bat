import type { RemoteTree } from './background/sync-engine';
import type { BackupData } from './backup';
import type { DiagnosticsFile } from './diagnostics';
import type { DeviceId } from './guards';
import type { LeaveCopyMade } from './lists/leave';
import type { PrivateWindow } from './private-windows';
import type { BigTreeSize } from './dev-menu';
import type { ListStatus, SyncTarget } from './settings';
import type { WaitingPick } from './settings-waiting';
import type { BackupInfo } from './storage/db';
import type { ForgetPlace } from './sync/forget';
import type { LocationKind } from './sync/location-backups';
import type { Twice } from './tree/already-there';
import type { DuplicateRequest } from './tree/duplicates';
import type { DropPosition } from './tree/sync';
import type { ListEdit } from './tree/lists';
import type { PastedItem } from './tree/markdown';
import type { CollapseScope, FoldedAway } from './tree/navigation';
import type { SortOrder } from './tree/sort-windows';
import type { NextOpening } from './tree/next-tab';
import type { OpenedPrivately } from './tree/opened-privately';
import type { QueueMove } from './tree/queue';
import type { ListId, NodeId, SectionColor, TreeNode } from './tree/types';
import type { HistoryArea, UndoHistory } from './undo-history';
import type { NamedStep } from './undo-label';

/** Name of the port that tree views open to the background script. */
export const TREE_VIEW_PORT = 'tree-view';

/** Messages from the background script to a tree view. */
export type ToViewMessage =
  /** The side panel closes itself (the shortcut, in a Chrome without `sidePanel.close`). */
  | { type: 'close-panel' }
  | { type: 'snapshot'; nodes: TreeNode[] }
  /** Changes of the tree; `answers`: the `ask` of the view's message that made them. */
  | { type: 'patch'; upserts: TreeNode[]; deletes: NodeId[]; answers?: string }
  /**
   * The background is through with the view's oldest message: what it changed is saved, or
   * saving is tried again and said. It may have failed all the same (a task that threw is only
   * in the log). One for each that `answeredWithDone` names, in their order.
   */
  | { type: 'done' }
  /** In place of `snapshot`: there is no tree (the database did not open), and why. */
  | { type: 'no-tree'; message: string }
  /** A message for the user; a `transient` one only confirms something and may close itself. */
  | {
      type: 'notice';
      message: string;
      transient?: boolean;
      /** Tabs that came into a window and were there already: the notice offers to change it. */
      twice?: CameTwiceNotice;
    }
  | { type: 'backups'; backups: BackupInfo[] }
  /**
   * The steps undo and redo can take back, the next one first; empty if none. With the
   * private lists each would take entries out of (`privateListsUndoLeaves`): the view asks.
   */
  /** The normal history, and that of the private windows (left out without any step). */
  | ({ type: 'undo-state'; private?: UndoHistory } & UndoHistory)
  /**
   * A step was made, undone or done again just now in this history, by this view or outside any
   * tree view (in the browser, the popup): Ctrl+Z means it until the user selects something else.
   */
  | { type: 'acted'; area: HistoryArea }
  /** The active tab of the browser window used last (not the tree window), if known. */
  /** The other computers' trees, read-only. */
  | { type: 'remotes'; remotes: RemoteTree[] }
  /** Windows open on other members of the room: node → their names. */
  | { type: 'presence'; open: Record<NodeId, string[]> }
  /** Windows that went with their last open tab and open again in a moment, with their next tab. */
  | { type: 'next-opening'; windows: NextOpening[] }
  /** Getting titles of saved tabs goes on: how many of how many; without numbers it is over. */
  | { type: 'title-progress'; done?: number; total?: number }
  /** A window was opened for a saved one (a side panel may follow it there). */
  | { type: 'window-opened'; windowId: number }
  | {
      type: 'active-tab';
      nodeId?: NodeId;
      reveal?: boolean;
    }
  /** The diagnostic log, as asked for with `get-diagnostics`. */
  | { type: 'diagnostics'; data: DiagnosticsFile }
  /** Selects an entry and scrolls to it (from the quick list in the popup). Tree window only. */
  | { type: 'reveal'; nodeId: NodeId }
  /**
   * Opens the quick list (the keyboard shortcut), or with `toggle` closes it if it is open.
   * Tree window only.
   */
  | { type: 'quick-list'; toggle?: boolean }
  /** Closes the quick list popup (the keyboard shortcut while it is open). */
  | { type: 'close-quick-list' }
  /** Tab-Bat closed the browser's empty start window: said once, with the way to the setting. */
  | { type: 'start-window-closed' }
  /**
   * Opening would open many tabs at once: the view asks, and sends the request again
   * with `confirmed` if the user agrees.
   */
  | { type: 'confirm-open'; count: number; request: ConfirmableMessage }
  /** A private window closed, and the settings say to offer keeping it. Tree window only. */
  /**
   * `sourceId`: the saved window it was opened from, to update that instead; `opened`: which
   * of its entries opened there, sent back with the update.
   */
  | {
      type: 'private-closed';
      window: PrivateWindow;
      sourceId?: NodeId;
      sourceTitle?: string;
      opened?: OpenedPrivately[];
    }
  /**
   * A link from the browser's menu waiting in Tab-Bat's small window (`token`): to pick a target
   * for, or with `ask` to confirm one first. Without `link`, nothing waits (any more); `added`:
   * every question is answered and it goes in now, the window closes. The answer to `link-ask` and
   * `link-add`, to the view that sent it (the small window, or a view asking a `link-question`).
   */
  | { type: 'link'; token: string; link?: LinkWaiting; added?: boolean }
  /**
   * The question about a link from the browser's menu, asked in this open view instead of the small
   * window: the view asks for it with `link-ask` and answers with `link-add` or `link-cancel`, as
   * the small window does. Only the token: what it is about comes with `link`, in memory only.
   */
  | { type: 'link-question'; token: string };

/** A link from the browser's menu, or the popup's page or tab, as the view that asks shows it. */
export interface LinkWaiting {
  url: string;
  title: string;
  /** "Move to ›" in the popup: the tab's entry, which moves. */
  nodeId?: NodeId;
  /** From a page kept private: a private window, or the private list of this name. */
  fromPrivate?: { list?: string };
  /** The target to confirm before the link leaves the private page's list. */
  ask?: {
    targetId: NodeId;
    label: string;
    /** A link or page: whether it would leave the private page's list, which is asked about. */
    leaves?: boolean;
    /** It is in the target's window already, which is asked about (too). */
    already?: AlreadyThere;
  };
}

/** What a tab that goes to a target finds there, for the question; only in memory. */
export interface AlreadyThere {
  window: string;
  /** The one that is there (the first of several), and its place among the window's tabs. */
  title: string;
  at: number;
  of: number;
  open: boolean;
  /** How many tabs would go there (one with the tabs below it), and how many are there already. */
  tabs: number;
  twice: number;
  /** The two addresses, where they differ after the #. */
  differ?: { here: string; there: string };
}

/** What "Keep only the older one" and "Undo" in a notice are about. */
export interface CameTwiceNotice {
  /** Sent back with `keep-older`. */
  pairs: Twice[];
  /** The step the tabs came with, to go on with it. */
  key: string;
  /** Its id; missing if it cannot be undone. The notice goes when another step is the latest. */
  stepId?: string;
}

/** What the views show as a notice; a `transient` one only confirms something. */
export type Notice = Extract<ToViewMessage, { type: 'notice' }>;

/** Messages from a tree view to the background script. */
export type FromViewMessage =
  /** Keeps the service worker running while a view is open. Needs no answer. */
  | { type: 'ping' }
  /** The side panel says which browser window it is in, so that its shortcut can close it. */
  | { type: 'panel-window'; windowId: number }
  /** Brings an open tab or window to the front. */
  | { type: 'activate'; nodeId: NodeId }
  /** Closes an open tab or window in the browser but keeps it in the tree. */
  | { type: 'save-close'; nodeId: NodeId }
  /**
   * Tab by tab, from the popup: opens the next tab beside the open one it shows (`nodeId`), and
   * with `close` closes that one after it and keeps it saved (`stepOn`). `next`: the tab the
   * popup named, missing when chance decides.
   */
  | { type: 'step-on'; nodeId: NodeId; close: boolean; next?: NodeId }
  /**
   * Keeps the open tabs among the nodes open and closes the other open tabs of their
   * windows, which stay in the tree (see `othersClosedKept`). One step to undo.
   */
  | { type: 'save-close-others'; nodeIds: NodeId[] }
  /** Closes all open windows in the browser but keeps them in the tree. */
  | { type: 'save-close-all' }
  /** All windows closed, saved, then Tab-Bat's own: the browser quits. */
  | { type: 'save-close-quit' }
  /**
   * Opens the saved tabs of an open window too, and brings the window to the front.
   * `confirmed`: the user agreed to open many tabs at once (see `confirm-open`). `unloaded`:
   * the tabs open without loading where they can (see `opensUnloaded`).
   */
  | { type: 'open-all-tabs'; nodeId: NodeId; confirmed?: boolean; unloaded?: boolean }
  /**
   * Opens a saved tab or window again. `unloaded`: a window's tabs but its active one, or the
   * tab itself, open without loading where they can; such a tab does not come to the front.
   */
  | {
      type: 'restore';
      nodeId: NodeId;
      confirmed?: boolean;
      unloaded?: boolean;
      /** One of several entries opened at once: no step of reading tab by tab. */
      together?: boolean;
    }
  /**
   * Removes a tab or window from the tree, and closes it in the browser if it is open.
   * A tab's nested tabs move up into its place unless `withChildren` is set.
   */
  | {
      type: 'delete';
      nodeId: NodeId;
      withChildren?: boolean;
      /**
       * A window that goes as a whole only if it still holds nothing but these tabs (and
       * groups), as the clean-up saw it; otherwise only these tabs go, one by one.
       */
      onlyIfJust?: NodeId[];
      /** In a window that works through its tabs: no next one opens. */
      skipNext?: boolean;
    }
  /**
   * Names a window or separator, or changes the text of a note. An empty name removes the
   * name.
   */
  | { type: 'rename'; nodeId: NodeId; name: string }
  /**
   * Adds a note or separator at an index of a parent's children. The view chooses the id,
   * so that it can start editing the new entry right away.
   */
  | {
      type: 'insert';
      node: { id: NodeId; type: 'note' | 'separator'; text?: string };
      parentId: NodeId;
      index?: number;
    }
  /** Gives a separator (a section) or a tab group a colour, or takes it away. */
  | { type: 'set-color'; nodeId: NodeId; color?: SectionColor }
  /**
   * Puts tabs (of the window of the first) into a new tab group. The view chooses the id,
   * so that it can start naming the group right away.
   */
  | { type: 'group-tabs'; nodeIds: NodeId[]; groupId?: NodeId }
  /**
   * Lets saved windows take over open windows with the same tabs, for example after an
   * import while those windows were open.
   */
  | { type: 'link-open-windows' }
  /** Asks for the active tab, to show it in the list (`active-tab` with `reveal`). */
  | { type: 'reveal-active' }
  /** Closes a private tab, a private window, or without either all private windows. */
  | { type: 'private-close'; windowId?: number; tabId?: number }
  /** Adds private windows to the tree as saved windows (addresses and titles only). */
  | { type: 'private-adopt'; windows: PrivateWindow[] }
  /** Opens windows and tabs in a new private window; the entries stay as they are. */
  | { type: 'open-private'; nodeIds: NodeId[]; confirmed?: boolean }
  /**
   * Updates a saved window with the tabs of the private window opened from it. Only entries of
   * `opened` can go; without it, none does.
   */
  | {
      type: 'private-update';
      nodeId: NodeId;
      window: PrivateWindow;
      opened?: OpenedPrivately[];
    }
  /** Sync with the other computers now. */
  | { type: 'sync-now' }
  /** Copies windows or tabs of another computer into this tree. */
  | { type: 'remote-copy'; machineId: string; nodeIds: NodeId[] }
  /**
   * Opens tabs of another computer or a read-only list here: as a new window, or each as a
   * tab in the current one. Those of a private list open only in a new private window.
   */
  | {
      type: 'remote-open';
      machineId: string;
      /** `pinned`: pinned once the new window opened (a one-by-one window's start tabs). */
      tabs: { url: string; title: string; pinned?: boolean }[];
      asWindow: boolean;
      /** As a new window: the tab (its place in `tabs`) to bring to the front. */
      front?: number;
      confirmed?: boolean;
    }
  /** Locks windows, or unlocks them. */
  | { type: 'set-locked'; nodeIds: NodeId[]; locked: boolean }
  /** Windows opened from the archive stay in the list when closed (see `ghost.ts`). */
  | { type: 'keep-from-archive'; nodeIds: NodeId[] }
  /** "Keep in the list" for unnamed windows, or "Don't keep in the list" (`setKeptInList`). */
  | { type: 'set-keep-in-list'; nodeIds: NodeId[]; on: boolean }
  /** Windows, open or saved, go to the archive of their list ("Move to the archive"). */
  | { type: 'move-to-archive'; nodeIds: NodeId[] }
  /**
   * Windows leave the archive without being opened ("Move back to the list"). `folded`: those the
   * view does not show in the list, for the notice only, as only the view knows its folded lists.
   */
  | { type: 'take-from-archive'; nodeIds: NodeId[]; folded?: FoldedAway }
  /** Working through a window tab by tab: the switch, and one saved tab at random. */
  | { type: 'set-next-on-close'; nodeId: NodeId; mode: 'order' | 'random' | null }
  /** Marks windows and sections to open at a browser start, or takes the mark away. */
  | { type: 'set-open-at-start'; nodeIds: NodeId[]; on: boolean }
  | { type: 'open-random-tab'; nodeId: NodeId }
  /** Marks tabs to open with their window, or takes the mark away (`start-tabs.ts`). */
  | { type: 'set-start-tab'; nodeIds: NodeId[]; on: boolean }
  /**
   * Tab by tab: saved tabs into the queue of their window, to another place in it or out of it
   * (`queue.ts`); a number is the place the first of them gets.
   */
  | { type: 'queue'; nodeIds: NodeId[]; move: QueueMove }
  | { type: 'clear-queue'; nodeId: NodeId }
  /** Two tabs side by side in Chrome's split view, or no longer. */
  | { type: 'split'; nodeIds: [NodeId, NodeId] }
  | { type: 'unsplit'; nodeId: NodeId }
  /**
   * Unloads open tabs (see `tabsToUnload`): the entries' tabs, or with `others` the other tabs
   * of their windows.
   */
  | { type: 'unload'; nodeIds: NodeId[]; others?: boolean }
  /**
   * Gets the titles of saved tabs from their pages (`title-run.ts`): of these tabs, or with
   * `missing` of those in and among these entries that show only their address.
   */
  | { type: 'get-titles'; nodeIds: NodeId[]; missing?: boolean; confirmed?: boolean }
  /** Stops getting titles; those already there stay. */
  | { type: 'stop-titles' }
  /** Mutes an open tab, or lets it sound again. */
  | { type: 'set-muted'; nodeId: NodeId; muted: boolean }
  /** Pins a tab or lets it go: in the browser if open, else for when it opens. */
  | { type: 'set-pinned'; nodeId: NodeId; pinned: boolean }
  /** Marks windows as favourites, or takes the mark away. */
  | { type: 'set-favorite'; nodeIds: NodeId[]; favorite: boolean }
  /**
   * Brings the tree window to the front and shows an entry there, if given (from the popup):
   * that of the browser's tab `tabId`, else, or while Tab-Bat does not know that tab, `nodeId`.
   */
  | { type: 'show-in-tree'; nodeId?: NodeId; tabId?: number }
  /**
   * Shows an entry in the side panel of a browser window, which the popup has just asked the
   * browser to open: that of `tabId`, else `nodeId`, as `show-in-tree` does in the tree window.
   */
  | { type: 'show-in-panel'; windowId: number; nodeId?: NodeId; tabId?: number }
  /** Asks for the diagnostic log, to save it for a bug report. */
  | { type: 'get-diagnostics' }
  /** Hides or shows the children of a node. */
  | { type: 'set-collapsed'; nodeId: NodeId; collapsed: boolean }
  /** Keeps tabs in a clean-up, so that they are not suggested again for a while. */
  | { type: 'keep-tabs'; nodeIds: NodeId[] }
  /**
   * "Duplicate tabs" of the clean-up, after a backup, as one undo step: the background works
   * out itself, on the tree as it is then, what of the entries shown still goes.
   */
  | ({ type: 'remove-duplicates' } & DuplicateRequest)
  /** Collapses or expands all windows or all sections at once, as one undo step. */
  | { type: 'collapse-all'; scope: CollapseScope; collapsed: boolean }
  /**
   * Sorts the windows of a list (each section on its own), or with `sectionId` of one
   * section, once: one undo step, one save. `reversed` sorts the other way round;
   * `favoritesFirst` puts the favorites at the top, then the named windows, each group in the
   * order asked for, or as it is (`kept`, only with the groups).
   */
  | {
      type: 'sort-windows';
      listId: ListId;
      sectionId?: NodeId;
      by: SortOrder;
      reversed?: boolean;
      favoritesFirst?: boolean;
    }
  /** Adds the windows of an import file (already read and filtered) as saved windows. */
  /** With `replace`, everything in the tree goes first (after a backup). */
  | {
      type: 'import';
      data: BackupData;
      replace?: boolean;
      /** Into one list, or `keep`: each into its list from the backup, made if missing. */
      target?: ListId | 'keep';
      /** Keys (codes) for private lists sealed in the backup. */
      keys?: string[];
      /** Private lists opened before choosing (`import-unseal`): their keys as codes. */
      listKeys?: Record<string, string>;
    }
  /**
   * Deletes all windows, tabs, notes and separators (after a backup). Windows open in the
   * browser come back as new entries. Also sent by the settings page.
   */
  | { type: 'clear-all' }
  /** Opens a new tab in an open window and brings it to the front. */
  | { type: 'new-tab'; windowNodeId: NodeId }
  /** Opens a new tab right after an open tab, below it in the tree. */
  | { type: 'new-tab-below'; nodeId: NodeId }
  /** Opens a new browser window whose entry goes right after a top-level entry. */
  | { type: 'new-window-after'; afterId: NodeId }
  /** Adds pasted entries (from Markdown) below a row, as saved entries. */
  | {
      type: 'paste';
      items: PastedItem[];
      rowId?: NodeId;
      position?: DropPosition;
      /** Instead of below a row: at the end of this list (pasted on its head). */
      listId?: ListId;
      /** Dropped links: tabs that land in a window open in the browser open there. */
      open?: boolean;
      /** The windows the text was copied from here: a copy back into one is meant. */
      from?: NodeId[];
      /** Lines of OneTab's list left out, to say so with what was pasted. */
      skipped?: number;
    }
  /** What waits in Tab-Bat's small window (or a view's question) under a token: answered with `link`. */
  | { type: 'link-ask'; token: string }
  /**
   * Adds the link or page waiting under a token to a target, or moves the tab waiting there. From a
   * page kept private into a normal list only with `leave`, the user's yes, and a tab between
   * private and normal windows only with `reopen`; a tab whose move asks anything else (into the
   * private windows) only with `confirmed`. Without them the background asks (`link` with `ask`).
   */
  | {
      type: 'link-add';
      token: string;
      targetId: NodeId;
      leave?: boolean;
      reopen?: boolean;
      confirmed?: boolean;
      /** A tab moved: the user agreed to open many tabs at once (see `confirm-open`). */
      openMany?: boolean;
      /**
       * It is in the target's window already: goes there all the same, or (a tab) closes here
       * and only the older one stays. Without it the background asks.
       */
      already?: 'anyway' | 'older';
    }
  /** The small window closed without adding, or the answer was no: the link waits no longer. */
  | { type: 'link-cancel'; token: string }
  /**
   * The popup's "Move to ›", or with `copy` "Add a copy to ›", for the browser's tab it shows.
   * Answered with `link` under the popup's own `token`: `added` once nothing is left to ask,
   * with `ask` for a question the popup asks (then `link-add` or `link-cancel` under the same
   * token), without either when it could not be done, which a notice says.
   */
  | {
      type: 'tab-to-target';
      token: string;
      tabId: number;
      targetId: NodeId;
      copy?: boolean;
      confirmed?: boolean;
    }
  /** Saves an automatic backup right now. */
  | { type: 'backup-now' }
  /** Asks for the list of automatic backups. */
  | { type: 'list-backups' }
  /** Adds the windows of an automatic backup as saved windows. */
  | { type: 'restore-backup'; id: number }
  /**
   * Takes back the latest step, or every step from it to the one with the id `through` (the
   * history), nothing if that one is gone.
   * `leave`: the private lists the user agreed to take entries out of, as the question named
   * them (the steps' `leaves`, see `privateListsUndoLeaves`); a step that would leave any
   * other is not taken back, nor any after it.
   */
  | { type: 'undo'; area?: HistoryArea; leave?: ListId[]; through?: string }
  /** Does the latest step taken back again; `through` and `leave` as for `undo`. */
  | { type: 'redo'; area?: HistoryArea; leave?: ListId[]; through?: string }
  /** Forgets every step to undo and redo, after the user's yes: it cannot be undone. */
  | { type: 'clear-history'; area?: HistoryArea }
  /**
   * Runs several messages as one step, for actions on a selection. It can be undone as a
   * whole if every part can be. `backupFirst`: runs only once a pinned backup is stored
   * (clean-up), and not at all if that fails. `step`: the background names the entries in
   * the label (`undo-label.ts`), those it is `about` or else those its parts act on; `label`
   * is the label without any name.
   */
  | {
      type: 'batch';
      label: string;
      messages: FromViewMessage[];
      step?: NamedStep;
      about?: NodeId[];
      confirmed?: boolean;
      backupFirst?: boolean;
    }
  /**
   * "Keep only the older one" in the notice about tabs that were in the window already: the ones
   * that came go, as one step with the one they came with (`key`).
   */
  | { type: 'keep-older'; pairs: Twice[]; key: string }
  /** Moves tabs into a new window, which opens if any of the tabs are open. */
  | { type: 'new-window'; nodeIds: NodeId[] }
  /** Moves a node before, after or into another node (drag and drop). */
  /**
   * Moves a node before, after or into another node (drag and drop). A section heading takes
   * its section along, unless it moves `alone`.
   */
  | {
      type: 'move';
      nodeId: NodeId;
      targetId: NodeId;
      position: DropPosition;
      alone?: boolean;
      /** Between private and normal windows: closed and opened again in the other kind. */
      reopen?: boolean;
      /** Out of a private list into another: the user agreed (see privateListsLeft). */
      leave?: boolean;
      /** The user agreed that many saved tabs open along (see `openedAlong`). */
      confirmed?: boolean;
    }
  /**
   * Moves tabs and tab groups to the end of a target of "Move ›" (a window or a group in one,
   * see `targetMoves`), as dropping them there does, as one step; the target becomes one of
   * the targets used last.
   */
  | {
      type: 'move-to-target';
      nodeIds: NodeId[];
      targetId: NodeId;
      /** Between private and normal windows: closed and opened again in the other kind. */
      reopen?: boolean;
      /** Out of a private list into another: the user agreed (see privateListsLeft). */
      leave?: boolean;
      confirmed?: boolean;
    }
  /** A new browser window whose entry goes into a list. */
  | { type: 'new-window-in-list'; listId: ListId }
  /** Entries on the top level go to the end of another list. */
  | {
      type: 'move-to-list';
      nodeIds: NodeId[];
      listId: ListId;
      copy?: boolean;
      /** Between private and normal windows: closed and opened again in the other kind. */
      reopen?: boolean;
      /** Out of a private list into another: the user agreed (see privateListsLeft). */
      leave?: boolean;
      confirmed?: boolean;
    }
  /** Copies a node with everything below it to a place, as saved entries. */
  | {
      type: 'copy';
      nodeId: NodeId;
      targetId: NodeId;
      position: DropPosition;
      /** Out of a private list into another: the user agreed (see privateListsLeft). */
      leave?: boolean;
    };

/**
 * A view's message as it is sent. With `ask` (made up by the view, for one message), the patch
 * with what the message changed says so (`answers`): the view tells its own change from others.
 */
export type SentByView = FromViewMessage & { ask?: string };

/** What the settings page asks the background about sync. */
export type SettingsSyncMessage =
  | { type: 'sync-now' }
  /** Lists: open windows of a list; closing them (saved); taking all open windows in; deleting a list. */
  | { type: 'lists-open-windows'; listId: ListId }
  | { type: 'lists-close-open'; listId: ListId }
  | { type: 'lists-take-open'; listId: ListId }
  | { type: 'lists-delete'; listId: ListId }
  /** Keeps a list that another device deleted, for everyone. */
  | { type: 'lists-keep-deleted'; listId: ListId }
  /** Makes, renames, moves a list or changes its archive size or how it opens. */
  | { type: 'lists-edit'; edit: ListEdit }
  /** How a list is loaded on this device: active, read only or not loaded. */
  | { type: 'lists-status'; listId: ListId; status: ListStatus }
  /** The note on lists that arrived later was seen (closed): it goes for these lists. */
  | { type: 'lists-arrived-seen'; listIds: ListId[] }
  /** The lists whose entries are kept on this device while not active here (ids only). */
  | { type: 'lists-kept-here' }
  /** What a copy taken along when leaving a list would hold: entries, nothing, or damaged. */
  | { type: 'lists-leave-copy'; listId: ListId }
  /** When each list was changed last, and by which device. */
  | { type: 'list-activity' }
  /** A private list goes from this device only; the others keep it. */
  | { type: 'lists-leave'; listId: ListId }
  /**
   * The copy of a private list taken along before leaving it, as a file: sealed with the
   * passphrase, or in the clear only when asked for by name (the user chose so).
   */
  | { type: 'lists-export-leaving'; listId: ListId; copy: LeaveCopyMade }
  /**
   * Private lists: making one private (a new key, also to change it) or public again,
   * its key as a code, and entering the key of a list from elsewhere.
   */
  | { type: 'lists-private'; listId: ListId; private: boolean }
  /** A list made private taken out of this device's older backups (internal, storage locations). */
  | { type: 'lists-clean-backups'; listId: ListId }
  | { type: 'lists-key-change-cancel'; listId: ListId }
  | { type: 'lists-key'; listId: ListId }
  | { type: 'lists-enter-key'; code: string }
  /** Joining a private list with an invitation code, and answering such requests. */
  | { type: 'lists-join'; code: string }
  | { type: 'lists-join-cancel'; id: string }
  | { type: 'lists-join-confirm'; id: string }
  | { type: 'lists-join-check'; id: string }
  | { type: 'lists-join-approve'; id: string }
  | { type: 'lists-join-reject'; id: string }
  /** Everything as a backup file: all lists, also those not loaded here. */
  | { type: 'export-all' }
  /**
   * The private lists of an import file opened, to choose their windows. `listKeys`: the
   * keys (codes) of the lists opened in an earlier round, which they keep.
   */
  | {
      type: 'import-unseal';
      data: BackupData;
      keys: string[];
      listKeys?: Record<string, string>;
    }
  /**
   * A storage location's daily backup picked for import (an envelope): opened with the
   * storage key on this device, or with the key typed in (`code`). `parts`: the files picked
   * with it, for a backup in parts.
   */
  | { type: 'import-envelope'; text: string; code?: string; parts?: string[] }
  /** The daily backups in the storage locations, per storage location and device. */
  | { type: 'location-backups' }
  /**
   * One of them opened, as a picked file is (`import-envelope`): with the storage key on this
   * device, or with the key typed in (`code`). The answer says when it is not encrypted
   * although its storage location is (`BackupToAdd`).
   */
  | {
      type: 'location-backup-open';
      place: LocationKind;
      device: DeviceId;
      file: string;
      code?: string;
    }
  /** The devices using the places, and taking an old one out. */
  | { type: 'devices' }
  | { type: 'devices-remove'; id: DeviceId }
  /**
   * Settings from another device that wait (decision 0013): taking the picked ones over, or
   * keeping this device's values. Each pick names the time of the value the user saw.
   */
  | { type: 'settings-take'; picks: WaitingPick[] }
  | { type: 'settings-keep'; picks: WaitingPick[] }
  /**
   * Storage locations forgotten on this device (#172), with the key too when `key` and none is
   * left. Nothing in the storage locations themselves changes.
   */
  | { type: 'forget-places'; places: ForgetPlace[]; key?: boolean };

/**
 * What the hidden developer menu on the settings page asks the background (decision 0021),
 * checked by `isDevMenuMessage` (`src/lib/dev-menu.ts`). Answered like a `SettingsSyncMessage`.
 * "Sync now" is the settings' own `sync-now`.
 */
export type DevMenuMessage =
  /** Counts per list, the sizes of the database's parts, the length of the diagnostic log. */
  | { type: 'dev-inside' }
  /** The diagnostic log as the help saves it (identifiers only, private ones replaced). */
  | { type: 'dev-diagnostics' }
  /** The automatic backup now, or the backup before an update (named, pinned) for this version. */
  | { type: 'dev-backup'; kind: 'automatic' | 'update' }
  /** One storage location fails in the next round as an unreachable one does; nothing is written. */
  | { type: 'dev-fail-round'; place: SyncTarget | 'server' }
  /** A new test list filled with many saved windows and tabs, and taking it away again. */
  | { type: 'dev-big-tree'; size: BigTreeSize }
  | { type: 'dev-big-tree-remove' };

/** The answer to a `SettingsSyncMessage`. */
export type SettingsAnswer<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * The requests the background may ask about before opening many tabs; after "open"
 * the view sends the same request again, confirmed. One list for both sides.
 */
export const CONFIRMABLE = [
  'restore',
  'open-all-tabs',
  'open-private',
  'get-titles',
  'remote-open',
  'move',
  'move-to-target',
  'move-to-list',
  'tab-to-target',
  'link-add',
  'batch',
] as const;
export type ConfirmableMessage = Extract<FromViewMessage, { type: (typeof CONFIRMABLE)[number] }>;
export function isConfirmable(message: FromViewMessage): message is ConfirmableMessage {
  return (CONFIRMABLE as readonly string[]).includes(message.type);
}
/** Whether a request moves entries, so that they wait for the answer too. */
export function waitsToMove(request: FromViewMessage): boolean {
  switch (request.type) {
    case 'move':
    case 'move-to-target':
    case 'move-to-list':
    case 'link-add': // Asked about only for the popup's tab.
      return true;
    case 'tab-to-target':
      return request.copy !== true;
    case 'batch':
      return request.messages.some(waitsToMove);
    default:
      return false;
  }
}
/** The request again, after the user agreed. */
export function confirmed(request: ConfirmableMessage): ConfirmableMessage {
  // Its `confirmed` is the yes to another question.
  if (request.type === 'link-add') return { ...request, openMany: true };
  return { ...request, confirmed: true };
}

/**
 * Messages that mean something only over the connection they were sent on: the background
 * forgets what they are about when it ends. A view sends them at once, also before the tree
 * came, and never keeps them.
 */
const THIS_CONNECTION: ReadonlySet<FromViewMessage['type']> = new Set([
  'ping',
  'panel-window',
  'stop-titles',
  'link-ask',
  'link-add',
  'link-cancel',
] as const);

/**
 * Whether the background answers a view's message with `done`, and the view sends it only
 * once the tree is here (`ViewRequests`): both ask here, as the view counts the answers.
 */
export function answeredWithDone(message: FromViewMessage): boolean {
  return !THIS_CONNECTION.has(message.type);
}
