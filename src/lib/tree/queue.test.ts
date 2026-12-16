import { describe, expect, it } from 'vitest';
import { MAX_QUEUE_ORDER } from '../limits';
import { expectInBudget, LONG_TEST_MS } from '../test/large';
import { nextTab, tabsInOrder, waitingTabs } from './next-tab';
import {
  canOpenNext,
  clearQueueChanges,
  hasQueue,
  placeOf,
  placeTyped,
  queueChanges,
  queuePlace,
  queueTakes,
  queueWindowOf,
  shownQueues,
  type QueueMove,
} from './queue';
import { markOnOpening, readOnOpening, settleMarks, type MarkChange } from './reading-mark';
import { Tree } from './tree';
import { ROOT_ID, type ListId, type NodeId, type TabNode, type WindowNode } from './types';

const tab = (id: string, fields: Partial<TabNode> = {}): TabNode => ({
  id,
  type: 'tab',
  parentId: null,
  children: [],
  chromeTabId: null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
  ...fields,
});

/**
 * A window worked tab by tab with r (open, being read, marked) and a to f saved, d below c;
 * and a window x, tab by tab too, with y and z. `closed`: r is saved, its reading interrupted.
 */
function setup({ closed = false, mode = 'order' as 'order' | 'random' } = {}) {
  const tree = Tree.empty();
  tree.insert(
    {
      id: 'w',
      type: 'window',
      chromeWindowId: closed ? null : 1,
      createdAt: 0,
      nextOnClose: mode,
    },
    ROOT_ID,
  );
  tree.insert(tab('r', { chromeTabId: closed ? null : 1, readingMark: true }), 'w');
  for (const id of ['a', 'b', 'c']) tree.insert(tab(id), 'w');
  tree.insert(tab('d'), 'c');
  for (const id of ['e', 'f']) tree.insert(tab(id), 'w');
  tree.insert(
    { id: 'x', type: 'window', chromeWindowId: null, createdAt: 0, nextOnClose: 'order' },
    ROOT_ID,
  );
  for (const id of ['y', 'z']) tree.insert(tab(id), 'x');
  tree.takeChanges();
  return tree;
}

const get = (tree: Tree, id: NodeId) => tree.require(id) as TabNode;

function apply(tree: Tree, changes: readonly MarkChange[]) {
  for (const { id, ...fields } of changes) tree.update<TabNode>(id, fields);
}

/** One step as the background takes it: the change, then what it settles. */
function step(tree: Tree, change: (tree: Tree) => void) {
  change(tree);
  apply(tree, settleMarks(tree.pendingChanges().previous, tree.map));
  tree.takeChanges();
}

const queue = (tree: Tree, ids: NodeId[], move: QueueMove) =>
  step(tree, (t) => apply(t, queueChanges(t.map, ids, move)));

/** What waits, in the order it opens; the one with the reading mark as `*r`. */
const waits = (tree: Tree, windowId: NodeId = 'w') =>
  waitingTabs(tabsInOrder(tree.map, windowId), tree.require(windowId) as WindowNode)
    .map((t) => (t.readingMark ? `*${t.id}` : t.id))
    .join(' ');

