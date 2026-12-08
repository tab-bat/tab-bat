/**
 * What comes from outside and is wrong: the server answers with an
 * error and goes on; nothing it stores becomes unreadable.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format } from 'node:util';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { readEnv } from '../src/env.ts';
import { createTabBatServer, FEATURES, VERSION } from '../src/server.ts';
import { Store, StoreError } from '../src/store.ts';
import { pause, until } from './wait.ts';

const TOKEN = 'test-token-0123456789';
/** The server's folder: the child processes run from it. */
const SERVER = join(import.meta.dirname, '..');
const dir = () => mkdtempSync(join(tmpdir(), 'tbs-hard-'));

/**
 * Sends raw bytes, each part once the server answered the one before, and collects what
 * comes back until the server closes the connection or `enough` holds for the answer.
 */
function raw(
  port: number,
  bytes: (Buffer | string)[],
  enough: (answer: string) => boolean = () => false,
): Promise<string> {
  return new Promise((done) => {
    const socket = connect(port, '127.0.0.1');
    let text = '';
    let closed = false;
    socket.on('data', (chunk) => {
      text += chunk.toString('latin1');
      if (enough(text)) socket.destroy();
    });
    socket.on('error', () => undefined);
    socket.on('close', () => {
      closed = true;
      done(text);
    });
    socket.on('connect', async () => {
      for (const [index, part] of bytes.entries()) {
        const before = text.length;
        socket.write(part);
        if (index < bytes.length - 1) await until(() => closed || text.length > before);
      }
    });
  });
}

/** A whole HTTP head has come back. */
const head = (answer: string) => answer.includes('\r\n\r\n');

const upgrade = (path: string) =>
  `GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n` +
  'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n';

/** A WebSocket and the messages it gets; `closed` resolves with the close code. */
function socket(url: string) {
  const ws = new WebSocket(url);
  const messages: { room: string; last: number }[] = [];
  ws.on('message', (data) => messages.push(JSON.parse(String(data))));
  ws.on('error', () => undefined);
  const opened = new Promise<boolean>((done) => {
    ws.on('open', () => done(true));
    ws.on('unexpected-response', () => done(false));
    ws.on('error', () => done(false));
  });
  const closed = new Promise<number>((done) => ws.on('close', (code) => done(code)));
  return { ws, messages, opened, closed };
}

