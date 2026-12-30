/**
 * "Forget this storage location …" in each storage location's section and "Forget all
 * storage locations …" at the end of Data and devices (#172): the question first, red and
 * naming the place; then the background forgets it, and the section shows it as never set up.
 * The background here is the real one's step (`forgetPlaces`), without a browser behind it.
 */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { forgetPlaces, forgetRequestOf } from '@/lib/background/forget-places';
import {
  serverSetting,
  syncSetting,
  syncStatusSetting,
  type SyncSettings as Settings,
} from '@/lib/settings';
import { generateKey, makeKeyCheck } from '@/lib/sync/format';
import {
  clearSyncFolder,
  clearSyncKey,
  loadSyncFolder,
  loadSyncKey,
  saveKeyCheck,
  saveSyncFolder,
  saveSyncKey,
} from '@/lib/sync/keystore';
import { asking } from '@/lib/ui/ask.svelte';
import { expectAnnounced, liveRegions } from '@/test/live-region';
import SyncSettings from './SyncSettings.svelte';
import ForgetPlaces from './parts/ForgetPlaces.svelte';

const DAV = 'https://dav.example/remote.php/dav/files/anna/';
const SERVER = 'https://tabbat.example/';

const WEBDAV: Settings = {
  ...syncSetting.fallback,
  target: 'webdav',
  connected: ['webdav'],
  webdav: true,
  url: DAV,
  user: 'anna',
  password: 'dav-secret',
};

/** What the page sent to the background. */
let sent: unknown[];
/** The key as the background made it, to compare with what is shown. */
let made: string;

beforeEach(async () => {
  fakeBrowser.reset();
  localStorage.clear();
  asking.current = undefined;
  sent = [];
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation(async (message: unknown) => {
    sent.push(message);
    const request = message as { type?: string; places?: unknown; key?: unknown };
    if (request.type !== 'forget-places') return undefined;
    try {
      await forgetPlaces(forgetRequestOf(request), {
        engine: undefined,
        folderKept: async () => (await loadSyncFolder()) !== undefined,
        clearFolder: clearSyncFolder,
        clearKey: clearSyncKey,
        pageText: () => Promise.resolve(false),
        granted: () => Promise.resolve([]),
        remove: () => Promise.resolve(true),
        fixed: [],
        firefox: false,
        log: () => undefined,
      });
      return { ok: true, value: undefined };
    } catch (error) {
      return { ok: false, error: (error as Error).message };
    }
  });
  // The sections look at the storage locations (joins, the server's key check): not here.
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  Object.assign(fakeBrowser.runtime, {
    getPlatformInfo: () => Promise.resolve({ os: 'win', arch: 'x86-64', nacl_arch: 'x86-64' }),
  });
  const generated = await generateKey();
  made = generated.code;
  await saveSyncKey(generated.key);
  await saveKeyCheck('{"check":1}');
});

afterEach(async () => {
  vi.restoreAllMocks();
  location.hash = '';
  await clearSyncFolder();
  await clearSyncKey();
  vi.unstubAllGlobals();
});

const field = (name: string) => screen.getByLabelText(name, { exact: false }) as HTMLInputElement;
const forgetSent = () =>
  sent.filter((message) => (message as { type?: string }).type === 'forget-places');

/** The question asked now: shown with the danger style, answered with `yes`. */
async function answer(yes: boolean) {
  await waitFor(() => expect(asking.current).toBeDefined());
  const question = asking.current!;
  question.answer(yes);
  return question;
}

