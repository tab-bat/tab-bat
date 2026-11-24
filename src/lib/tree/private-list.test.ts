import { describe, expect, it } from 'vitest';
import { PrivateFilter } from './private-list';
import { Tree } from './tree';
import { PRIVATE_LIST, ROOT_ID } from './types';

const tab = (id: string, url = `https://${id}`) => ({
  id,
  type: 'tab' as const,
  chromeTabId: 1,
  url,
  title: id,
  pinned: false,
  active: false,
});

function setup() {
  const tree = Tree.empty();
  const filter = new PrivateFilter((list) => list === PRIVATE_LIST);
  tree.insert(
    { id: 'n', type: 'window', chromeWindowId: 1, createdAt: 0, listId: 'main' },
    ROOT_ID,
  );
  tree.insert(tab('nt'), 'n');
  tree.insert(
    { id: 'p', type: 'window', chromeWindowId: 2, createdAt: 0, listId: PRIVATE_LIST },
    ROOT_ID,
  );
  tree.insert(tab('pt', 'https://geheim.example'), 'p');
  tree.insert(tab('pt2'), 'pt');
  return { tree, filter };
}

describe('the private list is never stored', () => {
  it('nothing of it goes into the database, not even as a child of the root', () => {
    const { tree, filter } = setup();
    const stored = filter.storable(tree, tree.takeChanges());
    const text = JSON.stringify(stored.upserts);
    expect(text).not.toContain('geheim.example');
    expect(stored.upserts.map((n) => n.id).sort()).toEqual(['n', 'nt', ROOT_ID].sort());
    expect(stored.upserts.find((n) => n.id === ROOT_ID)?.children).toEqual(['n']);
    expect(filter.storableNodes(tree, tree.all()).map((n) => n.id)).not.toContain('pt');
    expect(filter.heldNodes(tree).map((n) => n.id)).toEqual(['p', 'pt', 'pt2']);
  });

  it('an entry moved into it leaves the database; one moved out goes in whole', () => {
    const { tree, filter } = setup();
    filter.storable(tree, tree.takeChanges());
    tree.move('nt', 'p');
    let stored = filter.storable(tree, tree.takeChanges());
    expect(stored.deletes).toContain('nt');
    expect(stored.upserts.map((n) => n.id)).not.toContain('nt');

    tree.move('pt', 'n');
    stored = filter.storable(tree, tree.takeChanges());
    expect(stored.upserts.map((n) => n.id)).toEqual(expect.arrayContaining(['pt', 'pt2']));
  });

  it('a change inside it goes nowhere', () => {
    const { tree, filter } = setup();
    filter.storable(tree, tree.takeChanges());
    tree.update('pt2', { collapsed: true });
    const stored = filter.storable(tree, tree.takeChanges());
    expect(stored.upserts).toEqual([]);
  });
});