describe('the queue while a tab is being read', () => {
  it('"Open this tab next" goes to the front, the tab being read keeps its mark', () => {
    const tree = setup();
    queue(tree, ['c'], 'next');
    queue(tree, ['e'], 'next');
    expect(waits(tree)).toBe('e c');
    expect(get(tree, 'r').readingMark).toBe(true);
    // The read tab done: the queue, then the window's order goes on after the last one read.
    expect(nextTab(tree.map, 'w', 'order', { after: 'r', exclude: new Set(['r']) })).toEqual({
      id: 'e',
      source: 'queue',
      wrapped: false,
    });
  });

  it('"Add to queue" goes to the end; several go together, in their order in the window', () => {
    const tree = setup();
    queue(tree, ['e'], 'end');
    queue(tree, ['d', 'a'], 'end');
    expect(waits(tree)).toBe('e a d');
    queue(tree, ['f', 'b'], 'next');
    expect(waits(tree)).toBe('b f e a d');
    // One in it already moves with the others, and is there once.
    queue(tree, ['f', 'c'], 'end');
    expect(waits(tree)).toBe('b e a d c f');
  });

  it('up, down, to a place, to the end, out', () => {
    const tree = setup();
    queue(tree, ['a', 'b', 'c', 'd'], 'end');
    queue(tree, ['c'], 'up');
    expect(waits(tree)).toBe('a c b d');
    queue(tree, ['a'], 'down');
    expect(waits(tree)).toBe('c a b d');
    queue(tree, ['d'], 2);
    expect(waits(tree)).toBe('c d a b');
    queue(tree, ['c'], 3);
    expect(waits(tree)).toBe('d a c b');
    queue(tree, ['d'], 99);
    expect(waits(tree)).toBe('a c b d');
    queue(tree, ['b'], -4);
    expect(waits(tree)).toBe('b a c d');
    queue(tree, ['b'], 'end');
    queue(tree, ['c'], 'remove');
    expect(waits(tree)).toBe('a d b');
    expect(get(tree, 'c')).not.toHaveProperty('queueOrder', expect.anything());
    // Tabs dropped on a place that join there: the first at it, the others after it.
    queue(tree, ['f', 'b', 'e'], 2);
    expect(waits(tree)).toBe('a b e f d');
  });

  it('changes nothing where nothing changes: no step to undo', () => {
    const tree = setup();
    queue(tree, ['a', 'b'], 'end');
    const same: [NodeId[], QueueMove][] = [
      [['a'], 'next'],
      [['a'], 'up'],
      [['b'], 'down'],
      [['b'], 'end'],
      [['b'], 2],
      [['b'], Number.POSITIVE_INFINITY],
      [['c'], 'up'],
      [['c'], 'down'],
      [['c'], 'remove'],
      [[], 'next'],
    ];
    for (const [ids, move] of same) expect(queueChanges(tree.map, ids, move)).toEqual([]);
    expect(waits(tree)).toBe('a b');
  });

  it('a tab put between two others changes only itself', () => {
    const tree = setup();
    queue(tree, ['a', 'b', 'c'], 'end');
    expect(queueChanges(tree.map, ['f'], 2)).toEqual([{ id: 'f', queueOrder: 1.5 }]);
    expect(queueChanges(tree.map, ['c'], 2)).toEqual([{ id: 'c', queueOrder: 1.5 }]);
    expect(queueChanges(tree.map, ['f'], 'next')).toEqual([{ id: 'f', queueOrder: 0 }]);
    expect(queueChanges(tree.map, ['f'], 'end')).toEqual([{ id: 'f', queueOrder: 4 }]);
  });

  it('at random too: the queue first, then chance', () => {
    const tree = setup({ mode: 'random' });
    queue(tree, ['e'], 'end');
    expect(nextTab(tree.map, 'w', 'random', { random: () => 0 })?.id).toBe('e');
    expect(shownQueues(tree.map).get('w')?.next).toBe('e');
    // "Open a random tab" asks for chance only.
    expect(nextTab(tree.map, 'w', 'random', { random: () => 0, ignoreMark: true })?.id).toBe('a');
    queue(tree, ['e'], 'remove');
    expect(shownQueues(tree.map).get('w')?.next).toBeUndefined();
  });

  it('a device on a version without the queue marked a saved tab: that one is first', () => {
    const tree = setup();
    queue(tree, ['a'], 'end');
    step(tree, (t) => {
      t.update<TabNode>('r', { readingMark: undefined });
      t.update<TabNode>('e', { readingMark: true });
    });
    expect(waits(tree)).toBe('*e a');
    queue(tree, ['b'], 1);
    expect(waits(tree)).toBe('*b e a');
  });
});

