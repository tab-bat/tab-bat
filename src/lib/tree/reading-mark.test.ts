import { describe, expect, it } from 'vitest';
import { expectInBudget, LONG_TEST_MS } from '../test/large';
import { markedTab, nextShown, nextTab, tabsInOrder } from './next-tab';
import {
  carriesMark,
  markOnFront,
  markOnly,
  markOnOpening,
  markOnSwitchOn,
  settleMarks,
  type MarkChange,
} from './reading-mark';
import { canOpenNext, queueChanges, shownQueues } from './queue';
import { Tree } from './tree';
import { ROOT_ID, type NodeId, type TabNode, type TreeNode, type WindowNode } from './types';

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
 * A window worked through tab by tab in order: a (open, being read, marked), b, c (saved),
 * a group with d and e (saved), f (saved); and another window x with y.
 */
function setup(mode: 'order' | 'random' = 'order') {
  const tree = Tree.empty();
  tree.insert(
    { id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0, nextOnClose: mode },
    ROOT_ID,
  );
  tree.insert(tab('a', { chromeTabId: 1, active: true, readingMark: true }), 'w');
  tree.insert(tab('b'), 'w');
  tree.insert(tab('c'), 'b');
  tree.insert(
    { id: 'g', type: 'group', chromeGroupId: null, title: '', color: 'blue', collapsed: false },
    'w',
  );
  tree.insert(tab('d'), 'g');
  tree.insert(tab('e'), 'g');
  tree.insert(tab('f'), 'w');
  tree.insert({ id: 'x', type: 'window', chromeWindowId: null, createdAt: 0 }, ROOT_ID);
  tree.insert(tab('y'), 'x');
  tree.takeChanges();
  return tree;
}

/** The tabs of window w that carry the mark, in order. */
const marks = (tree: Tree, windowId: NodeId = 'w') =>
  tabsInOrder(tree.map, windowId)
    .filter((n) => n.readingMark === true)
    .map((n) => n.id);

/** Applies changes as the background does. */
function apply(tree: Tree, changes: readonly MarkChange[]) {
  for (const { id, ...fields } of changes) tree.update<TabNode>(id, fields);
}

/** Whether the row of a tab shows "Opens next", as the view asks it. */
const showsOpensNext = (nodes: ReadonlyMap<NodeId, TreeNode>, id: NodeId, windowId = 'w') =>
  shownQueues(nodes).get(windowId)?.next === id;

/** Settles after what `step` did to the tree, as a save does. */
function settle(tree: Tree, step: (tree: Tree) => void): MarkChange[] {
  step(tree);
  const changes = settleMarks(tree.pendingChanges().previous, tree.map);
  apply(tree, changes);
  tree.takeChanges();
  return changes;
}

describe('the next tab with a reading mark', () => {
  it('a marked saved tab opens next, in order and at random', () => {
    for (const mode of ['order', 'random'] as const) {
      const tree = setup(mode);
      apply(tree, markOnly(tree.map, 'w', 'd'));
      expect(nextTab(tree.map, 'w', mode)).toEqual({ id: 'd', source: 'mark', wrapped: false });
      expect(nextTab(tree.map, 'w', mode, { after: 'a', exclude: new Set(['a']) })?.id).toBe('d');
    }
  });

  it('in order: the first saved tab after the marked one, which is open; from the top at the end', () => {
    const tree = setup();
    expect(nextTab(tree.map, 'w', 'order')).toEqual({ id: 'b', source: 'order', wrapped: false });
    apply(tree, markOnly(tree.map, 'w', 'f'));
    tree.update<TabNode>('f', { chromeTabId: 6 });
    // The mark's place counts, not the closed tab's.
    expect(nextTab(tree.map, 'w', 'order', { after: 'a' })).toEqual({
      id: 'b',
      source: 'order',
      wrapped: true,
    });
  });

  it('without a mark: after the closed tab, as before', () => {
    const tree = setup();
    tree.update<TabNode>('a', { readingMark: undefined });
    expect(nextTab(tree.map, 'w', 'order', { after: 'd' })?.id).toBe('e');
    expect(nextTab(tree.map, 'w', 'order')?.id).toBe('b');
  });

  it('two marks (from two devices): the first in the window order counts', () => {
    const tree = setup();
    tree.update<TabNode>('a', { readingMark: undefined });
    tree.update<TabNode>('e', { readingMark: true });
    tree.update<TabNode>('c', { readingMark: true });
    expect(markedTab(tabsInOrder(tree.map, 'w'), tree.require('w') as WindowNode)?.id).toBe('c');
    expect(nextTab(tree.map, 'w', 'order')?.id).toBe('c');
    // The next move clears the others.
    apply(tree, markOnly(tree.map, 'w', 'f'));
    expect(marks(tree)).toEqual(['f']);
  });

  it('a pinned tab is never next, also with the mark', () => {
    const tree = setup();
    apply(tree, markOnly(tree.map, 'w', 'd'));
    tree.update<TabNode>('d', { pinned: true });
    expect(nextTab(tree.map, 'w', 'order', { after: 'a' })?.id).toBe('b');
    expect(markedTab(tabsInOrder(tree.map, 'w'), tree.require('w') as WindowNode)).toBeUndefined();
  });

  it('"Open a random tab" ignores the mark', () => {
    const tree = setup('random');
    apply(tree, markOnly(tree.map, 'w', 'f'));
    expect(nextTab(tree.map, 'w', 'random', { ignoreMark: true, random: () => 0 })).toEqual({
      id: 'b',
      source: 'random',
      wrapped: false,
    });
  });
});

