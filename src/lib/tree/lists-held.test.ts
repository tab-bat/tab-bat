import { describe, expect, it } from 'vitest';
import { listsHeld } from './lists-held';
import { listId, TestTree } from './test-tree';
import { MAIN_LIST, PRIVATE_LIST } from './types';

describe('the lists a question names before everything goes (listsHeld)', () => {
  it('those with entries, in their order; not empty ones, not the private windows', () => {
    const tree = new TestTree();
    tree.window('w', { listId: listId('work') });
    tree.tab('a', 'w');
    tree.window('m');
    tree.window('p', { listId: PRIVATE_LIST });
    const lists = [
      { id: MAIN_LIST, name: '' },
      { id: listId('empty'), name: 'Empty' },
      { id: listId('work'), name: 'Work' },
      { id: PRIVATE_LIST, name: 'private' },
    ];
    expect(listsHeld(tree.nodes.values(), lists)).toEqual(['My list', 'Work']);
  });
});
