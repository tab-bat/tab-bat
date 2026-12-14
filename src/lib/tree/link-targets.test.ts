import { describe, expect, it } from 'vitest';
import {
  isAtTarget,
  marksForFront,
  linkContainer,
  linkLanding,
  linkMenu,
  linkTarget,
  menuLink,
  menuPage,
  MENU_LEVEL_MAX,
  offersTarget,
  parseLinkRecent,
  parseMenuId,
  rememberTarget,
  targetLabel,
  targetMoves,
  targetSections,
  usedTargetsOf,
  type LinkTarget,
  type MenuEntry,
  type MenuOptions,
} from './link-targets';
import { MAX_NODE_ID_LENGTH, MAX_TEXT_LENGTH } from '../limits';
import { listId } from './test-tree';
import { ROOT_ID, type NodeId, type TreeNode, type WindowNode } from './types';

const HIDDEN = listId('hidden');

function tab(id: string, parentId: string, container?: string): TreeNode {
  return {
    id,
    type: 'tab',
    parentId,
    children: [],
    chromeTabId: null,
    url: `https://${id}.example/`,
    title: id,
    pinned: false,
    active: false,
    ...(container ? { container } : {}),
  };
}

function window(id: string, children: string[], fields: Partial<WindowNode> = {}): TreeNode {
  return {
    id,
    type: 'window',
    parentId: ROOT_ID,
    children,
    chromeWindowId: null,
    createdAt: 0,
    ...fields,
  } as WindowNode;
}

/**
 * Open "Office" (o) with the group "Work" (og, open) and a saved group (sg); saved "Later" (l),
 * favourite; locked "Queue" (q); archived "Old" (a); "Secret" (p) in a private list; and a
 * favourite group (fg) in the saved window "Trips" (t).
 */
function sample(): Map<NodeId, TreeNode> {
  const nodes: TreeNode[] = [
    { id: ROOT_ID, type: 'root', parentId: null, children: ['o', 'l', 'q', 'a', 'p', 't'] },
    window('o', ['o1', 'og', 'sg'], { chromeWindowId: 1, name: 'Office' }),
    tab('o1', 'o'),
    {
      id: 'og',
      type: 'group',
      parentId: 'o',
      children: ['og1'],
      chromeGroupId: 7,
      title: 'Work',
      color: 'blue',
    },
    tab('og1', 'og'),
    { id: 'sg', type: 'group', parentId: 'o', children: [], chromeGroupId: null, color: 'red' },
    window('l', ['l1'], { name: 'Later', favoriteAt: 1 }),
    tab('l1', 'l'),
    window('q', [], { name: 'Queue', locked: true, chromeWindowId: 2 }),
    window('a', [], { name: 'Old', archivedAt: 1 }),
    window('p', [], { name: 'Secret', listId: HIDDEN, chromeWindowId: 3 }),
    window('t', ['fg'], { name: 'Trips' }),
    {
      id: 'fg',
      type: 'group',
      parentId: 't',
      children: [],
      chromeGroupId: null,
      title: 'Rome',
      color: 'green',
      favoriteAt: 2,
    },
  ];
  return new Map(nodes.map((node) => [node.id, node]));
}

const texts = {
  root: 'Add link to',
  openWindows: 'Open windows',
  wholeWindow: '(whole window)',
  find: 'Find …',
  unnamedGroup: 'Group',
  tabCount: (count: number) => `(${count})`,
};

const options = (more: Partial<MenuOptions> = {}): MenuOptions => ({
  keptPrivate: (list) => list === HIDDEN || list === 'private',
  used: [],
  recentCount: 3,
  fromPrivate: false,
  texts,
  ampersands: false,
  ...more,
});

/** The menu as lines: titles, indented by level, separators as "--". */
function lines(entry: MenuEntry, depth = 0): string[] {
  const pad = '  '.repeat(depth);
  if (entry.kind === 'separator') return [`${pad}--`];
  if (entry.kind === 'target') return [`${pad}${entry.title}`];
  return [`${pad}${entry.title} ›`, ...entry.children.flatMap((child) => lines(child, depth + 1))];
}

