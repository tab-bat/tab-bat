/**
 * Storage locations over the network for tests: the real WebDAV and server clients
 * (`WebDav`, `TabBatServer`, `ServerLog`) against `fetch` answered in memory, as a WebDAV
 * server and the Tab-Bat server answer. Every request is noted as it left (`sent`), and what
 * the place keeps (`files`, `events`) stays readable, so that `expectNoSink` can look at all
 * of it. Not used outside tests.
 */
import { vi } from 'vitest';
import { FileLog, MemoryStore, ServerLog } from '../lists/event-log';
import { TabBatServer } from '../shared/server-client';
import { within } from '../sync/store';
import { WebDav } from '../sync/webdav';
import { placeId } from '../tree/test-tree';
import type { ListPlace } from './list-sync';

/** A request as it left the device: method, address, headers but the login, and body. */
export interface SentRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** A place over the network: what was sent to it, and what it keeps. */
export interface NetworkPlace extends ListPlace {
  sent: SentRequest[];
  files: MemoryStore;
  /** The server's events (data as sent); none for WebDAV. */
  events: { pos: number; room: string; member: string; seq: number; data: string }[];
  /** Answers `fetch` from now on (till `vi.unstubAllGlobals`). */
  connect(): void;
}

type Answer = (request: SentRequest, path: string) => Promise<Response>;

/** Headers as the clients give them: a plain object keeps its names as written. */
function headerEntries(headers: HeadersInit | undefined): [string, string][] {
  if (!headers) return [];
  if (headers instanceof Headers || Array.isArray(headers)) return [...new Headers(headers)];
  return Object.entries(headers).map(([name, value]) => [name, String(value)]);
}

/** A body as text, whatever form it has (a stream, bytes, a form); none is empty. */
async function bodyText(body: BodyInit | null | undefined): Promise<string> {
  if (body === undefined || body === null) return '';
  return typeof body === 'string' ? body : new Response(body).text();
}

function noted(sent: SentRequest[], origin: string, answer: Answer): () => void {
  return () => {
    // This replaces the `fetch` that `test-background.ts` watches, so everything that
    // leaves is noted here: also a `Request` object, a body that is no string, and a
    // request to another address, which no place answers.
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const asked = input instanceof Request ? input : undefined;
      const url = asked ? asked.url : String(input);
      // The login is the user's own, not something the place learns from the tree.
      const headers = Object.fromEntries(
        headerEntries(init.headers ?? asked?.headers).filter(
          ([name]) => name.toLowerCase() !== 'authorization',
        ),
      );
      const request: SentRequest = {
        method: init.method ?? asked?.method ?? 'GET',
        url,
        headers,
        body: await bodyText(init.body ?? (asked ? await asked.clone().text() : undefined)),
      };
      sent.push(request);
      if (!url.startsWith(origin)) throw new TypeError('Failed to fetch');
      return answer(request, decodeURIComponent(new URL(url).pathname));
    });
  };
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** A WebDAV server at `https://dav.test/dav/`, the place in its folder `Tab-Bat`. */
export function webdavPlace(): NetworkPlace {
  const files = new MemoryStore();
  const sent: SentRequest[] = [];
  const root = '/dav/';
  const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const entryXml = (href: string, folder: boolean) =>
    `<d:response><d:href>${escape(href)}</d:href><d:propstat><d:prop>` +
    `<d:resourcetype>${folder ? '<d:collection/>' : ''}</d:resourcetype>` +
    `<d:getlastmodified>${new Date(0).toUTCString()}</d:getlastmodified>` +
    `</d:prop></d:propstat></d:response>`;
  const href = (path: string, folder: boolean) =>
    root + path.split('/').filter(Boolean).map(encodeURIComponent).join('/') + (folder ? '/' : '');
  const isFolder = async (path: string) =>
    path === '' || [...files.files.keys()].some((key) => key.startsWith(`${path}/`));
  const answer: Answer = async (request, fullPath) => {
    const path = fullPath.slice(root.length).replace(/\/$/, '');
    switch (request.method) {
      case 'GET': {
        const text = await files.get(path);
        return text === undefined ? new Response('', { status: 404 }) : new Response(text);
      }
      case 'PUT':
        await files.put(path, request.body);
        return new Response('', { status: 201 });
      case 'DELETE':
        await files.delete(path);
        return new Response('', { status: 204 });
      case 'MKCOL':
        return new Response('', { status: 405 });
      case 'MOVE': {
        const to = decodeURIComponent(new URL(request.headers.Destination ?? '').pathname)
          .slice(root.length)
          .replace(/\/$/, '');
        await files.move(path, to);
        return new Response('', { status: 201 });
      }
      case 'PROPFIND': {
        const folder = await isFolder(path);
        const file = !folder && (await files.get(path)) !== undefined;
        if (!folder && !file) return new Response('', { status: 404 });
        const responses = [entryXml(href(path, folder), folder)];
        if (folder && request.headers.Depth === '1') {
          for (const entry of await files.list(path)) {
            responses.push(entryXml(href(`${path}/${entry.name}`, entry.folder), entry.folder));
          }
        }
        return new Response(
          `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${responses.join('')}</d:multistatus>`,
          { status: 207 },
        );
      }
    }
    return new Response('', { status: 405 });
  };
  const store = within(new WebDav(`https://dav.test${root}`, 'user', 'password'), 'Tab-Bat');
  return {
    id: placeId('webdav'),
    store,
    log: new FileLog(store),
    sent,
    files,
    events: [],
    connect: noted(sent, 'https://dav.test', answer),
  };
}

