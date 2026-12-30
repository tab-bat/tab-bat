/**
 * The storage location sections follow a change of their settings made elsewhere (taking
 * settings over, another settings page), without a reload, and keep what is being typed.
 */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { serverSetting, syncSetting, syncStatusSetting } from '@/lib/settings';
import { parseKeyCheck } from '@/lib/sync/connect';
import { exportRaw, generateKey, keyMatches, makeKeyCheck } from '@/lib/sync/format';
import {
  clearSyncKey,
  loadKeyCheck,
  loadSyncKey,
  saveKeyCheck,
  saveSyncKey,
} from '@/lib/sync/keystore';
import { requestStorageJoin } from '@/lib/sync/storage-join';
import { asking } from '@/lib/ui/ask.svelte';
import { searchedTexts } from '@/test/searched-texts';
import SyncSettings from './SyncSettings.svelte';

vi.mock('@/lib/sync/storage-join', { spy: true });

beforeEach(() => {
  fakeBrowser.reset();
  // Opens the storage sections: the server by its link, WebDAV as nothing is connected yet.
  location.hash = '#server';
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
  Object.assign(fakeBrowser.runtime, {
    getPlatformInfo: () => Promise.resolve({ os: 'win', arch: 'x86-64', nacl_arch: 'x86-64' }),
  });
});

afterEach(() => vi.restoreAllMocks());

const field = (name: string) => screen.getByLabelText(name, { exact: false }) as HTMLInputElement;

/** What taking over a setup code writes: WebDAV connected and switched on. */
async function takeOverWebdav() {
  await syncSetting.setValue({
    ...(await syncSetting.getValue()),
    url: 'https://dav.example/',
    user: 'anna',
    password: 'dav-secret',
    connected: ['webdav'],
    target: 'webdav',
  });
}

describe('storage locations set up elsewhere', () => {
  it('WebDAV taken over shows as connected, with its address, without a reload', async () => {
    render(SyncSettings, { level: 2 });
    await waitFor(() => expect(field('WebDAV address').value).toBe(''));
    await takeOverWebdav();
    await waitFor(() => expect(field('WebDAV address').value).toBe('https://dav.example/'));
    expect(field('User name').value).toBe('anna');
    expect(screen.getAllByText(/^connected/).length).toBeGreaterThan(0);
  });

  it('a field being typed in keeps what was typed', async () => {
    render(SyncSettings, { level: 2 });
    await waitFor(() => expect(field('WebDAV address').value).toBe(''));
    await fireEvent.input(field('User name'), { target: { value: 'ben' } });
    await takeOverWebdav();
    await waitFor(() => expect(field('WebDAV address').value).toBe('https://dav.example/'));
    expect(field('User name').value).toBe('ben');
  });

  it('the Tab-Bat server set up elsewhere fills its fields', async () => {
    render(SyncSettings, { level: 2 });
    await waitFor(() => expect(field('WebDAV address').value).toBe(''));
    await serverSetting.setValue({
      server: { url: 'https://tabbat.example/', token: 'server-test-token', enabled: true },
    });
    await waitFor(() =>
      expect(screen.getByDisplayValue('https://tabbat.example/')).toBeInstanceOf(HTMLInputElement),
    );
  });
});

describe('the lists’ problems', () => {
  // Was a bug: a locked list took the lists' one line, and another list's failure in the same
  // round was said nowhere until the lock ended.
  it('a locked list and a list that failed: a line each', async () => {
    await takeOverWebdav();
    await syncStatusSetting.setValue({
      error: 'list-locked',
      errors: { locked: 'list-locked', lists: 'cannot be read' },
    });
    render(SyncSettings, { level: 2 });
    await waitFor(() =>
      expect(screen.getByText(/^Lists: A list is locked on this device/)).toBeTruthy(),
    );
    expect(screen.getByText(/^Lists: Last attempt failed.*cannot be read/)).toBeTruthy();
  });
});

