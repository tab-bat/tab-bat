import { afterEach, describe, expect, it, vi } from 'vitest';
import { explainError } from '../errors';
import { MAX_DOWNLOAD_BYTES } from '../limits';
import { expectInBudget, LONG_TEST_MS } from '../test/large';
import { DavError, parseMultistatus, WebDav } from './webdav';

// Only a budget fails the test that measures time (see `test/large.ts`).
vi.setConfig({ testTimeout: LONG_TEST_MS });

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

  it('reads tags with attributes, spaces, line breaks and any case, as servers write them', () => {
    const xml = `<multistatus xmlns="DAV:">
  <RESPONSE xmlns:x="urn:x"
    ><href >/dav/a.json</href ><propstat><prop><resourcetype/><getetag
    >W/"1"</getetag></prop></propstat><responsedescription>fine</responsedescription></RESPONSE >
  <response/>
  <response><href/></response>
  <response><href>/dav/sub/</href><propstat><prop><resourcetype><collection xmlns="DAV:"
    /></resourcetype><getetag/></prop></propstat></response>
</multistatus>`;
    expect(parseMultistatus(xml, 'https://cloud.example/dav/')).toEqual([
      { name: 'a.json', folder: false, etag: 'W/"1"' },
      { name: 'sub', folder: true },
    ]);
  });
});

describe('an answer that is no complete listing', () => {
  const folder = 'https://dav.example/tb/';
  const entry = '<d:response><d:href>/tb/a.json</d:href></d:response>';
  const read = (xml: string) => parseMultistatus(xml, folder).map((each) => each.name);

  it('is refused, never read as empty or as far as it goes', () => {
    const broken = {
      nothing: '',
      'a web page': '<!DOCTYPE html><html><body>Please log in</body></html>',
      'no closing tag': `<d:multistatus xmlns:d="DAV:">${entry}`,
      'cut off in an entry': `<d:multistatus xmlns:d="DAV:">${entry}<d:response><d:href>/tb/b`,
      'an entry without its end': `<d:multistatus xmlns:d="DAV:">${entry}<d:response><d:href>/tb/b.json</d:href></d:multistatus>`,
      'an entry whose tag has no end': `<d:multistatus xmlns:d="DAV:">${entry}<d:response </d:multistatus>`,
      'an address without its end': `<d:multistatus xmlns:d="DAV:"><d:response><d:href>/tb/b.json</d:response></d:multistatus>`,
      'cut off in its first tag': '<d:multistatus xmlns:d="DAV:"',
      'cut off in its last tag': `<d:multistatus xmlns:d="DAV:">${entry}</d:multistatus`,
    };
    for (const [name, xml] of Object.entries(broken)) {
      expect(() => read(xml), name).toThrow('listing-incomplete');
    }
  });

  it('a complete one without entries is an empty folder', () => {
    expect(read('<?xml version="1.0"?>\n<d:multistatus xmlns:d="DAV:"/>')).toEqual([]);
    expect(read('<multistatus xmlns="DAV:"></multistatus>')).toEqual([]);
    expect(read(`<D:MultiStatus xmlns:D="DAV:">${entry}</D:MultiStatus >\n`)).toEqual(['a.json']);
  });

  it('an entry with "/>" or ">" in an attribute is read like any other', () => {
    const odd = `<d:response xmlns:x="urn:a/>" y='b>"'><d:href x="/>">/tb/b.json</d:href></d:response>`;
    expect(read(`<d:multistatus xmlns:d="DAV:" z="/>">${odd}${entry}</d:multistatus>`)).toEqual([
      'b.json',
      'a.json',
    ]);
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

  /**
   * A listing as Apache writes it, the longest of the servers known: every entry with its own
   * namespaces, and the longest names Tab-Bat gives (a pack in a device's folder of a list).
   */
  const apacheEntry = (
    href: string,
  ) => `<D:response xmlns:lp1="DAV:" xmlns:lp2="http://apache.org/dav/props/">
<D:href>${href}</D:href>
<D:propstat>
<D:prop>
<lp1:resourcetype/>
<lp1:getlastmodified>Mon, 16 Nov 2026 20:00:00 GMT</lp1:getlastmodified>
<lp1:getetag>"1a2b3c-5d6e7f8a9b0c1"</lp1:getetag>
</D:prop>
<D:status>HTTP/1.1 200 OK</D:status>
</D:propstat>
</D:response>
`;
  const packs =
    '/dav/Tab%20Bat/Backups%20of%20my%20browser/lists/3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b/events/7d8e9f0a-1b2c-4d3e-8f4a-5b6c7d8e9f0a';

  it('a folder of 70,000 files is listed whole, and quickly', async () => {
    const names = Array.from(
      { length: 70_000 },
      (_, i) => `${String(i + 1).padStart(10, '0')}.json`,
    );
    const body = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:">${names.map((name) => apacheEntry(`${packs}/${name}`)).join('')}</D:multistatus>`;
    expect(body.length).toBeLessThan(MAX_DOWNLOAD_BYTES);
    serve(() => ({ status: 207, body }));
    const started = performance.now();
    const listed = await dav().list('lists');
    expectInBudget('list', 5000, performance.now() - started);
    expect(listed.map((entry) => entry.name)).toEqual(names);
  });

  it('a listing above its bound is refused as not read, never as an empty folder', async () => {
    const body = ' '.repeat(MAX_DOWNLOAD_BYTES + 1);
    serve(() => ({ status: 207, body }));
    await expect(dav().list('lists')).rejects.toThrow('listing-too-large');
    await expect(dav().stat('lists/a.json')).rejects.toThrow('listing-too-large');
    // Said as what it is: nothing is damaged, and trying again does not help.
    expect(explainError(new Error('listing-too-large'))).toMatch(/too many files/);
  });

  it('list and stat refuse an answer that is not 207, or not complete', async () => {
    const whole = '<d:multistatus xmlns:d="DAV:"></d:multistatus>';
    const answers = [
      { status: 200, body: whole },
      { status: 200, body: '<html>Please log in</html>' },
      { status: 204 },
      { status: 207, body: '' },
      { status: 207, body: '<d:multistatus xmlns:d="DAV:">' },
    ];
    for (const answer of answers) {
      serve(() => answer);
      await expect(dav().list('lists')).rejects.toThrow('listing-incomplete');
      await expect(dav().stat('lists/a.json')).rejects.toThrow('listing-incomplete');
    }
    serve(() => ({ status: 207, body: whole }));
    expect(await dav().list('lists')).toEqual([]);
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
});
