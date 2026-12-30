import {
  MAX_BACKUP_NODES,
  MAX_FILE_BYTES,
  MAX_PASSPHRASE_ROUNDS,
  MIN_PASSPHRASE_ROUNDS,
} from './limits';
import { isRecord } from './guards';
import { normalizeNodes } from './backup-check';
import { t } from './i18n';
import { convertTabsOutliner, isTabsOutlinerExport } from './import/tabs-outliner';
import { convertBookmarks, isBookmarksHtml } from './import/bookmarks';
import { convertOneTab, isOneTabText } from './import/onetab';
import { convertOneTabHtml, isOneTabHtml } from './import/onetab-html';
import type { ImportOptions } from './import/own-pages';
import { convertSessionBuddy, isSessionBuddyExport } from './import/session-buddy';
import { fileListId } from './lists/import-lists';
import { ID_FIELDS } from './tree/field-checks';
import { newWindowIndex } from './tree/sections';
import type { NewNode, Tree } from './tree/tree';
import { settled, type ListInfo } from './tree/lists';
import { neverStored } from './tree/private-list';
import { staysWhenClosed } from './tree/start-windows';
import {
  DEVICE_FIELDS,
  MAIN_LIST,
  ROOT_ID,
  type ListId,
  type NodeId,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from './tree/types';

export const BACKUP_FORMAT = 'tab-bat-backup';
/**
 * 2 since 0.42.0: lists, sealed private lists, groups. A new kind of node or a new
 * section raises it, so that an older Tab-Bat says "newer version" instead of leaving parts
 * out without a word. Only this version is read: files made by a Tab-Bat older than 0.48.12
 * are not (see decision 0007); version 1 is refused as old.
 */
export const BACKUP_VERSION = 2;

/** A self-contained copy of the tree, as written to export files and stored backups. */
export interface BackupData {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: number;
  nodes: TreeNode[];
  /** The lists, with their names; a backup without them has one list. */
  lists?: ListInfo[];
  /** Private lists, each sealed with its own key: entries and name. */
  sealed?: SealedList[];
  /**
   * Windows that were open when the backup was written, by id. Not written into files (they
   * carry the browser's window ids instead): kept here once a file was made sound, which
   * clears those ids.
   */
  wasOpen?: NodeId[];
  /**
   * Private lists left out because their key is not on this device: the backup is not
   * complete without them. Only said; not read from files.
   */
  missing?: ListId[];
  /**
   * How many entries of the file were damaged and had to be repaired or left out when it
   * was made sound; for the import's summary. Not read from files.
   */
  repaired?: number;
}

export interface SealedList {
  listId: ListId;
  data: string;
  /**
   * Sealed with a passphrase instead of the list's key (a copy taken along when leaving
   * it): how the key is made from it.
   */
  passphrase?: { salt: string; rounds: number };
}

export interface BackupSummary {
  windows: number;
  tabs: number;
}

/** What an import added. */
export interface ImportResult extends BackupSummary {
  /** The new top-level windows, and those of them that were open when the file was written. */
  windowIds: NodeId[];
  wasOpen: Set<NodeId>;
  /** Imported windows that were there already: they only filled in what the tree lacked. */
  merged: number;
  /**
   * Of those, the ones that differ from the window here in name or arrangement (nesting,
   * groups, order, pinned tabs): kept as they are here, the file's version not taken.
   */
  differed: number;
  /** Per list of the file, the entries left out because it may not take them here. */
  left: ReadonlyMap<ListId, number>;
  /** Notes and favourites the windows already there got from the file. */
  filled: number;
}

/**
 * The nodes are written in tree order (each node before its children, children in order),
 * so that a file reads like the list. Only `children` defines the order, though.
 */
export function createBackup(
  nodes: Iterable<TreeNode>,
  now = Date.now(),
  lists?: ListInfo[],
): BackupData {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: now,
    nodes: inTreeOrder([...nodes]),
    // Without what only this device needs until its next round.
    ...(lists ? { lists: lists.map(settled) } : {}),
  };
}

/** Root first, then depth first; nodes no parent lists come last, as they were. */
function inTreeOrder(nodes: TreeNode[]): TreeNode[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const ordered = depthFirst(byId, [ROOT_ID]);
  const seen = new Set(ordered.map((node) => node.id));
  return [...ordered, ...nodes.filter((node) => !seen.has(node.id))];
}

/**
 * The nodes from `start` down, each before its children, each once: a loop, not recursion,
 * so that a deep tree from a file cannot overflow the stack.
 */
