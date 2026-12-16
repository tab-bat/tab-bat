import { describe, expect, it } from 'vitest';
import {
  duplicatesToRemove,
  findDuplicates,
  KEEP_NONE,
  sameAddressKey,
  suggestKeep,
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
      ...extra,
    });
    expect(suggestKeep([tab('s', { lastUsed: 9 }), tab('o', { open: true })])).toBe('o');
    // An entry in a window that stays before an open one in a window that goes.
    expect(suggestKeep([tab('o', { open: true, stays: false }), tab('s', {})])).toBe('s');
    expect(suggestKeep([tab('s', { lastUsed: 9 }), tab('m', { marked: true })])).toBe('m');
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
