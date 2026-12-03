/**
 * The hidden developer menu on the settings page (decision 0021): how it is opened, what it
 * asks the background, and what it shows, as pure functions. Hidden is not protection:
 * nothing here shows more than the settings already do, and nothing comes from private
 * windows.
 */
import { createBackup, type BackupData } from './backup';
import { isRecord } from './guards';
import type { DevMenuMessage } from './messages';
import type { PlaceStatus, SyncStatus, SyncTarget } from './settings';
import type { ListInfo } from './tree/lists';
import { neverStored } from './tree/private-list';
import {
  MAIN_LIST,
  ROOT_ID,
  type ListId,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from './tree/types';

// --- Opening it --------------------------------------------------------------------------

/** Clicks on the version in a row that open the menu (as Android's developer options). */
export const DEV_MENU_CLICKS = 7;
/** A pause longer than this between two clicks starts counting anew. */
export const CLICK_PAUSE_MS = 2000;
/** From this many clicks left, a short note counts them down. */
export const COUNTDOWN_FROM = 4;

/** The clicks on the version so far: how many in a row, and when the last one was. */
export interface ClickRun {
  count: number;
  at: number;
}

/** What a click on the version says: nothing yet, clicks left, opened, or already open. */
export type ClickNote =
  { kind: 'none' } | { kind: 'left'; left: number } | { kind: 'opened' } | { kind: 'already' };

/**
 * A click on the version (or Enter on it): the run of clicks after it, and what to say. The
 * seventh click in a row opens the menu; a pause starts anew. Once the menu is there, a
 * click only says so.
 */
export function versionClick(
  run: ClickRun | undefined,
  now: number,
  open: boolean,
): { run: ClickRun | undefined; note: ClickNote } {
  if (open) return { run: undefined, note: { kind: 'already' } };
  const count = run && now - run.at <= CLICK_PAUSE_MS && now >= run.at ? run.count + 1 : 1;
  if (count >= DEV_MENU_CLICKS) return { run: undefined, note: { kind: 'opened' } };
  const left = DEV_MENU_CLICKS - count;
  return {
    run: { count, at: now },
    note: left <= COUNTDOWN_FROM ? { kind: 'left', left } : { kind: 'none' },
  };
}

/** Whether the menu shows: always in a test build, else once opened on this device. */
export function devMenuShown(stored: unknown, devBuild: boolean): boolean {
  return devBuild || stored === true;
}

// --- What the settings page asks the background -----------------------------------------

/**
 * The sizes of the test list for big trees: a quick one, the size tests use, and one far
 * beyond it (21,001 entries, well below `MAX_BACKUP_NODES`).
 */
export const BIG_TREE_SIZES = {
  small: { windows: 50, tabs: 10 },
  large: { windows: 450, tabs: 14 },
  huge: { windows: 1000, tabs: 20 },
} as const;
export type BigTreeSize = keyof typeof BIG_TREE_SIZES;

/** The places a round can be made to fail at. */
export const FAILING_PLACES: readonly (SyncTarget | 'server')[] = ['local', 'webdav', 'server'];

const isIn = <T extends string>(values: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (values as readonly string[]).includes(value);

/**
 * A request of the developer menu, checked: it comes from the settings page, which is
 * outside the background. Only the shapes below, with their fixed choices.
 */
export function isDevMenuMessage(value: unknown): value is DevMenuMessage {
  if (!isRecord(value)) return false;
  switch (value.type) {
    case 'dev-inside':
    case 'dev-diagnostics':
    case 'dev-big-tree-remove':
      return true;
    case 'dev-backup':
      return isIn(['automatic', 'update'], value.kind);
    case 'dev-fail-round':
      return isIn(FAILING_PLACES, value.place);
    case 'dev-big-tree':
      return isIn(Object.keys(BIG_TREE_SIZES), value.size);
    default:
      return false;
  }
}

/** What a backup asked for in the menu made: whether it stored one, and how many there are. */
export interface DevBackupDone {
  stored: boolean;
  count: number;
}

// --- Look inside -------------------------------------------------------------------------

/** What a list holds: its windows, tabs and all entries below the root. */
export interface ListCount {
  listId: ListId;
  windows: number;
  tabs: number;
  entries: number;
}

/**
 * Windows, tabs and entries per list, in the order of the lists; a list without entries
 * shows zeros. The private windows are left out altogether: neither their list nor anything
 * in them is counted.
 */
export function countsPerList(nodes: Iterable<TreeNode>, lists: readonly ListInfo[]): ListCount[] {
  const map = new Map<string, TreeNode>();
  for (const node of nodes) map.set(node.id, node);
  const counts = new Map<ListId, ListCount>();
  const countOf = (listId: ListId) => {
    let count = counts.get(listId);
    if (!count) {
      count = { listId, windows: 0, tabs: 0, entries: 0 };
      counts.set(listId, count);
    }
    return count;
  };
  for (const list of lists) if (!neverStored(list.id)) countOf(list.id);
  for (const topId of map.get(ROOT_ID)?.children ?? []) {
    const top = map.get(topId);
    if (!top) continue;
    const listId = top.listId ?? MAIN_LIST;
    if (neverStored(listId)) continue;
    const count = countOf(listId);
    // Depth first without recursion; an entry seen twice (a damaged tree) counts once.
    const seen = new Set<string>();
    const stack = [top];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      count.entries++;
      if (node.type === 'window') count.windows++;
      else if (node.type === 'tab') count.tabs++;
      for (const id of node.children) {
        const child = map.get(id);
        if (child) stack.push(child);
      }
    }
  }
  return [...counts.values()];
}

/** One part of the database: how many records, and about how many bytes as JSON. */
export interface PartSize {
  part: string;
  records: number;
  bytes: number;
}

/** What "Look inside" shows: the counts per list, the database parts, the log's length. */
export interface InsideView {
  lists: ListCount[];
  parts: PartSize[];
  logEntries: number;
}

/** A storage location as stored here: when it was synced and backed up, its last problem. */
export interface PlaceRow extends PlaceStatus {
  place: SyncTarget | 'server';
  error?: string;
}

/**
 * Each storage location's state as stored on this device (the sync status), for the places
 * set up here. Times and the last problem only: no address, login or key.
 */
export function placeRows(
  status: SyncStatus,
  places: readonly (SyncTarget | 'server')[],
): PlaceRow[] {
  return places.map((place) => {
    const stored = status.places?.[place] ?? {};
    const error = status.errors?.[place];
    return {
      place,
      ...(stored.lastSync !== undefined ? { lastSync: stored.lastSync } : {}),
      ...(stored.lastBackup !== undefined ? { lastBackup: stored.lastBackup } : {}),
      ...(stored.failedAt !== undefined ? { failedAt: stored.failedAt } : {}),
      ...(stored.liveRefused ? { liveRefused: true } : {}),
      ...(error ? { error } : {}),
    };
  });
}

// --- Big trees ---------------------------------------------------------------------------

/**
 * A backup with many saved windows and tabs, all in one list, to fill a test list for the
 * virtual tree. The addresses are of example.com, which is reserved for examples, so that
 * opening one by mistake reaches nobody.
 */
export function bigTreeBackup(listId: ListId, size: BigTreeSize, now: number): BackupData {
  const { windows, tabs } = BIG_TREE_SIZES[size];
  const nodes: TreeNode[] = [];
  const root: TreeNode = { id: ROOT_ID, type: 'root', parentId: null, children: [] };
  nodes.push(root);
  for (let w = 1; w <= windows; w++) {
    const window: WindowNode = {
      id: `test-${w}`,
      type: 'window',
      parentId: ROOT_ID,
      children: [],
      chromeWindowId: null,
      listId,
      createdAt: now,
    };
    root.children.push(window.id);
    nodes.push(window);
    for (let n = 1; n <= tabs; n++) {
      const tab: TabNode = {
        id: `test-${w}-${n}`,
        type: 'tab',
        parentId: window.id,
        children: [],
        chromeTabId: null,
        url: `https://example.com/tab-bat-test/${w}/${n}`,
        title: `Test ${w}.${n}`,
        pinned: false,
        active: n === 1,
      };
      window.children.push(tab.id);
      nodes.push(tab);
    }
  }
  return createBackup(nodes, now);
}
