/**
 * Adding a backup, or an own export, with windows of a list that is not active on this device:
 * they stay in their list, never copied into another one, and the notice says what to do.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { BackupData } from '../backup';
import { t } from '../i18n';
import { generateKey } from '../sync/format';
import { keyStore } from '../sync/keystore';
import type { ListStatus } from '../settings';
import { listId } from '../tree/test-tree';
import { ROOT_ID, type ListId } from '../tree/types';
import { crashable, syncAll } from './test-crash';
import { countedPlace } from './test-background';

const t18n = t.background;
const [WORK, HOME, DIARY] = [listId('work'), listId('home'), listId('diary')];
let run = 0;

beforeEach(() => fakeBrowser.reset());

/** "work" (the default) with one window, "home" and the private "diary" with two each. */
async function setup() {
  const info = (id: ListId, name: string) => ({ id, name, archiveSize: 50, updatedAt: 1 });
  const device = await crashable(
    `import-${++run}`,
    [info(WORK, 'Work'), info(HOME, 'Home'), { ...info(DIARY, 'Diary'), private: true }],
    [],
  );
  const { key } = await generateKey();
  // The import opens what is sealed in a backup with the keys of the browser's own store.
  for (const store of [keyStore(), keyStore(device.kept.name)]) await store.saveListKey(DIARY, key);
  await device.addWindow('desk', WORK, ['mail']);
  await device.addWindow('trip', HOME, ['hotel', 'train']);
  await device.addWindow('garden', HOME, ['seeds']);
  await device.addWindow('may', DIARY, ['first']);
  const notices = () =>
    device.bg.views.flatMap((m) => (m.type === 'notice' ? [m.message] : [])).at(-1) ?? '';
  return {
    device,
    notice: notices,
    status: (id: ListId, status: ListStatus) =>
      device.as(async () => {
        await device.bg.lists.chooseStatus(id, status);
        await device.bg.commit.inQueueAsync(() => device.bg.lists.applyListStatus());
        await device.bg.settle();
      }),
    /** A backup as the device makes it, added as "Automatic backups" → "Add" does. */
    backup: () => device.as(() => device.bg.commit.backup({ pinned: true })),
    add: () =>
      device.as(async () => {
        const [newest] = await device.bg.store.listBackups();
        await device.bg.fromView({ type: 'restore-backup', id: newest!.id });
      }),
    data: () => device.as(async () => structuredClone(await device.bg.lists.backupData())),
    import: (data: BackupData, target: ListId | 'keep', replace = false) =>
      device.as(() =>
        device.bg.fromView({
          type: 'import',
          data: structuredClone(data),
          target,
          keys: [],
          ...(replace ? { replace } : {}),
        }),
      ),
    names: (id: ListId) =>
      device
        .tree()
        .root.children.map((top) => device.tree().require(top))
        .flatMap((node) => (node.type === 'window' && node.listId === id ? [node.name] : []))
        .sort(),
  };
}

