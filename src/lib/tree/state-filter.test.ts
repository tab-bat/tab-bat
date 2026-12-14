import { describe, expect, it } from 'vitest';
import { filterTree } from './filter';
import { filterByState, inState, STATE_FILTERS, type StateFilter } from './state-filter';
import { TestTree } from './test-tree';
import { ROOT_ID } from './types';

/**
 * Section "Work" (collapsed) with an open window "Mail" (open inbox, saved draft below it,
 * a favorite tab group) and a saved favorite window "Docs" (folded); a section "Later" with
 * an archived window and a saved window "Read" holding a favorite tab; a note between
 * windows.
 */
function sample() {
  const tree = new TestTree();
  tree.separator('work', ROOT_ID, { text: 'Work', collapsed: true });
  tree.window('mail', { chromeWindowId: 1, name: 'Mail' });
  tree.tab('inbox', 'mail', { chromeTabId: 11, title: 'Inbox' });
  tree.tab('draft', 'inbox', { title: 'Draft reply' });
  tree.group('team', 'mail', { chromeGroupId: 5, title: 'Team', favoriteAt: 3 });
  tree.tab('chat', 'team', { chromeTabId: 12, title: 'Chat' });
  tree.window('docs', { name: 'Docs', favoriteAt: 2, collapsed: true });
  tree.tab('spec', 'docs', { title: 'Spec' });
  tree.note('remember', ROOT_ID, { text: 'Remember' });
  tree.separator('later', ROOT_ID, { text: 'Later' });
  tree.window('old', { archivedAt: 1 });
  tree.tab('old-tab', 'old', { title: 'Old' });
  tree.window('read', { collapsed: true });
  tree.tab('article', 'read', { title: 'Article', favoriteAt: 1 });
  tree.tab('other', 'read', { title: 'Other' });
  return tree.nodes;
}

const sorted = (ids: Iterable<string> | undefined) => [...(ids ?? [])].sort();

describe('inState', () => {
  const nodes = sample();
  const node = (id: string) => nodes.get(id)!;

  it('lets everything through for all', () => {
    for (const id of nodes.keys()) expect(inState(node(id), 'all')).toBe(true);
  });

  it('knows open and saved windows and tabs; the archive is neither', () => {
    const states = (id: string) =>
      STATE_FILTERS.filter((state) => state !== 'all' && inState(node(id), state));
    expect(states('mail')).toEqual(['open']);
    expect(states('inbox')).toEqual(['open']);
    expect(states('draft')).toEqual(['saved']);
    expect(states('docs')).toEqual(['saved', 'favorites']);
    expect(states('old')).toEqual([]);
    // A tab group and a section only as a favorite; notes and plain separators never.
    expect(states('team')).toEqual(['favorites']);
    expect(states('later')).toEqual([]);
    expect(states('remember')).toEqual([]);
  });
});

describe('filterByState', () => {
  it('is off for all', () => {
    expect(filterByState(sample(), 'all')).toBeUndefined();
    expect(filterTree(sample(), '', { state: 'all' })).toBeUndefined();
  });

  it('shows open windows whole, folded as they are', () => {
    const result = filterTree(sample(), '', { state: 'open' });
    expect(sorted(result?.visible)).toEqual(['chat', 'draft', 'inbox', 'mail', 'team', 'work']);
    expect(sorted(result?.hits)).toEqual(['mail']);
    expect(result?.tabCount).toBe(3);
    // Nothing had to open: the window was found itself.
    expect(sorted(result?.opened)).toEqual([]);
  });

  it('shows saved windows whole, and of other windows only the saved tabs with their parents', () => {
    const result = filterTree(sample(), '', { state: 'saved' });
    expect(sorted(result?.visible)).toEqual(
      [
        'article',
        'docs',
        'draft',
        'inbox',
        'later',
        'mail',
        'other',
        'read',
        'spec',
        'work',
      ].sort(),
    );
    expect(sorted(result?.hits)).toEqual(['docs', 'draft', 'read']);
    // The open inbox shows only as the parent of the draft, and does not count.
    expect(result?.tabCount).toBe(4);
    // The parents of the draft open; the folded saved windows stay folded.
    expect(sorted(result?.opened)).toEqual(['inbox', 'mail']);
  });

  it('shows favorites: whole windows, groups and sections, single tabs with their window', () => {
    const result = filterTree(sample(), '', { state: 'favorites' });
    expect(sorted(result?.hits)).toEqual(['article', 'docs', 'team']);
    expect(sorted(result?.visible)).toEqual(
      ['article', 'chat', 'docs', 'later', 'mail', 'read', 'spec', 'team', 'work'].sort(),
    );
    expect(result?.tabCount).toBe(3);
    expect(sorted(result?.opened)).toEqual(['mail', 'read']);
  });

  it('shows a favorite section with everything in it, notes outside windows too', () => {
    const tree = new TestTree();
    tree.separator('s', ROOT_ID, { text: 'S', favoriteAt: 1 });
    tree.window('w');
    tree.tab('t', 'w');
    tree.note('n', ROOT_ID);
    tree.window('gone', { archivedAt: 1 });
    tree.separator('next', ROOT_ID);
    tree.window('after');
    const result = filterTree(tree.nodes, '', { state: 'favorites' });
    expect(sorted(result?.visible)).toEqual(['n', 's', 't', 'w']);
    expect(result?.tabCount).toBe(2);
  });

  it('never shows the archive or a note outside windows', () => {
    for (const state of ['open', 'saved', 'favorites'] as StateFilter[]) {
      const visible = filterTree(sample(), '', { state })?.visible;
      expect(visible?.has('old')).toBe(false);
      expect(visible?.has('old-tab')).toBe(false);
      expect(visible?.has('remember')).toBe(false);
    }
  });

  it('counts a note inside a window shown whole, as a tab', () => {
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('t', 'w', { chromeTabId: 10 });
    tree.note('n', 'w', { text: 'Inside' });
    const result = filterByState(tree.nodes, 'open');
    expect(sorted(result?.counted)).toEqual(['n', 't']);
    expect(sorted(result?.hits)).toEqual(['w']);
  });

  it('a favorite tab group is one hit: its favorite tabs are no hits of their own', () => {
    const tree = new TestTree();
    tree.window('w', { name: 'Plain' });
    tree.group('g', 'w', { title: 'Team', favoriteAt: 1 });
    tree.tab('fav', 'g', { favoriteAt: 2 });
    tree.tab('plain', 'g');
    const result = filterByState(tree.nodes, 'favorites');
    expect(sorted(result?.hits)).toEqual(['g']);
    expect(sorted(result?.visible)).toEqual(['fav', 'g', 'plain', 'w']);
    expect(sorted(result?.counted)).toEqual(['fav', 'plain']);
  });

  it('finds nothing in an empty tree', () => {
    const tree = new TestTree();
    expect(filterTree(tree.nodes, '', { state: 'open' })).toEqual({
      visible: new Set(),
      tabCount: 0,
      hits: new Set(),
      opened: new Set(),
    });
  });
});

