/**
 * Links dragged into the tree from outside: from a web page, the address bar or
 * another program. They become tabs at the drop mark: open ones in a window that is open
 * in the browser, saved ones elsewhere. What the drop carries is read here.
 */
import type { PastedItem } from './markdown';
import { windowOf } from './rules';
import type { NodeId, TreeNode } from './types';

/** What a drop carries, by type; only what was there. */
export interface DroppedData {
  /** `text/uri-list`: one address per line, `#` starts a comment. */
  uriList?: string;
  /** `text/x-moz-url` (Firefox): address and title, line by line. */
  mozUrl?: string;
  /** `text/html`: a link's text, as the title. */
  html?: string;
  /** `text/plain`: an address on its own. */
  plain?: string;
}

/** The types a drop of links can carry, to accept a drag before its data can be read. */
export const LINK_TYPES = ['text/uri-list', 'text/x-moz-url', 'text/plain'];

/** Only addresses of web pages and files: nothing that runs code or tricks. */
export function droppableUrl(url: string): boolean {
  try {
    return ['http:', 'https:', 'file:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code.startsWith('#')) {
      const value =
        code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(value) ? String.fromCodePoint(value) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** The texts of the links in a piece of HTML, by address. */
function linkTitles(html: string): Map<string, string> {
  const titles = new Map<string, string>();
  for (const match of html.matchAll(/<a\s[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = decodeEntities(match[2]!);
    const text = decodeEntities(match[3]!.replace(/<[^>]*>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (text && !titles.has(url)) titles.set(url, text);
  }
  return titles;
}

/** The links of a drop as saved tabs, each address once, in their order. */
export function droppedLinks(data: DroppedData): PastedItem[] {
  const links: { url: string; title?: string }[] = [];
  if (data.mozUrl) {
    const lines = data.mozUrl.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 2) {
      const url = lines[i]!.trim();
      if (url) links.push({ url, title: lines[i + 1]?.trim() || undefined });
    }
  } else if (data.uriList) {
    for (const line of data.uriList.split(/\r?\n/)) {
      const url = line.trim();
      if (url && !url.startsWith('#')) links.push({ url });
    }
  } else if (data.plain) {
    // Plain text only when it is addresses, one per line.
    const lines = data.plain
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length > 0 && lines.every(droppableUrl)) for (const url of lines) links.push({ url });
  }
  const titles = data.html ? linkTitles(data.html) : new Map<string, string>();
  const seen = new Set<string>();
  const items: PastedItem[] = [];
  for (const { url, title } of links) {
    if (!droppableUrl(url) || seen.has(url)) continue;
    seen.add(url);
    const text = title && title !== url ? title : titles.get(url);
    items.push({ kind: 'tab', url, text: text || url, children: [] });
  }
  return items;
}

/**
 * Which of the entries a drop just added open in the browser: the tabs in a window that is
 * open there. More than `limit` (0: no limit) open none; they stay saved, as a big drop
 * should not flood the window.
 */
export function droppedTabsToOpen(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  added: readonly NodeId[],
  limit: number,
): NodeId[] {
  const tabs = added.filter((id) => {
    const node = nodes.get(id);
    return (
      node?.type === 'tab' &&
      node.chromeTabId === null &&
      (windowOf(nodes, id)?.chromeWindowId ?? null) !== null
    );
  });
  return limit > 0 && tabs.length > limit ? [] : tabs;
}