describe('the queue of a closed window', () => {
  it('a tab whose reading was interrupted is first; another chosen instead, it waits no more', () => {
    const tree = setup({ closed: true });
    queue(tree, ['b', 'c'], 'end');
    expect(waits(tree)).toBe('*r b c');
    expect(get(tree, 'r').queueOrder).toBeUndefined();
    queue(tree, ['e'], 'next');
    expect(waits(tree)).toBe('*e b c');
    // Chosen, not interrupted: the next one chosen goes before it.
    queue(tree, ['f'], 'next');
    expect(waits(tree)).toBe('*f e b c');
  });

  it('moved past, or others put before it: the interrupted tab stays in the queue', () => {
    const tree = setup({ closed: true });
    queue(tree, ['b', 'c'], 'end');
    queue(tree, ['b'], 'up');
    expect(waits(tree)).toBe('*b r c');
    queue(tree, ['f', 'e'], 1);
    expect(waits(tree)).toBe('*e f b r c');
    queue(tree, ['e'], 'remove');
    expect(waits(tree)).toBe('*f b r c');
  });

  it('the first that waits carries the mark, so that an older version opens it first', () => {
    const tree = setup({ closed: true });
    tree.update<TabNode>('r', { readingMark: undefined });
    queue(tree, ['e'], 'end');
    expect(waits(tree)).toBe('*e');
    queue(tree, ['b'], 'end');
    queue(tree, ['e'], 'down');
    expect(waits(tree)).toBe('*b e');
  });

  it('the interrupted tab alone is no queue; added to it, it is', () => {
    const tree = setup({ closed: true });
    expect(queuePlace(tree.map, 'r')).toBeUndefined();
    expect(hasQueue(tree.map, 'w')).toBe(false);
    expect(clearQueueChanges(tree.map, 'w')).toEqual([]);
    queue(tree, ['r'], 'end');
    expect(queuePlace(tree.map, 'r')).toEqual({ place: 1, count: 1 });
    expect(waits(tree)).toBe('*r');
  });

  it('"Remove from queue" and "Clear queue" on a chosen tab: the mark does not jump on from it', () => {
    for (const clear of [false, true]) {
      const tree = setup({ closed: true });
      queue(tree, ['e'], 'next');
      if (clear) step(tree, (t) => apply(t, clearQueueChanges(t.map, 'w')));
      else queue(tree, ['e'], 'remove');
      expect(waits(tree)).toBe('');
      expect(nextTab(tree.map, 'w', 'order')?.id).toBe('r');
    }
  });

  it('"Clear queue" keeps the mark of the interrupted tab, and of the one being read', () => {
    const closed = setup({ closed: true });
    queue(closed, ['b', 'c'], 'end');
    step(closed, (t) => apply(t, clearQueueChanges(t.map, 'w')));
    expect(waits(closed)).toBe('*r');
    const open = setup();
    // b is open beside the one being read and would wait again once saved.
    queue(open, ['b', 'c'], 'end');
    open.update<TabNode>('b', { chromeTabId: 2 });
    step(open, (t) => apply(t, clearQueueChanges(t.map, 'w')));
    expect([get(open, 'b').queueOrder, get(open, 'c').queueOrder]).toEqual([undefined, undefined]);
    expect(get(open, 'r').readingMark).toBe(true);
  });
});

