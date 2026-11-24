import type { TreeNode } from './tree/types';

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

/**
 * The latest events and actions of the background script, for bug reports about things that
 * are hard to reproduce. Holds ids and hashes, never titles or addresses.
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
 * A short hash of an address. Equal addresses get equal hashes, so a log shows that two
 * tabs had the same page, without saying which page (FNV-1a, 32 bits).
 */
export function urlHash(url: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) {
    hash ^= url.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** A node as the log shows it: structure and browser ids, no titles or addresses. */
export function describeNode(node: TreeNode): Record<string, unknown> {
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
        ...(node.state ? { state: node.state } : {}),
        ...(node.bounds ? { bounds: node.bounds } : {}),
        ...(node.maximizedBounds ? { maximizedBounds: node.maximizedBounds } : {}),
        ...(node.archivedAt !== undefined ? { archivedAt: node.archivedAt } : {}),
        ...(node.closingSince !== undefined ? { closingSince: node.closingSince } : {}),
      };
    case 'tab':
      return { ...base, chromeTabId: node.chromeTabId, url: urlHash(node.url) };
    case 'group':
      return { ...base, chromeGroupId: node.chromeGroupId, color: node.color };
    case 'separator':
      return { ...base, ...(node.color ? { color: node.color } : {}) };
    default:
      return base;
  }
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
  'groupId',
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
      if (safe !== undefined) out[key] = safe;
    } else if (Array.isArray(value)) {
      out[`${key}Count`] = value.length;
    }
  }
  return out;
}

/** Entries saved by older versions that still carry text: left out when loading. */
export function cleanOldEntries(entries: DiagnosticEntry[]): DiagnosticEntry[] {
  return entries.map((entry) =>
    entry.kind === 'view' && entry.data ? { ...entry, data: describeMessage(entry.data) } : entry,
  );
}

/**
 * Takes out of a log entry every id that belongs to something private: a node of a
 * never-stored list, a private browser window or tab. Ids only, never text, are in the log
 * anyway; these not even as ids. `isPrivate` says it for one value.
 */
export function scrubPrivate(
  data: Record<string, unknown> | undefined,
  isPrivate: (value: string | number) => boolean,
): Record<string, unknown> | undefined {
  if (!data) return data;
  // Numbers only where the field names an id: a count of 3 is no tab 3.
  const idField = (key: string) => /(id|ids|window|windows|tab|group|node)$/i.test(key);
  const scrub = (value: unknown, key: string): unknown => {
    if (typeof value === 'string' && isPrivate(value)) return '(private)';
    if (typeof value === 'number' && idField(key) && isPrivate(value)) return '(private)';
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
