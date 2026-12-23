import { describe, expect, it } from 'vitest';
import {
  cleanOldEntries,
  describeMessage,
  describeNode,
  describeStartWindows,
  describeTree,
  DiagnosticLog,
  errorForLog,
  errorKind,
} from './diagnostics';
import { SyncError } from './sync/format';
import { DavError } from './sync/webdav';
import type { BrowserTab } from './tree/sync';
import type { TreeNode, ListId } from './tree/types';
import { listId } from './tree/test-tree';

/** Markers that must never reach the log: titles, addresses, notes, names. */
const SECRET = 'GEHEIM-MARKE';
const URL = `https://example.com/${SECRET}`;

const messages: Record<string, unknown>[] = [
  { type: 'rename', nodeId: 'n1', name: SECRET },
  { type: 'insert', node: { id: 'n2', type: 'note', text: SECRET }, parentId: 'p', index: 2 },
  { type: 'paste', items: [{ title: SECRET, url: URL, note: SECRET, children: [] }], rowId: 'r' },
  {
    type: 'private-copy',
    tabs: [{ url: URL, title: SECRET }],
    asWindow: true,
    targetId: 't',
    position: 'after',
  },
  { type: 'private-adopt', windows: [{ id: 3, tabs: [{ url: URL, title: SECRET }] }] },
  { type: 'private-update', nodeId: 'n3', window: { id: 4, tabs: [{ url: URL, title: SECRET }] } },
  { type: 'import', data: { nodes: [{ title: SECRET, url: URL }] }, target: 'keep' },
  { type: 'lists-create', name: SECRET },
  { type: 'something-new', text: SECRET, url: URL, nodeId: 'n4' },
  // An id field that holds something long is no id.
  { type: 'move', nodeId: `${SECRET}`.repeat(10), targetId: 'x', position: 'inside' },
];

describe('the diagnostic log keeps no text', () => {
  it('of an error only its kind, the HTTP status or the reason', () => {
    expect(errorForLog(new DavError(404, `PUT /My ${SECRET} folder/x.json: 404 ${SECRET}`))).toBe(
      'Error 404',
    );
    expect(errorForLog(new SyncError('wrong-key'))).toBe('Error wrong-key');
    expect(errorForLog(new TypeError(`Failed to open https://${SECRET}.example`))).toBe(
      'TypeError',
    );
    expect(errorForLog(new DOMException(SECRET, 'TimeoutError'))).toBe('TimeoutError');
    const odd = new Error(SECRET);
    odd.name = `${SECRET} name`;
    Object.assign(odd, { status: SECRET, reason: `${SECRET} reason` });
    expect(errorForLog(odd)).toBe('Error');
    expect(errorForLog(SECRET)).toBe('error');
    expect(errorForLog(undefined)).toBe('error');
  });

  it('the kind of an error alone: its name if that is a plain word', () => {
    expect(errorKind(new TypeError(SECRET))).toBe('TypeError');
    expect(errorKind(new SyncError('wrong-key'))).toBe('Error');
    const odd = new Error(SECRET);
    odd.name = `${SECRET} name`;
    expect(errorKind(odd)).toBe('Error');
    expect(errorKind(SECRET)).toBe('error');
  });

  it('no title, address, note or name of any message', () => {
    for (const message of messages) {
      expect(JSON.stringify(describeMessage(message))).not.toContain(SECRET);
    }
  });

  it('nor inside a batch', () => {
    const batch = { type: 'batch', label: SECRET, messages };
    expect(JSON.stringify(describeMessage(batch))).not.toContain(SECRET);
  });

  it('ids, positions and switches stay; lists of entries as a count', () => {
    expect(
      describeMessage({
        type: 'move',
        nodeId: 'a',
        targetId: 'b',
        position: 'after',
        alone: true,
      }),
    ).toEqual({ type: 'move', nodeId: 'a', targetId: 'b', position: 'after', alone: true });
    expect(describeMessage(messages[2]!)).toEqual({ type: 'paste', itemsCount: 1, rowId: 'r' });
  });

  it('entries of older versions are cleaned when loading', () => {
    const old = [
      { t: 1, kind: 'view', data: { type: 'paste', items: [{ title: SECRET, url: URL }] } },
      { t: 2, kind: 'tab-created', data: { tab: 5 } },
    ];
    const cleaned = cleanOldEntries(old);
    expect(JSON.stringify(cleaned)).not.toContain(SECRET);
    expect(cleaned[1]).toEqual(old[1]);
  });

  it('of entries saved before: ids as keys go, tab groups of a private window are replaced', () => {
    const old = [
      { t: 1, kind: 'start', data: { newSession: true, links: { 'node-1': 5 } } },
      { t: 2, kind: 'adopted', data: { nodes: ['a'], links: [{ node: 'a', window: 5 }] } },
      {
        t: 3,
        kind: 'apply-groups',
        data: { window: '(private)', join: [{ group: 7, tabs: ['(private)'] }] },
      },
      { t: 4, kind: 'apply-groups', data: { window: 3, join: [{ group: 8, tabs: [30] }] } },
    ];
    expect(cleanOldEntries(old)).toEqual([
      { t: 1, kind: 'start', data: { newSession: true } },
      old[1],
      {
        t: 3,
        kind: 'apply-groups',
        data: { window: '(private)', join: [{ group: '(private)', tabs: ['(private)'] }] },
      },
      old[3],
    ]);
  });
});

