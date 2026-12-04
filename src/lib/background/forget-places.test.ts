import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  listsSetting,
  serverSetting,
  syncSetting,
  syncStatusSetting,
  type SyncSettings,
} from '../settings';
import { generateKey } from '../sync/format';
import {
  clearSyncFolder,
  clearSyncKey,
  loadKeyCheck,
  loadSyncFolder,
  loadSyncKey,
  saveKeyCheck,
  saveSyncFolder,
  saveSyncKey,
} from '../sync/keystore';
import type { ForgetPlace } from '../sync/forget';
import { forgetPlaces, forgetRequestOf, type ForgetDeps } from './forget-places';

const DAV = 'https://dav.example/remote.php/dav/files/anna/';
const SERVER = 'https://tabbat.example/';

const SET_UP: SyncSettings = {
  ...syncSetting.fallback,
  machineName: 'Laptop',
  target: 'webdav',
  connected: ['local', 'webdav'],
  webdav: true,
  local: true,
  url: DAV,
  user: 'anna',
  password: 'dav-secret',
  folder: 'Tabs',
};

let granted: string[];
let removed: string[];
let pageText: boolean;
const calls: string[] = [];
const engine = {
  forgetting: vi.fn((places: readonly ForgetPlace[]) => calls.push(`forgetting ${places}`)),
  forgotten: vi.fn((places: readonly ForgetPlace[]) => {
    calls.push(`forgotten ${places}`);
    return Promise.resolve();
  }),
};
const log = vi.fn();

function deps(firefox = false, change: Partial<ForgetDeps> = {}): ForgetDeps {
  return {
    engine,
    folderKept: async () => (await loadSyncFolder()) !== undefined,
    clearFolder: clearSyncFolder,
    clearKey: clearSyncKey,
    pageText: () => Promise.resolve(pageText),
    granted: () => Promise.resolve(granted),
    remove: (entry) => {
      removed.push(entry);
      return Promise.resolve(true);
    },
    fixed: [],
    firefox,
    log,
    ...change,
  };
}

/** A stand-in for the folder handle: the database keeps what it is given. */
const HANDLE = { name: 'Documents', kind: 'directory' } as unknown as FileSystemDirectoryHandle;

beforeEach(async () => {
  fakeBrowser.reset();
  granted = ['https://dav.example/*', 'https://tabbat.example/*'];
  removed = [];
  pageText = false;
  calls.length = 0;
  engine.forgetting.mockClear();
  engine.forgotten.mockClear();
  log.mockClear();
  await syncSetting.setValue(SET_UP);
  await serverSetting.setValue({
    server: { url: SERVER, token: 'server-test-token', enabled: true },
  });
  await syncStatusSetting.setValue({
    lastUpload: 1,
    errors: { webdav: 'HTTP 503' },
    error: 'HTTP 503',
    places: { webdav: { lastSync: 2 }, local: { lastSync: 3 }, server: { lastSync: 4 } },
  });
  await listsSetting.setValue([{ id: 'list-a' as never, name: 'Work' }]);
  await saveSyncFolder(HANDLE);
  const { key } = await generateKey();
  await saveSyncKey(key);
  await saveKeyCheck('{"check":1}');
});

describe('forgetting one storage location', () => {
  it('WebDAV: its settings, status and access go; the others, the key and the lists stay', async () => {
    await forgetPlaces({ places: ['webdav'] }, deps());
    const sync = await syncSetting.getValue();
    expect(sync).toMatchObject({ url: '', user: '', password: '', connected: ['local'] });
    expect(sync.target).toBe('local');
    expect('webdav' in sync).toBe(false);
    expect(sync.folder).toBe('Tabs');
    expect((await serverSetting.getValue()).server?.url).toBe(SERVER);
    const status = await syncStatusSetting.getValue();
    expect(status.places).toEqual({ local: { lastSync: 3 }, server: { lastSync: 4 } });
    expect(status.errors).toEqual({});
    expect(status.lastUpload).toBe(1);
    expect(removed).toEqual(['https://dav.example/*']);
    expect(await loadSyncKey()).toBeDefined();
    expect(await loadSyncFolder()).toBeDefined();
    expect(await listsSetting.getValue()).toEqual([{ id: 'list-a', name: 'Work' }]);
    // The engine is told before the settings go, and the records after.
    expect(calls).toEqual(['forgetting webdav', 'forgotten webdav']);
    expect(log).toHaveBeenCalledWith('sync-forgotten', { places: ['webdav'], key: false });
  });

  it('the local folder: its handle goes too; no address to give back', async () => {
    await forgetPlaces({ places: ['local'] }, deps());
    expect(await loadSyncFolder()).toBeUndefined();
    expect((await syncSetting.getValue()).connected).toEqual(['webdav']);
    expect(removed).toEqual([]);
  });

  it('the server: its address and token; its access, not the one of WebDAV', async () => {
    await forgetPlaces({ places: ['server'] }, deps());
    expect(await serverSetting.getValue()).toEqual({});
    expect((await syncSetting.getValue()).url).toBe(DAV);
    expect(removed).toEqual(['https://tabbat.example/*']);
    expect((await syncStatusSetting.getValue()).places?.server).toBeUndefined();
  });

  it('never the access to all pages while the page search is on', async () => {
    pageText = true;
    granted = ['https://dav.example/*', '<all_urls>', 'permission:scripting'];
    await forgetPlaces({ places: ['webdav', 'local', 'server'] }, deps());
    expect(removed).toEqual(['https://dav.example/*']);
  });

  it('Firefox: the data consent goes only with the last storage location that sends out', async () => {
    granted = [...granted, 'data_collection:browsingActivity'];
    await forgetPlaces({ places: ['webdav'] }, deps(true));
    expect(removed).toEqual(['https://dav.example/*']);
    await forgetPlaces({ places: ['server'] }, deps(true));
    expect(removed).toEqual([
      'https://dav.example/*',
      'https://tabbat.example/*',
      'data_collection:browsingActivity',
    ]);
  });

  it('access the browser does not give back: the rest is done all the same', async () => {
    await forgetPlaces(
      { places: ['webdav'] },
      deps(false, { remove: () => Promise.reject(new Error('required')) }),
    );
    expect((await syncSetting.getValue()).url).toBe('');
    expect(calls).toContain('forgotten webdav');
  });

  it('without the sync running yet: the settings go all the same', async () => {
    await forgetPlaces({ places: ['server'] }, deps(false, { engine: undefined }));
    expect(await serverSetting.getValue()).toEqual({});
  });
});

