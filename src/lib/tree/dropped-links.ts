/**
 * Links dragged into the tree from outside: from a web page, the address bar or
 * another program. They become tabs at the drop mark: open ones in a window that is open
 * in the browser, saved ones elsewhere. What the drop carries is read here.
 */
import { decodeEntities, forwardSearch, stripTags } from '../html-entities';
import { MAX_DROP_HTML_LENGTH } from '../limits';
import { cleanItems, type PastedItem } from './markdown';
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
    // ignore: not an address: not dropped.
    return false;
  }
}

/** The texts of the links in a piece of HTML, by address. */
function linkTitles(html: string): Map<string, string> {
  const titles = new Map<string, string>();
  // The page a link is dragged from writes this HTML: read only a sensible amount, and in
  // one pass (a pattern over the whole text took seconds for a few kilobytes made for it).
  if (html.length > MAX_DROP_HTML_LENGTH) return titles;
  const nextTagEnd = forwardSearch(html, />/g);
  const nextClose = forwardSearch(html, /<\/a\s*>/gi);
  const opening = /<a\s/gi;
  for (let open = opening.exec(html); open; open = opening.exec(html)) {
    const tagEnd = nextTagEnd(open.index);
    if (!tagEnd) break;
    const close = nextClose(tagEnd.index);
    if (!close) break;
    const url = hrefOf(html.slice(open.index, tagEnd.index));
    const text = decodeEntities(stripTags(html.slice(tagEnd.index + 1, close.index)))
      .replace(/\s+/g, ' ')
      .trim();
    if (url !== undefined && text && !titles.has(url)) titles.set(url, text);
    opening.lastIndex = close.index + close[0].length;
  }
  return titles;
}

/** The address of a link's opening tag, by its first `href` in quotes. */
function hrefOf(tag: string): string | undefined {
  const name = /\shref\s*=\s*/i.exec(tag);
  if (!name) return undefined;
  const at = name.index + name[0].length;
  const quote = tag[at];
  if (quote !== '"' && quote !== "'") return undefined;
  const end = tag.indexOf(quote, at + 1);
  return end === -1 ? undefined : decodeEntities(tag.slice(at + 1, end));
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
  // A drop of a long list of addresses: no more than a paste may hold.
  return cleanItems(items);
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
