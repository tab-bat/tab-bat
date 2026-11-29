/**
 * The search in read-only trees: read-only lists and other computers. Their matches
 * come after the own ones; Next and Previous go through them as well.
 *
 * Everything here is pure.
 */
import { ROOT_ID, type NodeId, type TabNode, type TreeNode } from './types';

/** The words of a search, in lower case. */
export function searchWords(text: string): string[] {
  return text.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** Whether every word is in one of the texts. */
export function textMatches(words: readonly string[], ...texts: (string | undefined)[]): boolean {
  const text = texts.filter(Boolean).join(' ').toLowerCase();
  return words.every((word) => text.includes(word));
}

export const tabMatches = (words: readonly string[], tab: TabNode) =>
  textMatches(words, tab.title, tab.url, tab.note);

/**
 * The tabs below a node of a read-only tree, in tree order. The one walk of such a tree (the
 * search and the view both use it): with a stack of its own and each node once, so that a
 * chain of any depth, or a loop, from elsewhere neither overflows nor runs on. Linear.
 */
export function tabsBelow(byId: ReadonlyMap<NodeId, TreeNode>, id: NodeId): TabNode[] {
  const tabs: TabNode[] = [];
  const seen = new Set<NodeId>([id]);
  const stack = [...(byId.get(id)?.children ?? [])].reverse();
  while (stack.length > 0) {
    const childId = stack.pop()!;
    const child = byId.get(childId);
    if (!child || seen.has(childId)) continue;
    seen.add(childId);
    if (child.type === 'tab') tabs.push(child);
    for (let i = child.children.length - 1; i >= 0; i--) stack.push(child.children[i]!);
  }
  return tabs;
}

/** A match in a read-only tree: a window by its name, or a tab. */
export interface RemoteHit {
  key: string;
  machineId: string;
  nodeId: NodeId;
}

export const remoteHitKey = (machineId: string, nodeId: NodeId) => `remote:${machineId}|${nodeId}`;

/** The matches in read-only trees, in the order they show (archive left out). */
export function remoteHits(
  remotes: readonly { machine: { id: string }; nodes: TreeNode[]; error?: string }[],
  words: readonly string[],
): RemoteHit[] {
  if (words.length === 0) return [];
  const hits: RemoteHit[] = [];
  for (const remote of remotes) {
    if (remote.error) continue;
    const byId = new Map(remote.nodes.map((node) => [node.id, node]));
    const machineId = remote.machine.id;
    const hit = (nodeId: NodeId) =>
      hits.push({ key: remoteHitKey(machineId, nodeId), machineId, nodeId });
    for (const id of byId.get(ROOT_ID)?.children ?? []) {
      const window = byId.get(id);
      if (window?.type !== 'window' || window.archivedAt !== undefined) continue;
      const tabs = tabsBelow(byId, id);
      if (tabs.length === 0) continue;
      if (window.name && textMatches(words, window.name)) hit(id);
      else for (const tab of tabs) if (tabMatches(words, tab)) hit(tab.id);
    }
  }
  return hits;
}
