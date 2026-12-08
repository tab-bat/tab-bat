import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPackNumber } from '../guards';
import { MAX_DOWNLOAD_BYTES, SERVER_FILE_BYTES } from '../limits';
import { isEntryName } from '../sync/store';
import { HOSTILE } from '../test/hostile';
import { pageLimit, parseHealth, ServerError, TabBatServer } from './server-client';
import { deviceId } from '../tree/test-tree';

const answer = (body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
  );

describe('what the server says is checked', () => {
  afterEach(() => vi.unstubAllGlobals());
  const server = new TabBatServer('https://example.test', 'token');

  it('a pack number that cannot be counts as nothing stored', async () => {
    for (const seq of [1e300, 2 ** 53, -1, 1.5, '7', null]) {
      answer({ seq });
      expect(await server.lastSeq('list', deviceId('member')), String(seq)).toBe(0);
    }
    answer({ seq: 42 });
    expect(await server.lastSeq('list', deviceId('member'))).toBe(42);
    expect(isPackNumber(2 ** 31)).toBe(true);
    expect(isPackNumber(2 ** 31 + 1)).toBe(false);
  });

  it('events that are not as they can be are left out', async () => {
    const good = { pos: 3, member: 'abc-1', seq: 2, data: 'x' };
    answer({
      events: [
        good,
        { ...good, data: null },
        { ...good, data: 5 },
        { ...good, seq: 1e300 },
        { ...good, seq: 0 },
        { ...good, member: {} },
        { ...good, pos: 'x' },
        null,
        'event',
      ],
      last: 9,
    });
    expect(await server.events('list', 0)).toEqual({ events: [good], last: 9 });
    answer({ events: 'nope', last: 'x' });
    expect(await server.events('list', 4)).toEqual({ events: [], last: 4 });
  });

  it('a listing that is none fails; entries that are not as they can be are left out', async () => {
    const good = { name: 'a.json', folder: false, modified: 5, etag: 'e' };
    answer({ entries: [good, { name: '', folder: true }, { name: 'x' }, { name: 3 }, null] });
    expect(await server.list('lists')).toEqual([good]);
    for (const body of [{}, null, { entries: 'x' }, []]) {
      answer(body);
      await expect(server.list('lists'), JSON.stringify(body)).rejects.toThrow(ServerError);
    }
  });

  it('posting events without a position in the answer fails', async () => {
    for (const body of [{}, null, { last: 'x' }, { last: 1.5 }]) {
      answer(body);
      await expect(server.postEvents('r', deviceId('m'), []), JSON.stringify(body)).rejects.toThrow(
        ServerError,
      );
    }
  });

  it('names in a listing are checked as for every kind of place', async () => {
    const names = HOSTILE.map((hostile) => hostile.value).filter(
      (value): value is string => typeof value === 'string' && value.length < 1_000,
    );
    answer({ entries: names.map((name) => ({ name, folder: true })) });
    const listed = (await server.list('lists')).map((entry) => entry.name);
    expect(listed).toEqual(names.filter(isEntryName));
    for (const bad of ['..', '.', '../x', 'a/b', 'a\\b', 'a\u0000b', '']) {
      expect(names, JSON.stringify(bad)).toContain(bad);
      expect(listed, JSON.stringify(bad)).not.toContain(bad);
    }
    expect(listed).toContain('__proto__');
  });
});