describe('the diagnostic log itself', () => {
  it('keeps the newest entries only, with their time', () => {
    let now = 0;
    const log = new DiagnosticLog(3, () => ++now);
    log.add('a');
    log.add('b', { x: 1 });
    log.add('c');
    log.add('d');
    expect(log.all()).toEqual([
      { t: 2, kind: 'b', data: { x: 1 } },
      { t: 3, kind: 'c' },
      { t: 4, kind: 'd' },
    ]);
    // A copy: changing it changes nothing in the log.
    log.all().length = 0;
    expect(log.all()).toHaveLength(3);
  });

  it('entries saved earlier come before new ones, within the limit', () => {
    const log = new DiagnosticLog(3, () => 9);
    log.add('new');
    log.load([
      { t: 1, kind: 'old1' },
      { t: 2, kind: 'old2' },
      { t: 3, kind: 'old3' },
    ]);
    expect(log.all().map((e) => e.kind)).toEqual(['old2', 'old3', 'new']);
  });

  it('nodes are described without titles, addresses, names or notes', () => {
    const nodes: TreeNode[] = [
      {
        id: 'w',
        type: 'window',
        parentId: 'root',
        children: ['t'],
        chromeWindowId: 3,
        createdAt: 0,
        name: SECRET,
        favoriteAt: 1,
        locked: true,
      },
      {
        id: 't',
        type: 'tab',
        parentId: 'w',
        children: [],
        chromeTabId: 4,
        url: URL,
        title: SECRET,
        note: SECRET,
        favIconUrl: URL,
        pinned: false,
        active: false,
      },
      { id: 'n', type: 'note', parentId: 'w', children: [], text: SECRET },
      { id: 's', type: 'separator', parentId: 'root', children: [], text: SECRET, color: 'red' },
      {
        id: 'g',
        type: 'group',
        parentId: 'w',
        children: [],
        chromeGroupId: 5,
        title: SECRET,
        color: 'blue',
      },
    ];
    for (const node of nodes) {
      expect(JSON.stringify(describeNode(node))).not.toContain(SECRET);
    }
    expect(describeNode(nodes[0]!)).toMatchObject({
      id: 'w',
      chromeWindowId: 3,
      named: true,
      favorite: true,
      locked: true,
      children: ['t'],
    });
    expect(describeNode(nodes[1]!)).toEqual({
      id: 't',
      type: 'tab',
      parent: 'w',
      chromeTabId: 4,
    });
  });

  it('a pinned tab, a window opened at start and one worked through tab by tab say so', () => {
    const windowNode: TreeNode = {
      id: 'w',
      type: 'window',
      parentId: 'root',
      children: [],
      chromeWindowId: 3,
      createdAt: 0,
      name: SECRET,
      openAtStart: true,
      nextOnClose: 'random',
    };
    const tabNode: TreeNode = {
      id: 't',
      type: 'tab',
      parentId: 'w',
      children: [],
      chromeTabId: 4,
      url: URL,
      title: SECRET,
      pinned: true,
      active: false,
    };
    expect(describeNode(windowNode)).toMatchObject({ openAtStart: true, nextOnClose: 'random' });
    expect(describeNode(tabNode)).toEqual({
      id: 't',
      type: 'tab',
      parent: 'w',
      chromeTabId: 4,
      pinned: true,
    });
    expect(JSON.stringify([describeNode(windowNode), describeNode(tabNode)])).not.toContain(SECRET);
  });
});

