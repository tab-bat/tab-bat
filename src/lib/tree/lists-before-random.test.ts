/**
 * The lists a change notes for what it changed (`TreeChanges.lists`) against the tree as it was
 * before it: random moves, removals and changes of a window's list, several in one change. What
 * undo, the guard between private and normal and the session's memory know of an entry's list
 * comes from there.
 */
import { expect, it } from 'vitest';
import { LONG, seeded, seeds } from '../test/nothing-lost';
import { listOf } from './lists';
import { listId } from './test-tree';
import { Tree } from './tree';
import { MAIN_LIST, PRIVATE_LIST, ROOT_ID, type NodeId, type WindowNode } from './types';

const LISTS = [MAIN_LIST, PRIVATE_LIST, listId('vault')];

it.each(seeds([1, 2, 3, 4]))(
  'every changed entry is noted with the list it was in (seed %i)',
  (seed) => {
    const random = seeded(seed);
    for (let round = 0; round < (LONG ? 5000 : 500); round++) {
      const tree = Tree.empty();
      const ids: NodeId[] = [];
      LISTS.forEach((list, i) => {
        tree.insert(
          { id: `w${i}`, type: 'window', chromeWindowId: null, createdAt: 0, listId: list },
          ROOT_ID,
        );
        ids.push(`w${i}`);
      });
      for (let i = 0; i < 9; i++) {
        const tab = { type: 'tab', chromeTabId: null, url: 'u', title: '' } as const;
        tree.insert({ ...tab, id: `t${i}`, pinned: false, active: false }, random.pick(ids));
        ids.push(`t${i}`);
      }
      tree.takeChanges();
      const before = new Map(tree.map);
      const done: string[] = [];
      for (let step = 0; step < 4; step++) {
        const id = random.pick(ids);
        const to = random.pick(ids);
        const node = tree.get(id);
        if (!node) continue;
        const what = random.int(3);
        if (what === 0) {
          tree.remove(id);
          done.push(`remove ${id}`);
        } else if (node.type === 'window') {
          const list = random.pick(LISTS);
          tree.update<WindowNode>(id, { listId: list });
          done.push(`${id} into the list ${list}`);
        } else if (tree.get(to) && to !== id && !tree.descendantsOf(id).some((n) => n.id === to)) {
          tree.move(id, to);
          done.push(`${id} into ${to}`);
        }
      }
      const { previous, lists } = tree.takeChanges();
      for (const [id, node] of previous) {
        if (node === null || id === ROOT_ID) continue;
        expect(lists.get(id), `${id} after: ${done.join(', ')}`).toBe(listOf(before, id));
      }
    }
  },
);