describe('connecting the Tab-Bat server', () => {
  /** A server whose `keycheck.json` holds `keycheck` (none: undefined). */
  function serverWith(keycheck: string | undefined) {
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      if (path.startsWith('/v1/files/') && (init?.method ?? 'GET') === 'GET') {
        return Promise.resolve(
          keycheck === undefined ? new Response('', { status: 404 }) : new Response(keycheck),
        );
      }
      if (path.startsWith('/v1/list')) return Promise.resolve(new Response('{"entries":[]}'));
      return Promise.resolve(new Response('{}'));
    });
  }

  async function connectServer() {
    vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true as never);
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('server')!;
    await fireEvent.input(within(section).getByLabelText('Server address', { exact: false }), {
      target: { value: 'https://tabbat.example/' },
    });
    await fireEvent.input(
      within(section).getByLabelText('Access token of the server', { exact: false }),
      {
        target: { value: 'server-test-token' },
      },
    );
    await fireEvent.click(within(section).getByRole('button', { name: 'Save and connect' }));
    await waitFor(() => expect(within(section).getByText(/Connected to the server/)).toBeTruthy());
    return section;
  }

  afterEach(async () => {
    vi.unstubAllGlobals();
    await clearSyncKey();
  });

  it('an empty server: this device makes the key and says so', async () => {
    serverWith(undefined);
    const section = await connectServer();
    expect(within(section).getByText(/this device made its key/)).toBeTruthy();
    expect(await loadSyncKey()).toBeDefined();
    // Right after it is set up: lists from other devices arrive not loaded, and the way there.
    expect(within(section).getByText(/arrive on this device as “Not loaded”/)).toBeTruthy();
    const link = within(section).getByRole('link', {
      name: 'Choose under Lists which ones to load here',
    });
    expect(link.getAttribute('href')).toBe('#lists');
  });

  // Was a bug (#190): a key check there that this version cannot read counted as none, and
  // the server was called empty with a key made for it.
  // And an empty one (#197), which still counted as none.
  it.each(['{"kind":"hardware","check":"x","iv":"y"}', ''])(
    'a key check there that cannot be read (%j): unknown, no key made, not called empty',
    async (unreadable) => {
      serverWith(unreadable);
      const section = await connectServer();
      expect(within(section).queryByText(/this device made its key/)).toBeNull();
      expect(await loadSyncKey()).toBeUndefined();
      // Which key it needs is not known: no new key offered for it, and it says why.
      expect(
        within(section).queryByRole('button', { name: 'Make a new key (first device)' }),
      ).toBeNull();
      expect(within(section).getByText(/cannot read the file that says which key/)).toBeTruthy();
    },
  );

  // The key box was decided before the encryption and the key here were read: on a device
  // with its key it showed for a moment after the page opened.
  it('a server set up, the key here: the key box never shows while the page opens', async () => {
    const { key } = await generateKey();
    await saveSyncKey(key);
    serverWith(JSON.stringify(await makeKeyCheck(key, 'code')));
    await serverSetting.setValue({
      server: { url: 'https://tabbat.example/', token: 'server-test-token', enabled: true },
    });
    let shown = false;
    const watcher = new MutationObserver(() => {
      if (document.getElementById('server')?.querySelector('h4')?.textContent === 'The key') {
        shown = true;
      }
    });
    watcher.observe(document.body, { childList: true, subtree: true, characterData: true });
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('server')!;
    await within(section).findByRole('button', { name: 'Forget this storage location …' });
    await new Promise((resolve) => setTimeout(resolve, 300));
    watcher.disconnect();
    expect(shown).toBe(false);
    await serverSetting.setValue({});
  });

  it('a key typed for a server without a key check is kept with a check of its own', async () => {
    serverWith(undefined);
    await serverSetting.setValue({
      server: { url: 'https://tabbat.example/', token: 'server-test-token', enabled: true },
    });
    const { code } = await generateKey();
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('server')!;
    await fireEvent.input(await within(section).findByPlaceholderText('TBK-…'), {
      target: { value: code },
    });
    await fireEvent.click(within(section).getByRole('button', { name: 'Use this key' }));
    await within(section).findByText(t.options.syncKeySaved);
    const check = parseKeyCheck(await loadKeyCheck());
    expect(check?.kind).toBe('code');
    expect(await keyMatches((await loadSyncKey())!, check!)).toBe(true);
    await serverSetting.setValue({});
  });

  // Was a bug (#186): without encryption here the section asked for nothing, and the round
  // sent the lists to a server others use encrypted, in plain text.
  it('no encryption here, a server encrypted by others: its key is asked for', async () => {
    await syncSetting.setValue({ ...(await syncSetting.getValue()), encryption: 'none' });
    const { key } = await generateKey();
    serverWith(JSON.stringify(await makeKeyCheck(key, 'code')));
    const section = await connectServer();
    expect(
      within(section).getByText(/already used by other devices and is encrypted/),
    ).toBeTruthy();
    expect(await within(section).findByRole('button', { name: 'Use this key' })).toBeTruthy();
  });
});

