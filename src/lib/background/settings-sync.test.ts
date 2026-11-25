import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { MemoryStore } from '../lists/event-log';
import { generateKey, openText, sealText } from '../sync/format';
import {
  applyIncomingSettings,
  settingsSyncConfig,
  settingsTimes,
  startSettingsSync,
  syncSettingsFile,
} from './settings-sync';

const PATH = 'settings.json';
const NOW = 1_700_000_000_000;

/**
 * The times' fallback object is changed in place by the code under test (see the failing
 * test at the end): emptied here, so that no test sees the times of the one before.
 */
function emptyTimesFallback() {
  const fallback = settingsTimes.fallback;
  for (const key of Object.keys(fallback)) delete fallback[key];
}

beforeEach(() => {
  fakeBrowser.reset();
  emptyTimesFallback();
});

/** The settings file as it is in the store, opened. */
async function fileIn(store: MemoryStore, key?: CryptoKey) {
  const text = store.files.get(PATH);
  if (text === undefined) return undefined;
  return JSON.parse(await openText(key, text, { context: 'settings' })) as Record<
    string,
    { v: unknown; t: number }
  >;
}

describe("settings in Tab-Bat's own sync", () => {
  it('does nothing while it is not switched on', async () => {
    await settingsSyncConfig.setValue({ enabled: true, own: false, groups: ['appearance'] });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    const store = new MemoryStore();
    store.files.set(
      PATH,
      await sealText(undefined, JSON.stringify({ motion: { v: 'short', t: 5 } }), 'settings'),
    );
    await syncSettingsFile(store, PATH, undefined);
    expect((await fakeBrowser.storage.local.get('motion')).motion).toBe('off');
    expect(await fileIn(store)).toEqual({ motion: { v: 'short', t: 5 } });
  });

  it('no file yet: writes the settings of the chosen groups, sealed with the key', async () => {
    const { key } = await generateKey();
    await settingsSyncConfig.setValue({ enabled: false, own: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 100 });
    await fakeBrowser.storage.local.set({ motion: 'off', backupInterval: 15 });
    const store = new MemoryStore();
    await syncSettingsFile(store, PATH, key);
    // Only the group chosen; backups are not.
    expect(await fileIn(store, key)).toEqual({ motion: { v: 'off', t: 100 } });
    await expect(
      openText(undefined, store.files.get(PATH)!, { context: 'settings' }),
    ).rejects.toThrow();
  });

  it('takes newer settings in and leaves the file as it is when nothing here is newer', async () => {
    await settingsSyncConfig.setValue({ enabled: false, own: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 100 });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    const store = new MemoryStore();
    const text = await sealText(
      undefined,
      JSON.stringify({ motion: { v: 'short', t: 200 } }),
      'settings',
    );
    store.files.set(PATH, text);
    await syncSettingsFile(store, PATH, undefined);
    expect((await fakeBrowser.storage.local.get('motion')).motion).toBe('short');
    expect(await settingsTimes.getValue()).toEqual({ motion: 200 });
    expect(store.files.get(PATH)).toBe(text);
  });

  it('writes newer settings from here back, keeping the others in the file', async () => {
    await settingsSyncConfig.setValue({ enabled: false, own: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 300 });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    const store = new MemoryStore();
    const remote = {
      motion: { v: 'short', t: 200 },
      // A group this device does not take part in stays as it is.
      backupInterval: { v: 60, t: 50 },
    };
    store.files.set(PATH, await sealText(undefined, JSON.stringify(remote), 'settings'));
    await syncSettingsFile(store, PATH, undefined);
    expect((await fakeBrowser.storage.local.get('motion')).motion).toBe('off');
    expect(await fileIn(store)).toEqual({
      motion: { v: 'off', t: 300 },
      backupInterval: { v: 60, t: 50 },
    });
    expect((await fakeBrowser.storage.local.get('backupInterval')).backupInterval).toBeUndefined();
  });

  it('what another device writes to the file meanwhile stays', async () => {
    await settingsSyncConfig.setValue({ enabled: false, own: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 300, theme: 300 });
    await fakeBrowser.storage.local.set({ motion: 'off', theme: 'dark' });
    const store = new MemoryStore();
    const seal = (value: unknown) => sealText(undefined, JSON.stringify(value), 'settings');
    store.files.set(PATH, await seal({ motion: { v: 'short', t: 200 } }));
    // While this device takes the file in, another one writes a setting of its own, and a
    // later change of one this device is about to write.
    const meanwhile = await seal({
      motion: { v: 'short', t: 200 },
      backupInterval: { v: 60, t: 50 },
      theme: { v: 'light', t: 400 },
    });
    const get = store.get.bind(store);
    let reads = 0;
    vi.spyOn(store, 'get').mockImplementation(async (path) => {
      const text = await get(path);
      if (++reads === 1) store.files.set(PATH, meanwhile);
      return text;
    });
    await syncSettingsFile(store, PATH, undefined);
    expect(await fileIn(store)).toEqual({
      motion: { v: 'off', t: 300 },
      backupInterval: { v: 60, t: 50 },
      theme: { v: 'light', t: 400 },
    });
  });

  it('a file sealed with another key, or not an object, is left alone', async () => {
    await settingsSyncConfig.setValue({ enabled: false, own: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 300 });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    const { key: other } = await generateKey();
    const { key } = await generateKey();
    for (const text of [
      await sealText(other, JSON.stringify({ motion: { v: 'short', t: 900 } }), 'settings'),
      await sealText(key, JSON.stringify(['motion']), 'settings'),
      'not json',
    ]) {
      const store = new MemoryStore();
      store.files.set(PATH, text);
      await syncSettingsFile(store, PATH, key);
      expect(store.files.get(PATH)).toBe(text);
      expect((await fakeBrowser.storage.local.get('motion')).motion).toBe('off');
    }
  });

  it('a file sealed with this key in the form before 0.41 is not read, and written anew', async () => {
    await settingsSyncConfig.setValue({ enabled: false, own: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 300 });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    const { key } = await generateKey();
    const store = new MemoryStore();
    // Format 1: bound to nothing, so not taken in, however new it says it is.
    store.files.set(PATH, await sealText(key, JSON.stringify({ motion: { v: 'short', t: 900 } })));
    await syncSettingsFile(store, PATH, key);
    expect((await fakeBrowser.storage.local.get('motion')).motion).toBe('off');
    expect(JSON.parse(store.files.get(PATH)!).v).toBe(2);
    expect(await fileIn(store, key)).toEqual({ motion: { v: 'off', t: 300 } });
  });
});

