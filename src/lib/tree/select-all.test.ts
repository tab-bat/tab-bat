import { describe, expect, it } from 'vitest';
import { listId, TestTree } from './test-tree';
import { nextSelectAll, selectAllSteps, type SelectAllStart } from './select-all';
import { visibleOrder } from './selection';
import { PRIVATE_LIST, type NodeId } from './types';

const WORK = listId('work');

/**
 * My list: w1 (a, b with c below), section s with w2 (d);
 * Work: w3 (e);
 * private windows: p (f);
 * archive: x (g), archived from My list.
 */
function sample(more?: (tree: TestTree) => void) {
  const tree = new TestTree();
  tree.window('w1');
  tree.tab('a', 'w1');
  tree.tab('b', 'w1');
  tree.tab('c', 'b');
  tree.separator('s');
  tree.window('w2');
  tree.tab('d', 'w2');
  tree.window('w3', { listId: WORK });
  tree.tab('e', 'w3');
  tree.window('p', { listId: PRIVATE_LIST, chromeWindowId: 9 });
  tree.tab('f', 'p', { chromeTabId: 9 });
  tree.window('x', { archivedAt: 5 });
  tree.tab('g', 'x');
  more?.(tree);
  return tree.nodes;
}

const MINE = ['w1', 'a', 'b', 'c', 's', 'w2', 'd'];
const LISTS = [...MINE, 'w3', 'e', 'p', 'f'];
const ALL = [...LISTS, 'x', 'g'];

function steps(start: SelectAllStart, more?: (tree: TestTree) => void, archiveOpen = true) {
  const nodes = sample(more);
  return selectAllSteps(nodes, visibleOrder(nodes, { archiveOpen }), start);
}

const row = (id: NodeId): SelectAllStart => ({ kind: 'row', id });

describe('the steps of Ctrl+A', () => {
  it('from a tab: its window, its list, all lists, everything with the archive', () => {
    expect(steps(row('c'))).toEqual([['w1', 'a', 'b', 'c'], MINE, LISTS, ALL]);
  });

  it('from a window, of another list: the same steps through its own list', () => {
    expect(steps(row('w3'))).toEqual([['w3', 'e'], ['w3', 'e'], LISTS, ALL]);
  });

  it('from a private window: the private windows are a list of their own', () => {
    expect(steps(row('f'))).toEqual([['p', 'f'], ['p', 'f'], LISTS, ALL]);
  });

  it("from a section's heading: the section with its windows takes the window's place", () => {
    expect(steps(row('s'))).toEqual([['s', 'w2', 'd'], MINE, LISTS, ALL]);
  });

  it('from a note on the top level: the note, then its list', () => {
    const top = steps(row('n'), (tree) => tree.note('n', 'root'));
    expect(top[0]).toEqual(['n']);
    expect(top[1]).toEqual([...MINE, 'n']);
  });

  it('from the archive: the window, the archive, everything; never "all lists"', () => {
    expect(steps(row('g'))).toEqual([['x', 'g'], ['x', 'g'], ALL]);
  });

  it("from a list's head: its list, all lists, everything", () => {
    expect(steps({ kind: 'list', listId: WORK })).toEqual([['w3', 'e'], LISTS, ALL]);
    expect(steps({ kind: 'list', listId: PRIVATE_LIST })).toEqual([['p', 'f'], LISTS, ALL]);
    expect(steps({ kind: 'list', listId: 'main' })).toEqual([MINE, LISTS, ALL]);
  });

  it("from the archive's head: the archive, then everything", () => {
    expect(steps({ kind: 'archive' })).toEqual([['x', 'g'], ALL]);
  });

  it('without a start, or from a row no longer there: everything at once', () => {
    expect(steps({ kind: 'none' })).toEqual([ALL]);
    expect(steps(row('gone'))).toEqual([ALL]);
  });

  it('only what the view shows: not the closed archive, nor a collapsed window or section', () => {
    const closed = steps(
      row('a'),
      (tree) => {
        tree.nodes.get('b')!.collapsed = true;
        tree.nodes.get('s')!.collapsed = true;
      },
      false,
    );
    const mine = ['w1', 'a', 'b', 's'];
    const lists = [...mine, 'w3', 'e', 'p', 'f'];
    expect(closed).toEqual([['w1', 'a', 'b'], mine, lists, lists]);
  });
});

describe('the next Ctrl+A', () => {
  const all = steps(row('c'));
  const press = (selected: Iterable<NodeId>) => nextSelectAll(all, new Set(selected));

  it('widens by one step with each press, and stays at everything', () => {
    let selection: readonly NodeId[] = ['c'];
    const seen: (readonly NodeId[])[] = [];
    for (let i = 0; i < 5; i++) {
      selection = press(selection);
      seen.push(selection);
    }
    expect(seen).toEqual([all[0], all[1], all[2], all[3], all[3]]);
  });

  it('passes over a step that adds nothing', () => {
    const work = steps(row('e'));
    expect(nextSelectAll(work, new Set(work[0]))).toEqual(LISTS);
  });

  it('starts over when the selection is smaller again (a click, Esc, an arrow key)', () => {
    expect(press([])).toEqual(all[0]);
    expect(press(['d'])).toEqual(all[0]);
    // The whole list was selected, then one row of it alone: the window first again.
    expect(press(['a'])).toEqual(all[0]);
  });

  it('a selection beyond the window that holds it: on to the list', () => {
    expect(press(['w1', 'a', 'b', 'c', 'e'])).toEqual(all[1]);
  });

  it('with nothing to select, selects nothing', () => {
    expect(nextSelectAll([], new Set())).toEqual([]);
    expect(nextSelectAll([[]], new Set(['a']))).toEqual([]);
  });
});
