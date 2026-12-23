import { setOwn } from './guards';
import type { Tree } from './tree/tree';
import type { BrowserWindow } from './tree/sync';
import type { NodeId, TreeNode } from './tree/types';

/** How many entries the diagnostic log keeps; older ones drop out. */
export const DIAGNOSTICS_KEPT = 500;

export const DIAGNOSTICS_FORMAT = 'tab-bat-diagnostics';

/** One event or action, with ids only: no titles or addresses. */
export interface DiagnosticEntry {
  /** Time in milliseconds since 1970. */
  t: number;
  kind: string;
  data?: Record<string, unknown>;
}

/** What the "save diagnostic log" file contains. */
export interface DiagnosticsFile {
  format: typeof DIAGNOSTICS_FORMAT;
  createdAt: number;
  version: string;
  userAgent: string;
  entries: DiagnosticEntry[];
  /** The tree as it is now, again without titles and addresses. */
  tree: Record<string, unknown>[];
}

/** The name the diagnostic log is saved under: `tab-bat-diagnose-202612021530.json` (UTC). */
export function diagnosticsFileName(createdAt: number): string {
  const stamp = new Date(createdAt).toISOString().slice(0, 16).replace(/[-:T]/g, '');
  return `tab-bat-diagnose-${stamp}.json`;
}

/**
 * The latest events and actions of the background script, for bug reports about things that
 * are hard to reproduce. Holds ids, never titles, addresses or anything derived from them.
 *
 * Ids in the log: always the full id, never a shortened one, so that one entry matches
 * another, and the tree in the saved file, without guessing. A field is named after the kind
 * of id it holds, one name per kind:
 * - `node` / `nodes`: nodes of the tree (also windows and groups as nodes)
 * - `list` / `lists`: lists
 * - `member`: a member of a list (a device as the list knows it)
 * - `device`: a device
 * - `place` / `places`: storage locations
 * - `window` / `windows`: browser windows
 * - `tab` / `tabs`: browser tabs
 * - `group`: browser tab groups
 * Where an entry needs a role, the role comes first and the kind last (`openerTab`,
 * `windowNode`, `reopenNodes`). The plural names hold ids, never a number: a count is
 * `<kind>Count` (`tabCount`) or `count`. `links` pairs window nodes with browser windows
 * (`[{ node, window }]`): ids are values under their kind's name, never keys, so that
 * `scrubPrivate` sees them. `view` entries are the view's message with the allowed fields only
 * (`describeMessage`), so they keep the message's names (`nodeId`, `listId`, `nodeIds`); the tree in the saved file keeps the browser's own names (`chromeWindowId`, `chromeTabId`, `chromeGroupId`, see `describeNode`). Ids of
 * private nodes, windows, tabs and tab groups are replaced (`scrubPrivate`); an error is
 * logged by its kind only (`errorKind`, `errorForLog`). Lint checks the names and that no id
 * is shortened (`tab-bat/log-ids`).
 */
export class DiagnosticLog {
  private entries: DiagnosticEntry[] = [];

  constructor(
    private readonly kept = DIAGNOSTICS_KEPT,
    private readonly now: () => number = Date.now,
  ) {}

  /** Puts back entries saved earlier, before anything new is added. */
  load(entries: DiagnosticEntry[]): void {
    this.entries = [...entries, ...this.entries].slice(-this.kept);
  }

  add(kind: string, data?: Record<string, unknown>): void {
    this.entries.push(data === undefined ? { t: this.now(), kind } : { t: this.now(), kind, data });
    if (this.entries.length > this.kept) this.entries.splice(0, this.entries.length - this.kept);
  }

  all(): DiagnosticEntry[] {
    return [...this.entries];
  }
}

/**
 * A node as the log shows it: structure and browser ids, no titles or addresses. A tab shows
 * the number `page` when it is given (see `describeTree`).
 */
export function describeNode(node: TreeNode, page?: number): Record<string, unknown> {
  const base: Record<string, unknown> = { id: node.id, type: node.type, parent: node.parentId };
  if (node.children.length > 0) base.children = node.children;
  if (node.collapsed) base.collapsed = true;
  switch (node.type) {
    case 'window':
      return {
        ...base,
        chromeWindowId: node.chromeWindowId,
        named: node.name !== undefined,
        ...(node.favoriteAt !== undefined ? { favorite: true } : {}),
        ...(node.locked ? { locked: true } : {}),
        ...(node.nextOnClose ? { nextOnClose: node.nextOnClose } : {}),
        ...(node.openAtStart ? { openAtStart: true } : {}),
        ...(node.state ? { state: node.state } : {}),
        ...(node.bounds ? { bounds: node.bounds } : {}),
        ...(node.maximizedBounds ? { maximizedBounds: node.maximizedBounds } : {}),
        ...(node.archivedAt !== undefined ? { archivedAt: node.archivedAt } : {}),
        ...(node.keepInList ? { keepInList: true } : {}),
        ...(node.closingSince !== undefined ? { closingSince: node.closingSince } : {}),
      };
    case 'tab':
      return {
        ...base,
        chromeTabId: node.chromeTabId,
        ...(node.pinned ? { pinned: true } : {}),
        ...(node.startTab ? { startTab: true } : {}),
        ...(node.readingMark ? { readingMark: true } : {}),
        ...(node.queueOrder !== undefined ? { queueOrder: node.queueOrder } : {}),
        ...(page !== undefined ? { page } : {}),
      };
    case 'group':
      return { ...base, chromeGroupId: node.chromeGroupId, color: node.color };
    case 'separator':
      return { ...base, ...(node.color ? { color: node.color } : {}) };
    default:
      return base;
  }
}

