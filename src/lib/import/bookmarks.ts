/**
 * The browsers' bookmark file (Netscape HTML): what Chrome, Firefox, OneTab and
 * Session Buddy read and write. A way out of Tab-Bat and a way in from elsewhere.
 *
 * Out: lists, sections, windows and groups become folders, tabs bookmarks, a tab's note
 * its description. Sub-tabs follow their tab (bookmarks have no children), notes and lines
 * inside windows stay behind. Private lists never go into this file: it is not sealed.
 *
 * In: a folder with bookmarks becomes a window, a folder in it a tab group; folders that
 * only hold folders become sections. Bookmarks outside any folder go into one window.
 */
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupData } from '../backup';
import type { ListInfo } from '../tree/lists';
import { windowLabel } from '../tree/labels';
import {
  MAIN_LIST,
  PRIVATE_LIST,
  ROOT_ID,
  type NodeId,
  type TreeNode,
  type WindowNode,
} from '../tree/types';

// --- Out -----------------------------------------------------------------------------------

/** Tab-Bat's own attributes on folders: an unnamed window, the archive. */
const UNNAMED = 'TAB_BAT_UNNAMED';
const ARCHIVE = 'TAB_BAT_ARCHIVE';

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface BookmarksLabels {
  /** The one folder everything goes into, like "Tab-Bat 2026-11-21". */
  title: string;
  archive: string;
}

/** The tree of a backup as a bookmark file; private lists stay out. */
export function toBookmarksHtml(backup: BackupData, labels: BookmarksLabels): string {
  const nodes = new Map<NodeId, TreeNode>(backup.nodes.map((node) => [node.id, node]));
  const lists: ListInfo[] = backup.lists ?? [{ id: MAIN_LIST, name: '' }];
  const privateLists = new Set([PRIVATE_LIST, ...lists.filter((l) => l.private).map((l) => l.id)]);
  const seconds = (ms: number) => Math.floor(ms / 1000);
  const added = seconds(backup.createdAt);
  const out: string[] = [];
  const line = (depth: number, text: string) => out.push(`${'    '.repeat(depth)}${text}`);
  /** `mark`: Tab-Bat's own attribute, which browsers ignore and Tab-Bat reads back. */
  const folder = (depth: number, title: string, body: (depth: number) => void, mark = '') => {
    line(depth, `<DT><H3 ADD_DATE="${added}"${mark}>${escapeHtml(title)}</H3>`);
    line(depth, '<DL><p>');
    body(depth + 1);
    line(depth, '</DL><p>');
  };

  /** A window's or group's bookmarks; sub-tabs right after their tab. */
  const entries = (parentId: NodeId, depth: number) => {
    for (const id of nodes.get(parentId)?.children ?? []) {
      const node = nodes.get(id);
      if (!node) continue;
      if (node.type === 'group') {
        folder(depth, node.title ?? '', (d) => entries(id, d));
        continue;
      }
      if (node.type === 'tab') {
        line(
          depth,
          `<DT><A HREF="${escapeHtml(node.url)}" ADD_DATE="${added}">${escapeHtml(node.title || node.url)}</A>`,
        );
        if (node.note) line(depth, `<DD>${escapeHtml(node.note.replace(/\s*\n\s*/g, ' '))}`);
      }
      entries(id, depth);
    }
  };

  const top = nodes.get(ROOT_ID)?.children ?? [];
  const shownLists = lists.filter((list) => !privateLists.has(list.id));
  const byList = (listId: string) =>
    top.filter((id) => (nodes.get(id)?.listId ?? MAIN_LIST) === listId);

  /** An unnamed window gets a folder name all the same, and a mark to stay unnamed. */
  const windowFolder = (id: NodeId, depth: number) => {
    const window = nodes.get(id) as WindowNode;
    const mark = window.name ? '' : ` ${UNNAMED}="true"`;
    folder(depth, windowLabel(nodes, window), (d) => entries(id, d), mark);
  };

  /** The top-level entries of a list: sections as folders with their windows, in order. */
  const listBody = (ids: NodeId[], depth: number) => {
    let i = 0;
    while (i < ids.length) {
      const node = nodes.get(ids[i]!);
      if (node?.type !== 'separator') {
        if (isLiveWindow(node)) windowFolder(ids[i]!, depth);
        i++;
        continue;
      }
      const members: NodeId[] = [];
      for (i++; i < ids.length && nodes.get(ids[i]!)?.type !== 'separator'; i++) {
        if (isLiveWindow(nodes.get(ids[i]!))) members.push(ids[i]!);
      }
      if (node.text && members.length > 0) {
        folder(depth, node.text, (d) => members.forEach((id) => windowFolder(id, d)));
      } else members.forEach((id) => windowFolder(id, depth));
    }
    const archived = ids.filter(
      (id) => (nodes.get(id) as WindowNode | undefined)?.archivedAt !== undefined,
    );
    if (archived.length > 0) {
      folder(
        depth,
        labels.archive,
        (d) => archived.forEach((id) => windowFolder(id, d)),
        ` ${ARCHIVE}="true"`,
      );
    }
  };

  out.push(
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file. It will be read and overwritten. DO NOT EDIT! -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  );
  folder(1, labels.title, (depth) => {
    for (const list of shownLists) {
      const ids = byList(list.id);
      if (shownLists.length > 1) folder(depth, list.name, (d) => listBody(ids, d));
      else listBody(ids, depth);
    }
  });
  out.push('</DL><p>', '');
  return out.join('\n');
}

