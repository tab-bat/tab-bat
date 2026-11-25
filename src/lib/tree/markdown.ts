import { isRecord } from '../guards';
import { t } from '../i18n';
import { MAX_BACKUP_NODES, MAX_DEPTH, MAX_TEXT_LENGTH } from '../limits';
import { autoWindowLabel, tabsOf } from './labels';
import { SECTION_COLORS, ROOT_ID, type NodeId, type SectionColor, type TreeNode } from './types';

type Nodes = ReadonlyMap<NodeId, TreeNode>;

/**
 * Copy and paste as Markdown, so that a copied part of the tree reads well anywhere and
 * can be pasted back:
 *
 *     # Section                 a separator on the top level, with its text
 *     ---                       a separator on the top level without text
 *     ## Window name            a window; an unnamed one shows its label in italics
 *     - [Title](address)        a tab; nested items are its children
 *     - [Title](address) — Note a tab with a note on it
 *     - Text                    a note (further lines indented below it)
 *     - --- Text                a separator inside a window
 *     - **Group**               a tab group
 *     > Text                    a note on the top level (a paragraph inside a window)
 *
 * Favicons, pinning and colours do not come along. Markdown is for reading; pasting it back
 * keeps every text, but not always the shape (decided to leave so): a note on a tab
 * over several lines comes back as notes, a note with an empty line as nested notes, a
 * window name in italics as an unnamed window, an address with `%20` instead of spaces.
 * For an exact copy there is the Tab-Bat file (export).
 */
export interface PastedItem {
  kind: 'window' | 'tab' | 'note' | 'separator' | 'group';
  /** Window name, group title, separator or note text, tab title. */
  text?: string;
  url?: string;
  /** The note on a tab. */
  note?: string;
  /** A separator from a heading or a line on its own: a section on the top level. */
  section?: boolean;
  /** From a code: a pinned tab, the colour of a group or separator. */
  pinned?: boolean;
  color?: SectionColor;
  children: PastedItem[];
}

const KINDS = new Set<string>(['window', 'tab', 'note', 'separator', 'group']);
const COLORS = new Set<string>(SECTION_COLORS);
/** A text as it may be kept: cut to `MAX_TEXT_LENGTH`; anything else is none. */
const textOf = (value: unknown) =>
  typeof value === 'string' ? value.slice(0, MAX_TEXT_LENGTH) : undefined;

/** One item without what is below it, of a known kind with fields of the right type. */
function cleanItem(raw: unknown): PastedItem | undefined {
  if (!isRecord(raw)) return undefined;
  const kind = raw.kind;
  if (typeof kind !== 'string' || !KINDS.has(kind)) return undefined;
  const url = textOf(raw.url);
  if (kind === 'tab' && !url) return undefined;
  const text = textOf(raw.text);
  const note = textOf(raw.note);
  const color = textOf(raw.color);
  return {
    kind: kind as PastedItem['kind'],
    ...(text !== undefined ? { text } : {}),
    ...(url ? { url } : {}),
    ...(note ? { note } : {}),
    ...(raw.section === true ? { section: true } : {}),
    ...(raw.pinned === true ? { pinned: true } : {}),
    ...(color && COLORS.has(color) ? { color: color as SectionColor } : {}),
    children: [],
  };
}

/**
 * Items to paste as they may be: of a known kind, texts cut to `MAX_TEXT_LENGTH`, at most
 * `MAX_BACKUP_NODES` in all (the rest is left out), none deeper than `MAX_DEPTH` (deeper ones
 * are lifted to that depth, after the item they hung below). `accept` can refuse an item,
 * with what is below it. A loop, not recursion: items come from a code, a drop, the
 * clipboard or a view's message, and could be nested a hundred thousand deep.
 */
