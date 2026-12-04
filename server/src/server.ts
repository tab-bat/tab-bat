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
 * The routes are in `ROUTES` below: the router dispatches by it, and the tests walk it
 * (`test/routes.test.ts`), so a route cannot be added without its row there. Besides them:
 *
 *   WS     /v1/live                          first message {token, rooms: [...]}, later
 *                                            {rooms: [...]}; get {room, last, file?}. A token
 *                                            in the address is not taken (proxy logs keep it).
 *
 * Errors are {error: <code>}: 400 for what is malformed, 401 without the token, 404 for an
 * unknown route, 409 for a taken path or event number, 413 {error: 'too large', limit} for too much (the limit
 * in bytes, for a body; in characters, for the data of one event), 507 when the optional limit for the
 * data is reached, 500 {error: 'server'} for the server's own (the details go to stderr only).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { WebSocketServer, type WebSocket } from 'ws';
import { DEFAULT_BODY_MB, DEFAULT_FILE_MB } from './env.ts';
import { MAX_SEQ, NumberTaken, type Store } from './store.ts';

export const VERSION = '1';
/** The server's release (its `package.json`), for reports; the protocol is `VERSION`. */
export const RELEASE = releaseOf(
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')),
);

/** The version in a `package.json`, if it has one as text. */
export function releaseOf(pkg: unknown): string {
  const version: unknown =
    pkg && typeof pkg === 'object' && Object.hasOwn(pkg, 'version')
      ? (pkg as { version: unknown }).version
      : undefined;
  return typeof version === 'string' ? version : 'unknown';
}
/**
 * What this server can do beyond version 1; installations look here. `root-files`: a single
 * file at the root (the key check) can be removed.
 */
export const FEATURES = ['prune', 'auth-message', 'limits', 'root-files'];
/** Events in one page; a page also ends past the body limit in bytes of data. */
const PAGE = 500;
/** Events per request; the body limit applies as well. */
const MAX_BATCH = 5000;
/** Room and member ids: what Tab-Bat makes (UUIDs), with room to spare. */
const ID = /^[\w-]{1,64}$/;
/** The WebSocket: size of a message, rooms per connection, time to send the token. */
const MAX_MESSAGE = 64 * 1024;
const MAX_ROOMS = 1000;
const AUTH_TIMEOUT_MS = 5_000;
const PING_MS = 25_000;
/** Connections waiting for their token at once; more are turned away (503). */
const MAX_PENDING = 100;
/** How long a refused connection has to finish closing before it is cut. */
const CLOSE_WAIT_MS = 1_000;
/** How often refused tokens are written to the log, at most. */
const REFUSED_LOG_MS = 60_000;
/**
 * Characters of a file path. Tab-Bat's are short (a root, a list id, a file name); the bound
 * keeps a made-up one below SQLite's limit for patterns, which would make a request fail.
 */
const MAX_PATH = 4096;

/** The WebSocket's address. */
export const LIVE_PATH = '/v1/live';

/** A file's address. `s`: a part with a line break is refused as a path, not an unknown route. */
const FILE = /^\/v1\/files\/(.+)$/s;

/**
 * Every HTTP route: its method, its path (the groups are its parameters) and what it takes
 * and answers. All but `open` ones need the token.
 */