describe('"Opens next" in the tree', () => {
  it('in order always: the marked saved tab, else the first saved after the mark', () => {
    const tree = setup();
    expect(nextShown(tree.map, 'w')).toBe('b');
    expect(showsOpensNext(tree.map, 'b', 'w')).toBe(true);
    expect(showsOpensNext(tree.map, 'c', 'w')).toBe(false);
    apply(tree, markOnly(tree.map, 'w', 'e'));
    expect(nextShown(tree.map, 'w')).toBe('e');
    // Without any mark: the first saved tab.
    tree.update<TabNode>('e', { readingMark: undefined });
    expect(nextShown(tree.map, 'w')).toBe('b');
  });

  it('at random only on a marked saved tab; never on the open tab being read', () => {
    const tree = setup('random');
    expect(nextShown(tree.map, 'w')).toBeUndefined();
    expect(showsOpensNext(tree.map, 'a', 'w')).toBe(false);
    apply(tree, markOnly(tree.map, 'w', 'e'));
    expect(nextShown(tree.map, 'w')).toBe('e');
    expect(showsOpensNext(tree.map, 'e', 'w')).toBe(true);
  });

  it('not while tab by tab is off, nor outside a window, nor on open or pinned tabs', () => {
    const tree = setup();
    tree.update<WindowNode>('w', { nextOnClose: undefined });
    expect(nextShown(tree.map, 'w')).toBeUndefined();
    expect(showsOpensNext(tree.map, 'b', 'w')).toBe(false);
    expect(showsOpensNext(tree.map, 'b', 'g')).toBe(false);
    expect(nextShown(tree.map, 'g')).toBeUndefined();
    tree.update<WindowNode>('w', { nextOnClose: 'order' });
    tree.update<TabNode>('b', { pinned: true });
    expect(showsOpensNext(tree.map, 'b', 'w')).toBe(false);
    expect(showsOpensNext(tree.map, 'a', 'w')).toBe(false);
  });

  it('not in the archive: neither shown nor offered there', () => {
    const tree = setup();
    expect(canOpenNext(tree.map, 'c')).toBe(true);
    tree.update<WindowNode>('w', { archivedAt: 5 });
    expect(showsOpensNext(tree.map, 'b', 'w')).toBe(false);
    expect(canOpenNext(tree.map, 'c')).toBe(false);
  });
});

