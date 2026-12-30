/**
 * Settings in from a file: the preview, and what "Take over" writes and says. The changes are
 * those against the values as they are when taking over, and "Taken over." comes only after
 * they are written.
 */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { makeSettingsFile, toSetupCode, type SyncAccess } from '@/lib/portable-settings';
import { serverSetting, syncSetting } from '@/lib/settings';
import { exportRaw, generateKey, makeKeyCheck, toBase64 } from '@/lib/sync/format';
import {
  clearSyncKey,
  loadKeptKey,
  loadKeyCheck,
  loadSyncKey,
  saveSyncKey,
} from '@/lib/sync/keystore';
import { expectAnnounced, liveRegions } from '@/test/live-region';
import { t } from '@/lib/i18n';
import { searchedTexts } from '@/test/searched-texts';
import SettingsIn from './SettingsIn.svelte';

/** How long reading the storage takes; 0 as usual, more for a slow computer. */
let readDelay = 0;

beforeEach(() => {
  fakeBrowser.reset();
  readDelay = 0;
  const local = fakeBrowser.storage.local;
  const get = local.get.bind(local);
  vi.spyOn(local, 'get').mockImplementation(((...args: Parameters<typeof get>) =>
    new Promise((done) => setTimeout(done, readDelay)).then(() =>
      get(...args),
    )) as typeof local.get);
});

afterEach(() => vi.restoreAllMocks());

/** Pastes a setup code with an access, checks it and unlocks the access. */
async function unlockCode(access: SyncAccess, settings: Record<string, unknown> = {}) {
  const file = await makeSettingsFile(settings, { value: access, password: 'pass-wort' });
  await fireEvent.input(screen.getByRole('textbox', { name: 'Setup code' }), {
    target: { value: await toSetupCode(file) },
  });
  await fireEvent.click(screen.getByRole('button', { name: 'Check' }));
  await fireEvent.input(await screen.findByLabelText('Password for this access'), {
    target: { value: 'pass-wort' },
  });
  await fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
  // Unlocking derives the key from the password, slow on purpose: on a busy machine it takes
  // longer than the usual second the search waits.
  await screen.findByText(/Access to the storage locations unlocked/, undefined, {
    timeout: 10_000,
  });
}

const davAndServer: SyncAccess = {
  sync: {
    target: 'webdav',
    connected: ['webdav'],
    url: 'https://dav.example/',
    user: 'anna',
    password: 'dav-secret',
    folder: 'Tab-Bat',
    encryption: 'none',
  },
  server: { url: 'https://tabbat.example/', token: 'server-test-token', enabled: true },
};

