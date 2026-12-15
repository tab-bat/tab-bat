import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { createBackup, type BackupData } from '../backup';
import type { UpgradeCopy } from '../storage/db';
import { MAIN_LIST, ROOT_ID, type TreeNode } from '../tree/types';
import { persisted, testBackground } from './test-background';
import {
  backupBeforeUpdate,
  backupUpgradeCopies,
  beforeUpdate,
  LAST_WRITES_MS,
  UPDATE_BACKUP_MS,
  upgradeCopiesOf,
  type BeforeUpdateDeps,
} from './update-backup';

afterEach(() => {
  vi.useRealTimers();
  fakeBrowser.reset();
});

const someBackup = (): BackupData => createBackup([], 1);

/** The steps in the order they happened, and the log. */
function recorder(backup: BeforeUpdateDeps['backup']) {
  const steps: string[] = [];
  const logged: { kind: string; data?: Record<string, unknown> }[] = [];
  const deps: BeforeUpdateDeps = {
    backup: (version) => {
      steps.push(`backup ${version}`);
      return backup(version);
    },
    reload: () => steps.push('reload'),
    log: (kind, data) => logged.push({ kind, data }),
    flushLog: () => {
      steps.push('log saved');
      return Promise.resolve();
    },
    markTreeWindow: () => {
      steps.push('tree window noted');
      return Promise.resolve();
    },
  };
  return { steps, logged, deps };
}

describe('before an update', () => {
  it('makes the backup named after the coming version, saves the log, then reloads', async () => {
    const { steps, logged, deps } = recorder(() => Promise.resolve(someBackup()));
    await beforeUpdate(deps)('0.49.0');
    expect(steps).toEqual(['backup 0.49.0', 'log saved', 'tree window noted', 'reload']);
    expect(logged).toEqual([{ kind: 'update-backup', data: { version: '0.49.0', stored: true } }]);
  });

  it('an empty tree: nothing to keep, and the update comes', async () => {
    const { steps, logged, deps } = recorder(() => Promise.resolve(undefined));
    await beforeUpdate(deps)('0.49.0');
    expect(steps.at(-1)).toBe('reload');
    expect(logged[0]?.data).toEqual({ version: '0.49.0', stored: false });
  });

  it('a backup that fails still reloads, and the log says why', async () => {
    const { steps, logged, deps } = recorder(() => Promise.reject(new Error('disk full')));
    await beforeUpdate(deps)('0.49.0');
    expect(steps).toEqual(['backup 0.49.0', 'log saved', 'tree window noted', 'reload']);
    expect(logged).toEqual([
      // The kind of error only: its text may name what is private (`errorForLog`).
      { kind: 'update-backup-error', data: { version: '0.49.0', message: 'Error' } },
    ]);
  });

  it('a backup that throws at once still reloads', async () => {
    const { steps, deps } = recorder(() => {
      throw new Error('no store');
    });
    await beforeUpdate(deps)('0.49.0');
    expect(steps.at(-1)).toBe('reload');
  });

  it('a backup that does not finish: the update comes once the time is up', async () => {
    vi.useFakeTimers();
    const { steps, logged, deps } = recorder(() => new Promise(() => undefined));
    const done = beforeUpdate(deps)('0.49.0');
    await vi.advanceTimersByTimeAsync(UPDATE_BACKUP_MS - 1);
    expect(steps).not.toContain('reload');
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(steps.at(-1)).toBe('reload');
    expect(logged).toEqual([
      { kind: 'update-backup-timeout', data: { version: '0.49.0', ms: UPDATE_BACKUP_MS } },
    ]);
  });

  it('a log or a note of the tree window that cannot be saved, or hangs, does not hold the update up', async () => {
    vi.useFakeTimers();
    const failing = recorder(() => Promise.resolve(someBackup()));
    failing.deps.flushLog = () => Promise.reject(new Error('quota'));
    failing.deps.markTreeWindow = () => Promise.reject(new Error('quota'));
    await beforeUpdate(failing.deps)('1.0.1');
    expect(failing.steps.at(-1)).toBe('reload');
    const noting = recorder(() => Promise.resolve(someBackup()));
    noting.deps.markTreeWindow = () => new Promise(() => undefined);
    const noted = beforeUpdate({ ...noting.deps, limitMs: 50, lastWritesMs: 50 })('1.0.1');
    await vi.advanceTimersByTimeAsync(50);
    await noted;
    expect(noting.steps.at(-1)).toBe('reload');
    const hanging = recorder(() => Promise.resolve(someBackup()));
    hanging.deps.flushLog = () => new Promise(() => undefined);
    const done = beforeUpdate({ ...hanging.deps, limitMs: 50, lastWritesMs: 50 })('1.0.1');
    await vi.advanceTimersByTimeAsync(50);
    await done;
    expect(hanging.steps.at(-1)).toBe('reload');
  });

  it('a backup past its limit still leaves the note of the tree window and the log their time', async () => {
    vi.useFakeTimers();
    const { steps, deps } = recorder(() => new Promise(() => undefined));
    let noted = false;
    deps.markTreeWindow = () =>
      new Promise((resolve) =>
        setTimeout(() => {
          noted = true;
          resolve();
        }, LAST_WRITES_MS / 2),
      );
    const done = beforeUpdate(deps)('0.49.0');
    await vi.advanceTimersByTimeAsync(UPDATE_BACKUP_MS);
    expect(steps).not.toContain('reload');
    await vi.advanceTimersByTimeAsync(LAST_WRITES_MS / 2);
    await done;
    expect(noted).toBe(true);
    expect(steps).toEqual(['backup 0.49.0', 'log saved', 'reload']);
  });

  it('asked twice (two events, a build noticed twice): one backup, one reload', async () => {
    const { steps, deps } = recorder(() => Promise.resolve(someBackup()));
    const update = beforeUpdate(deps);
    await Promise.all([update('0.49.0'), update('0.49.1')]);
    expect(steps.filter((step) => step.startsWith('backup'))).toEqual(['backup 0.49.0']);
    expect(steps.filter((step) => step === 'reload')).toHaveLength(1);
  });

  it('a version that is no version is named as unknown', async () => {
    for (const version of [undefined, '', '1.0; drop', 'x'.repeat(50), 7, '__proto__']) {
      const { steps, deps } = recorder(() => Promise.resolve(someBackup()));
      await beforeUpdate(deps)(version);
      expect(steps[0]).toBe('backup ');
    }
  });

  it('through the queue: a pinned backup, listed as made before the update', async () => {
    const t = await testBackground();
    t.commit.enqueue(() => {
      t.state.sync.tree.insert(
        { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 },
        ROOT_ID,
      );
    });
    await t.settle();
    const reloads: number[] = [];
    await beforeUpdate({
      backup: backupBeforeUpdate(t.commit),
      reload: () => reloads.push(1),
      log: t.log,
      flushLog: () => Promise.resolve(),
      markTreeWindow: () => Promise.resolve(),
    })('0.49.0');
    expect(reloads).toEqual([1]);
    const update = (await t.store.listBackups()).find((info) => info.beforeUpdate === '0.49.0');
    expect(update?.pinnedUntil).toBeGreaterThan(update!.createdAt);
    expect(update?.windows).toBe(1);
  });
});