describe('"Forget this storage location …" in its section', () => {
  it('WebDAV: asks, red, naming it and that nothing in it is deleted; then shows it as never set up', async () => {
    await syncSetting.setValue(WEBDAV);
    await syncStatusSetting.setValue({ places: { webdav: { lastSync: 1 } } });
    location.hash = '#sync-webdav';
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('sync-webdav')!;
    await waitFor(() => expect(field('WebDAV address').value).toBe(DAV));
    const button = await within(section).findByRole('button', {
      name: 'Forget this storage location …',
    });
    expect(button.classList.contains('btn-danger')).toBe(true);

    // Cancelled: nothing goes to the background.
    await fireEvent.click(button);
    const asked = await answer(false);
    expect(asked.danger).toBe(true);
    expect(asked.title).toBe('Forget WebDAV (dav.example) on this device?');
    expect(asked.text).toContain('Nothing is deleted in the storage location itself');
    expect(asked.text).toContain('enter the address (or choose the folder) first, then the key');
    expect(asked.action).toBe('Forget');
    expect(forgetSent()).toEqual([]);

    // A field typed in and not saved goes with it.
    await fireEvent.input(field('User name'), { target: { value: 'ben' } });
    await fireEvent.click(button);
    await answer(true);
    await waitFor(() =>
      expect(
        within(section).getByText(
          'WebDAV (dav.example) is forgotten on this device. Nothing was deleted in it.',
        ),
      ).toBeTruthy(),
    );
    expect(forgetSent()).toEqual([{ type: 'forget-places', places: ['webdav'], key: false }]);
    expect(field('WebDAV address').value).toBe('');
    expect(field('User name').value).toBe('');
    expect(field('Password').value).toBe('');
    expect(
      within(section).queryByRole('button', { name: 'Forget this storage location …' }),
    ).toBeNull();
    expect((await syncSetting.getValue()).connected).toEqual([]);
    expect(await syncStatusSetting.getValue()).toEqual({});
    // The key stays on this device.
    expect(await loadSyncKey()).toBeDefined();
  });

  it('not set up: no button to forget it', async () => {
    location.hash = '#sync-webdav';
    render(SyncSettings, { level: 2 });
    await waitFor(() => expect(field('WebDAV address').value).toBe(''));
    const section = document.getElementById('sync-webdav')!;
    expect(
      within(section).queryByRole('button', { name: 'Forget this storage location …' }),
    ).toBeNull();
  });

  it('the local folder: its folder named, and its handle forgotten', async () => {
    vi.stubGlobal('showDirectoryPicker', () => Promise.reject(new Error('not in a test')));
    await syncSetting.setValue({
      ...syncSetting.fallback,
      target: 'local',
      connected: ['local'],
      local: true,
    });
    await saveSyncFolder({
      name: 'Documents',
      kind: 'directory',
    } as unknown as FileSystemDirectoryHandle);
    location.hash = '#sync-local';
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('sync-local')!;
    await within(section).findByText(/Documents/);
    const button = await within(section).findByRole('button', {
      name: 'Forget this storage location …',
    });
    await fireEvent.click(button);
    expect((await answer(true)).title).toBe('Forget Local folder (Documents) on this device?');
    await waitFor(() =>
      expect(within(section).getByText(/is forgotten on this device/)).toBeTruthy(),
    );
    expect(await loadSyncFolder()).toBeUndefined();
    // Only the message names the folder now, no longer the line of the folder chosen.
    expect(within(section).getAllByText(/Documents/)).toHaveLength(1);
    expect(
      within(section).queryByRole('button', { name: 'Forget this storage location …' }),
    ).toBeNull();
  });

  it('the Tab-Bat server: its address and token go from the fields at once', async () => {
    await serverSetting.setValue({
      server: { url: SERVER, token: 'server-test-token', enabled: true },
    });
    location.hash = '#server';
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('server')!;
    await waitFor(() => expect(within(section).getByDisplayValue(SERVER)).toBeTruthy());
    const button = await within(section).findByRole('button', {
      name: 'Forget this storage location …',
    });
    expect(button.classList.contains('btn-danger')).toBe(true);
    await fireEvent.click(button);
    expect((await answer(true)).title).toBe(
      'Forget Tab-Bat server (tabbat.example) on this device?',
    );
    await waitFor(() =>
      expect(within(section).getByText(/is forgotten on this device/)).toBeTruthy(),
    );
    expect(await serverSetting.getValue()).toEqual({});
    expect(within(section).queryByDisplayValue(SERVER)).toBeNull();
    expect(within(section).queryByDisplayValue('server-test-token')).toBeNull();
    expect(
      within(section).queryByRole('button', { name: 'Forget this storage location …' }),
    ).toBeNull();
  });

  it('the background cannot do it: said in the section, nothing shown as forgotten', async () => {
    await syncSetting.setValue(WEBDAV);
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({
      ok: false,
      error: 'gone',
    } as never);
    location.hash = '#sync-webdav';
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('sync-webdav')!;
    await fireEvent.click(
      await within(section).findByRole('button', { name: 'Forget this storage location …' }),
    );
    await answer(true);
    await waitFor(() => expect(within(section).getByText(/^Not forgotten:/)).toBeTruthy());
    expect(field('WebDAV address').value).toBe(DAV);
  });
});

