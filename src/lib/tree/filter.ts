import { sectionMembers, sectionOf } from './sections';
import { matcher } from './smart-search';
import { filterByState, type Filtered, type StateFilter } from './state-filter';
import { ROOT_ID, type NodeId, type TreeNode } from './types';

export interface FilterResult {
  /** Nodes to show: the matches, their parents, and everything in a matching window. */
  visible: Set<NodeId>;
  /** How many tabs and notes match, counting everything in a matching window or section. */
  tabCount: number;
  /**
   * The entries that match themselves: tabs and notes, and windows, groups and section
   * headings by their name (not what they show because of it).
   */
  hits: Set<NodeId>;
  /**
   * How well each hit matches, when the search ranks: searching in one's own
   * words. Higher first; without it, hits are in list order.
   */
  scores?: Map<NodeId, number>;
  /**
   * With only a state filter: the entries opened to show a match below them; every other
   * entry stays folded as it is. Without it (a search), everything shown is opened.
   */
  opened?: Set<NodeId>;
}

/** The search in one's own words; all optional. */
export interface SearchOptions {
  /** Stage 1: filler words drop out, typos count, ranked by coverage. */
  smart?: boolean;
  /**
   * Stage 3: the text of pages, by address, as far as it was read; in lower case
   * (`lowerPageTexts`), as lowering thousands of page texts again on every key took long.
   */
  pageText?: ReadonlyMap<string, string>;
  /** Only entries in this state (`state-filter.ts`); 'all' by default. */
  state?: StateFilter;
}

/** Page texts as the search takes them: in lower case. */
export function lowerPageTexts(texts: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...texts].map(([url, text]) => [url, text.toLocaleLowerCase()]));
}

/**
 * The searchable text of a tab or note in lower case, made once per node: nodes are never
 * changed in place (a changed node is a new object), so the next key finds it ready.
 */
const lowered = new WeakMap<TreeNode, string>();
function ownText(node: TreeNode & { type: 'tab' | 'note' }): string {
  let text = lowered.get(node);
  if (text === undefined) {
    const texts = node.type === 'tab' ? [node.title, node.url, node.note ?? ''] : [node.text];
    text = texts.join(' ').toLocaleLowerCase();
    lowered.set(node, text);
  }
  return text;
}

/**
 * Filters the tree by a search query and a state. Each alone works as described at
 * `searchTree` and `filterByState`; together, an entry shows where both show it, so a
 * search finds only what is in the state. Matches are shown with their section. Undefined
 * while neither is set.
 */
export function filterTree(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  query: string,
  { state = 'all', ...options }: SearchOptions = {},
): FilterResult | undefined {
  const byText = searchTree(nodes, query, options);
  const byState = filterByState(nodes, state);
  if (!byText && !byState) return undefined;
  let found: Filtered & { scores?: Map<NodeId, number> };
  if (!byText) found = byState!;
  else if (!byState) found = byText;
  else {
    // Shown where both show an entry for itself; a parent shown by one only to lead to a
    // match is no match of the other (an open tab above a saved one, with "Only saved").
    const both = (a: Set<NodeId>, b: Set<NodeId>) => new Set([...a].filter((id) => b.has(id)));
    const own = both(byText.own, byState.own);
    const hits = new Set([...both(byText.hits, byState.own), ...both(byState.hits, byText.own)]);
    const visible = new Set<NodeId>();
    for (const id of own) {
      for (let node = nodes.get(id); node && node.type !== 'root' && !visible.has(node.id);) {
        visible.add(node.id);
        node = node.parentId === null ? undefined : nodes.get(node.parentId);
      }
    }
    found = {
      visible,
      hits,
      counted: both(byText.counted, byState.counted),
      own,
      opened: visible,
      ...(byText.scores
        ? { scores: new Map([...byText.scores].filter(([id]) => hits.has(id))) }
        : {}),
    };
  }
  const { visible } = found;
  // Matches come with the section they are in; added only now, so that a heading shown by
  // the search for one window and by the state for another does not stay without either.
  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    if (!visible.has(id) || nodes.get(id)?.type === 'separator') continue;
    const section = sectionOf(nodes, id);
    if (section) visible.add(section.id);
  }
  return {
    visible,
    tabCount: found.counted.size,
    hits: found.hits,
    ...(found.scores ? { scores: found.scores } : {}),
    ...(byState && !byText ? { opened: found.opened } : {}),
  };
}

