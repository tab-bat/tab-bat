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
    const tabsBelow = (id: NodeId): TabNode[] =>
      (byId.get(id)?.children ?? []).flatMap((childId) => {
        const child = byId.get(childId);
        if (!child) return [];
        return [...(child.type === 'tab' ? [child] : []), ...tabsBelow(childId)];
      });
    for (const id of byId.get(ROOT_ID)?.children ?? []) {
      const window = byId.get(id);
      if (window?.type !== 'window' || window.archivedAt !== undefined) continue;
      const tabs = tabsBelow(id);
      if (tabs.length === 0) continue;
      if (window.name && textMatches(words, window.name)) hit(id);
      else for (const tab of tabs) if (tabMatches(words, tab)) hit(tab.id);
    }
  }
  return hits;
}