describe('no answer of the server is read without a bound', () => {
  afterEach(() => vi.unstubAllGlobals());
  const MIB = 1024 * 1024;
  /** Every answer says it is `size` bytes long; health answers as usual. */
  const announce = (size: number, health: unknown = {}) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/v1/health')
          ? new Response(JSON.stringify(health))
          : new Response('{"entries":[],"events":[],"last":1,"seq":1}', {
              headers: { 'Content-Length': String(size) },
            }),
      ),
    );
  /** Every answer is valid JSON of more than `size` bytes, without saying so first. */
  const send = (size: number) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(`{"last":1,"seq":1,"pad":"${'x'.repeat(size)}"}`)),
    );
  const fresh = () => new TabBatServer('https://example.test', 'token');

  it('a short answer above a megabyte is refused: a position, a number', async () => {
    send(MIB);
    await expect(fresh().postEvents('r', deviceId('m'), [])).rejects.toThrow('damaged');
    await expect(fresh().lastSeq('r', deviceId('m'))).rejects.toThrow('damaged');
    announce(MIB + 1);
    await expect(fresh().postEvents('r', deviceId('m'), [])).rejects.toThrow('damaged');
    await expect(fresh().lastSeq('r', deviceId('m'))).rejects.toThrow('damaged');
    announce(MIB);
    expect(await fresh().postEvents('r', deviceId('m'), [])).toBe(1);
    expect(await fresh().lastSeq('r', deviceId('m'))).toBe(1);
  });

  it('a health answer above a megabyte counts as none', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(`{"features":["limits"],"pad":"${'x'.repeat(MIB)}"}`)),
    );
    expect(await fresh().features()).toEqual([]);
  });

  it('a listing and a page of events above what a file may be are refused', async () => {
    announce(MAX_DOWNLOAD_BYTES + 1);
    await expect(fresh().list('lists')).rejects.toThrow('damaged');
    await expect(fresh().events('r', 0)).rejects.toThrow('damaged');
    announce(MAX_DOWNLOAD_BYTES);
    expect(await fresh().list('lists')).toEqual([]);
    expect(await fresh().events('r', 0)).toEqual({ events: [], last: 1 });
  });

  it('a page of events may be as large as the server says its pages get, with an end', async () => {
    expect(pageLimit(undefined)).toBe(MAX_DOWNLOAD_BYTES);
    expect(pageLimit(8 * MIB)).toBe(MAX_DOWNLOAD_BYTES);
    expect(pageLimit(64 * MIB)).toBe(256 * MIB);
    expect(pageLimit(2 ** 31)).toBe(512 * MIB);
    // A server set up for requests of 64 MB: its pages are read, up to four times that.
    const health = { version: 1, limits: { body: 64 * MIB } };
    announce(256 * MIB, health);
    expect(await fresh().events('r', 0)).toEqual({ events: [], last: 1 });
    announce(256 * MIB + 1, health);
    await expect(fresh().events('r', 0)).rejects.toThrow('damaged');
    // Without a health answer the bound is the one for a file.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/v1/health')
          ? new Response('no', { status: 500 })
          : new Response('{"events":[],"last":2}'),
      ),
    );
    expect(await fresh().events('r', 0)).toEqual({ events: [], last: 2 });
  });

  it('the clients of the places read answers only through the bounded readers', () => {
    for (const file of ['shared/server-client.ts', 'sync/webdav.ts']) {
      const source = readFileSync(join(import.meta.dirname, '..', file), 'utf8');
      expect(source, file).not.toMatch(/\.(json|text|arrayBuffer|blob|bytes)\(\)/);
    }
  });
});

