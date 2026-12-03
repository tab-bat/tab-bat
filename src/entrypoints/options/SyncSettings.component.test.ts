/**
 * The storage location sections follow a change of their settings made elsewhere (taking
 * settings over, another settings page), without a reload, and keep what is being typed.
 */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { serverSetting, syncSetting } from '@/lib/settings';
import { generateKey, makeKeyCheck } from '@/lib/sync/format';
import { clearSyncKey, loadSyncKey, saveSyncKey } from '@/lib/sync/keystore';
import { asking } from '@/lib/ui/ask.svelte';
import SyncSettings from './SyncSettings.svelte';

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

describe('connecting the Tab-Bat server', () => {
  /** A server whose `keycheck.json` holds `keycheck` (none: undefined). */
  function serverWith(keycheck: string | undefined) {
    vi.stubGlobal('fetch', (url: string) => {
      const path = new URL(url).pathname;
      if (path.startsWith('/v1/files/')) {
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
