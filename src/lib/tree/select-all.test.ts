import { describe, expect, it } from 'vitest';
import type { ListInfo } from './lists';
import { listId, TestTree } from './test-tree';
import { nextSelectAll, selectAllSteps, type SelectAllStart } from './select-all';
import { visibleOrder } from './selection';
import { MAIN_LIST, PRIVATE_LIST, type NodeId } from './types';

const WORK = listId('work');
const SECRET = listId('secret');
const VAULT = listId('vault');

/** Two normal lists; Secret is private, Vault private and opens in private windows. */
const LISTS_KNOWN: ListInfo[] = [
  { id: MAIN_LIST, name: '' },
  { id: WORK, name: 'Work' },
  { id: SECRET, name: 'Secret', private: true },
  { id: VAULT, name: 'Vault', private: true, openPrivately: true },
];

/**
 * My list: w1 (a, b with c below), section s with w2 (d);
 * Work: w3 (e);
 * Secret: v (h); Vault: u (i);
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
  tree.window('v', { listId: SECRET });
  tree.tab('h', 'v');
  tree.window('u', { listId: VAULT });
  tree.tab('i', 'u');
  tree.window('p', { listId: PRIVATE_LIST, chromeWindowId: 9 });
  tree.tab('f', 'p', { chromeTabId: 9 });
  tree.window('x', { archivedAt: 5 });
  tree.tab('g', 'x');
  more?.(tree);
  return tree.nodes;
}

const MINE = ['w1', 'a', 'b', 'c', 's', 'w2', 'd'];
/** The lists not kept private. */
const NORMAL = [...MINE, 'w3', 'e'];
/** And the private lists. */
const PRIVATE_LISTS = [...NORMAL, 'v', 'h', 'u', 'i'];
/** And the private windows. */
const PRIVATE_WINDOWS = [...PRIVATE_LISTS, 'p', 'f'];
const ALL = [...PRIVATE_WINDOWS, 'x', 'g'];

function steps(
  start: SelectAllStart,
  more?: (tree: TestTree) => void,
  archiveOpen = true,
  lists = LISTS_KNOWN,
) {
  const nodes = sample(more);
  return selectAllSteps(nodes, visibleOrder(nodes, { archiveOpen }), start, lists);
}

const row = (id: NodeId): SelectAllStart => ({ kind: 'row', id });

/** The selections a row of presses from `start` goes through. */
function presses(start: SelectAllStart, times: number, first: NodeId[] = []) {
  const all = steps(start);
  let selection: readonly NodeId[] = first;
  const seen: (readonly NodeId[])[] = [];
  for (let i = 0; i < times; i++) {
    selection = nextSelectAll(all, new Set(selection));
    seen.push(selection);
  }
  return seen;
}

