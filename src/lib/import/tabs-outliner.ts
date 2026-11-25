import { t } from '../i18n';
import { MAX_BACKUP_NODES, MAX_DEPTH } from '../limits';
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupData } from '../backup';
import type { WindowBounds } from '../screen';
import {
  ROOT_ID,
  type NodeId,
  type NoteNode,
  type RootNode,
  type SeparatorNode,
  type TabNode,
  type TreeNode,
  type WindowNode,
} from '../tree/types';

/** Entry code of a tree node in a Tabs Outliner export. */
const TO_NODE_ENTRY = 2001;
/** Entry code of the session header that starts a Tabs Outliner export. */
const TO_SESSION_ENTRY = 2000;

export interface TabsOutlinerImport {
  backup: BackupData;
  /** Nodes Tab-Bat does not know. */
  skipped: number;
}

interface ToNode {
  type?: string;
  /** On a window its name, on a tab its inline note. */
  marks?: { customTitle?: string };
  data?: {
    url?: string;
    title?: string;
    note?: string;
    favIconUrl?: string;
    pinned?: boolean;
    active?: boolean;
    lastAccessed?: number;
    closeDate?: number;
    /** Window position as "left_top_width_height". */
    rect?: string;
  };
  colapsed?: boolean;
}

/** Whether a parsed JSON value looks like a Tabs Outliner export. */
export function isTabsOutlinerExport(data: unknown): boolean {
  return (
    Array.isArray(data) &&
    typeof data[0] === 'object' &&
    data[0] !== null &&
    (data[0] as { type?: unknown }).type === TO_SESSION_ENTRY
  );
}

/**
 * Converts a Tabs Outliner export into Tab-Bat's backup format.
 *
 * The export lists `[2001, node, path]` entries, where `path` gives the node's position
 * (`[82, 8, 0]` is the first child of the ninth child of root entry 82). Windows keep their
 * custom title as name, tabs keep their nesting, notes and separators come along. Groups
 * become sections: a separator with the group's title, followed by the group's windows;
 * entries outside any group come first, as in Tab-Bat. Windows that were open in Tabs Outliner
 * get a placeholder browser id, so that the import dialog can say so; importing turns
 * every node into a saved one anyway.
 */