function depthFirst(byId: ReadonlyMap<NodeId, TreeNode>, start: readonly NodeId[]): TreeNode[] {
  const ordered: TreeNode[] = [];
  const seen = new Set<NodeId>();
  const stack = [...start].reverse();
  while (stack.length > 0) {
    const id = stack.pop()!;
    const node = byId.get(id);
    if (!node || seen.has(id)) continue;
    seen.add(id);
    ordered.push(node);
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]!);
  }
  return ordered;
}

export function summarize(nodes: TreeNode[]): BackupSummary {
  return {
    windows: nodes.filter((n) => n.type === 'window').length,
    tabs: nodes.filter((n) => n.type === 'tab').length,
  };
}

export interface ImportFile {
  backup: BackupData;
  /**
   * What the file is: `onetab` is OneTab's text (addresses with titles), `addresses` a plain
   * list of addresses read the same way, `onetab-html` OneTab's HTML export.
   */
  source:
    | 'tab-bat'
    | 'tabs-outliner'
    | 'bookmarks'
    | 'onetab'
    | 'onetab-html'
    | 'addresses'
    | 'session-buddy';
  /** Nodes that could not be imported, for example groups from Tabs Outliner. */
  skipped: number;
}

/** A top-level window of a file to import, as offered for selection. */
export interface ImportWindow {
  id: NodeId;
  /** The window's name, or the title of its active (or first) tab if it has none. */
  label: string;
  named: boolean;
  tabs: number;
  /** Whether the window was open when the file was written. */
  wasOpen: boolean;
  /** Its list in the backup. */
  listId: ListId;
}

/**
 * The text of a file the user picked (to import, or settings). One larger than
 * `MAX_FILE_BYTES` is refused before it is read: it is read whole, and no file Tab-Bat or
 * Tabs Outliner writes comes near.
 */
export function readPickedFile(file: Pick<Blob, 'size' | 'text'>): Promise<string> {
  if (file.size > MAX_FILE_BYTES) {
    return Promise.reject(new Error(t.background.fileTooLarge(MAX_FILE_BYTES / 1024 / 1024)));
  }
  return file.text();
}

/**
 * Reads a file to import: a Tab-Bat export, a Tabs Outliner export, a bookmark file, OneTab's
 * text or HTML export (or a plain list of addresses) or Session Buddy's JSON export.
 * Throws an error with a readable message if it is none of them.
 */
export function readImportFile(text: string, options: ImportOptions = {}): ImportFile {
  if (!looksLikeJson(text)) {
    // OneTab's page first: it is told apart for sure, and holds no bookmark file's marks.
    if (isOneTabHtml(text)) {
      const { backup, skipped } = convertOneTabHtml(text, Date.now(), options);
      return { backup, source: 'onetab-html', skipped };
    }
    // The browsers' bookmark file. Only text that is not JSON can be one: an export whose
    // notes hold bookmark HTML must still be read as the export it is.
    if (isBookmarksHtml(text)) {
      const { backup, skipped } = convertBookmarks(text);
      return { backup, source: 'bookmarks', skipped };
    }
    if (isOneTabText(text)) {
      const { backup, skipped } = convertOneTab(text, Date.now(), options);
      const source = isOneTabText(text, { titles: true }) ? 'onetab' : 'addresses';
      return { backup, source, skipped };
    }
  }
  const data = parseJson(text);
  if (isTabsOutlinerExport(data)) {
    const { backup, skipped } = convertTabsOutliner(data as unknown[]);
    return { backup, source: 'tabs-outliner', skipped };
  }
  if (isSessionBuddyExport(data)) {
    const { backup, skipped } = convertSessionBuddy(data, Date.now(), options);
    return { backup, source: 'session-buddy', skipped };
  }
  return { backup: parseBackupData(data), source: 'tab-bat', skipped: 0 };
}

/** The top-level windows of a backup with what the user needs to choose between them. */
export function listWindows(backup: BackupData): ImportWindow[] {
  const byId = new Map(backup.nodes.map((node) => [node.id, node]));
  const descendants = (id: NodeId): TreeNode[] => depthFirst(byId, byId.get(id)?.children ?? []);
  const root = byId.get(ROOT_ID);
  const open = new Set(backup.wasOpen);
  return (root?.children ?? []).flatMap((id) => {
    const window = byId.get(id);
    if (window?.type !== 'window') return [];
    const tabs = descendants(id).filter((n): n is TabNode => n.type === 'tab');
    const active = tabs.find((tab) => tab.active) ?? tabs[0];
    return [
      {
        id,
        label: window.name ?? active?.title ?? t.background.window,
        named: window.name !== undefined,
        tabs: tabs.length,
        wasOpen: open.has(id) || window.chromeWindowId !== null,
        listId: window.listId ?? MAIN_LIST,
      },
    ];
  });
}

