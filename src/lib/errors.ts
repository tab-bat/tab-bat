/**
 * Errors as the user reads them: what happened and what to do next, never the raw
 * text of `fetch` or a code meant for the program. Errors cross from the background as
 * text, so the text is what is looked at.
 */
import { t } from './i18n';

/** The codes Tab-Bat itself throws, each with its text (a test checks that). */
export const ERROR_CODES = [
  'no-place',
  'not-an-invite',
  'gone',
  'no-key',
  'newer',
  'needs-key',
  'wrong-key',
  'damaged',
  'listing-incomplete',
  'listing-too-large',
  'old-format',
  'join-older',
  'places-left',
  'no-answer',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

const CODE_TEXT: Record<ErrorCode, () => string> = {
  'no-place': () => t.errors.noPlace,
  'not-an-invite': () => t.errors.notAnInvite,
  gone: () => t.errors.gone,
  'no-key': () => t.errors.noKey,
  newer: () => t.errors.newer,
  'needs-key': () => t.errors.needsKey,
  'wrong-key': () => t.errors.wrongKey,
  damaged: () => t.errors.damaged,
  'listing-incomplete': () => t.errors.listingIncomplete,
  'listing-too-large': () => t.errors.listingTooLarge,
  'old-format': () => t.errors.oldFormat,
  'join-older': () => t.errors.joinOlder,
  'places-left': () => t.errors.placesLeft,
  // The background did not answer a request (it was stopping or starting).
  'no-answer': () => t.options.syncNotRunning,
};

/** A text the user can act on, for any error or error text. */
export function explainError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error ?? '');
  const name = error instanceof Error ? error.name : '';
  const code = text.trim() as ErrorCode;
  if (Object.hasOwn(CODE_TEXT, code)) return CODE_TEXT[code]();
  // "server-version 2": the server answered with a protocol this version does not know.
  if (code.startsWith('server-version')) return t.errors.serverVersion;
  if (name === 'TimeoutError' || /timed? ?out|zeitüberschreitung/i.test(text)) {
    return t.errors.timeout;
  }
  // Chrome, Firefox and Safari say "no network" each in their own words.
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(text)) {
    return t.errors.unreachable;
  }
  // "PUT x: 401 Unauthorized" (WebDAV), "GET /v1/list: 401" (server).
  const status = Number(/:\s(\d{3})\b/.exec(text)?.[1] ?? NaN);
  if (status === 401 || status === 403) return t.errors.login;
  if (status === 404) return t.errors.notFound;
  if (status === 413) return t.errors.tooLarge;
  if (status === 507) return t.errors.full;
  if (status >= 500 && status < 600) return t.errors.server;
  // Already written for people (Tab-Bat's own texts end like a sentence).
  if (/\s\S+\s.*[.!?…]$/.test(text.trim())) return text.trim();
  return t.errors.unexpected(text.slice(0, 120) || name || '?');
}
