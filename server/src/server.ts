/**
 * The Tab-Bat server: a mailbox for the lists. HTTP for files and events, a WebSocket
 * that tells the devices using a list when there is something new. Everything needs
 * the server's access token; with a key set in Tab-Bat, what is stored is encrypted by the
 * installations.
 *
 * In the protocol a list is still called a room (`/v1/rooms/<room>`, `rooms` in the live
 * messages): the name stays, so that installations and servers of different versions keep
 * understanding each other.
 *
 *   GET    /v1/health                        no token; whether it runs, its version, features
 *   GET    /v1/files/<path>                  a file (404 if there is none)
 *   PUT    /v1/files/<path>                  writes a file (text)
 *   DELETE /v1/files/<path>                  removes a file or a folder (not a whole root)
 *   GET    /v1/list/<path>                   what is in a folder
 *   POST   /v1/move  {from, to}              moves a folder within its root (409 if `to` is taken)
 *   POST   /v1/rooms/<room>/events           {member, batch: [{seq, data}]} → {last}
 *   GET    /v1/rooms/<room>/events?after=n   → {events: [{pos, member, seq, data}], last}
 *   GET    /v1/rooms/<room>/seq?member=m     → {seq}, the member's last number
 *   DELETE /v1/rooms/<room>/events           {upTo: {member: seq}}: events all devices have
 *                                            in their snapshots; a member's newest stays
 *   DELETE /v1/rooms/<room>                  deletes a room: its events and files
 *   WS     /v1/live                          first message {token, rooms: [...]}, later
 *                                            {rooms: [...]}; get {room, last, file?}. A token
 *                                            in the address is not taken (proxy logs keep it).
 *
 * Errors are {error: <code>}: 400 for what is malformed, 401 without the token, 409 for a
 * taken path, 413 for too much, 507 when the optional limit for the data is reached, 500
 * {error: 'server'} for the server's own (the details go to stderr only).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { MAX_SEQ, type Store } from './store.ts';

export const VERSION = '1';
/** What this server can do beyond version 1; installations look here. */
export const FEATURES = ['prune', 'auth-message'];
const MAX_BODY = 8 * 1024 * 1024;
const MAX_FILE = 4 * 1024 * 1024;
const PAGE = 500;
/** Events per request and the size of one; the body limit applies as well. */
const MAX_BATCH = 5000;
const MAX_EVENT = MAX_FILE;
/** Room and member ids: what Tab-Bat makes (UUIDs), with room to spare. */
const ID = /^[\w-]{1,64}$/;
/** The WebSocket: size of a message, rooms per connection, time to send the token. */
const MAX_MESSAGE = 64 * 1024;
const MAX_ROOMS = 1000;
const AUTH_TIMEOUT_MS = 5_000;
const PING_MS = 25_000;

export interface ServerOptions {
  /** Above this size of the data file, writing is refused with 507 (MAX_DATA_MB). */
  maxDataBytes?: number;
  /** How long a WebSocket has to send its token (tests make it short). */
  authTimeoutMs?: number;
  /** How often connections are pinged, and closed when they did not answer. */
  pingMs?: number;
}

/** A request the server turns down with a status and a code. */
class Refused extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

