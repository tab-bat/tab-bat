/**
 * Running the server: the address it listens on, answers no cache keeps, the token only as
 * `Bearer`, a cap on connections without a token, refused tokens in the log, the release in
 * health, and a backup next to the running server.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { readEnv } from '../src/env.ts';
import { createTabBatServer, RELEASE, releaseOf } from '../src/server.ts';
import { Store } from '../src/store.ts';
import { until } from './wait.ts';

const TOKEN = 'test-token-0123456789';
const SERVER = join(import.meta.dirname, '..');
const dir = () => mkdtempSync(join(tmpdir(), 'tbs-op-'));

describe('operation', () => {
  let base = '';
  let store: Store;
  let server: ReturnType<typeof createTabBatServer>;
  const errors: string[] = [];
  const log = console.error;

  before(async () => {
    console.error = (...args: unknown[]) => errors.push(args.map(String).join(' '));
    store = new Store(join(dir(), 'db.sqlite'));
    server = createTabBatServer(store, TOKEN, {
      maxPending: 2,
      authTimeoutMs: 2_000,
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(async () => {
    console.error = log;
    await server.shutdown();
    store.close();
  });

  it('listens on this computer only unless HOST says otherwise', () => {
    const plain = readEnv({ TAB_BAT_TOKEN: TOKEN });
    assert.ok(plain.ok && plain.env.host === '127.0.0.1');
    const all = readEnv({ TAB_BAT_TOKEN: TOKEN, HOST: ' 0.0.0.0 ' });
    assert.ok(all.ok && all.env.host === '0.0.0.0');
    assert.match(readFileSync(join(SERVER, 'Dockerfile'), 'utf8'), /HOST=0\.0\.0\.0/);
  });

  it('health tells the release', async () => {
    const health = (await (await fetch(`${base}/v1/health`)).json()) as { release: string };
    const pkg = JSON.parse(readFileSync(join(SERVER, 'package.json'), 'utf8')) as {
      version: string;
    };
    assert.equal(health.release, pkg.version);
    assert.equal(RELEASE, pkg.version);
    assert.equal(releaseOf({ version: 3 }), 'unknown');
    assert.equal(releaseOf(null), 'unknown');
    assert.equal(releaseOf('1.0.0'), 'unknown');
  });

  it('health is not opened to web pages; the routes behind the token are, for extensions', async () => {
    const origin = { Origin: 'https://some.page.example' };
    for (const method of ['GET', 'OPTIONS']) {
      const health = await fetch(`${base}/v1/health`, { method, headers: origin });
      await health.arrayBuffer();
      assert.equal(health.headers.get('access-control-allow-origin'), null, method);
      const list = await fetch(`${base}/v1/list`, {
        method,
        headers: { ...origin, Authorization: `Bearer ${TOKEN}` },
      });
      await list.arrayBuffer();
      assert.equal(list.headers.get('access-control-allow-origin'), '*', method);
    }
    const asked = await fetch(`${base}/v1/health?x=1`, { headers: origin });
    await asked.arrayBuffer();
    assert.equal(asked.headers.get('access-control-allow-origin'), null);
  });

  it('no answer may be kept by a cache', async () => {
    store.put('lists/c/meta.json', 'M');
    for (const [path, token] of [
      ['/v1/health', ''],
      ['/v1/files/lists/c/meta.json', TOKEN],
      ['/v1/list/lists', TOKEN],
      ['/v1/files/lists/c/meta.json', ''],
    ] as const) {
      const answer = await fetch(base + path, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      await answer.arrayBuffer();
      assert.equal(answer.headers.get('cache-control'), 'no-store', path);
    }
  });

  it('takes the token as `Bearer <token>` only', async () => {
    for (const header of [TOKEN, `bearer ${TOKEN}`, `Bearer  ${TOKEN}`, `Basic ${TOKEN}`]) {
      const answer = await fetch(`${base}/v1/list`, { headers: { Authorization: header } });
      assert.equal(answer.status, 401, header);
    }
    const right = await fetch(`${base}/v1/list`, { headers: { Authorization: `Bearer ${TOKEN}` } });
    assert.equal(right.status, 200);
  });

  it('writes refused tokens to the log, counted, once per time', async () => {
    // A server of its own, so that nothing refused in another test counts here. Its time is long
    // enough for all four to be turned away before it is over, also on a busy computer.
    const ownStore = new Store(join(dir(), 'db.sqlite'));
    const own = createTabBatServer(ownStore, TOKEN, { refusedLogMs: 3_000 });
    await new Promise<void>((done) => own.listen(0, '127.0.0.1', done));
    const at = `127.0.0.1:${(own.address() as AddressInfo).port}`;
    try {
      errors.length = 0;
      for (let i = 0; i < 3; i++) {
        const headers = { Authorization: 'Bearer wrong' };
        await (await fetch(`http://${at}/v1/list`, { headers })).text();
      }
      const ws = new WebSocket(`ws://${at}/v1/live`);
      ws.on('error', () => undefined);
      await new Promise((done) => ws.on('open', done));
      ws.send(JSON.stringify({ token: 'wrong', rooms: [] }));
      await new Promise((done) => ws.on('close', done));
      assert.deepEqual(errors, []);
      await until(() => errors.length > 0);
      assert.deepEqual(errors, ['Refused 4 request(s) without the right token.']);
    } finally {
      await own.shutdown();
      ownStore.close();
    }
  });

  it('turns away connections beyond the cap of those without a token', async () => {
    const open = (): Promise<{ ws: WebSocket; opened: boolean }> =>
      new Promise((done) => {
        const ws = new WebSocket(`${base.replace('http', 'ws')}/v1/live`);
        ws.on('error', () => done({ ws, opened: false }));
        ws.on('open', () => done({ ws, opened: true }));
      });
    const first = await open();
    const second = await open();
    assert.ok(first.opened && second.opened);
    const third = await open();
    assert.equal(third.opened, false, 'a third without its token is refused');
    // One sends its token: room for another, once the server has taken it (it answers).
    const answered = new Promise((done) => first.ws.once('message', done));
    first.ws.send(JSON.stringify({ token: TOKEN, rooms: ['r'] }));
    await answered;
    const fourth = await open();
    assert.equal(fourth.opened, true);
    // One that leaves without a token frees its place, too, once the server saw it go.
    const left = new Promise((done) => second.ws.on('close', done));
    second.ws.close();
    await left;
    let fifth: { ws: WebSocket; opened: boolean } | undefined;
    await until(async () => {
      fifth?.ws.terminate();
      fifth = await open();
      return fifth.opened;
    });
    for (const each of [first, second, third, fourth, fifth!]) each.ws.terminate();
  });
});

describe('backup on the command line', () => {
  it('copies the data to a new file while the store is open, and never over a file', () => {
    const folder = dir();
    const file = join(folder, 'db.sqlite');
    const store = new Store(file);
    try {
      store.addEvents('l1', 'a', [{ seq: 1, data: 'x' }]);
      store.put('lists/l1/meta.json', 'M');
      const target = join(folder, 'copy.sqlite');
      const run = spawnSync(process.execPath, ['src/cli.ts', 'backup', target], {
        env: { ...process.env, DATA: file },
        cwd: SERVER,
        encoding: 'utf8',
      });
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, /Backed up/);
      const copy = new Store(target);
      assert.equal(copy.lastSeq('l1', 'a'), 1);
      assert.equal(copy.get('lists/l1/meta.json')?.data, 'M');
      assert.notEqual(copy.id, store.id, 'put back, the copy is another database');
      copy.close();

      const taken = join(folder, 'taken.sqlite');
      writeFileSync(taken, 'older');
      const again = spawnSync(process.execPath, ['src/cli.ts', 'backup', taken], {
        env: { ...process.env, DATA: file },
        cwd: SERVER,
        encoding: 'utf8',
      });
      assert.equal(again.status, 1);
      assert.match(again.stderr, /exists already/);
      assert.equal(readFileSync(taken, 'utf8'), 'older');
    } finally {
      store.close();
    }
  });

  it('shows its commands, and asks before deleting: y or yes only', () => {
    const cli = (args: string[], input = '', data = join(dir(), 'none.sqlite')) =>
      spawnSync(process.execPath, ['src/cli.ts', ...args], {
        env: { ...process.env, DATA: data },
        cwd: SERVER,
        encoding: 'utf8',
        input,
      });
    const help = cli([]);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /backup <file>/);
    assert.equal(cli(['nothing']).status, 1);
    assert.equal(cli(['backup']).status, 1, 'backup needs a file');

    const file = join(dir(), 'db.sqlite');
    const store = new Store(file);
    store.addEvents('l1', 'a', [{ seq: 1, data: 'x' }]);
    store.close();
    for (const answer of ['ja', 'j', 'n', '']) {
      const run = cli(['delete-list', 'l1'], `${answer}\n`, file);
      assert.equal(run.status, 0, run.stderr);
      assert.doesNotMatch(run.stdout, /Deleted/, answer);
    }
    const yes = cli(['delete-list', 'l1'], 'Yes\n', file);
    assert.match(yes.stdout, /Deleted: list l1, 1 events/);
  });
});