describe('the browser windows of the start entry', () => {
  const tab = (id: number, windowId: number, pinned = false): BrowserTab => ({
    id,
    windowId,
    url: URL,
    title: SECRET,
    favIconUrl: URL,
    pinned,
    active: false,
  });

  it('give each window its type, its tabs and which of them are pinned, no text', () => {
    const described = describeStartWindows([
      { id: 1, tabs: [tab(10, 1, true), tab(11, 1)] },
      { id: 2, tabs: [tab(20, 2)], popup: true },
    ]);
    expect(described).toEqual([
      { window: 1, type: 'normal', tabs: [10, 11], pinnedTabs: [10] },
      { window: 2, type: 'popup', tabs: [20] },
    ]);
    expect(JSON.stringify(described)).not.toContain(SECRET);
    expect(JSON.stringify(described)).not.toContain('example');
  });

  it('leave private windows out whole, pinned tabs and all', () => {
    const described = describeStartWindows([
      { id: 1, tabs: [tab(10, 1)] },
      { id: 7, tabs: [tab(70, 7, true)], incognito: true, popup: true },
    ]);
    expect(described).toEqual([{ window: 1, type: 'normal', tabs: [10] }]);
    expect(JSON.stringify(described)).not.toMatch(/\b7\d?\b/);
  });
});

describe('the tree part of the diagnostics file', () => {
  const tab = (id: string, parentId: string, url: string): TreeNode => ({
    id,
    type: 'tab',
    parentId,
    children: [],
    chromeTabId: null,
    url,
    title: SECRET,
    pinned: false,
    active: false,
  });
  const win = (id: string, children: string[], listId?: ListId): TreeNode => ({
    id,
    type: 'window',
    parentId: 'root',
    children,
    chromeWindowId: null,
    createdAt: 0,
    ...(listId ? { listId } : {}),
  });
  const root: TreeNode = {
    id: 'root',
    type: 'root',
    parentId: null,
    children: ['w1', 'sealed'],
  } as TreeNode;
  const nodes: TreeNode[] = [
    root,
    win('w1', ['a', 'b', 'c']),
    tab('a', 'w1', URL),
    tab('b', 'w1', `${URL}/other`),
    tab('c', 'w1', URL),
    win('sealed', ['s1'], listId('secret-list')),
    tab('s1', 'sealed', `https://sealed.example/${SECRET}`),
  ];
  const isSealed = (node: TreeNode) => node.id === 'sealed' || node.id === 's1';

  it('says which tabs show the same page with a number not derived from the address', () => {
    const tree = describeTree(nodes, () => false);
    const page = (id: string) => tree.find((d) => d.id === id)?.page;
    expect([page('a'), page('b'), page('c'), page('s1')]).toEqual([1, 2, 1, 3]);
    // The same numbers for other addresses in the same places: nothing about the address.
    const other = describeTree(
      nodes.map((node) =>
        node.type === 'tab' ? { ...node, url: node.url.replace(SECRET, 'x') } : node,
      ),
      () => false,
    );
    expect(other).toEqual(tree);
    expect(JSON.stringify(tree)).not.toContain(SECRET);
    expect(JSON.stringify(tree)).not.toContain('example');
  });

  it('leaves the nodes of a private list out, and replaces their ids where others name them', () => {
    const tree = describeTree(nodes, isSealed);
    expect(tree.map((d) => d.id)).toEqual(['root', 'w1', 'a', 'b', 'c']);
    expect(tree[0]!.children).toEqual(['w1', '(private)']);
    expect(JSON.stringify(tree)).not.toContain('sealed');
    expect(JSON.stringify(tree)).not.toContain('s1');
  });

  it('a pinned tab or a window opened at start in a private list adds nothing', () => {
    const marked = nodes.map((node) =>
      node.id === 's1' && node.type === 'tab'
        ? { ...node, pinned: true }
        : node.id === 'sealed' && node.type === 'window'
          ? { ...node, openAtStart: true, nextOnClose: 'order' as const }
          : node,
    );
    expect(describeTree(marked, isSealed)).toEqual(describeTree(nodes, isSealed));
  });
});

