import { describe, expect, it } from 'vitest';
import { pinnedFirst } from './pinned-first';
import { TreeSync, type BrowserTab } from './sync';
import { Tree } from './tree';
import { ROOT_ID, type NodeId, type TabNode } from './types';

/** The browser's id of the open tab group. */
const GROUP = 5;

/**
 * A window as nested lists: `['a', '-s', '*p', ['!n']]`. `-` a saved tab, `*` a pinned one
 * (`-*` a saved pinned one), `!` a note, `#` an open tab group (`-#` a saved one); a list
 * holds what is below the entry before it.
 */
function build(shape: unknown[]): Tree {
  const tree = Tree.empty();
  tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
  let tabId = 10;
  const add = (items: unknown[], parent: NodeId) => {
    let last = parent;
    for (const item of items) {
      if (Array.isArray(item)) {
        add(item, last);
        continue;
      }
      const text = String(item);
      last = text.replace(/^[-*!#]+/, '');
      if (text.startsWith('!')) {
        tree.insert({ id: last, type: 'note', text: last }, parent);
        continue;
      }
      if (text.includes('#')) {
        const chromeGroupId = text.startsWith('-') ? null : GROUP;
        tree.insert({ id: last, type: 'group', chromeGroupId, color: 'blue' }, parent);
        continue;
      }
      tree.insert(
        {
          id: last,
          type: 'tab',
          chromeTabId: text.startsWith('-') ? null : tabId++,
          url: `https://example.com/${last}`,
          title: last,
          pinned: text.includes('*'),
          active: false,
        },
        parent,
      );
    }
  };
  add(shape, 'w');
  tree.takeChanges();
  return tree;
}

/** The window again as nested lists of ids. */
function draw(tree: Tree, id: NodeId = 'w'): unknown[] {
  return tree
    .childrenOf(id)
    .flatMap((child) =>
      child.children.length > 0 ? [child.id, draw(tree, child.id)] : [child.id],
    );
}

const openTabs = (tree: Tree) =>
  tree.descendantsOf('w').filter((n): n is TabNode => n.type === 'tab' && n.chromeTabId !== null);

/** The tab strip with the tree's open tabs: the pinned ones at the left, as browsers keep it. */
function stripOf(tree: Tree): BrowserTab[] {
  const open = openTabs(tree);
  const group = tree.childrenOf('w').find((n) => n.type === 'group' && n.chromeGroupId !== null);
  const grouped = new Set(group && tree.descendantsOf(group.id).map((n) => n.id));
  return [...open.filter((n) => n.pinned), ...open.filter((n) => !n.pinned)].map((n) => ({
    id: n.chromeTabId!,
    windowId: 1,
    url: n.url,
    title: n.title,
    pinned: n.pinned,
    active: false,
    ...(grouped.has(n.id) ? { groupId: GROUP } : {}),
  }));
}

/** Syncs the window with its tab strip; `moved`: the tabs the browser said it moved. */
function sync(tree: Tree, strip = stripOf(tree), moved: NodeId[] = []): Tree {
  const on = new TreeSync(tree, { newId: () => 'new', now: () => 0 });
  for (const id of moved) on.tabMoved((tree.require(id) as TabNode).chromeTabId!);
  const groups = strip.some((tab) => tab.groupId === GROUP)
    ? [{ id: GROUP, color: 'blue' as const, collapsed: false }]
    : [];
  on.syncWindow({ id: 1, tabs: strip, groups });
  return tree;
}

describe('a pinned tab open behind others goes to the front of its window', () => {
  it.each<[string, unknown[], unknown[]]>([
    ['the others keep their places', ['a', '-s1', '-s2', '*p'], ['p', 'a', 's1', 's2']],
    ['behind the pinned ones in front', ['*p', '-*q', 'a', '-s', '*r'], ['p', 'q', 'r', 'a', 's']],
    ['also when those are all saved', ['-*q', 'a', '*p'], ['q', 'p', 'a']],
    ['several keep their order', ['a', '*p', '-s', '*q'], ['p', 'q', 'a', 's']],
    ['with the saved ones before it', ['a', '-*q', '-s', '*p', '-*r'], ['q', 'p', 'a', 's', 'r']],
    ['also from below another tab', ['a', '-s', ['-*q'], '*p'], ['q', 'p', 'a', 's']],
    ['its pinned tabs come along', ['a', '*p', ['*q', '-*r']], ['p', ['q', 'r'], 'a']],
    ['also from below an open tab of it', ['a', '*p', ['b', ['*q']]], ['p', ['q'], 'a', 'b']],
    ['in front of an open tab below it', ['*p', ['a', '-s'], '*q'], ['p', ['q', 'a', 's']]],
    ['the same two levels down', ['*a', ['b', ['*c', ['-d']]]], ['a', ['c', ['d'], 'b']]],
    ['an open tab below one that comes along', ['a', '*p', ['-*q', ['b']]], ['p', ['q'], 'a', 'b']],
    ['its notes and saved tabs come along', ['a', '*p', ['!n', '-s']], ['p', ['n', 's'], 'a']],
    [
      'an open tab below it stays',
      ['a', '-s', '*p', ['!n', 'c'], '-t'],
      ['p', ['n'], 'a', 's', 'c', 't'],
    ],
    ['out from below an open tab', ['a', ['-s', '*p'], '-t'], ['p', 'a', ['s'], 't']],
    ['out from below a saved tab', ['a', '-s', '-t', ['*p']], ['p', 'a', 's', 't']],
    ['behind the branch of the last one', ['-s', ['*p'], 'a', '*q'], ['s', ['p'], 'q', 'a']],
    [
      'beside it when another tab is in the branch',
      ['-s', ['*p', 'a', '-t'], '*q'],
      ['s', ['p', 'q', 'a', 't']],
    ],
  ])('%s', (_what, before, after) => {
    expect(draw(sync(build(before)))).toEqual(after);
  });

  it('does not pass a saved pinned tab with an open tab below it', () => {
    expect(draw(sync(build(['-*q', ['c'], '*p'])))).toEqual(['q', ['p', 'c']]);
  });

  it.each<[unknown[], unknown[]]>([
    [
      ['#G', ['-*q', 'a'], '-#S', ['-*r'], '*p'],
      ['p', 'G', ['q', 'a'], 'S', ['r']],
    ],
    [
      ['#G', ['-*b', ['c']], '-*d', '*e'],
      ['d', 'e', 'G', ['b', ['c']]],
    ],
    [
      ['#G', ['-*b', ['c']], '*d', ['-e']],
      ['d', ['e'], 'G', ['b', ['c']]],
    ],
    [
      ['#G', ['-b', ['-*c', 'd']], '-*e', '*f'],
      ['e', 'f', 'G', ['b', ['c', 'd']]],
    ],
    [
      ['-*a', '#G', ['-*b', ['c']], '*f'],
      ['a', 'f', 'G', ['b', ['c']]],
    ],
  ])('nothing goes into a tab group and nothing leaves it: %j', (before, after) => {
    expect(draw(sync(build(before)))).toEqual(after);
  });

  it('stays, with nothing written, while only saved entries stand before it', () => {
    for (const shape of [
      ['-s', '*p', 'a'],
      ['!n', '*p'],
      ['*p', '*q', 'a'],
    ]) {
      const tree = build(shape);
      expect(pinnedFirst(tree, 'w')).toEqual(new Set());
      sync(tree);
      expect(tree.takeChanges().upserts.filter((n) => n.id !== 'w')).toEqual([]);
      expect(draw(tree)).toEqual(draw(build(shape)));
    }
  });

  it('pinned by hand, moved by the browser: what is below it comes along too', () => {
    const tree = build(['-*q', 'a', '-s', '*p', ['!n']]);
    expect(draw(sync(tree, stripOf(tree), ['p']))).toEqual(['q', 'p', ['n'], 'a', 's']);
  });

  it('a tab moved in the tab strip still moves in the tree', () => {
    const tree = build(['*p', '*q', 'a', '-s', 'b']);
    const [p, q, a, b] = stripOf(tree);
    expect(draw(sync(tree, [q!, p!, b!, a!], ['q', 'b']))).toEqual(['q', 'p', 'b', 's', 'a']);
  });
});

/** Every nesting of `count` tabs in order: the parent of each (-1: the window). */
function nestings(count: number): number[][] {
  let all: number[][] = [[]];
  for (let i = 0; i < count; i++) {
    all = all.flatMap((parents) => {
      const next = [[...parents, -1]];
      for (let at = i - 1; at >= 0; at = parents[at]!) next.push([...parents, at]);
      return next;
    });
  }
  return all;
}

/** Tabs `0`, `1` … in the given nesting as the lists `build` takes, each with its marks. */
function nested(parents: readonly number[], mark: (i: number) => string, below = -1): unknown[] {
  return parents.flatMap((parent, i) =>
    parent === below ? [`${mark(i)}${i}`, nested(parents, mark, i)] : [],
  );
}

describe('every window of a few tabs', () => {
  /** Syncs the window once and again, and compares it with before. */
  function check(shape: unknown[]): void {
    const tree = build(shape);
    const name = JSON.stringify(shape);
    const inGroup = new Set(
      tree.childrenOf('w').flatMap((n) => {
        return n.type === 'group' ? tree.descendantsOf(n.id).map((below) => below.id) : [];
      }),
    );
    const isPinned = (id: NodeId) => {
      const node = tree.require(id);
      return node.type === 'tab' && node.pinned;
    };
    const pinnedAbove = (id: NodeId) => {
      const above: NodeId[] = [];
      for (let at = tree.require(id).parentId!; at !== 'w'; at = tree.require(at).parentId!) {
        if (isPinned(at)) above.push(at);
      }
      return above;
    };
    const ids = () => tree.descendantsOf('w').map((n) => n.id);
    // In a tab group everything stays as it is (below); pinned tabs outside pass it.
    const pinned = ids().filter((id) => isPinned(id) && !inGroup.has(id));
    const free = ids().filter((id) => !isPinned(id) && pinnedAbove(id).length === 0);
    const above = new Map(pinned.map((id) => [id, pinnedAbove(id)]));
    const group = tree.get('G') ? draw(tree, 'G') : undefined;

    sync(tree);
    expect(
      openTabs(tree).map((n) => n.chromeTabId),
      name,
    ).toEqual(stripOf(tree).map((t) => t.id));
    const kept = (some: NodeId[]) => ids().filter((id) => some.includes(id));
    expect(kept(pinned), name).toEqual(pinned);
    expect(kept(free), name).toEqual(free);
    for (const id of pinned) {
      expect(pinnedAbove(id), name).toEqual(expect.arrayContaining(above.get(id)!));
    }
    if (group) expect(draw(tree, 'G'), name).toEqual(group);
    const order = draw(tree);
    expect(draw(sync(tree)), name).toEqual(order);
  }
  const marks = ['', '-', '*', '-*'];
  const marked = (code: number) => (i: number) => marks[Math.floor(code / 4 ** i) % 4]!;

  it('pinned tabs and the others keep their order and pinned ones their nesting; a second read changes nothing', () => {
    for (const parents of nestings(4)) {
      for (let code = 0; code < 4 ** 4; code++) check(nested(parents, marked(code)));
    }
  });

  it('the same with a tab group in it, which keeps what it holds', () => {
    let checked = 0;
    for (const parents of nestings(4)) {
      const top = parents.flatMap((parent, i) => (parent === -1 ? [i] : []));
      for (let code = 0; code < 4 ** 4; code++) {
        const mark = marked(code);
        // Every run of the window's entries as the group's.
        for (let from = 0; from < top.length; from++) {
          for (let to = from + 1; to <= top.length; to++) {
            const end = top[to] ?? parents.length;
            const held = parents.map((_, i) => mark(i)).slice(top[from], end);
            // The browser has no pinned tab in a group; one with an open tab is open.
            if (held.includes('*')) continue;
            const entries = nested(parents, mark);
            const name = held.includes('') ? '#G' : '-#G';
            const inside = entries.slice(2 * from, 2 * to);
            check([...entries.slice(0, 2 * from), name, inside, ...entries.slice(2 * to)]);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('two devices with other tabs of it open agree on one order and stop writing', () => {
    // Each tab: not pinned or pinned, and open on none, the first, the second or both.
    const size = 3;
    for (const parents of nestings(size)) {
      for (let code = 0; code < 8 ** size; code++) {
        const states = parents.map((_, i) => Math.floor(code / 8 ** i) % 8);
        const seenBy = (device: 1 | 2, shape: unknown[]): Tree => {
          const marked = (items: unknown[]): unknown[] =>
            items.map((item) => {
              if (Array.isArray(item)) return marked(item);
              const state = states[Number(item)]!;
              return `${state & device ? '' : '-'}${state & 4 ? '*' : ''}${String(item)}`;
            });
          return build(marked(shape));
        };
        const start = draw(build(nested(parents, () => '')));
        // The tab strips as the window opened on each, from then on as they are.
        const strips = ([1, 2] as const).map((d) => stripOf(seenBy(d, start)).map((t) => t.title));
        const read = (device: 1 | 2, shape: unknown[]) => {
          const tree = seenBy(device, shape);
          const byTitle = new Map(stripOf(tree).map((t) => [t.title, t]));
          const strip = strips[device - 1]!.map((id) => byTitle.get(id)!);
          return draw(strip.length > 0 ? sync(tree, strip) : tree);
        };
        let shape = start;
        for (const device of [1, 2, 1, 2] as const) shape = read(device, shape);
        const name = JSON.stringify([start, states]);
        expect(read(1, shape), name).toEqual(shape);
        expect(read(2, shape), name).toEqual(shape);
      }
    }
  });
});
