import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { request } from 'node:http';
import { WebSocket } from 'ws';
import { createTabBatServer } from '../src/server.ts';
import { Store } from '../src/store.ts';
import { until } from './wait.ts';

const TOKEN = 'test-token-0123456789';

describe('Tab-Bat server', () => {
  let base = '';
  let store: Store;
  let server: ReturnType<typeof createTabBatServer>;
  const call = (path: string, init: RequestInit = {}, token = TOKEN) =>
    fetch(base + path, { ...init, headers: { Authorization: `Bearer ${token}`, ...init.headers } });

  before(async () => {
    store = new Store(join(mkdtempSync(join(tmpdir(), 'tbs-')), 'db.sqlite'));
    server = createTabBatServer(store, TOKEN);
    await new Promise<void>((done) => server.listen(0, done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => {
    server.close();
    server.closeAllConnections();
  });

  it('answers health without a token, nothing else', async () => {
    assert.equal((await fetch(`${base}/v1/health`)).status, 200);
    assert.equal((await call('/v1/list', {}, 'wrong-token-0123456789')).status, 401);
    assert.equal((await fetch(`${base}/v1/list`)).status, 401);
  });

  it('keeps files and folders, lists and moves them', async () => {
    await call('/v1/files/Tab-Bat/a/state.json', { method: 'PUT', body: 'A' });
    await call('/v1/files/Tab-Bat/a/backups/1.json', { method: 'PUT', body: 'B1' });
    await call('/v1/files/Tab-Bat/keycheck.json', { method: 'PUT', body: 'K' });
    assert.equal(await (await call('/v1/files/Tab-Bat/a/state.json')).text(), 'A');
    assert.equal((await call('/v1/files/Tab-Bat/missing')).status, 404);
    const list = (await (await call('/v1/list/Tab-Bat')).json()) as {
      entries: { name: string; folder: boolean }[];
    };
    assert.deepEqual(list.entries.map((e) => `${e.name}${e.folder ? '/' : ''}`).sort(), [
      'a/',
      'keycheck.json',
    ]);
    await call('/v1/move', {
      method: 'POST',
      body: JSON.stringify({ from: 'Tab-Bat/a', to: 'Tab-Bat/_entfernt/a' }),
    });
    assert.equal(await (await call('/v1/files/Tab-Bat/_entfernt/a/backups/1.json')).text(), 'B1');
    await call('/v1/files/Tab-Bat/_entfernt', { method: 'DELETE' });
    assert.equal((await call('/v1/files/Tab-Bat/_entfernt/a/state.json')).status, 404);
    // No way out with dots: the path is tidied before anything else, and what lands outside
    // the files is refused (a raw request; fetch would tidy the path itself).
    const status = await new Promise<number>((done, fail) => {
      const raw = request(
        {
          host: '127.0.0.1',
          port: new URL(base).port,
          path: '/v1/files/a/../../../x',
          method: 'PUT',
          headers: { Authorization: `Bearer ${TOKEN}` },
        },
        (res) => {
          res.resume();
          res.on('end', () => done(res.statusCode ?? 0));
        },
      );
      raw.on('error', fail);
      raw.end('X');
    });
    assert.equal(status, 404);
  });

  it('deletes a room with its events and files', async () => {
    await call('/v1/files/rooms/gone/meta.json', { method: 'PUT', body: 'M' });
    await call('/v1/rooms/gone/events', {
      method: 'POST',
      body: JSON.stringify({ member: 'm', batch: [{ seq: 1, data: 'x' }] }),
    });
    await call('/v1/files/rooms/kept/meta.json', { method: 'PUT', body: 'K' });
    assert.equal((await call('/v1/rooms/gone', { method: 'DELETE' })).status, 200);
    assert.equal((await call('/v1/files/rooms/gone/meta.json')).status, 404);
    const page = (await (await call('/v1/rooms/gone/events?after=0')).json()) as {
      events: unknown[];
    };
    assert.equal(page.events.length, 0);
    assert.equal(await (await call('/v1/files/rooms/kept/meta.json')).text(), 'K');
  });

  it('stores events once, in arrival order, and tells listeners', async () => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/v1/live`);
    const told: { room: string; last: number }[] = [];
    ws.on('message', (data) => told.push(JSON.parse(String(data))));
    await new Promise((done) => ws.on('open', done));
    ws.send(JSON.stringify({ token: TOKEN, rooms: ['r1'] }));
    // Listening: the server says where the room stands.
    await until(() => told.length === 1, 5000, 'the first notice');

    const post = (member: string, batch: { seq: number; data: string }[]) =>
      call('/v1/rooms/r1/events', { method: 'POST', body: JSON.stringify({ member, batch }) });
    await post('a', [
      { seq: 1, data: 'a1' },
      { seq: 2, data: 'a2' },
    ]);
    await post('b', [{ seq: 1, data: 'b1' }]);
    await post('a', [
      { seq: 2, data: 'a2' },
      { seq: 3, data: 'a3' },
    ]);
    const page = (await (await call('/v1/rooms/r1/events?after=0')).json()) as {
      events: { pos: number; member: string; data: string }[];
      last: number;
    };
    assert.deepEqual(
      page.events.map((e) => e.data),
      ['a1', 'a2', 'b1', 'a3'],
    );
    const later = (await (
      await call(`/v1/rooms/r1/events?after=${page.events[1]!.pos}`)
    ).json()) as {
      events: { data: string }[];
    };
    assert.deepEqual(
      later.events.map((e) => e.data),
      ['b1', 'a3'],
    );
    assert.deepEqual(await (await call('/v1/rooms/r1/seq?member=a')).json(), { seq: 3 });
    await until(() => told.at(-1)?.last === page.last, 5000, 'the notice of the last event');
    assert.ok(told.length >= 4);
    ws.close();
  });
});
