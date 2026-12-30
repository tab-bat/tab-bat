import { describe, expect, it } from 'vitest';
import {
  canSortWindows,
  isSortWindowsBy,
  KEEP_ORDER,
  SORT_WINDOWS_BYS,
  sortedTopLevel,
  type SortOrder,
} from './sort-windows';
import { Tree } from './tree';
import { MAIN_LIST, ROOT_ID, type ListId, type NodeId } from './types';
import { listId } from './test-tree';

const WORK = listId('work');

interface Win {
  id: string;
  name?: string;
  tabs?: number;
  used?: number;
  favorite?: boolean;
  archived?: boolean;
  list?: ListId;
}

/** A tree from a list of top-level entries: windows, `#heading` for a section, `>note`. */
function build(entries: (Win | string)[]): Tree {
  const tree = Tree.empty();
  for (const entry of entries) {
    if (typeof entry === 'string') {
      const [list, text] = entry.includes(':') ? entry.split(':') : ['', entry];
      const listIdOf = list ? listId(list) : MAIN_LIST;
      if (text!.startsWith('#')) {
        tree.insert(
          { id: text!, type: 'separator', text: text!.slice(1), listId: listIdOf },
          ROOT_ID,
        );
      } else {
        tree.insert({ id: text!, type: 'note', text: text!.slice(1), listId: listIdOf }, ROOT_ID);
      }
      continue;
    }
    tree.insert(
      {
        id: entry.id,
        type: 'window',
        chromeWindowId: null,
        createdAt: 0,
        listId: entry.list ?? MAIN_LIST,
        ...(entry.name !== undefined ? { name: entry.name } : {}),
        ...(entry.used !== undefined ? { lastFocusedAt: entry.used } : {}),
        ...(entry.favorite ? { favoriteAt: 1 } : {}),
        ...(entry.archived ? { archivedAt: 1 } : {}),
      },
      ROOT_ID,
    );
    for (let i = 0; i < (entry.tabs ?? 1); i++) {
      tree.insert(
        {
          id: `${entry.id}-t${i}`,
          type: 'tab',
          chromeTabId: null,
          url: `https://example.com/${entry.id}/${i}`,
          title: `${i}`,
          pinned: false,
          active: false,
        },
        entry.id,
      );
    }
  }
  return tree;
}

const sortList = (
  tree: Tree,
  by: 'name' | 'tabs' | 'used',
  list: ListId = MAIN_LIST,
  locale = 'en',
  reversed = false,
) => sortedTopLevel(tree.map, { listId: list }, { by, reversed }, locale);

/** The same, the other way round. */
const sortListReversed = (tree: Tree, by: 'name' | 'tabs' | 'used') =>
  sortList(tree, by, MAIN_LIST, 'en', true);

