import { describe, expect, it } from 'vitest';
import { expectInBudget, LONG_TEST_MS } from '../test/large';
import {
  followWaits,
  nextOpenings,
  nextTab,
  nextTabShown,
  nextTabToShow,
  opensNextShown,
  tabsInOrder,
} from './next-tab';
import { Tree } from './tree';
import { ROOT_ID, type TabNode, type WindowNode } from './types';

const tab = (id: string, open = false) => ({
  id,
  type: 'tab' as const,
  chromeTabId: open ? Number(id.replace(/\D/g, '')) || 1 : null,
  url: `https://${id}`,
  title: id,
  pinned: false,
  active: false,
});

/** A window: t1 (open), t2 with t3 below it, a group with t4 and t5, then t6. */
function setup() {
  const tree = Tree.empty();
  tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
  tree.insert(tab('t1', true), 'w');
  tree.insert(tab('t2'), 'w');
  tree.insert(tab('t3'), 't2');
  tree.insert(
    { id: 'g', type: 'group', chromeGroupId: null, title: '', color: 'blue', collapsed: false },
    'w',
  );
  tree.insert(tab('t4'), 'g');
  tree.insert(tab('t5'), 'g');
  tree.insert(tab('t6'), 'w');
  return tree;
}

describe('the next tab after one closes', () => {
  it('goes through nested tabs and groups in the order of the list', () => {
    expect(tabsInOrder(setup().map, 'w').map((t) => t.id)).toEqual([
      't1',
      't2',
      't3',
      't4',
      't5',
      't6',
    ]);
  });

  const next = (...args: Parameters<typeof nextTab>) => nextTab(...args)?.id;

  it('in order: the next saved one after the closed tab, else the first from the top', () => {
    const tree = setup();
    expect(nextTab(tree.map, 'w', 'order', { after: 't1' })).toEqual({
      id: 't2',
      source: 'order',
      wrapped: false,
    });
    expect(next(tree.map, 'w', 'order', { after: 't3' })).toBe('t4');
    // None follows: back to the top, said so.
    expect(nextTab(tree.map, 'w', 'order', { after: 't6' })).toEqual({
      id: 't2',
      source: 'order',
      wrapped: true,
    });
    // The closed tab is still there as a saved one: it does not open itself again.
    expect(next(tree.map, 'w', 'order', { after: 't2', exclude: new Set(['t2']) })).toBe('t3');
    // The last saved one closed: the only one left, from the top.
    const last = nextTab(tree.map, 'w', 'order', {
      after: 't6',
      exclude: new Set(['t2', 't3', 't4', 't6']),
    });
    expect(last).toEqual({ id: 't5', source: 'order', wrapped: true });
  });

  it('opening the window: the first saved one, not wrapped', () => {
    expect(nextTab(setup().map, 'w', 'order')).toEqual({
      id: 't2',
      source: 'order',
      wrapped: false,
    });
  });

  it('several closed at once: none of them, one after the last', () => {
    const tree = setup();
    expect(next(tree.map, 'w', 'order', { after: 't4', exclude: new Set(['t4', 't5']) })).toBe(
      't6',
    );
  });

  it('pinned tabs are never the next one, in order or at random', () => {
    const tree = setup();
    for (const id of ['t2', 't3']) tree.update(id, { pinned: true } as never);
    expect(next(tree.map, 'w', 'order', { after: 't1' })).toBe('t4');
    expect(next(tree.map, 'w', 'order', { after: 't6' })).toBe('t4');
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) seen.add(next(tree.map, 'w', 'random', { random: () => i / 6 })!);
    expect([...seen].sort()).toEqual(['t4', 't5', 't6']);
    for (const id of ['t4', 't5', 't6']) tree.update(id, { pinned: true } as never);
    expect(nextTab(tree.map, 'w', 'random')).toBeUndefined();
    expect(nextTab(tree.map, 'w', 'order')).toBeUndefined();
  });

  it('at random: only saved tabs, and none when all are through', () => {
    const tree = setup();
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const choice = nextTab(tree.map, 'w', 'random', { random: () => i / 6 })!;
      expect(choice).toMatchObject({ source: 'random', wrapped: false });
      seen.add(choice.id);
    }
    expect([...seen].sort()).toEqual(['t2', 't3', 't4', 't5', 't6']);
    for (const id of ['t2', 't3', 't4', 't5', 't6']) tree.update(id, { chromeTabId: 9 } as never);
    expect(nextTab(tree.map, 'w', 'random')).toBeUndefined();
    expect(nextTab(tree.map, 'w', 'order', { after: 't1' })).toBeUndefined();
  });

  it('is quick with many tabs', { timeout: LONG_TEST_MS }, () => {
    const tree = Tree.empty();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
    for (let i = 0; i < 5000; i++) tree.insert(tab(`x${i}`), 'w');
    const start = performance.now();
    for (let i = 0; i < 50; i++) {
      nextTab(tree.map, 'w', i % 2 ? 'order' : 'random', { after: `x${i * 90}` });
    }
    expectInBudget('50 times the next tab', 500, performance.now() - start);
  });
});