export function createTabBatServer(
  store: Store,
  token: string,
  options: ServerOptions = {},
): Server {
  const listeners = new Map<string, Set<WebSocket>>();

  const allowed = (given: unknown): boolean => {
    if (typeof given !== 'string' || !given) return false;
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  const server = createServer((request, response) => {
    void handle(request, response).catch((error: unknown) => {
      if (response.headersSent) return void response.end();
      if (error instanceof Refused) return send(response, error.status, { error: error.message });
      // The caller learns nothing of the inside; whoever runs the server finds it in the log.
      console.error(`${request.method} ${pathOnly(request.url)}:`, error);
      send(response, 500, { error: 'server' });
    });
  });

  const roomOf = (file: string) => file.match(/^(?:rooms|lists)\/([\w-]{1,64})\//)?.[1];

  const checkSpace = () => {
    if (options.maxDataBytes !== undefined && store.size() > options.maxDataBytes) {
      throw new Refused(507, 'full');
    }
  };

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // Extensions call from their own origin; the token is what protects the data.
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    response.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
    if (request.method === 'OPTIONS') return void response.writeHead(204).end();

    const url = parse(request.url);
    if (!url) return send(response, 400, { error: 'path' });
    let path: string;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      // ignore: not an address: refused with 400 right here.
      return send(response, 400, { error: 'path' });
    }
    if (path === '/v1/health') {
      return send(response, 200, { ok: true, version: VERSION, features: FEATURES });
    }

    const bearer = request.headers.authorization?.replace(/^Bearer /, '');
    if (!allowed(bearer)) return send(response, 401, { error: 'token' });

    let match: RegExpMatchArray | null;
    if ((match = path.match(/^\/v1\/files\/(.+)$/))) {
      const file = clean(match[1]!);
      if (!file) return send(response, 400, { error: 'path' });
      if (request.method === 'GET') {
        const found = store.get(file);
        if (!found) return send(response, 404, { error: 'missing' });
        response.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Last-Modified': new Date(found.modified).toUTCString(),
        });
        return void response.end(found.data);
      }
      if (request.method === 'PUT') {
        checkSpace();
        const body = await read(request, MAX_FILE);
        store.put(file, body);
        // A file of a list changed (its description, a request to join): its devices look.
        const room = roomOf(file);
        if (room) tell(room, store.lastPos(room), true);
        return send(response, 200, { ok: true });
      }
      if (request.method === 'DELETE') {
        // A whole root (lists, backups, the sync folder) would be every device's.
        if (!file.includes('/')) return send(response, 400, { error: 'root' });
        store.delete(file);
        // A device left, a request was answered: the list's devices look, too.
        const room = roomOf(file);
        if (room) tell(room, store.lastPos(room), true);
        return send(response, 200, { ok: true });
      }
    }
    if ((match = path.match(/^\/v1\/list(?:\/(.*))?$/)) && request.method === 'GET') {
      return send(response, 200, { entries: store.list(clean(match[1] ?? '')) });
    }
    if (path === '/v1/move' && request.method === 'POST') {
      const body = await json(request);
      if (typeof body.from !== 'string' || typeof body.to !== 'string') {
        return send(response, 400, { error: 'path' });
      }
      const from = clean(body.from);
      const to = clean(body.to);
      // Within a root, below it, not into itself.
      const root = (p: string) => p.split('/')[0];
      if (
        !from.includes('/') ||
        !to.includes('/') ||
        root(from) !== root(to) ||
        to === from ||
        to.startsWith(`${from}/`)
      ) {
        return send(response, 400, { error: 'path' });
      }
      if (store.exists(to)) return send(response, 409, { error: 'taken' });
      store.move(from, to);
      return send(response, 200, { ok: true });
    }
    if ((match = path.match(/^\/v1\/rooms\/([\w-]{1,64})\/events$/))) {
      const room = match[1]!;
      if (request.method === 'POST') {
        const body = await json(request);
        const batch = goodBatch(body);
        if (!batch) return send(response, 400, { error: 'events' });
        checkSpace();
        const last = store.addEvents(room, batch.member, batch.events);
        tell(room, last);
        return send(response, 200, { last });
      }
      if (request.method === 'DELETE') {
        const { upTo } = await json(request);
        if (!upTo || typeof upTo !== 'object' || Array.isArray(upTo)) {
          return send(response, 400, { error: 'upTo' });
        }
        // What is not a member and a number is left out, as an older client may send more.
        const wanted: Record<string, number> = {};
        for (const [member, seq] of Object.entries(upTo)) {
          if (ID.test(member) && Number.isSafeInteger(seq)) wanted[member] = seq as number;
        }
        return send(response, 200, { removed: store.pruneEvents(room, wanted) });
      }
      if (request.method === 'GET') {
        const after = Number(url.searchParams.get('after') ?? 0);
        const events = store.events(room, Number.isSafeInteger(after) ? after : 0, PAGE);
        return send(response, 200, { events, last: store.lastPos(room) });
      }
    }
    if ((match = path.match(/^\/v1\/rooms\/([\w-]{1,64})$/)) && request.method === 'DELETE') {
      store.deleteRoom(match[1]!);
      // Its members find it gone and leave it.
      tell(match[1]!, 0, true);
      return send(response, 200, { ok: true });
    }
    if ((match = path.match(/^\/v1\/rooms\/([\w-]{1,64})\/seq$/)) && request.method === 'GET') {
      const member = url.searchParams.get('member') ?? '';
      if (!ID.test(member)) return send(response, 400, { error: 'member' });
      return send(response, 200, { seq: store.lastSeq(match[1]!, member) });
    }
    return send(response, 404, { error: 'unknown' });
  }

  // "There is something new": rooms an installation listens to.
  const live = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  // An error of the server's socket (a port, a proxy) must not end the process.
  live.on('error', (error) => console.error('WebSocket:', error.message));
  const alive = new WeakSet<WebSocket>();

  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy());
    const url = parse(request.url);
    if (!url || url.pathname !== '/v1/live') return void socket.destroy();
    live.handleUpgrade(request, socket, head, (ws) => connected(ws));
  });

  function connected(ws: WebSocket) {
    let authorized = false;
    // A broken frame, a message too big: \`ws\` closes that connection itself (1002, 1009), the
    // server goes on. Without a listener, the error would end the process.
    ws.on('error', () => undefined);
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    const rooms = new Set<string>();
    // The first message has to bring the token.
    const waiting = setTimeout(
      () => ws.close(4401, 'token'),
      options.authTimeoutMs ?? AUTH_TIMEOUT_MS,
    );

    ws.on('message', (data, binary) => {
      alive.add(ws);
      let message: { token?: unknown; rooms?: unknown } | undefined;
      try {
        const parsed: unknown = binary ? undefined : JSON.parse(String(data));
        if (parsed && typeof parsed === 'object') message = parsed;
      } catch {
        // ignore: not a message of Tab-Bat: treated as none below.
      }
      if (!authorized) {
        if (!allowed(message?.token)) return void ws.close(4401, 'token');
        authorized = true;
        clearTimeout(waiting);
      }
      if (!Array.isArray(message?.rooms)) return;
      leave();
      for (const room of message.rooms) {
        if (rooms.size >= MAX_ROOMS) break;
        if (typeof room !== 'string' || !ID.test(room) || rooms.has(room)) continue;
        rooms.add(room);
        const set = listeners.get(room) ?? new Set();
        set.add(ws);
        listeners.set(room, set);
        ws.send(JSON.stringify({ room, last: store.lastPos(room) }));
      }
    });
    ws.on('close', () => {
      clearTimeout(waiting);
      leave();
    });

    function leave() {
      for (const room of rooms) {
        const set = listeners.get(room);
        set?.delete(ws);
        if (set?.size === 0) listeners.delete(room);
      }
      rooms.clear();
    }
  }

  // Keeps connections through proxies that close quiet ones; ends those that went away.
  const ping = setInterval(() => {
    for (const ws of live.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, options.pingMs ?? PING_MS);
  server.on('close', () => {
    clearInterval(ping);
    for (const ws of live.clients) ws.terminate();
    live.close();
  });

  function tell(room: string, last: number, file = false) {
    const message = JSON.stringify(file ? { room, last, file: true } : { room, last });
    for (const ws of listeners.get(room) ?? []) ws.send(message);
  }

  /** The member and events of a POST, if each is as Tab-Bat makes them. */
  function goodBatch(
    body: Record<string, unknown>,
  ): { member: string; events: { seq: number; data: string }[] } | undefined {
    const { member, batch } = body;
    if (typeof member !== 'string' || !ID.test(member)) return undefined;
    if (!Array.isArray(batch) || batch.length > MAX_BATCH) return undefined;
    const events: { seq: number; data: string }[] = [];
    for (const event of batch as unknown[]) {
      if (!event || typeof event !== 'object') return undefined;
      const { seq, data } = event as { seq?: unknown; data?: unknown };
      if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1 || seq > MAX_SEQ) {
        return undefined;
      }
      if (typeof data !== 'string' || data.length > MAX_EVENT) return undefined;
      events.push({ seq, data });
    }
    return { member, events };
  }

  return server;
}

/** The address of a request, or nothing if it is none (`//`, `http://[`). */
function parse(address: string | undefined): URL | undefined {
  try {
    return new URL(address ?? '/', 'http://server');
  } catch {
    // ignore: not an address: the caller refuses it.
    return undefined;
  }
}

/** For the log: the path without the query, which could hold something private. */
function pathOnly(address: string | undefined): string {
  return (address ?? '').split('?')[0]!.slice(0, 200);
}

/** A path without dots, leading or double slashes. */
function clean(path: string): string {
  const parts = path.split('/').filter((part) => part && part !== '.' && part !== '..');
  return parts.join('/');
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

/** The body as text; too much of it is a 413. */
async function read(request: IncomingMessage, limit: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new Refused(413, 'too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** The body as a JSON object; anything else is a 400. */
async function json(request: IncomingMessage): Promise<Record<string, unknown>> {
  const text = await read(request, MAX_BODY);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Refused(400, 'json');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Refused(400, 'json');
  return value as Record<string, unknown>;
}
