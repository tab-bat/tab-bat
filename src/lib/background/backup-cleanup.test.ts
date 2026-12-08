import { describe, expect, it } from 'vitest';
import { createBackup, type BackupData } from '../backup';
import { MemoryStore } from '../lists/event-log';
import { withoutListInClear } from '../lists/sealed-backup';
import { decodeEnvelope, generateKey, type OwnMachine } from '../sync/format';
import { openLocationBackup, type OpenedLocation } from '../sync/location-backups';
import { MAIN_LIST } from '../tree/types';
import { deviceId, listId, TestTree } from '../tree/test-tree';
import { addCleanups, cleanLocationBackups } from './backup-cleanup';
import { uploadBackup } from './sync-round';

const DAY = 86_400_000;
const SELF = deviceId('dev-self');
const OTHER = deviceId('dev-other');
const PLANS = listId('list-plans');

const machine = (id: string): OwnMachine => ({
  id: deviceId(id),
  name: id,
  browser: 'Chrome',
  app: '1',
});

/** A backup with a window of the main list and one of the list made private. */
function backupAt(day: number): BackupData {
  const tree = new TestTree();
  tree.window('mine', { listId: MAIN_LIST });
  tree.tab('a', 'mine', { url: 'https://a.example/', title: 'A' });
  tree.window('trip', { listId: PLANS, name: 'Trip' });
  tree.tab('b', 'trip', { url: 'https://b.example/', title: 'B' });
  return createBackup([...tree.nodes.values()], day * DAY, [
    { id: MAIN_LIST, name: 'Main' },
    { id: PLANS, name: 'Holiday plans' },
  ]);
}

async function storeWith(days: Record<string, number[]>, key?: CryptoKey): Promise<MemoryStore> {
  const store = new MemoryStore();
  for (const [id, list] of Object.entries(days)) {
    for (const day of list) {
      await uploadBackup(store, `backups/${id}`, backupAt(day), machine(id), key);
    }
  }
  return store;
}

/** A backup's name without `.json`, as the sync round names the one of that day. */
const dayName = (day: number) => new Date(day * DAY).toISOString().replace(/[:.]/g, '-');

const edit = (data: BackupData) => withoutListInClear(data, PLANS);
const holdsPlans = (data: BackupData) =>
  data.nodes.some((n) => n.listId === PLANS) || (data.lists ?? []).some((l) => l.id === PLANS);