describe('connecting an empty WebDAV folder', () => {
  // Was a bug: it was said before the key check and the settings were stored, so a page closed
  // right then left the device half set up.
  it('says so only once the key, its check and the settings are stored', async () => {
    location.hash = '#sync-key';
    vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true as never);
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === 'PROPFIND'
          ? new Response('<d:multistatus xmlns:d="DAV:"></d:multistatus>', { status: 207 })
          : new Response(null, { status: (init?.method ?? 'GET') === 'GET' ? 404 : 201 }),
      ),
    );
    const saidEarly: boolean[] = [];
    const store = syncSetting.setValue.bind(syncSetting);
    vi.spyOn(syncSetting, 'setValue').mockImplementation(async (value) => {
      await tick();
      saidEarly.push(screen.queryByText(t.options.placeEmptyPassphrase) !== null);
      await store(value);
    });
    const { unmount } = render(SyncSettings, { level: 2 });
    await fireEvent.click(await screen.findByText(/^With a passphrase/));
    for (const input of document.querySelectorAll<HTMLInputElement>(
      '#sync-key input[autocomplete="new-password"]',
    )) {
      await fireEvent.input(input, { target: { value: 'a long passphrase' } });
    }
    await fireEvent.input(field('WebDAV address'), { target: { value: 'https://dav.example/' } });
    const section = document.getElementById('sync-webdav')!;
    await fireEvent.click(within(section).getByRole('button', { name: 'Save and connect' }));
    await screen.findByText(t.options.placeEmptyPassphrase, undefined, { timeout: 5000 });
    expect(saidEarly.length).toBeGreaterThan(0);
    expect(saidEarly).not.toContain(true);
    expect(await loadSyncKey()).toBeDefined();
    expect(await loadKeyCheck()).toContain('"kind":"passphrase"');
    expect(await syncSetting.getValue()).toMatchObject({
      encryption: 'passphrase',
      connected: ['webdav'],
    });
    unmount();
    vi.unstubAllGlobals();
    await clearSyncKey();
  });
});

describe('asking another device for the key', () => {
  it('compares the code with that device by name, which the search of the settings leaves out', async () => {
    location.hash = '#sync-webdav';
    vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true as never);
    const check = JSON.stringify(await makeKeyCheck((await generateKey()).key, 'code'));
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === 'PROPFIND'
          ? new Response('<d:multistatus xmlns:d="DAV:"></d:multistatus>', { status: 207 })
          : new Response(check),
      ),
    );
    vi.mocked(requestStorageJoin).mockResolvedValue({
      path: 'join/1',
      createdAt: Date.now(),
      offer: { pub: '', name: 'Surprise laptop' },
      code: '123 456',
    } as never);
    const { unmount } = render(SyncSettings, { level: 2 });
    await fireEvent.input(field('WebDAV address'), { target: { value: 'https://dav.example/' } });
    const section = document.getElementById('sync-webdav')!;
    await fireEvent.click(within(section).getByRole('button', { name: 'Save and connect' }));
    await fireEvent.click(await within(section).findByRole('button', { name: t.options.joinAsk }));
    await screen.findByText(/Surprise laptop/);
    expect(searchedTexts()).toContain(t.options.syncUrl);
    expect(searchedTexts()).not.toMatch(/Surprise|123 456/);
    await fireEvent.click(within(section).getByRole('button', { name: t.common.cancel }));
    unmount();
    vi.unstubAllGlobals();
  });
});