describe('"Open this tab next"', () => {
  it('on a saved, unpinned tab of a window worked tab by tab, not on the one next anyway', () => {
    const tree = setup();
    expect(canOpenNext(tree.map, 'b')).toBe(false);
    expect(canOpenNext(tree.map, 'd')).toBe(true);
    // Open, pinned, not a tab, in a window not worked tab by tab.
    expect(canOpenNext(tree.map, 'a')).toBe(false);
    tree.update<TabNode>('f', { pinned: true });
    expect(canOpenNext(tree.map, 'f')).toBe(false);
    expect(canOpenNext(tree.map, 'g')).toBe(false);
    expect(canOpenNext(tree.map, 'y')).toBe(false);
  });

  it('in a closed window: the mark goes there alone, in both modes, and the interrupted tab waits no more', () => {
    for (const mode of ['order', 'random'] as const) {
      const tree = setup(mode);
      tree.update<TabNode>('a', { chromeTabId: null });
      tree.update<WindowNode>('w', { chromeWindowId: null });
      const changes = queueChanges(tree.map, ['d'], 'next');
      expect(changes).toEqual([
        { id: 'a', readingMark: undefined },
        { id: 'd', readingMark: true, queueOrder: 1 },
      ]);
      apply(tree, changes);
      expect(marks(tree)).toEqual(['d']);
      // Now it is next: not offered again, and nothing changes.
      expect(canOpenNext(tree.map, 'd')).toBe(false);
      expect(queueChanges(tree.map, ['d'], 'next')).toEqual([]);
    }
  });

  it('at random: offered on every saved tab but the marked one', () => {
    const tree = setup('random');
    expect(['b', 'c', 'd', 'e', 'f'].every((id) => canOpenNext(tree.map, id))).toBe(true);
  });
});

describe('the mark moves to a tab that opens alone', () => {
  it('a saved tab Tab-Bat opens while no other unpinned tab is open takes it', () => {
    const tree = setup();
    tree.update<TabNode>('a', { chromeTabId: null });
    tree.insert(tab('p', { pinned: true, chromeTabId: 9 }), 'w', 0);
    tree.update<TabNode>('b', { chromeTabId: 2 });
    expect(markOnOpening(tree.map, 'b')).toEqual([
      { id: 'a', readingMark: undefined },
      { id: 'b', readingMark: true },
    ]);
  });

  it('a tab that opens beside another open one does not move it, nor a pinned one', () => {
    const tree = setup();
    tree.update<TabNode>('d', { chromeTabId: 4 });
    expect(markOnOpening(tree.map, 'd')).toEqual([]);
    tree.update<TabNode>('a', { chromeTabId: null });
    tree.update<TabNode>('d', { pinned: true });
    expect(markOnOpening(tree.map, 'd')).toEqual([]);
  });

  it('only in a window worked tab by tab, and only for tabs', () => {
    const tree = setup();
    tree.update<TabNode>('y', { chromeTabId: 8 });
    expect(markOnOpening(tree.map, 'y')).toEqual([]);
    expect(markOnOpening(tree.map, 'g')).toEqual([]);
    expect(markOnOpening(tree.map, 'nothing')).toEqual([]);
  });
});

describe('switching tab by tab on again', () => {
  it('in an open window: the mark goes to the tab in front', () => {
    const tree = setup();
    tree.update<TabNode>('a', { active: false });
    tree.update<TabNode>('e', { chromeTabId: 5, active: true });
    expect(markOnSwitchOn(tree.map, 'w')).toEqual([
      { id: 'a', readingMark: undefined },
      { id: 'e', readingMark: true },
    ]);
  });

  it('a closed window, a pinned tab in front, off, or no window: as it is', () => {
    const tree = setup();
    tree.update<TabNode>('a', { pinned: true });
    expect(markOnSwitchOn(tree.map, 'w')).toEqual([]);
    tree.update<WindowNode>('w', { chromeWindowId: null });
    expect(markOnSwitchOn(tree.map, 'w')).toEqual([]);
    tree.update<WindowNode>('w', { chromeWindowId: 1, nextOnClose: undefined });
    expect(markOnSwitchOn(tree.map, 'w')).toEqual([]);
    expect(markOnSwitchOn(tree.map, 'a')).toEqual([]);
  });

  it('a pinned tab in front leaves the mark on the saved tab that carries it', () => {
    const tree = setup();
    apply(tree, markOnly(tree.map, 'w', 'c'));
    tree.update<TabNode>('a', { active: false });
    tree.insert(tab('p', { chromeTabId: 9, pinned: true, active: true }), 'w', 0);
    expect(markOnSwitchOn(tree.map, 'w')).toEqual([]);
  });
});