describe('a queued tab that goes: the rest moves up, in the same step', () => {
  /** a, b, c wait behind r. */
  const three = (closed = false) => {
    const tree = setup({ closed });
    queue(tree, ['a', 'b', 'c'], 'end');
    return tree;
  };

  it('deleted', () => {
    const tree = three();
    step(tree, (t) => t.remove('b'));
    expect(waits(tree)).toBe('a c');
    expect(shownQueues(tree.map).get('w')?.places).toEqual(
      new Map([
        ['a', 1],
        ['c', 2],
      ]),
    );
  });

  it('moved to another window, pinned or marked "Open with the window": it loses its place', () => {
    const tree = three();
    step(tree, (t) => t.move('a', 'x'));
    step(tree, (t) => t.update<TabNode>('b', { pinned: true }));
    step(tree, (t) => t.update<TabNode>('c', { startTab: true }));
    expect(waits(tree)).toBe('');
    expect(waits(tree, 'x')).toBe('');
    for (const id of ['a', 'b', 'c']) expect(get(tree, id).queueOrder).toBeUndefined();
    // Nothing else was touched: the tab being read keeps its mark.
    expect(get(tree, 'r').readingMark).toBe(true);
  });

  it('moved to another window while tab by tab is off: it does not join a queue there', () => {
    const tree = three();
    tree.update<WindowNode>('w', { nextOnClose: undefined });
    tree.takeChanges();
    step(tree, (t) => t.move('a', 'x'));
    expect(waits(tree, 'x')).toBe('');
  });

  it('moved along below a tab, in a group or with its window: it waits in no queue there', () => {
    const moves: ((tree: Tree, to: NodeId) => void)[] = [
      (t, to) => t.move('c', to),
      (t, to) => t.move('g', to),
      // A window merged into another: what stands in it moves, then it goes.
      (t, to) => {
        for (const id of [...t.require('w').children]) t.move(id, to);
        t.remove('w');
      },
    ];
    for (const [i, move] of moves.entries()) {
      for (const to of ['x', 'v', 'p']) {
        const tree = setup();
        // v is not worked tab by tab; p stands in another list.
        const window = { type: 'window', chromeWindowId: null, createdAt: 0 } as const;
        tree.insert({ ...window, id: 'v' }, ROOT_ID);
        tree.insert(
          { ...window, id: 'p', nextOnClose: 'order', listId: 'other' as ListId },
          ROOT_ID,
        );
        tree.insert(
          {
            id: 'g',
            type: 'group',
            chromeGroupId: null,
            title: '',
            color: 'blue',
            collapsed: false,
          },
          'w',
        );
        tree.insert(tab('h'), 'g');
        tree.insert(tab('k'), 'h');
        queue(tree, ['a', 'd', 'k'], 'end');
        step(tree, (t) => move(t, to));
        for (const id of i === 0 ? ['d'] : i === 1 ? ['k'] : ['a', 'd', 'k']) {
          expect(get(tree, id).queueOrder, `move ${i} to ${to}: ${id}`).toBeUndefined();
        }
        if (to !== 'v') expect(waits(tree, to)).toBe('');
        if (i < 2) expect(waits(tree)).toBe(i === 0 ? 'a k' : 'a d');
      }
    }
  });

  it('moved within its window along with another tab it keeps its place', () => {
    const tree = setup();
    queue(tree, ['d', 'a'], 'end');
    step(tree, (t) => t.move('c', 'f'));
    expect(waits(tree)).toBe('a d');
    // Out and back in one step: as if nothing happened.
    step(tree, (t) => {
      t.move('c', 'x');
      t.move('c', 'w');
    });
    expect(waits(tree)).toBe('a d');
  });

  it('moved within its window it keeps its place', () => {
    const tree = three();
    step(tree, (t) => t.move('c', 'w', 0));
    step(tree, (t) => t.move('b', 'f'));
    expect(waits(tree)).toBe('a b c');
  });

  it('opened on its own: it is being read, and waits no more', () => {
    const tree = three(true);
    step(tree, (t) => {
      t.update<TabNode>('b', { chromeTabId: 5 });
      apply(t, markOnOpening(t.map, 'b'));
    });
    expect(get(tree, 'b')).toMatchObject({ readingMark: true, queueOrder: undefined });
    expect(waits(tree)).toBe('a c');
  });

  it('opened beside the one being read: no number, its place comes back when it is kept', () => {
    const tree = three();
    step(tree, (t) => {
      t.update<TabNode>('a', { chromeTabId: 5 });
      apply(t, markOnOpening(t.map, 'a'));
    });
    expect(waits(tree)).toBe('b c');
    step(tree, (t) => t.update<TabNode>('a', { chromeTabId: null }));
    expect(waits(tree)).toBe('a b c');
  });

  it('opened with its whole window: only the one with the mark is being read', () => {
    const tree = setup({ closed: true });
    queue(tree, ['a'], 'next');
    queue(tree, ['b'], 'end');
    for (const id of ['a', 'b']) tree.update<TabNode>(id, { chromeTabId: id === 'a' ? 5 : 6 });
    expect(readOnOpening(tree.map, 'b')).toEqual([]);
    expect(readOnOpening(tree.map, 'a')).toEqual([{ id: 'a', queueOrder: undefined }]);
    expect(readOnOpening(tree.map, 'w')).toEqual([]);
  });

  it('the tab being read deleted while the first of the queue opens: that one takes the mark', () => {
    const tree = three();
    step(tree, (t) => {
      t.update<TabNode>('a', { chromeTabId: 5 });
      t.remove('r');
    });
    expect(get(tree, 'a')).toMatchObject({ readingMark: true, queueOrder: undefined });
    expect(waits(tree)).toBe('b c');
  });

  it('the marked tab gone while others wait: the first of them takes the mark, the queue goes on', () => {
    for (const closed of [false, true]) {
      const tree = three(closed);
      step(tree, (t) => t.remove('r'));
      expect(waits(tree)).toBe('*a b c');
    }
    // With the queue empty it jumps as before, to the tab after its place.
    const empty = setup({ closed: true });
    step(empty, (t) => t.remove('r'));
    expect(waits(empty)).toBe('*a');
  });
});