describe('“None” chosen while a key is here (#186)', () => {
  beforeEach(async () => {
    location.hash = '#sync-key';
    asking.current = undefined;
    await saveSyncKey((await generateKey()).key);
    vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true as never);
    // An empty WebDAV folder: no key check there.
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method === 'PROPFIND') {
        return Promise.resolve(
          new Response('<d:multistatus xmlns:d="DAV:"></d:multistatus>', { status: 207 }),
        );
      }
      if (method === 'GET') return Promise.resolve(new Response('', { status: 404 }));
      return Promise.resolve(new Response('', { status: 201 }));
    });
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await clearSyncKey();
  });

  async function connectWithoutEncryption() {
    render(SyncSettings, { level: 2 });
    await fireEvent.click(await screen.findByRole('radio', { name: /^None/ }));
    const section = document.getElementById('sync-webdav')!;
    await fireEvent.input(within(section).getByLabelText('WebDAV address', { exact: false }), {
      target: { value: 'https://dav.example/' },
    });
    await fireEvent.click(within(section).getByRole('button', { name: 'Save and connect' }));
    await waitFor(() => expect(asking.current).toBeDefined());
    return asking.current!;
  }

  it('asks first, red; cancelled, the key stays and nothing is connected', async () => {
    const question = await connectWithoutEncryption();
    expect(question.danger).toBe(true);
    expect(question.title).toBe('Stop encrypting on this device?');
    expect(question.text).toContain('the key is removed from this device');
    expect(question.text).toContain('still need the key');
    question.answer(false);
    await waitFor(() => expect(asking.current).toBeUndefined());
    expect(await loadSyncKey()).toBeDefined();
    expect((await syncSetting.getValue()).connected ?? []).toEqual([]);
  });

  it('confirmed: connected without encryption, the key removed', async () => {
    (await connectWithoutEncryption()).answer(true);
    await waitFor(async () => expect((await syncSetting.getValue()).connected).toEqual(['webdav']));
    expect((await syncSetting.getValue()).encryption).toBe('none');
    expect(await loadSyncKey()).toBeUndefined();
  });
});

/** A WebDAV folder in memory, as far as connecting uses it (MOVE refused: copied instead). */
function webdavWith(files: Map<string, string>) {
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = decodeURIComponent(new URL(url).pathname).replace(/^\/|\/$/g, '');
    if (method === 'PROPFIND') {
      const prefix = path ? `${path}/` : '';
      const names = new Map<string, boolean>();
      for (const key of files.keys()) {
        if (!key.startsWith(prefix)) continue;
        const [name, ...rest] = key.slice(prefix.length).split('/');
        names.set(name!, rest.length > 0 || names.get(name!) === true);
      }
      const entries = [...names].map(
        ([name, folder]) =>
          `<d:response><d:href>/${prefix}${name}${folder ? '/' : ''}</d:href><d:propstat><d:prop><d:resourcetype>${folder ? '<d:collection/>' : ''}</d:resourcetype></d:prop></d:propstat></d:response>`,
      );
      const xml = `<d:multistatus xmlns:d="DAV:">${entries.join('')}</d:multistatus>`;
      return Promise.resolve(new Response(xml, { status: 207 }));
    }
    if (method === 'GET') {
      const text = files.get(path);
      return Promise.resolve(
        text === undefined ? new Response('', { status: 404 }) : new Response(text),
      );
    }
    if (method === 'PUT') files.set(path, String(init?.body));
    if (method === 'DELETE') files.delete(path);
    if (method === 'MOVE') return Promise.resolve(new Response('', { status: 404 }));
    return Promise.resolve(new Response('', { status: 201 }));
  });
}

/**
 * A storage location left by 1.0.0 (#198): "None" was chosen there, 1.0.0 removed the key and
 * kept the key check; the lists in it are plain text of two devices.
 */
