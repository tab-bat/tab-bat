import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { MemoryStore } from '../lists/event-log';
import { generateKey, openText, sealText } from '../sync/format';
import {
  applyIncomingSettings,
  keepOwnSettings,
  retireBrowserSync,
  settingsSyncConfig,
  settingsTimes,
  startSettingsSync,
  syncSettingsFile,
  takeWaitingSettings,
  withIncomingTimes,
} from './settings-sync';
import { countWrites, writes } from './test-background';
import { settingsRefused, settingsWaiting } from '../settings';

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
    await settingsSyncConfig.setValue({ own: false, groups: ['appearance'] });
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
    await settingsSyncConfig.setValue({ own: true, groups: ['appearance'] });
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
    await settingsSyncConfig.setValue({ own: true, groups: ['appearance'] });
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

  it('a newer setting that drops a question or deletes is not taken in unasked', async () => {
    await settingsSyncConfig.setValue({
      own: true,
      groups: ['private', 'clicking', 'newTabs', 'backups'],
    });
    await fakeBrowser.storage.local.set({ privateClose: 'ask', backupsKept: 20 });
    await settingsTimes.setValue({ privateClose: 100, backupsKept: 100 });
    const store = new MemoryStore();
    // Whoever holds the storage key can write this, with a time that wins.
    const theirs = {
      privateClose: { v: 'discard', t: NOW },
      privateMoveNoAsk: { v: true, t: NOW },
      openWarningTabs: { v: 0, t: NOW },
      backupsKept: { v: 1, t: NOW },
      newTabBelow: { v: true, t: NOW },
    };
    store.files.set(PATH, await sealText(undefined, JSON.stringify(theirs), 'settings'));
    await syncSettingsFile(store, PATH, undefined);
    const here = await fakeBrowser.storage.local.get([
      'privateClose',
      'privateMoveNoAsk',
      'openWarningTabs',
      'backupsKept',
      'newTabBelow',
    ]);
    // The harmless one came; the others stay as set (or at their default) on this device.
    expect(here).toEqual({ privateClose: 'ask', backupsKept: 20, newTabBelow: true });
    expect(await settingsTimes.getValue()).toEqual({
      privateClose: 100,
      backupsKept: 100,
      newTabBelow: NOW,
    });
    // The file is not written over with the older values from here: other devices keep theirs.
    expect(await fileIn(store)).toMatchObject(theirs);
    // Back to asking: taken like every other setting.
    await fakeBrowser.storage.local.set({ privateClose: 'discard' });
    const asking = { ...theirs, privateClose: { v: 'ask', t: NOW + 1 } };
    store.files.set(PATH, await sealText(undefined, JSON.stringify(asking), 'settings'));
    await syncSettingsFile(store, PATH, undefined);
    expect((await fakeBrowser.storage.local.get('privateClose')).privateClose).toBe('ask');
  });

  it('writes newer settings from here back, keeping the others in the file', async () => {
    await settingsSyncConfig.setValue({ own: true, groups: ['appearance'] });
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
    await settingsSyncConfig.setValue({ own: true, groups: ['appearance'] });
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
    await settingsSyncConfig.setValue({ own: true, groups: ['appearance'] });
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
    await settingsSyncConfig.setValue({ own: true, groups: ['appearance'] });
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

describe('the times of changes here', () => {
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

  it('a change here gets the time of now; nothing goes into the browser’s sync', async () => {
    await settingsSyncConfig.setValue({ own: true, groups: ['appearance'] });
    startSettingsSync(log);
    await settle();
    await fakeBrowser.storage.local.set({ motion: 'off' });
    await settle(5000);
    expect(await settingsTimes.getValue()).toEqual({ motion: NOW });
    expect(await fakeBrowser.storage.sync.get()).toEqual({});
  });

  it('a setting that does not travel gets no time', async () => {
    startSettingsSync(log);
    await settle();
    await fakeBrowser.storage.local.set({ dockWidths: { '1920x1040': 400 } });
    await settle(5000);
    expect(await settingsTimes.getValue()).toEqual({});
  });

  // Was a bug, fixed in 0.48.19: every change event read the times, added its own and wrote
  // the whole object back; of changes that followed each other closely only the last kept
  // its time, and the next round took the file's older values back for the others.
  it('changes that follow each other at once each keep their time', async () => {
    startSettingsSync(log);
    await settle();
    void fakeBrowser.storage.local.set({ motion: 'off' });
    void fakeBrowser.storage.local.set({ theme: 'dark' });
    void fakeBrowser.storage.local.set({ backupInterval: 15 });
    await settle(5000);
    expect(await settingsTimes.getValue()).toEqual({
      motion: NOW,
      theme: NOW,
      backupInterval: NOW,
    });
  });

  it('a change here while settings from elsewhere are taken in: both times are kept', async () => {
    startSettingsSync(log);
    await settle();
    const taking = applyIncomingSettings({ motion: { v: 'short', t: 200 } });
    void fakeBrowser.storage.local.set({ theme: 'dark' });
    void fakeBrowser.storage.local.set({ backupInterval: 15 });
    await taking;
    await settle(5000);
    expect(await settingsTimes.getValue()).toEqual({
      motion: 200,
      theme: NOW,
      backupInterval: NOW,
    });
    expect(await fakeBrowser.storage.local.get(['motion', 'theme'])).toEqual({
      motion: 'short',
      theme: 'dark',
    });
  });

  it('a setting changed here while the round compared is not written over', async () => {
    await settingsTimes.setValue({ motion: 100 });
    await fakeBrowser.storage.local.set({ motion: 'off' });
    startSettingsSync(log);
    await settle();
    // The round compared with the time 100 and decided to take the file's value of 200;
    // the user's change of now is stamped, but the write of its time still waits.
    await fakeBrowser.storage.local.set({ motion: 'normal' });
    await applyIncomingSettings({ motion: { v: 'short', t: 200 } });
    await settle(5000);
    expect((await fakeBrowser.storage.local.get('motion')).motion).toBe('normal');
    expect(await settingsTimes.getValue()).toEqual({ motion: NOW });
  });

  it('a value taken in from elsewhere keeps the time it came with', async () => {
    startSettingsSync(log);
    await settle();
    await applyIncomingSettings({ motion: { v: 'short', t: 200 } });
    await settle(5000);
    expect(await settingsTimes.getValue()).toEqual({ motion: 200 });
  });
});

describe("retiring the browser's sync", () => {
  const log = vi.fn<(kind: string, data?: Record<string, unknown>) => void>();

  beforeEach(() => {
    log.mockReset();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('never switched on here: the browser’s sync is not read or touched', async () => {
    await fakeBrowser.storage.sync.set({ 'tb:motion': { v: 'short', t: 200 } });
    const get = vi.spyOn(fakeBrowser.storage.sync, 'get');
    await retireBrowserSync(log);
    expect(get).not.toHaveBeenCalled();
    expect((await fakeBrowser.storage.local.get('motion')).motion).toBeUndefined();
    expect(await fakeBrowser.storage.sync.get()).toEqual({ 'tb:motion': { v: 'short', t: 200 } });
  });

  it('a setting only in the browser’s sync is taken over once, then Tab-Bat’s entries go', async () => {
    await settingsSyncConfig.setValue({ enabled: true, own: true, groups: ['appearance'] });
    await fakeBrowser.storage.sync.set({
      'tb:motion': { v: 'short', t: 200 },
      // A group not chosen here: not taken, but Tab-Bat's, so removed as well.
      'tb:backupInterval': { v: 60, t: 200 },
      other: 1,
    });
    await retireBrowserSync(log);
    expect((await fakeBrowser.storage.local.get('motion')).motion).toBe('short');
    expect(await settingsTimes.getValue()).toEqual({ motion: 200 });
    expect((await fakeBrowser.storage.local.get('backupInterval')).backupInterval).toBeUndefined();
    expect(log).toHaveBeenCalledWith('settings-sync-in', { keys: ['motion'] });
    // Only what is not Tab-Bat's stays there.
    expect(await fakeBrowser.storage.sync.get()).toEqual({ other: 1 });
    // The switch is gone, the rest of the choice stays; a second start reads nothing.
    expect(await settingsSyncConfig.getValue()).toEqual({ own: true, groups: ['appearance'] });
    const get = vi.spyOn(fakeBrowser.storage.sync, 'get');
    await retireBrowserSync(log);
    expect(get).not.toHaveBeenCalled();
  });

  it('a setting changed here later than in the browser’s sync stays as it is here', async () => {
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 300, theme: 100 });
    await fakeBrowser.storage.local.set({ motion: 'off', theme: 'dark' });
    await fakeBrowser.storage.sync.set({
      'tb:motion': { v: 'short', t: 200 },
      'tb:theme': { v: 'light', t: 200 },
    });
    await retireBrowserSync(log);
    expect(await fakeBrowser.storage.local.get(['motion', 'theme'])).toEqual({
      motion: 'off',
      theme: 'light',
    });
    expect(await fakeBrowser.storage.sync.get()).toEqual({});
  });

  it('a value that does not fit is not taken over', async () => {
    await settingsSyncConfig.setValue({ enabled: true, groups: ['backups'] });
    await fakeBrowser.storage.sync.set({ 'tb:backupInterval': { v: 'x', t: 200 } });
    await retireBrowserSync(log);
    expect((await fakeBrowser.storage.local.get('backupInterval')).backupInterval).toBeUndefined();
  });

  it('reading the browser’s sync fails: nothing removed, the next start tries again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    await fakeBrowser.storage.sync.set({ 'tb:motion': { v: 'short', t: 200 } });
    const get = vi
      .spyOn(fakeBrowser.storage.sync, 'get')
      .mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
    startSettingsSync(log);
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toHaveBeenCalledWith('settings-sync-error', { message: 'Error' });
    expect(await fakeBrowser.storage.sync.get()).toEqual({ 'tb:motion': { v: 'short', t: 200 } });
    expect((await settingsSyncConfig.getValue()).enabled).toBe(true);
    get.mockRestore();
    await retireBrowserSync(log);
    expect((await fakeBrowser.storage.local.get('motion')).motion).toBe('short');
    expect(await fakeBrowser.storage.sync.get()).toEqual({});
  });

  it('a browser without the sync area: only the switch goes', async () => {
    await settingsSyncConfig.setValue({ enabled: true, groups: ['appearance'] });
    const area = fakeBrowser.storage.sync;
    Object.defineProperty(fakeBrowser.storage, 'sync', { value: undefined, configurable: true });
    try {
      await retireBrowserSync(log);
    } finally {
      Object.defineProperty(fakeBrowser.storage, 'sync', { value: area, configurable: true });
    }
    expect(await settingsSyncConfig.getValue()).toEqual({ groups: ['appearance'] });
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

  it('a time stored meanwhile that is later stays; nothing newer gives the same object', () => {
    const now = { motion: 300, theme: 100 };
    const taken = [
      ['motion', { v: 'short', t: 200 }],
      ['theme', { v: 'dark', t: 200 }],
      ['backupInterval', { v: 15, t: 50 }],
    ] as const;
    expect(withIncomingTimes(now, taken)).toEqual({ motion: 300, theme: 200, backupInterval: 50 });
    expect(withIncomingTimes(now, [['motion', { v: 'short', t: 300 }]])).toBe(now);
    // A name from outside is not looked up in the prototype.
    expect(withIncomingTimes({}, [['constructor', { v: 1, t: 5 }]])).toEqual({ constructor: 5 });
  });
});

describe('taking settings in, interrupted at every write', () => {
  afterEach(() => {
    writes.counting = false;
    writes.failAt = 0;
    writes.stopAfter = 0;
  });

  /** Newer settings from elsewhere, to take in over this device's older ones. */
  const INCOMING = { motion: { v: 'short', t: 200 }, theme: { v: 'dark', t: 300 } };
  async function older() {
    fakeBrowser.reset();
    emptyTimesFallback();
    countWrites();
    await settingsTimes.setValue({ motion: 100, theme: 100 });
    await fakeBrowser.storage.local.set({ motion: 'off', theme: 'light' });
  }

  /**
   * Was a bug, fixed in 0.48.19: the time was stored before the value. A stop in between
   * left the old value with the time of the newer one from elsewhere, and the next round
   * sent the old value out with that time.
   */
  async function neverAnOldValueWithTheNewTime(at: string) {
    const stored = await fakeBrowser.storage.local.get(['motion', 'theme']);
    const times = await settingsTimes.getValue();
    for (const [key, entry] of Object.entries(INCOMING)) {
      if (times[key] === entry.t) expect(stored[key], `${key}, ${at}`).toBe(entry.v);
      else expect(times[key], `${key}, ${at}`).toBe(100);
    }
  }

  it('a failed write or a stop never leaves an old value with the newer time', async () => {
    await older();
    writes.count = 0;
    writes.counting = true;
    await applyIncomingSettings(INCOMING);
    writes.counting = false;
    const n = writes.count;
    expect(n).toBe(2);
    expect(await settingsTimes.getValue()).toEqual({ motion: 200, theme: 300 });
    for (const mode of ['fail', 'stop'] as const) {
      for (let k = 1; k <= n; k++) {
        await older();
        writes.count = 0;
        writes.failAt = mode === 'fail' ? k : 0;
        writes.stopAfter = mode === 'stop' ? k : 0;
        writes.counting = true;
        // ignore: the interrupted run may throw; what it left stored is checked below.
        await applyIncomingSettings(INCOMING).catch(() => undefined);
        writes.counting = false;
        writes.failAt = 0;
        writes.stopAfter = 0;
        await neverAnOldValueWithTheNewTime(`${mode} at write ${k}`);
        // The next round takes them in again and ends where the clean run ends.
        await applyIncomingSettings(INCOMING);
        expect(await fakeBrowser.storage.local.get(['motion', 'theme'])).toEqual({
          motion: 'short',
          theme: 'dark',
        });
        expect(await settingsTimes.getValue()).toEqual({ motion: 200, theme: 300 });
      }
    }
  });
});

describe('settings from another device that wait for the user', () => {
  const seal = (value: unknown) => sealText(undefined, JSON.stringify(value), 'settings');

  /** This device asks before discarding a private window; another one switched it off. */
  async function heldBack(t = NOW, d: string | undefined = 'Laptop') {
    await settingsSyncConfig.setValue({ own: true, groups: ['private', 'backups'] });
    await fakeBrowser.storage.local.set({ privateClose: 'ask' });
    await settingsTimes.setValue({ privateClose: 100 });
    const store = new MemoryStore();
    store.files.set(
      PATH,
      await seal({
        privateClose: { v: 'discard', t, ...(d ? { d } : {}) },
        backupsKept: { v: 40, t },
      }),
    );
    await syncSettingsFile(store, PATH, undefined, 'Desktop');
    return store;
  }

  it('a change that drops a question waits with its time and device; a harmless one is taken', async () => {
    await heldBack();
    expect(await settingsWaiting.getValue()).toEqual({
      privateClose: { v: 'discard', t: NOW, from: 'Laptop' },
    });
    expect(await fakeBrowser.storage.local.get(['privateClose', 'backupsKept'])).toEqual({
      privateClose: 'ask',
      backupsKept: 40,
    });
  });

  it('taking it over applies it with its time, and it no longer waits', async () => {
    const store = await heldBack();
    expect(await takeWaitingSettings([{ key: 'privateClose', t: NOW }])).toBe(1);
    expect((await fakeBrowser.storage.local.get('privateClose')).privateClose).toBe('discard');
    expect((await settingsTimes.getValue()).privateClose).toBe(NOW);
    expect(await settingsWaiting.getValue()).toEqual({});
    // The next round finds nothing to do or to write back.
    const before = store.files.get(PATH);
    await syncSettingsFile(store, PATH, undefined, 'Desktop');
    expect(store.files.get(PATH)).toBe(before);
    expect(await settingsWaiting.getValue()).toEqual({});
  });

  it('a setting changed here after the change came in is not taken over, and that is told', async () => {
    await heldBack();
    await settingsTimes.setValue({ ...(await settingsTimes.getValue()), privateClose: NOW + 1 });
    expect(await takeWaitingSettings([{ key: 'privateClose', t: NOW }])).toBe(0);
    expect((await fakeBrowser.storage.local.get('privateClose')).privateClose).toBe('ask');
  });

  it('a pick of a value that was replaced meanwhile takes and refuses nothing', async () => {
    await heldBack();
    expect(await takeWaitingSettings([{ key: 'privateClose', t: NOW - 1 }])).toBe(0);
    expect(await keepOwnSettings([{ key: 'privateClose', t: NOW - 1 }])).toBe(0);
    expect((await fakeBrowser.storage.local.get('privateClose')).privateClose).toBe('ask');
    expect(Object.keys(await settingsWaiting.getValue())).toEqual(['privateClose']);
    expect(await settingsRefused.getValue()).toEqual({});
  });

  it('keeping mine: this value stays, the same change is not offered again, a newer one is', async () => {
    const store = await heldBack();
    expect(await keepOwnSettings([{ key: 'privateClose', t: NOW }])).toBe(1);
    expect(await settingsWaiting.getValue()).toEqual({});
    expect(await settingsRefused.getValue()).toEqual({ privateClose: NOW });
    await syncSettingsFile(store, PATH, undefined, 'Desktop');
    expect(await settingsWaiting.getValue()).toEqual({});
    expect((await fakeBrowser.storage.local.get('privateClose')).privateClose).toBe('ask');
    // The other devices keep theirs: nothing from here is written over it.
    expect((await fileIn(store))?.privateClose).toEqual({ v: 'discard', t: NOW, d: 'Laptop' });
    // Changed there again later: offered again.
    store.files.set(PATH, await seal({ privateClose: { v: 'discard', t: NOW + 5 } }));
    await syncSettingsFile(store, PATH, undefined, 'Desktop');
    expect(await settingsWaiting.getValue()).toEqual({
      privateClose: { v: 'discard', t: NOW + 5 },
    });
  });

  it('a newer change replaces the one waiting', async () => {
    const store = await heldBack(NOW - 10);
    store.files.set(PATH, await seal({ privateClose: { v: 'discard', t: NOW, d: 'Phone' } }));
    await syncSettingsFile(store, PATH, undefined, 'Desktop');
    expect(await settingsWaiting.getValue()).toEqual({
      privateClose: { v: 'discard', t: NOW, from: 'Phone' },
    });
  });

  it('changed here since: it no longer waits', async () => {
    const store = await heldBack(NOW - 10);
    // The user sets it here by hand (the change listener stamps it).
    await fakeBrowser.storage.local.set({ privateClose: 'keep' });
    await settingsTimes.setValue({ privateClose: NOW });
    await syncSettingsFile(store, PATH, undefined, 'Desktop');
    expect(await settingsWaiting.getValue()).toEqual({});
  });

  it('what this device changed goes out with its name; a name from elsewhere is cut', async () => {
    await settingsSyncConfig.setValue({ own: true, groups: ['appearance'] });
    await settingsTimes.setValue({ motion: 300 });
    await fakeBrowser.storage.local.set({ motion: 'off', privateClose: 'ask' });
    const store = new MemoryStore();
    store.files.set(PATH, await seal({}));
    await syncSettingsFile(store, PATH, undefined, 'Desktop');
    expect(await fileIn(store)).toEqual({ motion: { v: 'off', t: 300, d: 'Desktop' } });
    await settingsSyncConfig.setValue({ own: true, groups: ['private'] });
    store.files.set(
      PATH,
      await seal({ privateClose: { v: 'discard', t: NOW, d: 'x'.repeat(1000) } }),
    );
    await syncSettingsFile(store, PATH, undefined, 'Desktop');
    expect((await settingsWaiting.getValue()).privateClose).toEqual({
      v: 'discard',
      t: NOW,
      from: 'x'.repeat(200),
    });
  });

  it('a change made here prunes what waits for that setting', async () => {
    await heldBack(NOW - 10);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      vi.setSystemTime(NOW);
      startSettingsSync(() => undefined);
      await vi.advanceTimersByTimeAsync(0);
      await fakeBrowser.storage.local.set({ privateClose: 'keep' });
      await vi.advanceTimersByTimeAsync(100);
      expect(await settingsWaiting.getValue()).toEqual({});
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('taking over or keeping, interrupted at every write', () => {
  afterEach(() => {
    writes.counting = false;
    writes.failAt = 0;
    writes.stopAfter = 0;
  });

  const PICK = [{ key: 'privateClose', t: 200 }];
  async function waiting() {
    fakeBrowser.reset();
    emptyTimesFallback();
    countWrites();
    await settingsTimes.setValue({ privateClose: 100 });
    await fakeBrowser.storage.local.set({ privateClose: 'ask' });
    await settingsWaiting.setValue({ privateClose: { v: 'discard', t: 200 } });
  }

  /** Runs `step` once clean, then failing or stopping at each of its writes, then `check`. */
  async function interrupted(step: () => Promise<void>, check: (at: string) => Promise<void>) {
    await waiting();
    writes.count = 0;
    writes.counting = true;
    await step();
    writes.counting = false;
    const n = writes.count;
    expect(n).toBeGreaterThan(1);
    for (const mode of ['fail', 'stop'] as const) {
      for (let k = 1; k <= n; k++) {
        await waiting();
        writes.count = 0;
        writes.failAt = mode === 'fail' ? k : 0;
        writes.stopAfter = mode === 'stop' ? k : 0;
        writes.counting = true;
        // ignore: the interrupted run may throw; what it left stored is checked below.
        await step().catch(() => undefined);
        writes.counting = false;
        writes.failAt = 0;
        writes.stopAfter = 0;
        await check(`${mode} at write ${k}`);
      }
    }
  }

  it('taking over: it waits until the value is in, never gone without it', async () => {
    await interrupted(
      async () => {
        await takeWaitingSettings(PICK);
      },
      async (at) => {
        const value = (await fakeBrowser.storage.local.get('privateClose')).privateClose;
        const still = (await settingsWaiting.getValue()).privateClose;
        if (value !== 'discard') expect(still, at).toBeDefined();
        // Again: it ends as the clean run ends.
        await takeWaitingSettings(PICK);
        expect((await fakeBrowser.storage.local.get('privateClose')).privateClose, at).toBe(
          'discard',
        );
        expect(await settingsWaiting.getValue(), at).toEqual({});
      },
    );
  });

  it('keeping mine: it waits until the refusal is stored, never gone without it', async () => {
    await interrupted(
      async () => {
        await keepOwnSettings(PICK);
      },
      async (at) => {
        const refused = await settingsRefused.getValue();
        const still = (await settingsWaiting.getValue()).privateClose;
        if (!Object.hasOwn(refused, 'privateClose')) expect(still, at).toBeDefined();
        await keepOwnSettings(PICK);
        expect(await settingsRefused.getValue(), at).toEqual({ privateClose: 200 });
        expect(await settingsWaiting.getValue(), at).toEqual({});
        expect((await fakeBrowser.storage.local.get('privateClose')).privateClose, at).toBe('ask');
      },
    );
  });
});

describe('a device whose clock is ahead', () => {
  const DAY = 24 * 60 * 60 * 1000;
  /** Two devices on one file, each with its own settings and a clock `ahead` of the real time. */
  function devices(ahead: number) {
    let real = NOW;
    const store = new MemoryStore();
    vi.useFakeTimers({ toFake: ['Date'] });
    const device = (name: string, offset: number) => {
      let local: Record<string, unknown> = {
        settingsSync: { own: true, groups: ['appearance'] },
        motion: 'short',
        settingsTimes: { motion: 1 },
      };
      const self = {
        offset,
        async as(step: () => Promise<unknown>) {
          vi.setSystemTime(real + self.offset);
          await fakeBrowser.storage.local.clear();
          await fakeBrowser.storage.local.set(local);
          await step();
          local = await fakeBrowser.storage.local.get();
          real += 1000;
        },
        round: () => self.as(() => syncSettingsFile(store, PATH, undefined, name)),
        change: (motion: string) =>
          self.as(async () => {
            await fakeBrowser.storage.local.set({ motion });
            await settingsTimes.setValue({ motion: Date.now() });
          }),
        motion: () => local.motion,
      };
      return self;
    };
    return { a: device('a', ahead), b: device('b', 0), store, now: () => real };
  }

  afterEach(() => vi.useRealTimers());

  for (const [how, ahead] of [
    ['a day', DAY],
    ['ten minutes', 600_000],
  ] as const) {
    it(`${how}: its change comes in once, and a later change here holds on both`, async () => {
      const { a, b, store, now } = devices(ahead);
      await a.change('off');
      await a.round();
      await b.round();
      expect(b.motion()).toBe('off');
      const corrected = (await fileIn(store))!.motion!;
      expect(corrected.t).toBeLessThanOrEqual(now());
      // Still a change of the device that made it.
      expect(corrected).toMatchObject({ v: 'off', d: 'a' });
      await a.round();
      expect((await fileIn(store))!.motion).toEqual(corrected);
      await b.change('short');
      for (let i = 0; i < 3; i++) {
        await b.round();
        await a.round();
      }
      expect([a.motion(), b.motion()]).toEqual(['short', 'short']);
      expect((await fileIn(store))!.motion).toMatchObject({ v: 'short', d: 'b' });
    });
  }

  it('the same value here already: its time is set right, and a later change here holds', async () => {
    const { a, b, store, now } = devices(DAY);
    await a.change('short');
    await b.change('short');
    await a.round();
    await b.round();
    expect((await fileIn(store))!.motion!.t).toBeLessThanOrEqual(now());
    await b.change('off');
    await b.round();
    await b.round();
    expect(b.motion()).toBe('off');
  });

  it('its clock set right again: its old change does not win over later ones', async () => {
    const { a, b } = devices(DAY);
    await a.change('off');
    a.offset = 0;
    // Its change goes out as one of now, once.
    await a.round();
    await b.round();
    expect(b.motion()).toBe('off');
    await b.change('short');
    await b.round();
    await a.round();
    await b.round();
    expect([a.motion(), b.motion()]).toEqual(['short', 'short']);
  });

  it('changed and changed back here, not sent in between: the later change wins on both', async () => {
    const { a, b } = devices(0);
    await a.round();
    await b.round();
    await a.change('off');
    await b.change('off');
    await a.change('short');
    for (let i = 0; i < 2; i++) {
      await a.round();
      await b.round();
    }
    expect([a.motion(), b.motion()]).toEqual(['short', 'short']);
  });

  it('changed back, sent to one storage location only: it wins in the other one too', async () => {
    const { a, b, store } = devices(0);
    const other = new MemoryStore();
    const there = (device: typeof a, name: string) =>
      device.as(() => syncSettingsFile(other, PATH, undefined, name, 'other'));
    await a.round();
    await there(a, 'a');
    await a.change('off');
    await b.change('off');
    await a.change('short');
    // The first location has it; the other one still holds the same value from before.
    await a.round();
    expect((await fileIn(store))!.motion).toMatchObject({ v: 'short', d: 'a' });
    await there(a, 'a');
    await there(b, 'b');
    await there(a, 'a');
    expect([a.motion(), b.motion()]).toEqual(['short', 'short']);
  });

  it('a write that failed does not count as sent', async () => {
    const { a, b, store } = devices(0);
    await a.round();
    await a.change('off');
    await b.change('off');
    await a.change('short');
    vi.spyOn(store, 'put').mockRejectedValueOnce(new Error('503'));
    await a.as(() => expect(syncSettingsFile(store, PATH, undefined, 'a')).rejects.toThrow('503'));
    await a.round();
    await b.round();
    await a.round();
    expect([a.motion(), b.motion()]).toEqual(['short', 'short']);
  });

  it('what another device writes while the time is set right stays', async () => {
    const { a, b, store } = devices(DAY);
    await a.change('off');
    await a.round();
    // Between the first look at the file and the write.
    const get = store.get.bind(store);
    let reads = 0;
    vi.spyOn(store, 'get').mockImplementation(async (path) => {
      if (++reads === 2) {
        const later = { motion: { v: 'short', t: Date.now() + 5, d: 'c' } };
        store.files.set(PATH, await sealText(undefined, JSON.stringify(later), 'settings'));
      }
      return get(path);
    });
    await b.round();
    expect(reads).toBe(2);
    expect((await fileIn(store))!.motion).toMatchObject({ v: 'short', d: 'c' });
  });
});
