import { describe, expect, it } from 'vitest';
import { applyEvents, Clock, diffEvents, projections, type SharedNode } from '../shared/crdt';
import { deviceId, listId, TestTree } from '../tree/test-tree';
import { Tree } from '../tree/tree';
import { PRIVATE_LIST, type ListId, type NodeId, type TabNode } from '../tree/types';
import { bringBack, bringBackAll } from './bring-back';
import { listView } from './list-tree';
import { newListRecord, type ListRecord } from './replica';

const [A, B] = [listId('a'), listId('b')];
const ME = deviceId('me');

/** Windows with their tabs in lists; a tab's chrome id when it is open. */
function treeOf(windows: Record<string, [ListId, ...string[]]>, open: string[] = []): Tree {
  const t = new TestTree();
  for (const [id, [list, ...tabs]] of Object.entries(windows)) {
    t.window(id, { listId: list });
    for (const tab of tabs) t.tab(tab, id, { chromeTabId: open.includes(tab) ? 1 : null });
  }
  return Tree.fromNodes(t.nodes.values());
}

/** The record of a list that agreed to `tree` as it is, its state by this device. */
function recordOf(tree: Tree, id: ListId): ListRecord {
  const record = newListRecord(id, ME);
  const view = listView(tree, id);
  applyEvents(record.state, diffEvents(view, new Map(), new Clock(ME, () => 1000), record.state));
  record.known = projections(view as unknown as ReadonlyMap<NodeId, SharedNode>);
  return record;
}

/** Deletes an entry in a record, as `member` did, and takes it as agreed. */
function deleteIn(record: ListRecord, id: string, member: string) {
  const hlc = new Clock(member, () => 2000).tick();
  applyEvents(record.state, [{ node: id, hlc, deleted: true }]);
  record.known.delete(id);
}

const inList = (tree: Tree, id: ListId) =>
  [...listView(tree, id).keys()].filter((node) => node !== 'root').sort();

describe('a list of the tree brought to what its record agreed to', () => {
  it('entries are back in their place, what differs is as agreed, the record as it was', () => {
    const later = treeOf({ w1: [A, 't1', 't2'], w2: [A, 't3'] });
    later.update<TabNode>('t1', { title: 'later' });
    const record = recordOf(later, A);
    const known = structuredClone(record.known);
    const tree = treeOf({ w1: [A, 't1'] });
    expect(bringBack(tree, record).sort()).toEqual(['t2', 't3', 'w2']);
    expect(tree.require('w1').children).toEqual(['t1', 't2']);
    expect((tree.require('t1') as TabNode).title).toBe('later');
    expect(record.known).toEqual(known);
  });

  it('an entry not agreed to goes only if another device deleted it and it is not open', () => {
    const before = { w1: [A, 't1', 't2', 't3', 't4'] } as Record<string, [ListId, ...string[]]>;
    const record = recordOf(treeOf(before), A);
    deleteIn(record, 't1', 'other');
    deleteIn(record, 't2', ME);
    deleteIn(record, 't3', 'other');
    const tree = treeOf({ w1: [A, 't1', 't2', 't3', 't4', 'new'] }, ['t3']);
    bringBack(tree, record);
    expect(inList(tree, A)).toEqual(['new', 't2', 't3', 't4', 'w1']);
  });

  it('a window another device deleted that holds an open tab: it stays with that tab, the rest goes', () => {
    const before = { w1: [A, 't1', 't2'] } as Record<string, [ListId, ...string[]]>;
    const record = recordOf(treeOf(before), A);
    for (const id of ['w1', 't1', 't2']) deleteIn(record, id, 'other');
    const tree = treeOf(before, ['t2']);
    bringBack(tree, record);
    expect(inList(tree, A)).toEqual(['t2', 'w1']);
  });
});

describe('every list behind its record', () => {
  const none = () => false;
  const never = (id: ListId, error: unknown) => {
    throw new Error(`${id} failed`, { cause: error });
  };
  it('an entry that had moved goes into the list that has it, once', () => {
    const later = treeOf({ w1: [B, 't1'], w2: [A] });
    const tree = treeOf({ w1: [A, 't1'], w2: [A] });
    bringBackAll(tree, [recordOf(later, A), recordOf(later, B)], none, never);
    expect([inList(tree, A), inList(tree, B)]).toEqual([['w2'], ['t1', 'w1']]);
  });

  it('never out of the private windows, nor out of a private list into a normal one', () => {
    const later = treeOf({ w1: [B, 't1'] });
    const record = recordOf(later, B);
    const hidden = treeOf({ w1: [A, 't1'] });
    expect(bringBackAll(hidden, [record], (id) => id === A, never)).toEqual([]);
    expect([inList(hidden, A), inList(hidden, B)]).toEqual([['t1', 'w1'], []]);
    const windows = treeOf({ w1: [PRIVATE_LIST, 't1'] });
    // Not into a private list either: what was in the private windows is stored nowhere.
    bringBackAll(windows, [record], (id) => id !== A, never);
    expect([inList(windows, PRIVATE_LIST), inList(windows, B)]).toEqual([['t1', 'w1'], []]);
    // From one private list into another, it goes.
    bringBackAll(hidden, [record], () => true, never);
    expect(inList(hidden, B)).toEqual(['t1', 'w1']);
  });

  it('a damaged record is told and left out, the other lists come back', () => {
    const later = treeOf({ w1: [A, 't1'], w2: [B, 't2'] });
    const damaged = recordOf(later, A);
    delete (damaged as Partial<ListRecord>).known;
    const tree = treeOf({ w1: [A] });
    const failed: ListId[] = [];
    bringBackAll(tree, [damaged, recordOf(later, B)], none, (id) => failed.push(id));
    expect(failed).toEqual([A]);
    expect([inList(tree, A), inList(tree, B)]).toEqual([['w1'], ['t2', 'w2']]);
  });
});
