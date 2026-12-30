import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { createBackup } from '../backup';
import { Tree } from '../tree/tree';
import { parkList, unparkList } from '../tree/lists';
import { ROOT_ID, type TreeNode } from '../tree/types';
import { deleteDB, openDB } from 'idb';
import { TreeStore } from './db';
import { listId } from '../tree/test-tree';

describe('TreeStore', () => {
  it('stores changes and loads them back', async () => {
    const store = await TreeStore.open('test-roundtrip');
    const tree = Tree.empty();
    tree.insert({ id: 'w1', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
    tree.insert(
      {
        id: 't1',
        type: 'tab',
        chromeTabId: 1,
        url: 'https://example.com',
        title: 'Example',
        pinned: false,
        active: true,
      },
      'w1',
    );
    await store.save(tree.takeChanges());

    tree.remove('t1');
    await store.save(tree.takeChanges());

    const restored = Tree.fromNodes(await store.loadNodes());
    expect(restored.descendantsOf(ROOT_ID).map((n) => n.id)).toEqual(['w1']);
    store.close();
  });

  it('keeps only the newest backups', async () => {
    const store = await TreeStore.open('test-backups');
    for (const time of [1, 2, 3, 4]) {
      await store.addBackup(createBackup(Tree.empty().all(), time), 3);
    }

    const backups = await store.listBackups();
    expect(backups.map((b) => b.createdAt)).toEqual([4, 3, 2]);
    expect(await store.latestBackupTime()).toBe(4);
    expect((await store.getBackup(backups[0]!.id))?.createdAt).toBe(4);
    store.close();
  });

  it('edits backups one by one: pin and name kept, a failing one left as it was', async () => {
    const store = await TreeStore.open('test-edit-backups');
    const tree = Tree.empty();
    tree.insert({ id: 'w1', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    tree.insert({ id: 'w2', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    await store.addBackup(createBackup(tree.all(), 1), 10, { pinned: true });
    await store.addBackup(createBackup(tree.all(), 2), 10, { beforeUpdate: '9.9.9' });
    await store.addBackup(createBackup(tree.all(), 3), 10);
    const before = await store.listBackups();
    const dropW2 = (data: ReturnType<typeof createBackup>) => ({
      ...data,
      nodes: data.nodes
        .filter((n) => n.id !== 'w2')
        .map((n) => (n.id === ROOT_ID ? { ...n, children: ['w1'] } : n)),
    });

    const result = await store.editBackups((data) => {
      if (data.createdAt === 3) throw new Error('cannot');
      return data.createdAt === 2 ? undefined : dropW2(data);
    });

    expect(result).toEqual({ changed: 1, failed: 1 });
    const after = await store.listBackups();
    const at = (time: number) => after.find((b) => b.createdAt === time)!;
    // Changed: its counts follow, its pin stays.
    expect(at(1)).toMatchObject({
      windows: 1,
      pinnedUntil: before.find((b) => b.createdAt === 1)!.pinnedUntil,
    });
    expect((await store.getBackup(at(1).id))?.nodes.map((n) => n.id)).toEqual([ROOT_ID, 'w1']);
    // Left alone, and the one that failed: as they were.
    expect(at(2)).toEqual(before.find((b) => b.createdAt === 2));
    expect(at(3)).toEqual(before.find((b) => b.createdAt === 3));
    expect((await store.getBackup(at(3).id))?.nodes).toHaveLength(3);
    store.close();
  });
  it('backups of an older version are listed after the update, content not read', async () => {
    const name = 'test-backups-v3';
    const old = await openDB(name, 3, {
      upgrade(db) {
        db.createObjectStore('nodes', { keyPath: 'id' });
        db.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
        db.createObjectStore('parked', { keyPath: 'listId' });
      },
    });
    const tree = Tree.empty();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    await old.add('backups', { createdAt: 7, data: createBackup(tree.all(), 7) });
    old.close();
    const store = await TreeStore.open(name);
    const [info] = await store.listBackups();
    expect(info).toMatchObject({ createdAt: 7, windows: 1, tabs: 0, nodes: 2 });
    await store.addBackup(createBackup(tree.all(), 8), 20, { pinned: true });
    const both = await store.listBackups();
    expect(both.map((b) => b.createdAt)).toEqual([8, 7]);
    expect(both[0]!.pinnedUntil).toBeGreaterThan(8);
    store.close();
  });
});

describe('opening the database', () => {
  it('nodes and backups of versions 1 and 2 are there after the update', async () => {
    const name = 'test-v1';
    const old = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('nodes', { keyPath: 'id' });
      },
    });
    await old.put('nodes', { id: ROOT_ID, type: 'root', parentId: null, children: ['w'] });
    await old.put('nodes', {
      id: 'w',
      type: 'window',
      chromeWindowId: null,
      createdAt: 0,
      parentId: ROOT_ID,
      children: [],
    });
    old.close();
    const store = await TreeStore.open(name);
    expect((await store.loadNodes()).map((n) => n.id).sort()).toEqual([ROOT_ID, 'w'].sort());
    expect(await store.listBackups()).toEqual([]);
    expect(await store.loadParked()).toEqual([]);
    store.close();
  });

  it('data of a newer Tab-Bat is refused, recognizably', async () => {
    const name = 'test-newer';
    const newer = await openDB(name, 99);
    newer.close();
    const error = await TreeStore.open(name).catch((e: unknown) => e);
    expect(TreeStore.isNewer(error)).toBe(true);
  });

  it('a connection given up for another version change is opened again by the next write', async () => {
    const name = 'test-reopen';
    const store = await TreeStore.open(name);
    // Deleting the database is a version change: the open connection gives way to it.
    await deleteDB(name);
    const tree = Tree.empty();
    tree.insert({ id: 'w1', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    await store.save(tree.takeChanges());
    expect((await store.loadNodes()).map((n) => n.id).sort()).toEqual(['root', 'w1'].sort());
    store.close();
  });

  it('once a newer version is there, opening again is refused as at the start', async () => {
    const name = 'test-reopen-newer';
    const store = await TreeStore.open(name);
    const newer = await openDB(name, 99);
    newer.close();
    const error = await store.loadNodes().catch((e: unknown) => e);
    expect(TreeStore.isNewer(error)).toBe(true);
    store.close();
    await expect(store.loadNodes()).rejects.toThrow(/closed/);
  });

  it('a parked list and the tree are saved together', async () => {
    const store = await TreeStore.open('test-parked');
    const tree = Tree.empty();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    await store.saveWithParked(
      tree.takeChanges(),
      { listId: listId('l'), top: ['x'], nodes: [] },
      undefined,
    );
    expect((await store.loadParked()).map((p) => p.listId)).toEqual(['l']);
    await store.saveWithParked(
      { upserts: [], deletes: [], previous: new Map(), lists: new Map() },
      undefined,
      listId('l'),
    );
    expect(await store.loadParked()).toEqual([]);
    store.close();
  });

  it('the parked lists change alone, the tree untouched', async () => {
    const store = await TreeStore.open('test-edit-parked');
    const tree = Tree.empty();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    await store.save(tree.takeChanges());
    await store.putParked({ listId: listId('l'), top: [], nodes: [], deleting: true });
    expect(await store.loadParked()).toEqual([{ listId: 'l', top: [], nodes: [], deleting: true }]);
    await store.putParked({ listId: listId('m'), top: [], nodes: [] });
    await store.dropDeletedList(listId('l'));
    expect((await store.loadParked()).map((p) => p.listId)).toEqual(['m']);
    expect((await store.loadNodes()).map((n) => n.id).sort()).toEqual([ROOT_ID, 'w'].sort());
    store.close();
  });
});

describe('parking a list and loading it again', () => {
  it('goes there and back with every entry, across restarts', async () => {
    const name = 'test-park-roundtrip';
    let store = await TreeStore.open(name);
    const tree = Tree.empty();
    tree.insert(
      { id: 'main', type: 'window', chromeWindowId: null, createdAt: 0, listId: listId('main') },
      ROOT_ID,
    );
    tree.insert(
      {
        id: 'w',
        type: 'window',
        chromeWindowId: null,
        createdAt: 1,
        listId: listId('l'),
        name: 'L',
      },
      ROOT_ID,
    );
    tree.insert(
      {
        id: 't',
        type: 'tab',
        chromeTabId: null,
        url: 'https://example.com',
        title: 'Example',
        pinned: false,
        active: false,
      },
      'w',
    );
    tree.insert({ id: 'n', type: 'note', text: 'Note' }, 't');
    await store.save(tree.takeChanges());
    const before = [...tree.all()].map((node) => structuredClone(node));

    // Parked: out of the tree, into its own store, in one go.
    const out = parkList(tree, listId('l'));
    await store.saveWithParked(tree.takeChanges(), out, undefined);
    store.close();
    store = await TreeStore.open(name);
    expect((await store.loadNodes()).map((n) => n.id).sort()).toEqual([ROOT_ID, 'main'].sort());
    const [parked] = await store.loadParked();
    expect(parked?.listId).toBe('l');
    expect(parked?.top).toEqual(['w']);
    expect(parked?.nodes.map((n) => n.id).sort()).toEqual(['n', 't', 'w']);

    // Loaded again: back in the tree, and no longer parked.
    const loaded = Tree.fromNodes(await store.loadNodes());
    unparkList(loaded, parked!, [listId('main'), listId('l')]);
    await store.saveWithParked(loaded.takeChanges(), undefined, listId('l'));
    store.close();
    store = await TreeStore.open(name);
    expect(await store.loadParked()).toEqual([]);
    const byId = (nodes: Iterable<TreeNode>) => [...nodes].sort((a, b) => a.id.localeCompare(b.id));
    expect(byId(await store.loadNodes())).toEqual(byId(before));
    store.close();
  });
});

describe('the data before an upgrade of the database', () => {
  it('is copied as the older version left it, before anything is migrated', async () => {
    const name = 'test-copy-v4';
    const old = await openDB(name, 4, {
      upgrade(db) {
        db.createObjectStore('nodes', { keyPath: 'id' });
        db.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
        db.createObjectStore('parked', { keyPath: 'listId' });
        db.createObjectStore('backupInfo', { keyPath: 'id' });
      },
    });
    const rootNode = { id: ROOT_ID, type: 'root', parentId: null, children: ['w'] };
    await old.put('nodes', rootNode);
    await old.put('parked', { listId: 'l', top: ['p'], nodes: [] });
    old.close();
    const store = await TreeStore.open(name);
    const [copy, ...more] = await store.upgradeCopies();
    expect(more).toEqual([]);
    expect(copy).toMatchObject({ fromVersion: 4, nodes: [rootNode], parked: [{ listId: 'l' }] });
    // The data itself is as it was.
    expect(await store.loadNodes()).toEqual([rootNode]);

    // Into the backups: named, pinned, and the copy gone in the same write.
    const tree = Tree.empty();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    await store.backupUpgradeCopy(copy!.id!, createBackup(tree.all(), 10), 20, '0.49.0');
    expect(await store.upgradeCopies()).toEqual([]);
    const [info] = await store.listBackups();
    expect(info).toMatchObject({ createdAt: 10, windows: 1, beforeUpdate: '0.49.0' });
    expect(info!.pinnedUntil).toBeGreaterThan(10);
    store.close();
  });

  it('from the first versions too, with what they had', async () => {
    const name = 'test-copy-v1';
    const old = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('nodes', { keyPath: 'id' });
      },
    });
    await old.put('nodes', { id: ROOT_ID, type: 'root', parentId: null, children: [] });
    old.close();
    const store = await TreeStore.open(name);
    const [copy] = await store.upgradeCopies();
    expect(copy).toMatchObject({ fromVersion: 1, parked: [] });
    expect(copy!.nodes.map((node) => node.id)).toEqual([ROOT_ID]);
    store.close();
  });

  it('a new database has nothing to copy', async () => {
    const store = await TreeStore.open('test-copy-new');
    expect(await store.upgradeCopies()).toEqual([]);
    store.close();
  });

  it('a backup before an update is named and pinned', async () => {
    const store = await TreeStore.open('test-before-update');
    await store.addBackup(createBackup(Tree.empty().all(), 3), 20, { beforeUpdate: '1.0.1' });
    const [info] = await store.listBackups();
    expect(info).toMatchObject({ beforeUpdate: '1.0.1' });
    expect(info!.pinnedUntil).toBeGreaterThan(3);
    store.close();
  });
});

describe('what the database says about the lists', () => {
  const [A, B] = [listId('a'), listId('b')];
  const none = Tree.empty().takeChanges();
  const open = () => TreeStore.open(`marks-${Math.random()}`);

  it('the copies of a restored list: said, taken back, and gone with the list', async () => {
    const store = await open();
    const copies = async () => [...(await store.loadMarks()).copies];
    await store.save(none, undefined, new Map([[A, true]]));
    expect(await copies()).toEqual([A]);
    await store.save(none, undefined, new Map([[A, false]]));
    expect(await copies()).toEqual([]);
    await store.saveWithParked(none, undefined, undefined, undefined, new Map([[A, true]]));
    expect(await copies()).toEqual([A]);
    await store.dropDeletedList(A);
    expect(await copies()).toEqual([]);
  });

  it('nothing in a database from before it', async () => {
    const name = `before-marks-${Math.random()}`;
    const old = await openDB(name, 5, {
      upgrade(db) {
        db.createObjectStore('nodes', { keyPath: 'id' });
        for (const store of ['backups', 'backupInfo']) {
          db.createObjectStore(store, { keyPath: 'id', autoIncrement: true });
        }
        db.createObjectStore('parked', { keyPath: 'listId' });
        db.createObjectStore('beforeUpgrade', { keyPath: 'id', autoIncrement: true });
      },
    });
    await old.put('nodes', { id: 'w', type: 'window', parentId: 'root', children: [] });
    old.close();
    const store = await TreeStore.open(name);
    expect(await store.loadMarks()).toEqual({
      agreed: new Map(),
      lists: undefined,
      deleted: new Set(),
      deletedAt: new Map(),
      copies: new Set(),
    });
    expect((await store.loadNodes()).map((node) => node.id)).toEqual(['w']);
  });

  it('the agreements, in the write that brings the changes, and alone', async () => {
    const store = await open();
    await store.save(none, new Map([[A, 1]]));
    await store.saveWithParked(none, undefined, undefined, new Map([[B, 4]]));
    await store.save(none, new Map([[A, 2]]));
    expect((await store.loadMarks()).agreed).toEqual(
      new Map([
        [A, 2],
        [B, 4],
      ]),
    );
  });

  it('the lists; one there again is not deleted any more', async () => {
    const store = await open();
    await store.markDeleted([A, B]);
    await store.saveLists([{ id: A, name: 'A' }]);
    const marks = await store.loadMarks();
    expect(marks.lists).toEqual([{ id: A, name: 'A' }]);
    expect(marks.deleted).toEqual(new Set([B]));
    await store.dropDeleted(B);
    expect((await store.loadMarks()).deleted).toEqual(new Set());
  });

  it('the time a deletion went out with; gone with the list there again, or deleted anew', async () => {
    const store = await open();
    await store.markDeleted([A, B]);
    await store.markDeletedAt(A, 7);
    let marks = await store.loadMarks();
    expect(marks.deleted).toEqual(new Set([A, B]));
    expect(marks.deletedAt).toEqual(new Map([[A, 7]]));
    await store.saveLists([{ id: A, name: 'A' }]);
    await store.markDeletedAt(B, 8);
    await store.dropDeletedList(B);
    marks = await store.loadMarks();
    expect(marks.deleted).toEqual(new Set([B]));
    expect(marks.deletedAt).toEqual(new Map());
  });

  it('only a write with an agreement waits for the disk', async () => {
    const store = await open();
    const asked: (string | undefined)[] = [];
    const { transaction } = IDBDatabase.prototype;
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      names,
      mode,
      options,
    ) {
      if (mode === 'readwrite') asked.push(options?.durability);
      return transaction.call(this, names, mode, options);
    });
    await store.save({ ...none, upserts: [...Tree.empty().all()] });
    await store.save(none, new Map([[A, 1]]));
    await store.saveWithParked(none, undefined, undefined);
    await store.saveWithParked(none, undefined, undefined, new Map([[A, 2]]));
    spy.mockRestore();
    expect(asked).toEqual([undefined, 'strict', undefined, 'strict']);
  });

  it('a deleted list: its parked entries go; its number only with the mark, at the end', async () => {
    const store = await open();
    await store.save(none, new Map([[A, 3]]));
    await store.putParked({ listId: A, top: [], nodes: [] });
    await store.dropDeletedList(A);
    expect(await store.loadParked()).toEqual([]);
    const { agreed, deleted } = await store.loadMarks();
    expect([agreed, deleted]).toEqual([new Map([[A, 3]]), new Set([A])]);
    await store.dropDeleted(A);
    const after = await store.loadMarks();
    expect([after.agreed, after.deleted]).toEqual([new Map(), new Set()]);
  });
});
