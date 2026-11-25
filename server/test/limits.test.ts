/**
 * Sizes: a page of events is cut by count and by bytes, requests and files have limits that
 * can be set, and health reports them, so that installations can size what they send.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { readEnv } from '../src/env.ts';
import { createTabBatServer } from '../src/server.ts';
import { Store } from '../src/store.ts';

const TOKEN = 'test-token-0123456789';
/** Small limits, so that the edges are reached with little data. */
const FILE = 2_000;
const BODY = 10_000;

interface Page {
  events: { pos: number; member: string; seq: number; data: string }[];
  last: number;
}

describe('limits', () => {
  let base = '';
  let store: Store;
  let server: ReturnType<typeof createTabBatServer>;
  const call = (path: string, init: RequestInit = {}) =>
    fetch(base + path, { ...init, headers: { Authorization: `Bearer ${TOKEN}` } });
  const post = (room: string, member: string, batch: { seq: number; data: string }[]) =>
    call(`/v1/rooms/${room}/events`, { method: 'POST', body: JSON.stringify({ member, batch }) });
  const page = async (room: string, after: string | number) =>
    (await (await call(`/v1/rooms/${room}/events?after=${after}`)).json()) as Page;
  /** Reads a room as an installation does: pages until the last position. */
  const readAll = async (room: string) => {
    const pages: Page[] = [];
    let pos = 0;
    for (;;) {
      const next = await page(room, pos);
      pages.push(next);
      if (next.events.length === 0) break;
      pos = next.events.at(-1)!.pos;
      if (pos >= next.last) break;
    }
    return pages;
  };

  before(async () => {
    store = new Store(join(mkdtempSync(join(tmpdir(), 'tbs-limits-')), 'db.sqlite'));
    server = createTabBatServer(store, TOKEN, { maxFileBytes: FILE, maxBodyBytes: BODY });
    await new Promise<void>((done) => server.listen(0, done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(async () => {
    await server.shutdown();
    store.close();
  });

  it('health reports the limits', async () => {
    const health = (await (await fetch(`${base}/v1/health`)).json()) as { limits: unknown };
    assert.deepEqual(health.limits, {
      file: FILE,
      body: BODY,
      event: FILE,
      batch: 5000,
      pageEvents: 500,
      pageBytes: BODY,
    });
  });

  it('a room larger than a page in bytes is read in several pages, in order, nothing missing', async () => {
    // 30 events of 1,500 characters: 45,000, several times the limit of a page.
    for (let seq = 1; seq <= 30; seq++) {
      const member = seq % 2 ? 'a' : 'b';
      const response = await post('big', member, [{ seq, data: `${seq}:`.padEnd(1_500, 'x') }]);
      assert.equal(response.status, 200);
    }
    const pages = await readAll('big');
    assert.ok(pages.length >= 5, `${pages.length} pages`);
    for (const each of pages) {
      const chars = each.events.reduce((sum, event) => sum + event.data.length, 0);
      assert.ok(chars <= BODY, `a page of ${chars}`);
    }
    const read = pages.flatMap((each) => each.events);
    assert.deepEqual(
      read.map((event) => Number(event.data.split(':')[0])),
      Array.from({ length: 30 }, (_, i) => i + 1),
    );
    const positions = read.map((event) => event.pos);
    assert.deepEqual(
      positions,
      [...positions].sort((a, b) => a - b),
    );
  });

  it('one event larger than a page still comes, alone', () => {
    // Stored by an older server with other limits: it must not block the room.
    store.addEvents('huge', 'a', [
      { seq: 1, data: 'h'.repeat(BODY * 2) },
      { seq: 2, data: 'small' },
    ]);
    const first = store.events('huge', 0, 500, BODY);
    assert.equal(first.length, 1);
    const second = store.events('huge', first[0]!.pos, 500, BODY);
    assert.deepEqual(
      second.map((event) => event.data),
      ['small'],
    );
  });

  it('an event of exactly the limit is taken, one character more is a 413 with the limit', async () => {
    assert.equal((await post('edge', 'a', [{ seq: 1, data: 'e'.repeat(FILE) }])).status, 200);
    const over = await post('edge', 'a', [{ seq: 2, data: 'e'.repeat(FILE + 1) }]);
    assert.equal(over.status, 413);
    assert.deepEqual(await over.json(), { error: 'too large', limit: FILE });
    assert.equal(store.lastSeq('edge', 'a'), 1);
  });

  it('a body or file above its limit is a 413 with the limit', async () => {
    const batch = Array.from({ length: 10 }, (_, i) => ({ seq: i + 1, data: 'b'.repeat(1_500) }));
    const body = await post('body', 'a', batch);
    assert.equal(body.status, 413);
    assert.deepEqual(await body.json(), { error: 'too large', limit: BODY });
    const file = await call('/v1/files/lists/x/snapshots/a.json', {
      method: 'PUT',
      body: 'f'.repeat(FILE + 1),
    });
    assert.equal(file.status, 413);
    assert.deepEqual(await file.json(), { error: 'too large', limit: FILE });
    const fits = await call('/v1/files/lists/x/snapshots/a.json', {
      method: 'PUT',
      body: 'f'.repeat(FILE),
    });
    assert.equal(fits.status, 200);
  });

  it('5000 events in one request are taken, 5001 are not', async () => {
    const roomy = new Store(join(mkdtempSync(join(tmpdir(), 'tbs-limits-')), 'db.sqlite'));
    const other = createTabBatServer(roomy, TOKEN);
    await new Promise<void>((done) => other.listen(0, done));
    const at = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
    const send = (count: number, from: number) =>
      fetch(`${at}/v1/rooms/many/events`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({
          member: 'a',
          batch: Array.from({ length: count }, (_, i) => ({ seq: from + i, data: 'd' })),
        }),
      });
    try {
      assert.equal((await send(5000, 1)).status, 200);
      assert.equal(roomy.lastSeq('many', 'a'), 5000);
      assert.equal((await send(5001, 5001)).status, 400);
      assert.equal(roomy.lastSeq('many', 'a'), 5000);
    } finally {
      await other.shutdown();
      roomy.close();
    }
  });

  it('two members in turns: a page break at 500 loses and repeats nothing', async () => {
    for (let round = 0; round < 3; round++) {
      for (const member of ['a', 'b']) {
        const batch = Array.from({ length: 200 }, (_, i) => ({
          seq: round * 200 + i + 1,
          data: `${member}${round * 200 + i + 1}`,
        }));
        assert.equal((await post('turns', member, batch)).status, 200);
      }
    }
    const pages = await readAll('turns');
    assert.equal(pages[0]!.events.length, 500);
    const read = pages.flatMap((each) => each.events);
    assert.equal(read.length, 1200);
    assert.equal(new Set(read.map((event) => event.pos)).size, 1200);
    for (const member of ['a', 'b']) {
      assert.deepEqual(
        read.filter((event) => event.member === member).map((event) => event.seq),
        Array.from({ length: 600 }, (_, i) => i + 1),
      );
    }
  });

  it('an `after` that is negative, a fraction or not a number reads from the start', async () => {
    const first = (await page('turns', 0)).events[0]!.pos;
    for (const after of ['-5', '1.5', 'abc', '', '1e400']) {
      assert.equal((await page('turns', after)).events[0]!.pos, first, after);
    }
  });
});

describe('limit settings', () => {
  const base = { TAB_BAT_TOKEN: TOKEN };
  const MB = 1024 * 1024;

  it('defaults to 4 and 8 MB and takes other values', () => {
    const plain = readEnv(base);
    assert.ok(plain.ok);
    assert.equal(plain.env.maxFileBytes, 4 * MB);
    assert.equal(plain.env.maxBodyBytes, 8 * MB);
    const set = readEnv({ ...base, MAX_FILE_MB: '16', MAX_BODY_MB: '32.5' });
    assert.ok(set.ok);
    assert.equal(set.env.maxFileBytes, 16 * MB);
    assert.equal(set.env.maxBodyBytes, Math.floor(32.5 * MB));
  });

  it('refuses what is no number, out of range, or a body below a file', () => {
    for (const [name, value] of [
      ['MAX_FILE_MB', 'abc'],
      ['MAX_FILE_MB', '0'],
      ['MAX_FILE_MB', '0.5'],
      ['MAX_BODY_MB', '300'],
      ['MAX_BODY_MB', '-1'],
      ['MAX_BODY_MB', '8MB'],
    ] as const) {
      const result = readEnv({ ...base, [name]: value });
      assert.equal(result.ok, false, `${name}=${value}`);
      assert.ok(!result.ok && result.errors.some((error) => error.includes(name)));
    }
    const smaller = readEnv({ ...base, MAX_FILE_MB: '16', MAX_BODY_MB: '8' });
    assert.ok(!smaller.ok && /MAX_BODY_MB must not be smaller/.test(smaller.errors[0]!));
  });
});
