/**
 * OneTab's text ("Export URLs", or a group copied to the clipboard): one tab per line as
 * `address | title`, an empty line between groups. Each group becomes a saved window, each
 * line a tab with its title. The same text pasted into the tree comes in the same way (see
 * `oneTabItems`). OneTab's HTML export comes in through `onetab-html.ts`, into the same groups.
 *
 * A group copied from OneTab starts with its title and, if it has one, its note: lines without
 * an address at the head of a group. The first becomes the window's name, the second a note at
 * the top of the window (windows have no note of their own).
 *
 * A plain list of addresses (without ` | title`) reads the same way, as a file: each block of
 * lines a window. Pasted, such a list stays with the usual paste, which reads it as tabs. A
 * CSV file with a header line is not taken for such a list (see `isOneTabText`).
 *
 * Other lines that are no address (an address with a space in it, a third line at the head)
 * and addresses that run code or show made-up content (`javascript:`, `data:`, see
 * `bookmarkableUrl`) stay out and are counted, as in the bookmark import: one odd line does
 * not make the whole list useless. So does Tab-Bat's own tree page (`isTabBatTreePage`).
 */
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupData } from '../backup';
import { MAX_BACKUP_NODES, MAX_TEXT_LENGTH } from '../limits';
import type { PastedItem } from '../tree/markdown';
import { bookmarkableUrl } from '../tree/openable';
import { ROOT_ID, type NodeId, type TreeNode, type WindowNode } from '../tree/types';
import { isTabBatTreePage, type ImportOptions } from './own-pages';

export interface OneTabLink {
  url: string;
  /** The title as written; empty if the line has none. */
  title: string;
  /** The tab's note (only OneTab's HTML export has them). */
  note?: string;
  /** How many tabs it is below the window's top level (only the HTML export nests). */
  depth?: number;
}

/** A note between the tabs of a group: its own note, or a heading inside it. */
export interface OneTabNote {
  text: string;
}

export type OneTabEntry = OneTabLink | OneTabNote;

export const isOneTabLink = (entry: OneTabEntry): entry is OneTabLink => 'url' in entry;

export interface OneTabGroup {
  /** The group's title, if it has one. */
  name?: string;
  entries: OneTabEntry[];
}

export interface OneTabParse {
  /** The groups in order, each with at least one tab. */
  groups: OneTabGroup[];
  /** What was left out: addresses that run code, lines that are no address, beyond the limit. */
  skipped: number;
}

const cut = (text: string) => text.slice(0, MAX_TEXT_LENGTH);

/**
 * Collects OneTab's groups, from its text or its HTML, under the same rules: only pages, not
 * Tab-Bat's own tree page, no more than a backup may hold, texts cut to their bound; what
 * stays out is counted. A group without any tab is none; its notes count as left out.
 */
export class OneTabGroups {
  private readonly done: OneTabGroup[] = [];
  private group: OneTabGroup | undefined;
  /** Nodes so far, the root included, against `MAX_BACKUP_NODES`. */
  private nodes = 1;
  private left = 0;

  constructor(private readonly options: ImportOptions = {}) {}

  /** Ends the group before and starts one, named if `name` is not empty. */
  start(name = ''): void {
    this.end();
    const trimmed = name.trim();
    this.group = { ...(trimmed ? { name: cut(trimmed) } : {}), entries: [] };
  }

  /** Adds a tab to the group; whether it was taken (else it is counted as left out). */
  link(link: OneTabLink): boolean {
    if (
      !bookmarkableUrl(link.url) ||
      isTabBatTreePage(link.url, link.title, this.options.ownTreePage)
    ) {
      this.left++;
      return false;
    }
    return this.add({
      url: cut(link.url),
      title: cut(link.title),
      ...(link.note ? { note: cut(link.note) } : {}),
      ...(link.depth ? { depth: link.depth } : {}),
    });
  }

  /** Adds a note to the group; an empty one is nothing. */
  note(text: string): boolean {
    return text ? this.add({ text: cut(text) }) : false;
  }

