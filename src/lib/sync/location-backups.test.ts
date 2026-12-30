import { describe, expect, it } from 'vitest';
import { createBackup, type BackupData } from '../backup';
import { uploadBackup } from '../background/sync-round';
import { t } from '../i18n';
import { MemoryStore } from '../lists/event-log';
import { MAX_BACKUP_DEVICES, MAX_BACKUPS_LISTED } from '../limits';
import { deviceId, TestTree } from '../tree/test-tree';
import {
  codeFromBytes,
  exportRaw,
  generateKey,
  keyFromPassphrase,
  makeKeyCheck,
  type OwnMachine,
} from './format';
import {
  backupFileTime,
  isBackupFileName,
  listLocationBackups,
  openBackupToAdd,
  openLocationBackup,
  readLocationBackup,
  type KnownDevices,
  type OpenedLocation,
} from './location-backups';
import type { SyncStore } from './store';

const DAY = 86_400_000;
const A = deviceId('dev-a');
const B = deviceId('dev-b');

const machine = (id: string): OwnMachine => ({
  id: deviceId(id),
  name: id,
  browser: 'Chrome',
  app: '1',
});

function backupAt(day: number): BackupData {
  const tree = new TestTree();
  tree.window('w1', { name: `Day ${day}` });
  tree.tab('a', 'w1', { url: 'https://a.example/', title: 'A' });
  return createBackup([...tree.nodes.values()], day * DAY);
}

/** A storage location with the daily backups of devices, as the sync round writes them. */
async function location(days: Record<string, number[]>, key?: CryptoKey): Promise<MemoryStore> {
  const store = new MemoryStore();
  for (const [id, list] of Object.entries(days)) {
    for (const day of list) {
      await uploadBackup(store, `backups/${id}`, backupAt(day), machine(id), key);
    }
  }
  return store;
}

const nameAt = (day: number) => `${new Date(day * DAY).toISOString().replace(/[:.]/g, '-')}.json`;
const known: KnownDevices = { self: B, names: new Map([[A, 'Laptop']]) };
const noKey = () => Promise.resolve(undefined);

describe('the name of a daily backup', () => {
  it('gives its time, as the sync round wrote it', () => {
    expect(backupFileTime(nameAt(3))).toBe(3 * DAY);
    expect(backupFileTime('2026-12-01T10-20-30-123Z.json')).toBe(
      Date.UTC(2026, 11, 1, 10, 20, 30, 123),
    );
    expect(isBackupFileName(nameAt(0))).toBe(true);
  });

  it('nothing else: other files, paths, days that do not exist, other values', () => {
    for (const name of [
      'keycheck.json',
      '2026-12-01T10-20-30-123Z.txt',
      '2026-12-01T10:20:30.123Z.json',
      '../2026-12-01T10-20-30-123Z.json',
      '2026-12-01T10-20-30-123Z.json/x',
      '2026-02-30T10-20-30-123Z.json',
      '2026-13-01T10-20-30-123Z.json',
      '2026-12-01T25-20-30-123Z.json',
      `${'9'.repeat(30)}.json`,
      // Later than any time Tab-Bat accepts (year 2286), though a day that exists.
      '9999-12-31T23-59-59-999Z.json',
      '',
    ]) {
      expect(isBackupFileName(name), name).toBe(false);
    }
    for (const value of [undefined, null, 5, {}, ['2026-12-01T10-20-30-123Z.json']]) {
      expect(backupFileTime(value)).toBeUndefined();
    }
  });
});

