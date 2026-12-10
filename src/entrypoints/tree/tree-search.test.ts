import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { RemoteTree } from '@/lib/background/sync-engine';
import { savePageText } from '@/lib/page-text';
import { searchModeSetting } from '@/lib/settings';
import { filterTree } from '@/lib/tree/filter';
import { TestTree } from '@/lib/tree/test-tree';
import type { NodeId } from '@/lib/tree/types';
import { foldsNow, hitsInOrder, nextHit, searchDelay, TreeSearch } from './tree-search.svelte';

/** w: apple, banana (collapsed, with apricot below), cherry. */
function sample() {
  const tree = new TestTree();
  tree.window('w');
  tree.tab('apple', 'w', { title: 'Apple pie' });
  tree.tab('banana', 'w', { title: 'Banana bread', collapsed: true });
  tree.tab('apricot', 'banana', { title: 'Apricot jam' });
  tree.tab('cherry', 'w', { title: 'Cherry cake', url: 'https://cherry.example/' });
  return tree.nodes;
}

const order = ['w', 'apple', 'banana', 'apricot', 'cherry'];

function search(remotes: RemoteTree[] = []) {
  return new TreeSearch({ nodes: sample(), order, remotes });
}

beforeEach(() => fakeBrowser.reset());
afterEach(() => vi.useRealTimers());

describe('the rules of the search', () => {
  it('waits longer after a single letter', () => {
    expect(searchDelay('a')).toBeGreaterThan(searchDelay('ap'));
    expect(searchDelay(' a ')).toBe(searchDelay('a'));
  });

  it('in one’s own words, exact matches come before those with a typo', () => {
    const tree = new TestTree();
    tree.window('w');
    tree.tab('typo', 'w', { title: 'Starsihp test flight' });
    tree.tab('exact', 'w', { title: 'Starship flies again' });
    tree.tab('also', 'w', { title: 'SpaceX: Starship' });
    const words = filterTree(tree.nodes, 'starship', { smart: true })!;
    // The one with the typo is first in the list and comes last.
    expect(hitsInOrder(['w', 'typo', 'exact', 'also'], words)).toEqual(['exact', 'also', 'typo']);
    // The classic search finds only the exact ones.
    expect([...filterTree(tree.nodes, 'starship')!.hits]).toEqual(['exact', 'also']);
  });

  it('matches in list order, the best first when ranked', () => {
    const hits = new Set(['cherry', 'apple']);
    const filter = { visible: hits, hits, tabCount: 2 };
    expect(hitsInOrder(order, undefined)).toEqual([]);
    expect(hitsInOrder(order, filter)).toEqual(['apple', 'cherry']);
    const scores = new Map([['cherry', 3]]);
    expect(hitsInOrder(order, { ...filter, scores })).toEqual(['cherry', 'apple']);
  });

  it('next and previous go round, and from a row that is no match to the nearest one', () => {
    const hits: NodeId[] = ['apple', 'apricot'];
    expect(nextHit([], order, undefined, 1)).toBeUndefined();
    expect(nextHit(hits, order, undefined, 1)).toBe('apple');
    // Without a place to start from, both start at the first.
    expect(nextHit(hits, order, undefined, -1)).toBe('apple');
    expect(nextHit(hits, order, 'apple', 1)).toBe('apricot');
    expect(nextHit(hits, order, 'apricot', 1)).toBe('apple');
    expect(nextHit(hits, order, 'apple', -1)).toBe('apricot');
    // From banana: down to apricot, up to apple.
    expect(nextHit(hits, order, 'banana', 1)).toBe('apricot');
    expect(nextHit(hits, order, 'banana', -1)).toBe('apple');
    // From below the last one: round to the first, or the last one above.
    expect(nextHit(hits, order, 'cherry', 1)).toBe('apple');
    expect(nextHit(hits, order, 'cherry', -1)).toBe('apricot');
  });

  it('folding shows without a filter and under a state filter alone, a section only without', () => {
    const tree = new TestTree();
    tree.separator('s');
    tree.window('w', { collapsed: true });
    tree.tab('t', 'w');
    const { nodes } = tree;
    const [section, window] = [nodes.get('s')!, nodes.get('w')!];
    expect(foldsNow(undefined, window)).toBe(true);
    expect(foldsNow(undefined, section)).toBe(true);
    const saved = filterTree(nodes, '', { state: 'saved' });
    expect(foldsNow(saved, window)).toBe(true);
    expect(foldsNow(saved, section)).toBe(false);
    expect(foldsNow(filterTree(nodes, 't'), window)).toBe(false);
    // In the whole list only what leads to a match is held open; sections fold.
    expect(foldsNow(filterTree(nodes, 't'), window, true)).toBe(false);
    expect(foldsNow(filterTree(nodes, 't'), section, true)).toBe(true);
    expect(foldsNow(filterTree(nodes, 'nothing here'), window, true)).toBe(true);
  });
});