describe('a key check no device has the key for: used without encryption again', () => {
  const OTHER_LIST = 'Tab-Bat/lists/L1/events/other/0000000001.json';
  const OFFER = 'Use this storage location unencrypted again …';

  beforeEach(async () => {
    location.hash = '#sync-webdav';
    asking.current = undefined;
    await syncSetting.setValue({ ...(await syncSetting.getValue()), encryption: 'none' });
    vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true as never);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await clearSyncKey();
    await serverSetting.setValue({});
  });

  async function leftBy100() {
    const { key } = await generateKey();
    const check = JSON.stringify(await makeKeyCheck(key, 'code'));
    return new Map([
      ['Tab-Bat/keycheck.json', check],
      ['Tab-Bat/devices/other.json', 'theirs'],
      [OTHER_LIST, 'plain'],
    ]);
  }

  async function connectWebdav() {
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('sync-webdav')!;
    await fireEvent.input(within(section).getByLabelText('WebDAV address', { exact: false }), {
      target: { value: 'https://dav.example/' },
    });
    await fireEvent.click(within(section).getByRole('button', { name: 'Save and connect' }));
    return section;
  }

  it('WebDAV: offered after "None" is refused; asks first, red; then only the key check goes and it connects plain', async () => {
    const files = await leftBy100();
    const check = files.get('Tab-Bat/keycheck.json');
    webdavWith(files);
    const section = await connectWebdav();
    const offer = await within(section).findByRole('button', { name: OFFER });
    // Nothing removed by itself.
    expect(files.get('Tab-Bat/keycheck.json')).toBe(check);

    await fireEvent.click(offer);
    await waitFor(() => expect(asking.current).toBeDefined());
    expect(asking.current!.danger).toBe(true);
    expect(asking.current!.text).toContain('for all devices');
    asking.current!.answer(false);
    await waitFor(() => expect(asking.current).toBeUndefined());
    expect(files.get('Tab-Bat/keycheck.json')).toBe(check);

    await fireEvent.click(offer);
    await waitFor(() => expect(asking.current).toBeDefined());
    asking.current!.answer(true);
    await waitFor(async () => expect((await syncSetting.getValue()).connected).toEqual(['webdav']));
    expect((await syncSetting.getValue()).encryption).toBe('none');
    expect(
      await within(section).findByText(/location is used without encryption again/),
    ).toBeTruthy();
    // Only the key check went, aside; the lists and the other device's note stay.
    expect(files.has('Tab-Bat/keycheck.json')).toBe(false);
    const aside = [...files].filter(([path]) => path.startsWith('Tab-Bat/_removed/'));
    expect(aside).toEqual([[expect.stringMatching(/\/keycheck\.json$/), check]]);
    expect(files.get(OTHER_LIST)).toBe('plain');
    expect(files.get('Tab-Bat/devices/other.json')).toBe('theirs');
  });

  it('after the update: offered where a round says the place is encrypted and "None" is set here', async () => {
    webdavWith(await leftBy100());
    await takeOverWebdav();
    await syncStatusSetting.setValue({ errors: { webdav: 'place-encrypted' } });
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('sync-webdav')!;
    expect(await within(section).findByRole('button', { name: OFFER })).toBeTruthy();
    await syncStatusSetting.setValue({});
  });

  it('not offered where a key is chosen (a device joining that place)', async () => {
    webdavWith(await leftBy100());
    await syncSetting.setValue({ ...(await syncSetting.getValue()), encryption: 'key' });
    const section = await connectWebdav();
    await within(section).findByText(/already used by other devices/);
    expect(within(section).queryByRole('button', { name: OFFER })).toBeNull();
  });

  /** A Tab-Bat server with `files`, which can remove a file at its root or not (older). */
  function serverWith(files: Map<string, string>, features: string[]) {
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const path = new URL(url).pathname;
      if (path === '/v1/health') {
        return Promise.resolve(new Response(JSON.stringify({ ok: true, features })));
      }
      if (path.startsWith('/v1/list')) return Promise.resolve(new Response('{"entries":[]}'));
      if (path === '/v1/move') return Promise.resolve(new Response('{}', { status: 400 }));
      const file = decodeURIComponent(path.replace(/^\/v1\/files\//, ''));
      if (method === 'GET') {
        const text = files.get(file);
        return Promise.resolve(
          text === undefined ? new Response('', { status: 404 }) : new Response(text),
        );
      }
      if (method === 'PUT') files.set(file, String(init?.body));
      if (method === 'DELETE') {
        if (!file.includes('/') && !features.includes('root-files')) {
          return Promise.resolve(new Response('{}', { status: 400 }));
        }
        files.delete(file);
      }
      return Promise.resolve(new Response('{}'));
    });
  }

  async function serverLeftBy100(features: string[]) {
    const files = new Map(
      [...(await leftBy100())].map(([path, text]) => [path.slice('Tab-Bat/'.length), text]),
    );
    serverWith(files, features);
    await serverSetting.setValue({
      server: { url: 'https://tabbat.example/', token: 'server-test-token', enabled: true },
    });
    location.hash = '#server';
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('server')!;
    const offer = await within(section).findByRole('button', { name: OFFER });
    await fireEvent.click(offer);
    await waitFor(() => expect(asking.current).toBeDefined());
    expect(asking.current!.danger).toBe(true);
    asking.current!.answer(true);
    return { files, section };
  }

  it('the Tab-Bat server: only its key check goes, after the question', async () => {
    const { files, section } = await serverLeftBy100(['auth-message', 'root-files']);
    await waitFor(() =>
      expect(within(section).getByText(/location is used without encryption again/)).toBeTruthy(),
    );
    expect(files.has('keycheck.json')).toBe(false);
    expect([...files.keys()].filter((path) => path.startsWith('_removed/'))).toHaveLength(1);
    expect(files.get('lists/L1/events/other/0000000001.json')).toBe('plain');
    expect(within(section).queryByRole('button', { name: OFFER })).toBeNull();
  });

  it('an older Tab-Bat server: says to update it, and nothing is copied or removed', async () => {
    const { files, section } = await serverLeftBy100(['auth-message']);
    await waitFor(() => expect(within(section).getByText(/Update the server/)).toBeTruthy());
    expect(files.has('keycheck.json')).toBe(true);
    expect([...files.keys()].filter((path) => path.startsWith('_removed/'))).toEqual([]);
  });
});