describe('the server client: requests and failures', () => {
  type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
  let calls: Call[];
  function serve(answer: (call: Call) => { status: number; body?: unknown }) {
    calls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const call: Call = {
          url,
          method: init.method ?? 'GET',
          headers: (init.headers ?? {}) as Record<string, string>,
          ...(typeof init.body === 'string' ? { body: init.body } : {}),
        };
        calls.push(call);
        const { status, body } = answer(call);
        return new Response(
          status === 204 ? null : typeof body === 'string' ? body : JSON.stringify(body ?? {}),
          { status },
        );
      }),
    );
  }
  afterEach(() => vi.unstubAllGlobals());
  const server = () => new TabBatServer('https://example.test/base//', 'geheim');

  it('sends the token as a header, never cookies, and encodes paths', async () => {
    serve(() => ({ status: 200, body: 'text' }));
    expect(await server().get('/lists/a b/x#1.json')).toBe('text');
    expect(calls[0]!.url).toBe('https://example.test/base/v1/files/lists/a%20b/x%231.json');
    expect(calls[0]!.headers.Authorization).toBe('Bearer geheim');
    const init = vi.mocked(fetch).mock.calls[0]![1]!;
    expect(init.credentials).toBe('omit');
    // A redirect is an error, never followed with the token.
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('a missing file is undefined; other failures throw with the status, without the token', async () => {
    serve(() => ({ status: 404 }));
    expect(await server().get('x.json')).toBeUndefined();
    for (const status of [401, 403, 413, 500, 503]) {
      serve(() => ({ status }));
      const error = await server()
        .get('x.json')
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ServerError);
      expect((error as ServerError).status).toBe(status);
      expect((error as ServerError).message).not.toContain('geheim');
    }
    serve(() => ({ status: 401 }));
    await expect(server().put('x', 'y')).rejects.toMatchObject({ status: 401 });
    await expect(server().list('x')).rejects.toMatchObject({ status: 401 });
    await expect(server().delete('x')).rejects.toMatchObject({ status: 401 });
    await expect(server().move('a', 'b')).rejects.toMatchObject({ status: 401 });
    await expect(server().postEvents('r', deviceId('m'), [])).rejects.toMatchObject({
      status: 401,
    });
    await expect(server().events('r', 0)).rejects.toMatchObject({ status: 401 });
    await expect(server().lastSeq('r', deviceId('m'))).rejects.toMatchObject({ status: 401 });
  });

  it('stat finds a file in the list of its folder, not a folder of that name', async () => {
    serve(() => ({
      status: 200,
      body: {
        entries: [
          { name: 'a.json', folder: false, etag: 'e' },
          { name: 'sub', folder: true },
        ],
      },
    }));
    expect(await server().stat('lists/a.json')).toEqual({
      name: 'a.json',
      folder: false,
      etag: 'e',
    });
    expect(calls[0]!.url).toBe('https://example.test/base/v1/list/lists');
    expect(await server().stat('lists/sub')).toBeUndefined();
    expect(await server().stat('lists/none.json')).toBeUndefined();
  });

  it('events go with member and batch; the answer is the last position', async () => {
    serve(() => ({ status: 200, body: { last: 7 } }));
    expect(await server().postEvents('raum/1', deviceId('m'), [{ seq: 1, data: 'x' }])).toBe(7);
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: 'https://example.test/base/v1/rooms/raum%2F1/events',
    });
    expect(JSON.parse(calls[0]!.body!)).toEqual({ member: 'm', batch: [{ seq: 1, data: 'x' }] });
  });

  it('an older server without pruning or deleting rooms: nothing happens, or the files go', async () => {
    for (const status of [404, 405]) {
      serve(() => ({ status }));
      await expect(server().pruneEvents('r', { [deviceId('a')]: 1 })).resolves.toBeUndefined();
    }
    serve(() => ({ status: 500 }));
    await expect(server().pruneEvents('r', { [deviceId('a')]: 1 })).rejects.toMatchObject({
      status: 500,
    });
    serve((call) => ({ status: call.url.includes('/v1/rooms/') ? 404 : 200 }));
    await server().deleteRoom('r');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'DELETE https://example.test/base/v1/rooms/r',
      'DELETE https://example.test/base/v1/files/rooms/r',
    ]);
  });

  it('features: asked once, a failed answer is asked again', async () => {
    serve(() => ({ status: 503 }));
    const s = server();
    await expect(s.features()).rejects.toMatchObject({ status: 503 });
    serve(() => ({ status: 200, body: { features: ['auth-message', 5, 'prune'] } }));
    expect(await s.features()).toEqual(['auth-message', 'prune']);
    expect(await s.features()).toEqual(['auth-message', 'prune']);
    expect(calls).toHaveLength(1);
    // Health without a token: it is not sent where it is not needed.
    expect(calls[0]!.headers.Authorization).toBeUndefined();
    serve(() => ({ status: 200, body: 'kein json' }));
    expect(await s.features(true)).toEqual([]);
    // A server that says nothing of its files takes what every server takes by default.
    expect(await s.fileLimit()).toBe(SERVER_FILE_BYTES);
  });

  it('health: the limit of a request, if sensible; a protocol version not known here is refused', async () => {
    serve(() => ({
      status: 200,
      body: { version: '1', features: ['limits'], limits: { body: 8_388_608, file: 4_194_304 } },
    }));
    const s = server();
    expect(await s.bodyLimit()).toBe(8_388_608);
    expect(await s.fileLimit()).toBe(4_194_304);
    expect(await s.features()).toEqual(['limits']);
    expect(parseHealth({ limits: { body: 10 } }).body).toBeUndefined();
    expect(parseHealth({ limits: { file: 10 } }).file).toBeUndefined();
    expect(parseHealth({ limits: { file: 2_097_152 } }).file).toBe(2_097_152);
    expect(parseHealth({ limits: { body: 1e300 } }).body).toBeUndefined();
    expect(parseHealth({ limits: 'lots' })).toEqual({ features: [] });
    expect(parseHealth({ version: 1 }).features).toEqual([]);
    serve(() => ({ status: 200, body: { version: '2', features: [] } }));
    await expect(server().features()).rejects.toThrow('server-version 2');
  });

  it('events: the id of the database, if it is a short text', async () => {
    serve(() => ({ status: 200, body: { events: [], last: 0, db: 'abc' } }));
    expect((await server().events('room', 0)).db).toBe('abc');
    serve(() => ({ status: 200, body: { events: [], last: 0, db: 'x'.repeat(200) } }));
    expect((await server().events('room', 0)).db).toBeUndefined();
  });

  it('check: the health answer and a listing with the token', async () => {
    serve((call) => (call.url.endsWith('/v1/list') ? { status: 401 } : { status: 200, body: {} }));
    await expect(server().check()).rejects.toMatchObject({ status: 401 });
    serve(() => ({ status: 200, body: { features: ['x'], entries: [] } }));
    expect(await server().check()).toEqual(['x']);
  });

  it('the live connection: the token in the first message, not in the address', () => {
    const s = new TabBatServer('http://example.test', 'to ken');
    expect(s.liveUrl()).toBe('ws://example.test/v1/live');
    expect(JSON.parse(s.liveHello(['a']))).toEqual({ token: 'to ken', rooms: ['a'] });
    expect(new TabBatServer('https://example.test/', 't').liveUrl()).toBe(
      'wss://example.test/v1/live',
    );
  });
});