describe('linkTarget', () => {
  it('takes windows and groups that are neither archived nor closing', () => {
    const nodes = sample();
    expect(linkTarget(nodes, 'o')?.id).toBe('o');
    expect(linkTarget(nodes, 'og')?.id).toBe('og');
    expect(linkTarget(nodes, 'a')).toBeUndefined();
    expect(linkTarget(nodes, 'o1')).toBeUndefined();
    expect(linkTarget(nodes, 'gone')).toBeUndefined();
    nodes.set('o', { ...(nodes.get('o') as WindowNode), closingSince: 5 });
    expect(linkTarget(nodes, 'o')).toBeUndefined();
    expect(linkTarget(nodes, 'og')).toBeUndefined();
  });

  it('names a group with its window', () => {
    const nodes = sample();
    expect(targetLabel(nodes, linkTarget(nodes, 'og')!, 'Group')).toBe('Work · Office');
    expect(targetLabel(nodes, linkTarget(nodes, 'sg')!, 'Group')).toBe('Group · Office');
  });
});

describe('linkLanding', () => {
  it('opens in an open window and its open groups, saves everywhere else', () => {
    const nodes = sample();
    const landing = (id: string) => linkLanding(nodes, linkTarget(nodes, id)!);
    expect(landing('o')).toBe('open');
    expect(landing('og')).toBe('open');
    expect(landing('sg')).toBe('saved');
    expect(landing('l')).toBe('saved');
    // "Open tabs one by one only", and a window worked through tab by tab.
    expect(landing('q')).toBe('saved');
    nodes.set('o', { ...(nodes.get('o') as WindowNode), nextOnClose: 'order' });
    expect(landing('o')).toBe('saved');
  });
});

describe('linkContainer', () => {
  it('takes the container most tabs are in, a tie going to the later tab', () => {
    const nodes = new Map<NodeId, TreeNode>([
      [ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: ['w'] }],
      ['w', window('w', ['x', 'y', 'z'])],
      ['x', tab('x', 'w', 'work')],
      ['y', tab('y', 'w', 'home')],
      ['z', tab('z', 'w')],
    ]);
    const target = linkTarget(nodes, 'w')!;
    expect(linkContainer(nodes, target)).toBeUndefined();
    nodes.set('z', tab('z', 'w', 'home'));
    expect(linkContainer(nodes, target)).toBe('home');
    nodes.set('z', tab('z', 'w', 'work'));
    expect(linkContainer(nodes, target)).toBe('work');
  });
});

describe('menuLink', () => {
  it('takes links to web pages and files, with a title of one line', () => {
    expect(menuLink('https://a.example/', '  Two\n lines ')).toEqual({
      url: 'https://a.example/',
      title: 'Two lines',
    });
    expect(menuLink('https://a.example/', undefined)?.title).toBe('https://a.example/');
    expect(menuLink('https://a.example/', 'x'.repeat(5000))?.title).toHaveLength(1000);
    expect(menuLink('javascript:alert(1)', 'x')).toBeUndefined();
    expect(menuLink(42, 'x')).toBeUndefined();
    expect(menuLink(`https://a.example/${'x'.repeat(MAX_TEXT_LENGTH)}`, 'x')).toBeUndefined();
  });
});