export function cleanItems(
  raw: unknown,
  accept: (item: PastedItem) => boolean = () => true,
): PastedItem[] {
  const top: PastedItem[] = [];
  if (!Array.isArray(raw)) return top;
  const work = raw.map((value: unknown) => ({ value, into: top, depth: 1 })).reverse();
  for (let count = 0; work.length > 0 && count < MAX_BACKUP_NODES;) {
    const { value, into, depth } = work.pop()!;
    const item = cleanItem(value);
    if (!item || !accept(item)) continue;
    count++;
    into.push(item);
    const children = (value as { children?: unknown }).children;
    if (!Array.isArray(children)) continue;
    const below = depth < MAX_DEPTH;
    for (let i = children.length - 1; i >= 0; i--) {
      work.push({
        value: children[i],
        into: below ? item.children : into,
        depth: below ? depth + 1 : depth,
      });
    }
  }
  return top;
}

const escapeTitle = (text: string) => text.replace(/([\\[\]])/g, '\\$1');
const escapeUrl = (url: string) =>
  url.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
/** Text that would read as something else starts with a backslash. */
const escapeText = (text: string) =>
  /^(-{3}|\*\*|\[|#|\\|<?[a-z][a-z0-9+.-]*:\S)/i.test(text) ? `\\${text}` : text;

/** The given nodes (with everything below them) as Markdown, in the given order. */
export function toMarkdown(nodes: Nodes, ids: NodeId[]): string {
  const blocks: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length > 0) blocks.push(list.join('\n'));
    list = [];
  };

  const item = (id: NodeId, depth: number) => {
    const node = nodes.get(id);
    if (!node) return;
    const indent = '  '.repeat(depth);
    if (node.type === 'tab') {
      const note = node.note ? ` — ${node.note}` : '';
      list.push(
        `${indent}- [${escapeTitle(node.title || node.url)}](${escapeUrl(node.url)})${note}`,
      );
    } else if (node.type === 'note') {
      const [first = '', ...rest] = node.text.split('\n');
      list.push(`${indent}- ${escapeText(first)}`);
      for (const line of rest) list.push(`${indent}  ${line}`);
    } else if (node.type === 'separator') {
      list.push(`${indent}- ---${node.text ? ` ${node.text}` : ''}`);
    } else if (node.type === 'group') {
      list.push(`${indent}- **${node.title || t.background.group}**`);
    } else if (node.type === 'window') {
      // A window below the top level cannot happen; keep its contents anyway.
      list.push(`${indent}- **${node.name ?? t.background.window}**`);
    }
    for (const childId of node.children) item(childId, depth + 1);
  };

  for (const id of ids) {
    const node = nodes.get(id);
    if (!node || node.type === 'root') continue;
    if (node.type === 'window') {
      flush();
      const label = node.name ?? `*${autoWindowLabel(tabsOf(nodes, id), 'active-tab')}*`;
      list.push(`## ${label}`);
      for (const childId of node.children) item(childId, 0);
      flush();
    } else if (node.type === 'separator' && node.parentId === ROOT_ID) {
      flush();
      blocks.push(node.text ? `# ${node.text}` : '---');
    } else if (node.type === 'note' && node.parentId === ROOT_ID) {
      flush();
      blocks.push(
        node.text
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n'),
      );
      if (node.children.length > 0) {
        for (const childId of node.children) item(childId, 0);
        flush();
      }
    } else {
      item(id, 0);
    }
  }
  flush();
  return blocks.join('\n\n') + '\n';
}

const LINK = /^\[((?:\\.|[^\]\\])*)\]\(\s*<?([^\s)>]+)>?\s*\)/;
const BARE_URL = /^<?((?:https?|file|ftp|chrome|edge|about):[^\s>]+)>?$/i;

const unescape = (text: string) => text.replace(/\\(.)/g, '$1');
const decodeUrl = (url: string) => url.replace(/%28/gi, '(').replace(/%29/gi, ')');