export const ROUTES = [
  {
    name: 'health',
    method: 'GET',
    path: /^\/v1\/health$/,
    open: true,
    about:
      'no token; whether it runs, its version, release, features, limits {file, body, event, batch, pageEvents, pageBytes}',
  },
  { name: 'getFile', method: 'GET', path: FILE, about: 'a file (404 if none)' },
  { name: 'putFile', method: 'PUT', path: FILE, about: 'writes a file (text)' },
  {
    name: 'deleteFile',
    method: 'DELETE',
    path: FILE,
    about: 'removes a file or a folder (not a whole root; a single file at the root, yes)',
  },
  { name: 'list', method: 'GET', path: /^\/v1\/list(?:\/(.*))?$/s, about: 'what is in a folder' },
  {
    name: 'move',
    method: 'POST',
    path: /^\/v1\/move$/,
    about:
      '{from, to}: moves a file or folder within its root (404 if `from` is not there, 409 if `to` is taken)',
  },
  {
    name: 'postEvents',
    method: 'POST',
    path: /^\/v1\/rooms\/([\w-]{1,64})\/events$/,
    about:
      '{member, batch: [{seq, data}]} → {last}; 409 {error: taken, seq, last} if a number is there with other content (nothing stored)',
  },
  {
    name: 'getEvents',
    method: 'GET',
    path: /^\/v1\/rooms\/([\w-]{1,64})\/events$/,
    about:
      '?after=n → {events: [{pos, member, seq, data}], last, db}; db: the database id; a page ends at pageEvents, or once its data pass pageBytes',
  },
  {
    name: 'pruneEvents',
    method: 'DELETE',
    path: /^\/v1\/rooms\/([\w-]{1,64})\/events$/,
    about:
      "{upTo: {member: seq}}: events all devices have in their snapshots; a member's newest stays",
  },
  {
    name: 'deleteRoom',
    method: 'DELETE',
    path: /^\/v1\/rooms\/([\w-]{1,64})$/,
    about: 'deletes a room: its events and files',
  },
  {
    name: 'seq',
    method: 'GET',
    path: /^\/v1\/rooms\/([\w-]{1,64})\/seq$/,
    about: "?member=m → {seq}, the member's last number",
  },
] as const satisfies readonly {
  name: string;
  method: 'GET' | 'PUT' | 'POST' | 'DELETE';
  path: RegExp;
  open?: true;
  about: string;
}[];

type RouteName = (typeof ROUTES)[number]['name'];

/** What a route's handler gets: the path's groups, the address, the request and the answer. */
interface Call {
  params: string[];
  url: URL;
  request: IncomingMessage;
  response: ServerResponse;
}

export interface ServerOptions {
  /** Above this size of the data file, writing is refused with 507 (MAX_DATA_MB). */
  maxDataBytes?: number;
  /** One file, and the data of one event, at most (MAX_FILE_MB); larger is a 413. */
  maxFileBytes?: number;
  /**
   * One request body at most (MAX_BODY_MB); larger is a 413. A page of events ends once its
   * data pass this, so that an answer stays about this size (one event always goes).
   */
  maxBodyBytes?: number;
  /** How long a WebSocket has to send its token (tests make it short). */
  authTimeoutMs?: number;
  /** How often connections are pinged, and closed when they did not answer. */
  pingMs?: number;
  /** Connections without their token yet, at most (tests make it small). */
  maxPending?: number;
  /** How often refused tokens are written to the log, at most. */
  refusedLogMs?: number;
}

/** A request the server turns down with a status and a code. */
class Refused extends Error {
  status: number;
  /** More for the caller, beside the code (the limit of a 413). */
  extra: Record<string, unknown>;
  constructor(status: number, code: string, extra: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.extra = extra;
  }
}

/** The HTTP server, and how to stop it with its live connections. */
export interface TabBatServer extends Server {
  /**
   * Stops: no new connections, the live ones are told (1001) and closed, idle ones at once,
   * and what is still running is cut after `graceMs`. Resolves when nothing is left, so that
   * the store can be closed then. `server.close()` alone would wait for the WebSockets, which
   * end only when it has closed.
   */
  shutdown(graceMs?: number): Promise<void>;
}

/** How long a stop waits for requests still running. */
const STOP_GRACE_MS = 2_000;

