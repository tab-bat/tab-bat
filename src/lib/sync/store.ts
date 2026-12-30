/**
 * Where sync files go: a WebDAV server or a local folder that a sync program
 * (OneDrive, Dropbox, Nextcloud, Syncthing …) carries to the other computers. Both are
 * plain folders of files to the sync engine; paths are relative and use `/`.
 */
import type { ErrorCode } from '../errors';
import { MAX_DOWNLOAD_BYTES } from '../limits';

export interface StoreEntry {
  /** The last part of the path, without a slash. */
  name: string;
  folder: boolean;
  modified?: number;
  /** Changes whenever the file changes (WebDAV's ETag, or date and size). */
  etag?: string;
}

export interface SyncStore {
  /** The text of a file, or undefined if there is none. */
  get(path: string): Promise<string | undefined>;
  put(path: string, text: string): Promise<void>;
  /** Removes a file or a folder with everything in it; nothing happens if there is none. */
  delete(path: string): Promise<void>;
  /** Makes a folder and those above it, where missing. */
  makeFolders(path: string): Promise<void>;
  /** What is in a folder; empty if there is no such folder. */
  list(path: string): Promise<StoreEntry[]>;
  /** A file's date and tag, or undefined if there is none. */
  stat(path: string): Promise<StoreEntry | undefined>;
  /** Moves a folder (with everything in it) to a path that does not exist yet. */
  move(from: string, to: string): Promise<void>;
  /**
   * The largest file the place takes, in bytes, when it says (the Tab-Bat server). Others
   * say nothing: a file is tried whole, and split when refused as too large (`sync/split.ts`).
   */
  fileLimit?(): Promise<number | undefined>;
}

/**
 * The parts of a path. A part that would leave its folder (`.`, `..`) is refused, whatever
 * the caller was given: no path reaches outside the folder set up for the place.
 */
export function pathParts(path: string): string[] {
  const parts = path.split('/');
  if (parts.some((part) => part === '.' || part === '..')) throw new Error('not-a-path');
  return parts;
}

/** Copies a folder with everything in it, file by file (for stores without a move). */
export async function copyFolder(store: SyncStore, from: string, to: string): Promise<void> {
  await store.makeFolders(to);
  for (const entry of await store.list(from)) {
    if (entry.folder) {
      await copyFolder(store, `${from}/${entry.name}`, `${to}/${entry.name}`);
    } else {
      const text = await store.get(`${from}/${entry.name}`);
      if (text !== undefined) await store.put(`${to}/${entry.name}`, text);
    }
  }
}

/** A store seen from a folder inside it: paths are relative to that folder. */
export function within(store: SyncStore, folder: string): SyncStore {
  const base = folder.replace(/^\/+|\/+$/g, '');
  if (!base) return store;
  const at = (path: string) => (path ? `${base}/${path}` : base);
  return {
    get: (path) => store.get(at(path)),
    put: (path, text) => store.put(at(path), text),
    delete: (path) => store.delete(at(path)),
    makeFolders: (path) => store.makeFolders(at(path)),
    list: (path) => store.list(at(path)),
    stat: (path) => store.stat(at(path)),
    move: (from, to) => store.move(at(from), at(to)),
    ...(store.fileLimit ? { fileLimit: () => store.fileLimit!() } : {}),
  };
}

/**
 * Whether a name from a place's listing can be a name in a folder: not empty, not `.` or
 * `..`, without a path separator or a NUL. Names are used to build further paths; one like
 * `..` (an `href` ending in `%2f..`) would point outside the folder listed.
 */
export function isEntryName(name: string): boolean {
  return (
    name !== '' &&
    name !== '.' &&
    name !== '..' &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes(String.fromCharCode(0))
  );
}

/**
 * The text of an answer from a place, at most `limit` bytes. A larger one is refused before
 * it is read whole: a place, or whoever can write there, could otherwise make a device read
 * gigabytes. Refused counts as "damaged" (or as `tooLarge` says), which the caller treats as
 * not read (tried again).
 */
export async function boundedText(
  response: Response,
  limit = MAX_DOWNLOAD_BYTES,
  tooLarge: ErrorCode = 'damaged',
): Promise<string> {
  if (Number(response.headers.get('Content-Length')) > limit) throw new Error(tooLarge);
  if (!response.body) return response.text();
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      // ignore: the read is given up anyway; the error below says why.
      await reader.cancel().catch(() => undefined);
      throw new Error(tooLarge);
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return new TextDecoder().decode(all);
}

/**
 * An answer in JSON, read with the same bound as `boundedText`: every answer of a place goes
 * through one of the two, none is read whole unasked. What it holds is for a guard to check.
 */
export async function boundedJson(
  response: Response,
  limit = MAX_DOWNLOAD_BYTES,
): Promise<unknown> {
  const value: unknown = JSON.parse(await boundedText(response, limit));
  return value;
}