  /** Names the group, or leaves it unnamed for an empty `name`. */
  rename(name: string): void {
    if (!this.group) return;
    const trimmed = name.trim();
    if (trimmed) this.group.name = cut(trimmed);
    else delete this.group.name;
  }

  /** Gives the tab added last its note; without such a tab, the note is an entry. */
  tabNote(text: string): void {
    const last = this.group?.entries.at(-1);
    if (text && last && isOneTabLink(last) && !last.note) last.note = cut(text);
    else this.note(text);
  }

  /** Adds a line to the note added last (a heading's text); without one, it is an entry. */
  joinNote(text: string): void {
    const last = this.group?.entries.at(-1);
    if (text && last && !isOneTabLink(last)) last.text = cut(`${last.text}\n${text}`);
    else this.note(text);
  }

  /** Counts something left out that is not an entry (a line that is no address). */
  skip(count = 1): void {
    this.left += count;
  }

  /** Ends the group; kept only if it holds a tab. */
  end(): void {
    const group = this.group;
    this.group = undefined;
    if (!group) return;
    if (group.entries.some(isOneTabLink)) this.done.push(group);
    else this.left += group.entries.length;
  }

  result(): OneTabParse {
    this.end();
    return { groups: this.done, skipped: this.left };
  }

  private add(entry: OneTabEntry): boolean {
    this.group ??= { entries: [] };
    // A window for the group's first entry, then a node per entry.
    const needed = this.group.entries.length === 0 ? 2 : 1;
    if (this.nodes + needed > MAX_BACKUP_NODES) {
      this.left++;
      return false;
    }
    this.nodes += needed;
    this.group.entries.push(entry);
    return true;
  }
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

/** Lines without an address at the head of a group that are its title and its note. */
const HEAD_LINES = 2;

/**
 * Whether a text is OneTab's: most lines that are not empty (more than half) are an
 * address, optionally with ` | title`, and at least one is a page; the others are skipped
 * when it is read. A group's title and note (up to two lines without an address right before
 * its first address) do not count against it. `titles`: at least one line must have a title,
 * so that a plain list of addresses is not taken for one (for the paste).
 *
 * Not a CSV file (decision 0005: not read): a text without any title whose first line is no
 * address but holds a comma (a header such as `url,title`), with an address followed by a
 * comma, would otherwise come in with the rest of each line glued to its address.
 */
export function isOneTabText(text: string, { titles = false } = {}): boolean {
  if (/^\s*[[{<]/.test(text)) return false;
  let lines = 0;
  let readable = 0;
  let pages = 0;
  let titled = false;
  /** The first line that is not empty: undefined before it, else whether it looks like a CSV header. */
  let csvHeader: boolean | undefined;
  let commaInAddress = false;
  /** Lines without an address at the head of the group so far, and whether one followed. */
  let head = 0;
  let addressed = false;
  for (const line of linesOf(text)) {
    if (!line.trim()) {
      // A head that no address followed counts as what it is: lines that are no address.
      if (!addressed) lines += head;
      head = 0;
      addressed = false;
      continue;
    }
    const link = readLine(line);
    csvHeader ??= !link && line.includes(',');
    if (!link) {
      if (!addressed && head < HEAD_LINES) head++;
      else lines++;
      continue;
    }
    addressed = true;
    lines++;
    readable++;
    if (bookmarkableUrl(link.url)) pages++;
    if (link.titled) titled = true;
    if (link.url.includes(',')) commaInAddress = true;
  }
  if (!addressed) lines += head;
  if (!titled && csvHeader && commaInAddress) return false;
  return pages > 0 && readable * 2 > lines && (titled || !titles);
}

/** The groups of OneTab's text, see the head of this file. */
export function parseOneTab(text: string, options: ImportOptions = {}): OneTabParse {
  const groups = new OneTabGroups(options);
  let head: string[] = [];
  /** Whether the group has had an address yet; before it, lines are its head. */
  let addressed = false;
  const close = () => {
    if (!addressed) groups.skip(head.length);
    groups.end();
    head = [];
    addressed = false;
  };
  for (const line of linesOf(text)) {
    if (!line.trim()) {
      close();
      continue;
    }
    const link = readLine(line);
    if (!link) {
      if (!addressed && head.length < HEAD_LINES) head.push(line.trim());
      else groups.skip();
      continue;
    }
    if (!addressed) {
      groups.start(head[0]);
      groups.note(head[1] ?? '');
      head = [];
      addressed = true;
    }
    groups.link({ url: link.url, title: link.title });
  }
  close();
  return groups.result();
}

export interface OneTabImport {
  backup: BackupData;
  /** What was left out, see `OneTabParse`. */
  skipped: number;
}

/**
 * OneTab's groups as a backup to import: a saved window per group, named by its title,
 * with its notes and tabs; a tab deeper than the one before it goes below that one.
 */
export function oneTabBackup({ groups, skipped }: OneTabParse, now = Date.now()): OneTabImport {
  const root: TreeNode = { id: ROOT_ID, type: 'root', parentId: null, children: [] };
  const nodes: TreeNode[] = [root];
  const byId = new Map<NodeId, TreeNode>([[ROOT_ID, root]]);
  let next = 0;
  const add = (node: TreeNode) => {
    nodes.push(node);
    byId.set(node.id, node);
    byId.get(node.parentId!)!.children.push(node.id);
  };
  for (const group of groups) {
    const window: WindowNode = {
      id: `ot-${++next}`,
      type: 'window',
      parentId: ROOT_ID,
      children: [],
      chromeWindowId: null,
      createdAt: now,
      ...(group.name ? { name: group.name } : {}),
    };
    add(window);
    placeEntries<NodeId>(group.entries, (entry, parent) => {
      const id: NodeId = `ot-${++next}`;
      const parentId = parent ?? window.id;
      if (!isOneTabLink(entry)) {
        add({ id, type: 'note', parentId, children: [], text: entry.text });
        return id;
      }
      add({
        id,
        type: 'tab',
        parentId,
        children: [],
        chromeTabId: null,
        url: entry.url,
        title: entry.title || entry.url,
        pinned: false,
        active: false,
        ...(entry.note ? { note: entry.note } : {}),
      });
      return id;
    });
  }
  return {
    backup: { format: BACKUP_FORMAT, version: BACKUP_VERSION, createdAt: now, nodes },
    skipped,
  };
}

/**
 * Walks a group's entries with the parent each goes into (undefined: the window): a tab one
 * level deeper than the tab before it goes below that tab, at most one level at a time; a
 * note goes into the window and ends any nesting. `place` returns the entry's own id.
 */
function placeEntries<Id>(
  entries: OneTabEntry[],
  place: (entry: OneTabEntry, parent: Id | undefined) => Id,
): void {
  const path: Id[] = [];
  for (const entry of entries) {
    if (!isOneTabLink(entry)) {
      place(entry, undefined);
      path.length = 0;
      continue;
    }
    const depth = Math.min(entry.depth ?? 0, path.length);
    path.length = depth;
    path.push(place(entry, path[depth - 1]));
  }
}

/** OneTab's text as a backup to import: a saved window per group. */
export function convertOneTab(
  text: string,
  now = Date.now(),
  options: ImportOptions = {},
): OneTabImport {
  return oneTabBackup(parseOneTab(text, options), now);
}

/** OneTab's text as items to paste, a saved window per group, and the lines left out. */
export function oneTabItems(
  text: string,
  options: ImportOptions = {},
): { items: PastedItem[]; skipped: number } {
  const { groups, skipped } = parseOneTab(text, options);
  const items = groups.map((group): PastedItem => {
    const window: PastedItem = {
      kind: 'window',
      ...(group.name ? { text: group.name } : {}),
      children: [],
    };
    placeEntries<PastedItem>(group.entries, (entry, parent) => {
      const item: PastedItem = isOneTabLink(entry)
        ? {
            kind: 'tab',
            url: entry.url,
            text: entry.title || entry.url,
            ...(entry.note ? { note: entry.note } : {}),
            children: [],
          }
        : { kind: 'note', text: entry.text, children: [] };
      (parent ?? window).children.push(item);
      return item;
    });
    return window;
  });
  return { items, skipped };
}
