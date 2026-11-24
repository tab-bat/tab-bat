/**
 * Entries as a code to pass on: the structure (windows, groups, nesting, notes,
 * names) packed and in Base64, `TBW1-…`. Not readable at a glance, but not encrypted
 * either: whoever has the code sees the addresses. Pasting it into Tab-Bat adds the entries
 * as saved ones, as pasting Markdown does.
 */
import { fromBase64, gunzipText, gzipText, toBase64 } from '../sync/format';
import type { PastedItem } from './markdown';
import { ROOT_ID, SECTION_COLORS, type NodeId, type TreeNode } from './types';
import { isRecord } from '../guards';
import { browserPageUrl, openableUrl } from './openable';

const PREFIX = 'TBW1-';

/** The given nodes (with everything below them) as items, as pasting takes them. */
export function toItems(
  nodes: ReadonlyMap<NodeId, TreeNode>,
  ids: readonly NodeId[],
): PastedItem[] {
  const item = (id: NodeId): PastedItem | undefined => {
    const node = nodes.get(id);
    if (!node || node.type === 'root') return undefined;
    const children = node.children.flatMap((child) => item(child) ?? []);
    switch (node.type) {
      case 'window':
        return { kind: 'window', ...(node.name ? { text: node.name } : {}), children };
      case 'tab':
        return {
          kind: 'tab',
          url: node.url,
          text: node.title || node.url,
          ...(node.note ? { note: node.note } : {}),
          ...(node.pinned ? { pinned: true } : {}),
          children,
        };
      case 'group':
        return {
          kind: 'group',
          ...(node.title ? { text: node.title } : {}),
          color: node.color,
          children,
        };
      case 'separator':
        return {
          kind: 'separator',
          ...(node.text ? { text: node.text } : {}),
          ...(node.color ? { color: node.color } : {}),
          ...(node.parentId === ROOT_ID ? { section: true } : {}),
          children,
        };
      case 'note':
        return { kind: 'note', text: node.text, children };
    }
  };
  return ids.flatMap((id) => item(id) ?? []);
}

export async function encodeShareCode(items: PastedItem[]): Promise<string> {
  return PREFIX + toBase64(await gzipText(JSON.stringify({ v: 1, items })));
}

/** Whether a text looks like such a code (pasting decides from this, before decoding). */
export function isShareCode(text: string): boolean {
  return text.trim().startsWith(PREFIX);
}

/** The items of a code; undefined if it is none or damaged. */
export async function decodeShareCode(text: string): Promise<PastedItem[] | undefined> {
  if (!isShareCode(text)) return undefined;
  try {
    const json = await gunzipText(fromBase64(text.trim().slice(PREFIX.length).replace(/\s+/g, '')));
    const data: unknown = JSON.parse(json);
    if (!isRecord(data) || data.v !== 1 || !Array.isArray(data.items)) return undefined;
    return data.items.flatMap((item) => clean(item) ?? []);
  } catch {
    // ignore: not a code or damaged: nothing to paste.
    return undefined;
  }
}

const KINDS = new Set(['window', 'tab', 'note', 'separator', 'group']);
const COLORS = new Set<string>(SECTION_COLORS);
const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** Only what pasting knows, of the right kinds: a code may come from anywhere. */
function clean(raw: unknown): PastedItem | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const item = raw as Record<string, unknown>;
  const kind = text(item.kind);
  if (!kind || !KINDS.has(kind)) return undefined;
  const url = text(item.url);
  if (kind === 'tab' && !url) return undefined;
  // Only addresses Tab-Bat would open by itself, or the browser's own pages (which open
  // through the placeholder page): by the scheme the browser reads, so that `java	script:`
  // is found too.
  if (url && !openableUrl(url) && !browserPageUrl(url)) return undefined;
  const color = text(item.color);
  const children = Array.isArray(item.children)
    ? item.children.flatMap((child) => clean(child) ?? [])
    : [];
  return {
    kind: kind as PastedItem['kind'],
    ...(text(item.text) !== undefined ? { text: text(item.text) } : {}),
    ...(url ? { url } : {}),
    ...(text(item.note) ? { note: text(item.note) } : {}),
    ...(item.section === true ? { section: true } : {}),
    ...(item.pinned === true ? { pinned: true } : {}),
    ...(color && COLORS.has(color) ? { color: color as PastedItem['color'] } : {}),
    children,
  };
}