describe('menuPage', () => {
  it("takes the tab's address and title, else the click's address with itself as title", () => {
    const url = 'https://a.example/';
    expect(menuPage({ url, title: ' A\n page ' }, 'https://b.example/')).toEqual({
      url,
      title: 'A page',
    });
    expect(menuPage({ url }, undefined)).toEqual({ url, title: url });
    expect(menuPage({ url: '' }, url)).toEqual({ url, title: url });
    expect(menuPage(undefined, url)).toEqual({ url, title: url });
    expect(menuPage({ title: 'Kept?' }, url)).toEqual({ url, title: url });
  });

  it('takes only web pages and files', () => {
    expect(menuPage({ url: 'file:///home/a.pdf', title: 'a.pdf' }, undefined)?.url).toBe(
      'file:///home/a.pdf',
    );
    expect(menuPage({ url: 'about:blank', title: 'x' }, 'https://a.example/')).toBeUndefined();
    expect(menuPage({ url: 'chrome-extension://id/tree.html' }, undefined)).toBeUndefined();
    expect(menuPage({ url: 42 }, 42)).toBeUndefined();
    expect(menuPage(undefined, undefined)).toBeUndefined();
  });
});

describe('targets used last', () => {
  it('keeps each once, newest first, ten at most', () => {
    let used: string[] = [];
    for (let i = 0; i < 12; i++) used = rememberTarget(used, `n${i}`);
    expect(used).toHaveLength(10);
    expect(rememberTarget(used, 'n5').slice(0, 2)).toEqual(['n5', 'n11']);
  });

  it('takes from storage only what fits', () => {
    expect(usedTargetsOf('x')).toEqual([]);
    expect(usedTargetsOf(['a', 'a', 3, '', 'b', 'x'.repeat(MAX_NODE_ID_LENGTH + 1)])).toEqual([
      'a',
      'b',
    ]);
    expect(usedTargetsOf(Array.from({ length: 20 }, (_, i) => `n${i}`))).toHaveLength(10);
  });

  it('reads how many to show', () => {
    expect(parseLinkRecent(4.7)).toBe(4);
    expect(parseLinkRecent(-1)).toBe(0);
    expect(parseLinkRecent(99)).toBe(10);
    expect(parseLinkRecent('3')).toBeUndefined();
    expect(parseLinkRecent(Number.NaN)).toBeUndefined();
  });
});

describe('parseMenuId', () => {
  it('reads targets and the search, nothing else', () => {
    expect(parseMenuId('tb-link:find')).toEqual({ menu: 'link', find: true });
    expect(parseMenuId('tb-link:fav:t:abc')).toEqual({ menu: 'link', targetId: 'abc' });
    expect(parseMenuId('tb-link:fav:in:t:abc')).toEqual({ menu: 'link', targetId: 'abc' });
    expect(parseMenuId('tb-link:open:w:abc')).toBeUndefined();
    expect(parseMenuId('tb-link:sep:1')).toBeUndefined();
    expect(parseMenuId('tb-link')).toBeUndefined();
    expect(parseMenuId('new-tab-below')).toBeUndefined();
    expect(parseMenuId(7)).toBeUndefined();
  });

  it('tells the menu on pages by its own ids', () => {
    expect(parseMenuId('tb-page:find')).toEqual({ menu: 'page', find: true });
    expect(parseMenuId('tb-page:recent:t:abc')).toEqual({ menu: 'page', targetId: 'abc' });
    expect(parseMenuId('tb-page:locked:in:t:abc')).toEqual({ menu: 'page', targetId: 'abc' });
    expect(parseMenuId('tb-page:open:w:abc')).toBeUndefined();
    expect(parseMenuId('tb-pages:find')).toBeUndefined();
    expect(parseMenuId('tb-other:find')).toBeUndefined();
  });

  it('tells the menu that moves a tab by its own ids', () => {
    expect(parseMenuId('tb-move:find')).toEqual({ menu: 'move', find: true });
    expect(parseMenuId('tb-move:open:in:t:abc')).toEqual({ menu: 'move', targetId: 'abc' });
    expect(parseMenuId('tb-move:open:w:abc')).toBeUndefined();
    expect(parseMenuId('tb-moves:find')).toBeUndefined();
  });
});

