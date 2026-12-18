/**
 * The sync with large lists: thousands of entries below one parent, or one below the other,
 * arriving at once. Nothing overflows the stack, and each step stays in a time budget that
 * fails on work growing quadratically with the size (`src/lib/test/large.ts`).
 */
import { describe, expect, it, vi } from 'vitest';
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
import { MAX_DEPTH } from '../limits';
import { LONG_TEST_MS, oneWindow, tabIds, withinBudget, withinBudgetAsync } from '../test/large';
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

// Only a budget fails these tests, not the test timeout (see `test/large.ts`).
vi.setConfig({ testTimeout: LONG_TEST_MS });

/** How deep the deepest entry of a tree is (the root 0). */
function deepest(tree: Tree): number {
  const depth = new Map<NodeId, number>([[ROOT_ID, 0]]);
  const stack: NodeId[] = [ROOT_ID];
  let most = 0;
  while (stack.length > 0) {
    const id = stack.pop()!;
    for (const child of tree.get(id)?.children ?? []) {
      depth.set(child, depth.get(id)! + 1);
      most = Math.max(most, depth.get(child)!);
      stack.push(child);
    }
  }
  return most;
}
/** Today well under a second for each step below, also with coverage. */
const BUDGET_MS = 3000;

/** The room state of a tree, as one device sends it. */
function stateOf(tree: Tree): RoomState {
  const state = emptyState();
  const events = withinBudget('diffEvents', BUDGET_MS, () =>
    diffEvents(
      tree.map,
      new Map<NodeId, Projection>(),
      new Clock('a', () => 1_700_000_000_000),
      state,
    ),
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

  it(`${COUNT} tabs, most of them deleted: moving one holds the others where they are`, () => {
    const tree = oneWindow(COUNT, 'wide');
    const state = stateOf(tree);
    const known = projections(materialize(state));
    const clock = new Clock('a', () => 1_700_000_001_000);
    // Every other tab and then some deleted: they stay in the state, with their places.
    for (const [i, id] of tabIds(COUNT).entries()) if (i % 4 !== 0) tree.remove(id);
    applyEvents(
      state,
      withinBudget('diffEvents, deleted', BUDGET_MS, () =>
        diffEvents(tree.map, known, clock, state),
      ),
    );
    const left = tree.require('w').children;
    tree.move(left[1]!, 'w', left.length);
    const events = withinBudget('diffEvents, moved', BUDGET_MS, () =>
      diffEvents(tree.map, known, clock, state),
    );
    // The tab moved, the deleted one that hung after it (what follows that stays with it), and
    // the deleted one at the end, newer than the move's time just after the tab's old place.
    expect(events.map((event) => event.node)).toEqual([left[1], 't5', `t${COUNT - 3}`]);
    expect(events[1]).toMatchObject({ place: { after: 't3' } });
    applyEvents(state, events);
    const shared = withinBudget('materialize', BUDGET_MS, () => materialize(state));
    expect(shared.get('w')!.children).toEqual(tree.require('w').children);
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
      if (shape === 'wide') expect(shapeOf(here.all())).toEqual(shapeOf(tree.all()));
      else {
        // Deeper than `MAX_DEPTH`: lifted into a window "found again", none left out.
        for (const node of tree.all()) expect(here.get(node.id)).toBeDefined();
        expect(deepest(here)).toBe(MAX_DEPTH);
      }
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
      // Deeper than `MAX_DEPTH`: lifted into one window "found again" (the device it came
      // from lifted them first), none left out.
      // The tabs, the root, the window, and "found again" for the deep ones.
      expect(listView(b.tree, list).size).toBe(COUNT + (shape === 'deep' ? 3 : 2));
      expect(deepest(b.tree)).toBeLessThanOrEqual(MAX_DEPTH);
      // Deleted on one device, with what was lifted: gone on the other one too.
      for (const id of [...a.tree.root.children]) a.tree.remove(id);
      await round(a, places);
      await round(b, places);
      expect([...b.tree.all()].map((node) => node.id)).toEqual([ROOT_ID]);
    });
  }
});