function isLiveWindow(node: TreeNode | undefined): boolean {
  return node?.type === 'window' && node.archivedAt === undefined;
}

// --- In ------------------------------------------------------------------------------------

interface Folder {
  title: string;
  added?: number;
  /** From Tab-Bat: an unnamed window, or the archive. */
  unnamed?: boolean;
  archive?: boolean;
  children: (Folder | Bookmark)[];
}

interface Bookmark {
  url: string;
  title: string;
  added?: number;
  note?: string;
}

const isFolder = (entry: Folder | Bookmark): entry is Folder => 'children' in entry;

/** Whether a file's text is a bookmark file. */
export function isBookmarksHtml(text: string): boolean {
  const head = text.slice(0, 2000);
  return (
    /<!DOCTYPE\s+NETSCAPE-Bookmark-file/i.test(head) ||
    (/<DL/i.test(text) && /<DT>\s*<A\s/i.test(text))
  );
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decode(text: string): string {
  return text
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
      if (code.startsWith('#')) {
        const hex = code[1] === 'x' || code[1] === 'X';
        const value = hex ? parseInt(code.slice(2), 16) : Number(code.slice(1));
        return Number.isFinite(value) && value > 0 && value <= 0x10ffff
          ? String.fromCodePoint(value)
          : match;
      }
      return ENTITIES[code.toLowerCase()] ?? match;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

function addedAt(tag: string): number | undefined {
  const value = Number(attribute(tag, 'ADD_DATE'));
  return Number.isFinite(value) && value > 0 ? value * 1000 : undefined;
}

/** The folders and bookmarks of a bookmark file; read token by token, never as a page. */
export function parseBookmarks(text: string): Folder {
  const root: Folder = { title: '', children: [] };
  const stack: Folder[] = [root];
  /** A folder heading waits for its list (`<DL>`). */
  let pending: Folder | undefined;
  let last: Bookmark | undefined;
  const tokens =
    /<DT>\s*<H3([^>]*)>([\s\S]*?)<\/H3>|<DT>\s*<A(\s[^>]*)>([\s\S]*?)<\/A>|<DD>([^<]*)|<DL[^>]*>|<\/DL>/gi;
  for (const match of text.matchAll(tokens)) {
    const current = stack.at(-1)!;
    if (match[2] !== undefined) {
      const tag = match[1] ?? '';
      pending = {
        title: decode(match[2]),
        added: addedAt(tag),
        ...(attribute(tag, UNNAMED) === 'true' ? { unnamed: true } : {}),
        ...(attribute(tag, ARCHIVE) === 'true' ? { archive: true } : {}),
        children: [],
      };
      current.children.push(pending);
      last = undefined;
    } else if (match[4] !== undefined) {
      const tag = match[3] ?? '';
      const url = decode(attribute(tag, 'HREF') ?? '');
      last = { url, title: decode(match[4].replace(/<[^>]*>/g, '')), added: addedAt(tag) };
      current.children.push(last);
    } else if (match[5] !== undefined) {
      const note = decode(match[5]);
      if (last && note) last.note = note;
    } else if (match[0].startsWith('</')) {
      if (stack.length > 1) stack.pop();
      last = undefined;
    } else {
      // `<DL>`: the list of the folder just named, or the file's top list.
      if (pending) stack.push(pending);
      pending = undefined;
      last = undefined;
    }
  }
  return root;
}

/** Addresses that are no page to keep: bookmarklets, Firefox's smart folders. */
const SKIPPED = /^(javascript|data|place):/i;

export interface BookmarksImport {
  backup: BackupData;
  /** Bookmarks left out (bookmarklets and the like). */
  skipped: number;
}

/** A bookmark file as a backup to import, see the head of this file. */
export function convertBookmarks(text: string, now = Date.now()): BookmarksImport {
  const root = parseBookmarks(text);
  const nodes: TreeNode[] = [{ id: ROOT_ID, type: 'root', parentId: null, children: [] }];
  const rootNode = nodes[0]!;
  const byId = new Map<NodeId, TreeNode>([[ROOT_ID, rootNode]]);
  let next = 0;
  let skipped = 0;
  const newId = () => `bm-${++next}`;
  const add = <T extends TreeNode>(node: T): T => {
    nodes.push(node);
    byId.set(node.id, node);
    (byId.get(node.parentId!) ?? rootNode).children.push(node.id);
    return node;
  };
  const addTab = (bookmark: Bookmark, parentId: NodeId) => {
    if (SKIPPED.test(bookmark.url) || bookmark.url === '') {
      skipped++;
      return;
    }
    add({
      id: newId(),
      type: 'tab',
      parentId,
      children: [],
      chromeTabId: null,
      url: bookmark.url,
      title: bookmark.title || bookmark.url,
      pinned: false,
      active: false,
      ...(bookmark.note ? { note: bookmark.note } : {}),
    });
  };
  /** Everything in a folder, deeper folders too, as bookmarks in order. */
  const flat = (folder: Folder): Bookmark[] =>
    folder.children.flatMap((child) => (isFolder(child) ? flat(child) : [child]));
  const newWindow = (folder: Folder, archived = false) =>
    add<WindowNode>({
      id: newId(),
      type: 'window',
      parentId: ROOT_ID,
      children: [],
      chromeWindowId: null,
      createdAt: folder.added ?? now,
      ...(folder.title && !folder.unnamed ? { name: folder.title } : {}),
      ...(archived ? { archivedAt: now } : {}),
    });
  /** A folder with bookmarks: a window; folders in it are groups. */
  const asWindow = (folder: Folder, archived = false) => {
    const window = newWindow(folder, archived);
    for (const child of folder.children) {
      if (!isFolder(child)) addTab(child, window.id);
      else {
        const inside = flat(child);
        if (inside.length === 0) continue;
        const group = add({
          id: newId(),
          type: 'group',
          parentId: window.id,
          children: [],
          chromeGroupId: null,
          color: 'grey',
          ...(child.title ? { title: child.title } : {}),
        });
        for (const bookmark of inside) addTab(bookmark, group.id);
      }
    }
  };
  const holdsBookmarks = (folder: Folder) => folder.children.some((child) => !isFolder(child));
  const holdsAny = (folder: Folder): boolean => flat(folder).length > 0;
  /**
   * A folder of folders: a section when its folders are windows, else only a way through.
   * `top`: the file's own list, which never becomes a section.
   */
  const visit = (folder: Folder, top: boolean) => {
    const loose = folder.children.filter((child): child is Bookmark => !isFolder(child));
    if (loose.length > 0) {
      const window = newWindow({
        title: top ? '' : folder.title,
        added: folder.added,
        children: [],
      });
      for (const bookmark of loose) addTab(bookmark, window.id);
    }
    const folders = folder.children.filter(isFolder).filter(holdsAny);
    const windowsHere = folders.some(holdsBookmarks);
    // Tab-Bat's archive comes back as the archive, not as a section.
    if (folder.archive) {
      for (const child of folders) asWindow(child, true);
      return;
    }
    if (!top && windowsHere && loose.length === 0) {
      add({ id: newId(), type: 'separator', parentId: ROOT_ID, children: [], text: folder.title });
    }
    for (const child of folders) {
      if (holdsBookmarks(child)) asWindow(child);
      // The only folder on the top (like "Tab-Bat …" around everything) is just a way in.
      else visit(child, top && folders.length === 1);
    }
  };
  visit(root, true);

  // Windows that came out empty (only bookmarklets) go again.
  const empty = new Set(
    nodes.filter((n) => n.type === 'window' && n.children.length === 0).map((n) => n.id),
  );
  rootNode.children = rootNode.children.filter((id) => !empty.has(id));
  return {
    backup: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: now,
      nodes: nodes.filter((n) => !empty.has(n.id)),
    },
    skipped,
  };
}
