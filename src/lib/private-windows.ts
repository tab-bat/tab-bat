import { ROOT_ID, type TreeNode } from './tree/types';
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupData } from './backup';

/**
 * Private (incognito) windows. They are in the tree, in the list of private
 * windows, but never in the database, backups, the sync or the diagnostic log (see
 * `PrivateFilter`); taken over into a list only when the user says so.
 */
export interface PrivateTab {
  id: number;
  title: string;
  url: string;
  favIconUrl?: string;
  active: boolean;
}

export interface PrivateWindow {
  id: number;
  focused: boolean;
  tabs: PrivateTab[];
}

/** What to do when a private window closes: let it go, or offer to keep its tabs. */
export const PRIVATE_CLOSE_MODES = ['discard', 'ask'] as const;
export type PrivateCloseMode = (typeof PRIVATE_CLOSE_MODES)[number];

/**
 * Private windows as a backup of saved windows, to add them to the tree: only their
 * addresses and titles, without anything of the private session.
 */
export function privateWindowsAsBackup(windows: PrivateWindow[], now = Date.now()): BackupData {
  const nodes: TreeNode[] = [{ id: ROOT_ID, type: 'root', parentId: null, children: [] }];
  windows.forEach((window, w) => {
    const windowId = `private-${w}`;
    const children = window.tabs.map((_, i) => `${windowId}-${i}`);
    (nodes[0]!.children as string[]).push(windowId);
    nodes.push({
      id: windowId,
      type: 'window',
      parentId: ROOT_ID,
      children,
      chromeWindowId: null,
      createdAt: now,
    });
    window.tabs.forEach((tab, i) =>
      nodes.push({
        id: children[i]!,
        type: 'tab',
        parentId: windowId,
        children: [],
        chromeTabId: null,
        url: tab.url,
        title: tab.title,
        favIconUrl: tab.favIconUrl,
        pinned: false,
        active: tab.active,
      }),
    );
  });
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: now, nodes };
}
