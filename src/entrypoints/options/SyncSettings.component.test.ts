/**
 * The storage location sections follow a change of their settings made elsewhere (taking
 * settings over, another settings page), without a reload, and keep what is being typed.
 */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { serverSetting, syncSetting } from '@/lib/settings';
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
