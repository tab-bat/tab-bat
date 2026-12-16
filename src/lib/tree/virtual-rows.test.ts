import { describe, expect, it } from 'vitest';
import { listId, TestTree } from './test-tree';
import { ROOT_ID, type TreeNode } from './types';
import {
  blockEnd,
  draggedRows,
  FIRST_GUESS,
  flatRows,
  foldedAway,
  foldRows,
  lastShown,
  GHOST_KEY,
  ghostPlace,
  withGhost,
  rowAt,
  RowHeights,
  rowsBetween,
  rowStarts,
  treeRowHeights,
  virtualItems,
  type EntryRow,
  type FlatRow,
} from './virtual-rows';

/** w1 (t1 (t1a, t1b), t2), s1, w2 (collapsed: t3), n1 */
function sample() {
  const tree = new TestTree();
  tree.window('w1', { chromeWindowId: 1 });
  tree.tab('t1', 'w1');
  tree.tab('t1a', 't1');
  tree.tab('t1b', 't1');
  tree.tab('t2', 'w1');
  tree.separator('s1');
  tree.window('w2', { collapsed: true });
  tree.tab('t3', 'w2');
  tree.note('n1', ROOT_ID);
  return tree;
}

const all = () => true;
const open = (node: TreeNode) => !node.collapsed;
const top = (tree: TestTree) => tree.nodes.get(ROOT_ID)!.children;
const entries = (rows: FlatRow[]) =>
  rows.filter((row): row is EntryRow => row.kind !== 'list-head');

describe('the rows of the virtual tree', () => {
  it('lists the entries shown, expanded ones with their children, in tree order', () => {
    const tree = sample();
    const rows = entries(flatRows(tree.nodes, [{ ids: top(tree) }], all, open));
    expect(rows.map((row) => row.id)).toEqual(['w1', 't1', 't1a', 't1b', 't2', 's1', 'w2', 'n1']);
    expect(rows.map((row) => row.level)).toEqual([1, 2, 3, 3, 2, 1, 1, 1]);
    expect(rows.map((row) => row.kind)).toEqual([
      'window',
      'child',
      'child',
      'child',
      'child',
      'section',
      'window',
      'top',
    ]);
    expect(rows.map((row) => row.windowId)).toEqual([
      'w1',
      'w1',
      'w1',
      'w1',
      'w1',
      undefined,
      'w2',
      undefined,
    ]);
  });

  it('marks the last row of each window’s block, for the gap below it', () => {
    const tree = sample();
    const rows = entries(flatRows(tree.nodes, [{ ids: top(tree) }], all, open));
    expect(rows.filter((row) => row.windowEnd).map((row) => row.id)).toEqual(['t2', 'w2']);
    // Before a list's head and at the very end, too; never outside a window.
    const listed = entries(
      flatRows(
        tree.nodes,
        [
          { listId: listId('main'), ids: ['w1', 'n1'] },
          { listId: listId('other'), ids: ['w2'] },
        ],
        all,
        () => false,
      ),
    );
    expect(listed.filter((row) => row.windowEnd).map((row) => row.id)).toEqual(['w1', 'w2']);
  });

  it('knows each row’s place among its siblings, for screen readers and tree lines', () => {
    const tree = sample();
    const rows = entries(flatRows(tree.nodes, [{ ids: top(tree) }], all, open));
    const of = (id: string) => rows.find((row) => row.id === id)!;
    expect([of('w1').posinset, of('w1').setsize]).toEqual([1, 4]);
    expect([of('t2').posinset, of('t2').setsize, of('t2').last]).toEqual([2, 2, true]);
    expect([of('t1').last, of('t1b').last]).toEqual([false, true]);
    // t1 is not the last tab: its line passes the rows below it.
    expect(of('t1a').guides).toEqual([true]);
    expect(of('t1').guides).toEqual([]);
  });

  it('a line ends where its entry is the last one', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.tab('a', 'w');
    tree.tab('b', 'a');
    tree.tab('c', 'b');
    const rows = entries(flatRows(tree.nodes, [{ ids: ['w'] }], all, open));
    expect(rows.find((row) => row.id === 'c')!.guides).toEqual([false, false]);
  });

  it('leaves out what is not shown, and counts only what is', () => {
    const tree = sample();
    const rows = entries(
      flatRows(tree.nodes, [{ ids: top(tree) }], (id) => id !== 't2' && id !== 's1', open),
    );
    expect(rows.map((row) => row.id)).toEqual(['w1', 't1', 't1a', 't1b', 'w2', 'n1']);
    expect(rows.find((row) => row.id === 't1')!.last).toBe(true);
    expect(rows.find((row) => row.id === 'w1')!.setsize).toBe(3);
  });

  it('puts a head before each list and leaves out the entries of a collapsed one', () => {
    const tree = sample();
    const rows = flatRows(
      tree.nodes,
      [
        { listId: listId('main'), ids: ['w1', 'gone'] },
        { listId: listId('other'), ids: ['w2'], collapsed: true },
      ],
      all,
      () => false,
    );
    expect(rows.map((row) => row.key)).toEqual(['list:main', 'w1', 'list:other']);
  });
});