describe('the marked tab deleted while its successor opens first', () => {
  for (const mode of ['order', 'random'] as const) {
    it(`${mode}: the tab opened in the same step takes the mark, as after a close in the browser`, () => {
      const tree = setup(mode);
      settle(tree, (t) => {
        t.update<TabNode>('b', { chromeTabId: 2 });
        t.remove('a');
      });
      expect(marks(tree)).toEqual(['b']);
    });
  }

  it('a pinned tab open beside it does not count: the opened tab takes the mark', () => {
    const tree = setup();
    tree.insert(tab('p', { chromeTabId: 9, pinned: true }), 'w', 0);
    tree.takeChanges();
    settle(tree, (t) => {
      t.update<TabNode>('b', { chromeTabId: 2 });
      t.remove('a');
    });
    expect(marks(tree)).toEqual(['b']);
  });

  it('a mark on a saved tab is no tab being read: it jumps on, past the tab that opened', () => {
    const tree = setup();
    apply(tree, markOnly(tree.map, 'w', 'c'));
    tree.takeChanges();
    settle(tree, (t) => {
      t.remove('c');
      t.update<TabNode>('a', { chromeTabId: null });
      t.update<TabNode>('b', { chromeTabId: 2 });
    });
    expect(marks(tree)).toEqual(['d']);
  });

  it('a step that opened more than one saved tab: in order the following saved tab', () => {
    const tree = setup();
    settle(tree, (t) => {
      t.update<TabNode>('b', { chromeTabId: 2 });
      t.update<TabNode>('d', { chromeTabId: 4 });
      t.remove('a');
    });
    expect(marks(tree)).toEqual(['c']);
  });
});

