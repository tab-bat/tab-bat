import { describe, expect, it } from 'vitest';
import { hasAddress, opensUnloaded, staysUnloaded, tabsToUnload, windowLoads } from './discard';
import { TestTree } from './test-tree';

/**
 * Window w (open): a (active), b, c (plays sound), d (pinned), e (unloaded), f (saved), and a
 * group g with h and i. Window x (open): y. A saved window s with t.
 */
function tree() {
  const t = new TestTree();
  t.window('w', { chromeWindowId: 1 });
  t.tab('a', 'w', { chromeTabId: 10, active: true });
  t.tab('b', 'w', { chromeTabId: 11 });
  t.tab('b1', 'b', { chromeTabId: 17 });
  t.tab('c', 'w', { chromeTabId: 12, audible: true });
  t.tab('d', 'w', { chromeTabId: 13, pinned: true });
  t.tab('e', 'w', { chromeTabId: 14, discarded: true });
  t.tab('f', 'w');
  t.group('g', 'w', { chromeGroupId: 5 });
  t.tab('h', 'g', { chromeTabId: 15 });
  t.tab('i', 'g', { chromeTabId: 16 });
  t.window('x', { chromeWindowId: 2 });
  t.tab('y', 'x', { chromeTabId: 20 });
  t.window('s');
  t.tab('t', 's');
  return t.nodes;
}

const ids = (choice: ReturnType<typeof tabsToUnload>) => choice.tabs.map((tab) => tab.id);

describe('tabsToUnload', () => {
  it('a window: its open loaded tabs, pinned and nested ones too, never the active one or sound', () => {
    const choice = tabsToUnload(tree(), ['w']);
    expect(ids(choice)).toEqual(['b', 'b1', 'd', 'h', 'i']);
    expect(choice).toMatchObject({ active: 1, audible: 1 });
  });

  it('a tab alone: itself only, also when it plays sound; not its child tabs', () => {
    expect(ids(tabsToUnload(tree(), ['b']))).toEqual(['b']);
    expect(ids(tabsToUnload(tree(), ['c']))).toEqual(['c']);
  });

  it('the active tab, an unloaded or a saved one: nothing, and the active one is counted', () => {
    expect(tabsToUnload(tree(), ['a'])).toEqual({ tabs: [], active: 1, audible: 0 });
    expect(tabsToUnload(tree(), ['e'])).toEqual({ tabs: [], active: 0, audible: 0 });
    expect(tabsToUnload(tree(), ['f'])).toEqual({ tabs: [], active: 0, audible: 0 });
    expect(tabsToUnload(tree(), ['s'])).toEqual({ tabs: [], active: 0, audible: 0 });
  });

  it('several tabs: each of them, without the one that plays sound', () => {
    const choice = tabsToUnload(tree(), ['b', 'c', 'y']);
    expect(ids(choice)).toEqual(['b', 'y']);
    expect(choice.audible).toBe(1);
  });

  it('a group: its tabs', () => {
    expect(ids(tabsToUnload(tree(), ['g']))).toEqual(['h', 'i']);
  });

  it('the others: the other tabs of the windows of the entries, without them', () => {
    const choice = tabsToUnload(tree(), ['b'], { others: true });
    expect(ids(choice)).toEqual(['b1', 'd', 'h', 'i']);
    expect(choice).toMatchObject({ active: 1, audible: 1 });
    // Of two windows at once, each without its selected tabs.
    expect(ids(tabsToUnload(tree(), ['d', 'h', 'y'], { others: true }))).toEqual(['b', 'b1', 'i']);
    // A group selected keeps all of its tabs loaded.
    expect(ids(tabsToUnload(tree(), ['g'], { others: true }))).toEqual(['b', 'b1', 'd']);
    // A window has no others.
    expect(ids(tabsToUnload(tree(), ['w'], { others: true }))).toEqual([]);
  });

  it('entries that are gone, notes and the like: nothing', () => {
    expect(ids(tabsToUnload(tree(), ['nope', 'root']))).toEqual([]);
    expect(ids(tabsToUnload(tree(), ['nope'], { others: true }))).toEqual([]);
  });
});

