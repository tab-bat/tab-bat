import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../i18n';
import { overviewCounts } from './overview';
import { PRIVATE_LIST } from './types';
import { TestTree } from './test-tree';

afterEach(() => setLocale('en'));

describe('the numbers in the tree head', () => {
  function tree() {
    const tree = new TestTree();
    // Open, with an open tab, a closed one kept in it and an open one below a note.
    tree.window('w1', { chromeWindowId: 1 });
    tree.tab('t1', 'w1', { chromeTabId: 11 });
    tree.tab('t2', 'w1');
    tree.note('n1', 'w1');
    tree.tab('t3', 'n1', { chromeTabId: 13 });
    // Open, in a group.
    tree.window('w2', { chromeWindowId: 2 });
    tree.group('g1', 'w2', { chromeGroupId: 5 });
    tree.tab('t4', 'g1', { chromeTabId: 14 });
    // Saved.
    tree.window('w3');
    tree.tab('t5', 'w3');
    tree.tab('t6', 'w3');
    tree.separator('s1');
    return tree;
  }

  it('counts open windows and tabs and all of them, tabs below notes and groups too', () => {
    const { nodes } = tree();
    const ids = ['w1', 'w2', 'w3', 's1'];
    expect(overviewCounts(nodes, ids)).toEqual({
      openWindows: 2,
      openTabs: 3,
      windows: 3,
      tabs: 6,
    });
  });

  it('skips ids that are gone', () => {
    const { nodes } = tree();
    expect(overviewCounts(nodes, ['gone'])).toEqual({
      openWindows: 0,
      openTabs: 0,
      windows: 0,
      tabs: 0,
    });
  });
});

describe('the numbers in the tree head at the edges', () => {
  it('shows the totals with nothing open, and nothing at all in an empty tree', () => {
    const tree = new TestTree();
    tree.window('w1');
    tree.tab('t1', 'w1');
    expect(overviewCounts(tree.nodes, ['w1'])).toEqual({
      openWindows: 0,
      openTabs: 0,
      windows: 1,
      tabs: 1,
    });
    expect(overviewCounts(tree.nodes, [])).toEqual({
      openWindows: 0,
      openTabs: 0,
      windows: 0,
      tabs: 0,
    });
  });

  it('counts the open windows when nothing else is saved', () => {
    const tree = new TestTree();
    tree.window('w1', { chromeWindowId: 1 });
    tree.tab('t1', 'w1', { chromeTabId: 11 });
    expect(overviewCounts(tree.nodes, ['w1'])).toEqual({
      openWindows: 1,
      openTabs: 1,
      windows: 1,
      tabs: 1,
    });
  });

  it('leaves the archive out', () => {
    const tree = new TestTree();
    tree.window('w1', { chromeWindowId: 1 });
    tree.tab('t1', 'w1', { chromeTabId: 11 });
    tree.window('a1', { archivedAt: 5 });
    tree.tab('at1', 'a1');
    tree.tab('at2', 'a1');
    tree.window('a2', { chromeWindowId: 2, archivedAt: 6 });
    tree.tab('at3', 'a2', { chromeTabId: 21 });
    expect(overviewCounts(tree.nodes, ['w1', 'a1', 'a2'])).toEqual({
      openWindows: 1,
      openTabs: 1,
      windows: 1,
      tabs: 1,
    });
  });

  it('counts a private window the tree shows, as any other', () => {
    const tree = new TestTree();
    tree.window('p1', { chromeWindowId: 3, listId: PRIVATE_LIST });
    tree.tab('pt1', 'p1', { chromeTabId: 31 });
    expect(overviewCounts(tree.nodes, ['p1'])).toEqual({
      openWindows: 1,
      openTabs: 1,
      windows: 1,
      tabs: 1,
    });
  });
});

describe('the texts of the head', () => {
  const big = { openWindows: 4, openTabs: 23, windows: 25, tabs: 4233 };
  const one = { openWindows: 1, openTabs: 1, windows: 1, tabs: 1 };
  const none = { openWindows: 0, openTabs: 0, windows: 25, tabs: 4233 };

  it('reads all four numbers to a screen reader, with grouped thousands', () => {
    expect(t.tree.overviewLabel(big)).toBe('4 of 25 windows open, 23 of 4,233 tabs open');
    expect(t.tree.overviewLabel(one)).toBe('1 of 1 window open, 1 of 1 tab open');
    expect(t.tree.overviewLabel(none)).toBe('0 of 25 windows open, 0 of 4,233 tabs open');
    setLocale('de');
    expect(t.tree.overviewLabel(big)).toBe('4 von 25 Fenstern offen, 23 von 4.233 Tabs offen');
    expect(t.tree.overviewLabel(one)).toBe('1 von 1 Fenster offen, 1 von 1 Tab offen');
    expect(t.tree.overviewLabel(none)).toBe('0 von 25 Fenstern offen, 0 von 4.233 Tabs offen');
  });

  it('writes the short numbers the way of the language', () => {
    expect(t.tree.overviewCount(4233)).toBe('4,233');
    expect(t.tree.overviewCount(0)).toBe('0');
    setLocale('de');
    expect(t.tree.overviewCount(4233)).toBe('4.233');
  });

  it('gives the tooltip the same sentence, then the version', () => {
    expect(t.tree.overviewTitle(t.tree.overviewLabel(big), '1.5.0')).toBe(
      '4 of 25 windows open, 23 of 4,233 tabs open\nTab-Bat 1.5.0',
    );
  });
});