/** The Tab-Bat server at `https://server.test`, as `server/src/server.ts` answers. */
export function serverPlace(): NetworkPlace {
  const files = new MemoryStore();
  const sent: SentRequest[] = [];
  const events: NetworkPlace['events'] = [];
  let pos = 0;
  const answer: Answer = async (request, path) => {
    const { method, body } = request;
    const query = new URL(request.url).searchParams;
    if (path === '/v1/health') return json({ version: '1', features: ['prune'] });
    if (path.startsWith('/v1/files/')) {
      const file = path.slice('/v1/files/'.length);
      if (method === 'GET') {
        const text = await files.get(file);
        return text === undefined ? new Response('', { status: 404 }) : new Response(text);
      }
      if (method === 'PUT') await files.put(file, body);
      if (method === 'DELETE') await files.delete(file);
      return json({});
    }
    if (path === '/v1/list' || path.startsWith('/v1/list/')) {
      return json({ entries: await files.list(path.slice('/v1/list/'.length)) });
    }
    if (path === '/v1/move') {
      const { from, to }: { from: string; to: string } = JSON.parse(body);
      await files.move(from, to);
      return json({});
    }
    const room = /^\/v1\/rooms\/([^/]+)(\/events|\/seq)?$/.exec(path);
    if (room) {
      const [, name = '', part] = room;
      if (part === '/seq') {
        const member = query.get('member');
        const seqs = events.filter((e) => e.room === name && e.member === member).map((e) => e.seq);
        return json({ seq: Math.max(0, ...seqs) });
      }
      if (part === '/events' && method === 'POST') {
        const { member, batch }: { member: string; batch: { seq: number; data: string }[] } =
          JSON.parse(body);
        for (const { seq, data } of batch) {
          if (events.some((e) => e.room === name && e.member === member && e.seq === seq)) continue;
          events.push({ pos: ++pos, room: name, member, seq, data });
        }
        return json({ last: pos });
      }
      if (part === '/events' && method === 'GET') {
        const after = Number(query.get('after') ?? 0);
        return json({
          events: events
            .filter((e) => e.room === name && e.pos > after)
            .map(({ pos: at, member, seq, data }) => ({ pos: at, member, seq, data })),
          last: pos,
          db: 'test',
        });
      }
      if (part === '/events' && method === 'DELETE') return json({});
      if (part === undefined && method === 'DELETE') {
        for (let i = events.length - 1; i >= 0; i--) {
          if (events[i]!.room === name) events.splice(i, 1);
        }
        await files.delete(`rooms/${name}`);
        return json({});
      }
    }
    return new Response('', { status: 404 });
  };
  const api = new TabBatServer('https://server.test', 'token');
  return {
    id: placeId('server'),
    store: api,
    log: new ServerLog(api),
    sent,
    files,
    events,
    connect: noted(sent, 'https://server.test', answer),
  };
}
