/**
 * Stopping and starting: a stop ends while devices are connected, and a start that cannot
 * listen ends with a message instead of running on without its port.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
    await new Promise<void>((done) => taken.listen(0, done));
    const port = (taken.address() as AddressInfo).port;
    try {
      const run = spawnSync(process.execPath, ['src/main.ts'], {
        env: {
          ...process.env,
          TAB_BAT_TOKEN: TOKEN,
          DATA: join(dir(), 'x.sqlite'),
          PORT: String(port),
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
