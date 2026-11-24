import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Tree } from '../tree/tree';
import { ROOT_ID } from '../tree/types';
import { TestTree } from '../tree/test-tree';
import { TreeStore } from './db';
import { archivedInList, countArchived, countWindowsAndTabs, readSavedNodes } from './read';

function sample() {
  const tree = new TestTree();
  tree.window('w1', { chromeWindowId: 1 });
  tree.tab('a', 'w1');
  tree.tab('b', 'w1');
  tree.window('old', { archivedAt: 5 });
  tree.window('older', { archivedAt: 4, listId: 'L1' });
  tree.tab('c', 'older');
  return [...tree.nodes.values()];
}

describe('reading the database from a page', () => {
  it('counts windows and tabs', () => {
    expect(countWindowsAndTabs(sample())).toEqual({ windows: 3, tabs: 3 });
  });

  it('counts the archived windows per list, the main list for those without one', () => {
    expect(countArchived(sample(), 'main')).toBe(1);
    expect(countArchived(sample(), 'L1')).toBe(1);
    expect(countArchived(sample(), 'L2')).toBe(0);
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
    expect(await archivedInList('main', 'test-read')).toBe(1);
  });
});