/**
 * A copy of a backup that contains only the given top-level windows. Notes on the top level
 * stay, since they are not offered for selection, and so do sections (separators) that keep
 * at least one selected window or no windows at all.
 */
export function selectWindows(backup: BackupData, windowIds: Iterable<NodeId>): BackupData {
  const selected = new Set(windowIds);
  const byId = new Map(backup.nodes.map((node) => [node.id, node]));
  const root = byId.get(ROOT_ID);
  if (root?.type !== 'root') return { ...backup, nodes: [] };
  const top = root.children.filter((id) => byId.has(id));
  const keepTop = top.filter((id, index) => {
    const type = byId.get(id)!.type;
    if (type === 'window') return selected.has(id);
    if (type !== 'separator') return true;
    const end = top.findIndex((other, i) => i > index && byId.get(other)!.type === 'separator');
    const windows = top
      .slice(index + 1, end === -1 ? undefined : end)
      .filter((other) => byId.get(other)!.type === 'window');
    return windows.length === 0 || windows.some((other) => selected.has(other));
  });
  const keep: TreeNode[] = [{ ...root, children: keepTop }];
  // A loop, not a spread: a spread of very many arguments overflows the stack.
  for (const node of depthFirst(byId, keep[0]!.children)) keep.push(node);
  return { ...backup, nodes: keep };
}

/** Reads a Tab-Bat export file. Throws an error with a readable message if it is not one. */
export function parseBackup(text: string): BackupData {
  return parseBackupData(parseJson(text));
}

