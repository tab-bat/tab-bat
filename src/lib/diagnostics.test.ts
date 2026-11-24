import { describe, expect, it } from 'vitest';
import {
  cleanOldEntries,
  describeMessage,
  describeNode,
  DiagnosticLog,
  urlHash,
} from './diagnostics';
import type { TreeNode } from './tree/types';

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

  it('equal addresses, equal hashes; the address itself is not in it', () => {
    expect(urlHash(URL)).toBe(urlHash(URL));
    expect(urlHash(URL)).not.toBe(urlHash(`${URL}/2`));
    expect(urlHash(URL)).toMatch(/^[0-9a-f]{8}$/);
    expect(urlHash('')).toBe('811c9dc5');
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
      url: urlHash(URL),
    });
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
        tabs: 77,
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
      // A count is no id, also when the number happens to be the same.
      tabs: 77,
      nested: { targetId: '(private)', group: 5 },
      mode: 'order',
    });
  });
});