describe('where the queue is offered', () => {
  it('on saved tabs of a window worked tab by tab, no start tabs, not in the archive', () => {
    const tree = setup();
    expect(queueWindowOf(tree.map, 'a')?.id).toBe('w');
    for (const id of ['r', 'w', 'gone']) expect(queueWindowOf(tree.map, id)).toBeUndefined();
    tree.update<TabNode>('a', { pinned: true });
    tree.update<TabNode>('b', { startTab: true });
    for (const id of ['a', 'b']) {
      expect(queueWindowOf(tree.map, id)).toBeUndefined();
      expect(queueChanges(tree.map, [id], 'next')).toEqual([]);
    }
    queue(tree, ['c', 'e'], 'end');
    tree.update<WindowNode>('w', { archivedAt: 1 });
    expect(queueChanges(tree.map, ['e'], 'next')).toEqual([]);
    expect(clearQueueChanges(tree.map, 'w')).toEqual([]);
    expect(shownQueues(tree.map).has('w')).toBe(false);
    tree.update<WindowNode>('w', { archivedAt: undefined, nextOnClose: undefined });
    expect(queueChanges(tree.map, ['e'], 'next')).toEqual([]);
    expect(shownQueues(tree.map).has('w')).toBe(false);
    // Switched on again: it is as it was.
    tree.update<WindowNode>('w', { nextOnClose: 'order' });
    expect(waits(tree)).toBe('c e');
  });

  it('"Open this tab next" not on the one that opens next anyway', () => {
    const tree = setup();
    expect(canOpenNext(tree.map, 'a')).toBe(false);
    queue(tree, ['c'], 'end');
    expect(canOpenNext(tree.map, 'a')).toBe(true);
    expect(canOpenNext(tree.map, 'c')).toBe(false);
  });

  it('the places of the rows: what waits from 1, else only the one that opens next', () => {
    const tree = setup({ closed: true });
    queue(tree, ['e'], 'end');
    const shown = shownQueues(tree.map);
    expect(shown.get('w')).toEqual({
      next: 'r',
      places: new Map([
        ['r', 1],
        ['e', 2],
      ]),
    });
    expect(shown.get('x')).toEqual({ next: 'y', places: new Map() });
    expect(queuePlace(tree.map, 'e')).toEqual({ place: 2, count: 2 });
    expect(queuePlace(tree.map, 'b')).toBeUndefined();
    expect(queuePlace(tree.map, 'w')).toBeUndefined();
  });

  it('dragged tabs: all of them may wait, in one window', () => {
    const tree = setup();
    expect(queueTakes(tree.map, ['a', 'd'])).toBe('w');
    expect(queueTakes(tree.map, ['a', 'y'])).toBeUndefined();
    expect(queueTakes(tree.map, ['a', 'r'])).toBeUndefined();
    expect(queueTakes(tree.map, ['w'])).toBeUndefined();
    expect(queueTakes(tree.map, [])).toBeUndefined();
  });

  it('tabs selected in two windows each join the queue of their own', () => {
    const tree = setup();
    queue(tree, ['z', 'b', 'y', 'a'], 'end');
    expect(waits(tree)).toBe('a b');
    expect(waits(tree, 'x')).toBe('*y z');
  });

  it('the place dropped tabs get: behind those that stay at the latest', () => {
    const tree = setup();
    queue(tree, ['a', 'b', 'c', 'd'], 'end');
    const drops: [NodeId[], number, number][] = [
      [['a', 'b'], 4, 3],
      [['a', 'b'], 3, 3],
      [['a'], 4, 4],
      [['f'], 2, 2],
      [['e', 'f'], 4, 4],
      [[], 2, 2],
    ];
    for (const [ids, place, lands] of drops) expect(placeOf(tree.map, ids, place)).toBe(lands);
    queue(tree, ['a', 'b'], 4);
    expect(waits(tree)).toBe('c d a b');
    expect(queuePlace(tree.map, 'a')?.place).toBe(3);
  });

  it('a place typed in: a whole number, at least 1', () => {
    expect(['3', ' 12 ', '0', '-5', '+2'].map(placeTyped)).toEqual([3, 12, 1, 1, 2]);
    expect(['', 'x', '1.5', '2 3', '1e3'].map(placeTyped)).toEqual(Array(5).fill(undefined));
  });
});

