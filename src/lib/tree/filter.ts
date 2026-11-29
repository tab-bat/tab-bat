import { sectionMembers, sectionOf } from './sections';
import { matcher } from './smart-search';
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
 * Filters the tree by a search query. Every word of the query has to appear, ignoring
 * case, in a tab's title or address or a note's text, or in the name of the window they
 * are in. A window whose name holds all words is shown with everything in it, and so are a
 * tab group and a section whose names hold them. Matches are shown with their section. Returns undefined
 * for an empty query.
 */
export function filterTree(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  query: string,
  { smart = false, pageText }: SearchOptions = {},
): FilterResult | undefined {
  const match = matcher(query, { smart });
  if (match.terms.length === 0) return undefined;
  const ranked = smart;
  const scores = new Map<NodeId, number>();
  const matches = (text: string) => match.score([text]) > 0;

  const visible = new Set<NodeId>();
  const hits = new Set<NodeId>();
  let tabCount = 0;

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
    const visit = (childId: NodeId) => {
      const child = nodes.get(childId);
      if (!child) return;
      visible.add(childId);
      if (child.type === 'tab' || child.type === 'note') tabCount++;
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
        tabCount++;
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
        tabCount++;
      }
      search(id, '');
    } else if (node?.type === 'separator' && node.text && matches(node.text)) {
      show(id);
      hits.add(id);
      for (const memberId of sectionMembers(nodes, id)) {
        const member = nodes.get(memberId);
        if (member?.type === 'note') tabCount++;
        showAll(memberId);
      }
    }
  }

  // Matches come with the section they are in.
  for (const id of nodes.get(ROOT_ID)?.children ?? []) {
    if (!visible.has(id)) continue;
    const section = sectionOf(nodes, id);
    if (section) visible.add(section.id);
  }
  return { visible, tabCount, hits, ...(ranked ? { scores } : {}) };
}