describe('the mark gone without a successor', () => {
  it('deleted: in order it jumps to the following saved tab, in the same step', () => {
    const tree = setup();
    apply(tree, markOnly(tree.map, 'w', 'c'));
    tree.takeChanges();
    settle(tree, (t) => t.remove('c'));
    expect(marks(tree)).toEqual(['d']);
  });

  it('the open marked tab closed and gone beside another: the following saved one', () => {
    const tree = setup();
    tree.update<TabNode>('f', { chromeTabId: 6 });
    tree.takeChanges();
    settle(tree, (t) => t.remove('a'));
    expect(marks(tree)).toEqual(['b']);
  });

  it('from the top at the end of the list; none when nothing is saved', () => {
    const tree = setup();
    apply(tree, markOnly(tree.map, 'w', 'f'));
    tree.takeChanges();
    settle(tree, (t) => t.remove('f'));
    expect(marks(tree)).toEqual(['b']);
    for (const id of ['c', 'd', 'e']) tree.update<TabNode>(id, { chromeTabId: 3 });
    tree.update<TabNode>('a', { chromeTabId: null });
    tree.takeChanges();
    settle(tree, (t) => t.remove('b'));
    // a is saved now, but was not before nor... it is: it counts.
    expect(marks(tree)).toEqual(['a']);
    tree.update<TabNode>('a', { chromeTabId: 1 });
    tree.takeChanges();
    settle(tree, (t) => t.remove('a'));
    expect(marks(tree)).toEqual([]);
  });

  it('worked out on the state before: tabs that went in the same step are not chosen', () => {
    const tree = setup();
    apply(tree, markOnly(tree.map, 'w', 'b'));
    tree.takeChanges();
    settle(tree, (t) => {
      t.remove('b');
      t.remove('d');
    });
    // c was below b and went with it; d went too.
    expect(marks(tree)).toEqual(['e']);
  });

  it('a tab that opened in the same step is not chosen', () => {
    const tree = setup();
    apply(tree, markOnly(tree.map, 'w', 'b'));
    tree.takeChanges();
    settle(tree, (t) => {
      t.move('c', 'w');
      t.remove('b');
      t.update<TabNode>('c', { chromeTabId: 3 });
    });
    expect(marks(tree)).toEqual(['d']);
  });

  it('moved to another window: it carries no mark, and the mark jumps', () => {
    const tree = setup();
    apply(tree, markOnly(tree.map, 'w', 'd'));
    tree.takeChanges();
    settle(tree, (t) => t.move('d', 'x'));
    expect(marks(tree, 'x')).toEqual([]);
    expect(marks(tree)).toEqual(['e']);
  });

  it('pinned: it loses the mark, which jumps', () => {
    const tree = setup();
    apply(tree, markOnly(tree.map, 'w', 'd'));
    tree.takeChanges();
    settle(tree, (t) => t.update<TabNode>('d', { pinned: true }));
    expect(marks(tree)).toEqual(['e']);
  });

  it('closed and kept by a note or star: its mark cleared, it is done, the mark jumps', () => {
    const tree = setup();
    tree.update<TabNode>('b', { chromeTabId: 2 });
    tree.takeChanges();
    settle(tree, (t) => t.update<TabNode>('a', { chromeTabId: null, readingMark: undefined }));
    // a is saved now but was open before: not chosen; b is open.
    expect(marks(tree)).toEqual(['c']);
  });

  it('at random: the mark disappears', () => {
    const tree = setup('random');
    apply(tree, markOnly(tree.map, 'w', 'd'));
    tree.takeChanges();
    settle(tree, (t) => t.remove('d'));
    expect(marks(tree)).toEqual([]);
  });

  it('nothing moves when another mark is set in the same step, or the window is not tab by tab', () => {
    const tree = setup();
    settle(tree, (t) => apply(t, markOnly(t.map, 'w', 'e')));
    expect(marks(tree)).toEqual(['e']);
    tree.update<WindowNode>('w', { nextOnClose: undefined });
    tree.takeChanges();
    settle(tree, (t) => t.remove('e'));
    expect(marks(tree)).toEqual([]);
  });

  it('a second mark (another device) left: it counts, nothing jumps', () => {
    const tree = setup();
    tree.update<TabNode>('e', { readingMark: true });
    tree.takeChanges();
    settle(tree, (t) => t.remove('a'));
    expect(marks(tree)).toEqual(['e']);
  });

  it('the whole window deleted, a moved tab in the same window, or a change of something else: nothing', () => {
    const tree = setup();
    expect(settle(tree, (t) => t.move('a', 'g'))).toEqual([]);
    expect(marks(tree)).toEqual(['a']);
    expect(settle(tree, (t) => t.update<TabNode>('a', { title: 'new' }))).toEqual([]);
    expect(settle(tree, (t) => t.remove('w'))).toEqual([]);
  });

  it('a pinned tab with the mark, or one outside any window, is not followed', () => {
    const tree = setup();
    tree.update<TabNode>('a', { pinned: true });
    tree.takeChanges();
    expect(settle(tree, (t) => t.remove('a'))).toEqual([]);
    const loose = Tree.empty();
    loose.insert({ id: 'n', type: 'note', text: 'n' }, ROOT_ID);
    loose.insert(tab('t', { readingMark: true }), 'n');
    loose.takeChanges();
    expect(settle(loose, (t) => t.remove('t'))).toEqual([]);
  });

  it('is quick in a long window', { timeout: LONG_TEST_MS }, () => {
    const tree = Tree.empty();
    tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0, nextOnClose: 'order' },
      ROOT_ID,
    );
    for (let i = 0; i < 6000; i++) tree.insert(tab(`t${i}`), 'w');
    tree.update<TabNode>('t10', { readingMark: true });
    tree.takeChanges();
    const start = performance.now();
    for (let i = 0; i < 20; i++) {
      settle(tree, (t) => t.remove(marks(t)[0]!));
    }
    expectInBudget('20 jumps of the mark', 500, performance.now() - start);
    expect(marks(tree)).toEqual(['t30']);
  });
});

describe('carriesMark', () => {
  it('only a tab with the mark', () => {
    expect(carriesMark(tab('a', { readingMark: true }))).toBe(true);
    expect(carriesMark(tab('a', { readingMark: false }))).toBe(false);
    expect(carriesMark(null)).toBe(false);
    expect(carriesMark(undefined)).toBe(false);
  });
});