describe('the backups of the storage locations, listed', () => {
  it('per storage location and device, this device first, the newest first', async () => {
    const folder = await location({ 'dev-a': [1, 3, 2], 'dev-b': [2] });
    const server = await location({ 'dev-a': [4] });
    const listed = await listLocationBackups(
      [
        { place: 'webdav', name: 'dav.example', store: folder },
        { place: 'server', store: server },
      ],
      known,
    );
    expect(listed).toEqual([
      {
        place: 'webdav',
        name: 'dav.example',
        devices: [
          { device: B, self: true, backups: [{ file: nameAt(2), writtenAt: 2 * DAY }] },
          {
            device: A,
            name: 'Laptop',
            self: false,
            backups: [3, 2, 1].map((day) => ({ file: nameAt(day), writtenAt: day * DAY })),
          },
        ],
      },
      {
        place: 'server',
        devices: [
          {
            device: A,
            name: 'Laptop',
            self: false,
            backups: [{ file: nameAt(4), writtenAt: 4 * DAY }],
          },
        ],
      },
    ]);
  });

  it('an empty storage location has no devices; other files and folders are left out', async () => {
    const store = await location({ 'dev-a': [1] });
    await store.put('backups/dev-a/notes.txt', 'x');
    await store.put('backups/dev-a/old/2026-12-01T10-20-30-123Z.json', 'x');
    await store.put('backups/__proto__/2026-12-01T10-20-30-123Z.json', 'x');
    await store.put('backups/dev-c/readme.md', 'x');
    await store.put('backups/loose.json', 'x');
    const [listed] = await listLocationBackups([{ place: 'local', store }], known);
    expect(listed!.devices.map((d) => [d.device, d.backups.length])).toEqual([[A, 1]]);
    const [empty] = await listLocationBackups(
      [{ place: 'local', store: new MemoryStore() }],
      known,
    );
    expect(empty).toEqual({ place: 'local', devices: [] });
  });

  it('one that cannot be read says why and leaves the others; so does a device', async () => {
    const good = await location({ 'dev-a': [1] });
    const failing: SyncStore = {
      ...good,
      list: () => Promise.reject(new Error('GET /v1/list: 503')),
    } as unknown as SyncStore;
    const partly = await location({ 'dev-a': [1], 'dev-b': [2] });
    const list = partly.list.bind(partly);
    partly.list = (path: string) =>
      path === 'backups/dev-a' ? Promise.reject(new Error('timed out')) : list(path);
    const listed = await listLocationBackups(
      [
        { place: 'local', name: 'Tab-Bat', error: 'folder-access' },
        { place: 'webdav', store: failing },
        { place: 'server', store: partly },
      ],
      known,
    );
    expect(listed[0]).toEqual({
      place: 'local',
      name: 'Tab-Bat',
      error: 'folder-access',
      devices: [],
    });
    expect(listed[1]).toEqual({ place: 'webdav', error: 'GET /v1/list: 503', devices: [] });
    expect(listed[2]!.error).toBe('timed out');
    expect(listed[2]!.devices.map((d) => d.device)).toEqual([B]);
  });

  it('reads a bounded number of devices and shows a bounded number of backups each', async () => {
    const store = new MemoryStore();
    for (let i = 0; i < MAX_BACKUP_DEVICES + 5; i++) {
      store.files.set(`backups/dev-${String(i).padStart(3, '0')}/${nameAt(1)}`, 'x');
    }
    for (let day = 0; day < MAX_BACKUPS_LISTED + 5; day++) {
      store.files.set(`backups/dev-b/${nameAt(day)}`, 'x');
    }
    const [listed] = await listLocationBackups([{ place: 'server', store }], known);
    expect(listed!.devices).toHaveLength(MAX_BACKUP_DEVICES);
    // This device first, also when it would be cut off by its name.
    expect(listed!.devices[0]!.device).toBe(B);
    expect(listed!.devices[0]!.backups).toHaveLength(MAX_BACKUPS_LISTED);
    expect(listed!.devices[0]!.backups[0]!.writtenAt).toBe((MAX_BACKUPS_LISTED + 4) * DAY);
  });
});

