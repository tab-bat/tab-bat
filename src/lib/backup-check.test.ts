import { describe, expect, it } from 'vitest';
import { normalizeNodes } from './backup-check';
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
