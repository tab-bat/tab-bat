import type { WindowBounds } from '../screen';

export type NodeId = string;

export type WindowState = 'normal' | 'maximized' | 'fullscreen';

export const ROOT_ID: NodeId = 'root';

interface BaseNode {
  id: NodeId;
  /** Null only for the root node. */
  parentId: NodeId | null;
  /** Ordered child ids. */
  children: NodeId[];
  /** Whether the children are hidden in the tree view. */
  collapsed?: boolean;
  /**
   * The list an entry on the top level belongs to; its children belong to the same
   * list. Missing on older entries: they belong to the first list (`MAIN_LIST`).
   */
  listId?: ListId;
}

/**
 * A list's id. Branded: only `isListId` (for ids from outside), `newListId` and the constants
 * below make one, so that a string from a file, a storage location or a message cannot be
 * used as a list id without its check.
 */
export type ListId = string & { readonly __brand: 'ListId' };

/** The list everything belonged to before there were several. */
export const MAIN_LIST = 'main' as ListId;

/**
 * The private windows: a list only in memory, never stored, synced or backed up;
 * empty when the private session ends.
 */
export const PRIVATE_LIST = 'private' as ListId;

/** A new list's id, made here: always one `isListId` takes. */
export const newListId = (): ListId => crypto.randomUUID() as string as ListId;

/**
 * A name that is safe as one segment of a path in every storage location and on the
 * Tab-Bat server: letters, digits, `_` and `-`, at most 64.
 */
export const SAFE_NAME = /^[\w-]{1,64}$/;

/**
 * Whether a list id from outside (a file, a storage location, an invitation, the settings)
 * can be taken as a list: a safe name, and none of the ids that mean something here (the
 * private windows, the root) or in every object (`__proto__`, `constructor`). Ids made
 * here (UUIDs, `main`) always are.
 */
export function isListId(value: unknown): value is ListId {
  return (
    typeof value === 'string' &&
    SAFE_NAME.test(value) &&
    value !== PRIVATE_LIST &&
    value !== ROOT_ID &&
    !(value in Object.prototype)
  );
}

export interface RootNode extends BaseNode {
  type: 'root';
}

/**
 * A browser window. It is open while `chromeWindowId` is set and saved (closed in the
 * browser, kept in the tree) while it is null.
 */
export interface WindowNode extends BaseNode {
  type: 'window';
  chromeWindowId: number | null;
  /** A name the user gave the window. Named windows are kept when they are closed. */
  name?: string;
  /**
   * When the user marked the window as a favourite. Favourites are listed in the
   * quick list and, like named windows, kept when they are closed.
   */
  favoriteAt?: number;
  /** When the window was last in front in the browser, for sorting the quick list. */
  lastFocusedAt?: number;
  /**
   * The tab in front, shared in a room when its members want that; set only while
   * that setting is on here.
   */
  activeTab?: NodeId;
  /**
   * "Open tabs one by one only" in the interface: the window never opens as a whole, only
   * tab by tab, for windows with so many tabs that opening them all would bring the
   * computer to its knees. Such a window is kept when it is closed, like a named one. The
   * name is historical; it stays because it is in stored data, backups and the sync events
   * in the storage locations. A feature that protects a window
   * from changes would need a name of its own (for example `protected`).
   */
  locked?: boolean;
  /**
   * Working through it tab by tab: after a tab of it is closed, the next saved one
   * opens, in the order of the list or at random. Travels with the window.
   */
  nextOnClose?: 'order' | 'random';
  /**
   * "Open at start": Tab-Bat opens the window when the browser starts, unless the browser
   * brought it back itself. Of this device only (`DEVICE_FIELDS`): not sent to other
   * devices, which start with windows of their own, and not taken over by an import or a
   * restore, which would open the windows of another device or of an older day at every
   * start; a copy leaves it out too. Such a window is kept when it is closed, like a named
   * one, so that it is still there to open.
   */
  openAtStart?: boolean;
  createdAt: number;
  /** Last known position and size in normal state, used when the window is opened again. */
  bounds?: WindowBounds;
  /**
   * Last known position while maximized (or full screen). It tells which screen the window
   * was maximized on, which can differ from the screen of `bounds`.
   */
  maximizedBounds?: WindowBounds;
  /** Last known state. A minimized window keeps the state it had before. */
  state?: WindowState;
  /**
   * Set when a window is in the archive: an unnamed one closed in the browser, or any window
   * the user moved there (which keeps its name and marks).
   * Archived windows are kept for a while and shown apart from the others.
   */
  archivedAt?: number;
  /**
   * The user took the window back from the archive without opening it, or chose "Keep in the
   * list" (for any unnamed window, open or saved; `canKeepInList`): it stays in the list when
   * it is closed, like a named one, on every device (`staysWhenClosed`), and counts as one
   * elsewhere too (`countsAsNamed`). So shared and backed up, not of this device like
   * `fromArchive`: closed on another device, it would go to the archive there, which could
   * delete it. Gone once it is in the archive again: there it keeps nothing.
   */
  keepInList?: boolean;
  /**
   * Set when the browser reported the window as closed. Whether that was the user or the
   * browser shutting down is only clear a moment later, see `TreeSync.windowRemoved`.
   */
  closingSince?: number;
  /**
   * Set when the window was opened from the archive: a print of what it held then (its list
   * and entries, see `ghost.ts`). While it still holds just that and nothing the user chose
   * to keep, it is a "ghost": closing it sends it back to the archive whole. Of this device
   * only, like being open.
   */
  fromArchive?: string;
}

