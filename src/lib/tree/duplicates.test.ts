import { describe, expect, it } from 'vitest';
import {
  KEEP_NONE,
  canHoldDuplicates,
  countedKey,
  duplicateRequestOf,
  duplicatesStillGoing,
  duplicatesToRemove,
  findDuplicates,
  sameAddressKey,
  suggestKeep,
  windowsWithDuplicates,
} from './duplicates';
import { TestTree, listId } from './test-tree';
import { MAIN_LIST, PRIVATE_LIST } from './types';

const WITH = { withQuery: true };
const WITHOUT = { withQuery: false };

describe('the same address', () => {
  it('ignores the anchor, and the query when asked', () => {
    expect(sameAddressKey('https://a.example/p?x=1#top', WITH)).toBe('https://a.example/p?x=1');
    expect(sameAddressKey('https://a.example/p?x=1#top', WITHOUT)).toBe('https://a.example/p');
  });

  it('the host in any case and an empty path are the same', () => {
    expect(sameAddressKey('https://A.Example', WITH)).toBe(
      sameAddressKey('https://a.example/', WITH),
    );
  });

  it('an address it cannot read loses only its anchor', () => {
    expect(sameAddressKey('not a url#x', WITH)).toBe('not a url');
  });
});

describe('finding duplicates', () => {
  /** w1 (open): a, b with sub-tab c. w2: same as a and c, d. Archive: same as a. */
  function sample() {
    const t = new TestTree();
    t.window('w1', { chromeWindowId: 1, name: 'Work' });
    t.tab('a', 'w1', { url: 'https://x.example/a', chromeTabId: 10 });
    t.tab('b', 'w1', { url: 'https://x.example/b' });
    t.tab('c', 'b', { url: 'https://x.example/c?ref=1' });
    t.window('w2');
    t.tab('a2', 'w2', { url: 'https://x.example/a#later', lastAccessed: 5 });
    t.tab('c2', 'w2', { url: 'https://x.example/c?ref=2', note: 'important' });
    t.tab('d', 'w2', { url: 'https://x.example/d' });
    t.window('old', { archivedAt: 1 });
    t.tab('a3', 'old', { url: 'https://x.example/a' });
    return t.nodes;
  }

  it('groups the same address across windows, in tree order, not in the archive', () => {
    const groups = findDuplicates(sample(), WITH);
    expect(groups.map((g) => g.tabs.map((tab) => tab.id))).toEqual([['a', 'a2']]);
    expect(groups[0]!.tabs[0]).toMatchObject({ windowLabel: 'Work', open: true });
  });

  it('new tabs and blank pages are no duplicates of each other', () => {
    const blank = ['', 'about:blank', 'about:newtab', 'about:home', 'chrome://newtab/'];
    const t = new TestTree();
    t.window('w', {});
    for (const [i, url] of [...blank, ...blank].entries()) t.tab(`t${i}`, 'w', { url });
    expect(findDuplicates(t.nodes, WITH)).toEqual([]);
    expect(findDuplicates(t.nodes, WITHOUT)).toEqual([]);
    expect(windowsWithDuplicates(t.nodes, WITH)).toEqual([]);
    for (const url of blank) expect(countedKey(url)).toBeUndefined();
    expect(countedKey('https://x.example/a?b#c')).toBe('https://x.example/a?b');
  });

  it('a tab marked "Open with the window" stays, where the mark counts', () => {
    const t = new TestTree();
    for (const [id, window] of [
      ['one', { locked: true }],
      ['next', { nextOnClose: 'order' }],
      ['plain', {}],
    ] as const) {
      t.window(id, window);
      t.tab(`${id}-tab`, id, { url: 'https://x.example/a', startTab: true });
    }
    const [group] = findDuplicates(t.nodes, WITH);
    expect(group!.tabs.map((tab) => [tab.id, tab.marked])).toEqual([
      ['one-tab', true],
      ['next-tab', true],
      ['plain-tab', false],
    ]);
    expect(duplicatesToRemove([group!], new Map([[group!.key, KEEP_NONE]]))).toEqual(['plain-tab']);
  });

  it('without the query, more addresses are the same', () => {
    const groups = findDuplicates(sample(), WITHOUT);
    expect(groups.map((g) => g.tabs.map((tab) => tab.id))).toEqual([
      ['a', 'a2'],
      ['c', 'c2'],
    ]);
  });

  it('an open window of a section marked "Open at start" stays, one of a section without does not', () => {
    const t = new TestTree();
    t.separator('marked', undefined, { openAtStart: true });
    t.window('w1', { chromeWindowId: 1 });
    t.tab('a', 'w1', { url: 'https://x.example/a', chromeTabId: 10 });
    t.separator('plain');
    t.window('w2', { chromeWindowId: 2 });
    t.tab('a2', 'w2', { url: 'https://x.example/a', chromeTabId: 20 });
    const [group] = findDuplicates(t.nodes, WITH);
    expect(group!.tabs.map((tab) => [tab.id, tab.stays])).toEqual([
      ['a', true],
      ['a2', false],
    ]);
  });

  it('suggests open before saved, marked before not, then the one used last', () => {
    const base = { title: '', url: '', windowId: 'w', windowLabel: '' };
    const tab = (id: string, extra: object) => ({
      ...base,
      id,
      open: false,
      stays: true,
      marked: false,
      upNext: false,
      place: 1,
      chosen: false,
      ...extra,
    });
    expect(suggestKeep([tab('s', { lastUsed: 9 }), tab('o', { open: true })])).toBe('o');
    // An entry in a window that stays before an open one in a window that goes.
    expect(suggestKeep([tab('o', { open: true, stays: false }), tab('s', {})])).toBe('s');
    expect(suggestKeep([tab('s', { lastUsed: 9 }), tab('m', { marked: true })])).toBe('m');
    // The one read or queued in a window worked tab by tab, before the one used last.
    expect(suggestKeep([tab('s', { lastUsed: 9 }), tab('q', { upNext: true })])).toBe('q');
    expect(suggestKeep([tab('m', { marked: true }), tab('q', { upNext: true })])).toBe('m');
    expect(suggestKeep([tab('x', { lastUsed: 1 }), tab('y', { lastUsed: 2 })])).toBe('y');
    expect(suggestKeep([tab('x', {}), tab('y', {})])).toBe('x');
    const groups = findDuplicates(sample(), WITHOUT);
    expect(groups.map((g) => g.keep)).toEqual(['a', 'c2']);
  });

  it('removes all but the kept one of the chosen groups, never a marked entry', () => {
    const groups = findDuplicates(sample(), WITHOUT);
    expect(duplicatesToRemove(groups, new Map([[groups[0]!.key, 'a']]))).toEqual(['a2']);
    expect(duplicatesToRemove(groups, new Map([[groups[0]!.key, 'a2']]))).toEqual(['a']);
    // c2 has a note: kept even when c is the one to keep.
    expect(duplicatesToRemove(groups, new Map([[groups[1]!.key, 'c']]))).toEqual([]);
    expect(duplicatesToRemove(groups, new Map())).toEqual([]);
    // None kept: all go, the marked one still stays.
    expect(duplicatesToRemove(groups, new Map([[groups[0]!.key, KEEP_NONE]]))).toEqual(['a', 'a2']);
    expect(duplicatesToRemove(groups, new Map([[groups[1]!.key, KEEP_NONE]]))).toEqual(['c']);
  });

  it('leaves the private windows out: a saved tab is never removed for one open privately', () => {
    const t = new TestTree();
    t.window('reading', { name: 'Reading' });
    t.tab('saved', 'reading', { url: 'https://x.example/article' });
    t.window('incognito', { chromeWindowId: 9, listId: PRIVATE_LIST });
    t.tab('private', 'incognito', { url: 'https://x.example/article', chromeTabId: 90 });
    expect(findDuplicates(t.nodes, WITH)).toEqual([]);
  });

  it('keeps the saved tab over an open one in an unnamed window that goes to the archive', () => {
    const t = new TestTree();
    t.window('reading', { name: 'Reading' });
    t.tab('saved', 'reading', { url: 'https://x.example/article' });
    t.window('open', { chromeWindowId: 3 });
    t.tab('opened', 'open', { url: 'https://x.example/article', chromeTabId: 30 });
    const groups = findDuplicates(t.nodes, WITH);
    expect(groups.map((g) => g.keep)).toEqual(['saved']);
    expect(duplicatesToRemove(groups, new Map([[groups[0]!.key, groups[0]!.keep]]))).toEqual([
      'opened',
    ]);
  });

  it('an open tab in a named window is kept over a saved one, as before', () => {
    const t = new TestTree();
    t.window('reading', { name: 'Reading' });
    t.tab('saved', 'reading', { url: 'https://x.example/article' });
    t.window('work', { chromeWindowId: 3, name: 'Work' });
    t.tab('opened', 'work', { url: 'https://x.example/article', chromeTabId: 30 });
    expect(findDuplicates(t.nodes, WITH).map((g) => g.keep)).toEqual(['opened']);
  });

  it('compares each list on its own: the same address in two lists is no duplicate', () => {
    const t = new TestTree();
    t.window('mine', { listId: MAIN_LIST });
    t.tab('m1', 'mine', { url: 'https://x.example/a' });
    t.window('shared', { listId: listId('shared-list') });
    t.tab('s1', 'shared', { url: 'https://x.example/a' });
    t.tab('s2', 'shared', { url: 'https://x.example/a' });
    const groups = findDuplicates(t.nodes, WITH);
    expect(groups.map((g) => g.tabs.map((tab) => tab.id))).toEqual([['s1', 's2']]);
  });
});

