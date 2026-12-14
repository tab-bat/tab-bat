/**
 * The tree view's search, apart from the client that composes it: what is typed, the query
 * that follows it, the filter, the matches in order and the page texts it searches; the rules
 * are pure functions next to it.
 */
import type { RemoteTree } from '@/lib/background/sync-engine';
import { loadPageTexts } from '@/lib/page-text';
import { searchModeSetting, searchWordsSetting, type SearchMode } from '@/lib/settings';
import { filterTree, lowerPageTexts, type FilterResult } from '@/lib/tree/filter';
import { remoteHits, searchWords } from '@/lib/tree/remote-search';
import type { StateFilter } from '@/lib/tree/state-filter';
import type { NodeId, TreeNode } from '@/lib/tree/types';

/** How long the search waits after the last key before filtering. */
const SEARCH_DELAY_MS = 150;
const SEARCH_DELAY_SHORT_MS = 400;

/** How long the search waits after typing: a single letter matches almost everything. */
export function searchDelay(text: string): number {
  return text.trim().length === 1 ? SEARCH_DELAY_SHORT_MS : SEARCH_DELAY_MS;
}

/**
 * The matches in list order; searching in one's own words, the best match first (the list's
 * order among equals).
 */
export function hitsInOrder(order: readonly NodeId[], filter: FilterResult | undefined): NodeId[] {
  if (!filter) return [];
  const hits = order.filter((id) => filter.hits.has(id));
  const scores = filter.scores;
  if (!scores) return hits;
  return hits
    .map((id, index) => ({ id, index, score: scores.get(id) ?? 1 }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ id }) => id);
}

/**
 * The next or previous match from `from` (the last match gone to, or the current row),
 * going round at the ends. From a row that is no match: the next match below it, or the one
 * above. Undefined without matches.
 */
export function nextHit(
  hits: readonly NodeId[],
  order: readonly NodeId[],
  from: NodeId | undefined,
  direction: 1 | -1,
): NodeId | undefined {
  if (hits.length === 0) return undefined;
  let index = from === undefined ? -1 : hits.indexOf(from);
  if (index === -1 && from !== undefined) {
    const at = order.indexOf(from);
    const after = hits.findIndex((id) => order.indexOf(id) > at);
    index =
      direction > 0 ? (after === -1 ? hits.length : after) - 1 : after === -1 ? hits.length : after;
  }
  return hits[(index + direction + hits.length) % hits.length];
}

/**
 * Whether folding and unfolding an entry shows now: always without a filter; under a state
 * filter alone for the entries it shows folded as they are, not for those it opened to lead
 * to a match (`FilterResult.opened`); in a filtering search never, as it opens all it shows.
 * A section does not fold under a filter that shows only what it leaves: its windows show
 * where the filter leaves them. A search in the whole list (`inContext`) holds open only what
 * leads to a match: everything else folds as without a search, sections too.
 */
export function foldsNow(
  filter: FilterResult | undefined,
  node: TreeNode,
  inContext = false,
): boolean {
  if (!filter) return true;
  if (inContext) return node.type === 'separator' || !filter.visible.has(node.id);
  if (node.type === 'separator') return false;
  return filter.opened !== undefined && !filter.opened.has(node.id);
}

/** What the search reads of the view. */
export interface SearchView {
  readonly nodes: ReadonlyMap<NodeId, TreeNode>;
  /** The rows from top to bottom. */
  readonly order: readonly NodeId[];
  /** The other computers' trees, searched after the own one. */
  readonly remotes: readonly RemoteTree[];
}

