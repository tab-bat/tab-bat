/**
 * The key of this device and its storage locations in the settings: a location whose key
 * check is missing, a key taken however it came (typed, or from another device after
 * comparing the code), a new key for all devices, and a page closed in between.
 */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { MemoryStore } from '@/lib/lists/event-log';
import { serverSetting, syncSetting, syncStatusSetting } from '@/lib/settings';
import { PLACE_UNKNOWN } from '@/lib/sync/badge';
import { parseKeyCheck } from '@/lib/sync/connect';
import { generateKey, keyMatches, makeKeyCheck, sealText } from '@/lib/sync/format';
import {
  clearSyncKey,
  loadKeptKey,
  loadSyncKey,
  saveSyncFolder,
  saveSyncKey,
} from '@/lib/sync/keystore';
import { followStorageJoin, requestStorageJoin } from '@/lib/sync/storage-join';
import { asking } from '@/lib/ui/ask.svelte';
import SyncSettings from './SyncSettings.svelte';

const places = vi.hoisted(() => ({ folder: undefined as unknown, access: 'granted' }));
vi.mock('@/lib/sync/local-folder', async (original) => ({
  ...(await original<typeof import('@/lib/sync/local-folder')>()),
  localFoldersSupported: () => true,
  folderAccess: () => Promise.resolve(places.access),
  LocalFolder: function () {
    return places.folder;
  },
}));
vi.mock('@/lib/sync/storage-join', { spy: true });

const CHECK = 'Tab-Bat/keycheck.json';
const OTHERS = 'Tab-Bat/devices/other.json';
let folder: MemoryStore;
let dav: Map<string, string>;
/** What the WebDAV server refuses: paths written that contain it. */
let refused: string | undefined;

async function newKey() {
  const { key, code } = await generateKey();
  return { key, code, check: JSON.stringify(await makeKeyCheck(key, 'code')) };
}
const fits = async (key: CryptoKey, text: string | undefined) => {
  const check = parseKeyCheck(text);
  return check !== undefined && (await keyMatches(key, check));
};