describe('linkMenu', () => {
  it('lists used last, favourites, one-by-one windows, open windows and the search', () => {
    const menu = linkMenu(sample(), options({ used: ['og', 'gone', 'p', 'l'] }));
    expect(lines(menu)).toEqual([
      'Add link to ›',
      '  ↻ Work · Office (1)',
      '  ↻ Later (1)',
      '  --',
      '  ★ Later (1)',
      '  ★ Rome · Trips (0)',
      '  --',
      '  Queue (0)',
      '  --',
      '  Open windows ›',
      '    Office (2) ›',
      '      (whole window)',
      '      Work (1)',
      '      Group (0)',
      '    Queue (0)',
      '  --',
      '  Find …',
    ]);
  });

  it('leaves out empty sections, and private lists and archived windows everywhere', () => {
    const nodes = new Map<NodeId, TreeNode>([
      [ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: ['p', 'a'] }],
      ['p', window('p', [], { name: 'Secret', listId: HIDDEN, favoriteAt: 1, chromeWindowId: 3 })],
      ['a', window('a', [], { name: 'Old', archivedAt: 1, favoriteAt: 1 })],
    ]);
    expect(lines(linkMenu(nodes, options({ used: ['p', 'a'] })))).toEqual([
      'Add link to ›',
      '  Find …',
    ]);
  });

  it('shows as many targets used last as asked, none with 0', () => {
    const used = ['o', 'l', 'q'];
    const recent = (count: number) =>
      lines(linkMenu(sample(), options({ used, recentCount: count }))).filter((line) =>
        line.includes('↻'),
      );
    expect(recent(0)).toEqual([]);
    expect(recent(2)).toEqual(['  ↻ Office (2)', '  ↻ Later (1)']);
  });

  it('marks every target from a private page and doubles "&" for Firefox', () => {
    const nodes = sample();
    nodes.set('l', { ...(nodes.get('l') as WindowNode), name: 'Tom & Jerry' });
    const menu = lines(linkMenu(nodes, options({ fromPrivate: true, ampersands: true })));
    expect(menu).toContain('  ⚠ ★ Tom && Jerry (1)');
    expect(menu).toContain('      ⚠ (whole window)');
    expect(menu.filter((line) => line.includes('★')).every((line) => line.includes('⚠'))).toBe(
      true,
    );
    expect(menu).toContain('  Find …');
  });

  it('keeps every level to the most entries, the search always last', () => {
    const ids = Array.from({ length: 40 }, (_, i) => `w${i}`);
    const nodes = new Map<NodeId, TreeNode>([
      [ROOT_ID, { id: ROOT_ID, type: 'root', parentId: null, children: ids }],
      ...ids.map((id): [NodeId, TreeNode] => [
        id,
        window(id, [], { name: id, favoriteAt: 1, chromeWindowId: 1 }),
      ]),
    ]);
    const menu = linkMenu(nodes, options({ used: ids, recentCount: 10 }));
    if (menu.kind !== 'submenu') throw new Error('no submenu');
    const targets = menu.children.filter((entry) => entry.kind !== 'separator');
    expect(targets).toHaveLength(MENU_LEVEL_MAX);
    expect(targets.at(-1)?.id).toBe('tb-link:find');
    const open = menu.children.find((entry) => entry.id === 'tb-link:open');
    expect(open?.kind === 'submenu' && open.children).toHaveLength(MENU_LEVEL_MAX);
  });

  it('shortens long names, the count staying whole after them', () => {
    const nodes = sample();
    nodes.set('l', { ...(nodes.get('l') as WindowNode), name: 'x'.repeat(200) });
    const long = lines(linkMenu(nodes, options())).find((line) => line.includes('xxx'))!;
    expect(long.trim()).toHaveLength('★ '.length + 60);
    expect(long.endsWith('… (1)')).toBe(true);
    // A name that fits with its count is left whole.
    nodes.set('l', { ...(nodes.get('l') as WindowNode), name: 'y'.repeat(56) });
    const fits = lines(linkMenu(nodes, options())).find((line) => line.includes('yyy'))!;
    expect(fits.trim()).toBe(`★ ${'y'.repeat(56)} (1)`);
    nodes.set('l', { ...(nodes.get('l') as WindowNode), name: 'y'.repeat(57) });
    const cut = lines(linkMenu(nodes, options())).find((line) => line.includes('yyy'))!;
    expect(cut.trim()).toBe(`★ ${'y'.repeat(55)}… (1)`);
  });

  it('counts the tabs as the tree does: open and saved, below tabs, notes and in groups', () => {
    const nodes = sample();
    const open = { ...(tab('o2', 'o1') as TreeNode), chromeTabId: 5 } as TreeNode;
    nodes.set('o2', open);
    nodes.set('o1', { ...nodes.get('o1')!, children: ['o2'] } as TreeNode);
    nodes.set('n', { id: 'n', type: 'note', parentId: 'o', children: ['n1'], text: 'A note' });
    nodes.set('n1', tab('n1', 'n'));
    nodes.set('o', { ...nodes.get('o')!, children: ['o1', 'n', 'og', 'sg'] } as TreeNode);
    const menu = lines(linkMenu(nodes, options()));
    expect(menu).toContain('    Office (4) ›');
    expect(menu).toContain('      Work (1)');
  });

  it('gives every entry an id of its own, and each target id reads back as its target', () => {
    // Favourite open window with a favourite group; a locked favourite with a group; targets
    // used last that are favourites too, a group among them.
    const nodes = sample();
    nodes.set('o', { ...nodes.get('o')!, favoriteAt: 3 } as TreeNode);
    nodes.set('og', { ...nodes.get('og')!, favoriteAt: 4 } as TreeNode);
    nodes.set('q', { ...nodes.get('q')!, favoriteAt: 5, children: ['qg'] } as TreeNode);
    nodes.set('qg', {
      id: 'qg',
      type: 'group',
      parentId: 'q',
      children: [],
      chromeGroupId: 9,
      title: 'Next',
      color: 'grey',
      favoriteAt: 6,
    });
    const ids: string[] = [];
    const targets: string[] = [];
    const walk = (entry: MenuEntry) => {
      ids.push(entry.id);
      if (entry.kind === 'target') targets.push(entry.id);
      if (entry.kind === 'submenu') entry.children.forEach(walk);
    };
    walk(linkMenu(nodes, options({ used: ['og', 'o', 'l', 'qg'], recentCount: 10 })));
    expect(ids.length).toBeGreaterThan(20);
    expect(new Set(ids).size).toBe(ids.length);
    // The favourite group in its window's submenu and on its own: both add to it.
    const ofGroup = targets.filter(
      (id) => (parseMenuId(id) as { targetId?: string })?.targetId === 'og',
    );
    expect(ofGroup.length).toBeGreaterThanOrEqual(3);
    for (const id of targets) expect(parseMenuId(id)).toBeDefined();
  });

  it('the menu on pages is the same, under its own ids and title', () => {
    const nodes = sample();
    nodes.set('o', { ...nodes.get('o')!, favoriteAt: 3 } as TreeNode);
    const flat = (entry: MenuEntry): MenuEntry[] =>
      entry.kind === 'submenu' ? [entry, ...entry.children.flatMap(flat)] : [entry];
    const page = flat(
      linkMenu(nodes, {
        ...options({ used: ['o'] }),
        menu: 'page',
        texts: { ...options().texts, root: 'Add this page to' },
      }),
    );
    const link = flat(linkMenu(nodes, options({ used: ['o'] })));
    expect(page.map((entry) => entry.id.replace(/^tb-page/, 'tb-link'))).toEqual(
      link.map((entry) => entry.id),
    );
    expect(page.every((entry) => entry.id.startsWith('tb-page'))).toBe(true);
    expect(page[0]).toMatchObject({ id: 'tb-page', title: 'Add this page to' });
    for (const entry of page.filter((e) => e.kind === 'target')) {
      expect(parseMenuId(entry.id)).toMatchObject({ menu: 'page' });
    }
  });

  it('formats large counts in each language', async () => {
    const { setLocale, t } = await import('../i18n');
    expect(t.linkMenu.tabCount(1234)).toBe('(1,234)');
    setLocale('de');
    try {
      expect(t.linkMenu.tabCount(1234)).toBe('(1.234)');
      expect(t.linkMenu.tabCount(4)).toBe('(4)');
    } finally {
      setLocale('en');
    }
  });
});