export function convertTabsOutliner(data: unknown[], now = Date.now()): TabsOutlinerImport {
  const entries = data.filter((entry): entry is [number, ToNode, number[]] => isNodeEntry(entry));
  // More than a backup may hold: no export Tabs Outliner wrote (and it would freeze the page).
  if (entries.length > MAX_BACKUP_NODES) throw new Error(t.background.damaged);
  entries.sort(([, , a], [, , b]) => comparePaths(a, b));

  const root: RootNode = { id: ROOT_ID, type: 'root', parentId: null, children: [] };
  const nodes = new Map<NodeId, TreeNode>([[ROOT_ID, root]]);
  /** Tab-Bat node for each Tabs Outliner path, so that children find their parent. */
  const byPath = new Map<string, NodeId>();
  let looseTabsWindow: WindowNode | undefined;
  let skipped = 0;
  /** The separator that stands for each group, by the group's path. */
  const groups = new Map<string, NodeId>();
  /** Top-level entries inside groups, in order; they go after the others. */
  const grouped: NodeId[] = [];
  /** The paths of entries that are a group or below one. */
  const underGroup = new Set<string>();
  /** Whether the entry at this path is below a group: as the nearest entry above it is. */
  const belowGroup = (parentPath: number[]): boolean => {
    // Usually the parent; for a gap in the file the nearest entry further up (at most
    // `MAX_DEPTH` steps, as paths are cut to that).
    for (let length = parentPath.length; length > 0; length--) {
      const key = parentPath.slice(0, length).join('.');
      if (byPath.has(key)) return underGroup.has(key);
    }
    return false;
  };
  let inGroup = false;
  let deep = 0;

  const append = (node: TreeNode, parentId: NodeId) => {
    nodes.set(node.id, node);
    if (parentId === ROOT_ID && inGroup) grouped.push(node.id);
    else nodes.get(parentId)!.children.push(node.id);
  };
  const inWindow = (id: NodeId): boolean => {
    for (let node = nodes.get(id); node;) {
      if (node.type === 'window') return true;
      node = node.parentId === null ? undefined : nodes.get(node.parentId);
    }
    return false;
  };

  for (const [, toNode, path] of entries) {
    const key = path.join('.');
    // Deeper than `MAX_DEPTH`: below the entry at that depth (lifted, not left out), so that
    // walking the tree stays short.
    const parentPath = path.slice(0, Math.min(path.length - 1, MAX_DEPTH));
    const parentId = byPath.get(parentPath.join('.')) ?? ROOT_ID;
    inGroup = belowGroup(parentPath);
    if (inGroup) underGroup.add(key);
    // A short id; the path of a very deep entry would make one longer than ids may be.
    const id = key.length <= 1024 ? `to-${key}` : `to-deep-${++deep}`;

    // Windows by their kind; a kind TO had that is not known here, but looks like a window
    // (`…win`, or a window's rectangle), counts as a saved one.
    const kind = typeof toNode.type === 'string' ? toNode.type : undefined;
    const looksLikeWindow =
      kind !== undefined &&
      !KNOWN_KINDS.has(kind) &&
      (kind.endsWith('win') || toNode.data?.rect !== undefined);
    if (kind === 'win' || kind === 'savedwin' || looksLikeWindow) {
      const window: WindowNode = {
        id,
        type: 'window',
        parentId: ROOT_ID,
        children: [],
        chromeWindowId: toNode.type === 'win' ? 0 : null,
        name: text(toNode.marks?.customTitle),
        createdAt: typeof toNode.data?.closeDate === 'number' ? toNode.data.closeDate : now,
        collapsed: toNode.colapsed || undefined,
        bounds: parseRect(toNode.data?.rect),
      };
      append(window, ROOT_ID);
      byPath.set(key, id);
      continue;
    }

    // Anything with an address is a tab, whatever its kind is called (`waitingtab`,
    // `savedtab` …); no address goes lost.
    if (
      typeof toNode.data?.url === 'string' &&
      kind !== 'textnote' &&
      kind !== 'separatorline' &&
      kind !== 'group'
    ) {
      let tabParentId = parentId;
      if (!inWindow(parentId)) {
        // Tabs outside any window are collected in one extra window.
        if (!looseTabsWindow) {
          looseTabsWindow = {
            id: 'to-loose-tabs',
            type: 'window',
            parentId: ROOT_ID,
            children: [],
            chromeWindowId: null,
            name: t.background.tabsWithoutWindow,
            createdAt: now,
          };
          append(looseTabsWindow, ROOT_ID);
        }
        tabParentId = looseTabsWindow.id;
      }
      const tab: TabNode = {
        id,
        type: 'tab',
        parentId: tabParentId,
        children: [],
        chromeTabId: toNode.type === 'tab' ? 0 : null,
        url: toNode.data.url,
        title: text(toNode.data.title) ?? toNode.data.url,
        favIconUrl: text(toNode.data.favIconUrl),
        pinned: toNode.data.pinned ?? false,
        active: toNode.data.active === true,
        lastAccessed: toNode.data.lastAccessed ? Math.round(toNode.data.lastAccessed) : undefined,
        collapsed: toNode.colapsed || undefined,
        note: text(toNode.marks?.customTitle),
      };
      append(tab, tabParentId);
      byPath.set(key, id);
      continue;
    }

    if (toNode.type === 'textnote') {
      const note: NoteNode = {
        id,
        type: 'note',
        parentId,
        children: [],
        text: text(toNode.data?.note) ?? '',
        collapsed: toNode.colapsed || undefined,
      };
      append(note, parentId);
      byPath.set(key, id);
      continue;
    }

    if (toNode.type === 'separatorline') {
      const separator: SeparatorNode = { id, type: 'separator', parentId, children: [] };
      append(separator, parentId);
      // A separator holds nothing; anything below it attaches to its parent.
      byPath.set(key, parentId);
      continue;
    }

    if (toNode.type === 'group') {
      const separator: SeparatorNode = {
        id,
        type: 'separator',
        parentId: ROOT_ID,
        children: [],
        text: text(toNode.marks?.customTitle) ?? t.background.group,
        collapsed: toNode.colapsed || undefined,
      };
      nodes.set(id, separator);
      grouped.push(id);
      groups.set(key, id);
      underGroup.add(key);
      byPath.set(key, ROOT_ID);
      continue;
    }

    // Anything else without an address. Its children attach to the nearest node above that
    // was imported.
    skipped++;
    byPath.set(key, parentId);
  }

  // A loop, not a spread: a spread of very many arguments overflows the stack.
  for (const id of grouped) root.children.push(id);
  return {
    backup: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: now,
      nodes: [...nodes.values()],
    },
    skipped,
  };
}

/** Reads a window position as Tabs Outliner writes it: "left_top_width_height". */
function parseRect(rect: string | undefined): WindowBounds | undefined {
  const parts = rect?.split('_').map(Number);
  if (!parts || parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return undefined;
  const [left, top, width, height] = parts as [number, number, number, number];
  if (width <= 0 || height <= 0) return undefined;
  return { left, top, width, height };
}

function isNodeEntry(entry: unknown): boolean {
  return (
    Array.isArray(entry) &&
    entry[0] === TO_NODE_ENTRY &&
    typeof entry[1] === 'object' &&
    entry[1] !== null &&
    Array.isArray(entry[2]) &&
    entry[2].length > 0 &&
    entry[2].every((n: unknown) => Number.isSafeInteger(n))
  );
}

function comparePaths(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  return a.length - b.length;
}

/** The kinds of TO nodes read above by their name. */
const KNOWN_KINDS = new Set(['win', 'savedwin', 'tab', 'textnote', 'separatorline', 'group']);

/** A text from the file, if it is one and not empty. */
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}