describe('"Forget all storage locations …"', () => {
  async function setUpAll() {
    await syncSetting.setValue({ ...WEBDAV, connected: ['webdav', 'local'], local: true });
    await serverSetting.setValue({
      server: { url: SERVER, token: 'server-test-token', enabled: true },
    });
    await saveSyncFolder({
      name: 'Documents',
      kind: 'directory',
    } as unknown as FileSystemDirectoryHandle);
  }

  it('none set up and no key: says so, and the button does nothing', async () => {
    await clearSyncKey();
    render(ForgetPlaces);
    expect(await screen.findByText('No storage location is set up on this device.')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Forget all storage locations …' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.queryByLabelText('Also remove the key from this device')).toBeNull();
  });

  // Was a bug (#191): each storage location forgotten in its section, the key could no longer
  // be removed anywhere.
  it('none left but the key: it can be removed alone, shown first, after a red question', async () => {
    render(ForgetPlaces);
    expect(await screen.findByText('No storage location is set up on this device.')).toBeTruthy();
    const button = (await screen.findByRole('button', {
      name: 'Remove the key from this device …',
    })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await fireEvent.click(screen.getByLabelText('Also remove the key from this device'));
    expect(await screen.findByText(made)).toBeTruthy();
    expect(button.disabled).toBe(false);
    await fireEvent.click(button);
    const asked = await answer(true);
    expect(asked.danger).toBe(true);
    expect(asked.title).toBe('Remove the key from this device?');
    expect(await screen.findByText(/The key is removed from this device/)).toBeTruthy();
    expect(forgetSent()).toEqual([{ type: 'forget-places', places: [], key: true }]);
    expect(await loadSyncKey()).toBeUndefined();
    await waitFor(() =>
      expect(screen.queryByLabelText('Also remove the key from this device')).toBeNull(),
    );
  });

  it('names each, keeps the key by default; afterwards none is left', async () => {
    await setUpAll();
    render(ForgetPlaces);
    const box = (await screen.findByLabelText(
      'Also remove the key from this device',
    )) as HTMLInputElement;
    expect(box.checked).toBe(false);
    const button = screen.getByRole('button', { name: 'Forget all storage locations …' });
    expect(button.classList.contains('btn-danger')).toBe(true);
    await fireEvent.click(button);
    const asked = await answer(true);
    expect(asked.danger).toBe(true);
    expect(asked.title).toBe('Forget all storage locations on this device?');
    expect(asked.text).toContain(
      'WebDAV (dav.example), Local folder (Documents), Tab-Bat server (tabbat.example)',
    );
    expect(asked.text).toContain('Nothing is deleted in the storage locations themselves');
    expect(asked.text).toContain('The key stays on this device.');
    expect(
      await screen.findByText(
        /All storage locations are forgotten on this device, and the key stays/,
      ),
    ).toBeTruthy();
    expect(forgetSent()).toEqual([
      { type: 'forget-places', places: ['webdav', 'local', 'server'], key: false },
    ]);
    expect(await loadSyncKey()).toBeDefined();
    expect(await screen.findByText('No storage location is set up on this device.')).toBeTruthy();
  });

  it('the key too: shown first, with a warning, and gone afterwards', async () => {
    await setUpAll();
    render(ForgetPlaces);
    const box = await screen.findByLabelText('Also remove the key from this device');
    expect(screen.queryByText(made)).toBeNull();
    await fireEvent.click(box);
    expect(await screen.findByText(made)).toBeTruthy();
    expect(screen.getByText('Keep the key before it is removed from this device:')).toBeTruthy();
    expect(screen.getByText(/Without the key, the lists and backups/)).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Forget all storage locations …' }));
    const asked = await answer(true);
    expect(asked.text).toContain('The key is removed from this device too');
    expect(await screen.findByText(/All storage locations and the key are forgotten/)).toBeTruthy();
    expect(forgetSent()).toEqual([
      { type: 'forget-places', places: ['webdav', 'local', 'server'], key: true },
    ]);
    expect(await loadSyncKey()).toBeUndefined();
    // Untick and forget again: nothing left, nothing asked.
    expect(screen.queryByLabelText('Also remove the key from this device')).toBeNull();
  });

  it('a passphrase is not shown: it says that it is needed again', async () => {
    await setUpAll();
    await syncSetting.setValue({ ...(await syncSetting.getValue()), encryption: 'passphrase' });
    render(ForgetPlaces);
    await fireEvent.click(await screen.findByLabelText('Also remove the key from this device'));
    expect(await screen.findByText(/This device uses a passphrase/)).toBeTruthy();
    expect(screen.queryByText(made)).toBeNull();
  });

  it('a key that cannot be shown: where to find it on another device', async () => {
    await setUpAll();
    await saveSyncKey(
      await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ]),
    );
    render(ForgetPlaces);
    await fireEvent.click(await screen.findByLabelText('Also remove the key from this device'));
    expect(await screen.findByText(/This device cannot show its key/)).toBeTruthy();
    expect(screen.getByText(/“Show key”/)).toBeTruthy();
  });

  // Was a bug (#183): the storage sections on the same page read the key and the folder again
  // when the settings changed, before the background had removed them, and kept showing them.
  it('with the sections on the same page: they follow, and an empty server connected next gets a key', async () => {
    await setUpAll();
    location.hash = '#sync-webdav';
    render(SyncSettings, { level: 2 });
    render(ForgetPlaces);
    const webdav = document.getElementById('sync-webdav')!;
    await within(webdav).findByRole('button', { name: 'Forget this storage location …' });
    await fireEvent.click(await screen.findByLabelText('Also remove the key from this device'));
    await fireEvent.click(screen.getByRole('button', { name: 'Forget all storage locations …' }));
    await answer(true);
    expect(await screen.findByText(/All storage locations and the key are forgotten/)).toBeTruthy();
    expect(await loadSyncKey()).toBeUndefined();
    await waitFor(() =>
      expect(
        within(webdav).queryByRole('button', { name: 'Forget this storage location …' }),
      ).toBeNull(),
    );
    // An empty Tab-Bat server connected now: this device has no key, so it makes one.
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname;
      if (path.startsWith('/v1/files/') && (init?.method ?? 'GET') === 'GET')
        return Promise.resolve(new Response('', { status: 404 }));
      if (path.startsWith('/v1/list')) return Promise.resolve(new Response('{"entries":[]}'));
      return Promise.resolve(new Response('{}'));
    });
    vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true as never);
    const server = document.getElementById('server')!;
    location.hash = '#server';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await fireEvent.input(
      await within(server).findByLabelText('Server address', { exact: false }),
      {
        target: { value: SERVER },
      },
    );
    await fireEvent.input(
      within(server).getByLabelText('Access token of the server', { exact: false }),
      {
        target: { value: 'server-test-token' },
      },
    );
    await fireEvent.click(within(server).getByRole('button', { name: 'Save and connect' }));
    expect(await within(server).findByText(/this device made its key/)).toBeTruthy();
    expect(await loadSyncKey()).toBeDefined();
  });

  it('a waiting join at a storage location ends with "Forget all"', async () => {
    // A WebDAV location in use by another device: this one asks to be confirmed instead.
    await syncSetting.setValue({ ...WEBDAV, connected: [], target: 'off' });
    await clearSyncKey();
    const check = JSON.stringify(await makeKeyCheck((await generateKey()).key, 'code'));
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      asked.push(`${method} ${url}`);
      if (method === 'PROPFIND') {
        return Promise.resolve(
          new Response('<d:multistatus xmlns:d="DAV:"></d:multistatus>', { status: 207 }),
        );
      }
      if (method === 'GET') {
        return Promise.resolve(
          url.endsWith('/keycheck.json') ? new Response(check) : new Response('', { status: 404 }),
        );
      }
      return Promise.resolve(new Response('', { status: 201 }));
    });
    vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true as never);
    location.hash = '#sync-webdav';
    render(SyncSettings, { level: 2 });
    render(ForgetPlaces);
    const section = document.getElementById('sync-webdav')!;
    await waitFor(() => expect(field('WebDAV address').value).toBe(DAV));
    await fireEvent.click(within(section).getByRole('button', { name: 'Save and connect' }));
    await fireEvent.click(
      await within(section).findByRole('button', {
        name: 'Let another device confirm this one instead',
      }),
    );
    expect(await within(section).findAllByText(/Waiting for another device/)).not.toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: 'Forget all storage locations …' }));
    await answer(true);
    expect(await screen.findByText(/All storage locations are forgotten/)).toBeTruthy();
    await waitFor(() =>
      expect(within(section).queryByText(/Waiting for another device/)).toBeNull(),
    );
    // Its timer asks the forgotten storage location nothing more.
    const before = asked.length;
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(asked.slice(before)).toEqual([]);
  });

  it('cancelled: nothing forgotten', async () => {
    await setUpAll();
    render(ForgetPlaces);
    await screen.findByLabelText('Also remove the key from this device');
    await fireEvent.click(screen.getByRole('button', { name: 'Forget all storage locations …' }));
    await answer(false);
    expect(forgetSent()).toEqual([]);
    expect((await syncSetting.getValue()).url).toBe(DAV);
  });
});

