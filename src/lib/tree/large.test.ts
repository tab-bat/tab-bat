/**
 * What the tree view does on every key and every change, with a tree of real size
 * (450 windows, 11,250 tabs): each step stays in a time budget (`src/lib/test/large.ts`).
 */
import { describe, expect, it, vi } from 'vitest';
import { largeTree, LONG_TEST_MS, withinBudget } from '../test/large';
import { filterTree, lowerPageTexts } from './filter';
import { remoteCopy } from './remote-copy';
import { remoteHits, searchWords, tabsBelow } from './remote-search';
import { visibleOrder } from './selection';
import { ROOT_ID, type NodeId, type TabNode, type TreeNode } from './types';

// Only a budget fails these tests, not the test timeout (see `test/large.ts`).
vi.setConfig({ testTimeout: LONG_TEST_MS });

/** Several times what a step takes today, also with coverage. */
const BUDGET_MS = 400;
const QUERY = 'kafka story 12';
/** What the search runs while the query is typed (after each short pause). */
const keys = [...QUERY].map((_, i) => QUERY.slice(0, i + 1)).filter((q) => q.trim());

const nodes = largeTree().map;
const tabs = [...nodes.values()].filter((node): node is TabNode => node.type === 'tab');

describe('the search in a large tree, key by key', () => {
  for (const smart of [false, true]) {
    it(`${smart ? 'in your own words' : 'by words'}: each key in the budget`, () => {
      for (const query of keys) {
        withinBudget(`"${query}"`, BUDGET_MS, () => filterTree(nodes, query, { smart }));
      }
      const result = filterTree(nodes, QUERY, { smart })!;
      expect(result.hits.size).toBeGreaterThan(0);
      expect(
        withinBudget('a typo', BUDGET_MS, () => filterTree(nodes, 'kafak storys', { smart })),
      ).toBeDefined();
    });
  }

  it('with the text of every page: each key in the budget', () => {
    // As much text as is kept: 5000 characters a page.
    const filler = 'Lorem Ipsum Dolor Sit Amet '.repeat(185);
    const pageText = lowerPageTexts(new Map(tabs.map((tab) => [tab.url, `${filler}${tab.id}`])));
    for (const query of keys) {
      withinBudget(`"${query}"`, BUDGET_MS * 2, () =>
        filterTree(nodes, query, { smart: true, pageText }),
      );
    }
    const found = filterTree(nodes, 'w3t4', { smart: true, pageText })!;
    expect([...found.hits]).toEqual(['w3t4']);
  });

  it('a changed entry is searched as it is now', () => {
    const changed = new Map(nodes);
    const tab = changed.get('w1t1') as TabNode;
    expect(filterTree(changed, 'zebra')!.hits.size).toBe(0);
    changed.set(tab.id, { ...tab, title: 'Zebra crossing' });
    expect([...filterTree(changed, 'zebra')!.hits]).toEqual(['w1t1']);
  });

  it('the rows in order, with and without a search, in the budget', () => {
    const visible = filterTree(nodes, 'kafka')!.visible;
    const all = withinBudget('order', BUDGET_MS, () => visibleOrder(nodes, { archiveOpen: true }));
    expect(all.length).toBe(nodes.size - 1);
    withinBudget('order while searching', BUDGET_MS, () =>
      visibleOrder(nodes, { archiveOpen: true, visible }),
    );
  });
});

describe('the search in the trees of other devices', () => {
  it('each key in the budget', () => {
    const remotes = [{ machine: { id: 'm' }, nodes: [...nodes.values()] }];
    for (const query of keys) {
      withinBudget(`"${query}"`, BUDGET_MS, () => remoteHits(remotes, searchWords(query)));
    }
  });

  it('a tree from elsewhere 20,000 deep: searched, without overflowing', () => {
    const deep: TreeNode[] = [
      { id: ROOT_ID, type: 'root', parentId: null, children: ['w'] },
      {
        id: 'w',
        type: 'window',
        parentId: ROOT_ID,
        children: ['t0'],
        chromeWindowId: null,
        createdAt: 1,
      },
    ];
    for (let i = 0; i < 20_000; i++) {
      const id: NodeId = `t${i}`;
      deep.push({
        id,
        type: 'tab',
        parentId: i === 0 ? 'w' : `t${i - 1}`,
        children: i < 19_999 ? [`t${i + 1}`] : [],
        chromeTabId: null,
        url: `https://example.com/${i}`,
        title: `Page ${i}`,
        pinned: false,
        active: false,
      });
    }
    const hits = withinBudget('deep', BUDGET_MS, () =>
      remoteHits([{ machine: { id: 'm' }, nodes: deep }], ['19999']),
    );
    expect(hits.map((hit) => hit.nodeId)).toEqual(['t19999']);
    // The same walk draws the tree, and a copy from it walks the same way.
    const byId = new Map(deep.map((node) => [node.id, node]));
    expect(withinBudget('tabs below', BUDGET_MS, () => tabsBelow(byId, 'w'))).toHaveLength(20_000);
    const copy = withinBudget('copy', BUDGET_MS, () => remoteCopy(deep, ['w'], 'Laptop', 1));
    expect(copy.filter((node) => node.type === 'tab')).toHaveLength(20_000);
  });
});
