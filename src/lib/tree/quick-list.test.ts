import { describe, expect, it } from 'vitest';
import { targetSections } from './link-targets';
import {
  quickList,
  quickOrder,
  quickSection,
  revealTarget,
  targetQuickSections,
  type QuickSort,
} from './quick-list';
import { TestTree } from './test-tree';
import { ROOT_ID, type NodeId, type TreeNode } from './types';

function tab(id: string, parentId: string, title: string, active = false): TreeNode {
  return {
    id,
    type: 'tab',
    parentId,
    children: [],
    chromeTabId: null,
    url: `https://example.com/${id}`,
    title,
    pinned: false,
    active,
  };
}

/**
 * Open w1 (named), saved w2 (favourite), saved w3, open w4 (favourite, 12 tabs), archived w5,
 * saved w6 (named).
 */
function sample(): Map<NodeId, TreeNode> {
  const many = Array.from({ length: 12 }, (_, i) => tab(`m${i}`, 'w4', `Site ${i}`));
  const nodes: TreeNode[] = [
    {
      id: ROOT_ID,
      type: 'root',
      parentId: null,
      children: ['s', 'w6', 'w1', 'w2', 'w3', 'w4', 'w5'],
    },
    {
      id: 'w6',
      type: 'window',
      parentId: ROOT_ID,
      children: ['g'],
      chromeWindowId: null,
      name: 'Vacation',
      createdAt: 0,
    },
    { id: 's', type: 'separator', parentId: ROOT_ID, children: [], text: 'S' },
    {
      id: 'w1',
      type: 'window',
      parentId: ROOT_ID,
      children: ['a', 'b'],
      chromeWindowId: 1,
      name: 'Office',
      createdAt: 0,
    },
    {
      id: 'w2',
      type: 'window',
      parentId: ROOT_ID,
      children: ['c'],
      chromeWindowId: null,
      favoriteAt: 5,
      createdAt: 0,
    },
    {
      id: 'w3',
      type: 'window',
      parentId: ROOT_ID,
      children: ['d'],
      chromeWindowId: null,
      createdAt: 0,
    },
    {
      id: 'w4',
      type: 'window',
      parentId: ROOT_ID,
      children: many.map((n) => n.id),
      chromeWindowId: 4,
      favoriteAt: 7,
      createdAt: 0,
    },
    {
      id: 'w5',
      type: 'window',
      parentId: ROOT_ID,
      children: [],
      chromeWindowId: null,
      favoriteAt: 1,
      archivedAt: 2,
      createdAt: 0,
    },
    tab('a', 'w1', 'Mail'),
    tab('b', 'w1', 'Calendar'),
    tab('c', 'w2', 'Recipes', true),
    tab('d', 'w3', 'Old'),
    tab('g', 'w6', 'Flights'),
    ...many,
  ];
  return new Map(nodes.map((node) => [node.id, node]));
}

/** The fixtures tell windows apart by their active tab, all tabs being on one site. */
const quickListOf = (...[nodes, options]: Parameters<typeof quickList>) =>
  quickList(nodes, { labelMode: 'active-tab', ...options });