describe('duplicates of chosen windows', () => {
  const A = 'https://x.example/a';
  const B = 'https://x.example/b';

  /**
   * w1: a twice (the second in a group), b, b below it. w2: a, c twice. w3: a. A private
   * window and an archived one with a twice, another list's window with a.
   */
  function sample() {
    const t = new TestTree();
    t.window('w1', { name: 'One' });
    t.tab('a1', 'w1', { url: A });
    t.group('g', 'w1', { title: 'Group' });
    t.tab('a2', 'g', { url: `${A}?x=1` });
    t.tab('b1', 'w1', { url: B, title: 'Parent' });
    t.tab('b2', 'b1', { url: B });
    t.window('w2', { name: 'Two' });
    t.tab('a3', 'w2', { url: A });
    t.tab('c1', 'w2', { url: 'https://x.example/c' });
    t.tab('c2', 'w2', { url: 'https://x.example/c' });
    t.window('w3', { name: 'Three' });
    t.tab('a4', 'w3', { url: A });
    t.window('p', { chromeWindowId: 9, listId: PRIVATE_LIST });
    t.tab('p1', 'p', { url: A, chromeTabId: 90 });
    t.tab('p2', 'p', { url: A, chromeTabId: 91 });
    t.window('old', { archivedAt: 1 });
    t.tab('o1', 'old', { url: A });
    t.tab('o2', 'old', { url: A });
    t.window('other', { listId: listId('other') });
    t.tab('x1', 'other', { url: A });
    return t.nodes;
  }
  const found = (windowIds: string[], others = false) =>
    findDuplicates(sample(), { withQuery: false, within: { windowIds, others } }).map((g) =>
      g.tabs.map((tab) => tab.id),
    );

  it('only what stands twice within the window', () => {
    expect(found(['w1'])).toEqual([
      ['a1', 'a2'],
      ['b1', 'b2'],
    ]);
    expect(found(['w3'])).toEqual([]);
  });

  it('several windows are compared together', () => {
    expect(found(['w2', 'w3'])).toEqual([
      ['a3', 'a4'],
      ['c1', 'c2'],
    ]);
  });

  it('with the others: every copy of what the window holds, and nothing else', () => {
    expect(found(['w3'], true)).toEqual([['a1', 'a2', 'a3', 'a4']]);
    const [group] = findDuplicates(sample(), {
      withQuery: false,
      within: { windowIds: ['w3'], others: true },
    });
    expect(group!.tabs.map((tab) => tab.chosen)).toEqual([false, false, false, true]);
  });

  it('no window, a window that is gone, a private or an archived one: nothing, not everything', () => {
    for (const others of [false, true]) {
      for (const ids of [[], ['gone'], ['p'], ['old']]) expect(found(ids, others)).toEqual([]);
    }
  });

  it('another list is never compared, also when both are chosen', () => {
    expect(found(['w3', 'other'], true)).toEqual([['a1', 'a2', 'a3', 'a4']]);
    expect(found(['w3', 'other'])).toEqual([]);
  });

  it('says which tab of the window a copy is, and what it is below', () => {
    const groups = findDuplicates(sample(), {
      withQuery: false,
      within: { windowIds: ['w1'], others: false },
    });
    expect(groups.flatMap((g) => g.tabs.map((tab) => [tab.id, tab.place, tab.below]))).toEqual([
      ['a1', 1, undefined],
      ['a2', 2, { type: 'group', title: 'Group' }],
      ['b1', 3, undefined],
      ['b2', 4, { type: 'tab', title: 'Parent' }],
    ]);
  });

  it('the windows to choose from, each with how many addresses it has more than once', () => {
    expect(windowsWithDuplicates(sample(), { withQuery: false })).toEqual([
      { id: 'w1', label: 'One', count: 2 },
      { id: 'w2', label: 'Two', count: 1 },
    ]);
    // With the query, a and a?x=1 are two addresses.
    expect(windowsWithDuplicates(sample(), { withQuery: true })[0]!.count).toBe(1);
  });

  it('which windows can be asked about', () => {
    const nodes = sample();
    const can = ['w1', 'other', 'p', 'old', 'a1', 'gone'].filter((id) =>
      canHoldDuplicates(nodes.get(id)),
    );
    expect(can).toEqual(['w1', 'other']);
  });

  it('the reading mark and the queue count only in a window worked tab by tab', () => {
    const t = new TestTree();
    t.window('plain');
    t.tab('p', 'plain', { url: A, readingMark: true });
    t.window('next', { nextOnClose: 'order' });
    t.tab('n', 'next', { url: A, readingMark: true });
    t.tab('q', 'next', { url: A, queueOrder: 1 });
    t.tab('r', 'next', { url: A });
    const [group] = findDuplicates(t.nodes, WITH);
    expect(group!.tabs.map((tab) => tab.upNext)).toEqual([false, true, true, false]);
    expect(group!.keep).toBe('n');
  });
});

