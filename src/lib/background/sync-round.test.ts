import { describe, expect, it } from 'vitest';
import { createBackup } from '../backup';
import { MemoryStore } from '../lists/event-log';
import type { SyncSettings, SyncStatus } from '../settings';
import {
  decodeEnvelope,
  generateKey,
  makeKeyCheck,
  sealText,
  type OwnMachine,
} from '../sync/format';
import { ROOT_ID, type TreeNode } from '../tree/types';
import type { ListPlace, ListSync } from './list-sync';
import {
  BACKUP_EVERY_MS,
  keyStillFits,
  placeKeyProblem,
  syncRound,
  uploadBackup,
  type RoundDeps,
} from './sync-round';
import { BACKUPS_KEPT } from '../limits';
import { t as tr } from '../i18n';
import { KEY_INCOMPLETE, LIST_LOCKED, PLACE_UNKNOWN } from '../sync/badge';
import { deviceId, placeId } from '../tree/test-tree';

const DAY = BACKUP_EVERY_MS;
const ROOT: TreeNode[] = [{ id: ROOT_ID, type: 'root', parentId: null, children: [] }];
const machine: OwnMachine = {
  id: deviceId('dev-a'),
  session: 'dev-a',
  name: 'A',
  browser: 'Chrome',
  app: '1',
};

const settings = (change: Partial<SyncSettings> = {}): SyncSettings => ({
  target: 'local',
  connected: ['local', 'webdav'],
  url: 'https://dav.example/',
  user: '',
  password: '',
  folder: 'Tab-Bat',
  machineName: '',
  encryption: 'none',
  ...change,
});

/** A list sync that only notes what each round got. */
function fakeLists() {
  const rounds: { places: string[]; configured?: readonly string[] }[] = [];
  let waiting: string[] = [];
  let locked: string[] = [];
  let lockedLoaded: string[] | undefined;
  let placeErrors = new Map<string, string>();
  let listErrors = new Map<string, string>();
  let fails: Error | undefined;
  const lists = {
    round: (
      places: ListPlace[],
      _key: CryptoKey | undefined,
      _device: unknown,
      configured?: readonly string[],
    ) => {
      rounds.push({ places: places.map((p) => p.id), configured });
      return fails ? Promise.reject(fails) : Promise.resolve(true);
    },
    waiting: () => waiting,
    locked: () => locked,
    lockedLoaded: () => lockedLoaded ?? locked,
    placeErrors: () => placeErrors,
    listErrors: () => listErrors,
    passive: () => [],
  } as unknown as ListSync;
  return {
    lists,
    rounds,
    setWaiting: (ids: string[]) => (waiting = ids),
    setLocked: (ids: string[]) => (locked = ids),
    setLockedLoaded: (ids: string[]) => (lockedLoaded = ids),
    setPlaceErrors: (errors: Map<string, string>) => (placeErrors = errors),
    setListErrors: (errors: Map<string, string>) => (listErrors = errors),
    failWith: (error: Error) => (fails = error),
  };
}

/** A round's surroundings: places in memory, the status, the clock. */
function setup({ server = false } = {}) {
  const stores = { local: new MemoryStore(), webdav: new MemoryStore(), server: new MemoryStore() };
  const unreachable = new Set<string>();
  let status: SyncStatus = {};
  let check: string | undefined;
  let key: CryptoKey | undefined;
  const clock = { now: 10 * DAY };
  const backups: number[] = [];
  const logged: string[] = [];
  const logData: Record<string, unknown>[] = [];
  const remotes: unknown[][] = [];
  const lists = fakeLists();
  const deps: RoundDeps = {
    serverPlace: () =>
      unreachable.has('server')
        ? Promise.reject(new Error('offline'))
        : Promise.resolve(
            server
              ? ({ id: placeId('server'), store: stores.server, log: {} } as unknown as ListPlace)
              : undefined,
          ),
    loadKey: () => Promise.resolve(key),
    checks: {
      load: () => Promise.resolve(check),
      save: (text) => {
        check = text;
        return Promise.resolve();
      },
    },
    followKey: () => Promise.resolve(),
    openStore: (_settings, target) =>
      Promise.resolve(
        unreachable.has(target)
          ? { error: 'no-access' }
          : { store: stores[target], folder: 'Tab-Bat' },
      ),
    machine: () => Promise.resolve(machine),
    status: () => Promise.resolve(status),
    setStatus: (change) => {
      status = { ...status, ...change };
      return Promise.resolve();
    },
    backup: () => {
      backups.push(clock.now);
      return Promise.resolve(createBackup(ROOT, clock.now));
    },
    noticeJoinRequests: () => Promise.resolve(),
    syncSettings: () => Promise.resolve(),
    lists: lists.lists,
    onRemotes: (found) => remotes.push(found),
    log: (kind, data) => {
      logged.push(kind);
      if (data) logData.push(data);
    },
    now: () => clock.now,
  };
  const backupFiles = (store: MemoryStore) =>
    [...store.files.keys()].filter(
      (path) => path.includes('/backups/') || path.startsWith('backups/'),
    );
  return {
    deps,
    stores,
    unreachable,
    clock,
    backups,
    logged,
    logData,
    remotes,
    lists,
    backupFiles,
    status: () => status,
    setKey: (value: CryptoKey | undefined) => (key = value),
    setCheck: (value: string | undefined) => (check = value),
  };
}