describe('sorting the windows of a list once', () => {
  it('by name: A to Z, upper and lower case equal, numbers by value', () => {
    const tree = build([
      { id: 'c', name: 'cherry' },
      { id: 'b10', name: 'Window 10' },
      { id: 'a', name: 'Apple' },
      { id: 'b2', name: 'Window 2' },
      { id: 'B', name: 'banana' },
    ]);
    expect(sortList(tree, 'name')).toEqual(['a', 'B', 'c', 'b2', 'b10']);
  });

  it('by name: equal names keep their order (stable), whatever their case', () => {
    const tree = build([
      { id: 'x1', name: 'Mail' },
      { id: 'y', name: 'Alpha' },
      { id: 'x2', name: 'mail' },
      { id: 'x3', name: 'MAIL ' },
    ]);
    expect(sortList(tree, 'name')).toEqual(['y', 'x1', 'x2', 'x3']);
  });

  it('by name: unnamed windows (no name, or only spaces) come after the named ones, in their order', () => {
    const tree = build([
      { id: 'u1' },
      { id: 'z', name: 'Zeta' },
      { id: 'u2', name: '   ' },
      { id: 'a', name: 'Alpha' },
      { id: 'u3', name: '' },
    ]);
    expect(sortList(tree, 'name')).toEqual(['a', 'z', 'u1', 'u2', 'u3']);
  });

  it('by name: with the collator of the language (German: Ä next to A)', () => {
    const tree = build([
      { id: 'z', name: 'Zug' },
      { id: 'ae', name: 'Äpfel' },
      { id: 'b', name: 'Birne' },
    ]);
    expect(sortList(tree, 'name', MAIN_LIST, 'de')).toEqual(['ae', 'b', 'z']);
  });

  it('by tab count: the most tabs first, nested and grouped tabs count, ties stable', () => {
    const tree = build([
      { id: 'three', tabs: 3 },
      { id: 'twoA', tabs: 2 },
      { id: 'four', tabs: 2 },
      { id: 'twoB', tabs: 2 },
    ]);
    // A tab nested below another and a group with a tab bring "four" to four tabs.
    tree.insert(
      {
        id: 'nested',
        type: 'tab',
        chromeTabId: null,
        url: 'https://e.com/n',
        title: 'n',
        pinned: false,
        active: false,
      },
      'four-t0',
    );
    tree.insert({ id: 'g', type: 'group', chromeGroupId: null, title: 'G', color: 'blue' }, 'four');
    tree.insert(
      {
        id: 'grouped',
        type: 'tab',
        chromeTabId: null,
        url: 'https://e.com/g',
        title: 'g',
        pinned: false,
        active: false,
      },
      'g',
    );
    expect(sortList(tree, 'tabs')).toEqual(['four', 'three', 'twoA', 'twoB']);
  });

  it('by last used: the newest first; never in front here at the end, in their order', () => {
    const tree = build([
      { id: 'never1' },
      { id: 'old', used: 100 },
      { id: 'new', used: 300 },
      { id: 'never2' },
      { id: 'mid', used: 200 },
      { id: 'mid2', used: 200 },
    ]);
    expect(sortList(tree, 'used')).toEqual(['new', 'mid', 'mid2', 'old', 'never1', 'never2']);
  });

  it('by name, Z to A: the collator turned around; unnamed windows still after the named ones', () => {
    const tree = build([
      { id: 'u1' },
      { id: 'b2', name: 'Window 2' },
      { id: 'a', name: 'apple' },
      { id: 'u2', name: '  ' },
      { id: 'b10', name: 'Window 10' },
      { id: 'A', name: 'Apple' },
    ]);
    // Equal names (case does not count) keep their order in both directions.
    expect(sortListReversed(tree, 'name')).toEqual(['b10', 'b2', 'a', 'A', 'u1', 'u2']);
    expect(sortList(tree, 'name')).toEqual(['a', 'A', 'b2', 'b10', 'u1', 'u2']);
  });

  it('by tab count, fewest first, ties stable', () => {
    const tree = build([
      { id: 'twoA', tabs: 2 },
      { id: 'three', tabs: 3 },
      { id: 'one', tabs: 1 },
      { id: 'twoB', tabs: 2 },
    ]);
    expect(sortListReversed(tree, 'tabs')).toEqual(['one', 'twoA', 'twoB', 'three']);
  });

  it('by last used, oldest first; never in front here still at the end, in their order', () => {
    const tree = build([
      { id: 'never1' },
      { id: 'new', used: 300 },
      { id: 'mid', used: 200 },
      { id: 'never2' },
      { id: 'old', used: 100 },
      { id: 'mid2', used: 200 },
    ]);
    expect(sortListReversed(tree, 'used')).toEqual([
      'old',
      'mid',
      'mid2',
      'new',
      'never1',
      'never2',
    ]);
  });

  it('the other way round from a section heading: only that section, notes with their window', () => {
    const tree = build([
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
      '#s1',
      { id: 'c', name: 'C' },
      '>about-c',
      { id: 'd', name: 'D' },
    ]);
    expect(
      sortedTopLevel(tree.map, { sectionId: '#s1' }, { by: 'name', reversed: true }, 'en'),
    ).toEqual(['a', 'b', '#s1', 'd', 'c', '>about-c']);
    // Already Z to A: nothing to change.
    const done = build([{ id: 'b', name: 'B' }, { id: 'a', name: 'A' }, { id: 'u' }]);
    expect(sortListReversed(done, 'name')).toBeUndefined();
  });

  it('section headings stay in place; each section is sorted on its own', () => {
    const tree = build([
      { id: 'b', name: 'B' },
      { id: 'a', name: 'A' },
      '#s1',
      { id: 'd', name: 'D' },
      { id: 'c', name: 'C' },
      '#s2',
      '#s3',
      { id: 'f', name: 'F' },
      { id: 'e', name: 'E' },
    ]);
    expect(sortList(tree, 'name')).toEqual(['a', 'b', '#s1', 'c', 'd', '#s2', '#s3', 'e', 'f']);
  });

  it('from a section heading: only that section', () => {
    const tree = build([
      { id: 'b', name: 'B' },
      { id: 'a', name: 'A' },
      '#s1',
      { id: 'd', name: 'D' },
      { id: 'c', name: 'C' },
      '#s2',
      { id: 'f', name: 'F' },
      { id: 'e', name: 'E' },
    ]);
    expect(sortedTopLevel(tree.map, { sectionId: '#s1' }, { by: 'name' }, 'en')).toEqual([
      'b',
      'a',
      '#s1',
      'c',
      'd',
      '#s2',
      'f',
      'e',
    ]);
  });

  it('a note goes with the window above it; notes before the first window stay first', () => {
    const tree = build([
      '>lead',
      { id: 'b', name: 'B' },
      '>about-b',
      '>more-b',
      { id: 'a', name: 'A' },
      '>about-a',
    ]);
    expect(sortList(tree, 'name')).toEqual(['>lead', 'a', '>about-a', 'b', '>about-b', '>more-b']);
  });

  it('archived windows keep their places, untouched', () => {
    const tree = build([
      { id: 'b', name: 'B' },
      { id: 'a', name: 'A' },
      { id: 'old2', archived: true, tabs: 9 },
      { id: 'old1', archived: true, tabs: 1 },
    ]);
    // By tabs, the two windows are equal: nothing moves, however many tabs the archive holds.
    expect(sortList(tree, 'tabs')).toBeUndefined();
    expect(sortList(tree, 'name')).toEqual(['a', 'b', 'old2', 'old1']);
  });

  it('only the entries of the list move; the other lists keep theirs', () => {
    const tree = build([
      { id: 'm2', name: 'Z' },
      { id: 'm1', name: 'A' },
      { id: 'w2', name: 'Z', list: WORK },
      { id: 'w1', name: 'A', list: WORK },
    ]);
    expect(sortList(tree, 'name', WORK)).toEqual(['m2', 'm1', 'w1', 'w2']);
  });

  it('the result holds exactly the entries it had: none dropped, none twice', () => {
    const tree = build([
      '>lead',
      { id: 'z', name: 'Z' },
      '>about-z',
      { id: 'a', name: 'A' },
      'work:#ws',
      { id: 'w2', name: 'Y', list: WORK },
      '#s1',
      { id: 'y', name: 'Y', tabs: 3 },
      '>about-y',
      '>more-y',
      { id: 'b', name: 'B' },
      { id: 'old', archived: true },
      { id: 'w1', name: 'X', list: WORK },
      'work:>work-note',
    ]);
    const before = tree.map.get(ROOT_ID)!.children;
    for (const by of ['name', 'tabs', 'used'] as const) {
      for (const list of [MAIN_LIST, WORK]) {
        for (const reversed of [false, true]) {
          const after = sortList(tree, by, list, 'en', reversed) ?? before;
          expect(after).toHaveLength(before.length);
          expect(new Set(after).size).toBe(after.length);
          expect([...after].sort()).toEqual([...before].sort());
        }
      }
    }
    expect(sortList(tree, 'name')).toEqual([
      '>lead',
      'a',
      'z',
      '>about-z',
      '#ws',
      'w2',
      '#s1',
      'b',
      'y',
      '>about-y',
      '>more-y',
      'old',
      'w1',
      '>work-note',
    ]);
  });

  it('nothing to change: undefined', () => {
    const tree = build([
      { id: 'a', name: 'A' },
      { id: 'b', name: 'B' },
    ]);
    expect(sortList(tree, 'name')).toBeUndefined();
    expect(sortList(build([]), 'name')).toBeUndefined();
    // A heading that is gone, or one that is not a section's.
    expect(
      sortedTopLevel(tree.map, { sectionId: 'gone' as NodeId }, { by: 'name' }, 'en'),
    ).toBeUndefined();
    expect(sortedTopLevel(tree.map, { sectionId: 'a-t0' }, { by: 'name' }, 'en')).toBeUndefined();
  });

  it('hundreds of windows in one go, in their order where equal', () => {
    const entries: Win[] = [];
    for (let i = 0; i < 600; i++) entries.push({ id: `w${i}`, name: `Window ${599 - (i % 300)}` });
    const sorted = sortList(build(entries), 'name')!;
    expect(sorted).toHaveLength(600);
    expect(sorted.slice(0, 4)).toEqual(['w299', 'w599', 'w298', 'w598']);
  });
});