describe('what of a request still goes', () => {
  const url = 'https://x.example/a';
  function tree() {
    const t = new TestTree();
    t.window('w');
    for (const id of ['a', 'b', 'c']) t.tab(id, 'w', { url });
    return t;
  }
  const key = findDuplicates(tree().nodes, WITH)[0]!.key;
  const request = (keep: string, remove: string[]) => ({
    ...WITH,
    keep: [[key, keep]] as [string, string][],
    remove,
  });

  it('only what was shown as going: a copy that came since stays', () => {
    expect(duplicatesStillGoing(tree().nodes, request('a', ['b']))).toEqual(['b']);
  });

  it('nothing when the one to keep is gone or on another page: it would be the last copy', () => {
    const gone = new TestTree();
    gone.window('w');
    for (const id of ['b', 'c']) gone.tab(id, 'w', { url });
    expect(duplicatesStillGoing(gone.nodes, request('a', ['b', 'c']))).toEqual([]);
    const elsewhere = new TestTree();
    elsewhere.window('w');
    elsewhere.tab('a', 'w', { url: 'https://x.example/other' });
    for (const id of ['b', 'c']) elsewhere.tab(id, 'w', { url });
    expect(duplicatesStillGoing(elsewhere.nodes, request('a', ['b', 'c']))).toEqual([]);
  });

  it('one on another page by now stays, and so does one that got a note', () => {
    const t = new TestTree();
    t.window('w');
    t.tab('a', 'w', { url });
    t.tab('b', 'w', { url: 'https://x.example/moved-on' });
    t.tab('c', 'w', { url, note: 'keep' });
    t.tab('d', 'w', { url });
    expect(duplicatesStillGoing(t.nodes, request('a', ['b', 'c', 'd']))).toEqual(['d']);
  });

  it('"Keep none" takes all that were shown, while they are still duplicates', () => {
    expect(duplicatesStillGoing(tree().nodes, request(KEEP_NONE, ['a', 'b', 'c']))).toEqual([
      'a',
      'b',
      'c',
    ]);
    const one = new TestTree();
    one.window('w');
    one.tab('a', 'w', { url });
    expect(duplicatesStillGoing(one.nodes, request(KEEP_NONE, ['a', 'b', 'c']))).toEqual([]);
  });

  it('a request that does not fit is none; a broken filter never becomes "everywhere"', () => {
    const good = request('a', ['b']);
    expect(duplicateRequestOf(good)).toEqual(good);
    const within = { windowIds: ['w'], others: false };
    expect(duplicateRequestOf({ ...good, within })).toEqual({ ...good, within });
    expect(duplicateRequestOf(request(KEEP_NONE, ['b']))).toBeDefined();
    for (const bad of [
      undefined,
      { ...good, withQuery: 1 },
      { ...good, keep: [['x']] },
      { ...good, keep: [[1, 'a']] },
      { ...good, keep: 'a' },
      { ...good, remove: [1] },
      { ...good, remove: undefined },
      { ...good, within: null },
      { ...good, within: { windowIds: 'w', others: false } },
      { ...good, within: { windowIds: [3], others: false } },
      { ...good, within: { windowIds: ['w'] } },
    ]) {
      expect(duplicateRequestOf(bad)).toBeUndefined();
    }
  });
});
