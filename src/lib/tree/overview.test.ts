import { afterEach, describe, expect, it } from 'vitest';
import { setLocale, t } from '../i18n';
import { overviewCounts, overviewVariant } from './overview';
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

describe('the layout of the head', () => {
  it('is taken from the page address, the first one otherwise', () => {
    expect(overviewVariant('?head=c')).toBe('c');
    expect(overviewVariant('?head=D')).toBe('d');
    expect(overviewVariant('?head=x')).toBe('a');
    expect(overviewVariant('')).toBe('a');
  });
});

describe('the texts of the head', () => {
  const big = { openWindows: 4, openTabs: 23, windows: 25, tabs: 4233 };
  const one = { openWindows: 1, openTabs: 1, windows: 1, tabs: 1 };

  it('reads all four numbers to a screen reader, with grouped thousands', () => {
    expect(t.tree.overviewLabel(big)).toBe('4 of 25 windows open, 23 of 4,233 tabs open');
    expect(t.tree.overviewLabel(one)).toBe('1 of 1 window open, 1 of 1 tab open');
    setLocale('de');
    expect(t.tree.overviewLabel(big)).toBe('4 von 25 Fenstern offen, 23 von 4.233 Tabs offen');
    expect(t.tree.overviewLabel(one)).toBe('1 von 1 Fenster offen, 1 von 1 Tab offen');
  });

  it('writes numbers the way of the language, open of all after the total', () => {
    expect(t.tree.overviewCount(4233)).toBe('4,233');
    expect(t.tree.overviewWindows(1)).toBe('1 window');
    expect(t.tree.overviewTabs(4233)).toBe('4,233 tabs');
    expect(t.tree.overviewTabs(1)).toBe('1 tab');
    expect(t.tree.overviewWindowsOf(4, 25)).toBe('4/25 windows');
    expect(t.tree.overviewWindowsOf(1, 1)).toBe('1/1 window');
    expect(t.tree.overviewTabsOf(23, 4233)).toBe('23/4,233 tabs');
    expect(t.tree.overviewTabsOf(1, 1)).toBe('1/1 tab');
    setLocale('de');
    expect(t.tree.overviewCount(4233)).toBe('4.233');
    expect(t.tree.overviewWindows(25)).toBe('25 Fenster');
    expect(t.tree.overviewTabs(4233)).toBe('4.233 Tabs');
    expect(t.tree.overviewTabs(1)).toBe('1 Tab');
    expect(t.tree.overviewWindowsOf(4, 25)).toBe('4/25 Fenster');
    expect(t.tree.overviewTabsOf(23, 4233)).toBe('23/4.233 Tabs');
    expect(t.tree.overviewTabsOf(1, 1)).toBe('1/1 Tab');
  });
});
