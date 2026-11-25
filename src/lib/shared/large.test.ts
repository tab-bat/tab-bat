/**
 * The sync with large lists: thousands of entries below one parent, or one below the other,
 * arriving at once. Nothing overflows the stack, and each step stays in a time budget that
 * fails on work growing quadratically with the size (`src/lib/test/large.ts`).
 */
import { describe, expect, it } from 'vitest';
import { FileLog, MemoryStore } from '../lists/event-log';
import { listView } from '../lists/list-tree';
import {
  clockFor,
  exchange,
  newListRecord,
  pull,
  push,
  type ListRecord,
  type Place,
  type Seal,
} from '../lists/replica';
import { oneWindow, tabIds, withinBudget, withinBudgetAsync } from '../test/large';
import { deviceId, listId, placeId } from '../tree/test-tree';
import { Tree } from '../tree/tree';
import { ROOT_ID, type NodeId, type TreeNode } from '../tree/types';
import { applyShared } from './apply';
import {
  applyEvents,
  Clock,
  diffEvents,
  emptyState,
  materialize,
  projections,
  type Projection,
  type RoomEvent,
  type RoomState,
} from './crdt';

const COUNT = 20_000;
/** Today well under a second for each step below, also with coverage. */
const BUDGET_MS = 3000;

/** The room state of a tree, as one device sends it. */
function stateOf(tree: Tree): RoomState {
  const state = emptyState();
  const events = withinBudget('diffEvents', BUDGET_MS, () =>
    diffEvents(tree.map, new Map<NodeId, Projection>(), new Clock('a', () => 1_700_000_000_000)),
  );
  applyEvents(state, events);
  return state;
}

/** Each node's parent and children, to compare two trees. */
function shapeOf(nodes: Iterable<TreeNode | { id: NodeId; parentId: NodeId | null }>) {
  const shape = new Map<NodeId, unknown>();
  for (const node of nodes) {
    const children = 'children' in node ? node.children : [];
    shape.set(node.id, { parent: node.parentId, children });
  }
  return shape;
}

describe('large lists in the room', () => {
  it(`${COUNT} tabs in one window, each after the one before: in order`, () => {
    const tree = oneWindow(COUNT, 'wide');
    const shared = withinBudget('materialize', BUDGET_MS, () => materialize(stateOf(tree)));
    expect(shared.get('w')!.children).toEqual(tabIds(COUNT));
    withinBudget('projections', BUDGET_MS, () => projections(shared));
  });

  it(`${COUNT} tabs each below the one before: all there, in place`, () => {
    const tree = oneWindow(COUNT, 'deep');
    const shared = withinBudget('materialize', BUDGET_MS, () => materialize(stateOf(tree)));
    expect(shared.get(`t${COUNT - 1}`)!.parentId).toBe(`t${COUNT - 2}`);
    expect(withinBudget('projections', BUDGET_MS, () => projections(shared)).size).toBe(COUNT + 1);
  });

  it(`a ring of ${COUNT} moves: the one moved last goes to the top level, none lost`, () => {
    const state = stateOf(oneWindow(COUNT, 'deep'));
    // The window is moved below the last tab, later than any other move: a ring.
    applyEvents(state, [
      {
        node: 'w',
        hlc: '1700000009999:0000:b',
        place: { parent: `t${COUNT - 1}`, after: null },
      },
    ]);
    const shared = withinBudget('materialize', BUDGET_MS, () => materialize(state));
    expect(shared.get('w')!.parentId).toBe(ROOT_ID);
    expect(shared.size).toBe(COUNT + 2);
  });

  for (const shape of ['wide', 'deep'] as const) {
    it(`${COUNT} entries (${shape}) taken into an empty tree`, () => {
      const tree = oneWindow(COUNT, shape);
      const shared = materialize(stateOf(tree));
      const here = Tree.empty();
      const applied = withinBudget('applyShared', BUDGET_MS, () =>
        applyShared(here, shared, new Map()),
      );
      expect(applied.mirror.added).toHaveLength(COUNT + 1);
      expect(shapeOf(here.all())).toEqual(shapeOf(tree.all()));
    });
  }
});

const plain: Seal = {
  seal: async (events: RoomEvent[]) => JSON.stringify(events),
  open: async (data: string) => JSON.parse(data) as RoomEvent[],
};

interface Device {
  tree: Tree;
  record: ListRecord;
}

/** One round of a device through one folder, each step in the budget. */
async function round(device: Device, places: Place[]): Promise<void> {
  const clock = clockFor(device.record);
  const pulled = await pull(device.record, places, plain, clock);
  const { events } = withinBudget('exchange', BUDGET_MS, () =>
    exchange(device.record, device.tree, clock, pulled),
  );
  await withinBudgetAsync('push', BUDGET_MS, () => push(device.record, places, plain, events));
}

describe('a large list arriving at once on another device', () => {
  for (const shape of ['wide', 'deep'] as const) {
    it(`${COUNT} entries (${shape}): the other device has them all, and then none`, async () => {
      const places = [{ id: placeId('folder'), log: new FileLog(new MemoryStore()) }];
      const list = listId('s');
      const a = { tree: oneWindow(COUNT, shape, list), record: newListRecord(list, deviceId('a')) };
      const b = { tree: Tree.empty(), record: newListRecord(list, deviceId('b')) };
      await round(a, places);
      await round(b, places);
      expect(shapeOf(listView(b.tree, list).values())).toEqual(
        shapeOf(listView(a.tree, list).values()),
      );
      // Deleted on one device: gone on the other one too.
      a.tree.remove('w');
      await round(a, places);
      await round(b, places);
      expect([...b.tree.all()].map((node) => node.id)).toEqual([ROOT_ID]);
    });
  }
});