/**
 * The browser's windows as the `start` entry shows them: number, type (`normal` or `popup`),
 * tabs and the pinned ones among them (`pinnedTabs`, only when there are any). Private windows
 * are left out whole, so none of their tabs is named.
 */
export function describeStartWindows(
  windows: readonly BrowserWindow[],
): { window: number; type: string; tabs: number[]; pinnedTabs?: number[] }[] {
  return windows
    .filter((w) => !w.incognito)
    .map((w) => {
      const pinned = w.tabs.filter((tab) => tab.pinned).map((tab) => tab.id);
      return {
        window: w.id,
        type: w.popup ? 'popup' : 'normal',
        tabs: w.tabs.map((tab) => tab.id),
        ...(pinned.length > 0 ? { pinnedTabs: pinned } : {}),
      };
    });
}

/** Stands for an id that the log must not show. */
export const PRIVATE_MARK = '(private)';

/**
 * The tree part of the diagnostics file. Tabs with the same address get the same `page`
 * number, counted from 1 in the order of `nodes`: a bug report can still say that two tabs had
 * the same page, but the number is not derived from the address, so nobody can test the file
 * for a given address (a hash, even a salted one, could be guessed against a list of
 * addresses). Nodes for which `leftOut` says so (private lists) are not described at all, and
 * where other nodes name them as children or parent, they are replaced by "(private)".
 */
export function describeTree(
  nodes: Iterable<TreeNode>,
  leftOut: (node: TreeNode) => boolean,
): Record<string, unknown>[] {
  const kept: TreeNode[] = [];
  const hidden = new Set<string>();
  for (const node of nodes) {
    if (leftOut(node)) hidden.add(node.id);
    else kept.push(node);
  }
  const pages = new Map<string, number>();
  const shown = (id: string) => (hidden.has(id) ? PRIVATE_MARK : id);
  return kept.map((node) => {
    let page: number | undefined;
    if (node.type === 'tab') {
      page = pages.get(node.url) ?? pages.size + 1;
      pages.set(node.url, page);
    }
    const described = describeNode(node, page);
    if (node.parentId !== null) described.parent = shown(node.parentId);
    if (node.children.length > 0) described.children = node.children.map(shown);
    return described;
  });
}

/**
 * Fields of a message from the views that may go into the log: ids, positions, modes
 * and switches, never text. Anything else is left out; lists of entries only as a count.
 */
const SAFE_FIELDS = new Set([
  'type',
  'nodeId',
  'nodeIds',
  'targetId',
  'position',
  'windowId',
  'windowNodeId',
  'tabId',
  'listId',
  'id',
  'rowId',
  'parentId',
  'afterId',
  // Not `groupId`: chosen by the view for a group not made yet, so that whether it is
  // private cannot be told when the message is logged.
  'machineId',
  'index',
  'mode',
  'scope',
  'color',
  'collapsed',
  'locked',
  'favorite',
  'confirmed',
  'reopen',
  'leave',
  'withChildren',
  'skipNext',
  'replace',
  'copy',
  'alone',
  'asWindow',
]);

/** Longer strings are no ids: they stay out, whatever the field says. */
const MAX_ID_LENGTH = 64;

function safeValue(value: unknown): unknown {
  if (typeof value === 'boolean' || typeof value === 'number' || value === null) return value;
  if (typeof value === 'string') return value.length <= MAX_ID_LENGTH ? value : '[…]';
  if (Array.isArray(value)) {
    return value.every((v) => typeof v === 'string' || typeof v === 'number')
      ? value.map(safeValue)
      : value.length;
  }
  return undefined;
}

/** A message from a view as the log keeps it: see `SAFE_FIELDS`. */
export function describeMessage(message: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(message)) {
    if (key === 'messages' && Array.isArray(value)) {
      out.messages = value.map((m) => describeMessage(m as Record<string, unknown>));
    } else if (SAFE_FIELDS.has(key)) {
      const safe = safeValue(value);
      if (safe !== undefined) setOwn(out, key, safe);
    } else if (Array.isArray(value)) {
      setOwn(out, `${key}Count`, value.length);
    }
  }
  return out;
}