/**
 * Searches the tree for a query. Every word of the query has to appear, ignoring
 * case, in a tab's title or address or a note's text, or in the name of the window they
 * are in. A window whose name holds all words is shown with everything in it, and so are a
 * tab group and a section whose names hold them. Everything shown is opened. Undefined for
 * an empty query.
 */
function searchTree(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  query: string,
  { smart = false, pageText }: Omit<SearchOptions, 'state'>,
): (Filtered & { scores?: Map<NodeId, number> }) | undefined {
  const match = matcher(query, { smart });
  if (match.terms.length === 0) return undefined;
  const ranked = smart;
  const scores = new Map<NodeId, number>();
  const matches = (text: string) => match.score([text]) > 0;

  const visible = new Set<NodeId>();
  const hits = new Set<NodeId>();
  /** The tabs and notes that count as found; a set, as a section can show a window again. */
  const counted = new Set<NodeId>();
  /** The hits and everything shown whole with one (see `Filtered.own`). */
  const own = new Set<NodeId>();

  /** Marks a node and its parents as visible. */
  const show = (id: NodeId) => {
    for (let node = nodes.get(id); node && node.type !== 'root' && !visible.has(node.id);) {
      visible.add(node.id);
      node = node.parentId === null ? undefined : nodes.get(node.parentId);
    }
  };

  /** Shows a node with everything below it. */
  const showAll = (id: NodeId) => {
    show(id);
    own.add(id);
    const visit = (childId: NodeId) => {
      const child = nodes.get(childId);
      if (!child) return;
      visible.add(childId);
      own.add(childId);
      if (child.type === 'tab' || child.type === 'note') counted.add(childId);
      child.children.forEach(visit);
    };
    nodes.get(id)?.children.forEach(visit);
  };

  /** Searches the entries below a node; `context` is the window name in lower case. */
  const search = (id: NodeId, context: string) => {
    for (const childId of nodes.get(id)?.children ?? []) {
      const child = nodes.get(childId);
      if (!child) continue;
      if (child.type === 'group' && child.title && matches(child.title)) {
        // A group whose name matches shows with everything in it.
        showAll(childId);
        hits.add(childId);
        continue;
      }
      const score =
        child.type === 'tab' || child.type === 'note'
          ? match.scoreLower(
              `${ownText(child)} ${context}`,
              child.type === 'tab' ? pageText?.get(child.url) : undefined,
            )
          : 0;
      if (score > 0) {
        show(childId);
        hits.add(childId);
        if (ranked) scores.set(childId, score);
        counted.add(childId);
      }
      search(childId, context);
    }
  };

  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    const node = nodes.get(id);
    if (node?.type === 'window') {
      if (node.name && matches(node.name)) {
        showAll(id);
        hits.add(id);
      } else search(id, (node.name ?? '').toLocaleLowerCase());
    } else if (node?.type === 'note') {
      if (matches(node.text)) {
        show(id);
        hits.add(id);
        counted.add(id);
      }
      search(id, '');
    } else if (node?.type === 'separator' && node.text && matches(node.text)) {
      show(id);
      hits.add(id);
      for (const memberId of sectionMembers(nodes, id)) {
        const member = nodes.get(memberId);
        if (member?.type === 'note') counted.add(memberId);
        showAll(memberId);
      }
    }
  }

  // Everything a search shows is opened: `opened` is the whole of `visible`.
  for (const id of hits) own.add(id);
  return { visible, hits, counted, own, opened: visible, ...(ranked ? { scores } : {}) };
}