/** A copy as the database's upgrade keeps it. */
function copyOf(id: number | undefined, nodes: TreeNode[]): UpgradeCopy {
  return { ...(id !== undefined ? { id } : {}), fromVersion: 4, createdAt: 5, nodes, parked: [] };
}

const root = (children: string[]): TreeNode =>
  ({ id: ROOT_ID, type: 'root', parentId: null, children }) as TreeNode;
const window = (id: string): TreeNode =>
  ({
    id,
    type: 'window',
    parentId: ROOT_ID,
    children: [],
    chromeWindowId: null,
    createdAt: 0,
  }) as TreeNode;

describe('the data kept before an upgrade of the database', () => {
  it('becomes a backup, and the copy goes with the same write', async () => {
    const kept: [number, BackupData][] = [];
    const logged: string[] = [];
    await backupUpgradeCopies({
      copies: () => Promise.resolve([copyOf(3, [root(['w']), window('w')])]),
      backupOf: (nodes, createdAt) => Promise.resolve(createBackup(nodes, createdAt)),
      keep: (id, data) => {
        kept.push([id, data]);
        return Promise.resolve();
      },
      log: (kind) => logged.push(kind),
      now: () => 99,
    });
    expect(kept.map(([id, data]) => [id, data.createdAt, data.nodes.length])).toEqual([[3, 5, 2]]);
    expect(logged).toEqual(['upgrade-backup']);
  });

  it('one that fails stays for the next start; the others go on', async () => {
    const kept: number[] = [];
    const logged: string[] = [];
    await backupUpgradeCopies({
      copies: () =>
        Promise.resolve([
          copyOf(1, [root([])]),
          copyOf(undefined, [root([])]),
          { ...copyOf(2, [root([])]), createdAt: -1 },
        ]),
      backupOf: (nodes, createdAt) =>
        createdAt === 5
          ? Promise.reject(new Error('no key store'))
          : Promise.resolve(createBackup(nodes, createdAt)),
      keep: (id, data) => {
        kept.push(id, data.createdAt);
        return Promise.resolve();
      },
      log: (kind) => logged.push(kind),
      now: () => 99,
    });
    // The first failed; the one without an id is not touched; a time that is none is now.
    expect(kept).toEqual([2, 99]);
    expect(logged).toEqual(['upgrade-backup-error', 'upgrade-backup']);
  });

  it('from an older database to the backups list, and restored from there', async () => {
    // The database as version 4 left it, under the name the test background opens.
    const kept = persisted('upgraded', [{ id: MAIN_LIST, name: 'Main', archiveSize: 50 }]);
    const old = await openDB(`test-background-${kept.name}`, 4, {
      upgrade(db) {
        db.createObjectStore('nodes', { keyPath: 'id' });
        db.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
        db.createObjectStore('parked', { keyPath: 'listId' });
        db.createObjectStore('backupInfo', { keyPath: 'id' });
      },
    });
    await old.put('nodes', root(['w']));
    await old.put('nodes', { ...window('w'), name: 'Before' });
    old.close();
    const t = await testBackground({ persisted: kept });
    expect(await t.store.upgradeCopies()).toHaveLength(1);
    await backupUpgradeCopies(upgradeCopiesOf(t.store, t.lists, () => 20, '0.49.0', t.log));
    expect(await t.store.upgradeCopies()).toEqual([]);
    const [backup] = await t.store.listBackups();
    expect(backup).toMatchObject({ beforeUpdate: '0.49.0', windows: 1 });
    expect(backup?.pinnedUntil).toBeGreaterThan(backup!.createdAt);
    // The tree as a migration that lost the window left it (empty): the backup brings it back.
    expect(t.state.sync.tree.root.children).toEqual([]);
    await t.fromView({ type: 'restore-backup', id: backup!.id });
    const names = [...t.state.sync.tree.all()].flatMap((node) =>
      node.type === 'window' && node.name ? [node.name] : [],
    );
    expect(names).toEqual(['Before']);
  });
});