describe("this device's daily backups in the storage locations", () => {
  it('lose the list, under their own names; other devices are not touched', async () => {
    const { key } = await generateKey();
    const store = await storeWith({ [SELF]: [1, 2], [OTHER]: [1] }, key);
    const theirs = [...store.files].filter(([path]) => path.includes(OTHER));
    const ours = [...store.files.keys()].filter((path) => path.includes(SELF)).sort();

    const done = await cleanLocationBackups({
      locations: [{ place: 'webdav', store }],
      self: SELF,
      key,
      machine: machine(SELF),
      edit,
    });

    expect(done).toEqual({ changed: 2, failed: 0, notReached: [] });
    expect([...store.files.keys()].filter((path) => path.includes(SELF)).sort()).toEqual(ours);
    for (const path of ours) {
      const { backup } = await decodeEnvelope(store.files.get(path)!, key);
      expect(holdsPlans(backup)).toBe(false);
      expect(backup.nodes.some((n) => n.id === 'mine')).toBe(true);
    }
    expect([...store.files].filter(([path]) => path.includes(OTHER))).toEqual(theirs);
  });

  it('one in parts: read with its parts, written again in new parts; one missing a part is counted', async () => {
    const { key } = await generateKey();
    // A place that takes few bytes a file: every backup goes in parts.
    const store = Object.assign(new MemoryStore(), { fileLimit: async () => 300 });
    for (const day of [1, 2]) {
      await uploadBackup(store, `backups/${SELF}`, backupAt(day), machine(SELF), key);
    }
    const partsOf = (day: number) =>
      [...store.files.keys()].filter((path) => path.includes(`${dayName(day)}.part`)).sort();
    const before = partsOf(1);
    expect(before.length).toBeGreaterThan(1);
    // The second one lost a part (a sync program that has not brought it yet).
    const missing = partsOf(2)[0]!;
    store.files.delete(missing);
    const kept = new Map([...store.files].filter(([path]) => path.includes(dayName(2))));

    const done = await cleanLocationBackups({
      locations: [{ place: 'webdav', store }],
      self: SELF,
      key,
      machine: machine(SELF),
      edit,
    });

    expect(done).toEqual({ changed: 1, failed: 1, notReached: [] });
    // New parts; the old ones went once the backup naming the new ones was written (a part
    // with the same content has the same name, and stays).
    const after = partsOf(1);
    const listed = JSON.parse(store.files.get(`backups/${SELF}/${dayName(1)}.json`)!) as {
      parts: string[];
    };
    expect(after).toHaveLength(listed.parts.length);
    expect(before.filter((path) => !after.includes(path)).length).toBeGreaterThan(0);
    const opened = await openLocationBackup(
      [{ place: 'webdav', store }],
      { place: 'webdav', device: SELF, file: `${dayName(1)}.json` },
      undefined,
      async () => key,
    );
    expect('data' in opened && holdsPlans(opened.data)).toBe(false);
    expect('data' in opened && opened.data.nodes.some((n) => n.id === 'mine')).toBe(true);
    // The one missing a part stays as it was.
    expect(new Map([...store.files].filter(([path]) => path.includes(dayName(2))))).toEqual(kept);
  });

  it('without encryption: written as plain as they were', async () => {
    const store = await storeWith({ [SELF]: [1] });
    const done = await cleanLocationBackups({
      locations: [{ place: 'local', store }],
      self: SELF,
      key: undefined,
      machine: machine(SELF),
      edit,
    });
    expect(done.changed).toBe(1);
    const [text] = store.files.values();
    expect(holdsPlans((await decodeEnvelope(text!)).backup)).toBe(false);
  });

  it('one sealed with another key, or one that cannot be written: left as it was, counted', async () => {
    const { key } = await generateKey();
    const { key: old } = await generateKey();
    const store = await storeWith({ [SELF]: [1] }, old);
    await uploadBackup(store, `backups/${SELF}`, backupAt(2), machine(SELF), key);
    const before = new Map(store.files);
    const failing = Object.assign(Object.create(store) as MemoryStore, {
      put: () => Promise.reject(new Error('full')),
    });

    const sealed = await cleanLocationBackups({
      locations: [{ place: 'webdav', store }],
      self: SELF,
      key,
      machine: machine(SELF),
      edit: () => undefined,
    });
    // The one with the key of before cannot be opened; the other holds nothing to take.
    expect(sealed).toEqual({ changed: 0, failed: 1, notReached: [] });

    const full = await cleanLocationBackups({
      locations: [{ place: 'server', store: failing }],
      self: SELF,
      key,
      machine: machine(SELF),
      edit,
    });
    expect(full).toEqual({ changed: 0, failed: 2, notReached: [] });
    expect(store.files).toEqual(before);
  });

  it('a storage location that cannot be read is named; one without backups of this device is not', async () => {
    const empty = await storeWith({ [OTHER]: [1] });
    const locations: OpenedLocation[] = [
      { place: 'webdav', name: 'dav.example', error: 'Failed to fetch' },
      { place: 'local', store: empty },
    ];
    const done = await cleanLocationBackups({
      locations,
      self: SELF,
      key: undefined,
      machine: machine(SELF),
      edit,
    });
    expect(done).toEqual({
      changed: 0,
      failed: 0,
      notReached: [{ place: 'webdav', name: 'dav.example' }],
    });
    expect(
      addCleanups(done, { changed: 2, failed: 1, notReached: [{ place: 'browser' }] }),
    ).toEqual({
      changed: 2,
      failed: 1,
      notReached: [{ place: 'webdav', name: 'dav.example' }, { place: 'browser' }],
    });
  });
});