describe('a state filter with a search', () => {
  it('finds only what is in the state', () => {
    // The spec is in a saved window: found with "saved", not with "open".
    expect(sorted(filterTree(sample(), 'spec', { state: 'saved' })?.hits)).toEqual(['spec']);
    expect(filterTree(sample(), 'spec', { state: 'open' })).toEqual({
      visible: new Set(),
      tabCount: 0,
      hits: new Set(),
    });
    // The saved draft is found with "open" too: its window is open and shows whole.
    expect(sorted(filterTree(sample(), 'draft', { state: 'open' })?.hits)).toEqual(['draft']);
  });

  it('counts no parent outside the state as a match', () => {
    // The open inbox is the parent of the saved draft: with "Only saved", searching it finds
    // nothing (before, it was a match that the counter did not count).
    const result = filterTree(sample(), 'inbox', { state: 'saved' });
    expect(sorted(result?.hits)).toEqual([]);
    expect(sorted(result?.visible)).toEqual([]);
    expect(result?.tabCount).toBe(0);
    // The draft found below a window found by its name is the match, not the window.
    expect(sorted(filterTree(sample(), 'mail', { state: 'saved' })?.hits)).toEqual(['draft']);
  });

  it('keeps of a window found by its name only what is in the state', () => {
    const result = filterTree(sample(), 'mail', { state: 'saved' });
    expect(sorted(result?.visible)).toEqual(['draft', 'inbox', 'mail', 'work']);
    expect(result?.tabCount).toBe(1);
    // A search opens everything it shows.
    expect(result?.opened).toBeUndefined();
  });

  it('shows a heading only with a window both found', () => {
    const tree = new TestTree();
    tree.separator('s', ROOT_ID, { text: 'Section' });
    tree.window('a', { chromeWindowId: 1 });
    tree.tab('a1', 'a', { chromeTabId: 1, title: 'Alpha' });
    tree.window('b');
    tree.tab('b1', 'b', { title: 'Beta' });
    // The search finds the saved Beta, the filter the open window: nothing in both.
    expect(sorted(filterTree(tree.nodes, 'beta', { state: 'open' })?.visible)).toEqual([]);
    // Found in both: the heading comes with its window.
    expect(sorted(filterTree(tree.nodes, 'beta', { state: 'saved' })?.visible)).toEqual([
      'b',
      'b1',
      's',
    ]);
  });

  it('keeps a section both found, and the ranking of the search', () => {
    const tree = new TestTree();
    tree.separator('s', ROOT_ID, { text: 'Reading', favoriteAt: 1 });
    tree.window('w');
    tree.tab('t', 'w', { title: 'Reading list' });
    const result = filterTree(tree.nodes, 'reading', { state: 'favorites', smart: true });
    expect(sorted(result?.hits)).toEqual(['s', 't']);
    expect([...(result?.scores?.keys() ?? [])]).toEqual(['t']);
  });
});
