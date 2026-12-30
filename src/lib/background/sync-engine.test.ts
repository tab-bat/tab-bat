import { JOIN_MAX_AGE_MS } from '../limits';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { MemoryStore } from '../lists/event-log';
import { isDeviceId } from '../guards';
import { serverSetting, syncSetting, syncStatusSetting, machineIdSetting } from '../settings';
import type { SyncSettings } from '../settings';
import { TabBatServer } from '../shared/server-client';
import { clearSyncKey, loadKeptKey, saveSyncKey } from '../sync/keystore';
import { JOIN_FOLDER } from '../sync/join';
import type { ListSync } from './list-sync';
import { settingsTimes } from './settings-sync';
import type { RoundDeps, RoundResult } from './sync-round';
import {
  liveLasted,
  openLocations,
  reconnectDelay,
  startSyncEngine,
  openBackupHere,
  type RemoteTree,
} from './sync-engine';
import { encodeEnvelope, generateKey, makeKeyCheck, sealText } from '../sync/format';
import { createBackup } from '../backup';
import { WebDav } from '../sync/webdav';
import type { CleanupJobs } from '../lists/backup-cleanups';
import { deviceId, TestTree } from '../tree/test-tree';
import type { ListId } from '../tree/types';

/** The round itself has its own tests (sync-round.test.ts): here only when rounds run. */
const syncRound = vi.hoisted(() =>
  vi.fn<
    (
      deps: RoundDeps,
      settings: SyncSettings,
      quick?: boolean,
      progress?: { stage: string },
    ) => Promise<RoundResult>
  >(),
);
vi.mock('./sync-round', () => ({ syncRound }));
/** The local folder's handle cannot be read (its database fails). */
const folder = vi.hoisted(() => ({ fails: false }));
vi.mock('../sync/keystore', async (original) => {
  const real = await original<typeof import('../sync/keystore')>();
  return {
    ...real,
    loadSyncFolder: () =>
      folder.fails ? Promise.reject(new Error('broken')) : real.loadSyncFolder(),
  };
});
/** The Firefox build, where the lists go out only with the consent to send browsing activity. */
const platform = vi.hoisted(() => ({ firefox: false }));
vi.mock('../platform', async (original) => ({
  ...(await original<typeof import('../platform')>()),
  get isFirefox() {
    return platform.firefox;
  },
}));

const NOW = 1_700_000_000_000;
const SERVER = 'https://tab-bat.example';
const ROOMS = ['list-a', 'list-b'];

/** A WebSocket that only notes what happens; the test opens, answers and closes it. */
class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState = FakeSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(text: string) {
    this.sent.push(text);
  }
  close() {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }
  /** The server accepts the connection. */
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  /** The server (or the network) ends it. */
  drop() {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }
  message(data: unknown) {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  }
}

/** Real turns of the event loop: the fake IndexedDB (key check) works with those. */
async function flush() {
  for (let i = 0; i < 5; i++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(0);
  }
}

/** Lets the time run on, with the promises and the database in between. */
async function settle(ms = 0) {
  await flush();
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}
const rounds = () => syncRound.mock.calls.map(([, , quick]) => (quick ? 'quick' : 'full'));
const lastDeps = () => syncRound.mock.calls.at(-1)![0];

let rooms = ROOMS;
/** What the lists' records forget of forgotten storage locations (#172). */
const forgetPlaces = vi.fn<(places: readonly string[]) => Promise<void>>();
const lists = { ids: () => rooms, forgetPlaces } as unknown as ListSync;
const log = vi.fn<(kind: string, data?: Record<string, unknown>) => void>();
const onNotice = vi.fn<(text: string) => void>();
const onRemotes = vi.fn<(remotes: RemoteTree[]) => void>();
let alarms: { name: string; info: unknown }[] = [];
let features: string[] | Error = ['auth-message'];
let allowed = true;
/** Firefox's consent to send browsing activity. */
let consent = true;

function start() {
  return startSyncEngine({
    backup: () => Promise.reject(new Error('not in these tests')),
    lists,
    onRemotes,
    onNotice,
    log,
  });
}