describe('opensUnloaded', () => {
  const tab = (url: string, pinned = false) => ({ url, pinned });

  it('web addresses that do not come to the front', () => {
    expect(opensUnloaded(tab('https://example.com/'), false)).toBe(true);
    expect(opensUnloaded(tab('HTTP://example.com/'), false)).toBe(true);
  });

  it('not the front tab, a pinned one, a new tab page, about: or file: addresses', () => {
    expect(opensUnloaded(tab('https://example.com/'), true)).toBe(false);
    expect(opensUnloaded(tab('https://example.com/', true), false)).toBe(false);
    expect(opensUnloaded(tab('chrome://newtab/'), false)).toBe(false);
    expect(opensUnloaded(tab('about:newtab'), false)).toBe(false);
    expect(opensUnloaded(tab('about:blank'), false)).toBe(false);
    expect(opensUnloaded(tab('file:///C:/notes.txt'), false)).toBe(false);
    expect(opensUnloaded(tab('javascript:alert(1)'), false)).toBe(false);
  });
});

describe('windowLoads', () => {
  it('the settings: every tab, the front one and the marked, or only the front one', () => {
    expect(windowLoads(undefined, { openLoad: 'load', loadMarked: true })).toBe('all');
    expect(windowLoads(undefined, { openLoad: 'load', loadMarked: false })).toBe('all');
    expect(windowLoads(undefined, { openLoad: 'unloaded', loadMarked: true })).toBe(
      'front-and-marked',
    );
    expect(windowLoads(undefined, { openLoad: 'unloaded', loadMarked: false })).toBe('front');
  });

  it('what the user asks for goes before the settings, for the marked tabs too', () => {
    for (const openLoad of ['load', 'unloaded'] as const) {
      for (const loadMarked of [true, false]) {
        expect(windowLoads(true, { openLoad, loadMarked })).toBe('front');
        expect(windowLoads(false, { openLoad, loadMarked })).toBe('all');
      }
    }
  });
});

describe('staysUnloaded', () => {
  const plain = { url: 'https://example.com/', pinned: false };
  const marked = { ...plain, startTab: true };
  const pinned = { ...plain, pinned: true };
  const modes = {
    'one by one': { locked: true },
    'tab by tab': { nextOnClose: 'order' },
    both: { locked: true, nextOnClose: 'random' },
  } as const;

  for (const [mode, window] of Object.entries(modes)) {
    it(`${mode}: a marked tab loads with the front one, unless only that one is to load`, () => {
      expect(staysUnloaded(marked, window, 'front-and-marked', false)).toBe(false);
      expect(staysUnloaded(marked, window, 'front', false)).toBe(true);
      expect(staysUnloaded(marked, window, 'all', false)).toBe(false);
      expect(staysUnloaded(plain, window, 'front-and-marked', false)).toBe(true);
    });
  }

  it('in a window with neither mode, or none, the mark does not count', () => {
    expect(staysUnloaded(marked, {}, 'front-and-marked', false)).toBe(true);
    expect(staysUnloaded(marked, undefined, 'front-and-marked', false)).toBe(true);
  });

  it('a pinned tab and the one in front (the next tab) load in any case', () => {
    for (const loads of ['all', 'front', 'front-and-marked'] as const) {
      expect(staysUnloaded(pinned, modes.both, loads, false)).toBe(false);
      expect(staysUnloaded(plain, modes.both, loads, true)).toBe(false);
    }
  });

  it('a choice it does not know (kept by another version) loads the tab', () => {
    expect(staysUnloaded(plain, modes.both, 'other' as never, false)).toBe(false);
  });
});

describe('hasAddress', () => {
  it('an address, not none or a blank page', () => {
    expect(hasAddress({ url: 'https://a.example/' })).toBe(true);
    expect(hasAddress({ url: '' })).toBe(false);
    expect(hasAddress({})).toBe(false);
    expect(hasAddress({ url: 'about:blank' })).toBe(false);
  });
});
