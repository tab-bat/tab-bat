import { afterEach, describe, expect, it, vi } from 'vitest';
import { DavError, parseMultistatus, WebDav } from './webdav';

describe('parseMultistatus', () => {
  it('reads folders and files with any prefix, without the folder itself', () => {
    const xml = `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:">
  <d:response><d:href>/remote.php/dav/files/me/Tab-Bat/</d:href>
    <d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
  <d:response><d:href>/remote.php/dav/files/me/Tab-Bat/Caf%C3%A9%201/</d:href>
    <d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype>
    <d:getlastmodified>Mon, 16 Nov 2026 20:00:00 GMT</d:getlastmodified></d:prop></d:propstat></d:response>
  <D:response xmlns:D="DAV:"><D:href>/remote.php/dav/files/me/Tab-Bat/keycheck.json</D:href>
    <D:propstat><D:prop><D:resourcetype/><D:getetag>&quot;abc&quot;</D:getetag></D:prop></D:propstat></D:response>
</d:multistatus>`;
    expect(parseMultistatus(xml, 'https://cloud.example/remote.php/dav/files/me/Tab-Bat/')).toEqual(
      [
        { name: 'Café 1', folder: true, modified: Date.parse('Mon, 16 Nov 2026 20:00:00 GMT') },
        { name: 'keycheck.json', folder: false, etag: '"abc"' },
      ],
    );
  });
});

describe('WebDav', () => {
  type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
  let calls: Call[];

  /** Answers each request by method and path, in order of the rules. */
  function serve(answer: (call: Call) => { status: number; body?: string }) {
    calls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        const call: Call = {
          url,
          method: init.method ?? 'GET',
          headers: init.headers as Record<string, string>,
          ...(typeof init.body === 'string' ? { body: init.body } : {}),
        };
        calls.push(call);
        const { status, body } = answer(call);
        return new Response(status === 204 ? null : (body ?? ''), {
          status,
          statusText: `S${status}`,
        });
      }),
    );
  }
  afterEach(() => vi.unstubAllGlobals());

  // The non-ASCII letter checks that the login is sent as UTF-8.
  const dav = () => new WebDav('https://cloud.example/dav/Tab Bat', 'me', 'pässword');

  it('sends the login, encodes the path, and never sends cookies', async () => {
    serve(() => ({ status: 200, body: 'content' }));
    expect(await dav().get('lists/a b/x#1.json')).toBe('content');
    expect(calls[0]!.url).toBe('https://cloud.example/dav/Tab Bat/lists/a%20b/x%231.json');
    expect(calls[0]!.headers.Authorization).toBe(
      `Basic ${Buffer.from('me:pässword', 'utf8').toString('base64')}`,
    );
    const init = vi.mocked(fetch).mock.calls[0]![1]!;
    expect(init.credentials).toBe('omit');
    expect(init.cache).toBe('no-store');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('a missing file is undefined; a missing folder is empty; deleting nothing is fine', async () => {
    serve(() => ({ status: 404 }));
    expect(await dav().get('x.json')).toBeUndefined();
    expect(await dav().list('folder')).toEqual([]);
    expect(await dav().stat('folder/x.json')).toBeUndefined();
    await expect(dav().delete('x.json')).resolves.toBeUndefined();
  });

  it('other failures throw a DavError with the status', async () => {
    for (const status of [401, 403, 409, 500, 507]) {
      serve(() => ({ status }));
      const error = await dav()
        .get('x.json')
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(DavError);
      expect((error as DavError).status).toBe(status);
      expect((error as DavError).message).not.toContain('pässword');
    }
    serve(() => ({ status: 409 }));
    await expect(dav().put('a/b.json', '{}')).rejects.toMatchObject({ status: 409 });
    serve(() => ({ status: 401 }));
    await expect(dav().check()).rejects.toMatchObject({ status: 401 });
    await expect(dav().list('x')).rejects.toMatchObject({ status: 401 });
    await expect(dav().delete('x')).rejects.toMatchObject({ status: 401 });
  });

  it('put sends the text as JSON', async () => {
    serve(() => ({ status: 201 }));
    await dav().put('a.json', '{"x":1}');
    expect(calls[0]).toMatchObject({
      method: 'PUT',
      body: '{"x":1}',
      headers: { 'Content-Type': 'application/json' },
    });
  });

  it('makeFolders makes each level; a level there already (405) is fine', async () => {
    serve((call) => ({ status: call.url.endsWith('/lists/') ? 405 : 201 }));
    await dav().makeFolders('lists/s/events');
    expect(
      calls.map((c) => `${c.method} ${c.url.slice('https://cloud.example/dav/Tab Bat/'.length)}`),
    ).toEqual(['MKCOL lists/', 'MKCOL lists/s/', 'MKCOL lists/s/events/']);
    serve(() => ({ status: 409 }));
    await expect(dav().makeFolders('a/b')).rejects.toMatchObject({ status: 409 });
  });

  it('a path never leaves the folder set up', async () => {
    serve(() => ({ status: 200, body: 'content' }));
    for (const path of ['../x.json', 'lists/../../x', 'lists/./meta.json']) {
      await expect(dav().get(path)).rejects.toThrow();
    }
    expect(calls).toEqual([]);
  });

  it('move goes to a path that does not exist, never over one', async () => {
    serve(() => ({ status: 201 }));
    await dav().move('old', 'new');
    expect(calls[0]).toMatchObject({
      method: 'MOVE',
      url: 'https://cloud.example/dav/Tab Bat/old/',
      headers: { Destination: 'https://cloud.example/dav/Tab Bat/new/', Overwrite: 'F' },
    });
    serve(() => ({ status: 412 }));
    await expect(dav().move('old', 'new')).rejects.toMatchObject({ status: 412 });
  });

  it('list and stat read the multistatus answer (207)', async () => {
    const multistatus = (href: string, etag: string) => `<?xml version="1.0"?>
<d:multistatus xmlns:d="DAV:">
  <d:response><d:href>/dav/Tab%20Bat/lists/</d:href>
    <d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>
  <d:response><d:href>${href}</d:href>
    <d:propstat><d:prop><d:resourcetype/><d:getetag>${etag}</d:getetag></d:prop></d:propstat></d:response>
</d:multistatus>`;
    serve(() => ({ status: 207, body: multistatus('/dav/Tab%20Bat/lists/a.json', 'e1') }));
    expect(await dav().list('lists')).toEqual([{ name: 'a.json', folder: false, etag: 'e1' }]);
    expect(calls[0]).toMatchObject({ method: 'PROPFIND', headers: { Depth: '1' } });
    expect(calls[0]!.url.endsWith('/lists/')).toBe(true);
    serve(() => ({ status: 207, body: multistatus('/dav/Tab%20Bat/lists/a.json', 'e2') }));
    expect(await dav().stat('lists/a.json')).toEqual({ name: 'a.json', folder: false, etag: 'e2' });
    expect(calls[0]).toMatchObject({ method: 'PROPFIND', headers: { Depth: '0' } });
  });

  it('the origin to ask access for', () => {
    expect(WebDav.originOf('https://cloud.example:8443/dav/x')).toBe(
      'https://cloud.example:8443/*',
    );
  });
});
