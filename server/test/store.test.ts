/**
 * The store and what is around it beyond the good case: moving what is not there, the id of a
 * database, deleting at once, bodies that are not UTF-8, sizes in bytes, deleting and pruning
 * that leave everything else alone.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { WebSocket } from 'ws';
import { deleteList, stats } from '../src/admin.ts';
import { createTabBatServer } from '../src/server.ts';
import { Store } from '../src/store.ts';

const TOKEN = 'test-token-0123456789';
const dir = () => mkdtempSync(join(tmpdir(), 'tbs-store-'));

describe('store and server beyond the good case', () => {
  let base = '';
  let store: Store;
  let server: ReturnType<typeof createTabBatServer>;
  const call = (path: string, init: RequestInit = {}) =>
    fetch(base + path, { ...init, headers: { Authorization: `Bearer ${TOKEN}` } });
  const json = (method: string, path: string, body: unknown) =>
    call(path, { method, body: JSON.stringify(body) });

  before(async () => {
    store = new Store(join(dir(), 'db.sqlite'));
    server = createTabBatServer(store, TOKEN);
    await new Promise<void>((done) => server.listen(0, done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(async () => {
    await server.shutdown();
    store.close();
  });

  it('a move of what is not there is a 404, and nothing is made', async () => {
    store.put('Tab-Bat/here/f', 'F');
    const answer = await json('POST', '/v1/move', { from: 'Tab-Bat/gone', to: 'Tab-Bat/new' });
    assert.equal(answer.status, 404);
    assert.deepEqual(await answer.json(), { error: 'missing' });
    assert.equal(store.exists('Tab-Bat/new'), false);
    // A file moves as well as a folder.
    const file = await json('POST', '/v1/move', { from: 'Tab-Bat/here/f', to: 'Tab-Bat/f2' });
    assert.equal(file.status, 200);
    assert.equal(store.get('Tab-Bat/f2')?.data, 'F');
  });

  it('a database keeps its id, a new one has another, and events tell it', async () => {
    const file = join(dir(), 'id.sqlite');
    const first = new Store(file);
    const id = first.id;
    first.close();
    const again = new Store(file);
    assert.equal(again.id, id);
    again.close();
    const other = new Store(join(dir(), 'other.sqlite'));
    assert.notEqual(other.id, id);
    other.close();
    assert.match(id, /^[0-9a-f-]{36}$/);
    const page = (await (await call('/v1/rooms/r/events?after=0')).json()) as { db: string };
    assert.equal(page.db, store.id);
  });

  it('a body that is not UTF-8 is a 400, and nothing is stored', async () => {
    const broken = Buffer.from([0x61, 0xff, 0xfe, 0x62]);
    const put = await call('/v1/files/Tab-Bat/bin', { method: 'PUT', body: broken });
    assert.equal(put.status, 400);
    assert.deepEqual(await put.json(), { error: 'utf-8' });
    assert.equal(store.get('Tab-Bat/bin'), undefined);
    const events = await call('/v1/rooms/u/events', {
      method: 'POST',
      body: Buffer.concat([
        Buffer.from('{"member":"a","batch":[{"seq":1,"data":"'),
        Buffer.from([0xc3]),
        Buffer.from('"}]}'),
      ]),
    });
    assert.equal(events.status, 400);
    assert.equal(store.lastSeq('u', 'a'), 0);
    // Characters outside ASCII that are UTF-8 are taken as they are.
    const fine = await call('/v1/files/Tab-Bat/text', { method: 'PUT', body: 'ä\u{1F600}' });
    assert.equal(fine.status, 200);
    assert.equal(store.get('Tab-Bat/text')?.data, 'ä\u{1F600}');
  });

  it('sizes in the overview are bytes, not characters', () => {
    const file = new Store(join(dir(), 'bytes.sqlite'));
    try {
      file.put('lists/l1/meta.json', 'ä'.repeat(10));
      file.addEvents('l1', 'a', [{ seq: 1, data: '\u{1F600}' }]);
      const [list] = stats(file).lists;
      assert.equal(list?.fileBytes, 20);
      assert.equal(list?.eventBytes, 4);
    } finally {
      file.close();
    }
  });

  it('deleting a room is all or nothing', () => {
    const file = new Store(join(dir(), 'atomic.sqlite'));
    try {
      file.addEvents('l1', 'a', [{ seq: 1, data: 'x' }]);
      file.put('lists/l1/snapshots/a.json', 'S');
      file.put('rooms/l1/meta.json', 'R');
      // Stopped after the first file: nothing is gone.
      const remove = file.delete.bind(file);
      let calls = 0;
      file.delete = (path: string) => {
        if (++calls === 2) throw new Error('stopped');
        remove(path);
      };
      assert.throws(() => file.deleteRoom('l1'), /stopped/);
      assert.equal(file.lastSeq('l1', 'a'), 1);
      assert.equal(file.get('rooms/l1/meta.json')?.data, 'R');
      assert.equal(file.get('lists/l1/snapshots/a.json')?.data, 'S');
      file.delete = remove;
      file.deleteRoom('l1');
      assert.equal(file.lastSeq('l1', 'a'), 0);
      assert.equal(file.exists('rooms/l1'), false);
      assert.equal(file.exists('lists/l1/snapshots'), false);
    } finally {
      file.close();
    }
  });

  it('delete-list removes the old room files too, at once, and nothing else', () => {
    const file = new Store(join(dir(), 'list.sqlite'));
    try {
      file.addEvents('l1', 'a', [{ seq: 1, data: 'x' }]);
      file.addEvents('l2', 'a', [{ seq: 1, data: 'y' }]);
      for (const path of ['lists/l1/meta.json', 'rooms/l1/meta.json', 'lists/l1x/meta.json']) {
        file.put(path, 'M');
      }
      file.put('lists/l2/meta.json', 'M');
      assert.deepEqual(deleteList(file, 'l1'), { events: 1 });
      assert.deepEqual(
        file.files().map((f) => f.path),
        ['lists/l1x/meta.json', 'lists/l2/meta.json'],
      );
      assert.equal(file.lastSeq('l2', 'a'), 1);
    } finally {
      file.close();
    }
  });

  it('DELETE of a room leaves other rooms and the list description alone and tells listeners', async () => {
    store.addEvents('gone', 'a', [{ seq: 1, data: 'g' }]);
    store.addEvents('kept', 'a', [{ seq: 1, data: 'k' }]);
    for (const path of [
      'lists/gone/meta.json',
      'lists/gone/snapshots/a.json',
      'lists/kept/snapshots/a.json',
      'rooms/gone/x',
      'rooms/kept/x',
    ]) {
      store.put(path, 'F');
    }
    const ws = new WebSocket(`${base.replace('http', 'ws')}/v1/live`);
    const told: unknown[] = [];
    ws.on('message', (data) => told.push(JSON.parse(String(data))));
    await new Promise((done) => ws.on('open', done));
    ws.send(JSON.stringify({ token: TOKEN, rooms: ['gone'] }));
    while (told.length < 1) await new Promise((done) => setTimeout(done, 5));

    assert.equal((await call('/v1/rooms/gone', { method: 'DELETE' })).status, 200);
    while (told.length < 2) await new Promise((done) => setTimeout(done, 5));
    assert.deepEqual(told[1], { room: 'gone', last: 0, file: true });
    assert.equal(store.lastSeq('gone', 'a'), 0);
    assert.equal(store.lastSeq('kept', 'a'), 1);
    assert.equal(store.get('lists/gone/meta.json')?.data, 'F');
    assert.equal(store.exists('lists/gone/snapshots'), false);
    assert.equal(store.exists('rooms/gone'), false);
    assert.equal(store.get('lists/kept/snapshots/a.json')?.data, 'F');
    assert.equal(store.get('rooms/kept/x')?.data, 'F');
    ws.close();
  });

  it('a number sent again with the same content is taken once; with other content it is a 409', async () => {
    const post = (batch: { seq: number; data: string }[]) =>
      json('POST', '/v1/rooms/n/events', { member: 'm', batch });
    assert.equal((await post([{ seq: 1, data: 'one' }])).status, 200);
    // The same again (an answer lost on the way): harmless.
    assert.equal((await post([{ seq: 1, data: 'one' }])).status, 200);
    // Other content under a number there: refused, and nothing of the batch is stored.
    const taken = await post([
      { seq: 2, data: 'two' },
      { seq: 1, data: 'other' },
    ]);
    assert.equal(taken.status, 409);
    assert.deepEqual(await taken.json(), { error: 'taken', seq: 1, last: 1 });
    assert.deepEqual(
      store.events('n', 0, 100).map((event) => [event.seq, event.data]),
      [[1, 'one']],
    );
  });

  it('pruning keeps the newest of each member and touches no other room', async () => {
    store.addEvents('p', 'one', [{ seq: 1, data: 'o1' }]);
    store.addEvents('p', 'two', [
      { seq: 1, data: 't1' },
      { seq: 2, data: 't2' },
    ]);
    store.addEvents('q', 'two', [
      { seq: 1, data: 'q1' },
      { seq: 2, data: 'q2' },
    ]);
    const answer = await json('DELETE', '/v1/rooms/p/events', { upTo: { one: 1, two: 99 } });
    assert.deepEqual(await answer.json(), { removed: 1 });
    assert.deepEqual(
      store.events('p', 0, 100).map((event) => event.data),
      ['o1', 't2'],
    );
    assert.equal(store.events('q', 0, 100).length, 2);
  });

  it('the token stays required for DELETE of a file, also with another case', async () => {
    store.put('lists/case/f', 'lower');
    store.put('lists/casex/f', 'longer');
    const answer = await fetch(`${base}/v1/files/lists/case`, { method: 'DELETE' });
    assert.equal(answer.status, 401);
    assert.equal((await call('/v1/files/lists/CASE', { method: 'DELETE' })).status, 200);
    assert.equal(store.get('lists/case/f')?.data, 'lower');
    assert.equal((await call('/v1/files/lists/case', { method: 'DELETE' })).status, 200);
    assert.equal(store.exists('lists/case'), false);
    assert.equal(store.get('lists/casex/f')?.data, 'longer');
  });
});