describe('sync round: places, backups and status', () => {
  it('brings the lists together with every place, and notes when', async () => {
    const t = setup();
    expect(await syncRound(t.deps, settings())).toBe('done');
    expect(t.lists.rounds).toEqual([
      { places: ['local', 'webdav'], configured: ['local', 'webdav'] },
    ]);
    expect(t.status().error).toBeUndefined();
    expect(t.status().lastUpload).toBe(t.clock.now);
    expect(t.status().places?.local?.lastSync).toBe(t.clock.now);
    expect(t.remotes).toHaveLength(1);
  });

  it('puts a backup into every place once a day, made once for all of them', async () => {
    const t = setup({ server: true });
    await syncRound(t.deps, settings());
    expect(t.backups).toHaveLength(1);
    expect(t.backupFiles(t.stores.local)).toHaveLength(1);
    expect(t.backupFiles(t.stores.local)[0]).toMatch(/^Tab-Bat\/backups\/dev-a\//);
    expect(t.backupFiles(t.stores.webdav)).toHaveLength(1);
    expect(t.backupFiles(t.stores.server)[0]).toMatch(/^backups\/dev-a\//);
    const [path] = t.backupFiles(t.stores.local);
    const opened = await decodeEnvelope(t.stores.local.files.get(path!)!);
    expect(opened.kind).toBe('backup');
    expect(t.status().lastBackup).toBe(t.clock.now);
    // Not again the same day.
    t.clock.now += DAY - 1;
    await syncRound(t.deps, settings());
    expect(t.backups).toHaveLength(1);
    // The next day.
    t.clock.now += 1;
    await syncRound(t.deps, settings());
    expect(t.backups).toHaveLength(2);
    expect(t.backupFiles(t.stores.local)).toHaveLength(2);
  });

  it('a place that cannot be reached stops only itself; it still counts as set up', async () => {
    const t = setup();
    t.unreachable.add('webdav');
    await syncRound(t.deps, settings());
    expect(t.lists.rounds[0]).toEqual({ places: ['local'], configured: ['local', 'webdav'] });
    expect(t.status().errors).toEqual({ webdav: 'no-access' });
    expect(t.status().error).toBe('no-access');
    expect(t.logged).toContain('sync-place-error');
    expect(t.backupFiles(t.stores.local)).toHaveLength(1);
  });

  it('a server not reachable is said, and counts as set up', async () => {
    const t = setup({ server: true });
    t.unreachable.add('server');
    await syncRound(t.deps, settings());
    expect(t.lists.rounds[0]).toEqual({
      places: ['local', 'webdav'],
      configured: ['local', 'webdav', 'server'],
    });
    expect(t.status().errors?.server).toBe('offline');
  });

  it('each place whose own part worked is said at once, before the lists; one away is not', async () => {
    const t = setup({ server: true });
    t.unreachable.add('webdav');
    const ready: string[] = [];
    t.deps.placeReady = (place) => {
      ready.push(`${place}:${t.lists.rounds.length}:${t.backupFiles(t.stores[place]).length}`);
      // A failure here stops nothing.
      return place === 'local' ? Promise.reject(new Error('busy')) : Promise.resolve();
    };
    await syncRound(t.deps, settings());
    // After its backup, before the lists' round; WebDAV away is not said.
    expect(ready).toEqual(['local:0:1', 'server:0:1']);
    expect(t.lists.rounds).toHaveLength(1);
    expect(t.status().errors).toEqual({ webdav: 'no-access' });
  });

  it('a quick round goes to the server only, and does nothing without one', async () => {
    const t = setup();
    expect(await syncRound(t.deps, settings(), true)).toBe('skipped');
    expect(t.lists.rounds).toHaveLength(0);
    const s = setup({ server: true });
    await syncRound(s.deps, settings(), true);
    expect(s.lists.rounds[0]?.places).toEqual(['server']);
  });

  // Firefox's consent taken back, or the address: the only place pauses, and says why.
  it('the server as the only place, and it cannot be used now: said, nothing sent', async () => {
    const t = setup({ server: true });
    t.unreachable.add('server');
    expect(await syncRound(t.deps, settings({ connected: [], target: 'off' }))).toBe('skipped');
    expect(t.status().error).toBe('offline');
    expect(t.status().errors).toEqual({ server: 'offline' });
    expect(t.lists.rounds).toHaveLength(0);
    expect(t.backups).toHaveLength(0);
  });

  it('with no place at all, sync is off', async () => {
    const t = setup();
    expect(await syncRound(t.deps, settings({ connected: [], target: 'off' }))).toBe('off');
    expect(t.lists.rounds).toHaveLength(0);
  });

  it('encrypted without a key here: says so and sends nothing', async () => {
    const t = setup();
    expect(await syncRound(t.deps, settings({ encryption: 'key' }))).toBe('skipped');
    expect(t.status().error).toBe('no-key');
    expect(t.lists.rounds).toHaveLength(0);
    expect(t.backups).toHaveLength(0);
  });

  it('a key changed elsewhere: nothing more goes to that place', async () => {
    const t = setup();
    const { key } = await generateKey();
    t.setKey(key);
    const other = await generateKey();
    t.stores.webdav.files.set(
      'Tab-Bat/keycheck.json',
      JSON.stringify(await makeKeyCheck(other.key, 'code')),
    );
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(t.status().errors?.webdav).toBe('key-changed');
    expect(t.lists.rounds[0]?.places).toEqual(['local']);
    expect(t.backupFiles(t.stores.webdav)).toHaveLength(0);
  });

  it('encrypted files of another key whose key check is missing: nothing goes there, and says so', async () => {
    const t = setup({ server: true });
    const { key } = await generateKey();
    t.setKey(key);
    t.setCheck(JSON.stringify(await makeKeyCheck(key, 'code')));
    const other = (await generateKey()).key;
    const settingsFile = await sealText(other, '{}', 'settings');
    t.stores.webdav.files.set('Tab-Bat/settings.json', settingsFile);
    t.stores.server.files.set('settings.json', settingsFile);
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(t.status().errors).toEqual({ webdav: PLACE_UNKNOWN, server: PLACE_UNKNOWN });
    expect(t.lists.rounds[0]?.places).toEqual(['local']);
    expect([...t.stores.webdav.files.keys()]).toEqual(['Tab-Bat/settings.json']);
    expect([...t.stores.server.files.keys()]).toEqual(['settings.json']);
  });

  it('the same with files of the key here: it is this one, and the round goes on', async () => {
    const t = setup();
    const { key } = await generateKey();
    t.setKey(key);
    t.setCheck(JSON.stringify(await makeKeyCheck(key, 'code')));
    t.stores.webdav.files.set('Tab-Bat/settings.json', await sealText(key, '{}', 'settings'));
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(t.status().errors).toEqual({});
    expect(t.lists.rounds[0]?.places).toEqual(['local', 'webdav']);
  });

  it('a key here without its key check: said once every place was asked, gone with the check', async () => {
    const t = setup();
    const { key } = await generateKey();
    t.setKey(key);
    // One not reached may have the check.
    t.unreachable.add('webdav');
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(t.status().errors).toEqual({ webdav: 'no-access' });
    t.unreachable.clear();
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(t.status().errors).toEqual({ key: KEY_INCOMPLETE });
    // It stays said while a place is away, and nothing is made up for it.
    t.unreachable.add('webdav');
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(t.status().errors).toEqual({ webdav: 'no-access', key: KEY_INCOMPLETE });
    t.unreachable.clear();
    const check = JSON.stringify(await makeKeyCheck(key, 'code'));
    t.stores.webdav.files.set('Tab-Bat/keycheck.json', check);
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(t.status().errors).toEqual({});
  });

  it('a storage location that still has to follow the key does so before its key is checked', async () => {
    const t = setup({ server: true });
    const { key } = await generateKey();
    t.setKey(key);
    const check = JSON.stringify(await makeKeyCheck(key, 'code'));
    t.setCheck(check);
    const old = JSON.stringify(await makeKeyCheck((await generateKey()).key, 'code'));
    t.stores.webdav.files.set('Tab-Bat/keycheck.json', old);
    t.stores.server.files.set('keycheck.json', old);
    t.deps.followKey = (_place, store, folder) =>
      store.put(folder ? `${folder}/keycheck.json` : 'keycheck.json', check);
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(t.status().errors).toEqual({});
    expect(t.lists.rounds[0]?.places).toEqual(['local', 'webdav', 'server']);
  });

  it('a key changed elsewhere: said ready for what waits for it alone, a place encrypted by others is not', async () => {
    // Its own backups there are still sealed with the key here: a list is taken out of them
    // with it, before the new key, which does not open them, is entered.
    const t = setup({ server: true });
    const { key } = await generateKey();
    t.setKey(key);
    const other = JSON.stringify(await makeKeyCheck((await generateKey()).key, 'code'));
    t.stores.webdav.files.set('Tab-Bat/keycheck.json', other);
    t.stores.server.files.set('keycheck.json', other);
    const ready: string[] = [];
    t.deps.placeReady = (place) => {
      ready.push(place);
      return Promise.resolve();
    };
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(ready).toEqual(['local', 'webdav', 'server']);
    expect(t.backupFiles(t.stores.webdav)).toHaveLength(0);
    const plain = setup({ server: true });
    plain.stores.webdav.files.set('Tab-Bat/keycheck.json', other);
    const none: string[] = [];
    plain.deps.placeReady = (place) => {
      none.push(place);
      return Promise.resolve();
    };
    await syncRound(plain.deps, settings({ encryption: 'none' }));
    expect(none).toEqual(['local', 'server']);
  });

  // Was a bug (#186): without a key here, a place with a key check was taken as fitting and
  // got this device's lists and backup in plain text, next to what others sealed.
  it('no encryption here: a place encrypted by others gets nothing, and says so', async () => {
    const t = setup({ server: true });
    const check = JSON.stringify(await makeKeyCheck((await generateKey()).key, 'code'));
    t.stores.webdav.files.set('Tab-Bat/keycheck.json', check);
    t.stores.server.files.set('keycheck.json', check);
    await syncRound(t.deps, settings({ encryption: 'none' }));
    expect(t.status().errors).toEqual({ webdav: 'place-encrypted', server: 'place-encrypted' });
    expect(t.lists.rounds[0]?.places).toEqual(['local']);
    expect(t.backupFiles(t.stores.webdav)).toHaveLength(0);
    expect(t.backupFiles(t.stores.server)).toHaveLength(0);
    expect(t.backupFiles(t.stores.local)).toHaveLength(1);
  });

  it('no encryption here: encrypted files whose key check is missing get nothing beside them', async () => {
    const t = setup({ server: true });
    const note = await sealText((await generateKey()).key, '{}', 'presence|other');
    t.stores.webdav.files.set('Tab-Bat/devices/other.json', note);
    t.stores.server.files.set('devices/other.json', note);
    // In use without encryption, with a note of before.
    t.stores.local.files.set('Tab-Bat/devices/other.json', note);
    t.stores.local.files.set('Tab-Bat/settings.json', await sealText(undefined, '{}'));
    await syncRound(t.deps, settings({ encryption: 'none' }));
    expect(t.status().errors).toEqual({ webdav: PLACE_UNKNOWN, server: PLACE_UNKNOWN });
    expect(t.lists.rounds[0]?.places).toEqual(['local']);
    expect([...t.stores.webdav.files.keys()]).toEqual(['Tab-Bat/devices/other.json']);
    expect([...t.stores.server.files.keys()]).toEqual(['devices/other.json']);
  });

  it('no encryption here: a list folder without its description (an earlier round stopped) goes on', async () => {
    const t = setup();
    t.stores.webdav.files.set('Tab-Bat/lists/L/events/a/0000000001.json', 'x');
    await syncRound(t.deps, settings({ encryption: 'none' }));
    expect(t.status().errors).toEqual({});
  });

  it('a key replaced here after the round loaded its own: nothing sealed with the old one goes out', async () => {
    const t = setup({ server: true });
    const old = await generateKey();
    t.setKey(old.key);
    // While the round waited, the page took the server's key and its check (#177).
    const taken = await generateKey();
    const check = JSON.stringify(await makeKeyCheck(taken.key, 'code'));
    t.setCheck(check);
    t.stores.server.files.set('keycheck.json', check);
    t.stores.webdav.files.set('Tab-Bat/keycheck.json', check);
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(t.status().errors?.server).toBe('key-changed');
    expect(t.status().errors?.webdav).toBe('key-changed');
    expect(t.lists.rounds[0]?.places).toEqual(['local']);
    expect(t.backupFiles(t.stores.server)).toHaveLength(0);
    expect(t.backupFiles(t.stores.webdav)).toHaveLength(0);
  });

  it('a backup too large for a place is said; the lists still go there and the backup is due again', async () => {
    const t = setup({ server: true });
    const refuse = (store: MemoryStore) => {
      const put = store.put.bind(store);
      store.put = (path, text) =>
        path.includes('backups/')
          ? Promise.reject(
              new Error('PUT Tab-Bat-of-Anna/backups/x.json: 507 Insufficient Storage'),
            )
          : put(path, text);
    };
    refuse(t.stores.webdav);
    refuse(t.stores.server);
    await syncRound(t.deps, settings());
    expect(t.lists.rounds[0]?.places).toEqual(['local', 'webdav', 'server']);
    const said = 'PUT Tab-Bat-of-Anna/backups/x.json: 507 Insufficient Storage';
    expect(t.status().errors?.webdav).toBe(said);
    expect(t.status().errors?.server).toBe(said);
    expect(t.logged).toContain('sync-step-error');
    // The log gets the kind only, never the folder name or the server's words (#191).
    expect(JSON.stringify(t.logData)).not.toContain('Anna');
    expect(JSON.stringify(t.logData)).not.toContain('Insufficient');
    expect(t.logData).toContainEqual({ place: 'webdav', step: 'backup', message: 'Error' });
    // The other place has its backup, and only it counts as backed up.
    expect(t.backupFiles(t.stores.local)).toHaveLength(1);
    expect(t.status().places?.local?.lastBackup).toBe(t.clock.now);
    expect(t.status().places?.webdav?.lastBackup).toBeUndefined();
    expect(t.status().places?.server?.lastBackup).toBeUndefined();
  });

  it('join requests or settings that fail keep the place in the list sync', async () => {
    const t = setup();
    t.deps.noticeJoinRequests = (store) =>
      store === t.stores.local ? Promise.reject(new Error('joins broke')) : Promise.resolve();
    t.deps.syncSettings = (store) =>
      store === t.stores.webdav ? Promise.reject(new Error('settings broke')) : Promise.resolve();
    await syncRound(t.deps, settings());
    expect(t.lists.rounds[0]?.places).toEqual(['local', 'webdav']);
    expect(t.status().errors).toEqual({ local: 'joins broke', webdav: 'settings broke' });
  });

  it('a key check that cannot be read leaves the place out of the round', async () => {
    const t = setup({ server: true });
    const { key } = await generateKey();
    t.setKey(key);
    t.stores.webdav.get = () => Promise.reject(new Error('offline'));
    t.stores.server.get = () => Promise.reject(new Error('server offline'));
    await syncRound(t.deps, settings({ encryption: 'key' }));
    expect(t.lists.rounds[0]?.places).toEqual(['local']);
    expect(t.status().errors).toEqual({ webdav: 'offline', server: 'server offline' });
  });

  it('packs that wait and places that failed in the lists are said', async () => {
    const t = setup();
    t.lists.setWaiting(['list-1']);
    t.lists.setPlaceErrors(new Map([['local', 'broken']]));
    await syncRound(t.deps, settings());
    expect(t.status().errors?.lists).toBeDefined();
    expect(t.status().errors?.local).toBe('broken');
  });

  // Was a bug, fixed in 0.48.19: every place of the round got "last synced now", also one
  // that failed in the lists' round; the settings showed an error and a fresh time for it.
  it('a place that failed in the lists keeps the time of its last good round', async () => {
    const t = setup();
    await syncRound(t.deps, settings());
    const good = t.clock.now;
    t.clock.now += 60_000;
    t.lists.setPlaceErrors(new Map([['local', 'broken']]));
    await syncRound(t.deps, settings());
    expect(t.status().places?.local?.lastSync).toBe(good);
    expect(t.status().places?.webdav?.lastSync).toBe(t.clock.now);
    // Through again: its time moves on.
    t.lists.setPlaceErrors(new Map());
    t.clock.now += 60_000;
    await syncRound(t.deps, settings());
    expect(t.status().places?.local?.lastSync).toBe(t.clock.now);
  });

  // Was a bug (#262): a locked list was skipped without a word, and the sync showed green.
  it('a locked list is said as a problem of the lists, before packs that wait', async () => {
    const t = setup();
    t.lists.setLocked(['list-1']);
    t.lists.setWaiting(['list-2']);
    await syncRound(t.deps, settings());
    expect(t.status().errors?.locked).toBe(LIST_LOCKED);
    expect(t.status().error).toBe(LIST_LOCKED);
    // The packs that wait are said beside it, not hidden by it.
    expect(t.status().errors?.lists).toBe(tr.background.listPacksWaiting);
    // The round itself went through.
    expect(t.status().lastFetch).toBeDefined();
    // Its key entered: gone with the next round.
    t.lists.setLocked([]);
    t.lists.setWaiting([]);
    await syncRound(t.deps, settings());
    expect(t.status().errors?.locked).toBeUndefined();
    expect(t.status().errors?.lists).toBeUndefined();
  });

  // Was a bug: a locked list took the lists' one problem, and a list that failed in the same
  // round was said nowhere until the lock ended.
  it('a locked list and a list that failed: both said, the lock first', async () => {
    const t = setup();
    t.lists.setLocked(['list-1']);
    t.lists.setListErrors(new Map([['list-2', 'cannot be read']]));
    await syncRound(t.deps, settings());
    expect(t.status().errors?.locked).toBe(LIST_LOCKED);
    expect(t.status().errors?.lists).toBe('cannot be read');
    expect(t.status().error).toBe(LIST_LOCKED);
    // No storage location gets the time of a failure for either, and neither is taken for one.
    expect(t.status().places?.webdav?.failedAt).toBeUndefined();
    expect(Object.keys(t.status().places ?? {})).not.toContain('locked');
    expect(Object.keys(t.status().places ?? {})).not.toContain('lists');
  });

  // Was a bug (#282): a list made private elsewhere, never private here, kept the warning
  // for good; "Not loaded" (also by hiding it) is how the user does without it here.
  it('a locked list set to "Not loaded" here is no problem of the sync', async () => {
    const t = setup();
    t.lists.setLocked(['list-1']);
    t.lists.setLockedLoaded([]);
    await syncRound(t.deps, settings());
    expect(t.status().errors?.locked).toBeUndefined();
    expect(t.status().errors?.lists).toBeUndefined();
    expect(t.status().error).toBeUndefined();
  });

  it('a list that failed is said; the round read the others', async () => {
    const t = setup();
    t.lists.setListErrors(new Map([['list-1', 'cannot be read']]));
    await syncRound(t.deps, settings());
    expect(t.status().errors?.lists).toBe('cannot be read');
    expect(t.status().lastFetch).toBeDefined();
  });

  it('the lists failing is said, and the round still ends with a status', async () => {
    const t = setup();
    t.lists.failWith(new Error('lists broke'));
    await syncRound(t.deps, settings());
    expect(t.status().errors?.lists).toBe('lists broke');
    expect(t.status().lastUpload).toBeUndefined();
    expect(t.logged).toContain('lists-error');
  });

  it('a problem keeps the time it happened; a good round takes the problem away', async () => {
    const t = setup();
    t.unreachable.add('webdav');
    await syncRound(t.deps, settings());
    const failedAt = t.clock.now;
    expect(t.status().places?.webdav?.failedAt).toBe(failedAt);
    expect(t.status().places?.local?.failedAt).toBeUndefined();
    expect(t.status().failedAt).toBe(failedAt);
    // Through again: no problem, and the time of the success.
    t.unreachable.clear();
    t.clock.now += 60_000;
    await syncRound(t.deps, settings());
    expect(t.status().errors).toEqual({});
    expect(t.status().error).toBeUndefined();
    expect(t.status().places?.webdav?.lastSync).toBe(t.clock.now);
  });

  it('a quick round keeps the problems of the places it did not go to', async () => {
    const t = setup({ server: true });
    t.unreachable.add('webdav');
    await syncRound(t.deps, settings());
    const failedAt = t.clock.now;
    t.clock.now += 1000;
    await syncRound(t.deps, settings(), true);
    expect(t.status().errors).toEqual({ webdav: 'no-access' });
    expect(t.status().error).toBe('no-access');
    expect(t.status().places?.webdav?.failedAt).toBe(failedAt);
    // Not a new problem: the time stays the one it happened at.
    expect(t.status().failedAt).toBe(failedAt);
    // A place switched off meanwhile: its problem goes with the next quick round.
    await syncRound(t.deps, settings({ connected: ['local'] }), true);
    expect(t.status().errors).toEqual({});
    // A full round that gets through takes it away.
    t.unreachable.clear();
    await syncRound(t.deps, settings(), true);
    await syncRound(t.deps, settings());
    expect(t.status().errors).toEqual({});
  });

  it('the server alone, or no key here: the problem with its time', async () => {
    const t = setup({ server: true });
    t.unreachable.add('server');
    await syncRound(t.deps, settings({ connected: [], target: 'off' }));
    expect(t.status().failedAt).toBe(t.clock.now);
    expect(t.status().places?.server?.failedAt).toBe(t.clock.now);
    const k = setup();
    await syncRound(k.deps, settings({ encryption: 'key' }));
    expect(k.status()).toMatchObject({ error: 'no-key', failedAt: k.clock.now });
  });

  it('says where it was when something throws', async () => {
    const t = setup();
    t.deps.machine = () => Promise.reject(new Error('no device'));
    const progress = { stage: '' };
    await expect(syncRound(t.deps, settings(), false, progress)).rejects.toThrow('no device');
    expect(progress.stage).toBe('device');
  });
});

describe('keyStillFits', () => {
  const checks = () => {
    let kept: string | undefined;
    return {
      load: () => Promise.resolve(kept),
      save: (text: string) => {
        kept = text;
        return Promise.resolve();
      },
      kept: () => kept,
      set: (text: string) => (kept = text),
    };
  };

  it('fits without a key check in the place', async () => {
    const { key } = await generateKey();
    expect(await keyStillFits(new MemoryStore(), 'Tab-Bat', key, checks())).toBe(true);
  });

  it('fits the check kept here, opened with the key', async () => {
    const store = new MemoryStore();
    const { key } = await generateKey();
    const text = JSON.stringify(await makeKeyCheck(key, 'code'));
    store.files.set('keycheck.json', text);
    const c = checks();
    c.set(text);
    expect(await keyStillFits(store, '', key, c)).toBe(true);
  });

  // Was a bug (#177): the text kept here equal to the place's was taken as fitting without
  // looking at the key, so a round that loaded its key before the key here was replaced
  // sealed with the old key into a place whose check is the new key's.
  it('the key here replaced while the round ran: the round’s old key does not fit the new check', async () => {
    const store = new MemoryStore();
    const old = await generateKey();
    const replaced = JSON.stringify(await makeKeyCheck((await generateKey()).key, 'code'));
    store.files.set('keycheck.json', replaced);
    const c = checks();
    c.set(replaced);
    expect(await keyStillFits(store, '', old.key, c)).toBe(false);
    expect(c.kept()).toBe(replaced);
  });

  it('a round with the old key does not write its check over the one kept here since', async () => {
    const store = new MemoryStore();
    const old = await generateKey();
    store.files.set('keycheck.json', JSON.stringify(await makeKeyCheck(old.key, 'code')));
    const taken = JSON.stringify(await makeKeyCheck((await generateKey()).key, 'code'));
    const c = checks();
    c.set(taken);
    expect(await keyStillFits(store, '', old.key, c)).toBe(true);
    expect(c.kept()).toBe(taken);
  });

  it('a check the key opens fits, and is kept here from then on', async () => {
    const store = new MemoryStore();
    const { key } = await generateKey();
    const text = JSON.stringify(await makeKeyCheck(key, 'code'));
    store.files.set('Tab-Bat/keycheck.json', text);
    const c = checks();
    expect(await keyStillFits(store, 'Tab-Bat', key, c)).toBe(true);
    expect(c.kept()).toBe(text);
  });

  it('another key does not fit; a damaged check does not either', async () => {
    const store = new MemoryStore();
    const { key } = await generateKey();
    store.files.set(
      'keycheck.json',
      JSON.stringify(await makeKeyCheck((await generateKey()).key, 'code')),
    );
    const c = checks();
    expect(await keyStillFits(store, '', key, c)).toBe(false);
    expect(c.kept()).toBeUndefined();
    store.files.set('keycheck.json', '{ not json');
    expect(await keyStillFits(store, '', key, c)).toBe(false);
  });

  // Was a bug (#197): an empty key check (an upload cut off before its body, a sync program's
  // placeholder) counted as none: a round with any key wrote there, one without a key wrote
  // plain text next to what the other devices sealed.
  it('an empty key check is there, not none: no key fits it, and a round without one stops too', async () => {
    const { key } = await generateKey();
    for (const empty of ['', ' \n']) {
      const store = new MemoryStore();
      store.files.set('Tab-Bat/keycheck.json', empty);
      const c = checks();
      expect(await keyStillFits(store, 'Tab-Bat', key, c)).toBe(false);
      expect(c.kept()).toBeUndefined();
      expect(await placeKeyProblem(store, 'Tab-Bat', key, c)).toBe('key-changed');
      expect(await placeKeyProblem(store, 'Tab-Bat', undefined, c)).toBe('place-encrypted');
    }
    // Not there at all: none, and nothing in the way.
    expect(await placeKeyProblem(new MemoryStore(), 'Tab-Bat', undefined, checks())).toBe(
      undefined,
    );
  });
});

describe('uploadBackup', () => {
  it(`keeps the newest ${BACKUPS_KEPT} backups of the device`, async () => {
    const store = new MemoryStore();
    for (let day = 0; day < BACKUPS_KEPT + 3; day++) {
      await uploadBackup(store, 'backups/dev-a', createBackup(ROOT, day * DAY), machine, undefined);
    }
    const names = [...store.files.keys()].sort();
    expect(names).toHaveLength(BACKUPS_KEPT);
    expect(names[0]).toContain(new Date(3 * DAY).toISOString().slice(0, 10));
  });

  it('one too large for the place goes in parts beside it, its own file last; parts go with it', async () => {
    const store = Object.assign(new MemoryStore(), { fileLimit: async () => 300 });
    const order: string[] = [];
    const put = store.put.bind(store);
    store.put = (path, text) => {
      order.push(path);
      return put(path, text);
    };
    const { key } = await generateKey();
    await uploadBackup(store, 'b', createBackup(ROOT, DAY), machine, key);
    const head = `b/${new Date(DAY).toISOString().replace(/[:.]/g, '-')}.json`;
    expect(order.at(-1)).toBe(head);
    const parts = order.slice(0, -1);
    expect(parts.length).toBeGreaterThan(1);
    parts.forEach((path, index) =>
      expect(path).toMatch(
        new RegExp(`^${head.replace(/\.json$/, '')}\\.part${index + 1}-[0-9a-f]{12}\\.json$`),
      ),
    );
    // An older version says "newer" for it, and never takes a part for a backup.
    await expect(decodeEnvelope(store.files.get(head)!, key)).rejects.toThrow('newer');
    await expect(decodeEnvelope(store.files.get(parts[0]!)!, key)).rejects.toThrow('damaged');
    // Parts left by a stop before the backup's own file was written: gone with the next one.
    store.files.set('b/1970-01-01T00-00-00-000Z.part1-0123456789ab.json', 'left over');
    for (let day = 2; day < BACKUPS_KEPT + 3; day++) {
      await uploadBackup(store, 'b', createBackup(ROOT, day * DAY), machine, key);
    }
    const names = [...store.files.keys()];
    expect(names.filter((name) => !name.includes('.part'))).toHaveLength(BACKUPS_KEPT);
    // The oldest went with their parts; every part left belongs to a backup kept.
    expect(names.some((name) => name.startsWith(head.replace(/\.json$/, '')))).toBe(false);
    expect(names).not.toContain('b/1970-01-01T00-00-00-000Z.part1-0123456789ab.json');
    for (const name of names.filter((each) => each.includes('.part'))) {
      expect(names).toContain(name.replace(/\.part\d+-[0-9a-f]{12}\.json$/, '.json'));
    }
  });

  it('seals the backup with the key', async () => {
    const store = new MemoryStore();
    const { key } = await generateKey();
    await uploadBackup(store, 'b', createBackup(ROOT, DAY), machine, key);
    const [text] = [...store.files.values()];
    await expect(decodeEnvelope(text!)).rejects.toThrow();
    expect((await decodeEnvelope(text!, key)).kind).toBe('backup');
  });
});