/** Files in memory behind a WebDAV server and a Tab-Bat server. */
function serve(server = new Map<string, string>()) {
  vi.stubGlobal('fetch', (address: string, init?: RequestInit) => {
    const url = new URL(address);
    const method = init?.method ?? 'GET';
    const isServer = url.hostname === 'tabbat.example';
    if (isServer && url.pathname.startsWith('/v1/list')) {
      const at = decodeURIComponent(url.pathname.replace(/^\/v1\/list\/?/, ''));
      const prefix = at ? `${at}/` : '';
      const names = [...server.keys()]
        .filter((key) => key.startsWith(prefix))
        .map((key) => key.slice(prefix.length).split('/'));
      const entries = [...new Map(names.map(([name, ...rest]) => [name, rest.length > 0]))];
      return Promise.resolve(
        new Response(
          JSON.stringify({
            entries: entries.map(([name, isFolder]) => ({ name, folder: isFolder })),
          }),
        ),
      );
    }
    if (isServer && !url.pathname.startsWith('/v1/files/')) {
      return Promise.resolve(new Response('{"ok":true,"features":["root-files"]}'));
    }
    const files = isServer ? server : dav;
    const path = decodeURIComponent(url.pathname.replace(/^\/v1\/files/, '')).replace(
      /^\/|\/$/g,
      '',
    );
    if (method === 'PROPFIND') {
      const prefix = path ? `${path}/` : '';
      const names = new Map<string, boolean>();
      for (const key of files.keys()) {
        if (!key.startsWith(prefix)) continue;
        const [name, ...rest] = key.slice(prefix.length).split('/');
        names.set(name!, rest.length > 0);
      }
      const entries = [...names].map(
        ([name, isFolder]) =>
          `<d:response><d:href>/${prefix}${name}${isFolder ? '/' : ''}</d:href><d:propstat><d:prop><d:resourcetype>${isFolder ? '<d:collection/>' : ''}</d:resourcetype></d:prop></d:propstat></d:response>`,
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
    if (method === 'PUT') {
      if (refused && path.includes(refused)) {
        return Promise.resolve(new Response('', { status: 403 }));
      }
      files.set(path, String(init?.body));
    }
    if (method === 'DELETE') files.delete(path);
    if (method === 'MOVE') return Promise.resolve(new Response('', { status: 404 }));
    return Promise.resolve(new Response('{}', { status: 201 }));
  });
}

beforeEach(async () => {
  fakeBrowser.reset();
  asking.current = undefined;
  folder = new MemoryStore();
  places.folder = folder;
  places.access = 'granted';
  dav = new Map();
  refused = undefined;
  serve();
  location.hash = '#sync-webdav';
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
  vi.spyOn(fakeBrowser.permissions, 'request').mockResolvedValue(true as never);
  Object.assign(fakeBrowser.runtime, {
    getPlatformInfo: () => Promise.resolve({ os: 'win', arch: 'x86-64', nacl_arch: 'x86-64' }),
  });
  await saveSyncFolder({ name: 'Cloud', kind: 'directory' } as never);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await clearSyncKey();
});

const setSync = async (change: object) =>
  syncSetting.setValue({ ...(await syncSetting.getValue()), ...change });
/** The folder connected before, on the device "me". */
const folderConnected = (more = {}) =>
  setSync({ target: 'local', connected: ['local'], local: true, ...more });

const dialog = async () => {
  await waitFor(() => expect(asking.current).toBeDefined());
  return asking.current!;
};

async function connectWebdav() {
  render(SyncSettings, { level: 2 });
  const section = document.getElementById('sync-webdav')!;
  const address = within(section).getByLabelText('WebDAV address', { exact: false });
  await waitFor(() => expect(address).toBeTruthy());
  await fireEvent.input(address, { target: { value: 'https://dav.example/' } });
  await fireEvent.click(within(section).getByRole('button', { name: 'Save and connect' }));
  return within(section);
}

/** Another device's encrypted files, its key check lost. */
async function lostCheck(key: CryptoKey) {
  return sealText(key, '{}', 'presence|other');
}

describe('encrypted files whose key check is missing', () => {
  it('WebDAV: said, nothing written, no key made; the file back, "Try again" asks for the key', async () => {
    const its = await newKey();
    dav.set(OTHERS, await lostCheck(its.key));
    const section = await connectWebdav();
    await section.findByText(t.options.placeCheckMissing);
    expect([...dav.keys()]).toEqual([OTHERS]);
    expect(await loadSyncKey()).toBeUndefined();
    expect((await syncSetting.getValue()).connected ?? []).toEqual([]);
    dav.set(CHECK, its.check);
    await fireEvent.click(section.getByRole('button', { name: t.options.placeTryAgain }));
    await section.findByText(/already use/i);
    expect(dav.get(CHECK)).toBe(its.check);
    expect(await loadSyncKey()).toBeUndefined();
  });

  it('WebDAV: its key typed: connected, and the key check is back', async () => {
    const its = await newKey();
    dav.set(OTHERS, await lostCheck(its.key));
    const section = await connectWebdav();
    await section.findByText(t.options.placeCheckMissing);
    await fireEvent.input(section.getByPlaceholderText('TBK-…'), { target: { value: its.code } });
    await fireEvent.click(section.getByRole('button', { name: t.options.placeTryAgain }));
    await waitFor(async () => expect((await syncSetting.getValue()).connected).toEqual(['webdav']));
    expect(await fits(its.key, dav.get(CHECK))).toBe(true);
    expect(await fits((await loadSyncKey())!, dav.get(CHECK))).toBe(true);
  });

  it('WebDAV: a new key only after a red question; then it is shown', async () => {
    dav.set(OTHERS, await lostCheck((await newKey()).key));
    const section = await connectWebdav();
    const take = await section.findByRole('button', { name: t.options.placeTakeNew });
    await fireEvent.click(take);
    expect((await dialog()).danger).toBe(true);
    asking.current!.answer(false);
    await waitFor(() => expect(asking.current).toBeUndefined());
    expect(await loadSyncKey()).toBeUndefined();
    await fireEvent.click(take);
    (await dialog()).answer(true);
    await section.findByText(/^TBK-/);
    await waitFor(async () => expect((await loadKeptKey()).unseen).toBe(false));
    expect(await fits((await loadSyncKey())!, dav.get(CHECK))).toBe(true);
    expect(dav.has(OTHERS)).toBe(true);
  });

  it('the Tab-Bat server: kept switched off, nothing written, until its key is typed', async () => {
    const its = await newKey();
    const files = new Map([['devices/other.json', await lostCheck(its.key)]]);
    serve(files);
    location.hash = '#server';
    render(SyncSettings, { level: 2 });
    const section = within(document.getElementById('server')!);
    await fireEvent.input(section.getByLabelText('Server address', { exact: false }), {
      target: { value: 'https://tabbat.example/' },
    });
    await fireEvent.input(section.getByLabelText('Access token of the server', { exact: false }), {
      target: { value: 'server-test-token' },
    });
    await fireEvent.click(section.getByRole('button', { name: 'Save and connect' }));
    await section.findByText(t.options.placeCheckMissing);
    expect((await serverSetting.getValue()).server?.enabled).toBe(false);
    expect([...files.keys()]).toEqual(['devices/other.json']);
    expect(await loadSyncKey()).toBeUndefined();
    await fireEvent.input(await section.findByPlaceholderText('TBK-…'), {
      target: { value: its.code },
    });
    await fireEvent.click(section.getByRole('button', { name: t.options.placeTryAgain }));
    await waitFor(async () => expect((await serverSetting.getValue()).server?.enabled).toBe(true));
    expect(await fits(its.key, files.get('keycheck.json'))).toBe(true);
  });

  it('the Tab-Bat server: a new key only after a red question', async () => {
    const files = new Map([['devices/other.json', await lostCheck((await newKey()).key)]]);
    serve(files);
    await serverSetting.setValue({
      server: { url: 'https://tabbat.example/', token: 'server-test-token', enabled: false },
    });
    location.hash = '#server';
    render(SyncSettings, { level: 2 });
    const section = within(document.getElementById('server')!);
    await waitFor(() => expect(section.getByDisplayValue('https://tabbat.example/')).toBeTruthy());
    await fireEvent.click(section.getByRole('button', { name: 'Save and connect' }));
    const take = await section.findByRole('button', { name: t.options.placeTakeNew });
    await waitFor(() => expect(take).toHaveProperty('disabled', false));
    await fireEvent.click(take);
    (await dialog()).answer(true);
    await section.findByText(/^TBK-/);
    await waitFor(async () => expect((await serverSetting.getValue()).server?.enabled).toBe(true));
    expect(await fits((await loadSyncKey())!, files.get('keycheck.json'))).toBe(true);
  });

  it('a round that found it says so in the section', async () => {
    await setSync({ url: 'https://dav.example/', connected: ['webdav'], webdav: true });
    await syncStatusSetting.setValue({
      error: PLACE_UNKNOWN,
      errors: { webdav: PLACE_UNKNOWN },
    });
    render(SyncSettings, { level: 2 });
    await waitFor(() => expect(screen.getAllByText(/keycheck\.json/).length).toBeGreaterThan(0));
  });
});

/** WebDAV holds another device's files with key B; this device joins there by comparing. */
async function joinAtWebdav(its: { key: CryptoKey; check: string }) {
  dav.set(CHECK, its.check);
  dav.set(OTHERS, '{}');
  const offer = { pub: '', name: 'Laptop' };
  vi.mocked(requestStorageJoin).mockResolvedValue({
    path: 'Tab-Bat/_join/1',
    createdAt: Date.now(),
    offer,
    code: '123 456',
    confirmed: true,
  } as never);
  vi.mocked(followStorageJoin).mockImplementation(async (_store, _join, _check, save) => {
    await save(its.key);
    return { state: 'done', encryption: 'key', from: 'Laptop' };
  });
  const section = await connectWebdav();
  await fireEvent.click(await section.findByRole('button', { name: t.options.joinAsk }));
  return section;
}

describe('a key taken for one storage location: the others follow, whichever way it came', () => {
  it('joining: a folder with the key before and only own files gets the new key', async () => {
    const [mine, its] = [await newKey(), await newKey()];
    await saveSyncKey(mine.key, mine.check);
    await folder.put(CHECK, mine.check);
    await folderConnected({ encryption: 'key' });
    await joinAtWebdav(its);
    await waitFor(async () => expect(await fits(its.key, folder.files.get(CHECK))).toBe(true), {
      timeout: 10_000,
    });
    await screen.findByText(t.options.joinDone('Laptop'));
    expect((await loadKeptKey()).follow).toEqual({});
  }, 20_000);

  it('joining: a folder without encryption before gets the key, WebDAV switched off before is on', async () => {
    const its = await newKey();
    await folderConnected({ encryption: 'none', webdav: false });
    await joinAtWebdav(its);
    await waitFor(
      async () =>
        expect(await syncSetting.getValue()).toMatchObject({
          connected: ['local', 'webdav'],
          webdav: true,
          encryption: 'key',
        }),
      { timeout: 10_000 },
    );
    expect(await fits(its.key, folder.files.get(CHECK))).toBe(true);
  }, 20_000);

  it('a key typed, while the first location holds other devices’ files: the notice stays shown', async () => {
    const [mine, its] = [await newKey(), await newKey()];
    await saveSyncKey(mine.key, mine.check);
    await folder.put(CHECK, mine.check);
    await folder.put(OTHERS, '{}');
    await folderConnected({ encryption: 'key' });
    dav.set(CHECK, its.check);
    dav.set(OTHERS, '{}');
    const section = await connectWebdav();
    await fireEvent.input(await section.findByPlaceholderText('TBK-…'), {
      target: { value: its.code },
    });
    await fireEvent.click(section.getByRole('button', { name: t.options.syncKeySave }));
    const said = await section.findByText(/Other devices’ files with another key are here/);
    expect(said.textContent).toContain(t.options.syncKeySaved);
    expect(folder.files.get(CHECK)).toBe(mine.check);
    expect(await fits(its.key, (await loadKeptKey()).check)).toBe(true);
  });
});

describe('a new key for all devices', () => {
  /** The folder and WebDAV, both with this device's key and another device's files. */
  async function twoPlaces() {
    const mine = await newKey();
    await saveSyncKey(mine.key, mine.check);
    for (const [path, text] of [
      [CHECK, mine.check],
      [OTHERS, '{}'],
    ] as const) {
      await folder.put(path, text);
      dav.set(path, text);
    }
    await folderConnected({
      encryption: 'key',
      url: 'https://dav.example/',
      connected: ['local', 'webdav'],
      webdav: true,
    });
    location.hash = '#sync-key';
    render(SyncSettings, { level: 2 });
    await fireEvent.click(await screen.findByRole('button', { name: t.options.syncChangeKey }));
    (await dialog()).answer(true);
    return mine;
  }

  it('the second storage location refuses writing: nothing changed anywhere, and says which', async () => {
    refused = '_removed';
    const mine = await twoPlaces();
    await screen.findByText(/No new key was made and nothing has changed.*WebDAV/);
    expect(folder.files.get(CHECK)).toBe(mine.check);
    expect(dav.get(CHECK)).toBe(mine.check);
    expect((await loadKeptKey()).check).toBe(mine.check);
    expect(screen.queryByText(/^TBK-/)).toBeNull();
  });

  it('it refuses only the new key: that is kept and shown, the others have it, that one is named', async () => {
    refused = CHECK;
    // Allowed when the old one goes aside, refused at its place.
    const real = fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const aside = init?.method === 'PUT' && url.includes('_removed');
      return aside ? Promise.resolve(new Response('', { status: 201 })) : real(url, init);
    });
    const mine = await twoPlaces();
    await screen.findByText(/Not reached any more: WebDAV/);
    await screen.findByText(/^TBK-/);
    const kept = await loadKeptKey();
    expect(kept.check).not.toBe(mine.check);
    expect(kept.follow).toEqual({ webdav: { was: mine.check } });
    expect(folder.files.get(CHECK)).toBe(kept.check);
    expect(dav.get(CHECK)).toBe(mine.check);
  });

  it('a folder the browser wants allowed again stops it before anything changed', async () => {
    places.access = 'prompt';
    const mine = await twoPlaces();
    await screen.findByText(/No new key was made and nothing has changed/);
    expect(dav.get(CHECK)).toBe(mine.check);
  });
});

describe('the settings closed before a new key was shown', () => {
  it('it is shown the next time, until it was noted, and everything is written with it', async () => {
    const made = await newKey();
    await saveSyncKey(made.key, made.check, { unseen: true });
    await folderConnected({ encryption: 'passphrase' });
    render(SyncSettings, { level: 2 });
    await screen.findByText(made.code);
    await waitFor(async () => expect((await syncSetting.getValue()).encryption).toBe('key'));
    expect((await syncSetting.getValue()).keyChangedAt).toBeGreaterThan(0);
    await fireEvent.click(screen.getByRole('button', { name: t.options.keyNoted }));
    await waitFor(() => expect(screen.queryByText(made.code)).toBeNull());
    expect((await loadKeptKey()).unseen).toBe(false);
    expect(await loadSyncKey()).toBeDefined();
  });
});