describe('nothing private in the log, not even as an id', () => {
  it('takes out ids of private nodes, windows and tabs, keeps counts and the rest', async () => {
    const { scrubPrivate } = await import('./diagnostics');
    const secret = new Set<string | number>(['private-node', 77, 78]);
    const out = scrubPrivate(
      {
        nodeId: 'private-node',
        nodeIds: ['mine', 'private-node'],
        windowId: 77,
        tab: 78,
        tabs: [1, 78],
        windows: [{ window: 77, tabs: [78] }],
        openerTab: 78,
        tabCount: 77,
        nested: { targetId: 'private-node', group: 5 },
        mode: 'order',
      },
      (value) => secret.has(value),
    );
    expect(out).toEqual({
      nodeId: '(private)',
      nodeIds: ['mine', '(private)'],
      windowId: '(private)',
      tab: '(private)',
      tabs: [1, '(private)'],
      windows: [{ window: '(private)', tabs: ['(private)'] }],
      openerTab: '(private)',
      // A count is no id, also when the number happens to be the same.
      tabCount: 77,
      nested: { targetId: '(private)', group: 5 },
      mode: 'order',
    });
  });

  it('asks the tree: held nodes, private windows, and windows and tabs of held nodes', async () => {
    const { privateIdTest } = await import('./diagnostics');
    const nodes: TreeNode[] = [
      { id: 'pw', type: 'window', parentId: 'root', children: [], chromeWindowId: 7 },
      { id: 'pt', type: 'tab', parentId: 'pw', children: [], chromeTabId: 70 },
      { id: 'nw', type: 'window', parentId: 'root', children: [], chromeWindowId: 8 },
      { id: 'nt', type: 'tab', parentId: 'nw', children: [], chromeTabId: 80 },
    ] as unknown as TreeNode[];
    const tree = { get: (id: string) => nodes.find((n) => n.id === id), all: () => nodes.values() };
    const isPrivate = privateIdTest(
      () => tree,
      (id) => id.startsWith('p'),
      (windowId) => windowId === 9,
    );
    expect(['pw', 'pt', 7, 70, 9].map(isPrivate)).toEqual([true, true, true, true, true]);
    expect(['nw', 'nt', 'gone', 8, 80, 99].map(isPrivate)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    // Before the tree is there: only what is known to be a private window.
    const early = privateIdTest(
      () => undefined,
      () => true,
      (windowId) => windowId === 9,
    );
    expect([9, 7, 'pw'].map(early)).toEqual([true, false, false]);
  });

  it('the browser group of a held node, also where a public tab or window has its number', async () => {
    const { privateIdTest } = await import('./diagnostics');
    // The browser counts windows, tabs and groups each on its own: 5 is all three here.
    const nodes: TreeNode[] = [
      { id: 'nw', type: 'window', parentId: 'root', children: [], chromeWindowId: 5 },
      { id: 'nt', type: 'tab', parentId: 'nw', children: [], chromeTabId: 5 },
      { id: 'ng', type: 'group', parentId: 'nw', children: [], chromeGroupId: 6 },
      { id: 'pw', type: 'window', parentId: 'root', children: [], chromeWindowId: 7 },
      { id: 'pg', type: 'group', parentId: 'pw', children: [], chromeGroupId: 5 },
    ] as unknown as TreeNode[];
    const tree = { get: (id: string) => nodes.find((n) => n.id === id), all: () => nodes.values() };
    const isPrivate = privateIdTest(
      () => tree,
      (id) => id.startsWith('p'),
      () => false,
    );
    expect([5, 7, 'pg'].map(isPrivate)).toEqual([true, true, true]);
    expect([6, 'ng'].map(isPrivate)).toEqual([false, false]);
  });

  it('entries of a private list keep their random ids, those of private windows do not', async () => {
    // The privacy texts say so: change them together with this.
    const { privateIdTest } = await import('./diagnostics');
    const { PrivateFilter } = await import('./tree/private-list');
    const { Tree } = await import('./tree/tree');
    const { PRIVATE_LIST, ROOT_ID } = await import('./tree/types');
    const tree = Tree.empty();
    const tab = (id: string, chromeTabId: number) => ({
      id,
      type: 'tab' as const,
      chromeTabId,
      url: `https://${id}`,
      title: id,
      pinned: false,
      active: false,
    });
    tree.insert(
      { id: 'vw', type: 'window', chromeWindowId: 1, createdAt: 0, listId: listId('vault') },
      ROOT_ID,
    );
    tree.insert(tab('vt', 10), 'vw');
    tree.insert(
      { id: 'pw', type: 'window', chromeWindowId: 2, createdAt: 0, listId: PRIVATE_LIST },
      ROOT_ID,
    );
    tree.insert(tab('pt', 20), 'pw');
    const filter = new PrivateFilter();
    const isPrivate = privateIdTest(
      () => tree,
      (id) => filter.isHeld(tree, id),
      () => false,
    );
    expect(['vw', 'vt', 1, 10].map(isPrivate)).toEqual([false, false, false, false]);
    expect(['pw', 'pt', 2, 20].map(isPrivate)).toEqual([true, true, true, true]);
  });

  it('a group id the view chose is not logged: it cannot be told private yet', () => {
    expect(describeMessage({ type: 'group-tabs', nodeIds: ['a'], groupId: 'new' })).toEqual({
      type: 'group-tabs',
      nodeIds: ['a'],
    });
  });
});