describe('marksForFront', () => {
  const keptPrivate = (list: string) => list === HIDDEN || list === 'private';
  it('marks for a private window and an open window of a list kept private', () => {
    const nodes = sample();
    expect(marksForFront(nodes, { windowId: 99, incognito: true }, keptPrivate)).toBe(true);
    expect(marksForFront(nodes, { windowId: 3, incognito: false }, keptPrivate)).toBe(true);
  });

  it('marks nothing for a normal window, one not known, or none in front', () => {
    const nodes = sample();
    expect(marksForFront(nodes, { windowId: 1, incognito: false }, keptPrivate)).toBe(false);
    expect(marksForFront(nodes, { windowId: 42, incognito: false }, keptPrivate)).toBe(false);
    expect(marksForFront(nodes, undefined, keptPrivate)).toBe(false);
    expect(marksForFront(new Map(), { windowId: 1, incognito: false }, keptPrivate)).toBe(false);
  });
});

describe('the menu that moves a tab', () => {
  it('is the same as the menu on links, under its own ids and title', () => {
    const nodes = sample();
    const flat = (entry: MenuEntry): MenuEntry[] =>
      entry.kind === 'submenu' ? [entry, ...entry.children.flatMap(flat)] : [entry];
    const move = flat(
      linkMenu(nodes, {
        ...options({ used: ['l'] }),
        menu: 'move',
        texts: { ...options().texts, root: 'Move this tab to' },
      }),
    );
    const link = flat(linkMenu(nodes, options({ used: ['l'] })));
    expect(move.map((entry) => entry.id.replace(/^tb-move/, 'tb-link'))).toEqual(
      link.map((entry) => entry.id),
    );
    expect(move[0]).toMatchObject({ id: 'tb-move', title: 'Move this tab to' });
    for (const entry of move.filter((e) => e.kind === 'target')) {
      expect(parseMenuId(entry.id)).toMatchObject({ menu: 'move' });
    }
  });
});

