/**
 * The storage location sections follow a change of their settings made elsewhere (taking
 * settings over, another settings page), without a reload, and keep what is being typed.
 */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { serverSetting, syncSetting } from '@/lib/settings';
import { clearSyncKey, loadSyncKey } from '@/lib/sync/keystore';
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
    vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true);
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
  it('a key check there that cannot be read: unknown, no key made, not called empty', async () => {
    serverWith('{"kind":"hardware","check":"x","iv":"y"}');
    const section = await connectServer();
    expect(within(section).queryByText(/this device made its key/)).toBeNull();
    expect(await loadSyncKey()).toBeUndefined();
  });
});