/** What a list item or line stands for. */
function parseItem(content: string): PastedItem {
  const link = LINK.exec(content);
  if (link) {
    const url = decodeUrl(link[2]!);
    const note = /^\s+—\s+(.+)$/.exec(content.slice(link[0].length))?.[1];
    return {
      kind: 'tab',
      url,
      text: unescape(link[1]!) || url,
      ...(note ? { note } : {}),
      children: [],
    };
  }
  const bare = BARE_URL.exec(content);
  if (bare) return { kind: 'tab', url: bare[1]!, text: bare[1]!, children: [] };
  const separator = /^-{3,}\s*(.*)$/.exec(content);
  if (separator) return { kind: 'separator', text: separator[1] || undefined, children: [] };
  const group = /^\*\*(.+)\*\*$/.exec(content);
  if (group) return { kind: 'group', text: group[1], children: [] };
  return {
    kind: 'note',
    text: content.startsWith('\\') ? content.slice(1) : content,
    children: [],
  };
}

/** Reads Markdown (or a plain list of addresses) into items to paste; see `PastedItem`. */
export function parseMarkdown(markdown: string): PastedItem[] {
  const top: PastedItem[] = [];
  let window: PastedItem | undefined;
  let stack: { indent: number; item: PastedItem }[] = [];
  /** The note that further indented lines continue, and its indentation. */
  let note: { item: PastedItem; indent: number } | undefined;

  const addTopLevel = (item: PastedItem) => (window ? window.children.push(item) : top.push(item));

  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\t/g, '    ');
    if (!line.trim()) {
      note = undefined;
      continue;
    }
    const indent = line.length - line.trimStart().length;
    const heading = /^(#{1,6})\s*(.*?)\s*#*$/.exec(line);
    if (heading && indent === 0) {
      const text = heading[2]!;
      stack = [];
      note = undefined;
      if (heading[1]!.length === 1) {
        window = undefined;
        top.push({ kind: 'separator', text: text || undefined, section: true, children: [] });
      } else {
        // An italic heading is the label of an unnamed window.
        const unnamed = !text || /^\*[^*].*\*$|^_.*_$/.test(text);
        window = {
          kind: 'window',
          text: unnamed ? undefined : text.replace(/^\*\*(.*)\*\*$/, '$1'),
          children: [],
        };
        top.push(window);
      }
      continue;
    }
    if (indent === 0 && /^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      window = undefined;
      stack = [];
      note = undefined;
      top.push({ kind: 'separator', section: true, children: [] });
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote && indent === 0) {
      // A note on the top level; following quoted lines continue it.
      window = undefined;
      stack = [];
      if (note && top.at(-1) === note.item && note.indent === -2) {
        note.item.text = `${note.item.text}\n${quote[1]}`;
      } else {
        const item: PastedItem = { kind: 'note', text: quote[1]!, children: [] };
        top.push(item);
        note = { item, indent: -2 };
      }
      continue;
    }
    const listItem = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (listItem) {
      while (stack.length > 0 && stack.at(-1)!.indent >= indent) stack.pop();
      const item = parseItem(listItem[1]!.trim());
      const parent = stack.at(-1)?.item;
      if (parent) parent.children.push(item);
      else addTopLevel(item);
      stack.push({ indent, item });
      note = item.kind === 'note' ? { item, indent } : undefined;
      continue;
    }
    if (note && (indent > note.indent || stack.length === 0)) {
      // A further line of the note above.
      note.item.text = `${note.item.text}\n${line.trim()}`;
      continue;
    }
    const item = parseItem(line.trim());
    const parent = indent > 0 ? stack.at(-1)?.item : undefined;
    if (parent) parent.children.push(item);
    else addTopLevel(item);
    if (indent === 0) stack = [];
    note = item.kind === 'note' ? { item, indent: stack.length > 0 ? indent : -1 } : undefined;
  }
  // Indented one step more per line, a paste can nest as deep as it has lines.
  return cleanItems(top);
}