describe('forgetting all of them', () => {
  it('everything of them goes, the status as a whole; the key stays unless asked for', async () => {
    await forgetPlaces({ places: ['webdav', 'local', 'server'] }, deps());
    expect(await syncSetting.getValue()).toEqual({
      ...syncSetting.fallback,
      machineName: 'Laptop',
      connected: [],
    });
    expect(await serverSetting.getValue()).toEqual({});
    expect(await syncStatusSetting.getValue()).toEqual({});
    expect(await loadSyncFolder()).toBeUndefined();
    expect(removed).toEqual(['https://dav.example/*', 'https://tabbat.example/*']);
    expect(await loadSyncKey()).toBeDefined();
    expect(await loadKeyCheck()).toBe('{"check":1}');
    expect(await listsSetting.getValue()).toEqual([{ id: 'list-a', name: 'Work' }]);
  });

  it('with the key: it goes too, with its key check', async () => {
    await forgetPlaces({ places: ['webdav', 'local', 'server'], key: true }, deps());
    expect(await loadSyncKey()).toBeUndefined();
    expect(await loadKeyCheck()).toBeUndefined();
    expect(log).toHaveBeenCalledWith('sync-forgotten', {
      places: ['webdav', 'local', 'server'],
      key: true,
    });
  });

  it('the key only with the last one: asked with one left, nothing is forgotten', async () => {
    await expect(forgetPlaces({ places: ['webdav', 'server'], key: true }, deps())).rejects.toThrow(
      'places-left',
    );
    expect((await syncSetting.getValue()).url).toBe(DAV);
    expect(await loadSyncKey()).toBeDefined();
    expect(engine.forgetting).not.toHaveBeenCalled();
  });

  // Was a bug (#191): with the last storage location forgotten on its own, the key could no
  // longer be removed: the request without places was refused.
  it('none left: the key alone goes, nothing else is touched', async () => {
    await syncSetting.setValue({ ...syncSetting.fallback });
    await serverSetting.setValue({});
    await clearSyncFolder();
    await syncStatusSetting.setValue({ lastBackup: 1 });
    await forgetPlaces(forgetRequestOf({ places: [], key: true }), deps(false));
    expect(await loadSyncKey()).toBeUndefined();
    expect(await loadKeyCheck()).toBeUndefined();
    expect(engine.forgetting).not.toHaveBeenCalled();
    expect(await syncStatusSetting.getValue()).toEqual({ lastBackup: 1 });
    expect(log).toHaveBeenCalledWith('sync-forgotten', { places: [], key: true });
  });

  it('none named and one left: the key stays', async () => {
    await expect(forgetPlaces({ places: [], key: true }, deps())).rejects.toThrow('places-left');
    expect(await loadSyncKey()).toBeDefined();
  });

  it('a folder whose handle cannot be read counts as kept, so that it is forgotten too', async () => {
    await expect(
      forgetPlaces(
        { places: ['webdav', 'server'], key: true },
        deps(false, { folderKept: () => Promise.reject(new Error('broken')) }),
      ),
    ).rejects.toThrow('places-left');
  });
});

describe('the request from the settings page', () => {
  it('names each storage location once; anything else is left out', () => {
    expect(forgetRequestOf({ places: ['webdav', 'webdav', 'server'], key: true })).toEqual({
      places: ['webdav', 'server'],
      key: true,
    });
    expect(forgetRequestOf({ places: ['local', 'lists', 'constructor', 7], key: 'yes' })).toEqual({
      places: ['local'],
      key: false,
    });
  });

  it('none named: refused, unless the key alone is to go', () => {
    expect(forgetRequestOf({ places: [], key: true })).toEqual({ places: [], key: true });
    expect(() => forgetRequestOf({ places: [] })).toThrow('no-place');
    expect(() => forgetRequestOf({ places: 'webdav' })).toThrow('no-place');
    expect(() => forgetRequestOf({})).toThrow('no-place');
  });
});