describe('heights and what is drawn', () => {
  const rows: FlatRow[] = Array.from({ length: 6 }, (_, i) => ({
    kind: i % 3 === 0 ? 'window' : 'child',
    key: `r${i}`,
    id: `r${i}`,
    level: i % 3 === 0 ? 1 : 2,
    last: false,
    guides: [],
    posinset: 1,
    setsize: 1,
    windowId: undefined,
    windowEnd: false,
  }));
  /** Heights by class: the kind, and whether the gap below a window goes under the row. */
  const simple = () =>
    new RowHeights<FlatRow>(
      (row) => row.kind,
      () => 20,
    );

  it('a row not measured counts as the first measured of its kind, which then stays', () => {
    const heights = treeRowHeights();
    expect(heights.of(rows[1]!)).toBe(FIRST_GUESS.child);
    expect(heights.set(rows[1]!, 25)).toBe(true);
    expect(heights.set(rows[1]!, 25)).toBe(false);
    expect(heights.set(rows[2]!, 60)).toBe(true);
    expect(heights.of(rows[4]!)).toBe(25);
    expect(heights.of(rows[2]!)).toBe(60);
    expect(heights.set(rows[5]!, Number.NaN)).toBe(false);
    expect(heights.set(rows[5]!, -1)).toBe(false);
  });

  it('the last row of a window’s block is a class of its own, a little taller', () => {
    const heights = treeRowHeights();
    const end: FlatRow = { ...(rows[1] as EntryRow), key: 'end', windowEnd: true };
    expect(heights.of(end)).toBeGreaterThan(FIRST_GUESS.child);
    heights.set(rows[1]!, 25);
    // A row at a window's end does not set the estimate of the rows in between, nor they its.
    expect(heights.of(end)).toBeGreaterThan(FIRST_GUESS.child);
    heights.set({ ...end, key: 'end-measured' }, 27);
    expect(heights.of(end)).toBe(27);
    expect(heights.of(rows[4]!)).toBe(25);
  });

  it('after the width changed, forgets the heights of rows not drawn', () => {
    const heights = simple();
    // A note that wrapped, measured first: the estimate of its kind came from it.
    heights.set(rows[2]!, 60);
    heights.set(rows[1]!, 25);
    expect(heights.of(rows[4]!)).toBe(60);
    expect(heights.forgetExcept(new Set(['r1']))).toBe(true);
    // The rows drawn keep their height and give their kind's estimate.
    expect(heights.of(rows[1]!)).toBe(25);
    expect(heights.of(rows[2]!)).toBe(25);
    expect(heights.of(rows[4]!)).toBe(25);
    // Nothing drawn of a kind: the first guess, until one is measured again.
    expect(heights.of(rows[0]!)).toBe(20);
    expect(heights.forgetExcept(new Set(['r1']))).toBe(true);
    expect(simple().forgetExcept(new Set())).toBe(false);
  });

  it('forgets the heights of rows gone from the list once there are more heights than rows', () => {
    const heights = simple();
    for (const [index, height] of [
      [1, 25],
      [0, 30],
      [2, 60],
      [4, 61],
      [5, 62],
      [3, 33],
    ] as const) {
      heights.set(rows[index]!, height);
    }
    // As many heights as rows: nothing to forget.
    heights.forgetGone(rows);
    expect(rows.map((row) => heights.of(row))).toEqual([30, 25, 60, 33, 61, 62]);
    // r2 and r4 deleted: their heights go, the class estimates and the others stay.
    heights.forgetGone(rows.filter((row) => row.key !== 'r2' && row.key !== 'r4'));
    expect(rows.map((row) => heights.of(row))).toEqual([30, 25, 25, 33, 25, 62]);
  });

  it('a hidden row (height 0) does not set the estimate for its kind', () => {
    const heights = treeRowHeights();
    heights.set(rows[1]!, 0);
    expect(heights.of(rows[4]!)).toBe(FIRST_GUESS.child);
  });

  it('finds the rows between two heights', () => {
    const heights = simple();
    for (const row of rows) heights.set(row, 10);
    const starts = rowStarts(rows, heights);
    expect([...starts]).toEqual([0, 10, 20, 30, 40, 50, 60]);
    expect(rowAt(starts, -5)).toBe(0);
    expect(rowAt(starts, 10)).toBe(1);
    expect(rowAt(starts, 59)).toBe(5);
    expect(rowAt(starts, 600)).toBe(5);
    expect(rowsBetween(starts, 15, 35)).toEqual({ from: 1, to: 4 });
    expect(rowsBetween(starts, 35, 15)).toEqual({ from: 0, to: 0 });
    expect(rowsBetween(new Float64Array(1), 0, 100)).toEqual({ from: 0, to: 0 });
    expect(rowAt(new Float64Array(1), 5)).toBe(0);
  });

  it('draws the range and the rows kept, with gaps of the right height between', () => {
    const starts = Float64Array.from([0, 10, 20, 30, 40, 50, 60]);
    const items = virtualItems(starts, { from: 2, to: 4 }, [5, 99, -1, 3], (i) => `r${i}`);
    expect(items).toEqual([
      { gap: true, key: 'gap:0', height: 20 },
      { gap: false, key: 'r2', index: 2 },
      { gap: false, key: 'r3', index: 3 },
      { gap: true, key: 'gap:1', height: 10 },
      { gap: false, key: 'r5', index: 5 },
    ]);
    const total = (list: typeof items) =>
      list.reduce((sum, item) => sum + (item.gap ? item.height : 10), 0);
    expect(total(items)).toBe(60);
    expect(virtualItems(starts, { from: 0, to: 2 }, [], (i) => `r${i}`).at(-1)).toEqual({
      gap: true,
      key: 'gap:0',
      height: 40,
    });
  });

  it('while the scrollbar is dragged, keeps the height held: the gap at the end makes up', () => {
    const keys = (i: number) => `r${i}`;
    // Held at 60; rows measured since made the list 75 tall.
    const taller = Float64Array.from([0, 10, 25, 40, 50, 65, 75]);
    const items = virtualItems(taller, { from: 1, to: 3 }, [], keys, 60);
    expect(items.at(-1)).toEqual({ gap: true, key: 'gap:1', height: 35 - 15 });
    // Measured smaller: the gap grows.
    const smaller = Float64Array.from([0, 10, 20, 30, 40, 45, 50]);
    expect(virtualItems(smaller, { from: 0, to: 2 }, [], keys, 60).at(-1)).toEqual({
      gap: true,
      key: 'gap:0',
      height: 30 + 10,
    });
    // The last row drawn: a gap of its own after it.
    expect(virtualItems(smaller, { from: 4, to: 6 }, [], keys, 60).at(-1)).toEqual({
      gap: true,
      key: 'gap:1',
      height: 10,
    });
    // More than the gap can give: never below 0; and nothing to add without a gap.
    expect(virtualItems(taller, { from: 4, to: 5 }, [], keys, 60).at(-1)).toEqual({
      gap: true,
      key: 'gap:1',
      height: 0,
    });
    expect(virtualItems(taller, { from: 4, to: 6 }, [], keys, 60).at(-1)).toEqual({
      gap: false,
      key: 'r5',
      index: 5,
    });
    // An empty list held at a height: one gap of it.
    expect(virtualItems(new Float64Array(1), { from: 0, to: 0 }, [], keys, 30)).toEqual([
      { gap: true, key: 'gap:0', height: 30 },
    ]);
  });

  it('finds the end of an entry’s block', () => {
    expect(blockEnd(rows, 0)).toBe(2);
    expect(blockEnd(rows, 1)).toBe(1);
    expect(blockEnd(rows, 3)).toBe(5);
    const withHead: FlatRow[] = [
      rows[0]!,
      rows[1]!,
      { kind: 'list-head', key: 'list:x', listId: listId('x') },
      rows[2]!,
    ];
    expect(blockEnd(withHead, 0)).toBe(1);
    expect(blockEnd(withHead, 2)).toBe(2);
    expect(blockEnd(withHead, 9)).toBe(9);
  });

  it('dims a dragged entry with everything inside it', () => {
    expect([...draggedRows(rows, [0])].sort()).toEqual([0, 1, 2]);
    expect([...draggedRows(rows, [4, 3, -1, 99])].sort()).toEqual([3, 4, 5]);
    expect([...draggedRows(rows, [1])]).toEqual([1]);
    expect(draggedRows(rows, []).size).toBe(0);
  });
});

