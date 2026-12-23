import { describe, expect, it } from 'vitest';
import {
  openInPlaceOfBlank,
  oneByOneOpens,
  openBefore,
  openingTabs,
  opensAsItWas,
  opensWith,
  readOnlyOpening,
} from './open-window';
import { TestTree } from './test-tree';
import type { TabNode, WindowNode } from './types';

/** Changes fields of an entry in place. */
function update(tree: TestTree, id: string, fields: Partial<TabNode>) {
  Object.assign(tree.nodes.get(id)!, fields);
}

/** Takes an entry out of its parent. */
function remove(tree: TestTree, id: string) {
  const parent = tree.nodes.get(tree.nodes.get(id)!.parentId!)!;
  parent.children = parent.children.filter((child) => child !== id);
  tree.nodes.delete(id);
}

/** A saved window: p1, p2 pinned, then a, b (b with c below it), a group with d. */
function sample(window: Partial<WindowNode> = {}) {
  const tree = new TestTree();
  tree.window('w', window);
  tree.tab('p1', 'w', { pinned: true });
  tree.tab('p2', 'w', { pinned: true });
  tree.tab('a', 'w');
  tree.tab('b', 'w');
  tree.tab('c', 'b');
  tree.group('g', 'w');
  tree.tab('d', 'g');
  tree.note('n', 'w');
  return tree;
}

