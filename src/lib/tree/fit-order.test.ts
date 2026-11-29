import { describe, expect, it } from 'vitest';
import { fitToOrder } from './fit-order';
import { Tree } from './tree';
import { ROOT_ID, type NodeId, type TabNode, type TreeNode } from './types';

const isOpenTab = (node: TreeNode) => node.type === 'tab' && node.chromeTabId !== null;

/** A window with tabs as nested lists: `['a', ['b', ['c']], 'd']`; `-x` is a saved tab. */
function build(shape: unknown[]): Tree {
  const tree = Tree.empty();
  tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
  let counter = 1;
  const add = (items: unknown[], parent: NodeId) => {
    let last: NodeId | undefined;
    for (const item of items) {
      if (Array.isArray(item)) {
        add(item, last!);
        continue;
      }
      const name = String(item);
      const saved = name.startsWith('-');
      const id = saved ? name.slice(1) : name;
      tree.insert(
        {
          id,
          type: 'tab',
          chromeTabId: saved ? null : counter++,
          url: `https://${id}`,
          title: id,
          pinned: false,
          active: false,
        },
        parent,
      );
      last = id;
    }
  };
  add(shape, 'w');
  return tree;
}

/** The window again as nested lists, saved tabs with a minus. */
function draw(tree: Tree, id: NodeId = 'w'): unknown[] {
  const out: unknown[] = [];
  for (const child of tree.childrenOf(id)) {
    out.push(isOpenTab(child) ? child.id : `-${child.id}`);
    if (child.children.length > 0) out.push(draw(tree, child.id));
  }
  return out;
}

const fit = (tree: Tree, order: string[]) => fitToOrder(tree, 'w', order, isOpenTab);

describe('fitToOrder', () => {
  it('leaves a tree alone that fits', () => {
    const tree = build(['a', ['b', ['c']], 'd']);
    fit(tree, ['a', 'b', 'c', 'd']);
    expect(draw(tree)).toEqual(['a', ['b', ['c']], 'd']);
  });

  it('a tab dragged out of its branch to the end: next to the last one', () => {
    const tree = build(['a', ['b', 'c'], 'd']);
    fit(tree, ['a', 'c', 'd', 'b']);
    expect(draw(tree)).toEqual(['a', ['c'], 'd', 'b']);
  });

  it('a tab with tabs below dragged away: they take its place', () => {
    const tree = build(['a', ['b', ['c', 'd']], 'e']);
    fit(tree, ['a', 'c', 'd', 'e', 'b']);
    expect(draw(tree)).toEqual(['a', ['c', 'd'], 'e', 'b']);
  });

  it('a tab dragged between a parent and its children: first below the parent', () => {
    const tree = build(['a', ['b', 'c'], 'x']);
    fit(tree, ['a', 'x', 'b', 'c']);
    expect(draw(tree)).toEqual(['a', ['x', 'b', 'c']]);
  });

  it('keeps a tab below its old parent when that still fits', () => {
    const tree = build(['a', ['b', ['c'], 'd'], 'e']);
    // d dragged to right after c (deep in b's branch): it stays below a, after b.
    fit(tree, ['a', 'b', 'c', 'd', 'e']);
    expect(draw(tree)).toEqual(['a', ['b', ['c'], 'd'], 'e']);
  });

  it('the case from 0.30.0: a stream with a child behind a tab of another branch', () => {
    // Twitch > Stream > Settings > Overview; YouTube on top. Browser: Twitch, Stream, YouTube, Settings, Overview.
    const tree = build(['twitch', ['stream', ['settings', ['overview']]], 'youtube']);
    fit(tree, ['twitch', 'stream', 'youtube', 'settings', 'overview']);
    expect(draw(tree)).toEqual(['twitch', ['stream', ['youtube', 'settings', ['overview']]]]);
  });

  it('moves the tab the browser says was moved, not its neighbours', () => {
    const tree = build(['a', ['c'], 'd']);
    // d dragged to right after a: without the hint, c could just as well leave a.
    fitToOrder(tree, 'w', ['a', 'd', 'c'], isOpenTab, () => true, new Set(['d']));
    expect(draw(tree)).toEqual(['a', ['d', 'c']]);
  });

  it('keeps the tabs below a moved tab with it when they came along', () => {
    const tree = build(['a', 'b', ['c', 'd'], 'e']);
    fitToOrder(tree, 'w', ['a', 'e', 'b', 'c', 'd'], isOpenTab, () => true, new Set(['b']));
    expect(draw(tree)).toEqual(['a', 'e', 'b', ['c', 'd']]);
  });

  it('keeps saved tabs where they are', () => {
    const tree = build(['a', ['-s1', 'b'], '-s2', 'c']);
    fit(tree, ['c', 'a', 'b']);
    const ids = JSON.stringify(draw(tree));
    expect(ids).toContain('-s1');
    expect(ids).toContain('-s2');
    const open = JSON.stringify(draw(tree))
      .match(/"[a-z]+"/g)!
      .map((x) => x.slice(1, -1));
    expect(open).toEqual(['c', 'a', 'b']);
  });

  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
    it(`fits any tree to any order, losing nothing (run ${seed})`, () => {
      let x = seed * 7919;
      const rand = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
      const int = (n: number) => Math.floor(rand() * n);
      const tree = Tree.empty();
      tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
      const ids: NodeId[] = [];
      for (let i = 0; i < 25; i++) {
        const id = `t${i}`;
        const parents = ['w', ...ids];
        const saved = rand() < 0.2;
        tree.insert(
          {
            id,
            type: 'tab',
            chromeTabId: saved ? null : i + 1,
            url: id,
            title: id,
            pinned: false,
            active: false,
          },
          parents[int(parents.length)]!,
        );
        ids.push(id);
      }
      const open = ids.filter((id) => (tree.get(id) as TabNode).chromeTabId !== null);
      const order = [...open].sort(() => rand() - 0.5);
      fit(tree, order);
      const seen: NodeId[] = [];
      const visit = (id: NodeId) => {
        for (const child of tree.childrenOf(id)) {
          if (isOpenTab(child)) seen.push(child.id);
          visit(child.id);
        }
      };
      visit('w');
      expect(seen).toEqual(order);
      expect([...tree.all()].length).toBe(ids.length + 2);
    });
  }
});
