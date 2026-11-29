/**
 * Every route of the server, one row each: without the token, with a wrong or an empty one
 * (401, nothing changed), with the right one (its normal answer), and with hostile values in
 * each of its parameters (an answer below 500, nothing changed where it was not asked).
 * The rows are compared with `ROUTES`, which the router dispatches by: a new route without a
 * row here fails.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { HOSTILE, type Hostile } from '../../src/lib/test/hostile.ts';
import { createTabBatServer, LIVE_PATH, ROUTES } from '../src/server.ts';
import { Store } from '../src/store.ts';
import { pause, until } from './wait.ts';

const TOKEN = 'test-token-0123456789';
/** Wrong, of the same length: the comparison must not stop at the length. */
const WRONG = 'test-token-9876543210';
/** Room and member ids as the server takes them. */
const ID = /^[\w-]{1,64}$/;
/** Node's limit for the head of a request (`--max-http-header-size`). */
const MAX_HEAD = 16 * 1024;
/** Bodies above this go by fetch (see `send`). */
const BIG_BODY = 1024 * 1024;

type RouteName = (typeof ROUTES)[number]['name'];

/** The list the rows work in; every other file and room must stay as it is. */
const ZONE = 'lists/zone';

interface Ask {
  method: string;
  path: string;
  body?: string;
}

interface Answer {
  status: number;
  body: string;
}

/** Where a request may change the store: files (by path) and rooms (by id). */
interface Scope {
  files?: (path: string) => boolean;
  rooms?: (room: string) => boolean;
}

interface Param {
  name: string;
  /** The request with `value` in this parameter; undefined where it cannot be sent. */
  ask: (value: unknown) => Ask | undefined;
  /** What that request may change. */
  scope?: (value: unknown) => Scope;
}

interface Row {
  route: RouteName;
  /** A request that works. */
  good: Ask;
  /** Its normal answer with the right token. */
  check: (answer: Answer) => void;
  params: Param[];
}

/** As the server tidies a path: no dots, no empty parts. */
const clean = (path: string) =>
  path
    .split('/')
    .filter((part) => part && part !== '.' && part !== '..')
    .join('/');
const under = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);
/** A value as text for an address (`String` of an array 10,000 deep overflows the stack). */
const text = (value: unknown): string => (typeof value === 'string' ? value : json(value));
const segment = (value: unknown) => encodeURIComponent(text(value));
/**
 * JSON of a value, also of one nested deeper than `JSON.stringify` can go on this stack: such
 * chains of one-element arrays are written without recursion.
 */
const json = (value: unknown): string => {
  const deep: string[] = [];
  const text = JSON.stringify(value, (_key, inner: unknown) => {
    let depth = 0;
    let core = inner;
    while (Array.isArray(core) && core.length === 1) {
      core = core[0];
      depth++;
    }
    if (depth < 1000) return inner;
    deep.push(`${'['.repeat(depth)}${JSON.stringify(core)}${']'.repeat(depth)}`);
    return `@@deep ${deep.length - 1}@@`;
  });
  return text.replace(/"@@deep (\d+)@@"/g, (_, i: string) => deep[Number(i)]!);
};
const parsed = (answer: Answer): unknown => JSON.parse(answer.body);

/** The address of a file with `value` as its last part. */
const fileAt = (value: unknown) => `/v1/files/${ZONE}/${segment(value)}`;

/**
 * The file an address asks for: the address parser resolves dot segments (`..`, `%2e%2e`)
 * first, then the server decodes and tidies the rest. Undefined if it is no file's address.
 */
const askedFile = (address: string): string | undefined => {
  const path = decodeURIComponent(new URL(address, 'http://server').pathname);
  return path.startsWith('/v1/files/') ? clean(path.slice('/v1/files/'.length)) : undefined;
};

const fileRoute = (scope?: Param['scope'], body?: string): Param => ({
  name: 'path',
  ask: (value) => ({ method: '', path: fileAt(value), body }),
  scope,
});

