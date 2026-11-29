import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Tree } from '../tree/tree';
import { ROOT_ID } from '../tree/types';
import { TestTree, listId } from '../tree/test-tree';
import { TreeStore } from './db';
import { createBackup } from '../backup';
import {
  archivedInList,
  countArchived,
  countWindowsAndTabs,
  readBackupInfos,
  readSavedNodes,
} from './read';

function sample() {
  const tree = new TestTree();
  tree.window('w1', { chromeWindowId: 1 });
  tree.tab('a', 'w1');
  tree.tab('b', 'w1');
  tree.window('old', { archivedAt: 5 });
  tree.window('older', { archivedAt: 4, listId: listId('L1') });
  tree.tab('c', 'older');
  return [...tree.nodes.values()];
}

describe('reading the database from a page', () => {
  it('counts windows and tabs', () => {
    expect(countWindowsAndTabs(sample())).toEqual({ windows: 3, tabs: 3 });
  });

  it('counts the archived windows per list, the main list for those without one', () => {
    expect(countArchived(sample(), listId('main'))).toBe(1);
    expect(countArchived(sample(), listId('L1'))).toBe(1);
    expect(countArchived(sample(), listId('L2'))).toBe(0);
  });

  it('counts only archived windows a smaller archive would delete, not kept ones', () => {
    const tree = new TestTree();
    tree.window('plain', { archivedAt: 1 });
    tree.tab('p', 'plain');
    tree.window('named', { archivedAt: 2, name: 'Trip' });
    tree.tab('n', 'named');
    tree.window('noted', { archivedAt: 3 });
    tree.tab('t', 'noted', { note: 'read later' });
    expect(countArchived([...tree.nodes.values()], listId('main'))).toBe(1);
  });

  it('reads what the background saved, and closes the database again', async () => {
    const store = await TreeStore.open('test-read');
    const tree = Tree.empty();
    tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, archivedAt: 1 },
      ROOT_ID,
    );
    await store.save(tree.takeChanges());
    store.close();
    expect((await readSavedNodes('test-read')).map((n) => n.id).sort()).toEqual(['root', 'w']);
    expect(await archivedInList(listId('main'), 'test-read')).toBe(1);
  });

  it('lists the automatic backups, newest first', async () => {
    const store = await TreeStore.open('test-read-backups');
    for (const time of [1, 2]) await store.addBackup(createBackup(Tree.empty().all(), time), 5);
    store.close();
    expect((await readBackupInfos('test-read-backups')).map((b) => b.createdAt)).toEqual([2, 1]);
  });

  it('a database it cannot read gives no count of archived windows, not none', async () => {
    // Made by a newer version: not opened here.
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('test-read-newer', 9999);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
    await expect(archivedInList(listId('main'), 'test-read-newer')).rejects.toThrow();
  });
});