async function choose(settings: Record<string, unknown>) {
  const text = JSON.stringify(await makeSettingsFile(settings));
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  const file = new File([text], 'tab-bat-settings.json', { type: 'application/json' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await fireEvent.change(input);
}

describe('taking settings over from a file', () => {
  it('writes the changes and says so only after, also when the current values come late', async () => {
    readDelay = 150;
    render(SettingsIn);
    await choose({ motion: 'off', clickMode: 'single' });
    // As a test browser does: a click on the button as soon as it is there.
    const button = await screen.findByRole('button', { name: 'Take over' });
    const regions = liveRegions();
    await fireEvent.click(button);
    await screen.findByText('Taken over.', undefined, { timeout: 2000 });
    await expectAnnounced(regions, 'Taken over.');
    expect(await fakeBrowser.storage.local.get(['motion', 'clickMode'])).toEqual({
      motion: 'off',
      clickMode: 'single',
    });
  });

  it('shows the changes before taking over', async () => {
    render(SettingsIn);
    await choose({ motion: 'off' });
    await screen.findByText(/1 setting/);
    expect(screen.getByRole('button', { name: 'Take over' })).toBeTruthy();
  });

  it('a setting changed here to the same value since the preview: nothing is written', async () => {
    render(SettingsIn);
    await choose({ motion: 'off' });
    const button = await screen.findByRole('button', { name: 'Take over' });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    const set = vi.spyOn(fakeBrowser.storage.local, 'set');
    await fireEvent.click(button);
    await screen.findByText('The settings are the same as here.');
    expect(screen.queryByText('Taken over.')).toBeNull();
    expect(set).not.toHaveBeenCalled();
  });

  it('a file read later replaces one still being compared', async () => {
    readDelay = 100;
    render(SettingsIn);
    await choose({ motion: 'off' });
    readDelay = 0;
    await choose({ clickMode: 'single' });
    await fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
    await screen.findByText('Taken over.');
    await new Promise((done) => setTimeout(done, 200));
    expect(await fakeBrowser.storage.local.get(['motion', 'clickMode'])).toEqual({
      clickMode: 'single',
    });
  });

  it('cancel also drops a file still being compared', async () => {
    render(SettingsIn);
    await choose({ motion: 'off' });
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    readDelay = 100;
    await choose({ clickMode: 'single' });
    await fireEvent.click(cancel);
    await new Promise((done) => setTimeout(done, 200));
    expect(screen.queryByRole('button', { name: 'Take over' })).toBeNull();
  });
});

describe('taking the Tab-Bat server over from a setup code', () => {
  let request: ReturnType<typeof vi.fn>;
  /** The origins granted requests asked for: held from then on; nothing from before. */
  let given: string[];
  beforeEach(() => {
    given = [];
    request = vi.fn((access: { origins?: string[] }) => {
      given.push(...(access.origins ?? []));
      return Promise.resolve(true);
    });
    Object.assign(fakeBrowser.permissions, {
      request,
      contains: (access: { origins?: string[] }) =>
        Promise.resolve((access.origins ?? []).every((origin) => given.includes(origin))),
    });
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
  });

  it('shows WebDAV and the server before, never the token, and sets both up', async () => {
    render(SettingsIn);
    await unlockCode(davAndServer);
    const shown = document.body.textContent ?? '';
    expect(shown).toContain('https://dav.example/');
    expect(shown).toContain('Tab-Bat server https://tabbat.example/');
    expect(shown).not.toContain('server-test-token');
    expect(shown).not.toContain('dav-secret');
    // The search across the settings finds the setting, not what the file brings.
    expect(searchedTexts()).toContain(t.options.transferCode);
    expect(searchedTexts()).not.toMatch(/example/);
    // Nothing set up here: nothing replaced.
    expect(screen.queryByText(/stops using the Tab-Bat server/)).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included/);
    // Both addresses in one prompt, in the click.
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![0]).toMatchObject({
      origins: ['https://dav.example/*', 'https://tabbat.example/*'],
    });
    expect(await serverSetting.getValue()).toEqual({ server: davAndServer.server });
    expect((await syncSetting.getValue()).url).toBe('https://dav.example/');
  });

  it('names another server set up here before replacing it', async () => {
    await serverSetting.setValue({ server: { url: 'https://old.example/', token: 'old' } });
    render(SettingsIn);
    await unlockCode(davAndServer);
    await screen.findByText(/stops using the Tab-Bat server https:\/\/old\.example\//);
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included/);
    expect(await serverSetting.getValue()).toEqual({ server: davAndServer.server });
  });

  it('switches the same server on when it is off here and on in the code, and says so', async () => {
    await serverSetting.setValue({ server: { ...davAndServer.server!, enabled: false } });
    render(SettingsIn);
    await unlockCode(davAndServer);
    await screen.findByText(
      'The Tab-Bat server https://tabbat.example/ is set up here but switched off. Taking over switches it on.',
    );
    expect(screen.queryByText(/stops using the Tab-Bat server/)).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included/);
    expect(request.mock.calls[0]![0]).toMatchObject({
      origins: ['https://dav.example/*', 'https://tabbat.example/*'],
    });
    expect(await serverSetting.getValue()).toEqual({
      server: { ...davAndServer.server!, enabled: true },
    });
  });

  it('keeps the same server on when the code has it off, and one this device has when the code has none', async () => {
    const same = { ...davAndServer.server!, enabled: true };
    await serverSetting.setValue({ server: same });
    render(SettingsIn);
    await unlockCode({ ...davAndServer, server: { ...davAndServer.server!, enabled: false } });
    expect(screen.queryByText(/stops using the Tab-Bat server/)).toBeNull();
    expect(screen.queryByText(/switches it on/)).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included/);
    expect(await serverSetting.getValue()).toEqual({ server: same });

    const { server: _left, ...withoutServer } = davAndServer;
    void _left;
    await unlockCode(withoutServer);
    expect(document.body.textContent).not.toContain('Tab-Bat server https://');
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included/);
    expect(await serverSetting.getValue()).toEqual({ server: same });
  });

  it('a server switched off comes along switched off, without asking for its address', async () => {
    render(SettingsIn);
    await unlockCode({ ...davAndServer, server: { ...davAndServer.server!, enabled: false } });
    expect(document.body.textContent).toContain(
      'Tab-Bat server https://tabbat.example/ (switched off)',
    );
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included/);
    expect(request.mock.calls[0]![0]).toMatchObject({ origins: ['https://dav.example/*'] });
    expect((await serverSetting.getValue()).server?.enabled).toBe(false);
  });

  /** A key as an access carries it. */
  const keyText = async (key: CryptoKey) => toBase64((await exportRaw(key))!);

  // Was a bug (#178): the empty sync part of such a code replaced the WebDAV setup here.
  it('a code with only a server: WebDAV here stays, and the preview says what the new key means for it', async () => {
    const ownDav = {
      ...syncSetting.fallback,
      target: 'webdav' as const,
      connected: ['webdav' as const],
      url: 'https://own-dav.example/',
      user: 'bert',
      password: 'dav-test-login',
      machineName: 'Laptop',
    };
    await syncSetting.setValue(ownDav);
    await saveSyncKey((await generateKey()).key);
    const fromFile = (await generateKey()).key;
    const { machineName: _name, ...empty } = syncSetting.fallback;
    void _name;
    render(SettingsIn);
    await unlockCode({ sync: empty, server: davAndServer.server, key: await keyText(fromFile) });
    expect(screen.queryByText(/stops syncing with/)).toBeNull();
    await screen.findByText(/Staying here as they are: https:\/\/own-dav\.example\/\./);
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included/);
    expect(await syncSetting.getValue()).toEqual(ownDav);
    expect(await serverSetting.getValue()).toEqual({ server: davAndServer.server });
    expect(await keyText((await loadSyncKey())!)).toBe(await keyText(fromFile));
  });

  // Was silent (#199): the device then encrypted with the code's key and wrote sealed files
  // into the WebDAV location its other devices use without encryption.
  it('a code with only a server and a key, on a device set to “None” with plain WebDAV: the preview says so', async () => {
    await syncSetting.setValue({
      ...syncSetting.fallback,
      target: 'webdav',
      connected: ['webdav'],
      url: 'https://own-dav.example/',
      encryption: 'none',
    });
    const { machineName: _name, ...empty } = syncSetting.fallback;
    void _name;
    render(SettingsIn);
    await unlockCode({
      sync: { ...empty, encryption: 'key' },
      server: davAndServer.server,
      key: await keyText((await generateKey()).key),
    });
    await screen.findByText(
      /Staying here as they are, without encryption: https:\/\/own-dav\.example\/\./,
    );
    // Not called encrypted with an old key: there was none.
    expect(screen.queryByText(/Staying here as they are: /)).toBeNull();
  });

  // Was silent (#199): the key stayed here unused, and the server's section asked for it.
  it('a code with WebDAV and “None”, while a server stays here: the preview names the server', async () => {
    await syncSetting.setValue({ ...syncSetting.fallback, encryption: 'key' });
    await saveSyncKey((await generateKey()).key);
    await serverSetting.setValue({
      server: { url: 'https://own.example/', token: 'own-test-token' },
    });
    const { server: _left, ...withoutServer } = davAndServer;
    void _left;
    render(SettingsIn);
    await unlockCode(withoutServer);
    await screen.findByText(
      /sets this device to “None”. The Tab-Bat server https:\/\/own\.example\/ stays here/,
    );
  });

  it('a code with WebDAV and another key, but no server: the server here is named as staying', async () => {
    await serverSetting.setValue({
      server: { url: 'https://own.example/', token: 'own-test-token' },
    });
    await saveSyncKey((await generateKey()).key);
    const { server: _left, ...withoutServer } = davAndServer;
    void _left;
    render(SettingsIn);
    await unlockCode({
      ...withoutServer,
      sync: { ...withoutServer.sync, encryption: 'key' },
      key: await keyText((await generateKey()).key),
    });
    await screen.findByText(/Staying here as they are: Tab-Bat server https:\/\/own\.example\/\./);
  });

  it('the same key in the code: nothing said about the key', async () => {
    const key = (await generateKey()).key;
    await saveSyncKey(key);
    await serverSetting.setValue({
      server: { url: 'https://own.example/', token: 'own-test-token' },
    });
    const { server: _left, ...withoutServer } = davAndServer;
    void _left;
    render(SettingsIn);
    await unlockCode({
      ...withoutServer,
      sync: { ...withoutServer.sync, encryption: 'key' },
      key: await keyText(key),
    });
    expect(screen.queryByText(/Staying here as they are/)).toBeNull();
  });

  it('the same key again: what is still to be done for it stays', async () => {
    const { key } = await generateKey();
    const check = JSON.stringify(await makeKeyCheck(key, 'code'));
    await saveSyncKey(key, check, { follow: { webdav: { was: 'old' } }, unseen: true });
    render(SettingsIn);
    await unlockCode({
      ...davAndServer,
      sync: { ...davAndServer.sync, encryption: 'key' },
      key: await keyText(key),
      keyCheck: JSON.stringify(await makeKeyCheck(key, 'code')),
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included/);
    expect(await loadKeptKey()).toMatchObject({
      check,
      follow: { webdav: { was: 'old' } },
      unseen: true,
    });
    await clearSyncKey();
  });

  it('names every location replaced, and that files there still need the key here', async () => {
    await saveSyncKey((await generateKey()).key, 'c');
    const sync = await syncSetting.getValue();
    await syncSetting.setValue({
      ...sync,
      url: 'https://mine.example/',
      connected: ['webdav', 'local'],
      target: 'webdav',
      encryption: 'key',
    });
    await serverSetting.setValue({ server: { url: 'https://old.example/', token: 'old' } });
    render(SettingsIn);
    await unlockCode({
      ...davAndServer,
      sync: { ...davAndServer.sync, encryption: 'key' },
      key: await keyText((await generateKey()).key),
    });
    const both = `https://mine.example/, ${t.options.syncLocalShort}`;
    expect(await screen.findByText(t.options.transferReplacesAccess(both))).toBeTruthy();
    const all = `${both}, ${t.options.transferServerPlace('https://old.example/', true)}`;
    expect(await screen.findByText(t.options.transferNeedOldKey(all))).toBeTruthy();
    await clearSyncKey();
  });

  // Was a bug: the key check of the key before stayed with the new key.
  it('a key replaces the one here with its check; one that does not fit is not kept', async () => {
    const [before, after] = [(await generateKey()).key, (await generateKey()).key];
    const checkOf = async (key: CryptoKey) => JSON.stringify(await makeKeyCheck(key, 'code'));
    const own = await checkOf(after);
    for (const [given, kept] of [
      [own, own],
      [undefined, undefined],
      [await checkOf(before), undefined],
    ]) {
      await saveSyncKey(before, await checkOf(before));
      const { unmount } = render(SettingsIn);
      await unlockCode({
        ...davAndServer,
        sync: { ...davAndServer.sync, encryption: 'key' },
        key: await keyText(after),
        ...(given ? { keyCheck: given } : {}),
      });
      await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
      await screen.findByText(/Taken over, storage locations included/);
      expect(await loadKeyCheck()).toBe(kept);
      unmount();
    }
    await clearSyncKey();
  });

  it('nothing is set up when the browser answers granted but does not hold the addresses', async () => {
    request.mockImplementation(() => Promise.resolve(true));
    render(SettingsIn);
    await unlockCode(davAndServer);
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/access/i, { selector: '.message' });
    expect(await serverSetting.getValue()).toEqual({});
    expect((await syncSetting.getValue()).url).not.toBe('https://dav.example/');
  });

  it('nothing is set up when the browser refuses access to the addresses', async () => {
    request.mockImplementation(() => Promise.resolve(false));
    render(SettingsIn);
    await unlockCode(davAndServer);
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/access/i, { selector: '.message' });
    expect(await serverSetting.getValue()).toEqual({});
  });
});

