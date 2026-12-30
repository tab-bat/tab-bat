import { describe, expect, it } from 'vitest';
import {
  bringsTabsIn,
  cameTwice,
  differingAnchors,
  marksForOlder,
  meantTwice,
  placeOf,
  sameTab,
  tabWithAddress,
  windowsOfTabs,
  wouldBeTwice,
} from './already-there';
import { TestTree } from './test-tree';
import { ROOT_ID, type NodeId, type TabNode } from './types';

const PAGE = 'https://example.com/page';

/** Windows a (a1 with a2 below it) and b (b1, a group with b2, and b3 below b1). */
function world(urls: Record<string, string> = {}) {
  const tree = new TestTree();
  const url = (id: string) => ({ url: urls[id] ?? `https://example.com/${id}`, title: id });
  tree.window('a', { chromeWindowId: 1 });
  tree.tab('a1', 'a', { chromeTabId: 11, ...url('a1') });
  tree.tab('a2', 'a1', url('a2'));
  tree.window('b');
  tree.tab('b1', 'b', url('b1'));
  tree.tab('b3', 'b1', url('b3'));
  tree.group('g', 'b');
  tree.tab('b2', 'g', url('b2'));
  return tree;
}

/** Puts an entry below another one, last. */
function put(tree: TestTree, id: NodeId, parentId: NodeId): void {
  const node = tree.nodes.get(id)!;
  const from = tree.nodes.get(node.parentId!)!;
  tree.nodes.set(from.id, { ...from, children: from.children.filter((one) => one !== id) });
  const to = tree.nodes.get(parentId)!;
  tree.nodes.set(to.id, { ...to, children: [...to.children, id] });
  tree.nodes.set(id, { ...node, parentId });
}

describe('tabs that came into a window and were there already', () => {
  it('finds them at any depth and in a group, open or saved, with how many came', () => {
    for (const there of ['b1', 'b2', 'b3']) {
      const tree = world({ a1: PAGE, [there]: PAGE });
      const before = windowsOfTabs(tree.nodes);
      put(tree, 'a1', 'g');
      expect(cameTwice(tree.nodes, before)).toEqual({
        windowId: 'b',
        came: 2,
        twice: [{ added: 'a1', older: there }],
        times: 2,
      });
    }
  });

  it('several at once, also those below the one that moved', () => {
    const tree = world({ a1: PAGE, a2: `${PAGE}/2`, b1: `${PAGE}/2`, b2: PAGE });
    const before = windowsOfTabs(tree.nodes);
    put(tree, 'a1', 'b');
    expect(cameTwice(tree.nodes, before)?.twice).toEqual([
      { added: 'a1', older: 'b2' },
      { added: 'a2', older: 'b1' },
    ]);
  });

  it('the ? counts and the # does not; of several the very same address is the older one', () => {
    const other = world({ a1: `${PAGE}?a=1`, b1: `${PAGE}?a=2` });
    const before = windowsOfTabs(other.nodes);
    put(other, 'a1', 'b');
    expect(cameTwice(other.nodes, before)).toBeUndefined();

    const tree = world({ a1: `${PAGE}#two`, b1: `${PAGE}#one`, b2: `${PAGE}#two` });
    const then = windowsOfTabs(tree.nodes);
    put(tree, 'a1', 'b');
    expect(cameTwice(tree.nodes, then)).toMatchObject({
      twice: [{ added: 'a1', older: 'b2' }],
      times: 3,
    });
  });

  it('new tab and blank pages, other windows, and a move within the window never count', () => {
    for (const url of ['chrome://newtab/', 'about:blank', 'about:newtab', '']) {
      const tree = world({ a1: url, b1: url });
      const before = windowsOfTabs(tree.nodes);
      put(tree, 'a1', 'b');
      expect(cameTwice(tree.nodes, before)).toBeUndefined();
    }
    const elsewhere = world({ a1: PAGE, a2: PAGE });
    const before = windowsOfTabs(elsewhere.nodes);
    put(elsewhere, 'a1', 'b');
    // Both came: neither was there.
    expect(cameTwice(elsewhere.nodes, before)).toBeUndefined();
    const within = world({ b1: PAGE, b2: PAGE });
    const then = windowsOfTabs(within.nodes);
    put(within, 'b2', 'b');
    expect(cameTwice(within.nodes, then)).toBeUndefined();
  });

  it('a whole window that is copied is no window its tabs came into', () => {
    const tree = world({ b1: PAGE });
    const before = windowsOfTabs(tree.nodes);
    tree.window('copy');
    tree.tab('c1', 'copy', { url: PAGE });
    expect(cameTwice(tree.nodes, before)).toBeUndefined();
  });

  it('a copy within the window is meant, entry or pasted text; one from another is not', () => {
    const tree = world({ a1: PAGE, b1: PAGE });
    const copy = (nodeId: string) => ({ type: 'copy', nodeId, targetId: 'g', position: 'inside' });
    const batch = { type: 'batch', messages: [copy('b1'), copy('a2')] };
    const own = meantTwice(tree.nodes, batch);
    expect(own('b', PAGE)).toBe(true);
    expect(own('b', 'https://example.com/a2')).toBe(false);
    expect(meantTwice(tree.nodes, copy('a1'))('b', PAGE)).toBe(false);
    const paste = meantTwice(tree.nodes, { type: 'paste', from: ['b'] } as { type: string });
    expect([paste('b', PAGE), paste('a', PAGE)]).toEqual([true, false]);
  });

  it('knows which messages bring tabs in, also inside a batch', () => {
    expect(bringsTabsIn({ type: 'move-to-target' })).toBe(true);
    expect(bringsTabsIn({ type: 'batch', messages: [{ type: 'move' }] } as never)).toBe(true);
    for (const type of ['undo', 'import', 'restore-backup', 'delete', 'batch']) {
      expect(bringsTabsIn({ type })).toBe(false);
    }
  });
});