/**
 * A tab. It is open while `chromeTabId` is set and saved while it is null.
 * Tabs may be children of windows or of other tabs.
 */
export interface TabNode extends BaseNode {
  type: 'tab';
  chromeTabId: number | null;
  url: string;
  title: string;
  favIconUrl?: string;
  pinned: boolean;
  /**
   * Whether this is the active tab of its window. A saved tab keeps it: in a saved window it
   * marks the tab that was in front last, which comes to the front again on opening.
   */
  active: boolean;
  /** When the tab was last used, as the browser reports it (milliseconds since 1970). */
  lastAccessed?: number;
  /** When the user chose to keep it in a clean-up; it counts as used then. */
  keptAt?: number;
  /**
   * Whether the tab was open when its window was closed last, so that a saved window
   * can open just those tabs again.
   */
  openAtClose?: boolean;
  /**
   * A short note on the tab itself, shown in its row ("inline note" in TO). A tab with
   * a note stays saved when it or its window is closed in the browser.
   */
  note?: string;
  /**
   * When the tab was marked as a favourite for the quick list. Like a tab with a note, a
   * starred tab stays saved when it or its window is closed in the browser.
   */
  favoriteAt?: number;
  /**
   * Tab by tab: the reading mark of its window (`reading-mark.ts`). On a saved tab it is the
   * one that opens next; on an open one, the tab being read, after which the window goes on.
   * At most one per window; with two (set on two devices at once) the first in the window's
   * order counts, and the next move clears the others. Shared and backed up; kept but without
   * effect while the window does not work tab by tab.
   */
  readingMark?: boolean;
  /**
   * Tab by tab: the tab waits in the queue of its window (`queue.ts`), at the place this number
   * gives it among the others there (smallest first, the same one by id). A number and not a
   * place 1, 2, 3, so that a tab put between two others changes no other tab, also when two
   * devices do it at once. Shared and backed up; kept but without effect while the tab is open
   * or the window does not work tab by tab.
   */
  queueOrder?: number;
  /**
   * The mark "Open with the window": in a window set to one by one only or worked tab by tab,
   * the tab is one of its start tabs as a pinned one is (`isStartTab` in `start-tabs.ts`), and
   * stays saved when it is closed. Shared and backed up; kept but without effect in a window
   * with neither mode.
   */
  startTab?: boolean;
  /**
   * Firefox: the container the tab lives in (`firefox-container-3`, see `container.ts`), so
   * that it opens there again. Of this browser profile: kept in its backups, but not sent to
   * other devices, where the same id may be another container.
   */
  container?: string;
  /**
   * Chrome's split view: open tabs shown side by side share this id. Of this device
   * only, like being open: it does not go to other devices.
   */
  splitViewId?: number;
  /**
   * Whether the open tab plays sound, and whether it is muted. Of this device only,
   * like being open: cleared when the tab closes, never synced; a backup may hold them,
   * but an import leaves them out (`DEVICE_FIELDS`).
   */
  audible?: boolean;
  muted?: boolean;
  /**
   * Whether the open tab is unloaded (discarded): it stays in the tab strip and loads again
   * when it comes to the front. Of this device only, like sound.
   */
  discarded?: boolean;
  /**
   * Set on an entry whose tab Tab-Bat opened and that has shown no address of its own yet (see
   * `TreeSync.awaitingAddress`). Saved together with the link to the tab, so that a background
   * stopped meanwhile knows on waking that a blank tab is still to show the entry's page, and
   * did not go to a blank one. Of this device only, like being open.
   */
  awaitsPage?: boolean;
}

/**
 * A free-text note. The browser never sees it; restoring a window skips it. Notes can hold
 * other entries, like a heading for the tabs below it.
 */
export interface NoteNode extends BaseNode {
  type: 'note';
  text: string;
}

/** The colours of Chrome's tab groups, which sections use as well. */
export const SECTION_COLORS = [
  'grey',
  'blue',
  'red',
  'yellow',
  'green',
  'pink',
  'purple',
  'cyan',
  'orange',
] as const;

export type SectionColor = (typeof SECTION_COLORS)[number];