describe('the steps of Ctrl+A', () => {
  it('from a tab: its window, its list, the normal lists, the private lists, the private windows, everything', () => {
    expect(steps(row('c'))).toEqual([
      ['w1', 'a', 'b', 'c'],
      MINE,
      NORMAL,
      PRIVATE_LISTS,
      PRIVATE_WINDOWS,
      ALL,
    ]);
  });

  it('from a window, of another list: the same steps through its own list', () => {
    expect(steps(row('w3'))).toEqual([
      ['w3', 'e'],
      ['w3', 'e'],
      NORMAL,
      PRIVATE_LISTS,
      PRIVATE_WINDOWS,
      ALL,
    ]);
  });

  it('nothing private before the steps of its own: a step holds a private entry only from there on', () => {
    const privateRows = new Set(['v', 'h', 'u', 'i', 'p', 'f']);
    for (const start of [row('c'), row('w3'), row('s'), { kind: 'none' } as const]) {
      const all = steps(start);
      const firstPrivate = all.findIndex((step) => step.some((id) => privateRows.has(id)));
      expect(all[firstPrivate]).toEqual(PRIVATE_LISTS);
      expect(all[firstPrivate - 1]?.every((id) => !privateRows.has(id))).toBe(true);
    }
  });

  it('from a private list: its window and the list, then the normal lists with it, then the rest', () => {
    expect(steps(row('h'))).toEqual([
      ['v', 'h'],
      ['v', 'h'],
      [...NORMAL, 'v', 'h'],
      PRIVATE_LISTS,
      PRIVATE_WINDOWS,
      ALL,
    ]);
    // Pressed: the window (the list adds nothing), the normal lists, the private lists ...
    expect(presses(row('h'), 5, ['h'])).toEqual([
      ['v', 'h'],
      [...NORMAL, 'v', 'h'],
      PRIVATE_LISTS,
      PRIVATE_WINDOWS,
      ALL,
    ]);
  });

  it('from a private list that opens privately: the same', () => {
    expect(presses(row('i'), 3, ['i'])).toEqual([['u', 'i'], [...NORMAL, 'u', 'i'], PRIVATE_LISTS]);
  });

  it('from a private window: the private windows, then the normal lists with them, then the private lists', () => {
    const withThem = [...NORMAL, 'p', 'f'];
    expect(steps(row('f'))).toEqual([
      ['p', 'f'],
      ['p', 'f'],
      withThem,
      PRIVATE_WINDOWS,
      PRIVATE_WINDOWS,
      ALL,
    ]);
    // The step of the private windows adds nothing: passed over.
    expect(presses(row('f'), 4, ['f'])).toEqual([['p', 'f'], withThem, PRIVATE_WINDOWS, ALL]);
  });

  it("from a section's heading: the section with its windows takes the window's place", () => {
    expect(steps(row('s'))).toEqual([
      ['s', 'w2', 'd'],
      MINE,
      NORMAL,
      PRIVATE_LISTS,
      PRIVATE_WINDOWS,
      ALL,
    ]);
  });

  it('from a note on the top level: the note, then its list', () => {
    const top = steps(row('n'), (tree) => tree.note('n', 'root'));
    expect(top[0]).toEqual(['n']);
    expect(top[1]).toEqual([...MINE, 'n']);
  });

  it('from the archive: the window, the archive, then the lists step by step with it', () => {
    const withIt = (rows: NodeId[]) => [...rows, 'x', 'g'];
    expect(steps(row('g'))).toEqual([
      ['x', 'g'],
      ['x', 'g'],
      withIt(NORMAL),
      withIt(PRIVATE_LISTS),
      ALL,
      ALL,
    ]);
  });

  it("from a list's head: its list, then the wider steps", () => {
    expect(steps({ kind: 'list', listId: WORK })).toEqual([
      ['w3', 'e'],
      NORMAL,
      PRIVATE_LISTS,
      PRIVATE_WINDOWS,
      ALL,
    ]);
    expect(steps({ kind: 'list', listId: SECRET })).toEqual([
      ['v', 'h'],
      [...NORMAL, 'v', 'h'],
      PRIVATE_LISTS,
      PRIVATE_WINDOWS,
      ALL,
    ]);
    expect(steps({ kind: 'list', listId: PRIVATE_LIST })).toEqual([
      ['p', 'f'],
      [...NORMAL, 'p', 'f'],
      PRIVATE_WINDOWS,
      PRIVATE_WINDOWS,
      ALL,
    ]);
    expect(steps({ kind: 'list', listId: 'main' })).toEqual([
      MINE,
      NORMAL,
      PRIVATE_LISTS,
      PRIVATE_WINDOWS,
      ALL,
    ]);
  });

  it("from the archive's head: the archive, then the lists step by step with it", () => {
    expect(steps({ kind: 'archive' })).toEqual([
      ['x', 'g'],
      [...NORMAL, 'x', 'g'],
      [...PRIVATE_LISTS, 'x', 'g'],
      ALL,
      ALL,
    ]);
  });

  it('without a start, or from a row no longer there: the same wider steps', () => {
    const wider = [NORMAL, PRIVATE_LISTS, PRIVATE_WINDOWS, ALL];
    expect(steps({ kind: 'none' })).toEqual(wider);
    expect(steps(row('gone'))).toEqual(wider);
  });

  it('a list is private by the lists as they are: made public, it comes with the normal ones', () => {
    const lists = LISTS_KNOWN.map((list) =>
      list.id === SECRET ? { id: SECRET, name: 'Secret' } : list,
    );
    const all = steps(row('c'), undefined, true, lists);
    expect(all[2]).toEqual([...NORMAL, 'v', 'h']);
    expect(all[3]).toEqual(PRIVATE_LISTS);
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
    const normal = [...mine, 'w3', 'e'];
    const privateLists = [...normal, 'v', 'h', 'u', 'i'];
    const privateWindows = [...privateLists, 'p', 'f'];
    expect(closed).toEqual([
      ['w1', 'a', 'b'],
      mine,
      normal,
      privateLists,
      privateWindows,
      privateWindows,
    ]);
  });
});

describe('the next Ctrl+A', () => {
  const all = steps(row('c'));
  const press = (selected: Iterable<NodeId>) => nextSelectAll(all, new Set(selected));

  it('widens by one step with each press, and stays at everything', () => {
    expect(presses(row('c'), 7, ['c'])).toEqual([...all, all.at(-1)]);
  });

  it('passes over a step that adds nothing', () => {
    const work = steps(row('e'));
    expect(nextSelectAll(work, new Set(work[0]))).toEqual(NORMAL);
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