const ROWS: Row[] = [
  {
    route: 'health',
    good: { method: 'GET', path: '/v1/health' },
    check: (answer) => assert.equal((parsed(answer) as { ok: boolean }).ok, true),
    params: [],
  },
  {
    route: 'getFile',
    good: { method: 'GET', path: `/v1/files/${ZONE}/meta.json` },
    check: (answer) => assert.equal(answer.body, 'M'),
    params: [fileRoute()],
  },
  {
    route: 'putFile',
    good: { method: 'PUT', path: `/v1/files/${ZONE}/new.json`, body: 'N' },
    check: (answer) => assert.deepEqual(parsed(answer), { ok: true }),
    params: [
      fileRoute((value) => ({ files: (p) => p === askedFile(fileAt(value)) }), 'x'),
      {
        name: 'body',
        ask: (value) => ({
          method: 'PUT',
          path: `/v1/files/${ZONE}/body.json`,
          body: typeof value === 'string' ? value : json(value),
        }),
        scope: () => ({ files: (p) => p === `${ZONE}/body.json` }),
      },
    ],
  },
  {
    route: 'deleteFile',
    good: { method: 'DELETE', path: `/v1/files/${ZONE}/meta.json` },
    check: (answer) => assert.deepEqual(parsed(answer), { ok: true }),
    params: [
      fileRoute((value) => {
        const asked = askedFile(fileAt(value));
        return { files: (p) => asked !== undefined && asked.includes('/') && under(p, asked) };
      }),
    ],
  },
  {
    route: 'list',
    good: { method: 'GET', path: `/v1/list/${ZONE}` },
    check: (answer) =>
      assert.ok(
        (parsed(answer) as { entries: { name: string }[] }).entries.some(
          (entry) => entry.name === 'meta.json',
        ),
      ),
    params: [
      {
        name: 'path',
        ask: (value) => ({ method: 'GET', path: `/v1/list/${ZONE}/${segment(value)}` }),
      },
    ],
  },
  {
    route: 'move',
    good: {
      method: 'POST',
      path: '/v1/move',
      body: json({ from: `${ZONE}/from`, to: `${ZONE}/to` }),
    },
    check: (answer) => assert.deepEqual(parsed(answer), { ok: true }),
    params: [
      ...(['from', 'to'] as const).flatMap((field): Param[] => {
        const other = field === 'from' ? `${ZONE}/to` : `${ZONE}/from`;
        const body = (value: unknown) =>
          field === 'from' ? { from: value, to: other } : { from: other, to: value };
        const scope = (asked: unknown): Scope => ({
          files: (p) =>
            typeof asked === 'string' &&
            under(clean(asked), ZONE) &&
            (under(p, clean(asked)) || under(p, other)),
        });
        return [
          {
            name: field,
            ask: (value) => ({ method: 'POST', path: '/v1/move', body: json(body(value)) }),
            scope,
          },
          {
            name: `${field} as a folder`,
            ask: (value) => ({
              method: 'POST',
              path: '/v1/move',
              body: json(body(`${ZONE}/${text(value)}`)),
            }),
            scope: (value) => scope(`${ZONE}/${text(value)}`),
          },
        ];
      }),
    ],
  },
  {
    route: 'postEvents',
    good: {
      method: 'POST',
      path: '/v1/rooms/zone/events',
      body: json({ member: 'b', batch: [{ seq: 1, data: 'b1' }] }),
    },
    check: (answer) => assert.equal(typeof (parsed(answer) as { last: unknown }).last, 'number'),
    params: [
      {
        name: 'room',
        ask: (value) => ({
          method: 'POST',
          path: `/v1/rooms/${segment(value)}/events`,
          body: json({ member: 'b', batch: [{ seq: 1, data: 'x' }] }),
        }),
        scope: (value) => ({ rooms: (room) => room === text(value) }),
      },
      ...(
        [
          ['member', (value: unknown) => ({ member: value, batch: [{ seq: 1, data: 'x' }] })],
          ['batch', (value: unknown) => ({ member: 'b', batch: value })],
          ['batch entry', (value: unknown) => ({ member: 'b', batch: [value] })],
          ['seq', (value: unknown) => ({ member: 'b', batch: [{ seq: value, data: 'x' }] })],
          ['data', (value: unknown) => ({ member: 'b', batch: [{ seq: 1, data: value }] })],
        ] as const
      ).map(([name, body]): Param => ({
        name,
        ask: (value) => ({
          method: 'POST',
          path: '/v1/rooms/zone/events',
          body: json(body(value)),
        }),
        scope: () => ({ rooms: (room) => room === 'zone' }),
      })),
    ],
  },
  {
    route: 'getEvents',
    good: { method: 'GET', path: '/v1/rooms/zone/events?after=0' },
    check: (answer) =>
      assert.deepEqual(
        (parsed(answer) as { events: { data: string }[] }).events.map((event) => event.data),
        ['a1', 'a2'],
      ),
    params: [
      {
        name: 'room',
        ask: (value) => ({ method: 'GET', path: `/v1/rooms/${segment(value)}/events?after=0` }),
      },
      {
        name: 'after',
        ask: (value) => ({ method: 'GET', path: `/v1/rooms/zone/events?after=${segment(value)}` }),
      },
    ],
  },
  {
    route: 'pruneEvents',
    good: { method: 'DELETE', path: '/v1/rooms/zone/events', body: json({ upTo: { a: 2 } }) },
    check: (answer) => assert.deepEqual(parsed(answer), { removed: 1 }),
    params: [
      {
        name: 'room',
        ask: (value) => ({
          method: 'DELETE',
          path: `/v1/rooms/${segment(value)}/events`,
          body: json({ upTo: { a: 2 } }),
        }),
        scope: (value) => ({ rooms: (room) => room === text(value) }),
      },
      {
        name: 'upTo',
        ask: (value) => ({
          method: 'DELETE',
          path: '/v1/rooms/zone/events',
          body: json({ upTo: value }),
        }),
        scope: () => ({ rooms: (room) => room === 'zone' }),
      },
      {
        name: 'member in upTo',
        ask: (value) => ({
          method: 'DELETE',
          path: '/v1/rooms/zone/events',
          body: json({ upTo: { [text(value)]: 2 } }),
        }),
        scope: () => ({ rooms: (room) => room === 'zone' }),
      },
      {
        name: 'seq in upTo',
        ask: (value) => ({
          method: 'DELETE',
          path: '/v1/rooms/zone/events',
          body: json({ upTo: { a: value } }),
        }),
        scope: () => ({ rooms: (room) => room === 'zone' }),
      },
    ],
  },
  {
    route: 'deleteRoom',
    good: { method: 'DELETE', path: '/v1/rooms/zone' },
    check: (answer) => assert.deepEqual(parsed(answer), { ok: true }),
    params: [
      {
        name: 'room',
        ask: (value) => ({ method: 'DELETE', path: `/v1/rooms/${segment(value)}` }),
        scope: (value) => ({
          rooms: (room) => room === text(value),
          files: (p) =>
            under(p, `rooms/${text(value)}`) || under(p, `lists/${text(value)}/snapshots`),
        }),
      },
    ],
  },
  {
    route: 'seq',
    good: { method: 'GET', path: '/v1/rooms/zone/seq?member=a' },
    check: (answer) => assert.deepEqual(parsed(answer), { seq: 2 }),
    params: [
      {
        name: 'room',
        ask: (value) => ({ method: 'GET', path: `/v1/rooms/${segment(value)}/seq?member=a` }),
      },
      {
        name: 'member',
        ask: (value) => ({ method: 'GET', path: `/v1/rooms/zone/seq?member=${segment(value)}` }),
      },
    ],
  },
];

