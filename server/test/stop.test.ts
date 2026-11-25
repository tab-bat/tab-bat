/**
 * Stopping and starting: a stop ends while devices are connected, and a start that cannot
 * listen ends with a message instead of running on without its port.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { Agent, createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { createTabBatServer } from '../src/server.ts';
import { Store } from '../src/store.ts';

const TOKEN = 'test-token-0123456789';
const SERVER = join(import.meta.dirname, '..');
const dir = () => mkdtempSync(join(tmpdir(), 'tbs-stop-'));

describe('stopping', () => {
  it('ends with a device connected and a kept-alive request, then the store closes', async () => {
    const store = new Store(join(dir(), 'db.sqlite'));
    const server = createTabBatServer(store, TOKEN);
    await new Promise<void>((done) => server.listen(0, done));
    const port = (server.address() as AddressInfo).port;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/live`);
    ws.on('error', () => undefined);
    await new Promise((done) => ws.on('open', done));
    ws.send(JSON.stringify({ token: TOKEN, rooms: ['r'] }));
    await new Promise((done) => ws.once('message', done));
    const closed = new Promise<number>((done) => ws.on('close', (code) => done(code)));

    // A connection kept alive after its answer, as browsers and proxies do.
    const agent = new Agent({ keepAlive: true });
    await new Promise<void>((done, fail) => {
      request({ host: '127.0.0.1', port, path: '/v1/health', agent }, (response) => {
        response.resume();
        response.on('end', done);
      })
        .on('error', fail)
        .end();
    });

    const started = Date.now();
    await server.shutdown();
    assert.ok(Date.now() - started < 1_000, `took ${Date.now() - started} ms`);
    assert.equal(await closed, 1001);
    store.close();
    agent.destroy();
    // A second call waits for the same stop.
    await server.shutdown();
  });

  it('cuts what does not end within the grace time', async () => {
    const store = new Store(join(dir(), 'db.sqlite'));
    const server = createTabBatServer(store, TOKEN);
    await new Promise<void>((done) => server.listen(0, done));
    const port = (server.address() as AddressInfo).port;
    // A device that went away without closing: it answers no closing handshake.
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/live`, { autoPong: false });
    ws.on('error', () => undefined);
    await new Promise((done) => ws.on('open', done));
    ws.send(JSON.stringify({ token: TOKEN, rooms: [] }));
    // The client's side stops reading: the close frame is never answered.
    (ws as unknown as { _socket: { pause(): void } })._socket.pause();
    const started = Date.now();
    await server.shutdown(200);
    assert.ok(Date.now() - started < 1_000);
    store.close();
    ws.terminate();
  });
});

describe('starting', () => {
  it('a taken port ends the start with a message', async () => {
    const taken = createServer();
    await new Promise<void>((done) => taken.listen(0, '127.0.0.1', done));
    const port = (taken.address() as AddressInfo).port;
    try {
      const run = spawnSync(process.execPath, ['src/main.ts'], {
        env: {
          ...process.env,
          TAB_BAT_TOKEN: TOKEN,
          DATA: join(dir(), 'x.sqlite'),
          PORT: String(port),
          HOST: '127.0.0.1',
        },
        cwd: SERVER,
        encoding: 'utf8',
        timeout: 10_000,
      });
      assert.equal(run.status, 1, run.stderr);
      assert.match(run.stderr, new RegExp(`Port ${port} is in use`));
    } finally {
      taken.close();
    }
  });
});

/** Runs a script of the server as a child; resolves with its exit code and output. */
function run(args: string[], env: Record<string, string>) {
  const child = spawn(process.execPath, args, { cwd: SERVER, env: { ...process.env, ...env } });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()));
  const ended = new Promise<{ code: number | null; out: string; err: string }>((done) =>
    child.on('close', (code) => done({ code, out, err })),
  );
  return { child, ended, output: () => out };
}

describe('next to a running server', () => {
  it('delete-list and compact finish while the server writes; nothing else is lost', async () => {
    const file = join(dir(), 'db.sqlite');
    const store = new Store(file);
    const server = createTabBatServer(store, TOKEN);
    await new Promise<void>((done) => server.listen(0, done));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (room: string, seq: number) =>
      fetch(`${base}/v1/rooms/${room}/events`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({ member: 'a', batch: [{ seq, data: 'x'.repeat(2_000) }] }),
      });
    try {
      for (let seq = 1; seq <= 50; seq++) await post('gone', seq);
      const commands = [
        run(['src/cli.ts', 'delete-list', 'gone', '--yes'], { DATA: file }),
        run(['src/cli.ts', 'compact'], { DATA: file }),
      ];
      const statuses: number[] = [];
      for (let seq = 1; seq <= 100; seq++) statuses.push((await post('kept', seq)).status);
      const results = await Promise.all(commands.map((command) => command.ended));
      for (const result of results) assert.equal(result.code, 0, result.err);
      assert.deepEqual(new Set(statuses), new Set([200]));
      assert.equal(store.lastSeq('kept', 'a'), 100);
      assert.equal(store.events('kept', 0, 1_000).length, 100);
      assert.equal(store.lastSeq('gone', 'a'), 0);
    } finally {
      await server.shutdown();
      store.close();
    }
  });

  it('an event the server confirmed is there after the process was killed', async () => {
    const file = join(dir(), 'db.sqlite');
    const server = run(['src/main.ts'], { TAB_BAT_TOKEN: TOKEN, DATA: file, PORT: '0' });
    try {
      let port = 0;
      for (let tries = 0; !port; tries++) {
        assert.ok(tries < 500 && server.child.exitCode === null, 'the server did not start');
        port = Number(/ port (\d+),/.exec(server.output())?.[1] ?? 0);
        await new Promise((done) => setTimeout(done, 20));
      }
      const answer = await fetch(`http://127.0.0.1:${port}/v1/rooms/r/events`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({ member: 'a', batch: [{ seq: 1, data: 'kept' }] }),
      });
      assert.equal(answer.status, 200);
    } finally {
      server.child.kill('SIGKILL');
      await server.ended;
    }
    const reopened = new Store(file);
    try {
      assert.deepEqual(
        reopened.events('r', 0, 10).map((event) => event.data),
        ['kept'],
      );
    } finally {
      reopened.close();
    }
  });
});