describe('the numbers behind the places', () => {
  it('the same number twice (two devices at once): by id, and a tab still goes between them', () => {
    const tree = setup();
    for (const id of ['c', 'a', 'b']) tree.update<TabNode>(id, { queueOrder: 7 });
    expect(waits(tree)).toBe('a b c');
    queue(tree, ['f'], 2);
    expect(waits(tree)).toBe('a f b c');
    expect(['a', 'f', 'b', 'c'].map((id) => get(tree, id).queueOrder)).toEqual([1, 2, 3, 4]);
  });

  it('halved until nothing fits between, or at the largest number: counted anew', () => {
    const tree = setup();
    queue(tree, ['a', 'b', 'c', 'd'], 'end');
    for (let i = 0; i < 200; i++) queue(tree, [i % 2 ? 'b' : 'c'], 2);
    expect(waits(tree)).toBe('a b c d');
    const orders = ['a', 'b', 'c', 'd'].map((id) => get(tree, id).queueOrder!);
    expect(new Set(orders).size).toBe(4);
    tree.update<TabNode>('d', { queueOrder: MAX_QUEUE_ORDER });
    queue(tree, ['f'], 'end');
    expect(waits(tree)).toBe('a b c d f');
    tree.update<TabNode>('a', { queueOrder: -MAX_QUEUE_ORDER });
    queue(tree, ['e'], 'next');
    expect(waits(tree)).toBe('e a b c d f');
    for (const t of tabsInOrder(tree.map, 'w')) {
      expect(Math.abs(t.queueOrder ?? 0)).toBeLessThanOrEqual(MAX_QUEUE_ORDER);
    }
  });

  it('the marked tab first whatever its number: the tabs not moved keep their order later', () => {
    const tree = setup();
    queue(tree, ['a', 'b', 'c'], 'end');
    step(tree, (t) => {
      t.update<TabNode>('a', { chromeTabId: 5 });
      apply(t, markOnOpening(t.map, 'a'));
    });
    step(tree, (t) => t.remove('r'));
    step(tree, (t) => t.update<TabNode>('a', { chromeTabId: null }));
    expect(waits(tree)).toBe('*b a c');
    queue(tree, ['c'], 'next');
    expect(waits(tree)).toBe('*c b a');
    // Two marks, from two devices: the first in the window is first.
    const merged = setup({ closed: true });
    merged.update<TabNode>('r', { readingMark: undefined });
    merged.update<TabNode>('b', { queueOrder: 2, readingMark: true });
    merged.update<TabNode>('c', { queueOrder: 0, readingMark: true });
    merged.update<TabNode>('a', { queueOrder: 4 });
    merged.takeChanges();
    expect(waits(merged)).toBe('*b *c a');
    queue(merged, ['a'], 1);
    expect(waits(merged)).toBe('*a b c');
  });

  it('any run of steps with queued tabs open and the mark on any tab: the order asked for, also once the mark goes', () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const all = ['r', 'a', 'b', 'c', 'd', 'e', 'f'];
    const ids = (tree: Tree) => waits(tree).replaceAll('*', '').split(' ').filter(Boolean);
    let moves = 0;
    for (let round = 0; round < 150; round++) {
      const tree = setup({ closed: round % 2 === 0 });
      for (let i = 0; i < 25; i++) {
        const one = all[random(all.length)]!;
        const was = get(tree, one);
        if (random(3) === 0) {
          step(tree, (t) => {
            if (was.chromeTabId !== null) t.update<TabNode>(one, { chromeTabId: null });
            else if (random(2) === 0) {
              t.update<TabNode>(one, { chromeTabId: 10 + all.indexOf(one) });
              apply(t, markOnOpening(t.map, one));
            } else if (!all.some((id) => get(t, id).chromeTabId !== null)) {
              // As an older version chooses a tab.
              for (const id of all) t.update<TabNode>(id, { readingMark: undefined });
              t.update<TabNode>(one, { readingMark: true });
            }
          });
          continue;
        }
        const before = ids(tree);
        const numbered = new Set(before.filter((id) => get(tree, id).queueOrder !== undefined));
        const moving = all.filter((id) => random(4) === 0 && get(tree, id).chromeTabId === null);
        const move = (['next', 'end', 1 + random(8)] as const)[random(3)]!;
        const changes = queueChanges(tree.map, moving, move);
        if (changes.length === 0) continue;
        moves++;
        const rest = before.filter((id) => !moving.includes(id));
        const at = move === 'end' ? rest.length : move === 'next' ? 0 : move - 1;
        const stay = move === 'next' ? rest.filter((id) => numbered.has(id)) : rest;
        const wanted = [...stay.slice(0, at), ...moving, ...stay.slice(at)];
        step(tree, (t) => apply(t, changes));
        expect(ids(tree), `round ${round}, step ${i}`).toEqual(wanted);
        // The numbers alone give the same order, for when the mark has gone on.
        const alone = wanted.filter((id) => get(tree, id).queueOrder !== undefined);
        const byNumber = [...alone].sort(
          (a, b) => get(tree, a).queueOrder! - get(tree, b).queueOrder! || (a < b ? -1 : 1),
        );
        expect(byNumber, `round ${round}, step ${i}`).toEqual(alone);
      }
    }
    expect(moves).toBeGreaterThan(1000);
  });

  it('any run of steps: each queue is what a plain list would be, and the mark is where it belongs', () => {
    let seed = 1;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    for (let round = 0; round < 60; round++) {
      const tree = setup({ closed: round % 2 === 0 });
      // The model: what waits, as a list; whether r still waits by its mark alone.
      let list = round % 2 === 0 ? ['r'] : [];
      let chosen = new Set<NodeId>();
      const all =
        round % 2 === 0 ? ['r', 'a', 'b', 'c', 'd', 'e', 'f'] : ['a', 'b', 'c', 'd', 'e', 'f'];
      for (let i = 0; i < 25; i++) {
        const ids = all.filter(() => random(4) === 0);
        const move = (['next', 'end', 'remove', 1 + random(8)] as const)[random(4)]!;
        const rest = list.filter((id) => !ids.includes(id));
        if (ids.length === 0) continue;
        const before = list;
        if (move === 'remove') list = rest;
        else if (move === 'end') list = [...rest, ...ids];
        else if (move === 'next') list = [...ids, ...rest.filter((id) => chosen.has(id))];
        else list = [...rest.slice(0, move - 1), ...ids, ...rest.slice(move - 1)];
        // The interrupted tab has a number of its own once it was moved or stands behind another.
        chosen = new Set(
          list.filter((id, at) => id !== 'r' || at > 0 || ids.includes('r') || chosen.has('r')),
        );
        queue(tree, ids, move);
        if (
          list.length === 0 &&
          before[0] === 'r' &&
          ids.includes('r') &&
          get(tree, 'a').readingMark
        ) {
          // Its reading given up with nothing else waiting: the mark went on to the next tab.
          break;
        }
        const marked = round % 2 === 0 && list.length > 0 ? `*${list[0]}` : list[0];
        expect(waits(tree), `round ${round}, step ${i}`).toBe(
          [marked, ...list.slice(1)].filter(Boolean).join(' '),
        );
      }
    }
  });

  it('is quick when thousands of tabs move along', { timeout: LONG_TEST_MS }, () => {
    const tree = setup();
    tree.insert(tab('top'), 'w');
    for (let i = 0; i < 6000; i++) tree.insert(tab(`t${i}`, { queueOrder: i }), 'top');
    tree.takeChanges();
    tree.move('top', 'x');
    const start = performance.now();
    const changes = settleMarks(tree.pendingChanges().previous, tree.map);
    expectInBudget('6000 queued tabs moved along', 500, performance.now() - start);
    expect(changes).toHaveLength(6000);
  });

  it('is quick in a long window', { timeout: LONG_TEST_MS }, () => {
    const tree = Tree.empty();
    tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, nextOnClose: 'order' },
      ROOT_ID,
    );
    const ids = Array.from({ length: 6000 }, (_, i) => `t${i}`);
    for (const id of ids) tree.insert(tab(id), 'w');
    tree.takeChanges();
    let start = performance.now();
    queue(tree, ids, 'end');
    expectInBudget('6000 tabs into the queue', 500, performance.now() - start);
    start = performance.now();
    for (let i = 0; i < 20; i++) {
      queue(tree, [ids[5000 + i]!], 2);
      expect(
        shownQueues(tree.map)
          .get('w')
          ?.places.get(ids[5000 + i]!),
      ).toBe(2);
    }
    expectInBudget('20 moves in a queue of 6000', 1000, performance.now() - start);
  });
});
