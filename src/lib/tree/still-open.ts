/**
 * Windows Tab-Bat asked the browser to close and that may stay open all the same: a page can
 * ask before it is left ("Leave site?"), and the user can stay. Neither browser says so. Chrome
 * reports the window as closed at once, Firefox gives no answer at all; only a look a moment
 * later shows it. What the tree does then is in `TreeSync` (`syncWindow`, `windowRemoved`);
 * here is what it notes, and what it compares.
 */
import type { ListId, NodeId, TabNode, TreeNode } from './types';

/**
 * How long a window that is closing is left alone: until then a late event of it brings nothing
 * back. Still open after that, it is in the tree again, whether the question is answered or not.
 */
export const CLOSE_LOOK_MS = 3000;

/**
 * How long after it was asked to close a window or tab still closes as the user wanted it then
 * (kept, in the archive, deleted), if its question is answered with "Leave" only then.
 */
export const CLOSE_ANSWER_MS = 60_000;

/** What the window was to become: kept as saved, in the archive, or gone. */
export type CloseWish = 'keep' | 'archive' | 'delete';

/** A browser window Tab-Bat asked to close, with its entries before and right after. */
export interface AskedToClose {
  nodeId: NodeId;
  at: number;
  wish: CloseWish;
  listId: ListId;
  /** Whether its list was kept private (`ListPrivacy.keptPrivate`). */
  keptPrivate: boolean;
  /** The window and what was in it, and the top level. */
  before: ReadonlyMap<NodeId, TreeNode>;
  top: readonly NodeId[];
  /** The same right after; without an entry that went. */
  after: ReadonlyMap<NodeId, TreeNode>;
  topAfter: readonly NodeId[];
}

/** A window that stayed open: what it was to become, and what it held when it came back. */
export interface StayedOpen {
  nodeId: NodeId;
  at: number;
  wish: CloseWish;
  /** Its open tabs with their addresses (`openShape`). */
  shape: string;
  /** Everything in it that the user can change (`contentOf`). */
  content: string;
  nodeIds: ReadonlySet<NodeId>;
}

/** A tab closed and kept: which entry it was, with the address it had. */
export interface AskedTab {
  nodeId: NodeId;
  at: number;
  url: string;
}

/** The open tabs of a window with their addresses, to see whether they changed. */
export function openShape(nodes: Iterable<TreeNode>): string {
  const open = [...nodes].filter((n): n is TabNode => n.type === 'tab' && n.chromeTabId !== null);
  return JSON.stringify(open.map((n) => [n.chromeTabId, n.url]).sort());
}

/** What the browser changes by itself while nobody touches a window. */
const BY_ITSELF = new Set([
  'title',
  'favIconUrl',
  'active',
  'lastAccessed',
  'lastFocusedAt',
  'audible',
  'discarded',
  'state',
  'bounds',
  'maximizedBounds',
]);

/** What the entries of a window hold, without what the browser changes by itself. */
export function contentOf(nodes: Iterable<TreeNode>): string {
  return JSON.stringify(
    [...nodes].map((node) =>
      Object.entries(node)
        .filter(([key, value]) => value !== undefined && !BY_ITSELF.has(key))
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    ),
  );
}