/**
 * An error as the log keeps it: its kind (`TypeError`, `TimeoutError`) and, from a storage
 * location or the server, the HTTP status or the reason (`wrong-key`). Never its text: a
 * WebDAV error names the folder the user chose and a status text the server chose, and a
 * browser's refusal can name the address of a tab. The text stays for the notice on screen.
 */
export function errorForLog(error: unknown): string {
  if (!(error instanceof Error)) return 'error';
  const { status, reason } = error as { status?: unknown; reason?: unknown };
  const parts = [errorKind(error)];
  if (typeof status === 'number' && Number.isInteger(status) && status >= 0 && status < 1000) {
    parts.push(String(status));
  }
  if (typeof reason === 'string' && /^[a-z-]{1,32}$/.test(reason)) parts.push(reason);
  return parts.join(' ');
}

/**
 * The kind of an error as the log keeps it: its name (`TypeError`) when that is a plain word,
 * else `Error`; `error` for anything thrown that is no Error. An error's name is set by code,
 * but a name that is not a plain word could carry anything, so it is not kept.
 */
export function errorKind(error: unknown): string {
  if (!(error instanceof Error)) return 'error';
  return /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : 'Error';
}

/**
 * Entries saved by older versions, cleaned when loading: what still carries text is left out,
 * `links` of the old shape (browser windows under node ids as keys, which `scrubPrivate`
 * cannot see) goes, and the tab groups that `apply-groups` named in a private window are
 * replaced as the filter replaces them now.
 */
export function cleanOldEntries(entries: DiagnosticEntry[]): DiagnosticEntry[] {
  return entries.map((entry) => {
    if (!entry.data) return entry;
    if (entry.kind === 'view') return { ...entry, data: describeMessage(entry.data) };
    const data = { ...entry.data };
    if ('links' in data && !Array.isArray(data.links)) delete data.links;
    if (entry.kind === 'apply-groups' && data.window === PRIVATE_MARK && Array.isArray(data.join)) {
      data.join = data.join.map((join: unknown) =>
        join && typeof join === 'object' ? { ...join, group: PRIVATE_MARK } : join,
      );
    }
    return { ...entry, data };
  });
}

/**
 * Takes out of a log entry every id that belongs to something private: a node of a
 * never-stored list, a private browser window, tab or tab group. Ids only, never text, are in
 * the log anyway; these not even as ids. `isPrivate` says it for one value. Values only: an id
 * used as a key is never looked at, so entries hold ids as values.
 */
export function scrubPrivate(
  data: Record<string, unknown> | undefined,
  isPrivate: (value: string | number) => boolean,
): Record<string, unknown> | undefined {
  if (!data) return data;
  // Numbers only where the field names an id: a count of 3 is no tab 3.
  const idField = (key: string) => /(ids?|windows?|tabs?|groups?|nodes?)$/i.test(key);
  const scrub = (value: unknown, key: string): unknown => {
    if (typeof value === 'string' && isPrivate(value)) return PRIVATE_MARK;
    if (typeof value === 'number' && idField(key) && isPrivate(value)) return PRIVATE_MARK;
    if (Array.isArray(value)) return value.map((inner) => scrub(inner, key));
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([name, inner]) => [name, scrub(inner, name)]),
      );
    }
    return value;
  };
  return scrub(data, '') as Record<string, unknown>;
}

/**
 * The question `scrubPrivate` asks: whether a value is the id of a node of a never-stored
 * list (`isHeld`), of a private browser window (`isPrivateWindow`), or of a browser window,
 * tab or tab group whose node is such a node. Without a tree (before the start) only private windows are.
 */
export function privateIdTest(
  tree: () => Pick<Tree, 'get' | 'all'> | undefined,
  isHeld: (id: NodeId) => boolean,
  isPrivateWindow: (windowId: number) => boolean,
): (value: string | number) => boolean {
  return (value) => {
    const nodes = tree();
    if (typeof value === 'string') return nodes?.get(value) !== undefined && isHeld(value);
    if (isPrivateWindow(value)) return true;
    // The browser counts windows, tabs and groups each on its own, so one number can be a
    // public tab and a private group at once: private if any of them is (never the first
    // match only). A public id of the same number is taken out too; that costs a bug report
    // less than a private id kept costs.
    for (const node of nodes?.all() ?? []) {
      const same =
        (node.type === 'tab' && node.chromeTabId === value) ||
        (node.type === 'window' && node.chromeWindowId === value) ||
        (node.type === 'group' && node.chromeGroupId === value);
      if (same && isHeld(node.id)) return true;
    }
    return false;
  };
}