describe('what opening a window does', () => {
  it('not one by one: the whole window, tab by tab or not', () => {
    expect(opensWith(sample().nodes, 'w')).toEqual({ kind: 'whole' });
    expect(opensWith(sample({ nextOnClose: 'order' }).nodes, 'w')).toEqual({ kind: 'whole' });
    expect(opensWith(sample({ nextOnClose: 'random' }).nodes, 'w')).toEqual({ kind: 'whole' });
  });

  it('open in the browser: it only comes to the front, one by one or not', () => {
    expect(opensWith(sample({ chromeWindowId: 1 }).nodes, 'w')).toEqual({ kind: 'front' });
    const locked = sample({ chromeWindowId: 1, locked: true, nextOnClose: 'order' });
    expect(opensWith(locked.nodes, 'w')).toEqual({ kind: 'front' });
  });

  it('one by one, not tab by tab: its pinned tabs', () => {
    expect(opensWith(sample({ locked: true }).nodes, 'w')).toEqual({
      kind: 'tabs',
      tabs: ['p1', 'p2'],
      pinned: ['p1', 'p2'],
      through: false,
    });
  });

  it('one by one, not tab by tab, without pinned tabs: refused', () => {
    const tree = sample({ locked: true });
    update(tree, 'p1', { pinned: false });
    update(tree, 'p2', { pinned: false });
    expect(opensWith(tree.nodes, 'w')).toEqual({ kind: 'refused' });
    expect(oneByOneOpens(tree.nodes, 'w')).toEqual({ opens: 'nothing' });
  });

  it('one by one, in order: its pinned tabs and the first saved tab that is not pinned', () => {
    const opening = opensWith(sample({ locked: true, nextOnClose: 'order' }).nodes, 'w');
    expect(opening).toEqual({
      kind: 'tabs',
      tabs: ['p1', 'p2', 'a'],
      pinned: ['p1', 'p2'],
      next: { id: 'a', source: 'order', wrapped: false },
      through: false,
    });
    expect(openingTabs(opening)).toEqual(['p1', 'p2', 'a']);
  });

  it('one by one, at random: its pinned tabs and any saved tab that is not pinned', () => {
    const tree = sample({ locked: true, nextOnClose: 'random' });
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const opening = opensWith(tree.nodes, 'w', { random: () => i / 8 });
      expect(opening).toMatchObject({ kind: 'tabs', pinned: ['p1', 'p2'], through: false });
      seen.add(openingTabs(opening).at(-1)!);
    }
    expect([...seen].sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('tab by tab with no saved tab left but pinned ones: those, and through', () => {
    const tree = new TestTree();
    tree.window('w', { locked: true, nextOnClose: 'order' });
    tree.tab('p', 'w', { pinned: true });
    expect(opensWith(tree.nodes, 'w')).toEqual({
      kind: 'tabs',
      tabs: ['p'],
      pinned: ['p'],
      through: true,
    });
    expect(openingTabs(opensWith(tree.nodes, 'w'))).toEqual(['p']);
    expect(oneByOneOpens(tree.nodes, 'w')).toEqual({ opens: 'start', start: 'pinned' });
    update(tree, 'p', { pinned: false });
    // The tab is then the next one; gone, nothing is left at all.
    expect(openingTabs(opensWith(tree.nodes, 'w'))).toEqual(['p']);
    remove(tree, 'p');
    expect(opensWith(tree.nodes, 'w')).toEqual({
      kind: 'tabs',
      tabs: [],
      pinned: [],
      through: true,
    });
    expect(openingTabs(opensWith(tree.nodes, 'w'))).toEqual([]);
    // Said as a click says it: been through all tabs, not "pin tabs".
    expect(oneByOneOpens(tree.nodes, 'w')).toEqual({ opens: 'through' });
  });

  it('privately: the same tabs, also of a window open here, open pinned ones included', () => {
    const tree = sample({ chromeWindowId: 1, locked: true, nextOnClose: 'order' });
    update(tree, 'p1', { chromeTabId: 11 });
    update(tree, 'a', { chromeTabId: 12 });
    expect(openingTabs(opensWith(tree.nodes, 'w', { asClosed: true }))).toEqual(['p1', 'p2', 'b']);
    expect(opensWith(sample({ chromeWindowId: 1 }).nodes, 'w', { asClosed: true })).toEqual({
      kind: 'whole',
    });
  });

  it('what a click opens, as entries and tooltips name it', () => {
    expect(oneByOneOpens(sample({ locked: true, nextOnClose: 'order' }).nodes, 'w')).toEqual({
      opens: 'next',
      start: 'pinned',
    });
    expect(oneByOneOpens(sample({ locked: true, nextOnClose: 'random' }).nodes, 'w')).toEqual({
      opens: 'random',
      start: 'pinned',
    });
    expect(oneByOneOpens(sample({ locked: true }).nodes, 'w')).toEqual({
      opens: 'start',
      start: 'pinned',
    });
    const unpinned = new TestTree();
    unpinned.window('w', { locked: true, nextOnClose: 'random' });
    unpinned.tab('a', 'w');
    expect(oneByOneOpens(unpinned.nodes, 'w')).toEqual({ opens: 'random' });
    expect(oneByOneOpens(sample().nodes, 'w')).toBeUndefined();
    expect(oneByOneOpens(sample({ locked: true, chromeWindowId: 1 }).nodes, 'w')).toBeUndefined();
    expect(oneByOneOpens(sample().nodes, 'a')).toBeUndefined();
    expect(opensWith(sample().nodes, 'gone')).toBeUndefined();
    expect(openingTabs(undefined)).toEqual([]);
  });

  it('a window of a read-only list: as if closed here, nothing of it changed', () => {
    // Open on its own device: the ids are that device's, nothing of it is open here.
    const tree = sample({ chromeWindowId: 7, locked: true, nextOnClose: 'order' });
    update(tree, 'p1', { chromeTabId: 71 });
    update(tree, 'a', { chromeTabId: 72 });
    const nodes = [...tree.nodes.values()];
    const before = structuredClone(nodes);
    expect(readOnlyOpening(nodes, 'w')?.tabs.map((tab) => tab.id)).toEqual(['p1', 'p2', 'a']);
    expect(readOnlyOpening(nodes, 'w')?.front).toBe('a');
    expect(nodes).toEqual(before);
    expect(readOnlyOpening([...sample().nodes.values()], 'w')).toBeUndefined();
    expect(readOnlyOpening(nodes, 'a')).toBeUndefined();
    const none = sample({ locked: true });
    for (const id of ['p1', 'p2']) update(none, id, { pinned: false });
    expect(readOnlyOpening([...none.nodes.values()], 'w')).toEqual({ tabs: [], refused: true });
    const through = new TestTree();
    through.window('w', { locked: true, nextOnClose: 'random' });
    through.tab('p', 'w', { pinned: true });
    expect(readOnlyOpening([...through.nodes.values()], 'w')).toMatchObject({
      tabs: [{ id: 'p' }],
      through: true,
    });
  });
});

describe('a one-by-one window put back as it was', () => {
  const before = (open: string[], front: string[] = []) => ({
    open: new Set(open),
    front: new Set(front),
  });

  it('opens the tabs that were open, in its order, the one in front in front', () => {
    const tree = sample({ locked: true, nextOnClose: 'order' });
    expect(opensAsItWas(tree.nodes, 'w', before(['d', 'p1', 'b'], ['b']))).toEqual({
      tabs: ['p1', 'b', 'd'],
      front: 'b',
    });
  });

  it('not its pinned or next tab when they were not open', () => {
    const tree = sample({ locked: true, nextOnClose: 'order' });
    expect(opensAsItWas(tree.nodes, 'w', before(['c']))).toEqual({ tabs: ['c'] });
  });

  it('none of its tabs was open, or it is no closed one-by-one window: as a click opens it', () => {
    const locked = sample({ locked: true });
    expect(opensAsItWas(locked.nodes, 'w', before([]))).toBeUndefined();
    expect(opensAsItWas(locked.nodes, 'w', before(['gone']))).toBeUndefined();
    expect(opensAsItWas(sample().nodes, 'w', before(['a']))).toBeUndefined();
    const open = sample({ locked: true, chromeWindowId: 4 });
    expect(opensAsItWas(open.nodes, 'w', before(['a']))).toBeUndefined();
    expect(opensAsItWas(locked.nodes, 'a', before(['a']))).toBeUndefined();
  });

  it('reads what was open, and in front, from nodes as they were', () => {
    const tree = sample();
    update(tree, 'a', { chromeTabId: 1, active: true });
    update(tree, 'b', { chromeTabId: 2 });
    update(tree, 'c', { active: true });
    const { open, front } = openBefore([...tree.nodes.values(), null]);
    expect([...open]).toEqual(['a', 'b']);
    expect([...front]).toEqual(['a']);
  });
});

describe('the tab in place of the new tab of a window brought back with its pinned tabs', () => {
  /** The sample window open with its pinned tabs and a new tab. */
  function restored(window: Partial<WindowNode>) {
    const tree = sample({ chromeWindowId: 7, ...window });
    update(tree, 'p1', { chromeTabId: 70 });
    update(tree, 'p2', { chromeTabId: 71 });
    tree.tab('new', 'w', { chromeTabId: 79, url: 'about:newtab' });
    return tree;
  }

  /** Only the next tab opens. */
  const only = (front: string) => ({ front, beside: [], next: true });

  it('tab by tab: its next tab', () => {
    expect(openInPlaceOfBlank(restored({ nextOnClose: 'order' }).nodes, 'w')).toEqual(only('a'));
    expect(openInPlaceOfBlank(restored({ nextOnClose: 'order', locked: true }).nodes, 'w')).toEqual(
      only('a'),
    );
    expect(openInPlaceOfBlank(restored({ nextOnClose: 'random' }).nodes, 'w', () => 0)).toEqual(
      only('a'),
    );
  });

  it('the reading mark first, as opening the window does', () => {
    const tree = restored({ nextOnClose: 'order' });
    update(tree, 'c', { readingMark: true });
    expect(openInPlaceOfBlank(tree.nodes, 'w')).toEqual(only('c'));
  });

  it('nothing for a window not worked tab by tab, one by one only included', () => {
    expect(openInPlaceOfBlank(restored({}).nodes, 'w')).toBeUndefined();
    expect(openInPlaceOfBlank(restored({ locked: true }).nodes, 'w')).toBeUndefined();
  });

  it('nothing once another tab of it is open, nor when it is closed or none is left', () => {
    const reading = restored({ nextOnClose: 'order' });
    update(reading, 'b', { chromeTabId: 80 });
    expect(openInPlaceOfBlank(reading.nodes, 'w')).toBeUndefined();
    const closed = restored({ nextOnClose: 'order', chromeWindowId: null });
    expect(openInPlaceOfBlank(closed.nodes, 'w')).toBeUndefined();
    const through = restored({ nextOnClose: 'order' });
    for (const id of ['a', 'c', 'b', 'd']) remove(through, id);
    expect(openInPlaceOfBlank(through.nodes, 'w')).toBeUndefined();
  });

  it('its marked tabs too, the next tab in front; without tab by tab the first marked one', () => {
    const tree = restored({ nextOnClose: 'order' });
    update(tree, 'a', { startTab: true });
    update(tree, 'd', { startTab: true });
    expect(openInPlaceOfBlank(tree.nodes, 'w')).toMatchObject({ beside: ['a', 'd'], next: true });
    Object.assign(tree.nodes.get('w')!, { nextOnClose: undefined, locked: true });
    expect(openInPlaceOfBlank(tree.nodes, 'w')).toEqual({
      front: 'a',
      beside: ['d'],
      next: false,
    });
    // Neither mode: the marks do nothing.
    Object.assign(tree.nodes.get('w')!, { locked: undefined });
    expect(openInPlaceOfBlank(tree.nodes, 'w')).toBeUndefined();
  });

  it('all tabs read: the marked ones open alone', () => {
    const tree = restored({ nextOnClose: 'order' });
    for (const id of ['a', 'c', 'b']) remove(tree, id);
    update(tree, 'd', { startTab: true });
    expect(openInPlaceOfBlank(tree.nodes, 'w')).toEqual({ front: 'd', beside: [], next: false });
  });

  it('nothing once a marked tab of it is open: the user works in it', () => {
    const tree = restored({ nextOnClose: 'order' });
    update(tree, 'a', { startTab: true, chromeTabId: 80 });
    expect(openInPlaceOfBlank(tree.nodes, 'w')).toBeUndefined();
  });
});

describe('tabs marked "Open with the window"', () => {
  it('open with the window at their place, the pinned ones left of them, the next tab between', () => {
    const tree = sample({ locked: true, nextOnClose: 'order' });
    // A marked one before and one after the next tab, and a pinned one further down.
    update(tree, 'a', { startTab: true });
    update(tree, 'd', { startTab: true });
    update(tree, 'p2', { pinned: false });
    tree.tab('late', 'w', { pinned: true });
    const opening = opensWith(tree.nodes, 'w');
    expect(opening).toEqual({
      kind: 'tabs',
      tabs: ['p1', 'late', 'p2', 'a', 'd'],
      pinned: ['p1', 'late'],
      next: { id: 'p2', source: 'order', wrapped: false },
      through: false,
    });
    update(tree, 'p2', { startTab: true });
    expect(openingTabs(opensWith(tree.nodes, 'w'))).toEqual(['p1', 'late', 'p2', 'a', 'b', 'd']);
    expect(oneByOneOpens(tree.nodes, 'w')).toEqual({ opens: 'next', start: 'both' });
  });

  it('without tab by tab: a window without pinned tabs opens with them', () => {
    const tree = new TestTree();
    tree.window('w', { locked: true });
    tree.tab('a', 'w');
    tree.tab('b', 'w', { startTab: true });
    expect(openingTabs(opensWith(tree.nodes, 'w'))).toEqual(['b']);
    expect(oneByOneOpens(tree.nodes, 'w')).toEqual({ opens: 'start', start: 'marked' });
    expect(readOnlyOpening([...tree.nodes.values()], 'w')?.tabs.map((tab) => tab.id)).toEqual([
      'b',
    ]);
  });

  it('in a window with neither mode the mark does nothing', () => {
    const tree = sample();
    update(tree, 'a', { startTab: true });
    expect(opensWith(tree.nodes, 'w')).toEqual({ kind: 'whole' });
  });
});