describe('targetSections', () => {
  const names = (items: { target: LinkTarget; groups: { id: NodeId }[] }[]) =>
    items.map(({ target, groups }) => [target.id, ...groups.map((group) => group.id)].join('+'));

  it('a locked window that is a favorite is offered once, among the favorites', () => {
    const nodes = sample();
    nodes.set('q', { ...nodes.get('q')!, favoriteAt: 5 } as TreeNode);
    const all = targetSections(nodes, { offered: () => true, used: [], recentCount: 0 });
    expect(names(all.favorites)).toEqual(['l', 'q', 'fg']);
    expect(names(all.locked)).toEqual([]);
  });

  it('the sections of the menus, with only what is offered, a group only in an offered window', () => {
    const nodes = sample();
    const all = targetSections(nodes, {
      offered: () => true,
      used: ['og', 'a', 'zz'],
      recentCount: 3,
    });
    expect(names(all.recent)).toEqual(['og']);
    expect(names(all.favorites)).toEqual(['l', 'fg']);
    expect(names(all.locked)).toEqual(['q']);
    expect(names(all.open)).toEqual(['o+og+sg', 'q', 'p']);

    const notOffice = targetSections(nodes, {
      offered: (target) => target.id !== 'o',
      used: ['og'],
      recentCount: 3,
    });
    // The group of a window not offered is not offered either.
    expect(names(notOffice.recent)).toEqual([]);
    expect(names(notOffice.open)).toEqual(['q', 'p']);

    const noGroups = targetSections(nodes, {
      offered: (target) => target.type === 'window',
      used: [],
      recentCount: 3,
    });
    expect(names(noGroups.favorites)).toEqual(['l']);
    expect(names(noGroups.open)).toEqual(['o', 'q', 'p']);
  });
});

