import { describe, expect, it } from 'vitest';
import { expectInBudget, LONG_TEST_MS } from '../test/large';
import { followWaits, nextTab, opensNextShown, tabsInOrder } from './next-tab';
import { Tree } from './tree';
import { ROOT_ID, type WindowNode } from './types';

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

  it('in order: the next saved one after the closed tab, else the one before', () => {
    const tree = setup();
    expect(nextTab(tree.map, 'w', 'order', 't1')).toBe('t2');
    expect(nextTab(tree.map, 'w', 'order', 't3')).toBe('t4');
    expect(nextTab(tree.map, 'w', 'order', 't6')).toBe('t5');
    // The closed tab is still there as a saved one: it does not open itself again.
    expect(nextTab(tree.map, 'w', 'order', 't2', new Set(['t2']))).toBe('t3');
  });

  it('several closed at once: none of them, one after the last', () => {
    const tree = setup();
    expect(nextTab(tree.map, 'w', 'order', 't4', new Set(['t4', 't5']))).toBe('t6');
  });

  it('at random: only saved tabs, and none when all are through', () => {
    const tree = setup();
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++)
      seen.add(nextTab(tree.map, 'w', 'random', undefined, new Set(), () => i / 6)!);
    expect([...seen].sort()).toEqual(['t2', 't3', 't4', 't5', 't6']);
    for (const id of ['t2', 't3', 't4', 't5', 't6']) tree.update(id, { chromeTabId: 9 } as never);
    expect(nextTab(tree.map, 'w', 'random')).toBeUndefined();
    expect(nextTab(tree.map, 'w', 'order', 't1')).toBeUndefined();
  });

  it('is quick with many tabs', { timeout: LONG_TEST_MS }, () => {
    const tree = Tree.empty();
    tree.insert({ id: 'w', type: 'window', chromeWindowId: 1, createdAt: 0 }, ROOT_ID);
    for (let i = 0; i < 5000; i++) tree.insert(tab(`x${i}`), 'w');
    const start = performance.now();
    for (let i = 0; i < 50; i++) nextTab(tree.map, 'w', i % 2 ? 'order' : 'random', `x${i * 90}`);
    expectInBudget('50 times the next tab', 500, performance.now() - start);
  });
});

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
    expect(opensNextShown(window({ closingSince: 1000 }), ['w'])).toBe(true);
    // Decided and kept, not open yet.
    expect(opensNextShown(window({ chromeWindowId: null }), ['w'])).toBe(true);
    expect(opensNextShown(window({ chromeWindowId: null, nextOnClose: 'random' }), ['w'])).toBe(
      true,
    );
  });

  it('not before the browser closed it, nor once it is open again', () => {
    expect(opensNextShown(window(), ['w'])).toBe(false);
  });

  it('not when the background does not open it again', () => {
    expect(opensNextShown(window({ closingSince: 1000 }), [])).toBe(false);
    expect(opensNextShown(window({ closingSince: 1000 }), ['other'])).toBe(false);
  });

  it('not when the window no longer works through its tabs, or is gone', () => {
    expect(opensNextShown(window({ closingSince: 1000, nextOnClose: undefined }), ['w'])).toBe(
      false,
    );
    expect(opensNextShown(undefined, ['w'])).toBe(false);
    const tabNode = { ...tab('w'), parentId: 'x', children: [] };
    expect(opensNextShown(tabNode, ['w'])).toBe(false);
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
    expect(followWaits(nodes({ closingSince: 1000 }), ['w'], 'ot2')).toBe(true);
    expect(followWaits(nodes({ chromeWindowId: null }), ['w'], 'ot2')).toBe(true);
    expect(followWaits(nodes({ chromeWindowId: null }), ['w'], undefined)).toBe(true);
  });

  it('follows the next tab of the window that opens again', () => {
    expect(followWaits(nodes({ chromeWindowId: null }), ['w'], 'wt')).toBe(false);
  });

  it('follows when no window opens again, or it is open already', () => {
    expect(followWaits(nodes({ closingSince: 1000 }), [], 'ot2')).toBe(false);
    expect(followWaits(nodes(), ['w'], 'ot2')).toBe(false);
    expect(followWaits(nodes({ closingSince: 1000, nextOnClose: undefined }), ['w'], 'ot2')).toBe(
      false,
    );
  });
});