export function createTabBatServer(
  store: Store,
  token: string,
  options: ServerOptions = {},
): TabBatServer {
  const listeners = new Map<string, Set<WebSocket>>();
  const maxFile = options.maxFileBytes ?? DEFAULT_FILE_MB * 1024 * 1024;
  const maxBody = options.maxBodyBytes ?? DEFAULT_BODY_MB * 1024 * 1024;
  /** What installations size their requests by; reported in health. */
  const limits = {
    file: maxFile,
    body: maxBody,
    event: maxFile,
    batch: MAX_BATCH,
    pageEvents: PAGE,
    pageBytes: maxBody,
  };

  const allowed = (given: unknown): boolean => {
    if (typeof given !== 'string' || !given) return false;
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  // Requests and connections turned away for their token: counted, and written to the log
  // once a minute at most, so that whoever runs the server sees somebody trying.
  let refusedCount = 0;
  let refusedLog: ReturnType<typeof setTimeout> | undefined;
  const refused = () => {
    refusedCount++;
    refusedLog ??= setTimeout(() => {
      console.error(`Refused ${refusedCount} request(s) without the right token.`);
      refusedCount = 0;
      refusedLog = undefined;
    }, options.refusedLogMs ?? REFUSED_LOG_MS).unref();
  };

  const server = createServer((request, response) => {
    void handle(request, response).catch((error: unknown) => {
      if (response.headersSent) return void response.end();
      if (error instanceof Refused) {
        return send(response, error.status, { error: error.message, ...error.extra });
      }
      // The caller learns nothing of the inside; whoever runs the server finds it in the log.
      // A fixed format: the path comes from outside, and `%c` or `%d` in it would take the error.
      console.error('%s %s:', request.method, pathOnly(request.url), error);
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
    // Extensions call from their own origin; the token is what protects the data. Health has
    // no token, so it is not opened to web pages: a page in the browser of whoever runs the
    // server could otherwise ask `127.0.0.1` and learn that a Tab-Bat server runs there, its
    // release and limits. Tab-Bat reads it with its permission for the address, without CORS.
    if (parse(request.url)?.pathname !== '/v1/health') {
      response.setHeader('Access-Control-Allow-Origin', '*');
    }
    response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    response.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
    // List files and events: no proxy or cache keeps a copy, whatever it is set to do.
    response.setHeader('Cache-Control', 'no-store');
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
    let found: { route: (typeof ROUTES)[number]; params: string[] } | undefined;
    for (const route of ROUTES) {
      const match = request.method === route.method ? path.match(route.path) : null;
      if (match) {
        found = { route, params: match.slice(1).map((param) => param ?? '') };
        break;
      }
    }

    if (!found || !('open' in found.route)) {
      // `Bearer <token>`, nothing else: a bare token is not taken either.
      const bearer = /^Bearer (.+)$/s.exec(request.headers.authorization ?? '')?.[1];
      if (!allowed(bearer)) {
        refused();
        return send(response, 401, { error: 'token' });
      }
    }
    if (!found) return send(response, 404, { error: 'unknown' });
    return handlers[found.route.name]({ params: found.params, url, request, response });
  }

  /** A file's path from the address: tidied; a 400 if nothing is left or it is no path. */
  const fileOf = (param: string): string => {
    const file = clean(param);
    if (!file || !goodPath(file)) throw new Refused(400, 'path');
    return file;
  };

  const handlers: Record<RouteName, (call: Call) => void | Promise<void>> = {
    health: ({ response }) =>
      send(response, 200, {
        ok: true,
        version: VERSION,
        release: RELEASE,
        features: FEATURES,
        limits,
      }),

    getFile: ({ params, response }) => {
      const found = store.get(fileOf(params[0]!));
      if (!found) return send(response, 404, { error: 'missing' });
      response.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Last-Modified': new Date(found.modified).toUTCString(),
      });
      response.end(found.data);
    },

    putFile: async ({ params, request, response }) => {
      const file = fileOf(params[0]!);
      checkSpace();
      const body = await read(request, maxFile);
      store.put(file, body);
      // A file of a list changed (its description, a request to join): its devices look.
      const room = roomOf(file);
      if (room) tell(room, store.lastPos(room), true);
      send(response, 200, { ok: true });
    },

    deleteFile: ({ params, response }) => {
      const file = fileOf(params[0]!);
      if (!file.includes('/')) {
        // A whole root (lists, backups, the sync folder) would be every device's. A single
        // file there (the key check, removed when a storage location goes back to no
        // encryption) is only itself: that file goes, nothing below a folder of its name.
        if (!store.get(file)) return send(response, 400, { error: 'root' });
        store.deleteFile(file);
        return send(response, 200, { ok: true });
      }
      store.delete(file);
      // A device left, a request was answered: the list's devices look, too.
      const room = roomOf(file);
      if (room) tell(room, store.lastPos(room), true);
      send(response, 200, { ok: true });
    },

    list: ({ params, response }) => {
      const folder = clean(params[0]!);
      if (!goodPath(folder)) return send(response, 400, { error: 'path' });
      send(response, 200, { entries: store.list(folder) });
    },

    move: async ({ request, response }) => {
      const body = await json(request, maxBody);
      if (typeof body.from !== 'string' || typeof body.to !== 'string') {
        return send(response, 400, { error: 'path' });
      }
      const from = clean(body.from);
      const to = clean(body.to);
      // Within a root, below it, not into itself.
      const root = (p: string) => p.split('/')[0];
      if (
        !goodPath(from) ||
        !goodPath(to) ||
        !from.includes('/') ||
        !to.includes('/') ||
        root(from) !== root(to) ||
        to === from ||
        to.startsWith(`${from}/`)
      ) {
        return send(response, 400, { error: 'path' });
      }
      // Nothing there is said, not answered as moved: the installation then knows.
      if (!store.exists(from)) return send(response, 404, { error: 'missing' });
      if (store.exists(to)) return send(response, 409, { error: 'taken' });
      store.move(from, to);
      send(response, 200, { ok: true });
    },

    postEvents: async ({ params, request, response }) => {
      const room = params[0]!;
      const body = await json(request, maxBody);
      const batch = goodBatch(body);
      if (!batch) return send(response, 400, { error: 'events' });
      checkSpace();
      let last: number;
      try {
        last = store.addEvents(room, batch.member, batch.events);
      } catch (error) {
        // A number of this member already there with other content: nothing was stored; the
        // member learns its last number and sends again under new ones.
        if (!(error instanceof NumberTaken)) throw error;
        return send(response, 409, {
          error: 'taken',
          seq: error.seq,
          last: store.lastSeq(room, batch.member),
        });
      }
      tell(room, last);
      send(response, 200, { last });
    },

    getEvents: ({ params, url, response }) => {
      const room = params[0]!;
      const after = Number(url.searchParams.get('after') ?? 0);
      const events = store.events(room, Number.isSafeInteger(after) ? after : 0, PAGE, maxBody);
      // `db`: positions of another database (made anew, restored) are not these.
      send(response, 200, { events, last: store.lastPos(room), db: store.id });
    },

    pruneEvents: async ({ params, request, response }) => {
      const { upTo } = await json(request, maxBody);
      if (!upTo || typeof upTo !== 'object' || Array.isArray(upTo)) {
        return send(response, 400, { error: 'upTo' });
      }
      // What is not a member and a number is left out, as an older client may send more.
      // `fromEntries` makes own fields, also of a member named like `__proto__`.
      const wanted = Object.fromEntries(
        Object.entries(upTo).filter(
          ([member, seq]) => ID.test(member) && Number.isSafeInteger(seq),
        ),
      ) as Record<string, number>;
      send(response, 200, { removed: store.pruneEvents(params[0]!, wanted) });
    },

    deleteRoom: ({ params, response }) => {
      const room = params[0]!;
      store.deleteRoom(room);
      // Its members find it gone and leave it.
      tell(room, 0, true);
      send(response, 200, { ok: true });
    },

    seq: ({ params, url, response }) => {
      const member = url.searchParams.get('member') ?? '';
      if (!ID.test(member)) return send(response, 400, { error: 'member' });
      send(response, 200, { seq: store.lastSeq(params[0]!, member) });
    },
  };

  // "There is something new": rooms an installation listens to.
  const live = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  // An error of the server's socket (a port, a proxy) must not end the process.
  live.on('error', (error) => console.error('WebSocket:', error.message));
  const alive = new WeakSet<WebSocket>();

  /** Connections that have not sent their token yet: each costs, none is known. */
  let pending = 0;

  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy());
    const url = parse(request.url);
    if (!url || url.pathname !== LIVE_PATH) return void socket.destroy();
    if (pending >= (options.maxPending ?? MAX_PENDING)) {
      // Busy: a device tries again later, as after any lost connection.
      return void socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    }
    live.handleUpgrade(request, socket, head, (ws) => connected(ws));
  });

  function connected(ws: WebSocket) {
    let authorized = false;
    pending++;
    let counted = true;
    const settled = () => {
      if (counted) pending--;
      counted = false;
    };
    /** Closes for a missing or wrong token; one that does not finish the closing is cut. */
    const refuse = () => {
      settled();
      refused();
      ws.close(4401, 'token');
      setTimeout(() => ws.terminate(), CLOSE_WAIT_MS).unref();
    };
    // A broken frame, a message too big: \`ws\` closes that connection itself (1002, 1009), the
    // server goes on. Without a listener, the error would end the process.
    ws.on('error', () => undefined);
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    const rooms = new Set<string>();
    // The first message has to bring the token.
    const waiting = setTimeout(refuse, options.authTimeoutMs ?? AUTH_TIMEOUT_MS);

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
        if (!allowed(message?.token)) {
          clearTimeout(waiting);
          return refuse();
        }
        authorized = true;
        settled();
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
      settled();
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

  let stopping: Promise<void> | undefined;
  const shutdown = (graceMs = STOP_GRACE_MS) =>
    (stopping ??= new Promise<void>((done) => {
      clearInterval(ping);
      const cut = setTimeout(() => {
        for (const ws of live.clients) ws.terminate();
        server.closeAllConnections();
      }, graceMs);
      server.close(() => {
        clearTimeout(cut);
        done();
      });
      // Going away: the devices connect again when the server is back.
      for (const ws of live.clients) ws.close(1001, 'stopping');
      server.closeIdleConnections();
    }));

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
      if (typeof data !== 'string') return undefined;
      // Too large is said as such: the installation can then send it in another way.
      if (data.length > maxFile) throw new Refused(413, 'too large', { limit: maxFile });
      events.push({ seq, data });
    }
    return { member, events };
  }

  return Object.assign(server, { shutdown });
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