describe('settings that need access: the page text search', () => {
  let request: ReturnType<typeof vi.fn>;
  /** What the browser holds from before, as `permissions.contains` answers. */
  let held: (access: { origins?: string[] }) => boolean;
  /** What granted requests asked for: the browser holds it from then on. */
  let given: string[];
  beforeEach(() => {
    given = [];
    request = vi.fn((access: { origins?: string[] }) => {
      given.push(...(access.origins ?? []));
      return Promise.resolve(true);
    });
    held = () => false;
    Object.assign(fakeBrowser.permissions, {
      request,
      contains: (access: { origins?: string[] }) =>
        Promise.resolve(
          held(access) || (access.origins ?? []).every((origin) => given.includes(origin)),
        ),
    });
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
  });

  const pageAccess = { origins: ['<all_urls>'], permissions: ['scripting'] };

  it('says before that the browser asks, asks in the click and switches it on', async () => {
    render(SettingsIn);
    await choose({ searchPageText: true, motion: 'off' });
    await screen.findByText(
      /When taking over, the browser asks for the access needed by “Also search the text of pages”/,
    );
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText('Taken over.');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![0]).toEqual(pageAccess);
    expect(await fakeBrowser.storage.local.get(['searchPageText', 'motion'])).toEqual({
      searchPageText: true,
      motion: 'off',
    });
  });

  it('refused: it stays off and is named, everything else is taken over', async () => {
    request.mockImplementation(() => Promise.resolve(false));
    render(SettingsIn);
    await choose({ searchPageText: true, motion: 'off' });
    await fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
    await screen.findByText(
      /Taken over\. Left out, as the browser did not give the access it needs: “Also search the text of pages”/,
    );
    expect(await fakeBrowser.storage.local.get(['searchPageText', 'motion'])).toEqual({
      motion: 'off',
    });
  });

  it('answered as granted, but all pages not held: it stays off and is named', async () => {
    // As Firefox was seen to do: the prompt left all pages out, the answer was "granted".
    given = [];
    request.mockImplementation(() => Promise.resolve(true));
    render(SettingsIn);
    await choose({ searchPageText: true, motion: 'off' });
    await fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
    await screen.findByText(
      /Taken over\. Left out, as the browser did not give the access it needs: “Also search the text of pages”/,
    );
    expect(await fakeBrowser.storage.local.get(['searchPageText', 'motion'])).toEqual({
      motion: 'off',
    });
  });

  it('with an access, answered as granted, all pages not held: set up, the search left out', async () => {
    // Only the addresses are given, though the answer is "granted" for all.
    request.mockImplementation((access: { origins?: string[] }) => {
      given.push(...(access.origins ?? []).filter((origin) => origin !== '<all_urls>'));
      return Promise.resolve(true);
    });
    render(SettingsIn);
    await unlockCode(davAndServer, { searchPageText: true, motion: 'off' });
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included.*Left out/);
    expect(await serverSetting.getValue()).toEqual({ server: davAndServer.server });
    expect(await fakeBrowser.storage.local.get(['searchPageText', 'motion'])).toEqual({
      motion: 'off',
    });
  });

  it('refused alone: nothing is written, and it does not claim the settings are the same', async () => {
    request.mockImplementation(() => Promise.resolve(false));
    render(SettingsIn);
    await choose({ searchPageText: true });
    await fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
    await screen.findByText(/^Left out/);
    expect(screen.queryByText(/same as here/)).toBeNull();
    expect(await fakeBrowser.storage.local.get('searchPageText')).toEqual({});
  });

  it('refused, but held from before: it is switched on', async () => {
    request.mockImplementation(() => Promise.resolve(false));
    held = (access) => Boolean(access.origins?.includes('<all_urls>'));
    render(SettingsIn);
    await choose({ searchPageText: true });
    await fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
    await screen.findByText('Taken over.');
    expect(await fakeBrowser.storage.local.get('searchPageText')).toEqual({
      searchPageText: true,
    });
  });

  it('with an access: one prompt for the addresses and all pages', async () => {
    render(SettingsIn);
    await unlockCode(davAndServer, { searchPageText: true });
    await screen.findByText(/the browser asks for the access needed by/);
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included/);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![0]).toEqual({
      origins: ['https://dav.example/*', 'https://tabbat.example/*', '<all_urls>'],
      permissions: ['scripting'],
    });
    expect(await fakeBrowser.storage.local.get('searchPageText')).toEqual({
      searchPageText: true,
    });
  });

  it('with an access, refused: nothing is set up; again, only the addresses are asked', async () => {
    request.mockImplementation(() => Promise.resolve(false));
    render(SettingsIn);
    await unlockCode(davAndServer, { searchPageText: true, motion: 'off' });
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Nothing taken over: the browser did not give the access/);
    expect(await serverSetting.getValue()).toEqual({});
    expect(await fakeBrowser.storage.local.get(['searchPageText', 'motion'])).toEqual({});
    // The notice before is gone: the next click does not ask for it.
    expect(screen.queryByText(/the browser asks for the access needed by/)).toBeNull();

    request.mockImplementation((access: { origins?: string[] }) => {
      given.push(...(access.origins ?? []));
      return Promise.resolve(true);
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included.*Left out/);
    expect(request.mock.calls[1]![0]).toEqual({
      origins: ['https://dav.example/*', 'https://tabbat.example/*'],
    });
    expect(await serverSetting.getValue()).toEqual({ server: davAndServer.server });
    expect(await fakeBrowser.storage.local.get(['searchPageText', 'motion'])).toEqual({
      motion: 'off',
    });
  });

  it('with an access, refused, the addresses held from before: set up, the search left out', async () => {
    request.mockImplementation(() => Promise.resolve(false));
    held = (access) => !access.origins?.includes('<all_urls>');
    render(SettingsIn);
    await unlockCode(davAndServer, { searchPageText: true, motion: 'off' });
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included.*Left out/);
    expect(await serverSetting.getValue()).toEqual({ server: davAndServer.server });
    expect(await fakeBrowser.storage.local.get(['searchPageText', 'motion'])).toEqual({
      motion: 'off',
    });
  });

  it('on here already, its access not held: asked for in the same click as the addresses', async () => {
    await fakeBrowser.storage.local.set({ searchPageText: true });
    render(SettingsIn);
    await unlockCode(davAndServer, { searchPageText: true });
    await screen.findByText(
      /When taking over, the browser asks for the access needed by “Also search the text of pages”/,
    );
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText(/Taken over, storage locations included/);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![0]).toEqual({
      origins: ['https://dav.example/*', 'https://tabbat.example/*', '<all_urls>'],
      permissions: ['scripting'],
    });
    expect(await fakeBrowser.storage.local.get('searchPageText')).toEqual({
      searchPageText: true,
    });
  });

  it('on here already, its access not held, refused: it stays on', async () => {
    request.mockImplementation(() => Promise.resolve(false));
    await fakeBrowser.storage.local.set({ searchPageText: true });
    render(SettingsIn);
    await choose({ searchPageText: true, motion: 'off' });
    await screen.findByText(/the browser asks for the access needed by/);
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findByText('Taken over.');
    expect(request.mock.calls[0]![0]).toEqual(pageAccess);
    expect(await fakeBrowser.storage.local.get(['searchPageText', 'motion'])).toEqual({
      searchPageText: true,
      motion: 'off',
    });
  });

  it('on here already with its access: nothing asked, nothing said about it', async () => {
    held = (access) => Boolean(access.origins?.includes('<all_urls>'));
    await fakeBrowser.storage.local.set({ searchPageText: true });
    render(SettingsIn);
    await choose({ searchPageText: true });
    await screen.findByText('The settings are the same as here.');
    expect(screen.queryByText(/the browser asks for the access needed by/)).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await screen.findAllByText('The settings are the same as here.');
    expect(request).not.toHaveBeenCalled();
  });
});