describe('the copy of the dragged entries where they land', () => {
  const tree = sample();
  const rows = flatRows(tree.nodes, [{ ids: top(tree) }], all, open);
  const indexOf = new Map(rows.map((row, index) => [row.key, index]));
  const ids = (list: readonly { kind: string; key: string }[]) => list.map((row) => row.key);

  it('goes before the row of a place before it, at its level', () => {
    const ghost = ghostPlace(rows, indexOf, { id: 't2', position: 'before' });
    expect(ghost).toEqual({
      at: 4,
      row: { kind: 'ghost', key: GHOST_KEY, level: 2, windowId: 'w1' },
    });
    expect(ids(withGhost(rows, ghost))).toEqual([
      'w1',
      't1',
      't1a',
      't1b',
      GHOST_KEY,
      't2',
      's1',
      'w2',
      'n1',
    ]);
  });

  it('goes below the whole block of the row of a place after it', () => {
    expect(ghostPlace(rows, indexOf, { id: 't1', position: 'after' })).toMatchObject({
      at: 4,
      row: { level: 2 },
    });
    // After a window on the top level: in no window.
    expect(ghostPlace(rows, indexOf, { id: 'w1', position: 'after' })).toMatchObject({
      at: 5,
      row: { level: 1, windowId: undefined },
    });
  });

  it('goes last inside the entry it goes into, one level deeper', () => {
    expect(ghostPlace(rows, indexOf, { id: 't1', position: 'inside' })).toMatchObject({
      at: 4,
      row: { level: 3, windowId: 'w1' },
    });
    // A collapsed window: right below its row, in it.
    expect(ghostPlace(rows, indexOf, { id: 'w2', position: 'inside' })).toMatchObject({
      at: 7,
      row: { level: 2, windowId: 'w2' },
    });
  });

  it('none without a place, or for a row not in the list', () => {
    expect(ghostPlace(rows, indexOf, undefined)).toBeUndefined();
    expect(ghostPlace(rows, indexOf, { id: 't3', position: 'before' })).toBeUndefined();
    expect(withGhost(rows, undefined)).toBe(rows);
  });

  it('is taken as tall as a row inside a window until measured', () => {
    const heights = treeRowHeights();
    const ghost = ghostPlace(rows, indexOf, { id: 't2', position: 'before' })!.row;
    expect(heights.of(ghost)).toBe(FIRST_GUESS.child);
  });
});

