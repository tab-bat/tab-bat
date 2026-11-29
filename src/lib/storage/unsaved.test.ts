import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Tree } from '../tree/tree';
import { ROOT_ID } from '../tree/types';
import { UnsavedChanges } from './unsaved';

const tab = (id: string) => ({
  id,
  type: 'tab' as const,
  chromeTabId: null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
});

/** A database that can refuse a write, as a full disk would. */
class FlakyStore {
  readonly nodes = new Map<string, unknown>();
  failNext = false;
  save(changes: { upserts: { id: string }[]; deletes: string[] }) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('QuotaExceededError');
    }
    for (const node of changes.upserts) this.nodes.set(node.id, node);
    for (const id of changes.deletes) this.nodes.delete(id);
  }
}

describe('a failed write loses nothing', () => {
  it('the next write takes along what failed; then the database is the tree', () => {
    const tree = Tree.empty();
    const store = new FlakyStore();
    const unsaved = new UnsavedChanges();
    const flush = () => {
      const changes = unsaved.withEarlier(tree.takeChanges(), tree);
      try {
        store.save(changes);
        unsaved.clear();
      } catch {
        unsaved.keep(changes);
      }
    };
    tree.insert({ id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
    flush();
    store.failNext = true;
    tree.insert(tab('t'), 'w');
    tree.insert(tab('gone'), 'w');
    flush();
    expect(unsaved.size).toBeGreaterThan(0);
    tree.remove('gone');
    tree.insert(tab('u'), 'w');
    flush();
    expect(unsaved.size).toBe(0);
    expect(new Set(store.nodes.keys())).toEqual(new Set([...tree.all()].map((n) => n.id)));
    expect(store.nodes.get('w')).toEqual(tree.get('w'));
  });
});
