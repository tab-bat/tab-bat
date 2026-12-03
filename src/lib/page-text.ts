/**
 * The text of pages, for the search (stage 3). Only when the user switched it on and
 * granted access to all pages and `scripting` (`pageTextAccess`); read from tabs as they
 * finish loading, kept locally in a database of its own, by address, and deleted when the
 * option is switched off.
 */

import { isWebUrl } from './tree/openable';
import type { TreeNode } from './tree/types';

const DB_NAME = 'tab-bat-page-text';
const STORE = 'pages';
/** How much of a page is kept at most (about 10 KB): enough for the words that matter. */
export const PAGE_TEXT_MAX = 5000;

interface PageText {
  url: string;
  text: string;
  at: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'url' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function savePageText(url: string, text: string): Promise<void> {
  await run('readwrite', (store) => store.put({ url, text, at: Date.now() } satisfies PageText));
}

/** All page texts by address. */
export async function loadPageTexts(): Promise<Map<string, string>> {
  const all = (await run('readonly', (store) => store.getAll())) as PageText[];
  return new Map(all.map((page) => [page.url, page.text]));
}

/** How many pages are kept and about how much room their text takes. */
export async function pageTextSize(): Promise<{ pages: number; bytes: number }> {
  const all = (await run('readonly', (store) => store.getAll())) as PageText[];
  return {
    pages: all.length,
    // Text is kept as UTF-16: two bytes a character.
    bytes: all.reduce((sum, page) => sum + (page.url.length + page.text.length) * 2, 0),
  };
}

/**
 * Drops the text of pages that are no longer in the tree (or only in a private list, see
 * `pageTextAddresses`). Returns how many went.
 */
export function prunePageTexts(keep: ReadonlySet<string>): Promise<number> {
  return dropPageTexts((url) => !keep.has(url));
}

/** Drops the text of the pages `drop` names. Returns how many went. */
export async function dropPageTexts(drop: (url: string) => boolean): Promise<number> {
  const db = await open();
  let removed = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');
      const request = transaction.objectStore(STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (drop(cursor.key as string)) {
          cursor.delete();
          removed++;
        }
        cursor.continue();
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
  return removed;
}

export async function clearPageTexts(): Promise<void> {
  await run('readwrite', (store) => store.clear());
}

/**
 * Whether the text of a tab's page may be read and kept: only of a tab the tree knows, in
 * a list that is not kept private (`isPrivate`: the private windows and every private list,
 * also one whose windows are normal windows). A tab not known is not read: where it
 * belongs is not known.
 */
export function pageTextAllowed(
  tab: TreeNode | undefined,
  isPrivate: (node: TreeNode) => boolean,
): boolean {
  return tab !== undefined && tab.type === 'tab' && !isPrivate(tab);
}

/**
 * The addresses of the tree's tabs, for the page texts: `kept` are those of tabs in normal
 * lists (their text stays), `private` those of tabs in lists kept private (their text
 * goes, whoever read it, when a list becomes private).
 */
export function pageTextAddresses(
  nodes: Iterable<TreeNode>,
  isPrivate: (node: TreeNode) => boolean,
): { kept: Set<string>; private: Set<string> } {
  const kept = new Set<string>();
  const hidden = new Set<string>();
  for (const node of nodes) {
    if (node.type === 'tab') (isPrivate(node) ? hidden : kept).add(node.url);
  }
  return { kept, private: hidden };
}

/**
 * Reads the text of every open page (the search was switched on), one after the other;
 * never one of a private window. `read` leaves out the tabs of private lists.
 */
export async function readOpenPages(
  openTabs: () => Promise<{ id?: number; url?: string; incognito: boolean }[]>,
  read: (tabId: number, url: string | undefined) => Promise<void>,
): Promise<void> {
  for (const tab of await openTabs()) {
    if (!tab.incognito && tab.id !== undefined) await read(tab.id, tab.url);
  }
}

/** Whether a page can be read at all: web pages only, not the browser's own. */
export function readablePage(url: string | undefined): boolean {
  return url !== undefined && isWebUrl(url);
}

/**
 * Runs in the page (so everything it needs is inside it). Like search engines: what the
 * page says about itself first (description, Open Graph, structured data, headings); only
 * if that is little, the beginning of its visible text as well.
 */
export function extractPageText(max: number): string {
  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
  const parts: string[] = [];
  for (const selector of [
    'meta[name="description"]',
    'meta[property="og:title"]',
    'meta[property="og:description"]',
    'meta[name="twitter:description"]',
    'meta[name="keywords"]',
  ]) {
    parts.push(document.querySelector(selector)?.getAttribute('content') ?? '');
  }
  const visit = (item: unknown): void => {
    if (Array.isArray(item)) return item.forEach(visit);
    if (!item || typeof item !== 'object') return;
    const record = item as Record<string, unknown>;
    for (const key of ['headline', 'name', 'description', 'keywords', 'articleSection'] as const) {
      const value = record[key];
      if (typeof value === 'string') parts.push(value);
      else if (Array.isArray(value))
        parts.push(value.filter((v) => typeof v === 'string').join(' '));
    }
    if (record['@graph']) visit(record['@graph']);
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      visit(JSON.parse(script.textContent ?? ''));
    } catch {
      // ignore: broken structured data: skipped.
    }
  }
  const described = tidy([...new Set(parts.map(tidy).filter(Boolean))].join(' · '));
  const headings = tidy(
    [...document.querySelectorAll('h1, h2')]
      .slice(0, 20)
      .map((heading) => heading.textContent ?? '')
      .join(' · '),
  );
  if (described.length >= 150) return tidy(`${described} · ${headings}`).slice(0, max);
  return tidy(`${described} ${headings} ${document.body?.innerText ?? ''}`).slice(0, max);
}