describe('quickList', () => {
  it('lists favourites, other open windows and closed named windows in tree order', () => {
    const list = quickListOf(sample(), { currentWindowId: 4 });

    expect(quickSection(list, 'favorites').map((e) => e.id)).toEqual(['w2', 'w4']);
    expect(quickSection(list, 'open').map((e) => e.id)).toEqual(['w1']);
    expect(quickSection(list, 'named').map((e) => e.id)).toEqual(['w6']);
    expect(quickOrder(list).map((e) => e.id)).toEqual(['w2', 'w4', 'w1', 'w6']);
    expect(quickSection(list, 'open')[0]).toMatchObject({
      label: 'Office',
      named: true,
      favorite: false,
    });
    expect(quickSection(list, 'favorites')[1]).toMatchObject({
      favorite: true,
      current: true,
      tabCount: 12,
    });
    expect(quickSection(list, 'favorites')[0]).toMatchObject({
      label: 'Recipes',
      named: false,
      open: false,
    });
  });

  it('lists a closed unnamed window kept in the list with the named ones', () => {
    const nodes = sample();
    nodes.set('w3', { ...nodes.get('w3')!, keepInList: true } as TreeNode);
    const list = quickListOf(nodes);
    expect(quickSection(list, 'named').map((e) => e.id)).toEqual(['w6', 'w3']);
    // Still unnamed: its label is its tab's.
    expect(quickSection(list, 'named')[1]).toMatchObject({ label: 'Old', named: false });
  });

  it('lists favourite tabs and sections with the windows, in tree order', () => {
    const nodes = sample();
    const mark = (id: string) => nodes.set(id, { ...nodes.get(id)!, favoriteAt: 9 } as TreeNode);
    mark('s');
    mark('a');
    mark('c');
    const list = quickListOf(nodes);

    expect(quickSection(list, 'favorites').map((e) => `${e.kind}:${e.id}`)).toEqual([
      'section:s',
      'tab:a',
      'window:w2',
      'tab:c',
      'window:w4',
    ]);
    expect(quickSection(list, 'favorites')[0]).toMatchObject({ label: 'S', tabCount: 5 });
    expect(quickListOf(nodes, { query: 'S' }).sections.length).toBeGreaterThan(0);
  });

  it('carries the first tabs to recognise a window by', () => {
    const entry = quickSection(quickListOf(sample()), 'favorites')[1]!;

    expect(entry.iconTabs.map((t) => t.id)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
    expect(entry.titles).toHaveLength(10);
    expect(entry.moreTitles).toBe(2);
  });

  it('finds windows by their label first, then by a tab', () => {
    const nodes = sample();
    expect(quickOrder(quickListOf(nodes, { query: 'calendar' })).map((e) => e.id)).toEqual(['w1']);
    expect(quickSection(quickListOf(nodes, { query: 'calendar' }), 'open')[0]!.matchedTab).toBe(
      'Calendar',
    );

    const list = quickListOf(nodes, { query: 'REC' });
    expect(quickOrder(list).map((e) => e.id)).toEqual(['w2']);
    expect(quickSection(list, 'favorites')[0]!.matchedTab).toBeUndefined();
  });

  it('finds closed named windows by their tabs, too', () => {
    expect(quickOrder(quickListOf(sample(), { query: 'flights' })).map((e) => e.id)).toEqual([
      'w6',
    ]);
  });

  it('shows an open window at its active tab, a closed one as itself', () => {
    const nodes = sample();
    const open = (id: string, active: boolean): TreeNode => ({
      ...(nodes.get(id) as TreeNode & { type: 'tab' }),
      chromeTabId: 1,
      active,
    });
    nodes.set('a', open('a', false));
    nodes.set('b', open('b', true));

    expect(revealTarget(nodes, 'w1')).toBe('b');
    // w4 is open, but none of its tabs is: the window itself.
    expect(revealTarget(nodes, 'w4')).toBe('w4');
    expect(revealTarget(nodes, 'w2')).toBe('w2');
  });

  it('needs every word in the label or in one tab', () => {
    const nodes = sample();
    expect(quickOrder(quickListOf(nodes, { query: 'mail calendar' }))).toEqual([]);
    expect(quickOrder(quickListOf(nodes, { query: 'site 11' })).map((e) => e.id)).toEqual(['w4']);
  });

  describe('sorting', () => {
    const ids = (sort: Partial<QuickSort>, nodes = sample()) =>
      quickOrder(
        quickListOf(nodes, { sort: { by: 'tree', reversed: false, grouped: false, ...sort } }),
      ).map((e) => e.id);

    it('puts everything into one list in tree order without groups', () => {
      expect(
        quickListOf(sample(), {
          sort: { by: 'tree', reversed: false, grouped: false },
        }).sections.map((s) => s.key),
      ).toEqual(['all']);
      expect(ids({})).toEqual(['w6', 'w1', 'w2', 'w4']);
      expect(ids({ reversed: true })).toEqual(['w4', 'w2', 'w1', 'w6']);
    });

    it('sorts by name, favourite date, tab count and last use', () => {
      // Labels: Vacation, Office, Recipes, Site 0.
      expect(ids({ by: 'name' })).toEqual(['w1', 'w2', 'w4', 'w6']);
      expect(ids({ by: 'name', reversed: true })).toEqual(['w6', 'w4', 'w2', 'w1']);
      // Newest favourite first; the others after, in tree order.
      expect(ids({ by: 'favorite' })).toEqual(['w4', 'w2', 'w6', 'w1']);
      expect(ids({ by: 'tabs' })).toEqual(['w4', 'w1', 'w6', 'w2']);
      const nodes = sample();
      nodes.set('w1', { ...(nodes.get('w1') as TreeNode & { type: 'window' }), lastFocusedAt: 50 });
      nodes.set('w6', { ...(nodes.get('w6') as TreeNode & { type: 'window' }), lastFocusedAt: 90 });
      expect(ids({ by: 'used' }, nodes)).toEqual(['w6', 'w1', 'w2', 'w4']);
    });

    it('sorts within the groups', () => {
      const list = quickListOf(sample(), { sort: { by: 'name', reversed: true, grouped: true } });
      expect(quickSection(list, 'favorites').map((e) => e.id)).toEqual(['w4', 'w2']);
    });
  });
});

describe('tab groups in the quick list', () => {
  /** The sample with the group "Docs" (open, around tab b) in w1 and an unnamed one in w3. */
  function withGroups(favorite: boolean): Map<NodeId, TreeNode> {
    const nodes = sample();
    nodes.set('w1', { ...nodes.get('w1')!, children: ['a', 'gr'] });
    nodes.set('gr', {
      id: 'gr',
      type: 'group',
      parentId: 'w1',
      children: ['b'],
      chromeGroupId: 3,
      title: 'Docs',
      color: 'blue',
      ...(favorite ? { favoriteAt: 4 } : {}),
    });
    nodes.set('b', { ...nodes.get('b')!, parentId: 'gr' });
    nodes.set('w3', { ...nodes.get('w3')!, children: ['d', 'gu'] });
    nodes.set('gu', {
      id: 'gu',
      type: 'group',
      parentId: 'w3',
      children: [],
      chromeGroupId: null,
      color: 'red',
    });
    return nodes;
  }

  it('lists a favourite group with the favourites, others not', () => {
    const list = quickListOf(withGroups(true), { unnamedGroup: 'Group' });
    expect(quickSection(list, 'favorites').map((e) => `${e.kind}:${e.id}`)).toEqual([
      'group:gr',
      'window:w2',
      'window:w4',
    ]);
    expect(quickSection(list, 'favorites')[0]).toMatchObject({
      label: 'Docs · Office',
      open: true,
      tabCount: 1,
    });
    expect(quickOrder(quickListOf(withGroups(false))).some((e) => e.kind === 'group')).toBe(false);
  });

  it('as targets: every usable window with its groups, no tabs or sections', () => {
    const nodes = withGroups(false);
    nodes.set('a', { ...nodes.get('a')!, favoriteAt: 1 } as TreeNode);
    nodes.set('s', { ...nodes.get('s')!, favoriteAt: 1 } as TreeNode);
    const list = quickListOf(nodes, { targets: true, unnamedGroup: 'Group' });
    expect(quickOrder(list).map((e) => `${e.kind}:${e.id}`)).toEqual([
      'window:w2',
      'window:w4',
      'window:w1',
      'group:gr',
      'window:w6',
      'window:w3',
      'group:gu',
    ]);
    expect(quickOrder(list).find((e) => e.id === 'gu')?.label).toBe('Group · Old');
    // Found by the group's name.
    const found = quickListOf(nodes, { targets: true, query: 'docs' });
    expect(quickOrder(found).map((e) => e.id)).toEqual(['gr']);
  });

  it('as targets, leaves out the windows asked, with their groups', () => {
    const list = quickListOf(withGroups(false), {
      targets: true,
      leaveOut: new Set(['w1', 'w2']),
    });
    expect(quickOrder(list).map((e) => e.id)).toEqual(['w4', 'w6', 'w3', 'gu']);
  });
});

describe('targetQuickSections', () => {
  /** Trip (favourite) with Baking (a favourite too) and an unnamed group, Queue (one by one). */
  function targets() {
    const tree = new TestTree();
    tree.window('office', { name: 'Office', chromeWindowId: 1 });
    tree.tab('a', 'office', { title: 'A', chromeTabId: 11 });
    tree.window('trip', { name: 'Trip', favoriteAt: 1 });
    tree.group('bake', 'trip', { title: 'Baking', color: 'red', favoriteAt: 2 });
    tree.tab('cake', 'bake', { title: 'Cake' });
    tree.group('rest', 'trip', { title: '' });
    tree.tab('nap', 'rest', { title: 'Nap' });
    tree.window('queue', { name: 'Queue', locked: true });
    return tree.nodes;
  }
  const shown = (used: NodeId[], recentCount = 3) => {
    const nodes = targets();
    const sections = targetSections(nodes, { offered: () => true, used, recentCount });
    return targetQuickSections(nodes, sections, { unnamedGroup: 'Tab group' }).map((s) => ({
      key: s.key,
      entries: s.entries.map((e) => (e.below === undefined ? e.label : `${e.below} > ${e.label}`)),
    }));
  };

  it('keeps the sections and their order, each window’s groups right below it', () => {
    expect(shown(['bake', 'office'])).toEqual([
      { key: 'recent', entries: [expect.stringContaining('Baking'), 'Office'] },
      // The favourite group stands below its favourite window, not once more on its own.
      { key: 'favorites', entries: ['Trip', 'Trip > Baking', 'Trip > Tab group'] },
      { key: 'locked', entries: ['Queue'] },
      { key: 'open', entries: ['Office'] },
    ]);
  });

  it('leaves out empty sections', () => {
    expect(shown([]).map((s) => s.key)).toEqual(['favorites', 'locked', 'open']);
  });

  it('gives every entry a key of its own, a group its color, and the id to go to', () => {
    const nodes = targets();
    const sections = targetSections(nodes, {
      offered: () => true,
      used: ['bake', 'trip', 'office'],
      recentCount: 3,
    });
    const entries = targetQuickSections(nodes, sections).flatMap((s) => s.entries);
    expect(new Set(entries.map((e) => e.key)).size).toBe(entries.length);
    expect(entries.filter((e) => e.id === 'bake').map((e) => e.color)).toEqual(['red', 'red']);
  });
});