describe('whether there is anything to sort', () => {
  const tree = build([
    { id: 'a', name: 'A' },
    '#s1',
    { id: 'b', name: 'B' },
    { id: 'c', name: 'C' },
    '#s2',
    { id: 'd', name: 'D' },
    { id: 'old1', archived: true },
    { id: 'old2', archived: true },
    { id: 'w', list: WORK },
  ]);
  it('two windows in one stretch of the list, or of the section', () => {
    expect(canSortWindows(tree.map, { listId: MAIN_LIST })).toBe(true);
    expect(canSortWindows(tree.map, { sectionId: '#s1' })).toBe(true);
    // One window (the archived ones do not count), one window in another list.
    expect(canSortWindows(tree.map, { sectionId: '#s2' })).toBe(false);
    expect(canSortWindows(tree.map, { listId: WORK })).toBe(false);
    expect(canSortWindows(tree.map, { sectionId: 'gone' as NodeId })).toBe(false);
  });

  it('a window before the first section and one in it: nothing to sort', () => {
    const split = build([{ id: 'a', name: 'A' }, '#s', { id: 'b', name: 'B' }]);
    expect(canSortWindows(split.map, { listId: MAIN_LIST })).toBe(false);
    expect(canSortWindows(split.map, { sectionId: '#s' })).toBe(false);
  });

  it('knows the three orders, nothing else', () => {
    expect(['name', 'tabs', 'used'].every(isSortWindowsBy)).toBe(true);
    expect(isSortWindowsBy('toString')).toBe(false);
    expect(isSortWindowsBy(undefined)).toBe(false);
  });
});