/** The background said: window w opens again with its tab wt. */
const pending = [{ windowId: 'w', tabId: 'wt' }];

describe('the mark of a window that opens again with its next tab', () => {
  const window = (fields: Partial<WindowNode> = {}): WindowNode => ({
    id: 'w',
    type: 'window',
    chromeWindowId: 1,
    createdAt: 0,
    parentId: ROOT_ID,
    children: [],
    nextOnClose: 'order',
    ...fields,
  });

  it('shows while the browser closed it and the background will open it again', () => {
    // Closed by the browser, still being decided.
    expect(opensNextShown(window({ closingSince: 1000 }), pending)).toBe(true);
    // Decided and kept, not open yet.
    expect(opensNextShown(window({ chromeWindowId: null }), pending)).toBe(true);
    expect(opensNextShown(window({ chromeWindowId: null, nextOnClose: 'random' }), pending)).toBe(
      true,
    );
  });

  it('not before the browser closed it, nor once it is open again', () => {
    expect(opensNextShown(window(), pending)).toBe(false);
  });

  it('not when the background does not open it again', () => {
    expect(opensNextShown(window({ closingSince: 1000 }), [])).toBe(false);
    expect(
      opensNextShown(window({ closingSince: 1000 }), [{ windowId: 'other', tabId: 'wt' }]),
    ).toBe(false);
  });

  it('not when the window no longer works through its tabs, or is gone', () => {
    expect(opensNextShown(window({ closingSince: 1000, nextOnClose: undefined }), pending)).toBe(
      false,
    );
    expect(opensNextShown(undefined, pending)).toBe(false);
    const tabNode = { ...tab('w'), parentId: 'x', children: [] };
    expect(opensNextShown(tabNode, pending)).toBe(false);
  });
});

describe('followWaits', () => {
  /** A window working through its tabs (w, its tab wt) and another open window (o, tab ot). */
  function nodes(fields: Partial<WindowNode> = {}) {
    const tree = Tree.empty();
    tree.insert(
      { id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0, nextOnClose: 'order', ...fields },
      ROOT_ID,
    );
    tree.insert(tab('wt'), 'w');
    tree.insert({ id: 'o', type: 'window', chromeWindowId: 2, createdAt: 0 }, ROOT_ID);
    tree.insert(tab('ot2', true), 'o');
    return new Map([...tree.all()].map((node) => [node.id, node]));
  }

  it('waits while the window opens again and another window has the active tab', () => {
    expect(followWaits(nodes({ closingSince: 1000 }), pending, 'ot2')).toBe(true);
    expect(followWaits(nodes({ chromeWindowId: null }), pending, 'ot2')).toBe(true);
    expect(followWaits(nodes({ chromeWindowId: null }), pending, undefined)).toBe(true);
  });

  it('follows the next tab of the window that opens again', () => {
    expect(followWaits(nodes({ chromeWindowId: null }), pending, 'wt')).toBe(false);
  });

  it('follows when no window opens again, or it is open already', () => {
    expect(followWaits(nodes({ closingSince: 1000 }), [], 'ot2')).toBe(false);
    expect(followWaits(nodes(), pending, 'ot2')).toBe(false);
    expect(followWaits(nodes({ closingSince: 1000, nextOnClose: undefined }), pending, 'ot2')).toBe(
      false,
    );
  });
});

