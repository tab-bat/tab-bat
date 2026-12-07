/**
 * Session Buddy's JSON export: `collections`, each with `folders` (its windows), each with
 * `links` (its tabs). Session Buddy also reads `sessions`, `windows` and `tabs` for the same,
 * as older versions wrote them; so does Tab-Bat.
 *
 * A collection becomes a section named by its title, its folders
 * saved windows with their titles as names, its links tabs with title, pinned and active.
 * Links next to each other with the same tab group (`groupId`) become a tab group; the export
 * has no group names or colours. The windows of collections without a title come first,
 * outside any section (a section holds everything up to the next one).
 *
 * Folders of private windows (`incognito`), and links marked so themselves, stay out: what comes from private windows does
 * not go into the tree unless the user asks for it. So do addresses that run code (as in the
 * bookmark import), Tab-Bat's own tree page (`isTabBatTreePage`: Tab-Bat's tree window is a
 * window of the browser, a popup, that Session Buddy saves like any other) and what is beyond a
 * backup's limit; all of them are counted. Session Buddy's other exports (text,
 * CSV) are not read: the JSON holds all they hold, and they cannot be told apart from other
 * text for sure.
 */
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupData } from '../backup';
import { isRecord, own } from '../guards';
import { MAX_BACKUP_NODES, MAX_TEXT_LENGTH } from '../limits';
import { bookmarkableUrl } from '../tree/openable';
import { ROOT_ID, type NodeId, type TreeNode } from '../tree/types';
import { isTabBatTreePage, type ImportOptions } from './own-pages';

const listOf = (value: Record<string, unknown>, ...keys: string[]): unknown[] | undefined => {
  for (const key of keys) {
    const list = own(value, key);
    if (Array.isArray(list)) return list;
  }
  return undefined;
};

const collectionsOf = (data: Record<string, unknown>) => listOf(data, 'collections', 'sessions');
const foldersOf = (collection: Record<string, unknown>) => listOf(collection, 'folders', 'windows');
const linksOf = (folder: Record<string, unknown>) => listOf(folder, 'links', 'tabs') ?? [];

/** A text as it may be kept: trimmed and cut to `MAX_TEXT_LENGTH`; anything else is none. */
const textOf = (value: unknown) =>
  typeof value === 'string' ? value.trim().slice(0, MAX_TEXT_LENGTH) : '';

/** Whether a parsed JSON value is Session Buddy's export (not a Tab-Bat file). */
export function isSessionBuddyExport(data: unknown): boolean {
  if (!isRecord(data) || 'format' in data || 'nodes' in data) return false;
  const collections = collectionsOf(data);
  return (
    collections !== undefined &&
    collections.length > 0 &&
    collections.some((c) => isRecord(c) && foldersOf(c) !== undefined)
  );
}

export interface SessionBuddyImport {
  backup: BackupData;
  /** Links left out: from private windows, running code, Tab-Bat's tree page, beyond the limit. */
  skipped: number;
}

/** Session Buddy's export as a backup to import, see the head of this file. */
export function convertSessionBuddy(
  data: unknown,
  now = Date.now(),
  options: ImportOptions = {},
): SessionBuddyImport {
  const root: TreeNode = { id: ROOT_ID, type: 'root', parentId: null, children: [] };
  const nodes: TreeNode[] = [root];
  const byId = new Map<NodeId, TreeNode>([[ROOT_ID, root]]);
  let next = 0;
  let skipped = 0;
  const add = (node: TreeNode) => {
    nodes.push(node);
    byId.set(node.id, node);
    byId.get(node.parentId!)!.children.push(node.id);
  };
  /** Whether `extra` more nodes still fit. */
  const fits = (extra: number) => nodes.length + extra <= MAX_BACKUP_NODES;

  const collections = (isRecord(data) ? (collectionsOf(data) ?? []) : []).filter(isRecord);
  const titleOf = (collection: Record<string, unknown>) =>
    textOf(collection.title ?? collection.name);
  // A section holds everything up to the next one: the windows of collections without a
  // title come first, before any section, so that none of them ends up in another's.
  const ordered = [
    ...collections.filter((collection) => !titleOf(collection)),
    ...collections.filter((collection) => titleOf(collection)),
  ];
  for (const collection of ordered) {
    const folders = (foldersOf(collection) ?? []).filter(isRecord);
    const title = titleOf(collection);
    let section: NodeId | undefined;
    for (const folder of folders) {
      const links = linksOf(folder);
      if (folder.incognito === true) {
        skipped += links.length;
        continue;
      }
      const pages = links.filter(
        (link): link is Record<string, unknown> =>
          isRecord(link) &&
          link.incognito !== true &&
          bookmarkableUrl(textOf(link.url)) &&
          !isTabBatTreePage(textOf(link.url), textOf(link.title), options.ownTreePage),
      );
      skipped += links.length - pages.length;
      if (pages.length === 0) continue;
      if (section === undefined && title && fits(1)) {
        section = `sb-${++next}`;
        add({ id: section, type: 'separator', parentId: ROOT_ID, children: [], text: title });
      }
      if (!fits(2)) {
        skipped += pages.length;
        continue;
      }
      const windowId = `sb-${++next}`;
      const name = textOf(folder.title ?? folder.name);
      add({
        id: windowId,
        type: 'window',
        parentId: ROOT_ID,
        children: [],
        chromeWindowId: null,
        createdAt: now,
        ...(name ? { name } : {}),
      });
      let group: { id: NodeId; chromeId: number } | undefined;
      for (const link of pages) {
        const groupId = typeof link.groupId === 'number' && link.groupId >= 0 ? link.groupId : -1;
        if (groupId < 0) group = undefined;
        else if (group?.chromeId !== groupId && !fits(2)) {
          // No room for the new group: the tab goes into the window, not the group before.
          group = undefined;
        } else if (group?.chromeId !== groupId) {
          group = { id: `sb-${++next}`, chromeId: groupId };
          add({
            id: group.id,
            type: 'group',
            parentId: windowId,
            children: [],
            chromeGroupId: null,
            color: 'grey',
          });
        }
        if (!fits(1)) {
          skipped++;
          continue;
        }
        const url = textOf(link.url);
        add({
          id: `sb-${++next}`,
          type: 'tab',
          parentId: group?.id ?? windowId,
          children: [],
          chromeTabId: null,
          url,
          title: textOf(link.title) || url,
          pinned: link.pinned === true,
          active: link.active === true,
        });
      }
    }
  }
  return {
    backup: { format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: now, nodes },
    skipped,
  };
}