describe('the search', () => {
  it('follows typing once it pauses, or at once', () => {
    vi.useFakeTimers();
    const s = search();
    const applied: string[] = [];
    s.type('ap', false, (text) => applied.push(text));
    s.type('apr', false, (text) => applied.push(text));
    expect(s.text).toBe('apr');
    expect(applied).toEqual([]);
    vi.advanceTimersByTime(searchDelay('apr'));
    expect(applied).toEqual(['apr']);
    s.type('x', true, (text) => applied.push(text));
    expect(applied).toEqual(['apr', 'x']);
  });

  it('filters, hides what does not match and opens what hides a match', () => {
    const s = search();
    s.currentHit = 'apple';
    s.setQuery('apricot');
    expect(s.currentHit).toBeUndefined();
    expect(s.hitOrder).toEqual(['apricot']);
    expect(s.hides('cherry')).toBe(true);
    expect(s.hides('banana')).toBe(false);
    const banana = sample().get('banana')!;
    expect(s.expandedNow(banana)).toBe(true);
    expect(s.expandedNow(sample().get('apple')!)).toBe(true);
    // In the whole list nothing is hidden; only what holds a match opens.
    s.mode = 'context';
    expect(s.inContext).toBe(true);
    expect(s.hides('cherry')).toBe(false);
    expect(s.expandedNow(banana)).toBe(true);
    s.setQuery('cherry');
    expect(s.expandedNow(banana)).toBe(false);
    // No search: collapsed stays collapsed.
    s.setQuery('');
    expect(s.filter).toBeUndefined();
    expect(s.hides('cherry')).toBe(false);
    expect(s.expandedNow(banana)).toBe(false);
  });

  it('a state filter always filters, and opens only what hides a match', () => {
    // Banana is open and folded, with the saved apricot below it; the rest is saved.
    const tree = new TestTree();
    tree.window('w', { chromeWindowId: 1 });
    tree.tab('apple', 'w', { title: 'Apple pie' });
    tree.tab('banana', 'w', { title: 'Banana bread', collapsed: true, chromeTabId: 2 });
    tree.tab('apricot', 'banana', { title: 'Apricot jam' });
    tree.tab('cherry', 'w', { title: 'Cherry cake' });
    const nodes = tree.nodes;
    const s = new TreeSearch({ nodes, order, remotes: [] });
    s.mode = 'context';
    s.state = 'saved';
    expect(s.inContext).toBe(false);
    expect(s.hides('banana')).toBe(false);
    // Banana opens to show the saved apricot below it, and cannot be folded meanwhile.
    expect(s.expandedNow(nodes.get('banana')!)).toBe(true);
    expect(s.folds(nodes.get('banana')!)).toBe(false);
    s.state = 'open';
    // The open window shows whole, folded as it is, and folds and unfolds as without a filter.
    expect(s.hides('apricot')).toBe(false);
    expect(s.expandedNow(nodes.get('banana')!)).toBe(false);
    expect(s.folds(nodes.get('banana')!)).toBe(true);
    expect(s.folds(nodes.get('w')!)).toBe(true);
    // With a search too, everything it shows is open, as in any search.
    s.setQuery('apricot');
    expect(s.expandedNow(nodes.get('banana')!)).toBe(true);
    expect(s.folds(nodes.get('banana')!)).toBe(false);
    expect(s.hides('cherry')).toBe(true);
  });

  it('remembers how it shows its matches', async () => {
    const s = search();
    s.currentHit = 'apple';
    s.setMode('context');
    expect(s.mode).toBe('context');
    expect(s.currentHit).toBeUndefined();
    expect(await searchModeSetting.getValue()).toBe('context');
  });

  it('searches the text of pages when switched on, loaded when a search starts', async () => {
    await savePageText('https://cherry.example/', 'Grandmother’s recipe');
    const s = search();
    s.setQuery('grandmother');
    expect(s.hitOrder).toEqual([]);
    s.setOption('pageText', true);
    await vi.waitFor(() => expect(s.hitOrder).toEqual(['cherry']));
    // Switched off: what was read goes.
    s.setOption('pageText', false);
    expect(s.hitOrder).toEqual([]);
    s.setOption('words', true);
    expect(s.words).toBe(true);
  });

  it('matches elsewhere come after the own ones', () => {
    const remote = {
      machine: { id: 'list:x', name: 'Other' },
      nodes: [...sample().values()],
    } as unknown as RemoteTree;
    const s = search([remote]);
    s.setQuery('cherry');
    expect(s.remoteHitOrder).toHaveLength(1);
    expect(s.allHits).toEqual(['cherry', ...s.remoteHitOrder]);
    // A state filter hides the other trees: their matches are not gone through.
    s.state = 'saved';
    expect(s.remoteHitOrder).toEqual([]);
    expect(s.allHits).toEqual(['cherry']);
  });
});