describe('the next tab of a window that opens again', () => {
  /** A window working through its tabs (w: wt saved, wt2 saved), and another (o: ot open). */
  function nodes(fields: Partial<WindowNode> = {}) {
    const tree = Tree.empty();
    tree.insert(
      { id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0, nextOnClose: 'order', ...fields },
      ROOT_ID,
    );
    tree.insert(tab('wt'), 'w');
    tree.insert(tab('wt2'), 'w');
    tree.insert({ id: 'o', type: 'window', chromeWindowId: 2, createdAt: 0 }, ROOT_ID);
    tree.insert(tab('ot2', true), 'o');
    return new Map([...tree.all()].map((node) => [node.id, node]));
  }

  it('the views are told each window with its next tab', () => {
    expect(nextOpenings(new Map([['w', 'wt']]))).toEqual([{ windowId: 'w', tabId: 'wt' }]);
    expect(nextOpenings(new Map())).toEqual([]);
  });

  it('its row shows the mark while the window shows it opens again', () => {
    expect(nextTabShown(nodes({ closingSince: 1000 }), 'wt', pending)).toBe(true);
    expect(nextTabShown(nodes({ chromeWindowId: null }), 'wt', pending)).toBe(true);
    // Not the next one, or no window opening again.
    expect(nextTabShown(nodes({ chromeWindowId: null }), 'wt2', pending)).toBe(false);
    expect(nextTabShown(nodes({ chromeWindowId: null }), 'wt', [])).toBe(false);
  });

  it('not before the browser closed the window, nor once the tab is open', () => {
    expect(nextTabShown(nodes(), 'wt', pending)).toBe(false);
    const open = nodes({ chromeWindowId: null });
    open.set('wt', { ...open.get('wt')!, chromeTabId: 7 } as TabNode);
    expect(nextTabShown(open, 'wt', pending)).toBe(false);
  });

  it('not when the tab is gone or now in another window', () => {
    const moved = nodes({ chromeWindowId: null });
    moved.set('wt', { ...moved.get('wt')!, parentId: 'o' } as TabNode);
    expect(nextTabShown(moved, 'wt', pending)).toBe(false);
    const gone = nodes({ chromeWindowId: null });
    gone.delete('wt');
    expect(nextTabShown(gone, 'wt', pending)).toBe(false);
  });

  it('is brought into view once, when the background first says so', () => {
    // Before the browser closed the window too: the window goes in a moment.
    expect(nextTabToShow(nodes(), [], pending)).toBe('wt');
    expect(nextTabToShow(nodes({ chromeWindowId: null }), [], pending)).toBe('wt');
    // Said before: the list stays where the user is.
    expect(nextTabToShow(nodes(), pending, pending)).toBeUndefined();
    expect(nextTabToShow(nodes(), pending, [])).toBeUndefined();
    // Another window opening again as well: its next tab.
    const other = { windowId: 'o', tabId: 'ot3' };
    const withOther = nodes();
    const ot3 = { ...tab('ot3'), parentId: 'o', children: [] };
    withOther.set('ot3', ot3);
    withOther.set('o', { ...withOther.get('o')!, children: ['ot2', 'ot3'] } as WindowNode);
    expect(nextTabToShow(withOther, pending, [...pending, other])).toBe('ot3');
  });

  it('not when the tab is open already, gone or in another window', () => {
    const open = nodes();
    open.set('wt', { ...open.get('wt')!, chromeTabId: 7 } as TabNode);
    expect(nextTabToShow(open, [], pending)).toBeUndefined();
    const gone = nodes();
    gone.delete('wt');
    expect(nextTabToShow(gone, [], pending)).toBeUndefined();
    const moved = nodes();
    moved.set('wt', { ...moved.get('wt')!, parentId: 'o' } as TabNode);
    expect(nextTabToShow(moved, [], pending)).toBeUndefined();
  });
});