/** Whether a text starts like JSON (an object or an array); `\s` also skips a byte order mark. */
function looksLikeJson(text: string): boolean {
  return /^\s*[[{]/.test(text);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(t.background.notJson);
  }
}

function parseBackupData(data: unknown): BackupData {
  if (!isRecord(data) || data.format !== BACKUP_FORMAT) {
    throw new Error(t.background.notAnExport);
  }
  if (typeof data.version !== 'number') throw new Error(t.background.damaged);
  if (data.version > BACKUP_VERSION) throw new Error(t.background.newerVersion);
  if (data.version < BACKUP_VERSION) throw new Error(t.background.oldBackup);
  // Made sound before anything is done with it.
  const { fixed, ...sound } = soundNodes(data.nodes, data.wasOpen);
  const result: BackupData = {
    format: BACKUP_FORMAT,
    version: data.version,
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : 0,
    ...sound,
    ...(fixed > 0 ? { repaired: fixed } : {}),
  };
  if (Array.isArray(data.lists)) {
    result.lists = data.lists.flatMap((list) =>
      isRecord(list) && typeof list.id === 'string'
        ? [
            {
              id: fileListId(list.id),
              name: typeof list.name === 'string' ? list.name : '',
              ...(typeof list.updatedAt === 'number' ? { updatedAt: list.updatedAt } : {}),
              ...(typeof list.archiveSize === 'number' ? { archiveSize: list.archiveSize } : {}),
              ...(list.private === true ? { private: true } : {}),
              ...(list.openPrivately === true ? { openPrivately: true } : {}),
            },
          ]
        : [],
    );
  }
  if (Array.isArray(data.sealed)) {
    result.sealed = data.sealed.flatMap((entry) =>
      isRecord(entry) && typeof entry.listId === 'string' && typeof entry.data === 'string'
        ? [
            {
              listId: fileListId(entry.listId),
              data: entry.data,
              ...(passphraseOf(entry.passphrase) ?? {}),
            },
          ]
        : [],
    );
  }
  return result;
}

/** How a sealed list's key comes from a passphrase, if it is one and sensible. */
function passphraseOf(
  value: unknown,
): { passphrase: { salt: string; rounds: number } } | undefined {
  if (!isRecord(value) || typeof value.salt !== 'string') return undefined;
  const rounds = value.rounds;
  // Not so few that it is easy to guess, not so many that opening the file hangs.
  if (typeof rounds !== 'number' || !Number.isInteger(rounds)) return undefined;
  if (rounds < MIN_PASSPHRASE_ROUNDS || rounds > MAX_PASSPHRASE_ROUNDS) return undefined;
  return { passphrase: { salt: value.salt, rounds } };
}

/** The nodes of a backup made sound, for backups not read from a file. */
export function soundBackup(backup: BackupData): BackupData {
  const rest = { ...backup };
  delete rest.wasOpen;
  delete rest.repaired;
  const { fixed, ...sound } = soundNodes(backup.nodes, backup.wasOpen);
  // Counted where it was made sound before (a view that read the file), and here.
  const before = backup.repaired;
  const repaired =
    (typeof before === 'number' && Number.isSafeInteger(before) && before > 0
      ? Math.min(before, MAX_BACKUP_NODES)
      : 0) + fixed;
  return { ...rest, ...sound, ...(repaired > 0 ? { repaired } : {}) };
}

/**
 * Nodes made sound, with the windows that were open: those the nodes say (browser ids) and
 * those an earlier pass found (`known`, from a backup made sound before, such as one a view
 * read and sent on), as far as they are windows still.
 */
function soundNodes(
  raw: unknown,
  known: unknown,
): Pick<BackupData, 'nodes' | 'wasOpen'> & { fixed: number } {
  const { nodes, wasOpen, fixed } = normalizeNodes(raw);
  if (Array.isArray(known)) {
    for (const id of known) if (typeof id === 'string') wasOpen.add(id);
  }
  const open = nodes.flatMap((node) =>
    node.type === 'window' && wasOpen.has(node.id) ? [node.id] : [],
  );
  return { nodes, fixed, ...(open.length > 0 ? { wasOpen: open } : {}) };
}

/**
 * What an import does not carry over from a node: its place and list (given anew), the
 * links to the browser that wrote it, and fields naming other nodes of the file by id.
 */
const NOT_COPIED = [
  'id',
  'parentId',
  'children',
  'listId',
  ...DEVICE_FIELDS,
  ...ID_FIELDS,
] as const;

/**
 * Adds the windows (and top-level notes and separators) of a backup to the tree as saved
 * entries, after the existing ones. Nothing in the tree is replaced: every imported node
 * gets a new id. A window the tree has already (see `mergeDuplicates`) is not added again;
 * it only fills in what the existing one lacks, so importing the same file twice gives no
 * copies. Returns how much was added.
 */
export function importBackup(
  tree: Tree,
  backup: BackupData,
  newId: () => NodeId = () => crypto.randomUUID(),
  /**
   * The list an entry on the top level goes into, by its list in the backup; null
   * leaves it out (a private list that may not go anywhere here).
   */
  listFor?: (sourceList: ListId) => ListId | null,
): ImportResult {
  const byId = new Map(backup.nodes.map((node) => [node.id, node]));
  const root = byId.get(ROOT_ID);
  if (root?.type !== 'root') throw new Error(t.background.damaged);
  const openInFile = new Set(backup.wasOpen);

  let windows = 0;
  const windowIds: NodeId[] = [];
  const wasOpen = new Set<NodeId>();
  let tabs = 0;
  const existingIds = [...tree.root.children];
  const topIds: NodeId[] = [];
  /**
   * Copies a node with everything below it. All fields the sound node has come along (no
   * list here to forget one), only `NOT_COPIED` not; one step after another (no recursion,
   * so that a deep file does not overflow the stack).
   */
  const copy = (startId: NodeId, startParent: NodeId, startIndex?: number) => {
    const stack: { sourceId: NodeId; parentId: NodeId; index?: number }[] = [
      { sourceId: startId, parentId: startParent, index: startIndex },
    ];
    while (stack.length > 0) {
      const { sourceId, parentId, index } = stack.pop()!;
      const source = byId.get(sourceId);
      if (!source || source.type === 'root') continue;
      const id = newId();
      if (parentId === ROOT_ID) topIds.push(id);
      const listId =
        parentId === ROOT_ID && listFor
          ? (listFor(source.listId ?? MAIN_LIST) ?? undefined)
          : undefined;
      const fields: Record<string, unknown> = { ...source };
      for (const field of NOT_COPIED) delete fields[field];
      fields.id = id;
      if (listId) fields.listId = listId;
      if (source.type === 'window') {
        fields.chromeWindowId = null;
        windows++;
        windowIds.push(id);
        if (source.chromeWindowId !== null || openInFile.has(sourceId)) wasOpen.add(id);
      } else if (source.type === 'tab') {
        fields.chromeTabId = null;
        tabs++;
      } else if (source.type === 'group') {
        fields.chromeGroupId = null;
      }
      tree.insert(fields as unknown as NewNode, parentId, index);
      // A separator heads a section: what follows it on the top level is not below it.
      if (source.type === 'separator') continue;
      for (let i = source.children.length - 1; i >= 0; i--) {
        stack.push({ sourceId: source.children[i]!, parentId: id });
      }
    }
  };

  // Entries before the first imported section join those before the first existing section,
  // so that they do not end up in it; sections come at the end.
  const left = new Map<ListId, number>();
  const firstSection = root.children.findIndex((id) => byId.get(id)?.type === 'separator');
  let merged: ReturnType<typeof mergeDuplicates>;
  try {
    for (const [i, id] of root.children.entries()) {
      const type = byId.get(id)?.type;
      if (type !== 'window' && type !== 'note' && type !== 'separator') continue;
      const from = byId.get(id)!.listId ?? MAIN_LIST;
      if (listFor?.(from) === null) {
        left.set(from, (left.get(from) ?? 0) + 1);
        continue;
      }
      const before = firstSection === -1 || i < firstSection;
      copy(id, ROOT_ID, before ? newWindowIndex(tree.map) : undefined);
    }
    merged = mergeDuplicates(tree, existingIds, topIds);
  } catch (error) {
    // Nothing half imported stays in the tree.
    for (const id of topIds) if (tree.get(id)) tree.remove(id);
    throw error;
  }
  const kept = windowIds.filter((id) => !merged.windows.has(id));
  return {
    windows: windows - merged.windows.size,
    tabs: tabs - merged.tabs,
    windowIds: kept,
    wasOpen: new Set([...wasOpen].filter((id) => !merged.windows.has(id))),
    merged: merged.windows.size,
    differed: merged.differed,
    left,
    filled: merged.filled,
  };
}

/** An open window without a name that holds nothing but open tabs. */
function isPlainOpenWindow(tree: Tree, id: NodeId): boolean {
  const node = tree.get(id);
  if (node?.type !== 'window' || node.chromeWindowId === null) return false;
  if (staysWhenClosed(tree.map, node)) return false;
  return tree.descendantsOf(id).every((n) => n.type === 'tab' && n.chromeTabId !== null);
}

/**
 * What makes two windows the same: their tab addresses and note texts, in any order. Windows
 * without tabs have little else to go by, so for them the name counts, too.
 */
function windowSignature(tree: Tree, windowId: NodeId): string {
  const inside = tree.descendantsOf(windowId);
  const urls = inside.flatMap((n) => (n.type === 'tab' ? [n.url] : [])).sort();
  const notes = inside.flatMap((n) => (n.type === 'note' ? [n.text] : [])).sort();
  if (urls.length > 0) return JSON.stringify([urls, notes]);
  return JSON.stringify(['without tabs', (tree.get(windowId) as WindowNode).name ?? '', notes]);
}

/**
 * How a window is arranged, apart from what makes it the same (`windowSignature`): what is
 * below what, in which order, its groups and pinned tabs. Titles are left out: a page
 * changes its own.
 */
function windowShape(tree: Tree, windowId: NodeId): string {
  const shape: unknown[] = [];
  const stack = [...tree.childrenOf(windowId)].reverse().map((node) => ({ node, depth: 0 }));
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    if (node.type === 'tab') shape.push([depth, 'tab', node.url, node.pinned]);
    else if (node.type === 'group') shape.push([depth, 'group', node.title ?? '', node.color]);
    else if (node.type === 'note') shape.push([depth, 'note', node.text]);
    else shape.push([depth, node.type]);
    const children = tree.childrenOf(node.id);
    for (let i = children.length - 1; i >= 0; i--) {
      stack.push({ node: children[i]!, depth: depth + 1 });
    }
  }
  return JSON.stringify(shape);
}

