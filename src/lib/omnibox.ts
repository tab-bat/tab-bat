/**
 * The search from the address bar: "tb", a space, then the words. The suggestions
 * come from the tree's own search; picking one opens it or brings it to the front, Enter
 * without picking shows the hits in the tree.
 *
 * Private windows and private lists never show up here (CLAUDE.md: private data stays
 * private): the browser may keep what was typed and picked in the address bar.
 */
import { filterTree } from './tree/filter';
import { windowLabel } from './tree/labels';
import { listOf } from './tree/lists';
import { isOpen, type ListId, type NodeId, type TreeNode, type WindowNode } from './tree/types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

export const OMNIBOX_LIMIT = 8;

export interface OmniboxHit {
  nodeId: NodeId;
  kind: 'tab' | 'window';
  title: string;
  url?: string;
  open: boolean;
}

/**
 * Tabs and windows that match the query, best first, then in tree order; only from lists
 * `include` lets through, never from the archive.
 */
export function omniboxHits(
  nodes: Nodes,
  query: string,
  include: (listId: ListId) => boolean,
  limit = OMNIBOX_LIMIT,
): OmniboxHit[] {
  const result = filterTree(nodes, query, { smart: true });
  if (!result) return [];
  const order = [...result.hits];
  const rank = (id: NodeId) => result.scores?.get(id) ?? 0;
  const hits: OmniboxHit[] = [];
  for (const id of order
    .map((nodeId, index) => ({ nodeId, index }))
    .sort((a, b) => rank(b.nodeId) - rank(a.nodeId) || a.index - b.index)
    .map((entry) => entry.nodeId)) {
    const node = nodes.get(id);
    if (node?.type !== 'tab' && node?.type !== 'window') continue;
    if (!include(listOf(nodes, id)) || inArchive(nodes, id)) continue;
    hits.push(
      node.type === 'tab'
        ? {
            nodeId: id,
            kind: 'tab',
            title: node.title || node.url,
            url: node.url,
            open: isOpen(node),
          }
        : { nodeId: id, kind: 'window', title: windowLabel(nodes, node), open: isOpen(node) },
    );
    if (hits.length >= limit) break;
  }
  return hits;
}

function inArchive(nodes: Nodes, id: NodeId): boolean {
  for (let node = nodes.get(id); node;) {
    if (node.type === 'window') return (node as WindowNode).archivedAt !== undefined;
    node = node.parentId === null ? undefined : nodes.get(node.parentId);
  }
  return false;
}

/**
 * Text for Chrome's suggestion markup, which is XML. Characters XML does not allow at all
 * (control characters, also as references, and lone surrogates) would make Chrome refuse
 * the whole list of suggestions: a title can carry them, so they become spaces.
 */
export function escapeXml(text: string): string {
  return (
    text
      // Control characters are what this is about.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ' ')
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, ' ')
      .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
  );
}

/**
 * What the browser shows for a hit. `content` is what goes into the address bar and comes
 * back when it is picked: it carries the node's id, so that duplicates stay apart.
 * Chrome reads `description` as XML with `<url>` and `<dim>`; Firefox as plain text.
 */
export function omniboxSuggestion(
  hit: OmniboxHit,
  { markup, labels }: { markup: boolean; labels: { open: string; saved: string; window: string } },
): { content: string; description: string } {
  const state = hit.open ? labels.open : labels.saved;
  const what = hit.kind === 'window' ? `${labels.window}, ${state}` : state;
  const content = `${hit.title} ${OMNIBOX_MARK}${hit.nodeId}`;
  if (!markup)
    return { content, description: `${hit.title} – ${what}${hit.url ? ` – ${hit.url}` : ''}` };
  const url = hit.url ? ` <url>${escapeXml(hit.url)}</url>` : '';
  return { content, description: `${escapeXml(hit.title)} <dim>(${escapeXml(what)})</dim>${url}` };
}

/** Marks the node id at the end of a suggestion's content. */
const OMNIBOX_MARK = '#tb:';

/** The node a picked suggestion stands for, or undefined for plain text (Enter, no pick). */
export function pickedNode(text: string): NodeId | undefined {
  const at = text.lastIndexOf(OMNIBOX_MARK);
  if (at < 0) return undefined;
  const id = text.slice(at + OMNIBOX_MARK.length).trim();
  return id.length > 0 && !/\s/.test(id) ? id : undefined;
}

/** A request to the tree window to search for something (from the address bar). */
export interface SearchRequest {
  query: string;
  at: number;
}

/**
 * In memory only (`storage.session`): the text may have been typed in a private window, and
 * it waits there until the tree view takes it, or for ever if it never does.
 */
export const searchRequestSetting = storage.defineItem<SearchRequest | null>(
  'session:searchRequest',
  { fallback: null },
);

/** Where older versions kept the request, on disk: cleared on start. */
export const OLD_SEARCH_REQUEST_KEY = 'searchRequest';

/** Whether a request is fresh enough to act on. */
export function freshSearch(request: SearchRequest | null, now: number): request is SearchRequest {
  return request !== null && request.query.trim() !== '' && now - request.at < 30_000;
}