describe('tabs marked "Open with the window"', () => {
  const mark = (tree: Tree, id: NodeId) => tree.update<TabNode>(id, { startTab: true });

  it('are never the next or a random tab, nor offered as the next', () => {
    const tree = setup();
    mark(tree, 'b');
    expect(nextTab(tree.map, 'w', 'order')?.id).toBe('c');
    expect(nextTab(tree.map, 'w', 'random', { random: () => 0 })?.id).toBe('c');
    expect(canOpenNext(tree.map, 'b')).toBe(false);
    expect(showsOpensNext(tree.map, 'b', 'w')).toBe(false);
    // "Open a random tab" of a window with neither mode takes any saved tab.
    tree.update<WindowNode>('w', { nextOnClose: undefined });
    expect(nextTab(tree.map, 'w', 'random', { random: () => 0, ignoreMark: true })?.id).toBe('b');
  });

  it('opened by hand do not take the reading mark, and do not count as open beside another', () => {
    const tree = setup();
    mark(tree, 'b');
    tree.update<TabNode>('a', { chromeTabId: null });
    expect(markOnOpening(tree.map, 'b')).toEqual([]);
    tree.update<TabNode>('b', { chromeTabId: 2 });
    apply(tree, markOnOpening(tree.map, 'd'));
    expect(marks(tree)).toEqual(['d']);
  });

  it('marking the tab that carries the reading mark moves that on, past other marked ones', () => {
    const tree = setup();
    mark(tree, 'b');
    tree.takeChanges();
    settle(tree, (now) => mark(now, 'a'));
    expect(marks(tree)).toEqual(['c']);
  });

  it('a marked tab open beside it does not keep the successor from taking the reading mark', () => {
    const tree = setup();
    tree.update<TabNode>('b', { startTab: true, chromeTabId: 2 });
    tree.takeChanges();
    settle(tree, (now) => {
      now.update<TabNode>('e', { chromeTabId: 3 });
      now.remove('a');
    });
    expect(marks(tree)).toEqual(['e']);
  });

  it('tab by tab switched on with one in front leaves the reading mark where it is', () => {
    const tree = setup();
    mark(tree, 'a');
    expect(markOnSwitchOn(tree.map, 'w')).toEqual([]);
  });
});

describe('a marked tab that moves along inside something else', () => {
  it('carries no mark into the new window, and the mark goes on in the old one', () => {
    const cases: [NodeId, (tree: Tree, to: NodeId) => void, NodeId[]][] = [
      // c stands below b, e in the group g.
      ['c', (t, to) => t.move('b', to), ['d']],
      ['e', (t, to) => t.move('g', to), ['f']],
      ['c', (t, to) => [...t.require('w').children].forEach((id) => t.move(id, to)), []],
    ];
    for (const [marked, move, left] of cases) {
      for (const nextOnClose of ['order', undefined] as const) {
        const tree = setup();
        tree.update<WindowNode>('x', { nextOnClose });
        apply(tree, markOnly(tree.map, 'w', marked));
        tree.takeChanges();
        settle(tree, (t) => move(t, 'x'));
        expect(marks(tree, 'x')).toEqual([]);
        expect(marks(tree)).toEqual(left);
      }
    }
  });

  it('keeps it within its window; at random it goes with the tab', () => {
    const tree = setup();
    apply(tree, markOnly(tree.map, 'w', 'c'));
    tree.takeChanges();
    expect(settle(tree, (t) => t.move('b', 'f'))).toEqual([]);
    expect(marks(tree)).toEqual(['c']);
    const chance = setup('random');
    apply(chance, markOnly(chance.map, 'w', 'c'));
    chance.takeChanges();
    settle(chance, (t) => t.move('b', 'x'));
    expect([marks(chance), marks(chance, 'x')]).toEqual([[], []]);
  });
});