/**
 * A line between entries, optionally with a short text. On the top level, a separator
 * starts a section: the windows below it, up to the next separator, belong to it and are
 * hidden while it is collapsed. A separator never has children.
 */
export interface SeparatorNode extends BaseNode {
  type: 'separator';
  text?: string;
  color?: SectionColor;
  /** When the section (a separator on the top level) became a favourite. */
  favoriteAt?: number;
  /**
   * "Open at start" on a section: Tab-Bat opens its saved windows when the browser starts.
   * Of this device only, like the mark on a window (`DEVICE_FIELDS`).
   */
  openAtStart?: boolean;
}

/**
 * A tab group of the browser inside a window, with the tabs in it. It is open while
 * `chromeGroupId` is set; a saved group gets a new browser group when its tabs open again.
 */
export interface GroupNode extends BaseNode {
  type: 'group';
  chromeGroupId: number | null;
  title?: string;
  color: SectionColor;
  /**
   * When the group was marked as a favourite: a target of "Add link to" in the browser's
   * menu, and in the quick list. Its window is kept when it is closed, like a favourite one.
   */
  favoriteAt?: number;
}

export type TreeNode = RootNode | WindowNode | TabNode | GroupNode | NoteNode | SeparatorNode;

/**
 * The fields of this browser only: its ids of windows, tabs and groups, and states that
 * mean nothing on another device or after a restore. Never synced; an import and a
 * restore leave them out (a backup may hold them: an open window's id tells that it was
 * open). Every other field is backed up and checked on import (`FIELDS` in
 * `field-checks.ts`, which the compiler holds to the node types).
 */
export const DEVICE_FIELDS = [
  'chromeWindowId',
  'chromeTabId',
  'chromeGroupId',
  'closingSince',
  'fromArchive',
  'splitViewId',
  'audible',
  'muted',
  'openAtStart',
  'discarded',
  'awaitsPage',
] as const;

export type DeviceField = (typeof DEVICE_FIELDS)[number];

/**
 * What a tab has only while it is open, cleared when it becomes saved (closed, or a copy).
 * The active mark is not among them: a saved window remembers its front tab.
 */
export const OPEN_TAB_STATES = {
  audible: undefined,
  muted: undefined,
  discarded: undefined,
  awaitsPage: undefined,
} as const satisfies Partial<TabNode>;

/**
 * Whether a window stays in the tree with all its tabs when it is closed, by itself: named, a
 * favourite, set to open tabs one by one only, or marked to open at start. What of it the
 * archive never deletes: `isKeptInArchive`. A window in a section marked to open at start stays too; ask
 * `staysWhenClosed` (`start-windows.ts`), which knows the tree, where that counts.
 */
export function isKeptWindow(node: WindowNode): boolean {
  return isKeptInArchive(node) || Boolean(node.openAtStart);
}

/**
 * Whether a window counts as a named one where the list shows windows apart (the quick list's
 * closed windows): named, or kept in the list by the user (`keepInList`) outside the archive,
 * where the field keeps nothing. Both stay whole when they close (`staysWhenClosed`).
 */
export function countsAsNamed(node: WindowNode): boolean {
  return Boolean(node.name) || isKeptUnnamed(node);
}

/**
 * Whether an unnamed window is kept in the list by the user ("Keep in the list", "Move back to
 * the list"): the row shows a mark for it. A named window stays anyway and shows none.
 */
export function isKeptUnnamed(node: WindowNode): boolean {
  return !node.name && Boolean(node.keepInList) && node.archivedAt === undefined;
}

/**
 * Whether a window is kept by itself in the archive too, which never deletes it: named, a
 * favourite or set to one by one only. Not by "Open at start" alone: that mark is of this device
 * (`DEVICE_FIELDS`), so another one would see a window like any other in the archive and delete
 * it there, and with it here. Only fields every device has may count here.
 */
export function isKeptInArchive(node: WindowNode): boolean {
  return Boolean(node.name) || node.favoriteAt !== undefined || Boolean(node.locked);
}

/** Whether an entry is a window in the archive. */
export function isArchivedWindow(node: TreeNode | undefined): node is WindowNode {
  return node?.type === 'window' && node.archivedAt !== undefined;
}

/** Whether a node is open in the browser. Notes and separators never are. */
export function isOpen(node: TreeNode): boolean {
  if (node.type === 'window') return node.chromeWindowId !== null;
  if (node.type === 'tab') return node.chromeTabId !== null;
  if (node.type === 'group') return node.chromeGroupId !== null;
  return node.type === 'root';
}

/** Windows, tabs, tab groups and sections can be favourites in the quick list. */
export function canBeFavorite(
  node: TreeNode,
): node is WindowNode | TabNode | GroupNode | SeparatorNode {
  return (
    node.type === 'window' ||
    node.type === 'tab' ||
    node.type === 'group' ||
    (node.type === 'separator' && node.parentId === ROOT_ID)
  );
}