export class TreeSearch {
  /** The search query, and the nodes it leaves visible (undefined while not searching). */
  query = $state('');
  /** Search in one's own words and in page texts, as switched on. */
  words = $state(searchWordsSetting.fallback);
  pageText = $state(false);
  /** The page texts by address in lower case, loaded when a search starts (stage 3). */
  private pageTexts = $state<ReadonlyMap<string, string> | undefined>();
  /**
   * The state filter next to the search (only open, saved or favorite entries). Like the
   * query, it is not remembered: a reload shows everything again.
   */
  state = $state<StateFilter>('all');
  readonly filter = $derived.by(() =>
    filterTree(this.view.nodes, this.query, {
      smart: this.words,
      pageText: this.pageText ? this.pageTexts : undefined,
      state: this.state,
    }),
  );
  /** How the search shows its matches (see the setting). */
  mode = $state<SearchMode>(searchModeSetting.fallback);
  /**
   * Whether a search is on and shows its matches in the whole list. A state filter always
   * shows only what it leaves: it is there to make the list shorter.
   */
  readonly inContext = $derived(
    this.filter !== undefined && this.mode === 'context' && this.state === 'all',
  );
  /** The match Next and Previous went to last. */
  currentHit = $state<NodeId | undefined>();
  /**
   * What the search field shows. The search itself (`query`) follows shortly after typing
   * stops, so that a large tree is not filtered and drawn again for every letter.
   */
  text = $state('');
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The matches in list order, for Next and Previous. */
  readonly hitOrder = $derived.by(() => hitsInOrder(this.view.order, this.filter));
  /**
   * Matches in read-only lists and other computers, after the own ones; none under a state
   * filter, which hides those trees (it shows only what it leaves).
   */
  readonly remoteHitOrder = $derived.by(() =>
    this.state === 'all'
      ? remoteHits(this.view.remotes, searchWords(this.query)).map((hit) => hit.key)
      : [],
  );
  /** All matches, as Next and Previous go through them. */
  readonly allHits = $derived([...this.hitOrder, ...this.remoteHitOrder]);

  constructor(private readonly view: SearchView) {}

  /**
   * Shows the text in the field and runs `apply` with it: at once with `now`, else once
   * typing pauses (see `searchDelay`).
   */
  type(text: string, now: boolean, apply: (text: string) => void): void {
    this.text = text;
    clearTimeout(this.timer);
    if (now) apply(text);
    else this.timer = setTimeout(() => apply(text), searchDelay(text));
  }

  /** The view closes: a search still waiting for the typing to pause runs no more. */
  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Takes the query; the page texts are loaded when a search starts. */
  setQuery(text: string): void {
    this.query = text;
    this.currentHit = undefined;
    this.prepare(text);
  }

  /** The page texts for a search: loaded when one starts, dropped when it ends. */
  prepare(text: string): void {
    if (!text.trim()) {
      this.pageTexts = undefined;
      return;
    }
    if (this.pageText && !this.pageTexts) {
      void loadPageTexts()
        .then((texts) => (this.pageTexts = lowerPageTexts(texts)))
        // ignore: not readable: the search goes by title and address only.
        .catch(() => undefined);
    }
  }

  /** Searching in words or page texts was switched: the page texts are read anew. */
  setOption(option: 'words' | 'pageText', on: boolean): void {
    this[option] = on;
    this.pageTexts = undefined;
    this.prepare(this.query);
  }

  /** Switches between a filtering search and one in the whole list, and remembers it. */
  setMode(mode: SearchMode): void {
    this.mode = mode;
    void searchModeSetting.setValue(mode);
    this.currentHit = undefined;
  }

  /** Whether the search hides an entry (only when it filters). */
  hides(id: NodeId): boolean {
    return this.filter !== undefined && !this.inContext && !this.filter.visible.has(id);
  }

  /**
   * Whether an entry shows its children now: expanded, or opened by the search; a state
   * filter alone opens only what hides a match (`FilterResult.opened`).
   */
  expandedNow(node: TreeNode): boolean {
    if (!node.collapsed) return true;
    if (!this.filter) return false;
    if (this.inContext) return this.filter.visible.has(node.id);
    return this.filter.opened?.has(node.id) ?? true;
  }

  /** Whether folding and unfolding an entry shows now (see `foldsNow`). */
  folds(node: TreeNode): boolean {
    return foldsNow(this.filter, node, this.inContext);
  }
}