describe('markOnFront (Labs: the reading mark follows the tab in front)', () => {
  /** Window w with a (open, marked, in front) and b, c, d queued; E, F, G open beside a. */
  function issueExample() {
    const tree = setup();
    tree.update<TabNode>('b', { queueOrder: 1 });
    tree.update<TabNode>('c', { queueOrder: 2 });
    tree.update<TabNode>('d', { queueOrder: 3 });
    for (const [id, chromeTabId] of [
      ['E', 5],
      ['F', 6],
      ['G', 7],
    ] as const) {
      tree.insert(tab(id, { chromeTabId }), 'w');
    }
    tree.takeChanges();
    return tree;
  }
  const front = (tree: Tree, id: NodeId) => {
    for (const node of tabsInOrder(tree.map, 'w')) {
      tree.update<TabNode>(node.id, { active: node.id === id });
    }
  };
  const apply = (tree: Tree, changes: MarkChange[]) => {
    for (const { id, ...fields } of changes) tree.update<TabNode>(id, fields);
  };

  it('off: never moves the mark', () => {
    const tree = issueExample();
    front(tree, 'E');
    expect(markOnFront(tree.map, 'w', false)).toEqual([]);
  });

  it('the tab in front takes the mark; the queue stays as it is', () => {
    const tree = issueExample();
    // Opened in the background: not in front, the mark stays on a.
    expect(markOnFront(tree.map, 'w', true)).toEqual([]);
    front(tree, 'E');
    apply(tree, markOnFront(tree.map, 'w', true));
    expect(marks(tree)).toEqual(['E']);
    // The window ends: E opens first, then the queue b, c, d.
    for (const node of tabsInOrder(tree.map, 'w')) {
      tree.update<TabNode>(node.id, { chromeTabId: null });
    }
    tree.update<WindowNode>('w', { chromeWindowId: null });
    expect(nextTab(tree.map, 'w', 'order')?.id).toBe('E');
    expect(nextShown(tree.map, 'w')).toBe('E');
    // E done (closed): the queue comes next.
    tree.update<TabNode>('E', { readingMark: undefined });
    expect(nextTab(tree.map, 'w', 'order')?.id).toBe('b');
    expect(['b', 'c', 'd'].map((id) => (tree.get(id) as TabNode).queueOrder)).toEqual([1, 2, 3]);
  });

  it('a queued open tab in front keeps its place in the queue', () => {
    const tree = issueExample();
    tree.update<TabNode>('c', { chromeTabId: 9 });
    front(tree, 'c');
    expect(markOnFront(tree.map, 'w', true)).toStrictEqual([
      { id: 'a', readingMark: undefined },
      { id: 'c', readingMark: true },
    ]);
  });

  it('a start tab or an empty new tab page in front leaves the mark where it is', () => {
    const tree = issueExample();
    tree.update<TabNode>('E', { pinned: true });
    front(tree, 'E');
    expect(markOnFront(tree.map, 'w', true)).toEqual([]);
    tree.update<TabNode>('E', { pinned: false, startTab: true });
    expect(markOnFront(tree.map, 'w', true)).toEqual([]);
    tree.update<TabNode>('E', { startTab: undefined, url: 'chrome://newtab/' });
    expect(markOnFront(tree.map, 'w', true)).toEqual([]);
    tree.update<TabNode>('E', { url: 'about:blank' });
    expect(markOnFront(tree.map, 'w', true)).toEqual([]);
    // It shows a page now: it takes the mark.
    tree.update<TabNode>('E', { url: 'https://E' });
    expect(marksAfter(tree)).toEqual(['E']);
  });

  it('only an open window worked tab by tab that is not closing', () => {
    const tree = issueExample();
    front(tree, 'E');
    tree.update<WindowNode>('w', { closingSince: 1 });
    expect(markOnFront(tree.map, 'w', true)).toEqual([]);
    tree.update<WindowNode>('w', { closingSince: undefined, nextOnClose: undefined });
    expect(markOnFront(tree.map, 'w', true)).toEqual([]);
    tree.update<WindowNode>('w', { nextOnClose: 'random', chromeWindowId: null });
    expect(markOnFront(tree.map, 'w', true)).toEqual([]);
    expect(markOnFront(tree.map, 'E', true)).toEqual([]);
    expect(markOnFront(tree.map, 'nothing', true)).toEqual([]);
  });

  it('a saved tab that still says it was in front does not take it', () => {
    const tree = issueExample();
    front(tree, 'b');
    expect(markOnFront(tree.map, 'w', true)).toEqual([]);
  });

  it('the tab in front that has the mark already: nothing to change', () => {
    const tree = issueExample();
    front(tree, 'a');
    expect(markOnFront(tree.map, 'w', true)).toEqual([]);
  });

  function marksAfter(tree: Tree) {
    apply(tree, markOnFront(tree.map, 'w', true));
    return marks(tree);
  }
});
