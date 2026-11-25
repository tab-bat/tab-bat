import { describe, expect, it } from 'vitest';
import { normalizeNodes } from './backup-check';
import { MAX_BACKUP_NODES } from './limits';
import { ROOT_ID, type TreeNode } from './tree/types';

const ids = () => {
  let n = 0;
  return () => `new${++n}`;
};
const node = (fields: Record<string, unknown>) => ({ children: [], ...fields });

/** Every node can be reached from the root, each once. */
function sound(nodes: TreeNode[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const visit = (id: string) => {
    expect(seen.has(id)).toBe(false);
    seen.add(id);
    for (const child of byId.get(id)!.children) {
      expect(byId.get(child)!.parentId).toBe(id);
      visit(child);
    }
  };
  visit(ROOT_ID);
  expect(seen.size).toBe(nodes.length);
}

describe('a backup made sound before it is used', () => {
  it('nothing usable: damaged', () => {
    expect(() => normalizeNodes([])).toThrow();
    expect(() => normalizeNodes('x')).toThrow();
    expect(() => normalizeNodes([{ nope: 1 }])).toThrow();
  });

  it('a cycle and a child named twice: each node once, nothing lost', () => {
    const { nodes, fixed } = normalizeNodes(
      [
        node({ id: ROOT_ID, type: 'root', children: ['w'] }),
        node({ id: 'w', type: 'window', createdAt: 0, children: ['a', 'b', 'a'] }),
        node({ id: 'a', type: 'tab', url: 'https://a', title: 'A', children: ['b'] }),
        node({ id: 'b', type: 'tab', url: 'https://b', title: 'B', children: ['a'] }),
      ],
      'Wiedergefunden',
      ids(),
    );
    expect(fixed).toBeGreaterThan(0);
    expect(nodes.map((n) => n.id).sort()).toEqual(['a', 'b', ROOT_ID, 'w'].sort());
    sound(nodes);
  });

  it('wrong types are left out, the node stays; links to a browser go', () => {
    const { nodes } = normalizeNodes([
      node({ id: ROOT_ID, type: 'root', children: ['w'] }),
      node({
        id: 'w',
        type: 'window',
        name: { a: 1 },
        chromeWindowId: 4,
        createdAt: 0,
        children: ['t'],
      }),
      node({
        id: 't',
        type: 'tab',
        url: 'https://t',
        title: 'T',
        note: 5,
        pinned: 'yes',
        chromeTabId: 9,
      }),
    ]);
    const window = nodes.find((n) => n.id === 'w')!;
    const tab = nodes.find((n) => n.id === 't')!;
    expect(window).toMatchObject({ type: 'window', chromeWindowId: null });
    expect('name' in window).toBe(false);
    expect(tab).toMatchObject({ url: 'https://t', pinned: false, chromeTabId: null });
    expect('note' in tab).toBe(false);
  });

  it('what hangs nowhere arrives in a window "found again"; tabs never on the top level', () => {
    const { nodes } = normalizeNodes(
      [
        node({ id: ROOT_ID, type: 'root', children: ['loose'] }),
        node({ id: 'loose', type: 'tab', url: 'https://l', title: 'L' }),
        node({ id: 'orphan', type: 'tab', url: 'https://o', title: 'O' }),
        node({ id: 'w2', type: 'window', createdAt: 0 }),
      ],
      'Wiedergefunden',
      ids(),
    );
    const rescue = nodes.find((n) => n.type === 'window' && n.name === 'Wiedergefunden')!;
    expect(rescue.children.sort()).toEqual(['loose', 'orphan']);
    expect(nodes.find((n) => n.id === ROOT_ID)!.children).toContain('w2');
    sound(nodes);
  });

  it('without a root, every window keeps its tabs, groups and nesting', () => {
    const { nodes } = normalizeNodes(
      [
        node({ id: 'w1', type: 'window', createdAt: 0, children: ['g'] }),
        node({ id: 'g', type: 'group', color: 'red', children: ['a'] }),
        node({ id: 'a', type: 'tab', url: 'https://a', title: 'A', children: ['a1'] }),
        node({ id: 'a1', type: 'tab', url: 'https://a1', title: 'A1' }),
        node({ id: 'w2', type: 'window', createdAt: 0, children: ['b', 'n'] }),
        node({ id: 'b', type: 'tab', url: 'https://b', title: 'B' }),
        node({ id: 'n', type: 'note', text: 'N' }),
      ],
      'Wiedergefunden',
      ids(),
    );
    const byId = new Map(nodes.map((n) => [n.id, n]));
    expect(byId.get(ROOT_ID)!.children).toEqual(['w1', 'w2']);
    expect(byId.get('w1')!.children).toEqual(['g']);
    expect(byId.get('g')!.children).toEqual(['a']);
    expect(byId.get('a')!.children).toEqual(['a1']);
    expect(byId.get('w2')!.children).toEqual(['b', 'n']);
    // Nothing had to go into a window "found again".
    expect(nodes.some((n) => n.type === 'window' && n.name === 'Wiedergefunden')).toBe(false);
    sound(nodes);
  });

  it('a window the root does not list keeps its tabs; a cycle of strays is kept whole', () => {
    const { nodes } = normalizeNodes(
      [
        node({ id: ROOT_ID, type: 'root', children: ['w1'] }),
        node({ id: 'w1', type: 'window', createdAt: 0, children: ['a'] }),
        node({ id: 'a', type: 'tab', url: 'https://a', title: 'A' }),
        // A tab named before its window: still below the window.
        node({ id: 'c', type: 'tab', url: 'https://c', title: 'C' }),
        node({ id: 'w2', type: 'window', createdAt: 0, children: ['c'] }),
        node({ id: 'x', type: 'tab', url: 'https://x', title: 'X', children: ['y'] }),
        node({ id: 'y', type: 'tab', url: 'https://y', title: 'Y', children: ['x'] }),
      ],
      'Wiedergefunden',
      ids(),
    );
    const byId = new Map(nodes.map((n) => [n.id, n]));
    expect(byId.get('w2')).toMatchObject({ parentId: ROOT_ID, children: ['c'] });
    const rescue = nodes.find((n) => n.type === 'window' && n.name === 'Wiedergefunden')!;
    expect(rescue.children).toEqual(['x']);
    expect(byId.get('x')!.children).toEqual(['y']);
    sound(nodes);
  });

  it('remembers which windows were open in the browser that wrote the file', () => {
    const { nodes, wasOpen } = normalizeNodes([
      node({ id: ROOT_ID, type: 'root', children: ['open', 'saved'] }),
      node({ id: 'open', type: 'window', createdAt: 0, chromeWindowId: 7 }),
      node({ id: 'saved', type: 'window', createdAt: 0, chromeWindowId: null }),
    ]);
    expect([...wasOpen]).toEqual(['open']);
    expect(nodes.find((n) => n.id === 'open')).toMatchObject({ chromeWindowId: null });
  });

  it('a kind of a newer version: a tab if it has an address, else a note', () => {
    const { nodes } = normalizeNodes([
      node({ id: ROOT_ID, type: 'root', children: ['w'] }),
      node({ id: 'w', type: 'window', createdAt: 0, children: ['x', 'y'] }),
      node({ id: 'x', type: 'waitingtab', url: 'https://x', title: 'X' }),
      node({ id: 'y', type: 'folder', name: 'Ordner' }),
    ]);
    expect(nodes.find((n) => n.id === 'x')).toMatchObject({ type: 'tab', url: 'https://x' });
    expect(nodes.find((n) => n.id === 'y')).toMatchObject({ type: 'note', text: 'Ordner' });
  });
});

describe('limits of a backup', () => {
  it('an id twice: the first node counts, the second is left out and counted as fixed', () => {
    const { nodes, fixed } = normalizeNodes([
      node({ id: ROOT_ID, type: 'root', children: ['w'] }),
      node({ id: 'w', type: 'window', createdAt: 0, children: ['a'] }),
      node({ id: 'a', type: 'tab', url: 'https://first', title: 'First' }),
      node({ id: 'a', type: 'tab', url: 'https://second', title: 'Second' }),
    ]);
    expect(fixed).toBeGreaterThan(0);
    expect(nodes.filter((n) => n.id === 'a')).toMatchObject([{ title: 'First' }]);
    sound(nodes);
  });

  it('more nodes than the limit: damaged, before anything is looked at', () => {
    const ids = Array.from({ length: MAX_BACKUP_NODES }, (_, i) => `w${i}`);
    const windows = ids.map((id) => node({ id, type: 'window', createdAt: 0 }));
    const root = node({ id: ROOT_ID, type: 'root', children: ids });
    expect(() => normalizeNodes([root, ...windows])).toThrow();
  });
});
