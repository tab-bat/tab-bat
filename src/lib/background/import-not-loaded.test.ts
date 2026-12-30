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
import { crashable } from './test-crash';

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
      expect(s.notice()).toContain(t.background.notActiveNext(1));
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
    expect(s.notice()).not.toContain(t.background.notActiveNext(1));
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