describe('windows of a list that is not active here', () => {
  for (const status of ['unloaded', 'passive'] as const) {
    it(`"Add": no copies in the default list, and the notice names the list (${status})`, async () => {
      const s = await setup();
      await s.status(HOME, status);
      await s.backup();
      await s.add();
      expect(s.names(WORK)).toEqual(['desk']);
      expect(s.names(HOME)).toEqual([]);
      expect(s.notice()).toContain(t.background.entriesNotActive(2, 'Home'));
      expect(s.notice()).toContain(t.background.notActiveNext(['Home']));
      // Its own entries are as they were.
      await s.status(HOME, 'active');
      expect(s.names(HOME)).toEqual(['garden', 'trip']);
    });
  }

  it('a deleted window comes back the way the notice says: active, then added again', async () => {
    const s = await setup();
    await s.backup();
    await s.device.edit((tree) => tree.remove('trip'));
    await s.status(HOME, 'unloaded');
    await s.add();
    expect(s.names(WORK)).toEqual(['desk']);
    await s.status(HOME, 'active');
    expect(s.names(HOME)).toEqual(['garden']);
    // Not the newest any more: setting the status may have made another one.
    const first = (await s.device.bg.store.listBackups()).at(-1)!;
    await s.device.as(() => s.device.bg.fromView({ type: 'restore-backup', id: first.id }));
    expect(s.names(HOME)).toEqual(['garden', 'trip']);
    expect(s.names(WORK)).toEqual(['desk']);
    expect(s.notice()).not.toContain(t.background.notActiveNext(['Home']));
  });

  it('a private list not active here: left out as before, its name not in the notice', async () => {
    const s = await setup();
    await s.status(DIARY, 'unloaded');
    await s.status(HOME, 'unloaded');
    await s.backup();
    await s.add();
    expect(s.names(WORK)).toEqual(['desk']);
    expect(s.notice()).toContain(t.background.privateEntriesLeft(1));
    expect(s.notice()).toContain(t.background.entriesNotActive(2, 'Home'));
    expect(s.notice()).not.toContain('Diary');
  });

  it('a list chosen for the import still takes them', async () => {
    const s = await setup();
    const data = await s.data();
    await s.status(HOME, 'unloaded');
    await s.import(data, WORK);
    expect(s.names(WORK)).toEqual(['desk', 'garden', 'trip']);
  });

  it('"Replace" with the own export: the others are replaced, this list keeps its entries', async () => {
    const s = await setup();
    await s.status(HOME, 'unloaded');
    const data = await s.data();
    await s.device.edit((tree) => tree.remove('desk'));
    await s.import(data, 'keep', true);
    expect(s.names(WORK)).toEqual(['desk']);
    expect(s.notice()).toContain(t.background.entriesNotActive(2, 'Home'));
    await s.status(HOME, 'active');
    expect(s.names(HOME)).toEqual(['garden', 'trip']);
  });

  it('"Replace" when nothing of the file can go in deletes nothing', async () => {
    for (const id of [HOME, DIARY]) {
      const s = await setup();
      const data = await s.data();
      // The file as if made with this list alone.
      const top = data.nodes.find((node) => node.id === ROOT_ID)!;
      const others = new Set(
        data.nodes.flatMap((node) =>
          node.parentId === ROOT_ID && node.listId !== id ? [node.id, ...node.children] : [],
        ),
      );
      data.nodes = data.nodes.filter((node) => !others.has(node.id));
      top.children = top.children.filter((child) => !others.has(child));
      if (id === HOME) data.sealed = [];
      await s.status(id, 'unloaded');
      await s.import(data, 'keep', true);
      expect(s.names(WORK), id).toEqual(['desk']);
      expect(s.notice(), id).toContain(t.background.replaceNotActive);
    }
  });
});

/** A device with "home", and a new one that has it from the storage location, not loaded. */
async function newDevice({ secret = false } = {}) {
  const place = countedPlace();
  const own = (name: string) => ({
    ...{ id: listId(`own-${name}`), name, archiveSize: 50, updatedAt: 1 },
  });
  const home = { id: HOME, name: 'Home', archiveSize: 50, updatedAt: 1 };
  const old = await crashable(
    `old-${++run}`,
    [own('old'), { ...home, ...(secret ? { private: true } : {}) }],
    [place],
  );
  const fresh = await crashable(`new-${run}`, [own('new')], [place]);
  if (secret) {
    const { key } = await generateKey();
    for (const store of [keyStore(), keyStore(old.kept.name), keyStore(fresh.kept.name)]) {
      await store.saveListKey(HOME, key);
    }
  }
  await old.addWindow('trip', HOME, ['hotel', 'train']);
  await syncAll(old, fresh);
  const data = await old.as(async () => structuredClone(await old.bg.lists.backupData()));
  /** The rounds asked for at once: each ends when the test says so. */
  const asked: (() => void)[] = [];
  const watch = () => {
    fresh.bg.syncNow.run = () => new Promise<void>((done) => asked.push(done));
  };
  watch();
  const settle = () => fresh.as(() => fresh.bg.settle());
  return {
    ...{ old, fresh, asked, watch },
    choose: (status: ListStatus) =>
      fresh.as(async () => {
        await fresh.bg.lists.chooseStatus(HOME, status);
        await fresh.bg.commit.inQueueAsync(() => fresh.bg.lists.applyListStatus());
        await fresh.bg.settle();
      }),
    /** The rounds asked for ended, whatever they did. */
    async roundsEnd() {
      for (const done of asked.splice(0)) done();
      await settle();
      await new Promise((done) => setTimeout(done, 20));
    },
    add: (target: ListId | 'keep' = 'keep', replace = false) =>
      fresh.as(() =>
        fresh.bg.fromView({
          type: 'import',
          data: structuredClone(data),
          target,
          keys: [],
          ...(replace ? { replace } : {}),
        }),
      ),
    notice: () =>
      fresh.bg.views.flatMap((m) => (m.type === 'notice' ? [m.message] : [])).at(-1) ?? '',
    windows: (device = fresh) =>
      device
        .tree()
        .childrenOf('root')
        .filter((node) => node.listId === HOME).length,
  };
}