describe('the dragged rows folded away', () => {
  const tree = sample();
  const groups = [{ ids: top(tree) }];
  const rows = flatRows(tree.nodes, groups, all, open);
  const fold = (ids: string[]) => {
    const dragged = new Set(ids);
    const away = foldedAway(rows, dragged, () => false);
    const without = flatRows(tree.nodes, groups, (id) => !away.has(id), open);
    return entries(foldRows(rows, without, dragged));
  };

  it('keeps each dragged entry as a row without height, and leaves out its block', () => {
    const folded = fold(['t1']);
    expect(folded.map((row) => row.id)).toEqual(['w1', 't1', 't2', 's1', 'w2', 'n1']);
    expect(folded.filter((row) => row.folded).map((row) => row.id)).toEqual(['t1']);
    const heights = treeRowHeights();
    expect(heights.of(folded[1]!)).toBe(0);
    // Not measured while folded: its height stays for when it is back.
    expect(heights.set(folded[1]!, 0)).toBe(false);
    expect(heights.of(rows[1]!)).toBe(FIRST_GUESS.child);
  });

  it('draws the rows around them as if they were gone: tree lines and places', () => {
    // t2 is the only tab of w1 left: its place 1 of 1.
    const t2 = fold(['t1']).find((row) => row.id === 't2')!;
    expect([t2.posinset, t2.setsize, t2.last]).toEqual([1, 1, true]);
    // Dragging the last tab: the one before it becomes the last.
    const t1 = fold(['t2']).find((row) => row.id === 't1')!;
    expect(t1.last).toBe(true);
  });

  it('several, and nothing dragged changes nothing', () => {
    expect(fold(['t1a', 'n1']).map((row) => `${row.id}${row.folded ? '*' : ''}`)).toEqual([
      'w1',
      't1',
      't1a*',
      't1b',
      't2',
      's1',
      'w2',
      'n1*',
    ]);
    expect(foldRows(rows, rows, new Set())).toEqual(rows);
    expect(foldedAway(rows, new Set(), all)).toEqual(new Set());
  });

  describe('a row inside that takes the drop itself', () => {
    /** t1 (t1a (deep (deeper), side), t1b), t2 in w1. */
    const tree = sample();
    tree.tab('deep', 't1a');
    tree.tab('deeper', 'deep');
    tree.tab('side', 't1a');
    const rows = flatRows(tree.nodes, [{ ids: top(tree) }], all, open);
    const fold = (ids: string[], takes: string[]) => {
      const dragged = new Set(ids);
      const away = foldedAway(rows, dragged, (row) => takes.includes(row.id));
      const without = flatRows(tree.nodes, [{ ids: top(tree) }], (id) => !away.has(id), open);
      return entries(foldRows(rows, without, dragged));
    };
    const drawn = (list: EntryRow[]) => list.map((row) => `${row.id}${row.folded ? '*' : ''}`);

    it('stays with the rows it hangs on; those beside and below it go', () => {
      const folded = fold(['t1'], ['deep']);
      expect(drawn(folded)).toEqual(['w1', 't1', 't1a', 'deep', 't2', 's1', 'w2', 'n1']);
      // At their levels, their tree lines ending where the rows beside them went.
      expect(folded.slice(1, 4).map((row) => [row.level, row.last])).toEqual([
        [2, false],
        [3, true],
        [4, true],
      ]);
    });

    it('holds only its own dragged entry, not another one beside it or inside', () => {
      expect(drawn(fold(['t1', 't2'], ['t1b']))).toEqual([
        'w1',
        't1',
        't1b',
        't2*',
        's1',
        'w2',
        'n1',
      ]);
      expect(drawn(fold(['t1', 'side'], ['t1b']))).toEqual([
        'w1',
        't1',
        'side*',
        't1b',
        't2',
        's1',
        'w2',
        'n1',
      ]);
    });

    it('a row outside the dragged ones that takes the drop changes nothing', () => {
      expect(drawn(fold(['t1'], ['t2']))).toEqual(drawn(fold(['t1'], [])));
    });
  });

  it('the last row of a block shown skips the rows folded at its end', () => {
    const folded = fold(['t2']);
    // w1's block ends with the folded t2: its last row shown is t1b.
    expect(blockEnd(folded, 0)).toBe(4);
    expect(lastShown(folded, 4, 0)).toBe(3);
    // Never above the block's own row.
    const alone = fold(['t1', 't2']);
    expect(lastShown(alone, blockEnd(alone, 0), 0)).toBe(0);
  });
});
