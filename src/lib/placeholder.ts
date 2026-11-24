import { browser } from 'wxt/browser';

/** Path of the page that stands in for a tab the browser would not open. */
export const PLACEHOLDER_PAGE_PATH = '/placeholder.html';

/** `unsafe`: an address Tab-Bat does not open by itself (see `openableUrl`). */
export type PlaceholderReason = 'file-access' | 'blocked' | 'unsafe';

/** URL of a placeholder page for a tab that could not be opened. */
export function placeholderUrl(url: string, title: string, reason: PlaceholderReason): string {
  const params = new URLSearchParams({ url, title, reason });
  return `${browser.runtime.getURL(PLACEHOLDER_PAGE_PATH)}?${params}`;
}

/** This extension's own origin, for `openableUrl`. */
export function ownOrigin(): string {
  return browser.runtime.getURL('/').replace(/\/$/, '');
}

/**
 * The tab a placeholder page stands for, or undefined if the URL is not a placeholder.
 * The tree keeps the original URL and title, so the placeholder never replaces them.
 */
export function placeholderTarget(url: string): { url: string; title: string } | undefined {
  const base = browser.runtime.getURL(PLACEHOLDER_PAGE_PATH);
  if (!url.startsWith(base)) return undefined;
  const params = new URL(url).searchParams;
  const original = params.get('url');
  if (!original) return undefined;
  return { url: original, title: params.get('title') || original };
}