/**
 * Whether a tidied path can be stored as asked: not too long, and without control characters
 * (SQLite's `length` and `substr` stop at a NUL, so a move would cut such a path elsewhere).
 */
function goodPath(path: string): boolean {
  // eslint-disable-next-line no-control-regex -- control characters are what is refused here
  return path.length <= MAX_PATH && !/[\u0000-\u001f\u007f]/.test(path);
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

/**
 * The body as text; too much of it is a 413. The rest of a body too large is read and dropped
 * rather than the connection cut: cut, the client often gets a reset instead of the answer.
 */
function read(request: IncomingMessage, limit: number): Promise<string> {
  return new Promise((done, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on('data', (chunk: Buffer) => {
      if (size > limit) return;
      size += chunk.length;
      if (size > limit) {
        chunks.length = 0;
        fail(new Refused(413, 'too large', { limit }));
      } else {
        chunks.push(chunk);
      }
    });
    request.on('end', () => {
      // Not UTF-8: refused, rather than stored with replacement characters in it.
      try {
        done(UTF8.decode(Buffer.concat(chunks)));
      } catch {
        // ignore: not UTF-8: the request is refused with a 400.
        fail(new Refused(400, 'utf-8'));
      }
    });
    // Ended before its end (the client went away): nobody reads the answer.
    request.on('close', () => fail(new Refused(400, 'aborted')));
    request.on('error', fail);
  });
}

const UTF8 = new TextDecoder('utf-8', { fatal: true });

/** The body as a JSON object; anything else is a 400. */
async function json(request: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  const text = await read(request, limit);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Refused(400, 'json');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Refused(400, 'json');
  return value as Record<string, unknown>;
}
