import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { listId } from '../tree/test-tree';
import type { ListId, WindowNode } from '../tree/types';
import { countedPlace } from './test-background';
import { crashable, syncAll } from './test-crash';

const FIRST = listId('first');
const SECOND = listId('second');
const list = (id: ListId) => ({ id, name: id, archiveSize: 50, updatedAt: 1 });

beforeEach(() => fakeBrowser.reset());

// Each list has its turn in a round: the one a window moved to may come before the one it left,
// where the other device still has it then.
it.each([
  [FIRST, SECOND],
  [SECOND, FIRST],
])('a window moved from the %s list to the %s one arrives there elsewhere', async (from, to) => {
  const places = [countedPlace()];
  const a = await crashable('a', [list(FIRST), list(SECOND)], places);
  const b = await crashable('b', [list(listId('b-own'))], places);
  await a.addWindow('w', from, ['t']);
  await syncAll(a, b);
  await b.as(async () => {
    for (const id of [FIRST, SECOND]) await b.bg.lists.chooseStatus(id, 'active');
    await b.bg.commit.inQueueAsync(() => b.bg.lists.applyListStatus());
  });
  await syncAll(a, b);
  expect(b.in(from)).toEqual(['t', 'w']);
  await a.edit((tree) => void tree.update<WindowNode>('w', { listId: to }));
  await a.round();
  await b.round();
  await b.round();
  expect(b.in(from)).toEqual([]);
  expect(b.in(to)).toEqual(['t', 'w']);
  expect(a.in(to)).toEqual(['t', 'w']);
});
