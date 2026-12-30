import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createBackup, type BackupData } from '../backup';
import { MemoryStore } from '../lists/event-log';
import { afterRun, requested, type CleanupJobs } from '../lists/backup-cleanups';
import { withoutListInClear } from '../lists/sealed-backup';
import { backupCleanupsSetting } from '../settings';
import { backupPartName } from '../sync/backup-envelope';
import { decodeEnvelope, generateKey, type OwnMachine } from '../sync/format';
import {
  openLocationBackup,
  type LocationKind,
  type OpenedLocation,
} from '../sync/location-backups';
import { MAIN_LIST, type ListId } from '../tree/types';
import { deviceId, listId, TestTree } from '../tree/test-tree';
import {
  addCleanups,
  addCounts,
  cleanedBy,
  cleanLocationBackups,
  laterRun,
  runCleanupJobs,
  storedCleanups,
} from './backup-cleanup';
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
      encrypted: true,
      machine: machine(SELF),
      edit,
    });

    expect(done).toEqual({ changed: 2, failed: 0, notReached: [], done: ['webdav'] });
    expect([...store.files.keys()].filter((path) => path.includes(SELF)).sort()).toEqual(ours);
    for (const path of ours) {
      const { backup } = await decodeEnvelope(store.files.get(path)!, key);
      expect(holdsPlans(backup)).toBe(false);
      expect(backup.nodes.some((n) => n.id === 'mine')).toBe(true);
    }
    expect([...store.files].filter(([path]) => path.includes(OTHER))).toEqual(theirs);
  });

  it('one in parts: read with its parts, written again in new parts; one missing a part waits', async () => {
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
      encrypted: true,
      machine: machine(SELF),
      edit,
    });

    // Tried again with the next round: the storage location is not done.
    expect(done).toEqual({ changed: 1, failed: 0, notReached: [{ place: 'webdav' }], done: [] });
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

  // Was a bug: such a file was written back encrypted with the real key. Someone without the key
  // may have put it there, and after that nothing told it from a real one.
  it('one not encrypted in an encrypted storage location loses the list and stays not encrypted', async () => {
    const { key } = await generateKey();
    const store = await storeWith({ [SELF]: [1] });
    await uploadBackup(store, `backups/${SELF}`, backupAt(2), machine(SELF), key);
    const done = await cleanLocationBackups({
      locations: [{ place: 'webdav', store }],
      self: SELF,
      key,
      encrypted: true,
      machine: machine(SELF),
      edit,
    });
    expect(done).toEqual({ changed: 2, failed: 0, notReached: [], done: ['webdav'] });
    const read = (day: number, withKey?: CryptoKey) =>
      decodeEnvelope(store.files.get(`backups/${SELF}/${dayName(day)}.json`)!, withKey);
    const plain = await read(1);
    expect(plain.encrypted).toBe(false);
    expect(holdsPlans(plain.backup)).toBe(false);
    expect(plain.backup.nodes.some((n) => n.id === 'mine')).toBe(true);
    const sealed = await read(2, key);
    expect(sealed.encrypted).toBe(true);
    expect(holdsPlans(sealed.backup)).toBe(false);
  });

  it('without encryption: written as plain as they were', async () => {
    const store = await storeWith({ [SELF]: [1] });
    const done = await cleanLocationBackups({
      locations: [{ place: 'local', store }],
      self: SELF,
      key: undefined,
      encrypted: false,
      machine: machine(SELF),
      edit,
    });
    expect(done.changed).toBe(1);
    const [text] = store.files.values();
    expect(holdsPlans((await decodeEnvelope(text!)).backup)).toBe(false);
  });

  it('one sealed with another key: left as it was, counted; one that cannot be written waits', async () => {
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
      encrypted: true,
      machine: machine(SELF),
      edit: () => undefined,
    });
    // The one with the key of before cannot be opened; the other holds nothing to take.
    expect(sealed).toEqual({ changed: 0, failed: 1, notReached: [], done: ['webdav'] });

    const full = await cleanLocationBackups({
      locations: [{ place: 'server', store: failing }],
      self: SELF,
      key,
      encrypted: true,
      machine: machine(SELF),
      edit,
    });
    // The one sealed with the key of before cannot be changed; the other waits for a write.
    expect(full).toEqual({ changed: 0, failed: 1, notReached: [{ place: 'server' }], done: [] });
    expect(store.files).toEqual(before);
  });

  it('the storage key not here while this device uses encryption: every place waits, nothing written', async () => {
    // Was a bug: each backup counted as one sealed with a key this device does not have, the
    // place as done, and the job ended with the list in them once the key was back.
    const { key } = await generateKey();
    const store = await storeWith({ [SELF]: [1, 2] }, key);
    const before = new Map(store.files);
    const run = (withKey: CryptoKey | undefined, encrypted: boolean) =>
      cleanLocationBackups({
        locations: [{ place: 'webdav', name: 'dav.example', store }],
        self: SELF,
        key: withKey,
        encrypted,
        machine: machine(SELF),
        edit,
      });
    expect(await run(undefined, true)).toEqual({
      changed: 0,
      failed: 0,
      notReached: [{ place: 'webdav', name: 'dav.example' }],
      done: [],
    });
    expect(store.files).toEqual(before);
    // No encryption here: sealed backups are those this device cannot change at all.
    expect(await run(undefined, false)).toEqual({
      changed: 0,
      failed: 2,
      notReached: [],
      done: ['webdav'],
    });
    // The key back: cleaned.
    expect((await run(key, true)).changed).toBe(2);
  });

  it('a backup whose name says another time than it holds: counted, nothing written beside it', async () => {
    const store = await storeWith({ [SELF]: [1] });
    // Renamed by hand, or by a sync program: its name says day 3, it holds day 1.
    const path = `backups/${SELF}/${dayName(1)}.json`;
    const text = store.files.get(path)!;
    store.files.delete(path);
    store.files.set(`backups/${SELF}/${dayName(3)}.json`, text);
    const before = new Map(store.files);
    const done = await cleanLocationBackups({
      locations: [{ place: 'local', store }],
      self: SELF,
      key: undefined,
      encrypted: false,
      machine: machine(SELF),
      edit,
    });
    // Written again under the time it holds, it would be a second one, the old one beside it.
    expect(done).toEqual({ changed: 0, failed: 1, notReached: [], done: ['local'] });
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
      encrypted: false,
      machine: machine(SELF),
      edit,
    });
    expect(done).toEqual({
      changed: 0,
      failed: 0,
      notReached: [{ place: 'webdav', name: 'dav.example' }],
      done: ['local'],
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

describe('a backup in parts written again: its old parts', () => {
  // Was a bug: a delete of the old parts that failed, or a stop after the new file, left them
  // beside the backup. The next run found nothing of the list in it and counted the place as
  // done, so the old parts, which join into the backup as it was, stayed until it rotated out.
  async function inParts() {
    const { key } = await generateKey();
    // A place that takes few bytes a file: every backup goes in parts.
    const store = Object.assign(new MemoryStore(), { fileLimit: async () => 300 });
    await uploadBackup(store, `backups/${SELF}`, backupAt(1), machine(SELF), key);
    await uploadBackup(store, `backups/${OTHER}`, backupAt(1), machine(OTHER), key);
    const parts = () =>
      [...store.files.keys()].filter((path) => path.includes(`${SELF}/${dayName(1)}.part`));
    const before = parts();
    expect(before.length).toBeGreaterThan(1);
    const theirs = [...store.files].filter(([path]) => path.includes(OTHER));
    const run = (on: MemoryStore) =>
      cleanLocationBackups({
        locations: [{ place: 'webdav', store: on }],
        self: SELF,
        key,
        encrypted: true,
        machine: machine(SELF),
        edit,
      });
    /** The parts beside it are exactly those its file names now; other devices' untouched. */
    const onlyNamed = () => {
      const file = `${dayName(1)}.json`;
      const listed = JSON.parse(store.files.get(`backups/${SELF}/${file}`)!) as {
        parts: string[];
      };
      const named = listed.parts.map(
        (digest, index) => `backups/${SELF}/${backupPartName(file, index, digest)}`,
      );
      expect(parts().sort()).toEqual(named.sort());
      expect(before.some((path) => !named.includes(path) && store.files.has(path))).toBe(false);
      expect([...store.files].filter(([path]) => path.includes(OTHER))).toEqual(theirs);
    };
    return { key, store, before, parts, run, onlyNamed };
  }

  it('a delete that fails: the place waits, also in the next run, until they are gone', async () => {
    const { store, before, parts, run, onlyNamed } = await inParts();
    const failing = Object.assign(Object.create(store) as MemoryStore, {
      delete: () => Promise.reject(new Error('gone away')),
    });

    expect(await run(failing)).toEqual({
      changed: 0,
      failed: 0,
      notReached: [{ place: 'webdav' }],
      done: [],
    });
    // Old parts still there beside the new ones.
    expect(before.filter((path) => store.files.has(path)).length).toBeGreaterThan(0);
    expect(parts().length).toBeGreaterThan(before.length);
    // Nothing of the list left in the backup, but its old parts are: not done.
    expect(await run(failing)).toEqual({
      changed: 0,
      failed: 0,
      notReached: [{ place: 'webdav' }],
      done: [],
    });
    expect(await run(store)).toEqual({ changed: 0, failed: 0, notReached: [], done: ['webdav'] });
    onlyNamed();
  });

  it('a stop after the new file, before the old parts went: the next run deletes them', async () => {
    const { key, store, before, run, onlyNamed } = await inParts();
    // Written again without the list; the browser stops before a single delete.
    const stopped = Object.assign(Object.create(store) as MemoryStore, {
      delete: () => Promise.resolve(),
    });
    await uploadBackup(stopped, `backups/${SELF}`, edit(backupAt(1))!, machine(SELF), key);
    expect(before.filter((path) => store.files.has(path)).length).toBeGreaterThan(0);

    expect(await run(store)).toEqual({ changed: 0, failed: 0, notReached: [], done: ['webdav'] });
    onlyNamed();
  });

  it('parts whose backup is gone go too; those of a backup whole now as well', async () => {
    const { key, store, before, run } = await inParts();
    // Fits whole now: written again as one file, its parts not deleted (a stop).
    const roomy = Object.assign(Object.create(store) as MemoryStore, {
      fileLimit: async () => undefined,
      delete: () => Promise.resolve(),
    });
    await uploadBackup(roomy, `backups/${SELF}`, edit(backupAt(1))!, machine(SELF), key);
    // And parts of a backup no longer there (its file went, they stayed).
    const orphan = `backups/${SELF}/${dayName(0)}.part1-${'a'.repeat(12)}.json`;
    store.files.set(orphan, 'x');

    expect(await run(store)).toEqual({ changed: 0, failed: 0, notReached: [], done: ['webdav'] });
    for (const path of [...before, orphan]) expect(store.files.has(path)).toBe(false);
    expect(store.files.has(`backups/${SELF}/${dayName(1)}.json`)).toBe(true);
  });
});

describe('the cleanup jobs, run after every round until done', () => {
  /** The jobs in memory, and a run with storage locations that answer or not. */
  function harness(jobs: CleanupJobs, reachable: Set<LocationKind>) {
    let stored = jobs;
    const logged: unknown[] = [];
    const browserEdits: string[] = [];
    let browserAnswer: 'ok' | 'unreadable' | 'one-failed' = 'ok';
    const deps = (
      places: LocationKind[],
      lists: { id: ListId; private?: boolean }[] = [{ id: PLANS, private: true }],
      setUp: LocationKind[] = places,
    ) => ({
      jobs: () => Promise.resolve(stored),
      editJobs: (change: (now: CleanupJobs) => CleanupJobs) => {
        stored = change(stored);
        return Promise.resolve();
      },
      lists: () => lists,
      places,
      setUp,
      browser: () => {
        browserEdits.push('run');
        if (browserAnswer === 'unreadable') return Promise.reject(new Error('closed'));
        return Promise.resolve({ changed: 2, failed: browserAnswer === 'one-failed' ? 1 : 0 });
      },
      locations: (_edit: unknown, only: readonly LocationKind[]) =>
        Promise.resolve({
          changed: only.filter((p) => reachable.has(p)).length,
          failed: 0,
          notReached: only.filter((p) => !reachable.has(p)).map((place) => ({ place })),
          done: only.filter((p) => reachable.has(p)),
        }),
      log: (kind: string, data?: Record<string, unknown>) => logged.push({ kind, data }),
    });
    return {
      deps,
      jobs: () => stored,
      logged,
      browserEdits,
      failBrowser: (on: boolean | 'one') =>
        (browserAnswer = on === 'one' ? 'one-failed' : on ? 'unreadable' : 'ok'),
    };
  }

  it('a storage location offline waits; online at a later round, the job is done', async () => {
    const reachable = new Set<LocationKind>(['local']);
    const h = harness(requested({}, PLANS, ['local', 'webdav'], 5), reachable);
    const first = await runCleanupJobs(h.deps(['local', 'webdav']));
    expect(first.get(PLANS)).toEqual({
      changed: 3,
      failed: 0,
      notReached: [{ place: 'webdav' }],
    });
    expect(h.jobs()[PLANS]).toEqual({ waiting: ['webdav'], send: 5 });
    reachable.add('webdav');
    await runCleanupJobs(h.deps(['local', 'webdav']));
    expect(h.jobs()[PLANS]).toEqual({ send: 5 });
    // Nothing waits: the next round does nothing.
    const again = await runCleanupJobs(h.deps(['local', 'webdav']));
    expect(again.size).toBe(0);
    expect(h.browserEdits).toHaveLength(1);
    // Counts only.
    expect(JSON.stringify(h.logged)).not.toMatch(/list-plans/);
  });

  it('two storage locations, one away: the other is cleaned and leaves the job at once; the one away finishes later', async () => {
    const reachable = new Set<LocationKind>(['webdav']);
    const h = harness(requested({}, PLANS, ['webdav', 'server'], 5), reachable);
    // The server is slow to answer: WebDAV is out of the job before it answers.
    let answer: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => (answer = resolve));
    const deps = h.deps(['webdav', 'server']);
    const looked: LocationKind[][] = [];
    const run = runCleanupJobs({
      ...deps,
      locations: async (edit, only) => {
        looked.push([...only]);
        if (only.includes('server')) await slow;
        return deps.locations(edit, only);
      },
    });
    await vi.waitFor(() => expect(looked).toEqual([['webdav'], ['server']]));
    expect(h.jobs()[PLANS]).toEqual({ waiting: ['server'], send: 5 });
    answer();
    expect((await run).get(PLANS)?.notReached).toEqual([{ place: 'server' }]);
    expect(h.jobs()[PLANS]).toEqual({ waiting: ['server'], send: 5 });
    // Back: the server's part of a round worked, and that run finishes the job.
    reachable.add('server');
    await runCleanupJobs({ ...h.deps(['webdav', 'server']), at: ['server'] });
    expect(h.jobs()[PLANS]).toEqual({ send: 5 });
  });

  it('a run for one storage location leaves the others waiting and looks at nothing else', async () => {
    const h = harness(
      requested({}, PLANS, ['local', 'webdav'], 5),
      new Set<LocationKind>(['local', 'webdav']),
    );
    const looked: LocationKind[][] = [];
    const deps = h.deps(['local', 'webdav']);
    await runCleanupJobs({
      ...deps,
      at: ['webdav'],
      locations: (edit, only) => {
        looked.push([...only]);
        return deps.locations(edit, only);
      },
    });
    expect(looked).toEqual([['webdav']]);
    // The browser's backups go with any run while they wait.
    expect(h.jobs()[PLANS]).toEqual({ waiting: ['local'], send: 5 });
    // Nothing of the job for this location: nothing runs, nothing is logged.
    const logged = h.logged.length;
    expect((await runCleanupJobs({ ...h.deps(['local', 'webdav']), at: ['server'] })).size).toBe(0);
    expect(h.logged).toHaveLength(logged);
    expect(h.browserEdits).toHaveLength(1);
  });

  it('two runs one after the other: what both changed, and what waits after the later one', () => {
    const other = listId('list-other');
    const first = new Map([
      [PLANS, { changed: 2, failed: 1, notReached: [{ place: 'server' as const }] }],
      [other, { changed: 1, failed: 0, notReached: [] }],
    ]);
    const then = new Map([[PLANS, { changed: 1, failed: 0, notReached: [] }]]);
    expect(laterRun(first, then)).toEqual(
      new Map([
        [PLANS, { changed: 3, failed: 1, notReached: [] }],
        [other, { changed: 1, failed: 0, notReached: [] }],
      ]),
    );
  });

  it("the browser's backups not readable: they wait for the next round", async () => {
    const h = harness(requested({}, PLANS, [], 5), new Set());
    h.failBrowser(true);
    await runCleanupJobs(h.deps([]));
    expect(h.jobs()[PLANS]?.browser).toBe(true);
    h.failBrowser(false);
    await runCleanupJobs(h.deps([]));
    expect(h.jobs()[PLANS]?.browser).toBeUndefined();
  });

  it("one of the browser's backups could not be written: they wait, and are tried again", async () => {
    const h = harness(requested({}, PLANS, [], 5), new Set());
    h.failBrowser('one');
    const done = await runCleanupJobs(h.deps([]));
    // Not done: the one not written still holds the list.
    expect(done.get(PLANS)?.notReached).toEqual([{ place: 'browser' }]);
    expect(h.jobs()[PLANS]?.browser).toBe(true);
    h.failBrowser(false);
    await runCleanupJobs(h.deps([]));
    expect(h.jobs()[PLANS]?.browser).toBeUndefined();
  });

  it('a storage location removed drops out; a list made public drops its job', async () => {
    const h = harness(requested({}, PLANS, ['local', 'webdav'], 5), new Set());
    await runCleanupJobs(h.deps(['local']));
    expect(h.jobs()[PLANS]?.waiting).toEqual(['local']);
    await runCleanupJobs(h.deps(['local'], [{ id: PLANS, private: false }]));
    expect(h.jobs()).toEqual({});
  });

  it("a list made public while the run reads its jobs: the browser's backups keep it", async () => {
    const h = harness(requested({}, PLANS, ['local'], 5), new Set(['local']));
    const lists = [{ id: PLANS, private: true }];
    const deps = h.deps(['local'], lists);
    const looked: LocationKind[][] = [];
    await runCleanupJobs({
      ...deps,
      jobs: () => {
        lists[0] = { id: PLANS, private: false };
        return deps.jobs();
      },
      locations: (edit, only) => {
        looked.push([...only]);
        return deps.locations(edit, only);
      },
    });
    expect(h.browserEdits).toEqual([]);
    expect(looked).toEqual([]);
  });

  it('a list made public while the run cleans: the places after that keep it', async () => {
    const h = harness(requested({}, PLANS, ['local', 'webdav'], 5), new Set(['local', 'webdav']));
    const lists = [{ id: PLANS, private: true }];
    const deps = h.deps(['local', 'webdav'], lists);
    const looked: LocationKind[][] = [];
    await runCleanupJobs({
      ...deps,
      locations: (edit, only) => {
        looked.push([...only]);
        // Made public here while the first place is being cleaned.
        lists[0] = { id: PLANS, private: false };
        return deps.locations(edit, only);
      },
    });
    expect(looked).toEqual([['local']]);
    await runCleanupJobs(h.deps(['local', 'webdav'], lists));
    expect(h.jobs()).toEqual({});
  });

  it('a storage location switched off waits, untouched, until it is on again', async () => {
    // Was a bug: switched off while it waited, it dropped out of the job for good, and its
    // backups of this device kept the list without a word.
    const reachable = new Set<LocationKind>(['local', 'webdav']);
    const h = harness(requested({}, PLANS, ['local', 'webdav'], 5), reachable);
    const looked: LocationKind[][] = [];
    const off = h.deps(['local'], undefined, ['local', 'webdav']);
    await runCleanupJobs({
      ...off,
      locations: (edit, only) => {
        looked.push([...only]);
        return off.locations(edit, only);
      },
    });
    expect(looked).toEqual([['local']]);
    expect(h.jobs()[PLANS]?.waiting).toEqual(['webdav']);
    await runCleanupJobs(h.deps(['local', 'webdav']));
    expect(h.jobs()[PLANS]).toEqual({ send: 5 });
  });

  it('a list deleted or left here: the backups that wait are still cleaned of it', async () => {
    // Was a bug: the job went with the list, and a storage location that was away kept it.
    const reachable = new Set<LocationKind>();
    const h = harness(requested({}, PLANS, ['webdav'], 5), reachable);
    h.failBrowser(true);
    await runCleanupJobs(h.deps(['webdav'], []));
    // The request cannot go out any more; what waits stays.
    expect(h.jobs()[PLANS]).toEqual({ waiting: ['webdav'], browser: true });
    reachable.add('webdav');
    h.failBrowser(false);
    const done = await runCleanupJobs(h.deps(['webdav'], []));
    expect(done.get(PLANS)).toEqual({ changed: 3, failed: 0, notReached: [] });
    expect(h.jobs()).toEqual({});
  });

  it('the storage locations cannot be looked at all: every one of them waits', async () => {
    const h = harness(requested({}, PLANS, ['server'], 5), new Set());
    const deps = { ...h.deps(['server']), locations: () => Promise.reject(new Error('no id')) };
    const done = await runCleanupJobs(deps);
    expect(done.get(PLANS)?.notReached).toEqual([{ place: 'server' }]);
    expect(h.jobs()[PLANS]?.waiting).toEqual(['server']);
  });

  it('only one list: the others wait for their round', async () => {
    const other = listId('list-other');
    const h = harness({ ...requested({}, PLANS, [], 5), [other]: { browser: true } }, new Set());
    const lists = [
      { id: PLANS, private: true },
      { id: other, private: true },
    ];
    const done = await runCleanupJobs({ ...h.deps([], lists), only: PLANS });
    expect([...done.keys()]).toEqual([PLANS]);
    expect(h.jobs()[other]).toEqual({ browser: true });
  });

  it('only the storage locations asked for are looked at', async () => {
    const local = await storeWith({ [SELF]: [1] });
    const dav = await storeWith({ [SELF]: [1] });
    const done = await cleanLocationBackups({
      locations: [
        { place: 'local', store: local },
        { place: 'webdav', store: dav },
      ],
      only: ['webdav'],
      self: SELF,
      key: undefined,
      encrypted: false,
      machine: machine(SELF),
      edit,
    });
    expect(done).toEqual({ changed: 1, failed: 0, notReached: [], done: ['webdav'] });
    const [text] = local.files.values();
    expect(holdsPlans((await decodeEnvelope(text!)).backup)).toBe(true);
  });
});

describe('what a request counts', () => {
  it('every run since it began, also a round that took up its job; never less than its own', () => {
    const before = { changed: 4, failed: 1 };
    // A round's run cleaned one, the request's own run then found nothing left.
    expect(
      cleanedBy(before, addCounts(before, { changed: 1, failed: 0 }), { changed: 0, failed: 0 }),
    ).toEqual({ changed: 1, failed: 0 });
    // Only its own run.
    expect(
      cleanedBy(before, addCounts(before, { changed: 2, failed: 1 }), { changed: 2, failed: 1 }),
    ).toEqual({ changed: 2, failed: 1 });
    // Counts that went back (the sync engine started anew): its own run.
    expect(cleanedBy(before, { changed: 0, failed: 0 }, { changed: 1, failed: 0 })).toEqual({
      changed: 1,
      failed: 0,
    });
    expect(addCounts(undefined, { changed: 1, failed: 2 })).toEqual({ changed: 1, failed: 2 });
  });
});

describe('the jobs in the browser’s storage', () => {
  beforeEach(() => fakeBrowser.reset());

  it('asked for, sent, and a request from elsewhere taken up once; only for a private list', async () => {
    const lists = [{ id: PLANS, private: true }];
    const stored = storedCleanups({
      places: () => Promise.resolve(['server' as const]),
      lists: () => lists,
    });
    await stored.request(PLANS, 5);
    expect(await stored.toSend(PLANS)).toBe(5);
    await stored.sent(PLANS, 5, 'h1');
    expect(await stored.toSend(PLANS)).toBeUndefined();
    // Its own request, read back: not taken up again.
    await stored.edit((now) => afterRun(now, PLANS, { browser: true, places: ['server'] }));
    await stored.seen(PLANS, 'h1', true);
    expect(await stored.jobs()).toEqual({ [PLANS]: { seen: 'h1' } });
    await stored.seen(PLANS, 'h2', true);
    expect((await stored.jobs())[PLANS]).toEqual({
      waiting: ['server'],
      browser: true,
      seen: 'h2',
    });
    // A list that is not here takes nothing up and sends nothing.
    const other = listId('list-other');
    await stored.seen(other, 'h3', true);
    expect((await stored.jobs())[other]).toBeUndefined();
    lists[0] = { id: PLANS, private: false };
    await stored.request(PLANS, 9);
    expect(await stored.toSend(PLANS)).toBeUndefined();
  });

  it('a request read while the list is public here is noted: a later plain "Make private" cleans nothing', async () => {
    // Was a bug: asked for during an earlier private time and read here only while the list
    // was public, it was taken up once the list was private here again.
    const lists = [{ id: PLANS, private: false }];
    const stored = storedCleanups({
      places: () => Promise.resolve(['server' as const]),
      lists: () => lists,
    });
    // Private in the round that read it, public by now: noted.
    await stored.seen(PLANS, 'h1', true);
    expect(await stored.jobs()).toEqual({ [PLANS]: { seen: 'h1' } });
    lists[0] = { id: PLANS, private: true };
    await stored.seen(PLANS, 'h1', true);
    expect(await stored.jobs()).toEqual({ [PLANS]: { seen: 'h1' } });
    // Read in a round where the list was public, made private (plainly) while it ran: noted.
    await stored.seen(PLANS, 'h2', false);
    expect(await stored.jobs()).toEqual({ [PLANS]: { seen: 'h2' } });
    // A request asked for in this private time: taken up.
    await stored.seen(PLANS, 'h3', true);
    expect((await stored.jobs())[PLANS]).toEqual({
      waiting: ['server'],
      browser: true,
      seen: 'h3',
    });
  });

  it('a change that changes nothing writes nothing', async () => {
    const stored = storedCleanups({ places: () => Promise.resolve([]), lists: () => [] });
    await stored.request(PLANS, 5);
    const before = await backupCleanupsSetting.getValue();
    await stored.edit((now) => ({ ...now }));
    expect(await backupCleanupsSetting.getValue()).toBe(before);
  });
});