describe('one backup in parts read back', () => {
  async function inParts() {
    const store = Object.assign(new MemoryStore(), { fileLimit: async () => 300 });
    await uploadBackup(store, `backups/${A}`, backupAt(1), machine(A), undefined);
    return store;
  }

  it('is listed once, and opens with its parts', async () => {
    const store = await inParts();
    const parts = [...store.files.keys()].filter((name) => name.includes('.part'));
    expect(parts.length).toBeGreaterThan(1);
    const locations: OpenedLocation[] = [{ place: 'local', store }];
    const [listed] = await listLocationBackups(locations, known);
    expect(listed?.devices[0]?.backups).toEqual([{ file: nameAt(1), writtenAt: DAY }]);
    const opened = await openLocationBackup(
      locations,
      { place: 'local', device: A, file: nameAt(1) },
      undefined,
      noKey,
    );
    expect('data' in opened && opened.data).toEqual(backupAt(1));
  });

  it('a part not there (yet): not opened at all, and said so', async () => {
    const store = await inParts();
    const second = [...store.files.keys()].find((name) => name.includes('.part2-'))!;
    store.files.delete(second);
    await expect(
      openLocationBackup(
        [{ place: 'local', store }],
        { place: 'local', device: A, file: nameAt(1) },
        undefined,
        noKey,
      ),
    ).rejects.toThrow(t.background.backupPartsMissing);
  });
});

