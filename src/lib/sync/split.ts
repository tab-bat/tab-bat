/**
 * A file too large for a storage location, written in parts: a snapshot or a daily backup
 * that the place refuses whole. Only such a file is split; one that fits stays one file in
 * its old format, so that older versions keep reading it.
 *
 * The parts are pieces of the file's text as it would be written whole (sealed and packed
 * as ever), each named and checked by its SHA-256. The file at the usual path then only
 * lists them, in a format version older versions refuse: none of them takes a part for the
 * whole. Parts go first, the list last; a reader that misses a part, or finds one that is
 * not what the list says, has no file at all (never a part of it).
 *
 * Everything here is pure; the place comes in as `put` and `get`.
 */
import { MAX_JOINED_CHARS, MAX_PART_CHARS, MAX_PARTS } from '../limits';
import { isRecord } from '../guards';

/** Where parts go, and what the file at the usual path says, for one kind of file. */
export interface PartLayout {
  /** The path of a part, from its place in the order and its digest. */
  partPath(index: number, digest: string): string;
  /** The text of the file that lists the parts, from their digests in order. */
  head(digests: string[]): string;
  /** Made before the first part is written (its folder, where a place needs one). */
  prepare?(): Promise<void>;
}

/** What `putFitting` needs of a place. */
export interface FittingStore {
  put(path: string, text: string): Promise<void>;
  /** The largest file the place takes, in bytes, when it says; undefined when not known. */
  fileLimit?(): Promise<number | undefined>;
}

/** Why a file in parts cannot be read: a part not there, or not what the list says. */
export class PartsUnreadable extends Error {
  constructor(readonly reason: 'missing' | 'damaged') {
    super(`parts-${reason}`);
  }
}

/** The length of a text in UTF-8, as a place counts a file. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * A text in pieces of at most `size` characters, in order. A character made of two (outside
 * the BMP, an emoji in a device's name) is never cut in two: a piece with half of one would
 * not come back the same from a place that stores UTF-8.
 */
export function splitText(text: string, size: number): string[] {
  const step = Math.max(2, Math.floor(size));
  const pieces: string[] = [];
  let at = 0;
  while (at < text.length) {
    let end = Math.min(text.length, at + step);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
    pieces.push(text.slice(at, end));
    at = end;
  }
  return pieces;
}

/** The SHA-256 of a text's UTF-8, in hex: the name and the check of a part. */
export async function digestOf(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const DIGEST = /^[0-9a-f]{64}$/;

/** A list of parts as a file names them: digests, at least two, not more than `MAX_PARTS`. */
export function isPartList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.length <= MAX_PARTS &&
    value.every((digest) => typeof digest === 'string' && DIGEST.test(digest))
  );
}

/** Whether a place refused a request as too large (HTTP 413). */
export function refusedAsTooLarge(error: unknown): boolean {
  return isRecord(error) && (error as { status?: unknown }).status === 413;
}

/**
 * Characters of a part for a place that takes `limit` bytes per file: at most three bytes a
 * character, so that a part fits whatever it holds.
 */
export function partChars(limit: number | undefined): number {
  return limit === undefined
    ? MAX_PART_CHARS
    : Math.max(2, Math.min(MAX_PART_CHARS, Math.floor(limit / 3)));
}

/**
 * Writes a text at `path`: whole when the place takes it, else in parts (`layout`). Whole is
 * tried unless the place said it takes less; a place that refuses it as too large (413) gets
 * the parts. Gives the parts' digests when it split, undefined when it wrote the text whole.
 * The parts of an earlier file are not touched: the caller removes them once this one is
 * complete.
 */
export async function putFitting(
  store: FittingStore,
  path: string,
  text: string,
  layout: PartLayout,
): Promise<string[] | undefined> {
  // ignore: the place says nothing now: the text is tried whole, a refusal splits it.
  const limit = await store.fileLimit?.().catch(() => undefined);
  if (limit === undefined || utf8Length(text) <= limit) {
    try {
      await store.put(path, text);
      return undefined;
    } catch (error) {
      if (!refusedAsTooLarge(error)) throw error;
    }
  }
  // At least two: a place that refused the whole takes no part as large as it.
  const pieces = splitText(text, Math.min(partChars(limit), Math.ceil(text.length / 2)));
  // More than any reader takes: refused as the place would refuse it (said as "too large").
  if (pieces.length > MAX_PARTS) throw Object.assign(new Error('PUT: 413'), { status: 413 });
  const digests = await Promise.all(pieces.map(digestOf));
  await layout.prepare?.();
  for (const [index, piece] of pieces.entries()) {
    await store.put(layout.partPath(index, digests[index]!), piece);
  }
  // The list last: until it is there, the earlier file stands as it was.
  await store.put(path, layout.head(digests));
  return digests;
}

/**
 * The whole text of a file in parts, read with `get` (by place in the order and digest).
 * Throws `PartsUnreadable` when one is not there, or not what the list says: no part of a
 * file is ever used without the rest.
 */
export async function joinParts(
  digests: readonly string[],
  get: (index: number, digest: string) => Promise<string | undefined>,
): Promise<string> {
  const pieces: string[] = [];
  let chars = 0;
  for (const [index, digest] of digests.entries()) {
    const piece = await get(index, digest);
    if (piece === undefined) throw new PartsUnreadable('missing');
    chars += piece.length;
    if (chars > MAX_JOINED_CHARS) throw new PartsUnreadable('damaged');
    if ((await digestOf(piece)) !== digest) throw new PartsUnreadable('damaged');
    pieces.push(piece);
  }
  return pieces.join('');
}

/**
 * Parts handed in as texts (picked files), found by their digests whatever their names: a
 * getter for `joinParts`. At most `MAX_PARTS` texts are looked at.
 */
export async function partsByDigest(
  texts: readonly string[],
): Promise<(index: number, digest: string) => Promise<string | undefined>> {
  const found = new Map<string, string>();
  for (const text of texts.slice(0, MAX_PARTS)) found.set(await digestOf(text), text);
  return (_index, digest) => Promise.resolve(found.get(digest));
}
