/**
 * The page texts for the search, as the background reads, keeps and drops them. Private
 * data never reaches the page search: no tab of a private window and no tab of a list kept
 * private (`keptPrivate`: every private list, also one whose windows are normal windows)
 * is read, and what was stored for the pages of such a list goes when the list becomes
 * private, at the start and with the regular tidying up.
 */
import {
  dropPageTexts,
  pageTextAddresses,
  pageTextAllowed,
  prunePageTexts,
  readablePage,
  savePageText,
} from '../page-text';
import type { TreeNode } from '../tree/types';

export interface PageTextsDeps {
  /** Whether the search of page texts is switched on. */
  on: () => boolean;
  /** The tree's nodes; undefined before the tree is in use. */
  nodes: () => Iterable<TreeNode> | undefined;
  /** The tree's entry of a browser tab, if it has one. */
  tabNode: (tabId: number) => TreeNode | undefined;
  /** Whether an entry is in a list kept private, by the lists as they are now. */
  isPrivate: (node: TreeNode) => boolean;
  /** The page's text as the browser gives it; undefined when not allowed or refused. */
  extract: (tabId: number) => Promise<string | undefined>;
}

export interface PageTexts {
  /** Reads and keeps the text of a tab's page, if it may be read. */
  read(tabId: number, url: string | undefined): Promise<void>;
  /** Drops the texts kept for the pages of lists kept private. Gives how many went. */
  dropPrivate(): Promise<number>;
  /** Drops the texts of pages no longer in a normal list. Gives how many went. */
  prune(): Promise<number>;
}

export function createPageTexts(deps: PageTextsDeps): PageTexts {
  const mayRead = (tabId: number) => pageTextAllowed(deps.tabNode(tabId), deps.isPrivate);
  return {
    async read(tabId, url) {
      if (!deps.on() || !readablePage(url) || !mayRead(tabId)) return;
      const text = await deps.extract(tabId);
      // Asked again after the await: the tab may be in a private list by now, the search off.
      if (!text || !deps.on() || !mayRead(tabId)) return;
      // ignore: not stored: the page is found by its title and address only.
      await savePageText(url!, text).catch(() => undefined);
    },
    async dropPrivate() {
      const nodes = deps.on() ? deps.nodes() : undefined;
      if (!nodes) return 0;
      const hidden = pageTextAddresses(nodes, deps.isPrivate).private;
      if (hidden.size === 0) return 0;
      // ignore: nothing removed: tried again when the lists change, and at the next start.
      return dropPageTexts((address) => hidden.has(address)).catch(() => 0);
    },
    async prune() {
      const nodes = deps.on() ? deps.nodes() : undefined;
      if (!nodes) return 0;
      // ignore: nothing removed: tried again with the next backup.
      return prunePageTexts(pageTextAddresses(nodes, deps.isPrivate).kept).catch(() => 0);
    },
  };
}