describe('what forgetting says, and where the focus goes', () => {
  it('one storage location: said in a live region that was there before; the focus goes to it', async () => {
    await syncSetting.setValue(WEBDAV);
    location.hash = '#sync-webdav';
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('sync-webdav')!;
    const button = await within(section).findByRole('button', {
      name: 'Forget this storage location …',
    });
    const regions = liveRegions();
    button.focus();
    await fireEvent.click(button);
    await answer(true);
    await expectAnnounced(regions, /WebDAV \(dav.example\) is forgotten on this device/);
    // The button is gone: the focus is on what was said, not at the start of the page.
    await waitFor(() => expect(document.activeElement?.id).toBe('webdav-message'));
  });

  it('the Tab-Bat server: the same', async () => {
    await serverSetting.setValue({
      server: { url: SERVER, token: 'server-test-token', enabled: true },
    });
    location.hash = '#server';
    render(SyncSettings, { level: 2 });
    const section = document.getElementById('server')!;
    const button = await within(section).findByRole('button', {
      name: 'Forget this storage location …',
    });
    const regions = liveRegions();
    button.focus();
    await fireEvent.click(button);
    await answer(true);
    await expectAnnounced(regions, /Tab-Bat server \(tabbat.example\) is forgotten/);
    await waitFor(() => expect(document.activeElement?.id).toBe('server-message'));
  });

  it('all of them: said in a live region; the focus leaves the disabled button for it', async () => {
    await syncSetting.setValue(WEBDAV);
    render(ForgetPlaces);
    const button = await screen.findByRole('button', { name: 'Forget all storage locations …' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    const regions = liveRegions();
    button.focus();
    await fireEvent.click(button);
    await answer(true);
    await expectAnnounced(regions, /All storage locations are forgotten on this device/);
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() =>
      expect(document.activeElement?.textContent).toMatch(/All storage locations are forgotten/),
    );
  });

  it('a storage location set up meanwhile keeps the key: said as such, not as "unexpected"', async () => {
    await syncSetting.setValue(WEBDAV);
    render(ForgetPlaces);
    await fireEvent.click(await screen.findByLabelText('Also remove the key from this device'));
    await fireEvent.click(screen.getByRole('button', { name: 'Forget all storage locations …' }));
    await waitFor(() => expect(asking.current).toBeDefined());
    // Another settings tab sets up the server while the question is open.
    await serverSetting.setValue({
      server: { url: SERVER, token: 'server-test-token', enabled: true },
    });
    await answer(true);
    expect(
      await screen.findByText(
        'Not forgotten: Another storage location is still set up and needs the key. Forget that one too, or keep the key.',
      ),
    ).toBeTruthy();
    expect(await loadSyncKey()).toBeDefined();
    expect((await syncSetting.getValue()).url).toBe(DAV);
  });

  it('the key shown before it goes can be copied, and the page says so', async () => {
    await syncSetting.setValue(WEBDAV);
    const write = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: write },
      configurable: true,
    });
    render(ForgetPlaces);
    await fireEvent.click(await screen.findByLabelText('Also remove the key from this device'));
    await screen.findByText(made);
    const regions = liveRegions();
    await fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await expectAnnounced(regions, 'Copied');
    expect(write).toHaveBeenCalledWith(made);
  });
});