beforeEach(() => {
  fakeBrowser.reset();
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  vi.setSystemTime(NOW);
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  rooms = ROOMS;
  features = ['auth-message'];
  allowed = true;
  consent = true;
  platform.firefox = false;
  folder.fails = false;
  alarms = [];
  log.mockReset();
  forgetPlaces.mockReset();
  forgetPlaces.mockResolvedValue();
  onNotice.mockReset();
  onRemotes.mockReset();
  vi.spyOn(fakeBrowser.alarms, 'create').mockImplementation(((name: string, info: unknown) => {
    alarms.push({ name, info });
    return Promise.resolve();
  }) as never);
  vi.spyOn(fakeBrowser.permissions, 'contains').mockImplementation((asked) =>
    Promise.resolve('data_collection' in asked ? consent : allowed),
  );
  vi.spyOn(fakeBrowser.runtime, 'getManifest').mockReturnValue({
    manifest_version: 3,
    name: 'Tab-Bat',
    version: '9.9.9',
  });
  vi.spyOn(fakeBrowser.runtime, 'getPlatformInfo').mockResolvedValue({
    os: 'linux',
    arch: 'x86-64',
  } as never);
  vi.spyOn(TabBatServer.prototype, 'features').mockImplementation(() =>
    features instanceof Error ? Promise.reject(features) : Promise.resolve(features),
  );
  vi.spyOn(TabBatServer.prototype, 'get').mockResolvedValue('{"check":1}');
  vi.spyOn(TabBatServer.prototype, 'put').mockResolvedValue();
  vi.spyOn(TabBatServer.prototype, 'list').mockResolvedValue([]);
  syncRound.mockReset();
  // As the real round: the server place first, and the live connection follows it.
  syncRound.mockImplementation(async (deps) => {
    const server = await deps.serverPlace().catch(() => undefined);
    deps.live?.(server);
    return 'done';
  });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function withServer(enabled = true) {
  await serverSetting.setValue({ server: { url: SERVER, token: 'secret-token', enabled } });
}

describe('when rounds run', () => {
  it('one round at the start, and an alarm every two minutes', async () => {
    start();
    await settle();
    expect(rounds()).toEqual(['full']);
    expect(alarms).toEqual([{ name: 'tab-bat-sync', info: { periodInMinutes: 2 } }]);
  });

  it('the alarms start a full round; other alarms do nothing', async () => {
    const engine = start();
    await settle();
    engine.alarm('tab-bat-sync');
    await settle();
    engine.alarm('tab-bat-sync-soon');
    await settle();
    engine.alarm('tab-bat-backup');
    await settle();
    expect(rounds()).toEqual(['full', 'full', 'full']);
  });

  it('a change asks for one alarm half a minute later, not one per change', async () => {
    const engine = start();
    await settle();
    engine.changed();
    engine.changed();
    engine.changed();
    expect(alarms.slice(1)).toEqual([{ name: 'tab-bat-sync-soon', info: { when: NOW + 30_000 } }]);
    // Once it went off, the next change asks again.
    engine.alarm('tab-bat-sync-soon');
    await settle();
    engine.changed();
    expect(alarms.slice(1).map((a) => a.name)).toEqual(['tab-bat-sync-soon', 'tab-bat-sync-soon']);
    // Without a live connection, a change alone starts no round.
    await settle(10_000);
    expect(rounds()).toEqual(['full', 'full']);
  });

  it('a portable setting changed here goes out soon', async () => {
    start();
    await settle();
    await settingsTimes.setValue({ motion: NOW });
    await settle();
    expect(alarms.slice(1)).toEqual([{ name: 'tab-bat-sync-soon', info: { when: NOW + 5000 } }]);
  });

  it('changed sync settings start a round right away', async () => {
    start();
    await settle();
    await syncSetting.setValue({ ...(await syncSetting.getValue()), machineName: 'Laptop' });
    await settle();
    expect(rounds()).toEqual(['full', 'full']);
    expect(syncRound.mock.calls[1]![1].machineName).toBe('Laptop');
  });

  it('coming to the front looks again, but not within 20 seconds of the last round', async () => {
    const engine = start();
    await settle();
    await settle(19_000);
    engine.refresh();
    await settle();
    expect(rounds()).toEqual(['full']);
    await settle(1000);
    engine.refresh();
    await settle();
    expect(rounds()).toEqual(['full', 'full']);
  });

  it('rounds never overlap: the next one waits for the one running', async () => {
    let finish: () => void = () => undefined;
    syncRound.mockImplementationOnce(
      () => new Promise<RoundResult>((resolve) => (finish = () => resolve('done'))),
    );
    const engine = start();
    await settle();
    const second = engine.now();
    await settle(1000);
    expect(syncRound).toHaveBeenCalledTimes(1);
    finish();
    await settle();
    await second;
    expect(syncRound).toHaveBeenCalledTimes(2);
  });

  it('changed server settings start a round right away', async () => {
    start();
    await settle();
    await withServer();
    await settle();
    expect(rounds()).toEqual(['full', 'full']);
    await withServer(false);
    await settle();
    expect(rounds()).toEqual(['full', 'full', 'full']);
  });

  it('what is asked for while a round runs makes one round after it, not one each', async () => {
    let finish: () => void = () => undefined;
    syncRound.mockImplementationOnce(
      () => new Promise<RoundResult>((resolve) => (finish = () => resolve('done'))),
    );
    const engine = start();
    await settle();
    // A settings change and the "Sync now" the page sends after it, while the first runs.
    await syncSetting.setValue({ ...(await syncSetting.getValue()), machineName: 'Laptop' });
    const asked = engine.now();
    await settle();
    expect(syncRound).toHaveBeenCalledTimes(1);
    finish();
    await asked;
    await settle();
    expect(rounds()).toEqual(['full', 'full']);
    // The round waited for reads the settings as they are when it starts.
    expect(syncRound.mock.calls[1]![1].machineName).toBe('Laptop');
  });

  it('a full round asked for while a quick one waits makes the waiting one full', async () => {
    await withServer();
    const engine = start();
    await settle();
    FakeSocket.all[0]!.open();
    let finish: () => void = () => undefined;
    syncRound.mockImplementationOnce(
      () => new Promise<RoundResult>((resolve) => (finish = () => resolve('done'))),
    );
    const running = engine.now();
    await settle();
    // A change goes out quickly: waits behind the running round; then "Sync now".
    engine.changed();
    await settle(800);
    const asked = engine.now();
    await settle();
    finish();
    await running;
    await asked;
    await settle();
    expect(rounds()).toEqual(['full', 'full', 'full']);
  });

  it('a full round is marked as running, with its places, until it ended; a quick one not', async () => {
    await withServer();
    await syncSetting.setValue({
      ...(await syncSetting.getValue()),
      connected: ['webdav'],
      target: 'webdav',
      url: 'https://dav.example/',
      webdav: true,
    });
    const seen: [boolean, unknown][] = [];
    syncRound.mockImplementation(async (deps, _settings, quick) => {
      seen.push([Boolean(quick), (await syncStatusSetting.getValue()).syncing]);
      const server = await deps.serverPlace().catch(() => undefined);
      deps.live?.(server);
      return 'done';
    });
    const engine = start();
    await settle();
    expect(seen).toEqual([[false, { since: NOW, places: ['webdav', 'server'] }]]);
    expect((await syncStatusSetting.getValue()).syncing).toBeUndefined();
    FakeSocket.all[0]!.open();
    engine.changed();
    await settle(800);
    expect(seen.at(-1)).toEqual([true, undefined]);
  });

  it('a failed round is logged and shown with its step', async () => {
    syncRound.mockImplementation((_deps, _settings, _quick, progress) => {
      progress!.stage = 'lists';
      return Promise.reject(new Error('timeout'));
    });
    const engine = start();
    await settle();
    // The log keeps the kind of the error, not its text; the notice shows the text.
    expect(log).toHaveBeenCalledWith('sync-error', { message: 'Error', stage: 'lists' });
    expect((await syncStatusSetting.getValue()).error).toBe('lists: timeout');
    // With its time; the round no longer counts as running.
    expect((await syncStatusSetting.getValue()).failedAt).toBe(NOW);
    expect((await syncStatusSetting.getValue()).syncing).toBeUndefined();
    // Without a step: the message alone. And the engine goes on.
    syncRound.mockImplementation((_deps, _settings, _quick, progress) => {
      progress!.stage = '';
      return Promise.reject('offline');
    });
    await engine.now();
    expect((await syncStatusSetting.getValue()).error).toBe('offline');
  });

  it('switched off: the other computers are no longer shown', async () => {
    const remote: RemoteTree = {
      machine: { id: 'm', name: 'Other', browser: 'Firefox', app: '1' },
      writtenAt: 1,
      nodes: [],
    };
    syncRound.mockImplementationOnce((deps) => {
      deps.onRemotes([remote]);
      return Promise.resolve('done');
    });
    const engine = start();
    await settle();
    expect(engine.remotes()).toEqual([remote]);
    expect(onRemotes).toHaveBeenLastCalledWith([remote]);
    syncRound.mockResolvedValueOnce('off');
    await engine.now();
    expect(engine.remotes()).toEqual([]);
    expect(onRemotes).toHaveBeenLastCalledWith([]);
    // Off again: nothing new to say.
    onRemotes.mockClear();
    syncRound.mockResolvedValueOnce('off');
    await engine.now();
    expect(onRemotes).not.toHaveBeenCalled();
  });
});

describe('this device as the others see it', () => {
  it('gets an id once and keeps it; its name is set or made from the system', async () => {
    start();
    await settle();
    const settings = await syncSetting.getValue();
    const first = await lastDeps().machine(settings);
    expect(first).toMatchObject({ name: 'Linux', browser: 'Chrome', app: '9.9.9' });
    expect(first.id).toBe(await machineIdSetting.getValue());
    expect(first.session).toBe(first.id);
    const second = await lastDeps().machine({ ...settings, machineName: 'Laptop' });
    expect(second.id).toBe(first.id);
    expect(second.name).toBe('Laptop');
  });

  it('a stored id that is no device id (a path, a reserved name) is replaced, then kept', async () => {
    await machineIdSetting.setValue('../other');
    start();
    await settle();
    const settings = await syncSetting.getValue();
    const first = await lastDeps().machine(settings);
    expect(first.id).not.toBe('../other');
    expect(isDeviceId(first.id)).toBe(true);
    expect(await machineIdSetting.getValue()).toBe(first.id);
    expect((await lastDeps().machine(settings)).id).toBe(first.id);
  });
});

describe('the Tab-Bat server as a place', () => {
  afterEach(() => clearSyncKey());

  /** A key on this device with the check that belongs to it. */
  async function keyHere() {
    const { key } = await generateKey();
    const check = JSON.stringify(await makeKeyCheck(key, 'code'));
    await saveSyncKey(key, check);
    return { key, check };
  }

  it('none set up or switched off: no place; not allowed: said', async () => {
    start();
    await settle();
    const deps = lastDeps();
    expect(await deps.serverPlace()).toBeUndefined();
    await withServer(false);
    expect(await deps.serverPlace()).toBeUndefined();
    await withServer();
    allowed = false;
    // Left out and said, so that a server as the only place does not look switched off.
    await expect(deps.serverPlace()).rejects.toThrow('no-access');
    allowed = true;
    const place = await deps.serverPlace();
    expect(place?.id).toBe('server');
    expect(place?.store).toBeInstanceOf(TabBatServer);
  });

  it('Firefox: without the consent to send browsing activity, nothing goes to the server', async () => {
    platform.firefox = true;
    start();
    await settle();
    await withServer();
    consent = false;
    const put = vi.mocked(TabBatServer.prototype.put);
    await keyHere();
    vi.mocked(TabBatServer.prototype.get).mockResolvedValue(undefined);
    await expect(lastDeps().serverPlace()).rejects.toThrow('no-consent');
    expect(put).not.toHaveBeenCalled();
    consent = true;
    expect((await lastDeps().serverPlace())?.id).toBe('server');
  });

  it('Chrome has no such consent: the address is enough', async () => {
    start();
    await settle();
    await withServer();
    consent = false;
    expect((await lastDeps().serverPlace())?.id).toBe('server');
  });

  it('the key check goes there when the server has none', async () => {
    start();
    await settle();
    await withServer();
    const { key, check } = await keyHere();
    const put = vi.mocked(TabBatServer.prototype.put);
    await lastDeps().serverPlace();
    expect(put).not.toHaveBeenCalled();
    vi.mocked(TabBatServer.prototype.get).mockResolvedValue(undefined);
    await lastDeps().serverPlace();
    expect(put).toHaveBeenCalledWith('keycheck.json', check);
    // One that belongs to another key says nothing true about this one.
    put.mockClear();
    await saveSyncKey((await generateKey()).key, check);
    await lastDeps().serverPlace();
    expect(put).not.toHaveBeenCalled();
    await saveSyncKey(key, check);
  });

  it('the key check does not go beside encrypted files this key does not open', async () => {
    start();
    await settle();
    await withServer();
    const { key, check } = await keyHere();
    const put = vi.mocked(TabBatServer.prototype.put);
    put.mockClear();
    const other = (await generateKey()).key;
    const files = new Map([['settings.json', await sealText(other, '{}', 'settings')]]);
    vi.mocked(TabBatServer.prototype.get).mockImplementation((path) =>
      Promise.resolve(files.get(path)),
    );
    await lastDeps().serverPlace();
    expect(put).not.toHaveBeenCalled();
    // Of the key here: it is this server's, only the file was lost.
    files.set('settings.json', await sealText(key, '{}', 'settings'));
    await lastDeps().serverPlace();
    expect(put).toHaveBeenCalledWith('keycheck.json', check);
  });

  it('a new key a storage location has not got yet: it follows, once, and is done with', async () => {
    start();
    await settle();
    const { key, check } = await keyHere();
    const store = new MemoryStore();
    await store.put('T/keycheck.json', 'old');
    await lastDeps().followKey('webdav', store, 'T');
    expect(store.files.get('T/keycheck.json')).toBe('old');
    await saveSyncKey(key, check, { follow: { webdav: { was: 'old' } } });
    await lastDeps().followKey('webdav', store, 'T');
    expect(store.files.get('T/keycheck.json')).toBe(check);
    expect((await loadKeptKey()).follow).toEqual({});
  });

  // Was a bug (#197): an empty key check on the server counted as none and was written over.
  it('an empty key check on the server is there, not none: not written over', async () => {
    start();
    await settle();
    await withServer();
    await keyHere();
    const put = vi.mocked(TabBatServer.prototype.put);
    put.mockClear();
    vi.mocked(TabBatServer.prototype.get).mockResolvedValue('');
    await lastDeps().serverPlace();
    expect(put).not.toHaveBeenCalled();
  });

  it('without encryption here, a key check left here does not go there (#186)', async () => {
    start();
    await settle();
    await withServer();
    await syncSetting.setValue({ ...(await syncSetting.getValue()), encryption: 'none' });
    await keyHere();
    const put = vi.mocked(TabBatServer.prototype.put);
    put.mockClear();
    vi.mocked(TabBatServer.prototype.get).mockResolvedValue(undefined);
    await lastDeps().serverPlace();
    expect(put).not.toHaveBeenCalled();
  });

  it('the key check does not go there when the server could not be read', async () => {
    start();
    await settle();
    await withServer();
    await keyHere();
    const put = vi.mocked(TabBatServer.prototype.put);
    put.mockClear();
    // Unknown is not "none": the check there may be another key's.
    vi.mocked(TabBatServer.prototype.get).mockRejectedValue(new Error('offline'));
    await lastDeps().serverPlace();
    expect(put).not.toHaveBeenCalled();
  });
});

describe('live with the server', () => {
  async function connected() {
    await withServer();
    const engine = start();
    await settle();
    expect(FakeSocket.all).toHaveLength(1);
    const socket = FakeSocket.all[0]!;
    socket.open();
    return { engine, socket };
  }

  it('connects with the token as the first message, never in the address', async () => {
    const { socket } = await connected();
    expect(socket.url).toBe('wss://tab-bat.example/v1/live');
    expect(socket.sent).toEqual([JSON.stringify({ token: 'secret-token', rooms: ROOMS })]);
  });

  it('keeps the connection awake every 20 seconds while it is open', async () => {
    const { socket } = await connected();
    await settle(20_000);
    expect(socket.sent.slice(1)).toEqual(['{"alive":1}']);
    socket.readyState = FakeSocket.CLOSING;
    await settle(20_000);
    expect(socket.sent.slice(1)).toEqual(['{"alive":1}']);
  });

  it('news from the server makes a quick round shortly after; several make one', async () => {
    const { socket } = await connected();
    socket.message({ last: 12 });
    socket.message({ file: true });
    await settle(100);
    expect(rounds()).toEqual(['full']);
    await settle(50);
    expect(rounds()).toEqual(['full', 'quick']);
  });

  it('a flood of news makes one quick round every few seconds, and is never put off', async () => {
    const { socket } = await connected();
    // A message every 100 ms for ten seconds.
    for (let i = 0; i < 100; i++) {
      socket.message({ last: i });
      await settle(100);
    }
    const quick = rounds().filter((kind) => kind === 'quick').length;
    expect(quick).toBeGreaterThanOrEqual(4);
    expect(quick).toBeLessThanOrEqual(6);
  });

  it('a message not for Tab-Bat starts nothing', async () => {
    const { socket } = await connected();
    socket.message('not json');
    socket.message({ alive: 1 });
    socket.message({ last: 'x' });
    await settle(5000);
    expect(rounds()).toEqual(['full']);
  });

  it('a change here goes out with a quick round within a second', async () => {
    const { engine } = await connected();
    engine.changed();
    await settle(799);
    expect(rounds()).toEqual(['full']);
    await settle(1);
    expect(rounds()).toEqual(['full', 'quick']);
    // The alarm for the other places is asked for as well.
    expect(alarms.map((a) => a.name)).toContain('tab-bat-sync-soon');
  });

  it('the same server and lists keep the connection; other lists make a new one', async () => {
    const { engine, socket } = await connected();
    await engine.now();
    expect(FakeSocket.all).toHaveLength(1);
    rooms = [...ROOMS, 'list-c'];
    await engine.now();
    await settle();
    expect(socket.readyState).toBe(FakeSocket.CLOSED);
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.all[1]!.open();
    expect(FakeSocket.all[1]!.sent[0]).toBe(
      JSON.stringify({ token: 'secret-token', rooms: rooms }),
    );
    // Closed by the engine itself: no round to reconnect.
    await settle(10_000);
    expect(rounds()).toEqual(['full', 'full', 'full']);
  });

  it('dropped by the server: a quick round after 5 seconds connects again', async () => {
    const { socket } = await connected();
    socket.drop();
    await settle(4999);
    expect(rounds()).toEqual(['full']);
    await settle(1);
    expect(rounds()).toEqual(['full', 'quick']);
    expect(FakeSocket.all).toHaveLength(2);
    // The old connection's timer is gone.
    await settle(20_000);
    expect(socket.sent).toHaveLength(1);
  });

  it('the server switched off: the connection closes and stays closed', async () => {
    const { engine, socket } = await connected();
    await withServer(false);
    await engine.now();
    await settle(10_000);
    expect(socket.readyState).toBe(FakeSocket.CLOSED);
    expect(FakeSocket.all).toHaveLength(1);
    // A change no longer goes out quickly.
    syncRound.mockClear();
    engine.changed();
    await settle(1000);
    expect(syncRound).not.toHaveBeenCalled();
  });

  // A proxy that does not pass WebSocket connections on, or a server older than 0.43, ends
  // every connection at once: not a quick round every 5 seconds for good.
  it('refused again and again: waits longer each time, up to the period of the rounds', async () => {
    await withServer();
    start();
    await settle();
    const waits: number[] = [];
    for (let i = 0; i < 8; i++) {
      const socket = FakeSocket.all.at(-1)!;
      socket.drop();
      const before = rounds().length;
      let waited = 0;
      while (rounds().length === before) {
        await settle(1000);
        waited += 1000;
      }
      waits.push(waited);
    }
    expect(waits).toEqual([5000, 10_000, 20_000, 40_000, 80_000, 120_000, 120_000, 120_000]);
    expect(log.mock.calls.filter(([kind]) => kind === 'live-failing')).toEqual([
      ['live-failing', { tries: 3 }],
    ]);
  });

  /** Whether the browser says it is online, for this test. */
  function online(onLine: boolean) {
    Object.defineProperty(navigator, 'onLine', { value: onLine, configurable: true });
    onTestFinished(() => {
      Reflect.deleteProperty(navigator, 'onLine');
    });
  }

  it('offline: no connection is tried, and the next round online connects', async () => {
    await withServer();
    online(false);
    const engine = start();
    await settle();
    expect(rounds()).toEqual(['full']);
    expect(FakeSocket.all).toHaveLength(0);
    online(true);
    await engine.now();
    await settle();
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('online again: a quick round connects at once, not at the next round', async () => {
    await withServer();
    online(false);
    const engine = start();
    await settle();
    expect(FakeSocket.all).toHaveLength(0);
    online(true);
    engine.online();
    await settle();
    expect(rounds()).toEqual(['full', 'quick']);
    expect(FakeSocket.all).toHaveLength(1);
    // Connected already: coming online again starts nothing.
    engine.online();
    await settle();
    expect(rounds()).toEqual(['full', 'quick']);
  });

  it('offline, a server on this computer is still connected', async () => {
    await serverSetting.setValue({
      server: { url: 'http://127.0.0.1:8787', token: 'secret-token', enabled: true },
    });
    online(false);
    start();
    await settle();
    expect(FakeSocket.all).toHaveLength(1);
    expect(FakeSocket.all[0]!.url).toBe('ws://127.0.0.1:8787/v1/live');
  });

  it('a connection that held starts over at 5 seconds', async () => {
    await withServer();
    start();
    await settle();
    for (let i = 0; i < 3; i++) {
      FakeSocket.all.at(-1)!.drop();
      await settle(120_000);
    }
    const socket = FakeSocket.all.at(-1)!;
    socket.open();
    await settle(60_000);
    socket.drop();
    const before = rounds().length;
    await settle(5000);
    expect(rounds()).toHaveLength(before + 1);
  });
});

describe('waiting before connecting live again', () => {
  it('5 seconds, then twice as long after each refusal, at most two minutes', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 20].map(reconnectDelay)).toEqual([
      5000, 5000, 10_000, 20_000, 40_000, 80_000, 120_000, 120_000,
    ]);
  });

  it('a connection held when it was open for half a minute', () => {
    expect(liveLasted(undefined, NOW)).toBe(false);
    expect(liveLasted(NOW, NOW + 29_999)).toBe(false);
    expect(liveLasted(NOW, NOW + 30_000)).toBe(true);
  });
});

describe('requests to join', () => {
  const folder = 'Tab-Bat';
  const request = (name: string, createdAt: number) =>
    JSON.stringify({ id: name, commit: 'c'.repeat(64), name, browser: 'Firefox', createdAt });

  it('a notice once for each new request; old ones and those from the future are cleared away', async () => {
    start();
    await settle();
    const store = new MemoryStore();
    const at = (id: string) => `${folder}/${JOIN_FOLDER}/${id}`;
    store.files.set(`${at('new')}/request.json`, request('Laptop', NOW - 1000));
    store.files.set(`${at('old')}/request.json`, request('Old', NOW - JOIN_MAX_AGE_MS - 1));
    store.files.set(`${at('future')}/request.json`, request('Future', NOW + 10 * 60 * 60 * 1000));
    store.files.set(`${at('answered')}/request.json`, request('Done', NOW - 1000));
    store.files.set(`${at('answered')}/answer.json`, '{}');
    await lastDeps().noticeJoinRequests(store, folder);
    expect(onNotice).toHaveBeenCalledTimes(1);
    expect(onNotice.mock.calls[0]![0]).toContain('Laptop');
    expect([...store.files.keys()].sort()).toEqual([
      `${at('answered')}/answer.json`,
      `${at('answered')}/request.json`,
      `${at('new')}/request.json`,
    ]);
    // Seen: not again.
    await lastDeps().noticeJoinRequests(store, folder);
    expect(onNotice).toHaveBeenCalledTimes(1);
    expect((await fakeBrowser.storage.session.get('noticedJoins')).noticedJoins).toEqual(['new']);
  });

  it('one that cannot be read goes only once it is known to be old', async () => {
    start();
    await settle();
    // A storage location that knows when its files changed, as a local folder does.
    const modified = new Map<string, number>();
    const store = new MemoryStore();
    const stat = store.stat.bind(store);
    store.stat = async (path: string) => {
      const entry = await stat(path);
      return entry && modified.has(path) ? { ...entry, modified: modified.get(path)! } : entry;
    };
    const at = (id: string) => `${folder}/${JOIN_FOLDER}/${id}`;
    // Damaged, or not arrived in full yet: of unknown age, recent, or old.
    store.files.set(`${at('half')}/offer.json`, '{}');
    store.files.set(`${at('unknown')}/request.json`, '{"id":1}');
    store.files.set(`${at('recent')}/request.json`, '{"id":1}');
    modified.set(`${at('recent')}/request.json`, NOW - 1000);
    store.files.set(`${at('broken')}/request.json`, '{"id":1}');
    modified.set(`${at('broken')}/request.json`, NOW - JOIN_MAX_AGE_MS - 1);
    await lastDeps().noticeJoinRequests(store, folder);
    expect(onNotice).not.toHaveBeenCalled();
    expect([...store.files.keys()].sort()).toEqual([
      `${at('half')}/offer.json`,
      `${at('recent')}/request.json`,
      `${at('unknown')}/request.json`,
    ]);
  });

  it('a request without a name is shown by its browser', async () => {
    start();
    await settle();
    const store = new MemoryStore();
    store.files.set(
      `${folder}/${JOIN_FOLDER}/x/request.json`,
      JSON.stringify({
        id: 'x',
        commit: 'c'.repeat(64),
        name: '',
        browser: 'Firefox',
        createdAt: NOW,
      }),
    );
    await lastDeps().noticeJoinRequests(store, folder);
    expect(onNotice.mock.calls[0]![0]).toContain('“Firefox”');
  });
});

describe('a WebDAV location', () => {
  const webdav = async () => ({
    ...(await syncSetting.getValue()),
    url: 'https://dav.example.com/remote.php/dav/files/me',
  });

  it('opens with access to its address; without it, says so', async () => {
    start();
    await settle();
    const opened = await lastDeps().openStore(await webdav(), 'webdav');
    expect('store' in opened).toBe(true);
    allowed = false;
    expect(await lastDeps().openStore(await webdav(), 'webdav')).toEqual({ error: 'no-access' });
  });

  it('Firefox: without the consent to send browsing activity, it pauses and says why', async () => {
    platform.firefox = true;
    start();
    await settle();
    consent = false;
    expect(await lastDeps().openStore(await webdav(), 'webdav')).toEqual({ error: 'no-consent' });
    consent = true;
    expect('store' in (await lastDeps().openStore(await webdav(), 'webdav'))).toBe(true);
  });
});

describe('an address with a port of its own', () => {
  const DAV = 'http://127.0.0.1:20915/dav';
  /** The browser holds these patterns; it answers for exactly what is asked. */
  function holding(...origins: string[]) {
    vi.spyOn(fakeBrowser.permissions, 'contains').mockImplementation((asked) =>
      Promise.resolve(
        'data_collection' in asked ? consent : origins.includes(asked.origins?.[0] ?? ''),
      ),
    );
  }

  it('Firefox: access held only with the port, as earlier versions asked, is named', async () => {
    platform.firefox = true;
    start();
    await settle();
    const webdav = { ...(await syncSetting.getValue()), url: DAV };
    holding('http://127.0.0.1:20915/*');
    expect(await lastDeps().openStore(webdav, 'webdav')).toEqual({ error: 'no-access-port' });
    await serverSetting.setValue({
      server: { url: 'http://127.0.0.1:8787', token: 't', enabled: true },
    });
    holding('http://127.0.0.1:8787/*');
    await expect(lastDeps().serverPlace()).rejects.toThrow('no-access-port');
    // Granted again, as asked for now: without the port.
    holding('http://127.0.0.1/*', 'http://127.0.0.1:20915/*');
    expect('store' in (await lastDeps().openStore(webdav, 'webdav'))).toBe(true);
    expect((await lastDeps().serverPlace())?.id).toBe('server');
  });

  it('Chrome: access held with the port still serves; nothing is asked again', async () => {
    start();
    await settle();
    const webdav = { ...(await syncSetting.getValue()), url: DAV };
    holding('http://127.0.0.1:20915/*');
    expect('store' in (await lastDeps().openStore(webdav, 'webdav'))).toBe(true);
  });
});

describe('a storage location made to fail by the developer menu', () => {
  const webdav = async () => ({
    ...(await syncSetting.getValue()),
    url: 'https://dav.example.com/remote.php/dav/files/me',
  });

  it('fails once, as an unreachable one does, before anything is read there; a round starts', async () => {
    const engine = start();
    await settle();
    await withServer();
    await settle();
    // Rounds that open no place, so that the test opens them.
    syncRound.mockImplementation(() => Promise.resolve('done'));
    const before = syncRound.mock.calls.length;
    const get = vi.mocked(TabBatServer.prototype.get);
    get.mockClear();
    engine.failOnce('webdav');
    engine.failOnce('server');
    await settle();
    expect(syncRound.mock.calls.length).toBeGreaterThan(before);
    const deps = lastDeps();
    await expect(deps.openStore(await webdav(), 'webdav')).rejects.toThrow('Failed to fetch');
    await expect(deps.serverPlace()).rejects.toThrow('Failed to fetch');
    expect(get).not.toHaveBeenCalled();
    // Once only: then as it is.
    expect('store' in (await deps.openStore(await webdav(), 'webdav'))).toBe(true);
    expect((await deps.serverPlace())?.id).toBe('server');
  });
});

describe('the storage locations, opened to read their daily backups', () => {
  it('each one set up and on, with its name, or why it cannot be read now', async () => {
    expect(await openLocations()).toEqual([]);
    await syncSetting.setValue({
      ...(await syncSetting.getValue()),
      target: 'webdav',
      connected: ['webdav', 'local'],
      url: 'https://dav.example.com/remote.php/dav/files/me',
    });
    await withServer();
    const put = vi.mocked(TabBatServer.prototype.put);
    const opened = await openLocations();
    expect(opened.map(({ place, name }) => ({ place, name }))).toEqual([
      { place: 'webdav', name: 'dav.example.com' },
      { place: 'local', name: undefined },
      { place: 'server', name: 'tab-bat.example' },
    ]);
    expect('store' in opened[0]!).toBe(true);
    // No folder picked on this device: said, not taken as empty.
    expect(opened[1]).toMatchObject({ error: 'no-folder' });
    expect((opened[2] as { store: unknown }).store).toBeInstanceOf(TabBatServer);
    // Nothing is written to the server for reading it (no key check put there).
    expect(put).not.toHaveBeenCalled();

    allowed = false;
    expect(await openLocations()).toEqual([
      { place: 'webdav', name: 'dav.example.com', error: 'no-access' },
      { place: 'local', error: 'no-folder' },
      { place: 'server', name: 'tab-bat.example', error: 'no-access' },
    ]);
    // Switched off: not read.
    await withServer(false);
    expect((await openLocations()).map((location) => location.place)).toEqual(['webdav', 'local']);
  });

  it('a backup not encrypted is said to be so by the encryption set here, whatever lies there', async () => {
    await withServer();
    const tree = new TestTree();
    tree.tab('a', tree.window('w').id);
    const text = await encodeEnvelope(createBackup([...tree.nodes.values()], NOW), {
      kind: 'backup',
      machine: { id: deviceId('dev-a'), name: 'Laptop', browser: 'Chrome', app: '1' },
    });
    const file = `${new Date(NOW).toISOString().replace(/[:.]/g, '-')}.json`;
    // No key check there: whoever can write there may have taken it away.
    vi.spyOn(TabBatServer.prototype, 'get').mockImplementation(async (path) =>
      path === `backups/dev-a/${file}` ? text : undefined,
    );
    const request = { place: 'server', device: 'dev-a', file };
    const settings = await syncSetting.getValue();
    for (const encryption of ['key', 'passphrase'] as const) {
      await syncSetting.setValue({ ...settings, encryption });
      expect(await openBackupHere(request, undefined)).toMatchObject({ notEncrypted: true });
    }
    await syncSetting.setValue({ ...settings, encryption: 'none' });
    const opened = await openBackupHere(request, undefined);
    expect('data' in opened).toBe(true);
    expect(opened).not.toHaveProperty('notEncrypted');
  });

  it('a WebDAV location reads inside its folder', async () => {
    await syncSetting.setValue({
      ...(await syncSetting.getValue()),
      target: 'webdav',
      folder: '/Mine/',
      url: 'https://dav.example.com/files/me',
    });
    const list = vi.spyOn(WebDav.prototype, 'list').mockResolvedValue([]);
    const [webdav] = await openLocations();
    await (webdav as { store: { list(path: string): Promise<unknown> } }).store.list('backups');
    expect(list).toHaveBeenCalledWith('Mine/backups');
  });

  it('a folder that cannot be read is said, and the others are still opened', async () => {
    await syncSetting.setValue({
      ...(await syncSetting.getValue()),
      target: 'local',
      connected: ['local', 'webdav'],
      url: 'https://dav.example.com/files/me',
    });
    folder.fails = true;
    expect(await openLocations()).toMatchObject([
      { place: 'local', error: 'broken' },
      { place: 'webdav', name: 'dav.example.com' },
    ]);
  });
});

describe('a storage location forgotten (#172)', () => {
  const WEBDAV: Partial<SyncSettings> = {
    connected: ['webdav'],
    target: 'webdav',
    url: 'https://dav.example/',
    webdav: true,
  };
  /** A round that holds until `finish`, then writes what a round writes about its places. */
  function holdingRound() {
    let finish: () => void = () => undefined;
    syncRound.mockImplementationOnce(
      (deps) =>
        new Promise<RoundResult>((resolve) => {
          finish = () =>
            void deps
              .setStatus({
                error: 'HTTP 503',
                errors: { webdav: 'HTTP 503' },
                failedAt: NOW,
                places: { webdav: { lastSync: NOW }, server: { lastSync: NOW } },
              })
              .then(() => resolve('done'));
        }),
    );
    return () => finish();
  }

  it('a round running while it is forgotten does not write it back into the status', async () => {
    await syncSetting.setValue({ ...(await syncSetting.getValue()), ...WEBDAV });
    // The round goes to the server too, which stays.
    await withServer();
    const finish = holdingRound();
    const engine = start();
    await settle();
    engine.forgetting(['webdav']);
    // What the background writes then: the settings and the status without it.
    await syncSetting.setValue({ ...syncSetting.fallback });
    await syncStatusSetting.setValue({});
    finish();
    await settle();
    const status = await syncStatusSetting.getValue();
    expect(Object.keys(status.places ?? {})).toEqual(['server']);
    expect(status.errors).toEqual({});
    expect(status.error).toBeUndefined();
    expect(status.failedAt).toBeUndefined();
    // And the rounds after it.
    syncRound.mockImplementationOnce(async (deps) => {
      await deps.setStatus({ places: { webdav: { lastSync: NOW + 1 } } });
      return 'done';
    });
    await engine.now();
    expect((await syncStatusSetting.getValue()).places?.webdav).toBeUndefined();
  });

  // Was a bug (#191): "Forget all" emptied the status, and the round still running wrote its
  // times and the lists' problem back; a storage location connected later showed them.
  it('every storage location of a running round forgotten: nothing it says reaches the status', async () => {
    await syncSetting.setValue({ ...(await syncSetting.getValue()), ...WEBDAV });
    let finish: () => void = () => undefined;
    syncRound.mockImplementationOnce(
      (deps) =>
        new Promise<RoundResult>((resolve) => {
          finish = () =>
            void deps
              .setStatus({
                lastUpload: NOW,
                lastFetch: NOW,
                error: 'packs wait',
                errors: { lists: 'packs wait' },
                failedAt: NOW,
                places: { webdav: { lastSync: NOW } },
              })
              .then(() => resolve('done'));
        }),
    );
    const engine = start();
    await settle();
    engine.forgetting(['webdav']);
    await syncSetting.setValue({ ...syncSetting.fallback });
    await syncStatusSetting.setValue({});
    finish();
    await settle();
    expect(await syncStatusSetting.getValue()).toEqual({});
  });

  it('connected again, the rounds write it as before', async () => {
    const engine = start();
    await settle();
    engine.forgetting(['webdav', 'local']);
    await syncSetting.setValue({ ...(await syncSetting.getValue()), ...WEBDAV });
    await settle();
    syncRound.mockImplementationOnce(async (deps) => {
      await deps.setStatus({ places: { webdav: { lastSync: NOW }, local: { lastSync: NOW } } });
      return 'done';
    });
    await engine.now();
    // WebDAV is set up again; the folder is not.
    expect((await syncStatusSetting.getValue()).places).toEqual({ webdav: { lastSync: NOW } });
  });

  it('the records forget it once the round running ended, before the next starts; then a round', async () => {
    const order: string[] = [];
    let finish: () => void = () => undefined;
    syncRound.mockImplementationOnce(
      () =>
        new Promise<RoundResult>((resolve) => {
          finish = () => {
            order.push('round ended');
            resolve('done');
          };
        }),
    );
    syncRound.mockImplementation(() => {
      order.push('round');
      return Promise.resolve('done');
    });
    forgetPlaces.mockImplementation(() => {
      order.push('records');
      return Promise.resolve();
    });
    const engine = start();
    await settle();
    engine.forgetting(['webdav']);
    const done = engine.forgotten(['webdav']);
    // A round asked for meanwhile (the settings changed) waits for the records too.
    const asked = engine.now();
    await settle();
    expect(forgetPlaces).not.toHaveBeenCalled();
    finish();
    await done;
    await asked;
    await settle();
    expect(forgetPlaces).toHaveBeenCalledWith(['webdav']);
    expect(order.slice(0, 2)).toEqual(['round ended', 'records']);
    expect(order).toContain('round');
  });

  it('records that cannot forget it: logged, and the rounds go on', async () => {
    forgetPlaces.mockRejectedValue(new Error('broken'));
    const engine = start();
    await settle();
    await engine.forgotten(['server']);
    expect(log).toHaveBeenCalledWith('sync-forget-error', { message: 'Error' });
    await settle();
    syncRound.mockClear();
    await engine.now();
    expect(syncRound).toHaveBeenCalledTimes(1);
  });

  it('a forgotten server: the live connection closes, and its hint is not written back', async () => {
    await withServer();
    const engine = start();
    await settle();
    // Refused again and again: the hint is in the status.
    for (let i = 0; i < 3; i++) {
      FakeSocket.all.at(-1)!.drop();
      await settle(120_000);
    }
    expect((await syncStatusSetting.getValue()).places?.server?.liveRefused).toBe(true);
    const socket = FakeSocket.all.at(-1)!;
    engine.forgetting(['server']);
    expect(socket.readyState).toBe(FakeSocket.CLOSED);
    await serverSetting.setValue({});
    await syncStatusSetting.setValue({});
    await settle(120_000);
    expect(FakeSocket.all.at(-1)).toBe(socket);
    expect(await syncStatusSetting.getValue()).toEqual({});
  });
});

describe('lists to be taken out of older backups', () => {
  const PLANS = 'list-plans' as ListId;

  it('wait while the storage location is offline, and are done after the round it is back', async () => {
    await syncSetting.setValue({
      ...(await syncSetting.getValue()),
      target: 'webdav',
      url: 'https://dav.example.com/files/me',
      encryption: 'none',
    });
    const list = vi.spyOn(WebDav.prototype, 'list').mockRejectedValue(new TypeError('offline'));
    const backupsListed = () =>
      list.mock.calls.filter(([path]) => String(path).endsWith('backups')).length;
    // As the real round: a place whose own part worked (opened, its key fits) says so.
    let davWorks = false;
    syncRound.mockImplementation(async (deps, _settings, quick) => {
      if (!quick && davWorks) await deps.placeReady?.('webdav');
      return 'done';
    });
    let jobs: CleanupJobs = { [PLANS]: { waiting: ['webdav'], browser: true } };
    const browser = vi.fn(() => Promise.resolve({ changed: 1, failed: 0 }));
    const engine = startSyncEngine({
      backup: () => Promise.reject(new Error('not in these tests')),
      lists,
      onRemotes,
      onNotice,
      log,
      cleanups: {
        jobs: () => Promise.resolve(jobs),
        editJobs: (change) => {
          jobs = change(jobs);
          return Promise.resolve();
        },
        lists: () => [{ id: PLANS, private: true }],
        browser,
      },
    });
    await settle();
    // After the first round: the browser's backups done. The storage location's part of the
    // round did not work (away, or a key that does not fit): the run after the round does not
    // go there either, and it waits.
    expect(rounds()).toEqual(['full']);
    expect(browser).toHaveBeenCalledTimes(1);
    expect(backupsListed()).toBe(0);
    expect(jobs).toEqual({ [PLANS]: { waiting: ['webdav'] } });
    // A quick round does not run the jobs.
    engine.online();
    await settle();
    expect(rounds()).toEqual(['full', 'quick']);
    expect(backupsListed()).toBe(0);
    // Its part works, but its backups cannot be listed yet: looked at as soon as its part
    // worked, and again after the round; it still waits.
    davWorks = true;
    await engine.now();
    await settle();
    expect(backupsListed()).toBe(2);
    expect(jobs).toEqual({ [PLANS]: { waiting: ['webdav'] } });
    // Back online: the next full round finishes it.
    list.mockResolvedValue([]);
    await engine.now();
    await settle();
    expect(jobs).toEqual({});
    // Asked for one list between rounds: nothing waits, nothing to do.
    expect((await engine.cleanBackups(PLANS)).size).toBe(0);
    expect(JSON.stringify(log.mock.calls)).not.toContain(PLANS);
  });

  // Was a race: a run the user started while a quick round ran was tied to no round, and the
  // next round could write its backup into the folder the run was taking left-over parts from.
  it('a run started during a quick round ends before the next round starts', async () => {
    await withServer();
    // As the real round: the server's own part works, then the round goes on until let go.
    let letGo: () => void = () => undefined;
    syncRound.mockImplementation(async (deps, _settings, quick) => {
      await deps.serverPlace().catch(() => undefined);
      if (quick) {
        await deps.placeReady?.('server');
        await new Promise<void>((resolve) => (letGo = resolve));
      }
      return 'done';
    });
    // A run that is slow (a large backup): held at its start until let go.
    let held: Promise<void> = Promise.resolve();
    let release: () => void = () => undefined;
    const jobs: CleanupJobs = { [PLANS]: { waiting: ['server'] } };
    const engine = startSyncEngine({
      backup: () => Promise.reject(new Error('not in these tests')),
      lists,
      onRemotes,
      onNotice,
      log,
      cleanups: {
        jobs: () => held.then(() => jobs),
        editJobs: () => Promise.resolve(),
        lists: () => [{ id: PLANS, private: true }],
        browser: () => Promise.resolve({ changed: 0, failed: 0 }),
      },
    });
    await settle();
    expect(rounds()).toEqual(['full']);
    // A quick round (online again, no live connection), its server part done; the user asks
    // for the cleanup now.
    engine.online();
    await settle();
    expect(rounds()).toEqual(['full', 'quick']);
    let ran = false;
    held = new Promise((resolve) => (release = resolve));
    void engine.cleanBackups(PLANS).then(() => (ran = true));
    await settle();
    // The quick round ends; a full round is asked for while the run is still going.
    letGo();
    await settle();
    void engine.now();
    await settle(1000);
    expect(rounds()).toEqual(['full', 'quick']);
    // The run ends: then the round.
    release();
    await settle();
    expect(rounds()).toEqual(['full', 'quick', 'full']);
    await settle();
    expect(ran).toBe(true);
  });

  it("a round's runs count for the list: a request that ran meanwhile can tell", async () => {
    let jobs: CleanupJobs = { [PLANS]: { browser: true } };
    const engine = startSyncEngine({
      backup: () => Promise.reject(new Error('not in these tests')),
      lists,
      onRemotes,
      onNotice,
      log,
      cleanups: {
        jobs: () => Promise.resolve(jobs),
        editJobs: (change) => {
          jobs = change(jobs);
          return Promise.resolve();
        },
        lists: () => [{ id: PLANS, private: true }],
        browser: () => Promise.resolve({ changed: 2, failed: 0 }),
      },
    });
    expect(engine.cleaned(PLANS)).toEqual({ changed: 0, failed: 0 });
    await settle();
    // The run after the first round did the job.
    expect(jobs).toEqual({});
    expect(engine.cleaned(PLANS)).toEqual({ changed: 2, failed: 0 });
    expect(engine.cleaned('list-other' as ListId)).toEqual({ changed: 0, failed: 0 });
    // A second run for the list (asked for again): added to the first, not in its place.
    jobs = { [PLANS]: { browser: true } };
    await engine.cleanBackups(PLANS);
    expect(engine.cleaned(PLANS)).toEqual({ changed: 4, failed: 0 });
  });

  it('with encryption on and the storage key not here: they wait, nothing is looked at', async () => {
    await syncSetting.setValue({
      ...(await syncSetting.getValue()),
      target: 'webdav',
      url: 'https://dav.example.com/files/me',
    });
    expect((await syncSetting.getValue()).encryption).not.toBe('none');
    const list = vi.spyOn(WebDav.prototype, 'list').mockResolvedValue([]);
    syncRound.mockImplementation(async (deps, _settings, quick) => {
      if (!quick) await deps.placeReady?.('webdav');
      return 'done';
    });
    let jobs: CleanupJobs = { [PLANS]: { waiting: ['webdav'] } };
    const engine = startSyncEngine({
      backup: () => Promise.reject(new Error('not in these tests')),
      lists,
      onRemotes,
      onNotice,
      log,
      cleanups: {
        jobs: () => Promise.resolve(jobs),
        editJobs: (change) => {
          jobs = change(jobs);
          return Promise.resolve();
        },
        lists: () => [{ id: PLANS, private: true }],
        browser: () => Promise.resolve({ changed: 0, failed: 0 }),
      },
    });
    await settle();
    expect((await engine.cleanBackups(PLANS)).get(PLANS)?.notReached).toEqual([
      { place: 'webdav', name: 'dav.example.com' },
    ]);
    expect(list.mock.calls.filter(([path]) => String(path).endsWith('backups'))).toEqual([]);
    expect(jobs).toEqual({ [PLANS]: { waiting: ['webdav'] } });
  });
});
