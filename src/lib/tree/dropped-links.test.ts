import { describe, expect, it } from 'vitest';
import { droppableUrl, droppedLinks, droppedTabsToOpen } from './dropped-links';
import { linkDropTarget } from './drop-target';
import { placeAt } from './rules';
import { TreeSync } from './sync';
import { TestTree } from './test-tree';
import { Tree } from './tree';
import type { TabNode } from './types';

describe('links dragged in from outside', () => {
  it('a link from a page: the address, with the link text as the title', () => {
    expect(
      droppedLinks({
        uriList: 'https://a.example/x?y=1&z=2',
        html: '<a href="https://a.example/x?y=1&amp;z=2"><b>The</b> article &amp; more</a>',
        plain: 'https://a.example/x?y=1&z=2',
      }),
    ).toEqual([
      { kind: 'tab', url: 'https://a.example/x?y=1&z=2', text: 'The article & more', children: [] },
    ]);
  });

  it('a character reference beyond Unicode in the link text does not make the drop fail', () => {
    expect(
      droppedLinks({
        uriList: 'https://a.example/',
        html: '<a href="https://a.example/">Odd &#x110000; &#1114112; &#65; text</a>',
      }),
    ).toEqual([
      {
        kind: 'tab',
        url: 'https://a.example/',
        text: 'Odd &#x110000; &#1114112; A text',
        children: [],
      },
    ]);
  });

  it('Firefox: address and title line by line, several links', () => {
    const items = droppedLinks({
      mozUrl: 'https://a.example/\nPage A\nhttps://b.example/\nPage B',
    });
    expect(items.map((item) => [item.url, item.text])).toEqual([
      ['https://a.example/', 'Page A'],
      ['https://b.example/', 'Page B'],
    ]);
  });

  it('several addresses, comments skipped, each once; without a title the address', () => {
    const items = droppedLinks({
      uriList: '# a comment\r\nhttps://a.example/\r\nhttps://b.example/\r\nhttps://a.example/',
    });
    expect(items.map((item) => [item.url, item.text])).toEqual([
      ['https://a.example/', 'https://a.example/'],
      ['https://b.example/', 'https://b.example/'],
    ]);
  });

  it('plain text only when it is addresses', () => {
    expect(droppedLinks({ plain: 'https://a.example/' })).toHaveLength(1);
    expect(droppedLinks({ plain: 'a sentence with https://a.example/' })).toEqual([]);
  });

  it('only web pages and files', () => {
    expect(droppableUrl('https://a.example/')).toBe(true);
    expect(droppableUrl('file:///C:/notes.txt')).toBe(true);
    expect(droppableUrl('javascript:alert(1)')).toBe(false);
    expect(droppableUrl('data:text/html,hi')).toBe(false);
    expect(droppableUrl('chrome://settings')).toBe(false);
    expect(
      droppedLinks({ uriList: 'javascript:alert(1)\nhttps://a.example/' }).map((i) => i.url),
    ).toEqual(['https://a.example/']);
  });
});

describe('where dropped links land', () => {
  function sample() {
    const t = new TestTree();
    t.window('w');
    t.tab('a', 'w');
    t.tab('b', 'w');
    t.note('n', 'b');
    t.separator('s');
    return t.nodes;
  }

  it('a tab only where a tab may go: into a window, next to or below tabs', () => {
    const nodes = sample();
    expect(linkDropTarget(nodes, 'w', 0.1)).toEqual({ id: 'w', position: 'inside' });
    expect(linkDropTarget(nodes, 'a', 0.1)).toEqual({ id: 'a', position: 'before' });
    expect(linkDropTarget(nodes, 'a', 0.5)).toEqual({ id: 'a', position: 'inside' });
    expect(linkDropTarget(nodes, 'a', 0.9)).toEqual({ id: 'a', position: 'after' });
    // A section heading on the top level takes no tab.
    expect(linkDropTarget(nodes, 's', 0.5)).toBeUndefined();
  });

  it('at the mark: before, after, or at the end inside', () => {
    const nodes = sample();
    expect(placeAt(nodes, 'b', 'before')).toEqual({ parentId: 'w', index: 1 });
    expect(placeAt(nodes, 'b', 'after')).toEqual({ parentId: 'w', index: 2 });
    expect(placeAt(nodes, 'b', 'inside')).toEqual({ parentId: 'b', index: 1 });
    expect(placeAt(nodes, 'root', 'inside')).toBeUndefined();
  });

  it('become saved tabs at the mark, in one step', () => {
    const tree = Tree.empty();
    const sync = new TreeSync(tree);
    const w = tree.insert(
      { id: 'w', type: 'window', chromeWindowId: null, createdAt: 0 },
      'root',
    ).id;
    tree.insert(
      {
        id: 'a',
        type: 'tab',
        chromeTabId: null,
        url: 'https://a.example/',
        title: 'A',
        pinned: false,
        active: false,
      },
      w,
    );
    const added = sync.paste(
      droppedLinks({ uriList: 'https://x.example/\nhttps://y.example/' }),
      'a',
      'before',
    );
    expect(added).toBe(2);
    const tabs = tree.require(w).children.map((id) => tree.require(id) as TabNode);
    expect(tabs.map((tab) => [tab.url, tab.chromeTabId])).toEqual([
      ['https://x.example/', null],
      ['https://y.example/', null],
      ['https://a.example/', null],
    ]);
  });
});

describe('dropped links open in an open window', () => {
  function sample(open: boolean) {
    const t = new TestTree();
    t.window('w', open ? { chromeWindowId: 7 } : {});
    t.tab('a', 'w');
    t.tab('b', 'w');
    t.tab('c', 'b');
    t.separator('s');
    return t.nodes;
  }

  it('tabs in an open window open, also indented below a tab', () => {
    expect(droppedTabsToOpen(sample(true), ['a', 'c'], 50)).toEqual(['a', 'c']);
  });

  it('in a saved window or a section they stay saved', () => {
    expect(droppedTabsToOpen(sample(false), ['a', 'c'], 50)).toEqual([]);
    expect(droppedTabsToOpen(sample(true), ['s'], 50)).toEqual([]);
  });

  it('more than the limit open none; 0 means no limit', () => {
    expect(droppedTabsToOpen(sample(true), ['a', 'b', 'c'], 2)).toEqual([]);
    expect(droppedTabsToOpen(sample(true), ['a', 'b', 'c'], 0)).toEqual(['a', 'b', 'c']);
  });
});