/**
 * Removes imported top-level entries the tree has already. An imported window with the
 * same tabs and notes as an existing one (open, saved or archived) in the list it went into
 * goes away and fills in what the existing window lacks: position, state, name. The
 * existing window keeps its name, place and everything else, since changes made in the tree
 * count more than the file. Imported top-level notes with the text of an existing one in the
 * same list go, and so do imported separators whose imported entries all went (an empty
 * section of the file stays). Returns the windows that went away, how many tabs they had,
 * and how many of them differed from their twin here in name or arrangement.
 *
 * Only ever within one list: a twin in another list is not "already there". Merging across
 * lists would write a private list's names, notes and stars into a normal list in the clear,
 * and leave the private list without the window the import was to bring back.
 */
function mergeDuplicates(
  tree: Tree,
  existingIds: NodeId[],
  importedIds: NodeId[],
): { windows: Set<NodeId>; tabs: number; filled: number; differed: number } {
  // Keyed by list and signature, so that only twins in the same list meet.
  const key = (id: NodeId, value: string) =>
    JSON.stringify([tree.get(id)?.listId ?? MAIN_LIST, value]);
  const pool = new Map<string, NodeId[]>();
  for (const id of existingIds) {
    if (tree.get(id)?.type !== 'window') continue;
    // The private windows are kept nowhere: never the one an import is "already there" in
    // (taking them over must give a saved window).
    if (neverStored(tree.get(id)?.listId)) continue;
    // A window that is only open tabs, without a name, has no place of its own yet; the
    // imported window takes it over instead and keeps its place (`adoptOpenWindows`).
    if (isPlainOpenWindow(tree, id)) continue;
    const signature = key(id, windowSignature(tree, id));
    pool.set(signature, [...(pool.get(signature) ?? []), id]);
  }
  // The imported entries of each imported section, as the file has them: a section that
  // had none (empty in the file) stays, one whose entries all went as "already there" goes.
  const sections = new Map<NodeId, NodeId[]>();
  const importedSet = new Set(importedIds);
  let section: NodeId[] | undefined;
  for (const id of tree.root.children) {
    if (!importedSet.has(id)) continue;
    if (tree.get(id)?.type === 'separator') sections.set(id, (section = []));
    else section?.push(id);
  }
  const removed = new Set<NodeId>();
  let tabs = 0;
  let filled = 0;
  let differed = 0;
  for (const id of importedIds) {
    const imported = tree.get(id);
    if (imported?.type !== 'window') continue;
    const existingId = pool.get(key(id, windowSignature(tree, id)))?.shift();
    if (existingId === undefined) continue;
    const existing = tree.require(existingId) as WindowNode;
    const otherName =
      imported.name !== undefined && existing.name !== undefined && imported.name !== existing.name;
    if (otherName || windowShape(tree, id) !== windowShape(tree, existingId)) differed++;
    tree.update<WindowNode>(existingId, {
      name: existing.name ?? imported.name,
      favoriteAt: existing.favoriteAt ?? imported.favoriteAt,
      locked: existing.locked || imported.locked || undefined,
      // Taken back from the archive, as the file has it. In the archive it keeps nothing.
      keepInList:
        (existing.archivedAt === undefined &&
          (existing.keepInList || (imported.archivedAt === undefined && imported.keepInList))) ||
        undefined,
      bounds: existing.bounds ?? imported.bounds,
      maximizedBounds: existing.maximizedBounds ?? imported.maximizedBounds,
      state: existing.state ?? imported.state,
    });
    // Tab by tab, by address: what the tab here lacks comes from the file, such as a
    // note deleted by mistake.
    const here = tree.descendantsOf(existingId).filter((n): n is TabNode => n.type === 'tab');
    for (const source of tree.descendantsOf(id)) {
      if (source.type !== 'tab') continue;
      const index = here.findIndex((tab) => tab.url === source.url);
      if (index === -1) continue;
      const tab = here.splice(index, 1)[0]!;
      const patch: Partial<TabNode> = {};
      if (!tab.note && source.note) patch.note = source.note;
      if (tab.favoriteAt === undefined && source.favoriteAt !== undefined) {
        patch.favoriteAt = source.favoriteAt;
      }
      if (!tab.startTab && source.startTab) patch.startTab = true;
      if (Object.keys(patch).length > 0) {
        tree.update<TabNode>(tab.id, patch);
        filled++;
      }
    }
    tabs += tree.descendantsOf(id).filter((n) => n.type === 'tab').length;
    tree.remove(id);
    removed.add(id);
  }

  const existingNotes = new Set(
    existingIds.flatMap((id) => {
      const node = tree.get(id);
      return node?.type === 'note' ? [key(id, node.text)] : [];
    }),
  );
  for (const id of importedIds) {
    const node = tree.get(id);
    if (
      node?.type === 'note' &&
      node.children.length === 0 &&
      existingNotes.has(key(id, node.text))
    ) {
      tree.remove(id);
    }
  }
  // Imported separators whose imported entries all went as already there.
  for (const [id, members] of sections) {
    if (members.length > 0 && members.every((member) => !tree.get(member))) tree.remove(id);
  }
  return { windows: removed, tabs, filled, differed };
}