describe('one backup read back', () => {
  it('opens as the import opens a picked file, with or without a key', async () => {
    const store = await location({ 'dev-a': [1] });
    const locations: OpenedLocation[] = [{ place: 'server', store }];
    const opened = await openLocationBackup(
      locations,
      { place: 'server', device: A, file: nameAt(1) },
      undefined,
      noKey,
    );
    expect('data' in opened && opened.data.nodes.find((n) => n.id === 'w1')).toMatchObject({
      name: 'Day 1',
    });

    const { key } = await generateKey();
    const sealed = await location({ 'dev-a': [2] }, key);
    const request = { place: 'webdav', device: A, file: nameAt(2) };
    const there: OpenedLocation[] = [{ place: 'webdav', store: sealed }];
    expect(await openLocationBackup(there, request, undefined, noKey)).toEqual({
      needsKey: 'missing',
    });
    const code = codeFromBytes((await exportRaw(key))!);
    expect('data' in (await openLocationBackup(there, request, code, noKey))).toBe(true);
    expect('data' in (await openLocationBackup(there, request, undefined, async () => key))).toBe(
      true,
    );
  });

  // Was a bug (#191): only a generated key's code could be typed, so a backup from a storage
  // location that uses a passphrase did not open on a device without its key.
  it('from a storage location with a passphrase: opens with the passphrase typed', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await keyFromPassphrase('a long passphrase', salt);
    const sealed = await location({ 'dev-a': [2] }, key);
    await sealed.put('keycheck.json', JSON.stringify(await makeKeyCheck(key, 'passphrase', salt)));
    const request = { place: 'webdav', device: A, file: nameAt(2) };
    const there: OpenedLocation[] = [{ place: 'webdav', store: sealed }];
    expect(await openLocationBackup(there, request, 'a long passphrase', noKey)).toMatchObject({
      data: expect.anything(),
    });
    expect(await openLocationBackup(there, request, 'another passphrase', noKey)).toEqual({
      needsKey: 'wrong',
    });
    // A storage location with a generated key: a passphrase is no key there.
    const coded = await location({ 'dev-a': [2] }, key);
    await coded.put('keycheck.json', JSON.stringify(await makeKeyCheck(key, 'code')));
    const plain: OpenedLocation[] = [{ place: 'webdav', store: coded }];
    expect(await openLocationBackup(plain, request, 'a long passphrase', noKey)).toEqual({
      needsKey: 'wrong',
    });
  });

  describe('one that is not encrypted, although its storage location is', () => {
    const request = { place: 'webdav', device: A, file: nameAt(2) };
    const at = (store: SyncStore): OpenedLocation[] => [{ place: 'webdav', store }];

    it('is said, by the key check there or by the encryption set here', async () => {
      const { key } = await generateKey();
      const here = async () => key;
      const store = await location({ 'dev-a': [2] });
      await store.put('keycheck.json', JSON.stringify(await makeKeyCheck(key, 'code')));
      expect(await openLocationBackup(at(store), request, undefined, here)).toMatchObject({
        encrypted: false,
      });
      for (const [encryptedHere, loadKey] of [
        [true, here],
        [false, here],
        [false, noKey],
      ] as const) {
        expect(
          await openBackupToAdd(at(store), request, undefined, loadKey, encryptedHere),
        ).toMatchObject({ data: expect.anything(), notEncrypted: true });
      }
      // Who can write there can take the key check away, or leave one that cannot be read.
      await store.put('keycheck.json', '');
      expect(await openBackupToAdd(at(store), request, undefined, noKey, false)).toMatchObject({
        notEncrypted: true,
      });
      await store.delete('keycheck.json');
      expect(await openBackupToAdd(at(store), request, undefined, here, true)).toMatchObject({
        notEncrypted: true,
      });
    });

    it('also in parts', async () => {
      const store = Object.assign(new MemoryStore(), { fileLimit: async () => 300 });
      await uploadBackup(store, 'backups/dev-a', backupAt(2), machine('dev-a'), undefined);
      expect([...store.files.keys()].some((path) => path.includes('.part'))).toBe(true);
      expect(await openBackupToAdd(at(store), request, undefined, noKey, true)).toMatchObject({
        notEncrypted: true,
      });
    });

    it('is not said of an encrypted one, nor where nothing is encrypted, also with a key kept here', async () => {
      const { key } = await generateKey();
      const here = async () => key;
      const sealed = await location({ 'dev-a': [2] }, key);
      await sealed.put('keycheck.json', JSON.stringify(await makeKeyCheck(key, 'code')));
      const opened = await openBackupToAdd(at(sealed), request, undefined, here, true);
      expect('data' in opened).toBe(true);
      expect(opened).not.toHaveProperty('notEncrypted');
      // Set to "None" here, the key of before still on this device.
      const plain = await location({ 'dev-a': [2] });
      const asBefore = await openBackupToAdd(at(plain), request, undefined, here, false);
      expect('data' in asBefore).toBe(true);
      expect(asBefore).not.toHaveProperty('notEncrypted');
    });

    it('a key check that cannot be asked for now: not opened, never taken for none', async () => {
      const store = await location({ 'dev-a': [2] });
      const failing = Object.assign(Object.create(store) as MemoryStore, {
        get: (path: string) =>
          path === 'keycheck.json' ? Promise.reject(new Error('offline')) : store.get(path),
      });
      await expect(openBackupToAdd(at(failing), request, undefined, noKey, false)).rejects.toThrow(
        'offline',
      );
    });
  });

  it('refuses what names no backup, and says when it is gone or cannot be read', async () => {
    const store = await location({ 'dev-a': [1] });
    const locations: OpenedLocation[] = [
      { place: 'server', store },
      { place: 'local', error: 'folder-access' },
    ];
    const read = (request: { place: unknown; device: unknown; file: unknown }) =>
      readLocationBackup(locations, request);
    await expect(read({ place: 'webdav', device: A, file: nameAt(1) })).rejects.toThrow('no-place');
    await expect(read({ place: 'local', device: A, file: nameAt(1) })).rejects.toThrow(
      'folder-access',
    );
    for (const [device, file] of [
      ['..', nameAt(1)],
      ['dev-a/../x', nameAt(1)],
      [A, '../keycheck.json'],
      [A, 'keycheck.json'],
      [5, nameAt(1)],
      [A, undefined],
    ]) {
      await expect(read({ place: 'server', device, file })).rejects.toThrow('damaged');
    }
    await expect(read({ place: 'server', device: A, file: nameAt(9) })).rejects.toThrow(
      t.background.locationBackupGone,
    );
    expect(await read({ place: 'server', device: A, file: nameAt(1) })).toContain('tab-bat-sync');
  });
});
