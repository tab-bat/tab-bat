/**
 * A small WebDAV client: enough for Nextcloud, ownCloud, NAS and self-hosted WebDAV
 * servers. Files only below the address the user gave; Basic auth with an app password.
 */

import { MAX_DOWNLOAD_BYTES, REQUEST_TIMEOUT_MS } from '../limits';
import { boundedText, isEntryName, pathParts, type StoreEntry, type SyncStore } from './store';

export type DavEntry = StoreEntry;

export class DavError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export class WebDav implements SyncStore {
  private readonly base: string;
  private readonly auth: string;

  constructor(url: string, user: string, password: string) {
    this.base = url.endsWith('/') ? url : `${url}/`;
    this.auth = `Basic ${btoa(unescape(encodeURIComponent(`${user}:${password}`)))}`;
  }

  private url(path: string): string {
    return this.base + pathParts(path).map(encodeURIComponent).join('/');
  }

  private async request(
    method: string,
    path: string,
    {
      body,
      headers = {},
      ok = [],
    }: { body?: string; headers?: Record<string, string>; ok?: number[] } = {},
  ): Promise<Response> {
    const response = await fetch(this.url(path), {
      method,
      body,
      headers: { Authorization: this.auth, ...headers },
      cache: 'no-store',
      credentials: 'omit',
      // Followed on purpose: WebDAV servers redirect within their own address (a missing
      // slash, a moved folder). To another origin the browser drops the password, and the
      // extension may reach only the origin the user gave.
      redirect: 'follow',
      // A request that hangs stops the place only, not every round after it.
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok && !ok.includes(response.status)) {
      throw new DavError(
        response.status,
        `${method} ${path}: ${response.status} ${response.statusText}`,
      );
    }
    return response;
  }

  /** The text of a file, or undefined if there is none. */
  async get(path: string): Promise<string | undefined> {
    const response = await this.request('GET', path, { ok: [404] });
    return response.status === 404 ? undefined : boundedText(response);
  }

  async put(path: string, text: string): Promise<void> {
    await this.request('PUT', path, {
      body: text,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  async delete(path: string): Promise<void> {
    await this.request('DELETE', path, { ok: [404] });
  }

  /** Moves a folder to a path that does not exist yet. */
  async move(from: string, to: string): Promise<void> {
    await this.request('MOVE', `${from}/`, {
      headers: { Destination: this.url(`${to}/`), Overwrite: 'F' },
    });
  }

  /** Makes a folder and those above it, where missing. */
  async makeFolders(path: string): Promise<void> {
    const parts = path.split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) {
      // 405: it is there already.
      await this.request('MKCOL', `${parts.slice(0, i).join('/')}/`, { ok: [405] });
    }
  }

  /** What is in a folder (not the folder itself); empty if there is no such folder. */
  async list(path: string): Promise<DavEntry[]> {
    const response = await this.request('PROPFIND', path.endsWith('/') ? path : `${path}/`, {
      headers: { Depth: '1', 'Content-Type': 'application/xml' },
      body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getlastmodified/><d:getetag/></d:prop></d:propfind>',
      ok: [404],
    });
    if (response.status === 404) return [];
    return readListing(response, this.url(path));
  }

  /** A file's date and tag, or undefined if there is none. */
  async stat(path: string): Promise<DavEntry | undefined> {
    const response = await this.request('PROPFIND', path, {
      headers: { Depth: '0', 'Content-Type': 'application/xml' },
      body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getlastmodified/><d:getetag/></d:prop></d:propfind>',
      ok: [404],
    });
    if (response.status === 404) return undefined;
    // Depth 0 answers with the file itself; read it as the only entry of its folder.
    const folder = this.url(path.split('/').slice(0, -1).join('/')) + '/';
    return (await readListing(response, folder))[0];
  }

  /** Whether the address and the login work (by listing the top folder). */
  async check(): Promise<void> {
    await this.request('PROPFIND', '', { headers: { Depth: '0' } });
  }
}

/**
 * The entries of an answer to PROPFIND. Only a complete listing (207) says what is in a
 * folder: anything else (a login page, an answer cut off) is refused, as the callers delete,
 * write over or connect by what is not in it.
 */
async function readListing(response: Response, folderUrl: string): Promise<DavEntry[]> {
  if (response.status !== 207) throw incomplete();
  const xml = await boundedText(response, MAX_DOWNLOAD_BYTES, 'listing-too-large');
  return parseMultistatus(xml, folderUrl);
}

/** An answer that is no complete listing: the folder counts as not read, never as empty. */
const incomplete = () => new Error('listing-incomplete');

/** The opening and the closing tag of an element: any namespace prefix (d:, D:, none), any case. */
const tagsOf = (name: string) => ({
  open: new RegExp(String.raw`<(?:[\w-]+:)?${name}(?=[\s/>])`, 'gi'),
  close: new RegExp(String.raw`</(?:[\w-]+:)?${name}\s*>`, 'gi'),
});
const TAGS = {
  multistatus: tagsOf('multistatus'),
  response: tagsOf('response'),
  href: tagsOf('href'),
  collection: tagsOf('collection'),
  getlastmodified: tagsOf('getlastmodified'),
  getetag: tagsOf('getetag'),
};

/** Where the `>` of an opening tag is, from inside the tag on: one in a quoted value is none. */
function tagEnd(xml: string, from: number): number {
  for (let at = from; at < xml.length; at++) {
    const char = xml[at];
    if (char === '>') return at;
    if (char === '<') break;
    if (char === '"' || char === "'") {
      at = xml.indexOf(char, at + 1);
      if (at === -1) break;
    }
  }
  throw incomplete();
}

/**
 * The first element of one name from `from` on: what it holds and where it ends; undefined
 * when none follows. Throws for one that is never closed (an answer cut off).
 *
 * Opening tag, its end and the closing tag are searched one after the other, and the first
 * one missing ends the reading: a text of opening tags without an end takes one pass.
 */
function element(
  xml: string,
  name: keyof typeof TAGS,
  from = 0,
): { content: string; end: number } | undefined {
  const { open, close } = TAGS[name];
  open.lastIndex = from;
  if (!open.test(xml)) return undefined;
  const end = tagEnd(xml, open.lastIndex);
  if (xml[end - 1] === '/') return { content: '', end: end + 1 };
  close.lastIndex = end + 1;
  const closing = close.exec(xml);
  if (!closing) throw incomplete();
  return { content: xml.slice(end + 1, closing.index), end: close.lastIndex };
}

/**
 * The entries of a PROPFIND answer, without the folder that was listed. Read by searching
 * for its tags rather than with an XML parser: the background service worker has none.
 * Throws for a text that is no complete listing (`listing-incomplete`).
 */
export function parseMultistatus(xml: string, folderUrl: string): DavEntry[] {
  const listing = element(xml, 'multistatus')?.content;
  if (listing === undefined) throw incomplete();
  const unescapeXml = (text: string) =>
    text
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  const folderPath = decodeURIComponent(new URL(folderUrl).pathname).replace(/\/$/, '');
  const entries: DavEntry[] = [];
  for (
    let found = element(listing, 'response');
    found;
    found = element(listing, 'response', found.end)
  ) {
    const body = found.content;
    const href = unescapeXml(element(body, 'href')?.content.trim() ?? '');
    if (!href) continue;
    let path: string;
    try {
      path = decodeURIComponent(new URL(href, folderUrl).pathname).replace(/\/$/, '');
    } catch {
      // ignore: an address that cannot be read names no entry: passed over.
      continue;
    }
    if (path === folderPath) continue;
    const name = path.split('/').pop() ?? '';
    // A name that is no name in a folder (`..`, with a slash once decoded) is passed over:
    // further paths are built from it.
    if (!isEntryName(name)) continue;
    const modified = element(body, 'getlastmodified')?.content.trim();
    const etag = element(body, 'getetag')?.content.trim();
    entries.push({
      name,
      folder: element(body, 'collection') !== undefined,
      ...(modified ? { modified: Date.parse(modified) } : {}),
      ...(etag ? { etag: unescapeXml(etag) } : {}),
    });
  }
  return entries;
}