describe('windows of a list just set to active, before a round has loaded it', () => {
  it('stay out until it is loaded; added again then, every window is there once', async () => {
    const t = await newDevice();
    await t.choose('active');
    // Asked for at once, not only half a minute later.
    expect(t.asked).toHaveLength(1);
    await t.add();
    expect(t.windows()).toBe(0);
    expect(t.notice()).toContain(t18n.entriesNotActive(1, 'Home'));
    expect(t.notice()).toContain(t18n.stillLoadingNext(['Home']));
    expect(t.notice()).not.toContain(t18n.notActiveNext(['Home']));
    // One round is on its way already: no second one.
    expect(t.asked).toHaveLength(1);
    await t.fresh.round();
    await t.roundsEnd();
    await t.add();
    await syncAll(t.old, t.fresh);
    expect([t.windows(), t.windows(t.old)]).toEqual([1, 1]);
    expect(t.notice()).not.toContain(t18n.stillLoadingNext(['Home']));
  });

  it('arrived in this round and not loaded: left out by its status alone', async () => {
    const t = await newDevice();
    expect(t.fresh.bg.lists.parked.has(HOME)).toBe(false);
    await t.add();
    expect(t.windows()).toBe(0);
    expect(t.notice()).toContain(t18n.notActiveNext(['Home']));
  });

  it('the same for a list that was read only here before', async () => {
    const t = await newDevice();
    await t.choose('passive');
    await t.fresh.round();
    await t.choose('active');
    await t.add();
    expect(t.windows()).toBe(0);
    await syncAll(t.old, t.fresh);
    await t.add();
    await syncAll(t.old, t.fresh);
    expect([t.windows(), t.windows(t.old)]).toEqual([1, 1]);
  });

  it('a private one is only counted, its name not said', async () => {
    const t = await newDevice({ secret: true });
    await t.choose('active');
    await t.add();
    expect(t.windows()).toBe(0);
    expect(t.notice()).toContain(t18n.privateEntriesLeft(1));
    expect(t.notice()).not.toContain('Home');
    await t.fresh.round();
    await t.add();
    expect(t.windows()).toBe(1);
  });

  for (const secret of [false, true]) {
    it(`a round that could not load it: added all the same (${secret ? 'private' : 'normal'})`, async () => {
      const t = await newDevice({ secret });
      await t.choose('active');
      // The storage location is away, or no longer set up: the round ends, nothing was read.
      await t.roundsEnd();
      await t.add();
      expect(t.windows()).toBe(1);
    });
  }

  it('a restart in between: asked for again, and it does not stay locked out', async () => {
    const t = await newDevice();
    await t.choose('active');
    await t.roundsEnd();
    await t.fresh.wake();
    t.watch();
    await t.add();
    expect(t.windows()).toBe(0);
    expect(t.asked).toHaveLength(1);
    await t.roundsEnd();
    await t.add();
    expect(t.windows()).toBe(1);
  });

  it('a list chosen for the import takes them at once', async () => {
    const t = await newDevice();
    await t.choose('active');
    await t.add(HOME);
    expect(t.windows()).toBe(1);
  });

  it('"Replace" deletes nothing when all of it is still being loaded', async () => {
    const t = await newDevice();
    await t.fresh.addWindow('mine', listId('own-new'), ['here']);
    await t.choose('active');
    await t.add('keep', true);
    expect(t.fresh.in(listId('own-new'))).toEqual(['here', 'mine']);
    expect(t.notice()).toContain(t18n.replaceNotActive);
  });

  it('a list made here and never synced takes them at once', async () => {
    const t = await newDevice();
    const id = listId('made-here');
    await t.fresh.as(() =>
      t.fresh.bg.lists.editLists((now) => [...now, { id, name: 'Made', archiveSize: 50 }]),
    );
    const data = await t.fresh.as(async () => {
      await t.fresh.bg.settle();
      return structuredClone(await t.fresh.bg.lists.backupData());
    });
    data.nodes = [
      { id: 'root', type: 'root', parentId: null, children: ['w'] },
      {
        ...{ id: 'w', type: 'window', parentId: 'root', children: [], name: 'w' },
        ...{ chromeWindowId: null, createdAt: 0, listId: id },
      },
    ] as BackupData['nodes'];
    await t.fresh.as(() => t.fresh.bg.fromView({ type: 'import', data, target: 'keep', keys: [] }));
    expect(t.fresh.in(id)).toHaveLength(1);
  });
});