describe('favorites first, then the named windows', () => {
  /** Two favorites with a name and one without, two named and two unnamed, all mixed. */
  const mixed = () =>
    build([
      { id: 'u1', tabs: 3, used: 9 },
      { id: 'nb', name: 'B', tabs: 5, used: 2 },
      { id: 'fz', name: 'Z', favorite: true, tabs: 1, used: 5 },
      { id: 'f0', favorite: true, tabs: 9, used: 1 },
      { id: 'u2', tabs: 7 },
      { id: 'na', name: 'A', tabs: 2, used: 8 },
      { id: 'fc', name: 'C', favorite: true, tabs: 4, used: 7 },
    ]);
  const grouped = (tree: Tree, by: SortOrder, reversed = false) =>
    sortedTopLevel(tree.map, { listId: MAIN_LIST }, { by, reversed, favoritesFirst: true }, 'en');

  it.each([
    ['name', false, ['fc', 'fz', 'f0', 'na', 'nb', 'u1', 'u2']],
    ['name', true, ['fz', 'fc', 'f0', 'nb', 'na', 'u1', 'u2']],
    ['tabs', false, ['f0', 'fc', 'fz', 'nb', 'na', 'u2', 'u1']],
    ['tabs', true, ['fz', 'fc', 'f0', 'na', 'nb', 'u1', 'u2']],
    ['used', false, ['fc', 'fz', 'f0', 'na', 'nb', 'u1', 'u2']],
    ['used', true, ['f0', 'fz', 'fc', 'nb', 'na', 'u1', 'u2']],
    [KEEP_ORDER, false, ['fz', 'f0', 'fc', 'nb', 'na', 'u1', 'u2']],
  ] as const)('%s, reversed %s: the order counts within each group', (by, reversed, order) => {
    expect(grouped(mixed(), by, reversed)).toEqual(order);
  });

  it('off, every order is the same as without the switch', () => {
    for (const by of SORT_WINDOWS_BYS) {
      for (const reversed of [false, true]) {
        const way = { by, reversed };
        const scope = { listId: MAIN_LIST };
        expect(sortedTopLevel(mixed().map, scope, { ...way, favoritesFirst: false }, 'en')).toEqual(
          sortedTopLevel(mixed().map, scope, way, 'en'),
        );
      }
    }
    // By name without groups: the favorites are among the others.
    expect(sortList(mixed(), 'name')).toEqual(['na', 'nb', 'fc', 'fz', 'u1', 'f0', 'u2']);
  });

  it('each section on its own; notes go along, headings and the archive stay', () => {
    const tree = build([
      '>lead',
      { id: 'a' },
      '>below-a',
      { id: 'old', favorite: true, archived: true },
      { id: 'f', favorite: true },
      '#s',
      { id: 'b' },
      { id: 'n', name: 'N' },
      '>below-n',
    ]);
    expect(grouped(tree, KEEP_ORDER)).toEqual([
      '>lead',
      'f',
      'a',
      'old',
      '>below-a',
      '#s',
      'n',
      '>below-n',
      'b',
    ]);
  });

  it('already in the groups: nothing to change', () => {
    const tree = build([{ id: 'f', favorite: true }, { id: 'n', name: 'N' }, { id: 'u' }]);
    expect(grouped(tree, KEEP_ORDER)).toBeUndefined();
  });
});