describe("settings through the browser's sync", () => {
  const log = vi.fn<(kind: string, data?: Record<string, unknown>) => void>();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(NOW);
    log.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Lets the timers and the storage's promises run. */
  const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

  it('switched off: nothing goes into the sync', async () => {
    await fakeBrowser.storage.local.set({ motion: 'off' });
    startSettingsSync(log);
    await settle(5000);
    expect(await fakeBrowser.storage.sync.get()).toEqual({});
    expect(log).not.toHaveBeenCalled();
  });

  it('switched on: the chosen groups go up, under their own keys', async () => {
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 100 });
    await fakeBrowser.storage.local.set({ motion: 'off', backupInterval: 15 });
    startSettingsSync(log);
    await settle();
    expect(await fakeBrowser.storage.sync.get()).toEqual({ 'tb:motion': { v: 'off', t: 100 } });
    expect(log).toHaveBeenCalledWith('settings-sync-out', { keys: ['motion'] });
  });

  it('a newer setting in the sync comes in, and does not count as changed here', async () => {
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 100 });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    await fakeBrowser.storage.sync.set({ 'tb:motion': { v: 'short', t: 200 } });
    startSettingsSync(log);
    await settle();
    expect((await fakeBrowser.storage.local.get('motion')).motion).toBe('short');
    expect(log).toHaveBeenCalledWith('settings-sync-in', { keys: ['motion'] });
    await settle(5000);
    // Its time is the one from the sync, not now; nothing went back.
    expect(await settingsTimes.getValue()).toEqual({ motion: 200 });
    expect(await fakeBrowser.storage.sync.get()).toEqual({ 'tb:motion': { v: 'short', t: 200 } });
    expect(log).not.toHaveBeenCalledWith('settings-sync-out', expect.anything());
  });

  it('a change here gets the time of now and goes up after a short pause', async () => {
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    startSettingsSync(log);
    await settle();
    expect(await fakeBrowser.storage.sync.get()).toEqual({});
    await fakeBrowser.storage.local.set({ motion: 'off' });
    await settle(1000);
    expect(await settingsTimes.getValue()).toEqual({ motion: NOW });
    expect(await fakeBrowser.storage.sync.get()).toEqual({});
    await settle(1500);
    expect(await fakeBrowser.storage.sync.get()).toEqual({ 'tb:motion': { v: 'off', t: NOW } });
  });

  it('a setting that does not travel gets no time and starts nothing', async () => {
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    startSettingsSync(log);
    await settle();
    await fakeBrowser.storage.local.set({ dockWidths: { '1920x1040': 400 } });
    await settle(5000);
    expect(await settingsTimes.getValue()).toEqual({});
    expect(await fakeBrowser.storage.sync.get()).toEqual({});
  });

  it('a change in the sync from elsewhere is taken in right away; other keys there are not', async () => {
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    startSettingsSync(log);
    await settle();
    const get = vi.spyOn(fakeBrowser.storage.sync, 'get');
    await fakeBrowser.storage.sync.set({ other: 1 });
    await settle();
    expect(get).not.toHaveBeenCalled();
    await fakeBrowser.storage.sync.set({ 'tb:theme': { v: 'light', t: 50 } });
    await settle();
    expect(get).toHaveBeenCalledTimes(1);
    expect((await fakeBrowser.storage.local.get('theme')).theme).toBe('light');
  });

  it('switching it on starts a round', async () => {
    await settingsTimes.setValue({ motion: 100 });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    startSettingsSync(log);
    await settle();
    expect(await fakeBrowser.storage.sync.get()).toEqual({});
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    await settle();
    expect(await fakeBrowser.storage.sync.get()).toEqual({ 'tb:motion': { v: 'off', t: 100 } });
  });

  it('a failing sync is logged, and the next change tries again', async () => {
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 100 });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    const get = vi
      .spyOn(fakeBrowser.storage.sync, 'get')
      .mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
    startSettingsSync(log);
    await settle();
    expect(log).toHaveBeenCalledWith('settings-sync-error', {
      message: 'Error',
    });
    get.mockRestore();
    await fakeBrowser.storage.local.set({ motion: 'short' });
    await settle(2500);
    expect(await fakeBrowser.storage.sync.get()).toEqual({ 'tb:motion': { v: 'short', t: NOW } });
  });

  it('several changes close together make one round', async () => {
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    startSettingsSync(log);
    await settle();
    const set = vi.spyOn(fakeBrowser.storage.sync, 'set');
    await fakeBrowser.storage.local.set({ motion: 'off' });
    await settle(1000);
    await fakeBrowser.storage.local.set({ theme: 'light' });
    await settle(1000);
    await fakeBrowser.storage.local.set({ language: 'de' });
    await settle(2500);
    expect(set).toHaveBeenCalledTimes(1);
    expect(await fakeBrowser.storage.sync.get()).toEqual({
      'tb:motion': { v: 'off', t: NOW },
      'tb:theme': { v: 'light', t: NOW + 1000 },
      'tb:language': { v: 'de', t: NOW + 2000 },
    });
  });
});

describe('the times of the settings', () => {
  // Was a bug, fixed in 0.46.0: `applyIncomingSettings` and the change listener take `settingsTimes.getValue()` and
  // change it in place. With nothing stored, that is the item's fallback object, shared by
  // every read: once the stored times are gone, the old ones are still read back (here they
  // leaked from one test into the next until the fallback was emptied in `beforeEach`).
  it('times no longer stored are not read back', async () => {
    await applyIncomingSettings({ motion: { v: 'off', t: 5 } });
    expect(await settingsTimes.getValue()).toEqual({ motion: 5 });
    await fakeBrowser.storage.local.remove('settingsTimes');
    expect(await settingsTimes.getValue()).toEqual({});
  });
});