describe('moving entries to a target', () => {
  /**
   * Open "A" (a) with tabs a1 (a1x below it), a2 and the group ag (ag1); open "B" (b) with b1
   * and the group bg; a note n in A; archived "Old" (old).
   */
  function moving(): Map<NodeId, TreeNode> {
    const nodes: TreeNode[] = [
      { id: ROOT_ID, type: 'root', parentId: null, children: ['a', 'b', 'old'] },
      window('a', ['a1', 'a2', 'ag', 'n'], { chromeWindowId: 1, name: 'A' }),
      { ...tab('a1', 'a'), children: ['a1x'] } as TreeNode,
      tab('a1x', 'a1'),
      tab('a2', 'a'),
      { id: 'ag', type: 'group', parentId: 'a', children: ['ag1'], chromeGroupId: 3, color: 'red' },
      tab('ag1', 'ag'),
      { id: 'n', type: 'note', parentId: 'a', children: [], text: 'note' } as TreeNode,
      window('b', ['b1', 'bg'], { chromeWindowId: 2, name: 'B' }),
      tab('b1', 'b'),
      { id: 'bg', type: 'group', parentId: 'b', children: [], chromeGroupId: 4, color: 'blue' },
      window('old', [], { name: 'Old', archivedAt: 1 }),
    ];
    return new Map(nodes.map((node) => [node.id, node]));
  }

  it('takes the outermost tabs and groups, in their order; what is below comes along', () => {
    const nodes = moving();
    expect(targetMoves(nodes, ['a2', 'a1', 'a1x'], 'b')).toEqual(['a2', 'a1']);
    expect(targetMoves(nodes, ['ag', 'ag1'], 'b')).toEqual(['ag']);
    expect(targetMoves(nodes, ['a1', 'gone'], 'bg')).toEqual(['a1']);
  });

  it('takes nothing with a window, a note, or what cannot go there whole', () => {
    const nodes = moving();
    expect(targetMoves(nodes, ['a1', 'a'], 'b')).toEqual([]);
    expect(targetMoves(nodes, ['n'], 'b')).toEqual([]);
    expect(targetMoves(nodes, ['a1', 'ag'], 'bg')).toEqual([]);
    expect(targetMoves(nodes, [], 'b')).toEqual([]);
    expect(targetMoves(nodes, ['a1'], 'a1x')).toEqual([]);
  });

  it('offers every target but the window they are all in and its groups', () => {
    const nodes = moving();
    const target = (id: NodeId) => linkTarget(nodes, id)!;
    expect(offersTarget(nodes, ['a1'], target('b'))).toBe(true);
    expect(offersTarget(nodes, ['a1'], target('bg'))).toBe(true);
    expect(offersTarget(nodes, ['a1'], target('a'))).toBe(false);
    expect(offersTarget(nodes, ['a1'], target('ag'))).toBe(false);
    // From two windows: each of them takes the other's.
    expect(offersTarget(nodes, ['a1', 'b1'], target('a'))).toBe(true);
    // A group goes into windows, not into groups.
    expect(offersTarget(nodes, ['ag'], target('b'))).toBe(true);
    expect(offersTarget(nodes, ['ag'], target('bg'))).toBe(false);
    expect(offersTarget(nodes, ['n'], target('b'))).toBe(false);
  });

  it('tells whether an entry is at a target', () => {
    const nodes = moving();
    expect(isAtTarget(nodes, 'a1x', 'a')).toBe(true);
    expect(isAtTarget(nodes, 'ag1', 'ag')).toBe(true);
    expect(isAtTarget(nodes, 'a1', 'b')).toBe(false);
    expect(isAtTarget(nodes, 'a', 'a')).toBe(false);
  });
});
