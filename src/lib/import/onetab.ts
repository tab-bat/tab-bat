/**
 * OneTab's text export ("Export URLs"): one tab per line as `address | title`, an empty line
 * between groups. Each group becomes a saved window, each line a tab with its title. The
 * same text pasted into the tree comes in the same way (see `oneTabItems`).
 *
 * A plain list of addresses (without ` | title`) reads the same way, as a file: each block of
 * lines a window. Pasted, such a list stays with the usual paste, which reads it as tabs.
 *
 * Lines that are no address (a heading, an address with a space in it) and addresses that run
 * code or show made-up content (`javascript:`, `data:`, see `bookmarkableUrl`) stay out and
 * are counted, as in the bookmark import: one odd line does not make the whole list useless.
 */
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupData } from '../backup';
import { MAX_BACKUP_NODES, MAX_TEXT_LENGTH } from '../limits';
import type { PastedItem } from '../tree/markdown';
import { bookmarkableUrl } from '../tree/openable';
import { ROOT_ID, type TreeNode, type WindowNode } from '../tree/types';

export interface OneTabLink {
  url: string;
  /** The title as written; empty if the line has none. */
  title: string;
}

/**
 * An address (anything up to the first space, with a scheme), then ` | title` or nothing.
 * Read on a trimmed line; the parts do not overlap, so a long line is read in one pass.
 */
const LINE = /^([a-z][a-z0-9+.-]*:\S*)(?:\s+\|(.*))?$/i;

/** One line as a link, or undefined if it is not an address with an optional title. */
function readLine(line: string): (OneTabLink & { titled: boolean }) | undefined {
  const match = LINE.exec(line.trim());
  if (!match) return undefined;
  return { url: match[1]!, title: (match[2] ?? '').trim(), titled: match[2] !== undefined };
}

/** The lines of a text, whatever the line endings. */
const linesOf = (text: string) => text.split(/\r\n?|\n/);

/**
 * Whether a text is OneTab's export: most lines that are not empty (more than half) are an
 * address, optionally with ` | title`, and at least one is a page; the others are skipped
 * when it is read. `titles`: at least one line must have a title, so that a plain list of
 * addresses is not taken for one (for the paste).
 */
export function isOneTabText(text: string, { titles = false } = {}): boolean {
  if (/^\s*[[{<]/.test(text)) return false;
  let lines = 0;
  let readable = 0;
  let pages = 0;
  let titled = false;
  for (const line of linesOf(text)) {
    if (!line.trim()) continue;
    lines++;
    const link = readLine(line);
    if (!link) continue;
    readable++;
    if (bookmarkableUrl(link.url)) pages++;
    if (link.titled) titled = true;
  }
  return pages > 0 && readable * 2 > lines && (titled || !titles);
}

export interface OneTabParse {
  /** The groups in order, each with its links; empty groups are none. */
  groups: OneTabLink[][];
  /** Lines left out: addresses that run code, lines that are no address, beyond the limit. */
  skipped: number;
}

/** The groups of OneTab's export, see the head of this file. */
export function parseOneTab(text: string): OneTabParse {
  const groups: OneTabLink[][] = [];
  let group: OneTabLink[] = [];
  let skipped = 0;
  let count = 0;
  const close = () => {
    if (group.length > 0) groups.push(group);
    group = [];
  };
  for (const line of linesOf(text)) {
    if (!line.trim()) {
      close();
      continue;
    }
    const link = readLine(line);
    // The root, a window per group, a tab per link: no more than a backup may hold.
    if (!link || !bookmarkableUrl(link.url) || count + groups.length + 3 > MAX_BACKUP_NODES) {
      skipped++;
      continue;
    }
    count++;
    group.push({
      url: link.url.slice(0, MAX_TEXT_LENGTH),
      title: link.title.slice(0, MAX_TEXT_LENGTH),
    });
  }
  close();
  return { groups, skipped };
}

export interface OneTabImport {
  backup: BackupData;
  /** Lines left out, see `OneTabParse`. */
  skipped: number;
}

/** OneTab's export as a backup to import: one unnamed saved window per group. */
export function convertOneTab(text: string, now = Date.now()): OneTabImport {
  const { groups, skipped } = parseOneTab(text);
  const root: TreeNode = { id: ROOT_ID, type: 'root', parentId: null, children: [] };
  const nodes: TreeNode[] = [root];
  let next = 0;
  for (const group of groups) {
    const window: WindowNode = {
      id: `ot-${++next}`,
      type: 'window',
      parentId: ROOT_ID,
      children: [],
      chromeWindowId: null,
      createdAt: now,
    };
    root.children.push(window.id);
    nodes.push(window);
    for (const link of group) {
      const id = `ot-${++next}`;
      window.children.push(id);
      nodes.push({
        id,
        type: 'tab',
        parentId: window.id,
        children: [],
        chromeTabId: null,
        url: link.url,
        title: link.title || link.url,
        pinned: false,
        active: false,
      });
    }
  }
  return {
    backup: { format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: now, nodes },
    skipped,
  };
}

/** OneTab's export as items to paste, a saved window per group, and the lines left out. */
export function oneTabItems(text: string): { items: PastedItem[]; skipped: number } {
  const { groups, skipped } = parseOneTab(text);
  const items = groups.map((group): PastedItem => ({
    kind: 'window',
    children: group.map((link) => ({
      kind: 'tab',
      url: link.url,
      text: link.title || link.url,
      children: [],
    })),
  }));
  return { items, skipped };
}
