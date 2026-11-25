import { browser } from 'wxt/browser';
import { browserPageUrl, openableUrl } from './tree/openable';

/** Path of the page that stands in for a tab the browser would not open. */
export const PLACEHOLDER_PAGE_PATH = '/placeholder.html';

/**
 * `unsafe`: an address Tab-Bat does not open by itself (see `openableUrl`); `browser-page`: the
 * same for one of the browser's own pages, which the page names as such.
 */
export type PlaceholderReason = 'file-access' | 'blocked' | 'unsafe' | 'browser-page';

/** Why an address that Tab-Bat does not open by itself stands as a placeholder page. */
export function notOpenedReason(url: string): PlaceholderReason {
  return browserPageUrl(url) ? 'browser-page' : 'unsafe';
}

/**
 * The reason the placeholder page shows for its address. The page's own parameters are not
 * believed: a saved tab from a file, a share code or another device may carry a ready-made
 * placeholder address, and Tab-Bat opens its own pages by itself. An address Tab-Bat does not
 * open by itself is named so whatever reason is given; "allow file access" only for a local
 * file; any other reason for an address that does open is "the browser refused it".
 */
export function shownReason(
  url: string,
  claimed: string | null,
  origin: string,
): PlaceholderReason {
  if (!openableUrl(url, origin)) return notOpenedReason(url);
  // Parses: `openableUrl` takes only addresses that do.
  if (claimed === 'file-access' && new URL(url).protocol === 'file:') return 'file-access';
  return 'blocked';
}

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