describe('before a move or an add', () => {
  it('counts the tab with those below it, and names its older one', () => {
    const tree = world({ a2: PAGE, b2: PAGE });
    expect(wouldBeTwice(tree.nodes, 'a1', 'b')).toEqual({
      tabs: ['a1', 'a2'],
      twice: [{ added: 'a2', older: 'b2' }],
    });
    // Its own window: moved within it.
    expect(wouldBeTwice(tree.nodes, 'a1', 'a').twice).toEqual([]);
  });

  it('finds a page by its address, and its place in the window', () => {
    const tree = world({ b2: `${PAGE}#part` });
    expect(tabWithAddress(tree.nodes, 'b', PAGE)?.id).toBe('b2');
    expect(tabWithAddress(tree.nodes, 'a', PAGE)).toBeUndefined();
    expect(tabWithAddress(tree.nodes, 'b', 'about:blank')).toBeUndefined();
    expect(placeOf(tree.nodes, 'b', 'b2')).toEqual({ at: 3, of: 3 });
    expect(sameTab(tree.nodes.get('b2'), tree.nodes.get(ROOT_ID))).toBe(false);
  });

  it('shows both addresses only where they differ after the #', () => {
    expect(differingAnchors(`${PAGE}#a`, `${PAGE}#b`)).toEqual({
      here: 'example.com/page#a',
      there: 'example.com/page#b',
    });
    expect(differingAnchors(PAGE, `${PAGE}#b`)).toEqual({
      here: 'example.com/page',
      there: 'example.com/page#b',
    });
    expect(differingAnchors(PAGE, PAGE)).toBeUndefined();
    expect(differingAnchors('https://example.com', 'https://EXAMPLE.com/')).toBeUndefined();
  });
});

describe('what the older one gets', () => {
  const tab = (change: Partial<TabNode>) => {
    const tree = world();
    return { ...(tree.nodes.get('a1') as TabNode), ...change };
  };
  it('the marks it does not have; its own stay', () => {
    const added = tab({ note: 'Read', favoriteAt: 5, startTab: true });
    expect(marksForOlder(added, tab({}))).toEqual({ note: 'Read', favoriteAt: 5, startTab: true });
    expect(marksForOlder(added, tab({ favoriteAt: 1, startTab: true, note: 'Read' }))).toEqual({});
    expect(marksForOlder(tab({}), tab({ note: 'Mine' }))).toEqual({});
  });
  it('two notes: neither may go', () => {
    expect(marksForOlder(tab({ note: 'One' }), tab({ note: 'Two' }))).toBe('both-notes');
  });
});