// The file rows build their request without a method: it is the row's.
for (const row of ROWS) {
  for (const param of row.params) {
    const ask = param.ask;
    param.ask = (value) => {
      const built = ask(value);
      return built && { ...built, method: built.method || row.good.method };
    };
  }
}

/** The store as files and events, to see what a request changed. */
interface Snapshot {
  files: Map<string, string>;
  rooms: Map<string, string>;
  newest: Map<string, number>;
}

describe('every route', () => {
  let store: Store;
  let server: ReturnType<typeof createTabBatServer>;
  let port = 0;
  const sockets: WebSocket[] = [];

  /**
   * A request with the token as given. Raw, so that the path goes as it is (fetch would tidy
   * it); a big body goes by fetch, which reads an early answer (413) while it still sends.
   */
  const send = async (ask: Ask, token: string | null = TOKEN): Promise<Answer> => {
    if (ask.body !== undefined && ask.body.length > BIG_BODY) {
      const headers: Record<string, string> =
        token === null ? {} : { Authorization: `Bearer ${token}` };
      const answer = await fetch(`http://127.0.0.1:${port}${ask.path}`, {
        method: ask.method,
        headers,
        body: ask.body,
      });
      return { status: answer.status, body: await answer.text() };
    }
    return new Promise((done, fail) => {
      let status = 0;
      const headers: Record<string, string> = {};
      if (token !== null) headers.Authorization = `Bearer ${token}`;
      // Node sends a body of DELETE only with its length.
      if (ask.body !== undefined) headers['Content-Length'] = String(Buffer.byteLength(ask.body));
      const outgoing = request(
        { host: '127.0.0.1', port, path: ask.path, method: ask.method, headers, agent: false },
        (incoming) => {
          status = incoming.statusCode ?? 0;
          const chunks: Buffer[] = [];
          incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
          incoming.on('end', () => done({ status, body: Buffer.concat(chunks).toString('utf8') }));
          incoming.on('error', () => done({ status, body: '' }));
        },
      );
      // The server may answer (413) and close before all of a big request is sent. A head
      // beyond Node's limit is refused by Node itself (431), often before it can be read.
      outgoing.on('error', (error) => {
        if (status) done({ status, body: '' });
        else if (ask.path.length > MAX_HEAD) done({ status: 431, body: '' });
        else fail(error);
      });
      outgoing.end(ask.body);
    });
  };

  const snapshot = (): Snapshot => {
    const files = new Map(store.files().map((file) => [file.path, store.get(file.path)!.data]));
    const rooms = new Map<string, string>();
    const newest = new Map<string, number>();
    for (const { room } of store.eventRooms()) {
      const events = store.events(room, 0, 1_000_000);
      rooms.set(room, JSON.stringify(events));
      for (const event of events) {
        const key = `${room}\n${event.member}`;
        newest.set(key, Math.max(newest.get(key) ?? 0, event.seq));
      }
    }
    return { files, rooms, newest };
  };

  const changed = (a: Map<string, unknown>, b: Map<string, unknown>) =>
    [...new Set([...a.keys(), ...b.keys()])].filter((key) => a.get(key) !== b.get(key));

  /** Asserts that only what the scope allows changed, and no member lost its newest event. */
  const assertOnly = (before: Snapshot, scope: Scope, what: string) => {
    const now = snapshot();
    for (const path of changed(before.files, now.files)) {
      assert.ok(scope.files?.(path), `${what}: changed the file ${JSON.stringify(path)}`);
    }
    for (const room of changed(before.rooms, now.rooms)) {
      assert.ok(scope.rooms?.(room), `${what}: changed the room ${JSON.stringify(room)}`);
    }
    for (const [key, seq] of before.newest) {
      const room = key.split('\n')[0]!;
      if (!now.rooms.has(room) && scope.rooms?.(room)) continue; // the room was deleted
      assert.ok((now.newest.get(key) ?? 0) >= seq, `${what}: lost the newest event of ${key}`);
    }
  };

  /** Files and events every request starts from, among them neighbours that must stay. */
  const reset = () => {
    for (const file of store.files()) store.delete(file.path);
    for (const { room } of store.eventRooms()) store.deleteEvents(room);
    for (const [path, data] of [
      [`${ZONE}/meta.json`, 'M'],
      [`${ZONE}/from/f1`, 'F1'],
      [`${ZONE}/from/f2`, 'F2'],
      // Neighbours: another case, a longer name, another root, the room's own folder.
      ['lists/ZONE/meta.json', 'case'],
      ['lists/zonex/meta.json', 'longer'],
      ['lists/keep/meta.json', 'keep'],
      ['lists/keep/snapshots/1', 'snap'],
      ['backups/zone/1.json', 'backup'],
      ['Tab-Bat/zone/state.json', 'sync'],
      ['rooms/keep/meta.json', 'old room'],
    ]) {
      store.put(path!, data!);
    }
    store.addEvents('zone', 'a', [
      { seq: 1, data: 'a1' },
      { seq: 2, data: 'a2' },
    ]);
    store.addEvents('keep', 'a', [{ seq: 1, data: 'k1' }]);
    store.addEvents('ZONE', 'a', [{ seq: 1, data: 'K1' }]);
  };

  before(async () => {
    store = new Store(join(mkdtempSync(join(tmpdir(), 'tbs-routes-')), 'db.sqlite'));
    server = createTabBatServer(store, TOKEN, { authTimeoutMs: 1_000 });
    await new Promise<void>((done) => server.listen(0, done));
    port = (server.address() as AddressInfo).port;
  });
  after(() => {
    // Sockets a failed test left open would keep the server, and the run, from ending.
    for (const ws of sockets) ws.terminate();
    server.close();
    server.closeAllConnections();
    store.close();
  });

  it('has a row for each route, and each row is its route', () => {
    assert.deepEqual(ROWS.map((row) => row.route).sort(), ROUTES.map((route) => route.name).sort());
    for (const row of ROWS) {
      const route = ROUTES.find((route) => route.name === row.route)!;
      assert.equal(row.good.method, route.method, row.route);
      assert.match(decodeURIComponent(row.good.path.split('?')[0]!), route.path, row.route);
    }
  });

  describe('the token', () => {
    for (const row of ROWS) {
      const open = ROUTES.some((route) => route.name === row.route && 'open' in route);
      it(`${row.route}: ${open ? 'answers without one' : '401 without the right one, nothing changed'}`, async () => {
        reset();
        // A listener of the room: a refused request tells it nothing.
        const listener = await listen(['zone', 'keep']);
        const before = snapshot();
        for (const token of [null, '', WRONG, `${TOKEN}x`, TOKEN.slice(0, -1)]) {
          const answer = await send(row.good, token);
          if (open) {
            assert.equal(answer.status, 200);
            row.check(answer);
          } else {
            assert.equal(answer.status, 401, `token ${JSON.stringify(token)}`);
            assert.deepEqual(parsed(answer), { error: 'token' });
          }
          assertOnly(before, {}, `${row.route} with token ${JSON.stringify(token)}`);
        }
        // A fixed wait: no notice may come for a refused request.
        await pause(50);
        assert.deepEqual(listener.messages.slice(2), [], 'no notice for a refused request');
        listener.ws.close();

        const answer = await send(row.good);
        assert.equal(answer.status, 200, answer.body);
        row.check(answer);
      });
    }

    it('the token is checked before an unknown route, too', async () => {
      assert.equal((await send({ method: 'GET', path: '/v1/nothing' }, null)).status, 401);
      assert.equal((await send({ method: 'GET', path: '/v1/nothing' })).status, 404);
      assert.equal((await send({ method: 'POST', path: '/v1/files/a/b' }, null)).status, 401);
      assert.equal((await send({ method: 'POST', path: '/v1/files/a/b' })).status, 404);
    });

    it('hostile tokens in the header are a 401', async () => {
      const printable = HOSTILE.filter(
        (hostile) =>
          typeof hostile.value === 'string' &&
          hostile.value.length < 8 * 1024 &&
          /^[\x20-\x7e]*$/.test(hostile.value),
      );
      assert.ok(printable.length > 5);
      for (const hostile of printable) {
        const answer = await send(ROWS[1]!.good, hostile.value as string);
        assert.equal(answer.status, 401, hostile.name);
      }
    });
  });

  describe('hostile values in each parameter', () => {
    for (const row of ROWS) {
      for (const param of row.params) {
        it(`${row.route}: ${param.name}`, async () => {
          for (const hostile of HOSTILE) {
            const ask = sendable(param, hostile);
            if (!ask) continue;
            reset();
            const before = snapshot();
            const answer = await send(ask);
            const what = `${row.route} ${param.name} = ${hostile.name}: ${answer.status} ${answer.body.slice(0, 80)}`;
            assert.ok(answer.status >= 200 && answer.status < 500, what);
            assert.notEqual(answer.status, 401, what);
            assertOnly(
              before,
              answer.status < 300 ? (param.scope?.(hostile.value) ?? {}) : {},
              what,
            );
          }
          // Still running.
          assert.equal((await send({ method: 'GET', path: '/v1/health' }, null)).status, 200);
        });
      }
    }
  });

  describe('paths', () => {
    const put = (path: string) => send({ method: 'PUT', path: `/v1/files/${path}`, body: 'P' });
    const stored = (path: string) => store.get(path)?.data;

    it('encoded slashes and dots, backslashes, NUL, characters outside the BMP', async () => {
      /** The path asked for, and the file written, or the status of a refusal. */
      const cases: [string, string | number][] = [
        // Encoded slashes are slashes; dots that are a whole part are resolved by the address
        // parser (out of `/v1/files/`: no route), other dots are dropped.
        [`${ZONE}/a%2Fb`, `${ZONE}/a/b`],
        [`${ZONE}/x/%2e%2e/y`, `${ZONE}/y`],
        [`${ZONE}/%2e%2e/%2E%2E/%2e%2e/c`, 404],
        [`${ZONE}/..%2F..%2F..%2Fd`, `${ZONE}/d`],
        [`${ZONE}/%2e%2e%2f`, ZONE],
        // A backslash is a name: raw, the address parser makes it a slash.
        [`${ZONE}/e%5Cf`, `${ZONE}/e\\f`],
        [`${ZONE}/g\\h`, `${ZONE}/g/h`],
        [`${ZONE}/%F0%9F%98%80`, `${ZONE}/\u{1F600}`],
        // Refused: NUL and other control characters, a lone surrogate.
        [`${ZONE}/i%00j`, 400],
        [`${ZONE}/k%0Al`, 400],
        [`${ZONE}/%ED%A0%80`, 400],
      ];
      for (const [path, target] of cases) {
        reset();
        const before = snapshot();
        const answer = await put(path);
        if (typeof target === 'number') {
          assert.equal(answer.status, target, path);
          assertOnly(before, {}, path);
        } else {
          assert.equal(answer.status, 200, path);
          assert.equal(stored(target), 'P', path);
          assertOnly(before, { files: (p) => p === target }, path);
        }
      }
    });

    it('a path of several KiB is an answer, never a 500', async () => {
      reset();
      const long = `${ZONE}/${'k'.repeat(3 * 1024)}`;
      assert.equal((await put(long)).status, 200);
      assert.equal(stored(long), 'P');
      for (const method of ['GET', 'PUT', 'DELETE']) {
        const answer = await send({
          method,
          path: `/v1/files/${ZONE}/${'k'.repeat(5 * 1024)}`,
          body: 'x',
        });
        assert.equal(answer.status, 400, method);
      }
      assert.equal(
        (await send({ method: 'GET', path: `/v1/list/${'k'.repeat(5 * 1024)}` })).status,
        400,
      );
      // Far beyond SQLite's limit for patterns: the body may hold what an address cannot.
      for (const body of [
        { from: `${ZONE}/from`, to: `${ZONE}/${'k'.repeat(60_000)}` },
        { from: `${ZONE}/${'k'.repeat(60_000)}`, to: `${ZONE}/to` },
      ]) {
        const before = snapshot();
        const answer = await send({ method: 'POST', path: '/v1/move', body: json(body) });
        assert.equal(answer.status, 400);
        assertOnly(before, {}, 'move with a long path');
      }
    });

    it('moves a folder whose name has characters outside the BMP', async () => {
      reset();
      const from = `${ZONE}/\u{1F600}x`;
      store.put(`${from}/f1`, '1');
      store.put(`${from}/f2`, '2');
      const answer = await send({
        method: 'POST',
        path: '/v1/move',
        body: json({ from, to: `${ZONE}/y` }),
      });
      assert.equal(answer.status, 200);
      assert.equal(stored(`${ZONE}/y/f1`), '1');
      assert.equal(stored(`${ZONE}/y/f2`), '2');
      assert.equal(store.exists(from), false);
    });

    it('a move with NUL is refused', async () => {
      reset();
      store.put(`${ZONE}/a\u0000b/f`, 'n');
      const before = snapshot();
      const answer = await send({
        method: 'POST',
        path: '/v1/move',
        body: json({ from: `${ZONE}/a\u0000b`, to: `${ZONE}/c` }),
      });
      assert.equal(answer.status, 400);
      assertOnly(before, {}, 'move with NUL');
    });

    it('folders differ by case', async () => {
      reset();
      store.put('lists/abc/f', 'lower');
      const removed = await send({ method: 'DELETE', path: '/v1/files/lists/ABC' });
      assert.equal(removed.status, 200);
      assert.equal(stored('lists/abc/f'), 'lower');
      const moved = await send({
        method: 'POST',
        path: '/v1/move',
        body: json({ from: `${ZONE}/from`, to: 'lists/ABC' }),
      });
      assert.equal(moved.status, 200, 'lists/ABC is free though lists/abc is taken');
      assert.equal(stored('lists/ABC/f1'), 'F1');
      assert.equal(stored('lists/abc/f'), 'lower');
      const listed = parsed(await send({ method: 'GET', path: '/v1/list/LISTS' })) as {
        entries: unknown[];
      };
      assert.deepEqual(listed.entries, []);
    });

    it('a member named like an inherited field is pruned like any other', async () => {
      reset();
      store.addEvents('zone', '__proto__', [
        { seq: 1, data: 'p1' },
        { seq: 2, data: 'p2' },
      ]);
      const answer = await send({
        method: 'DELETE',
        path: '/v1/rooms/zone/events',
        body: '{"upTo": {"__proto__": 2}}',
      });
      assert.deepEqual(parsed(answer), { removed: 1 });
      assert.equal(store.lastSeq('zone', '__proto__'), 2);
    });
  });

  describe('the WebSocket', () => {
    it('a connection without the right token gets no notices', async () => {
      reset();
      const authorized = await listen(['zone']);
      const silent = socket();
      const roomsOnly = socket();
      const tokens = [WRONG, '', `${TOKEN}x`, null].map(() => socket());
      await Promise.all([silent, roomsOnly, ...tokens].map((s) => s.opened));
      roomsOnly.ws.send(json({ rooms: ['zone'] }));
      [WRONG, '', `${TOKEN}x`, null].forEach((token, i) =>
        tokens[i]!.ws.send(json({ token, rooms: ['zone'] })),
      );
      // While the silent one is still open, things happen in the room.
      await send({
        method: 'POST',
        path: '/v1/rooms/zone/events',
        body: json({ member: 'b', batch: [{ seq: 1, data: 'b1' }] }),
      });
      await send({ method: 'PUT', path: `/v1/files/${ZONE}/meta.json`, body: 'M2' });
      await send({ method: 'DELETE', path: '/v1/rooms/zone' });
      await until(() => authorized.messages.length >= 4);
      assert.equal(silent.ws.readyState, WebSocket.OPEN, 'still waiting for its token');
      assert.equal(authorized.messages.length, 4);
      for (const s of [silent, roomsOnly, ...tokens]) assert.deepEqual(s.messages, []);
      for (const s of [roomsOnly, ...tokens]) assert.equal(await s.closed, 4401);
      assert.equal(await silent.closed, 4401);
      assert.deepEqual(silent.messages, []);
      authorized.ws.close();
    });

    it('hostile tokens and rooms', async () => {
      reset();
      for (const hostile of HOSTILE.filter((h) => !h.notJson)) {
        const wrong = socket();
        await wrong.opened;
        wrong.ws.send(json({ token: hostile.value, rooms: ['zone'] }));
        assert.ok([4401, 1009].includes(await wrong.closed), hostile.name);
        assert.deepEqual(wrong.messages, [], hostile.name);

        for (const rooms of [hostile.value, [hostile.value], ['zone', hostile.value]]) {
          // As the first message and as a later one.
          for (const later of [false, true]) {
            const s = socket();
            await s.opened;
            if (later) s.ws.send(json({ token: TOKEN }));
            s.ws.send(json(later ? { rooms } : { token: TOKEN, rooms }));
            const sent: unknown[] = Array.isArray(rooms) ? rooms : [];
            const fair = sent.filter((room) => typeof room === 'string' && ID.test(room));
            const what = `${hostile.name} in ${json(rooms).slice(0, 40)}`;
            // A round trip after it: the answers to the rooms come before this one's.
            if (s.ws.readyState === WebSocket.OPEN) {
              const answered = new Promise((done) => s.ws.once('pong', done));
              s.ws.ping();
              await Promise.race([answered, s.closed]);
            } else {
              await s.closed;
            }
            for (const message of s.messages) {
              assert.ok(ID.test(message.room) && sent.includes(message.room), what);
            }
            if (s.ws.readyState === WebSocket.OPEN) {
              assert.equal(s.messages.length, new Set(fair).size, what);
            } else {
              assert.equal(await s.closed, 1009, `${what}: too big is the only reason to close`);
            }
            s.ws.close();
          }
        }
      }
      assert.equal((await send({ method: 'GET', path: '/v1/health' }, null)).status, 200);
    });
  });

  /** A WebSocket and the notices it gets; `closed` resolves with the close code. */
  function socket() {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${LIVE_PATH}`);
    sockets.push(ws);
    const messages: { room: string; last: number }[] = [];
    ws.on('message', (data) => messages.push(JSON.parse(String(data))));
    ws.on('error', () => undefined);
    const opened = new Promise<boolean>((done) => {
      ws.on('open', () => done(true));
      ws.on('error', () => done(false));
    });
    const closed = new Promise<number>((done) => ws.on('close', (code) => done(code)));
    return { ws, messages, opened, closed };
  }

  /** An authorized socket that listens to rooms, after their first notices. */
  async function listen(rooms: string[]) {
    const s = socket();
    await s.opened;
    s.ws.send(json({ token: TOKEN, rooms }));
    await until(() => s.messages.length >= rooms.length);
    return s;
  }
});

/** The request of a parameter with a hostile value, if it can be sent at all. */
function sendable(param: Param, hostile: Hostile): Ask | undefined {
  // Values without a JSON form fit no body and no address.
  if (hostile.notJson) return undefined;
  return param.ask(hostile.value);
}