/**
 * "None" meets a storage location encrypted by others while a key is here (#199): the place is
 * looked at before anything is asked, and a key here that fits is not typed again.
 */
describe('“None” meets an encrypted storage location while a key is here', () => {
  beforeEach(() => {
    location.hash = '#sync-key';
    asking.current = undefined;
    vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true as never);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await clearSyncKey();
    await serverSetting.setValue({});
  });

  /** A key's bytes, to compare a key read back from the store. */
  const rawOf = async (key: CryptoKey | undefined) => (key ? exportRaw(key) : undefined);

  /** A WebDAV location in use by another device, encrypted with `key`. */
  async function inUseWith(key: CryptoKey) {
    const files = new Map([
      ['Tab-Bat/keycheck.json', JSON.stringify(await makeKeyCheck(key, 'code'))],
      ['Tab-Bat/devices/other.json', 'theirs'],
    ]);
    webdavWith(files);
    return files;
  }

  async function connectWithNone() {
    render(SyncSettings, { level: 2 });
    await fireEvent.click(await screen.findByRole('radio', { name: /^None/ }));
    const section = document.getElementById('sync-webdav')!;
    await fireEvent.input(within(section).getByLabelText('WebDAV address', { exact: false }), {
      target: { value: 'https://dav.example/' },
    });
    await fireEvent.click(within(section).getByRole('button', { name: 'Save and connect' }));
    return section;
  }

  it('encrypted with the key here: no question, nothing typed; connected with that key', async () => {
    const { key } = await generateKey();
    await saveSyncKey(key);
    await saveKeyCheck(JSON.stringify(await makeKeyCheck(key, 'code')));
    const files = await inUseWith(key);
    const before = new Map(files);
    const section = await connectWithNone();
    await within(section).findByText(/goes on encrypting with it/);
    expect(
      within(section).getByRole('link', { name: 'Choose under Lists which ones to load here' }),
    ).toBeTruthy();
    expect(asking.current).toBeUndefined();
    expect(await rawOf(await loadSyncKey())).toEqual(await rawOf(key));
    const saved = await syncSetting.getValue();
    expect(saved.encryption).toBe('key');
    expect(saved.connected).toEqual(['webdav']);
    expect(files).toEqual(before);
  });

  it('encrypted with another key: no question before it is looked at; its key is asked for, the key here stays', async () => {
    const { key } = await generateKey();
    await saveSyncKey(key);
    await inUseWith((await generateKey()).key);
    const section = await connectWithNone();
    await within(section).findByText(/is encrypted, so this device cannot use it/);
    expect(asking.current).toBeUndefined();
    expect(await rawOf(await loadSyncKey())).toEqual(await rawOf(key));
    expect((await syncSetting.getValue()).connected ?? []).toEqual([]);
  });
});

describe('the Tab-Bat server encrypted with the key kept here, this device set to “None”', () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    await clearSyncKey();
    await serverSetting.setValue({});
  });

  it('offers that key instead of asking for it; taken, this device encrypts with it', async () => {
    const { key } = await generateKey();
    await saveSyncKey(key);
    const check = JSON.stringify(await makeKeyCheck(key, 'code'));
    await syncSetting.setValue({ ...(await syncSetting.getValue()), encryption: 'none' });
    vi.stubGlobal('fetch', (url: string) => {
      const path = new URL(url).pathname;
      if (path === '/v1/files/keycheck.json') return Promise.resolve(new Response(check));
      if (path.startsWith('/v1/list')) return Promise.resolve(new Response('{"entries":[]}'));
      return Promise.resolve(new Response('{}'));
    });
    await serverSetting.setValue({
      server: { url: 'https://tabbat.example/', token: 'server-test-token', enabled: true },
    });
    location.hash = '#server';
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('server')!;
    const use = await within(section).findByRole('button', { name: 'Use the key on this device' });
    // Not asked to type a key that is here.
    expect(within(section).queryByPlaceholderText('TBK-…')).toBeNull();
    await fireEvent.click(use);
    await waitFor(async () => expect((await syncSetting.getValue()).encryption).toBe('key'));
    expect(await within(section).findByText(/saved/i)).toBeTruthy();
  });
});
