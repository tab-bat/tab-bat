import { describe, expect, it } from 'vitest';
import { pinnedFirst } from './pinned-first';
import { TreeSync, type BrowserTab } from './sync';
import { Tree } from './tree';
import { ROOT_ID, type NodeId, type TabNode } from './types';

/**
 * A window as nested lists: `['a', '-s', '*p', ['!n']]`. `-` a saved tab, `*` a pinned one
 * (`-*` a saved pinned one), `!` a note; a list holds what is below the entry before it.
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
      last = text.replace(/^[-*!]+/, '');
      if (text.startsWith('!')) {
        tree.insert({ id: last, type: 'note', text: last }, parent);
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
  return [...open.filter((n) => n.pinned), ...open.filter((n) => !n.pinned)].map((n) => ({
    id: n.chromeTabId!,
    windowId: 1,
    url: n.url,
    title: n.title,
    pinned: n.pinned,
    active: false,
  }));
}

/** Syncs the window with its tab strip; `moved`: the tabs the browser said it moved. */
function sync(tree: Tree, strip = stripOf(tree), moved: NodeId[] = []): Tree {
  const on = new TreeSync(tree, { newId: () => 'new', now: () => 0 });
  for (const id of moved) on.tabMoved((tree.require(id) as TabNode).chromeTabId!);
  on.syncWindow({ id: 1, tabs: strip });
  return tree;
}

describe('a pinned tab open behind others goes to the front of its window', () => {
  it.each<[string, unknown[], unknown[]]>([
    ['the others keep their places', ['a', '-s1', '-s2', '*p'], ['p', 'a', 's1', 's2']],
    ['behind the pinned ones in front', ['*p', '-*q', 'a', '-s', '*r'], ['p', 'q', 'r', 'a', 's']],
    ['also when those are all saved', ['-*q', 'a', '*p'], ['q', 'p', 'a']],
    ['several keep their order', ['a', '*p', '-s', '*q'], ['p', 'q', 'a', 's']],
    ['with the saved ones before it', ['a', '-*q', '-s', '*p', '-*r'], ['q', 'p', 'a', 's', 'r']],
    ['not one below another tab', ['a', '-s', ['-*q'], '*p'], ['p', 'a', 's', ['q']]],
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

  it('a saved pinned tab with an open tab below it is not skipped', () => {
    expect(draw(sync(build(['-*q', ['c'], 'a', '*p'])))).toEqual(['p', 'q', ['c'], 'a']);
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

/** Every window of `length` entries, each open or saved, pinned or not. */
function* windows(length: number): Generator<string[]> {
  if (length === 0) {
    yield [];
    return;
  }
  for (const rest of windows(length - 1)) {
    for (const kind of ['', '-', '*', '-*']) yield [...rest, `${kind}t${length}`];
  }
}

describe('every window of up to five tabs', () => {
  const ids = (tree: Tree, pinned: boolean) =>
    tree
      .childrenOf('w')
      .filter((n) => n.type === 'tab' && n.pinned === pinned)
      .map((n) => n.id);

  it('the tabs not pinned keep their order, the pinned ones too; a second read changes nothing', () => {
    for (let length = 1; length <= 5; length++) {
      for (const shape of windows(length)) {
        const tree = build(shape);
        const before = [ids(tree, false), ids(tree, true)];
        sync(tree);
        expect(openTabs(tree).map((n) => n.chromeTabId)).toEqual(stripOf(tree).map((t) => t.id));
        expect(ids(tree, false), shape.join()).toEqual(before[0]);
        expect(ids(tree, true), shape.join()).toEqual(before[1]);
        const order = draw(tree);
        expect(draw(sync(tree)), shape.join()).toEqual(order);
      }
    }
  });

  it('two devices with other tabs of it open agree on one order and stop writing', () => {
    // Each entry: not pinned or pinned, and open on none, the first, the second or both.
    const size = 4;
    for (let code = 0; code < 8 ** size; code++) {
      const entries = Array.from({ length: size }, (_, i) => Math.floor(code / 8 ** i) % 8);
      const seenBy = (device: 1 | 2, order: string[]) =>
        build(
          order.map((id) => {
            const entry = entries[Number(id)]!;
            return `${entry & device ? '' : '-'}${entry & 4 ? '*' : ''}${id}`;
          }),
        );
      const start = entries.map((_, i) => String(i));
      const loose = start.filter((id) => !(entries[Number(id)]! & 4));
      // The tab strips as the window opened on each, from then on as they are.
      const strips = ([1, 2] as const).map((d) => stripOf(seenBy(d, start)).map((t) => t.title));
      const read = (device: 1 | 2, order: string[]) => {
        const tree = seenBy(device, order);
        const byTitle = new Map(stripOf(tree).map((t) => [t.title, t]));
        return draw(
          sync(
            tree,
            strips[device - 1]!.map((id) => byTitle.get(id)!),
          ),
        ) as string[];
      };
      let order = start;
      for (const device of [1, 2] as const) order = read(device, order);
      expect(read(1, order), start.join()).toEqual(order);
      expect(read(2, order), start.join()).toEqual(order);
      expect(order.filter((id) => loose.includes(id))).toEqual(loose);
    }
  });
});