describe('hardening', () => {
  let base = '';
  let port = 0;
  let store: Store;
  let server: ReturnType<typeof createTabBatServer>;
  const call = (path: string, init: RequestInit = {}, token = TOKEN) =>
    fetch(base + path, { ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers } });
  const post = (path: string, body: unknown, method = 'POST') =>
    call(path, { method, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const health = async () => (await fetch(`${base}/v1/health`)).status;

  before(async () => {
    store = new Store(join(dir(), 'db.sqlite'));
    server = createTabBatServer(store, TOKEN, { authTimeoutMs: 300 });
    await new Promise<void>((done) => server.listen(0, done));
    port = (server.address() as AddressInfo).port;
    base = `http://127.0.0.1:${port}`;
  });
  after(() => {
    server.close();
    server.closeAllConnections();
  });

  it('health tells the version and what the server can do', async () => {
    const { limits, release, ...body } = await (await fetch(`${base}/v1/health`)).json();
    assert.deepEqual(body, { ok: true, version: VERSION, features: FEATURES });
    assert.equal(typeof limits, 'object');
    assert.equal(typeof release, 'string');
    assert.ok(FEATURES.includes('prune') && FEATURES.includes('auth-message'));
  });

  describe('nothing from outside ends the process', () => {
    it('an upgrade to `//` without a token', async () => {
      await raw(port, [upgrade('//')]);
      await raw(port, [upgrade('//[')]);
      await raw(port, [upgrade('http://[')]);
      assert.equal(await health(), 200);
    });

    it('the same as plain HTTP', async () => {
      const answer = await raw(port, ['GET // HTTP/1.1\r\nHost: x\r\n\r\n'], head);
      assert.match(answer, /^HTTP\/1.1 400/);
      assert.equal(await health(), 200);
    });

    it('a broken frame after the handshake', async () => {
      // A text frame without a mask: clients must mask theirs.
      const frame = Buffer.from([0x81, 0x02, 0x68, 0x69]);
      const answer = await raw(port, [upgrade('/v1/live'), frame]);
      assert.match(answer, /^HTTP\/1.1 101/);
      assert.equal(await health(), 200);
    });

    it('a broken data file gives a message to read', () => {
      const file = join(dir(), 'broken.sqlite');
      writeFileSync(file, 'this is not a database, not at all '.repeat(200));
      assert.throws(
        () => new Store(file),
        (error: unknown) => {
          assert.ok(error instanceof StoreError);
          assert.match(error.message, /broken\.sqlite.*backup/s);
          return true;
        },
      );
      const run = spawnSync(process.execPath, ['src/main.ts'], {
        env: { ...process.env, TAB_BAT_TOKEN: TOKEN, DATA: file, PORT: '0' },
        cwd: SERVER,
        encoding: 'utf8',
      });
      assert.equal(run.status, 1);
      assert.match(run.stderr, /cannot be opened as a database/);
      assert.doesNotMatch(run.stderr, /\n\s+at /);
    });

    it('the command line does not make a file where DATA points wrong', () => {
      const file = join(dir(), 'wrong', 'tab-bat.sqlite');
      const run = spawnSync(process.execPath, ['src/cli.ts', 'stats'], {
        env: { ...process.env, DATA: file },
        cwd: SERVER,
        encoding: 'utf8',
      });
      assert.equal(run.status, 1);
      assert.match(run.stderr, /No file/);
      assert.equal(existsSync(file), false);
    });
  });

  describe('events are checked', () => {
    const events = (room: string) => call(`/v1/rooms/${room}/events?after=0`);

    it('turns away what Tab-Bat does not make, and the list stays readable', async () => {
      assert.equal(
        (await post('/v1/rooms/l1/events', { member: 'a', batch: [{ seq: 1, data: 'ok' }] }))
          .status,
        200,
      );
      const bad: unknown[] = [
        // 1. a number beyond safe integers
        { member: 'a', batch: [{ seq: 2 ** 53, data: 'x' }] },
        // 2. a number that never grows
        { member: 'a', batch: [{ seq: 1e300, data: 'x' }] },
        // 3. negative, zero, beyond the range
        { member: 'a', batch: [{ seq: -1, data: 'x' }] },
        { member: 'a', batch: [{ seq: 0, data: 'x' }] },
        { member: 'a', batch: [{ seq: 2 ** 31 + 1, data: 'x' }] },
        { member: 'a', batch: [{ seq: 1.5, data: 'x' }] },
        // 4. data that is not text, members that are not ids
        { member: 'a', batch: [{ seq: 2, data: null }] },
        { member: 'a', batch: [{ seq: 2, data: 5 }] },
        { member: 'a', batch: [{ seq: 2, data: {} }] },
        { member: 'a', batch: [{ seq: 2 }] },
        { member: {}, batch: [{ seq: 2, data: 'x' }] },
        { member: '', batch: [{ seq: 2, data: 'x' }] },
        { member: 'a/b', batch: [{ seq: 2, data: 'x' }] },
        { member: 'x'.repeat(65), batch: [{ seq: 2, data: 'x' }] },
        { member: 'a', batch: [null] },
        { member: 'a', batch: 'x' },
        { member: 'a', batch: Array.from({ length: 5001 }, (_, i) => ({ seq: i + 2, data: '' })) },
        { member: 'a' },
      ];
      for (const body of bad) {
        const response = await post('/v1/rooms/l1/events', body);
        assert.equal(response.status, 400, JSON.stringify(body).slice(0, 80));
        assert.deepEqual(await response.json(), { error: 'events' });
      }
      assert.equal((await post('/v1/rooms/l1/events', '{broken')).status, 400);
      assert.equal((await post('/v1/rooms/l1/events', '[1]')).status, 400);

      const page = (await (await events('l1')).json()) as { events: { data: string }[] };
      assert.deepEqual(
        page.events.map((e) => e.data),
        ['ok'],
      );
      assert.deepEqual(await (await call('/v1/rooms/l1/seq?member=a')).json(), { seq: 1 });
      assert.equal((await call('/v1/rooms/l1/seq?member=')).status, 400);
      assert.equal((await call('/v1/rooms/l1/seq')).status, 400);
    });

    it('a list poisoned by an older server stays readable', async () => {
      // As the old `INSERT OR IGNORE` let through.
      store.addEvents('old', 'a', [{ seq: 1, data: 'fine' }]);
      store.addEvents('old', 'a', [{ seq: 2 ** 53, data: 'bad' }]);
      const page = (await (await events('old')).json()) as { events: { data: string }[] };
      assert.deepEqual(
        page.events.map((e) => e.data),
        ['fine'],
      );
      assert.deepEqual(await (await call('/v1/rooms/old/seq?member=a')).json(), { seq: 1 });
    });

    it('prunes over HTTP; upTo has to be an object', async () => {
      await post('/v1/rooms/p1/events', {
        member: 'a',
        batch: [1, 2, 3].map((seq) => ({ seq, data: `a${seq}` })),
      });
      for (const body of [{ upTo: [1, 2] }, { upTo: 5 }, {}, [], 'x']) {
        assert.equal((await post('/v1/rooms/p1/events', body, 'DELETE')).status, 400);
      }
      const response = await post(
        '/v1/rooms/p1/events',
        { upTo: { a: 2, 'b/c': 1, d: 'x', '@pos': 7 } },
        'DELETE',
      );
      assert.deepEqual(await response.json(), { removed: 2 });
    });
  });

  describe('error answers', () => {
    it('a broken path is a 400, also without a token', async () => {
      const response = await fetch(`${base}/v1/%`);
      assert.equal(response.status, 400);
      assert.equal((await call('/v1/files/%E0%A4%A')).status, 400);
    });

    it('move checks its paths and does not overwrite', async () => {
      await call('/v1/files/Tab-Bat/m1/a.json', { method: 'PUT', body: 'A' });
      await call('/v1/files/Tab-Bat/m2/b.json', { method: 'PUT', body: 'B' });
      const move = (body: unknown) => post('/v1/move', body);
      for (const body of [
        { from: 5, to: {} },
        { from: 'Tab-Bat/m1' },
        { from: 'Tab-Bat', to: 'Other/x' },
        { from: 'Tab-Bat/m1', to: 'backups/m1' },
        { from: 'Tab-Bat/m1', to: 'Tab-Bat/m1/inner' },
        { from: 'Tab-Bat/m1', to: 'x' },
      ]) {
        const response = await move(body);
        assert.equal(response.status, 400, JSON.stringify(body));
      }
      assert.equal((await post('/v1/move', 'not json')).status, 400);
      const taken = await move({ from: 'Tab-Bat/m1', to: 'Tab-Bat/m2' });
      assert.equal(taken.status, 409);
      assert.deepEqual(await taken.json(), { error: 'taken' });
      assert.equal(await (await call('/v1/files/Tab-Bat/m2/b.json')).text(), 'B');
      assert.equal(await (await call('/v1/files/Tab-Bat/m1/a.json')).text(), 'A');
    });

    it('whole roots cannot be deleted with one request', async () => {
      await call('/v1/files/lists/x/meta.json', { method: 'PUT', body: 'L' });
      await call('/v1/files/backups/d/1.json', { method: 'PUT', body: 'B' });
      for (const root of ['lists', 'backups', '/lists/', 'lists/.']) {
        const response = await call(`/v1/files/${root}`, { method: 'DELETE' });
        assert.equal(response.status, 400, root);
      }
      assert.equal(await (await call('/v1/files/lists/x/meta.json')).text(), 'L');
      assert.equal(await (await call('/v1/files/backups/d/1.json')).text(), 'B');
      assert.equal((await call('/v1/files/backups/d', { method: 'DELETE' })).status, 200);
      assert.equal((await call('/v1/files/backups/d/1.json')).status, 404);
    });

    it('a single file at the root can be removed, and only that file', async () => {
      await call('/v1/files/keycheck.json', { method: 'PUT', body: 'K' });
      await call('/v1/files/keycheck.json/x.json', { method: 'PUT', body: 'X' });
      await call('/v1/files/lists/x/meta.json', { method: 'PUT', body: 'L' });
      assert.equal((await call('/v1/files/keycheck.json', { method: 'DELETE' })).status, 200);
      assert.equal((await call('/v1/files/keycheck.json')).status, 404);
      // Not a folder of the same name, and still no whole root.
      assert.equal(await (await call('/v1/files/keycheck.json/x.json')).text(), 'X');
      assert.equal((await call('/v1/files/lists', { method: 'DELETE' })).status, 400);
      assert.equal((await call('/v1/files/missing.json', { method: 'DELETE' })).status, 400);
      assert.equal(await (await call('/v1/files/lists/x/meta.json')).text(), 'L');
    });

    it('too much is a 413', async () => {
      const big = 'x'.repeat(4 * 1024 * 1024 + 1);
      assert.equal((await call('/v1/files/Tab-Bat/big', { method: 'PUT', body: big })).status, 413);
      const huge = JSON.stringify({ member: 'a', batch: [{ seq: 1, data: 'x'.repeat(9 << 20) }] });
      assert.equal((await post('/v1/rooms/big/events', huge)).status, 413);
      assert.equal(await health(), 200);
    });

    it('a 500 tells nothing of the inside', async () => {
      const broken = new Store(join(dir(), 'closed.sqlite'));
      const other = createTabBatServer(broken, TOKEN);
      await new Promise<void>((done) => other.listen(0, done));
      broken.close();
      const errors: unknown[] = [];
      const log = console.error;
      console.error = (...args: unknown[]) => errors.push(args);
      try {
        const response = await fetch(
          `http://127.0.0.1:${(other.address() as AddressInfo).port}/v1/list`,
          { headers: { Authorization: `Bearer ${TOKEN}` } },
        );
        assert.equal(response.status, 500);
        assert.deepEqual(await response.json(), { error: 'server' });
        assert.equal(errors.length, 1);
      } finally {
        console.error = log;
        other.close();
        other.closeAllConnections();
      }
    });

    it('a path with format characters does not bend the logged line', async () => {
      // `%s` alone is no address (a 400 before anything is logged); an "é" (`%c3%a9`) or a
      // Cyrillic letter (`%d0%b0`) in a file name is, and `%c` and `%d` are what
      // `console.error` would read as a format, taking the error as their value.
      const broken = new Store(join(dir(), 'closed.sqlite'));
      const other = createTabBatServer(broken, TOKEN);
      await new Promise<void>((done) => other.listen(0, done));
      broken.close();
      const path = '/v1/files/caf%c3%a9-%d0%b0.json';
      const errors: unknown[][] = [];
      const log = console.error;
      console.error = (...args: unknown[]) => errors.push(args);
      try {
        const port = (other.address() as AddressInfo).port;
        const answer = await raw(
          port,
          [`GET ${path} HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${TOKEN}\r\n\r\n`],
          (text) => text.includes('"server"'),
        );
        assert.match(answer, /^HTTP\/1\.1 500/);
        assert.equal(errors.length, 1);
        const args = errors[0]!;
        const error = args.at(-1);
        assert.ok(error instanceof Error);
        // What the console writes: the arguments formatted as `console.error` formats them.
        const line = format(...args);
        assert.ok(line.startsWith(`GET ${path}: `), line);
        assert.ok(line.includes(error.message), line);
      } finally {
        console.error = log;
        other.close();
        other.closeAllConnections();
      }
    });

    it('with a limit for the data, writing is refused (507), deleting is not', async () => {
      const limited = new Store(join(dir(), 'limited.sqlite'));
      const other = createTabBatServer(limited, TOKEN, { maxDataBytes: 1 });
      await new Promise<void>((done) => other.listen(0, done));
      const at = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
      const headers = { Authorization: `Bearer ${TOKEN}` };
      try {
        const put = await fetch(`${at}/v1/files/a/b`, { method: 'PUT', body: 'x', headers });
        assert.equal(put.status, 507);
        const events = await fetch(`${at}/v1/rooms/r/events`, {
          method: 'POST',
          body: JSON.stringify({ member: 'a', batch: [{ seq: 1, data: 'x' }] }),
          headers,
        });
        assert.equal(events.status, 507);
        const remove = await fetch(`${at}/v1/files/a/b`, { method: 'DELETE', headers });
        assert.equal(remove.status, 200);
      } finally {
        other.close();
        other.closeAllConnections();
      }
    });

    it('with a limit for the data, deleting makes room again (no compacting needed)', async () => {
      const limited = new Store(join(dir(), 'refilled.sqlite'));
      const empty = limited.size();
      const other = createTabBatServer(limited, TOKEN, { maxDataBytes: empty + 1024 * 1024 });
      await new Promise<void>((done) => other.listen(0, done));
      const at = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
      const headers = { Authorization: `Bearer ${TOKEN}` };
      try {
        // Past the limit: about 2 MB in many files.
        for (let i = 0; i < 40; i++) limited.put(`lists/l1/big/${i}`, 'x'.repeat(50_000));
        const full = await fetch(`${at}/v1/files/a/b`, { method: 'PUT', body: 'x', headers });
        assert.equal(full.status, 507);
        const remove = await fetch(`${at}/v1/files/lists/l1`, { method: 'DELETE', headers });
        assert.equal(remove.status, 200);
        const put = await fetch(`${at}/v1/files/a/b`, { method: 'PUT', body: 'x', headers });
        assert.equal(put.status, 200);
      } finally {
        other.close();
        other.closeAllConnections();
        limited.close();
      }
    });

    it('main.ts does not start with an empty, short or simple token', () => {
      for (const token of ['', 'short', 'aaaaaaaaaaaaaaaaaaaa', 'abababababababababab']) {
        const run = spawnSync(process.execPath, ['src/main.ts'], {
          env: { ...process.env, TAB_BAT_TOKEN: token, DATA: join(dir(), 'x.sqlite'), PORT: '0' },
          cwd: SERVER,
          encoding: 'utf8',
        });
        assert.equal(run.status, 1, token);
        assert.match(run.stderr, /TAB_BAT_TOKEN/);
      }
    });

    it('main.ts does not start with a size limit or port that is not a number', () => {
      for (const [name, value] of [
        ['MAX_DATA_MB', '500MB'],
        ['PORT', 'abc'],
        ['PORT', '70000'],
      ] as const) {
        const run = spawnSync(process.execPath, ['src/main.ts'], {
          env: {
            ...process.env,
            TAB_BAT_TOKEN: TOKEN,
            DATA: join(dir(), 'x.sqlite'),
            PORT: '0',
            MAX_DATA_MB: '',
            [name]: value,
          },
          cwd: SERVER,
          encoding: 'utf8',
          timeout: 10_000,
        });
        assert.equal(run.status, 1, `${name}=${value}`);
        assert.match(run.stderr, new RegExp(name));
      }
    });

    it('reads the settings: numbers checked, the limit optional', () => {
      const base = { TAB_BAT_TOKEN: TOKEN };
      assert.deepEqual(readEnv(base), {
        ok: true,
        env: {
          token: TOKEN,
          port: 8787,
          host: '127.0.0.1',
          file: './data/tab-bat.sqlite',
          maxFileBytes: 4 * 1024 * 1024,
          maxBodyBytes: 8 * 1024 * 1024,
          backupEveryHours: 24,
          backupKeep: 7,
        },
      });
      const set = readEnv({ ...base, PORT: '9000', DATA: '/d/x.sqlite', MAX_DATA_MB: '2' });
      assert.deepEqual(set, {
        ok: true,
        env: {
          token: TOKEN,
          port: 9000,
          host: '127.0.0.1',
          file: '/d/x.sqlite',
          maxFileBytes: 4 * 1024 * 1024,
          maxBodyBytes: 8 * 1024 * 1024,
          backupEveryHours: 24,
          backupKeep: 7,
          maxDataBytes: 2 * 1024 * 1024,
        },
      });
      // 0 or empty: no limit, as before.
      for (const none of ['0', '0.0', '', ' ']) {
        const read = readEnv({ ...base, MAX_DATA_MB: none });
        assert.ok(read.ok && read.env.maxDataBytes === undefined, `"${none}"`);
      }
      for (const wrong of ['500MB', '-1', 'abc', '1e3']) {
        assert.equal(readEnv({ ...base, MAX_DATA_MB: wrong }).ok, false, wrong);
      }
      for (const wrong of ['abc', '-1', '8.5', '65536']) {
        assert.equal(readEnv({ ...base, PORT: wrong }).ok, false, wrong);
      }
    });
  });

  describe('the WebSocket', () => {
    const live = () => `${base.replace('http', 'ws')}/v1/live`;

    it('takes the token as the first message', async () => {
      store.addEvents('w1', 'a', [{ seq: 1, data: 'x' }]);
      const s = socket(live());
      assert.equal(await s.opened, true);
      s.ws.send(JSON.stringify({ token: TOKEN, rooms: ['w1'] }));
      await until(() => s.messages.length === 1);
      assert.deepEqual(s.messages, [{ room: 'w1', last: store.lastPos('w1') }]);
      // Later messages need no token; the keep-alive is let be.
      s.ws.send('{"alive":1}');
      s.ws.send(JSON.stringify({ rooms: ['w1', 'w2'] }));
      await until(() => s.messages.length === 3);
      // Still there after the time for the token: a fixed wait, as nothing may happen in it.
      await pause(400);
      assert.equal(s.ws.readyState, WebSocket.OPEN);
      assert.equal(s.messages.length, 3);
      await post('/v1/rooms/w2/events', { member: 'a', batch: [{ seq: 1, data: 'y' }] });
      await until(() => s.messages.length === 4);
      assert.equal(s.messages.at(-1)?.room, 'w2');
      s.ws.close();
    });

    it('closes a connection without a valid first message', async () => {
      const silent = socket(live());
      assert.equal(await silent.opened, true);
      assert.equal(await silent.closed, 4401);

      const wrong = socket(live());
      await wrong.opened;
      wrong.ws.send(JSON.stringify({ token: 'wrong-token-012345678', rooms: ['w1'] }));
      assert.equal(await wrong.closed, 4401);
      assert.deepEqual(wrong.messages, []);

      const roomsOnly = socket(live());
      await roomsOnly.opened;
      roomsOnly.ws.send(JSON.stringify({ rooms: ['w1'] }));
      assert.equal(await roomsOnly.closed, 4401);
      assert.deepEqual(roomsOnly.messages, []);

      const notJson = socket(live());
      await notJson.opened;
      notJson.ws.send('hello');
      assert.equal(await notJson.closed, 4401);
    });

    it('does not take the token in the address', async () => {
      const old = socket(`${live()}?token=${TOKEN}`);
      await old.opened;
      old.ws.send(JSON.stringify({ rooms: ['w1'] }));
      assert.equal(await old.closed, 4401);
      assert.deepEqual(old.messages, []);
      const elsewhere = socket(`${base.replace('http', 'ws')}/v1/other`);
      assert.equal(await elsewhere.opened, false);
    });

    it('has limits for message size and rooms', async () => {
      const s = socket(live());
      await s.opened;
      const rooms = [
        ...Array.from({ length: 1500 }, (_, i) => `r${i}`),
        'bad/name',
        'x'.repeat(65),
        5,
      ];
      s.ws.send(JSON.stringify({ token: TOKEN, rooms }));
      await until(() => s.messages.length >= 1000);
      assert.equal(s.messages.length, 1000);
      assert.ok(s.messages.every((m) => /^r\d+$/.test(m.room)));

      s.ws.send('x'.repeat(64 * 1024 + 1));
      assert.equal(await s.closed, 1009);
      assert.equal(await health(), 200);
    });

    it('ends connections that do not answer the ping', async () => {
      const quick = new Store(join(dir(), 'ping.sqlite'));
      const other = createTabBatServer(quick, TOKEN, { pingMs: 100 });
      await new Promise<void>((done) => other.listen(0, done));
      const at = `ws://127.0.0.1:${(other.address() as AddressInfo).port}/v1/live`;
      try {
        // `autoPong: false`: a client that went away without closing.
        const gone = new WebSocket(at, { autoPong: false });
        gone.on('error', () => undefined);
        gone.on('open', () => gone.send(JSON.stringify({ token: TOKEN, rooms: [] })));
        const closed = new Promise((done) => gone.on('close', done));
        const answering = socket(at);
        await answering.opened;
        answering.ws.send(JSON.stringify({ token: TOKEN, rooms: [] }));
        await closed;
        assert.equal(answering.ws.readyState, WebSocket.OPEN);
        answering.ws.close();
      } finally {
        other.close();
        other.closeAllConnections();
      }
    });
  });
});
