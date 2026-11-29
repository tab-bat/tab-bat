/**
 * A small WebDAV client: enough for Nextcloud, ownCloud, NAS and self-hosted WebDAV
 * servers. Files only below the address the user gave; Basic auth with an app password.
 */

import { REQUEST_TIMEOUT_MS } from '../limits';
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

  /** The origin to ask the browser for access to. */
  static originOf(url: string): string {
    return `${new URL(url).origin}/*`;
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
    return parseMultistatus(await boundedText(response), this.url(path));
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
    return parseMultistatus(await boundedText(response), folder)[0];
  }

  /** Whether the address and the login work (by listing the top folder). */
  async check(): Promise<void> {
    await this.request('PROPFIND', '', { headers: { Depth: '0' } });
  }
}

/**
 * The entries of a PROPFIND answer, without the folder that was listed. Read with patterns
 * rather than an XML parser: the background service worker has none. Servers use any
 * namespace prefix (d:, D:, none).
 */
export function parseMultistatus(xml: string, folderUrl: string): DavEntry[] {
  const tag = (name: string, text: string) =>
    new RegExp(
      String.raw`<(?:[\w-]+:)?${name}\b[^>]*?(?:/>|>([\s\S]*?)</(?:[\w-]+:)?${name}>)`,
      'i',
    ).exec(text);
  const unescapeXml = (text: string) =>
    text
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  const folderPath = decodeURIComponent(new URL(folderUrl).pathname).replace(/\/$/, '');
  const entries: DavEntry[] = [];
  const responses = xml.matchAll(
    /<(?:[\w-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?response>/gi,
  );
  for (const [, body = ''] of responses) {
    const href = unescapeXml(tag('href', body)?.[1]?.trim() ?? '');
    let path: string;
    try {
      path = decodeURIComponent(new URL(href, folderUrl).pathname).replace(/\/$/, '');
    } catch {
      // ignore: an address that cannot be read names no entry: passed over.
      continue;
    }
    if (!href || path === folderPath) continue;
    const name = path.split('/').pop() ?? '';
    // A name that is no name in a folder (`..`, with a slash once decoded) is passed over:
    // further paths are built from it.
    if (!isEntryName(name)) continue;
    const modified = tag('getlastmodified', body)?.[1]?.trim();
    const etag = tag('getetag', body)?.[1]?.trim();
    entries.push({
      name,
      folder: tag('collection', body) !== null,
      ...(modified ? { modified: Date.parse(modified) } : {}),
      ...(etag ? { etag: unescapeXml(etag) } : {}),
    });
  }
  return entries;
}
