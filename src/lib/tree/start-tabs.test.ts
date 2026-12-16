import { describe, expect, it } from 'vitest';
import { archiveSurplus, isKeptIn } from './archive';
import { cleanupCandidates } from './cleanup';
import { isStartTab, opensOneByOne, opensWithWindow } from './start-tabs';
import { TestTree } from './test-tree';
import type { TabNode, WindowNode } from './types';

const window = (fields: Partial<WindowNode> = {}) =>
  new TestTree().window('w', { ...fields }) as WindowNode;
const plain = { pinned: false };
const marked = { pinned: false, startTab: true };

describe('the start tabs of a window', () => {
  it('a pinned tab is one in any window', () => {
    for (const w of [undefined, window(), window({ locked: true })]) {
      expect(isStartTab({ pinned: true }, w)).toBe(true);
    }
  });

  it('a marked tab is one where tabs open one by one or tab by tab, and only there', () => {
    for (const w of [window({ locked: true }), window({ nextOnClose: 'random' })]) {
      expect(opensOneByOne(w)).toBe(true);
      expect(opensWithWindow(marked, w)).toBe(true);
      expect(isStartTab(marked, w)).toBe(true);
      expect(isStartTab(plain, w)).toBe(false);
    }
    for (const w of [undefined, window(), window({ locked: false })]) {
      expect(opensOneByOne(w)).toBe(false);
      expect(isStartTab(marked, w)).toBe(false);
    }
  });
});

describe('a marked tab is kept', () => {
  const tab = new TestTree();
  tab.window('w', {});
  tab.tab('t', 'w', { startTab: true });
  const node = tab.nodes.get('t')!;

  it('where the mark counts, not in any other window', () => {
    expect(isKeptIn(node, window({ locked: true }))).toBe(true);
    expect(isKeptIn(node, window({ nextOnClose: 'order' }))).toBe(true);
    expect(isKeptIn(node, window())).toBe(false);
    expect(isKeptIn(node, undefined)).toBe(false);
    expect(isKeptIn({ ...node, startTab: undefined } as TabNode, window({ locked: true }))).toBe(
      false,
    );
  });

  it('the clean-up does not suggest it, and the archive does not delete its window', () => {
    const tree = new TestTree();
    for (const [id, mode] of [
      ['w', { nextOnClose: 'order' }],
      ['v', {}],
    ] as const) {
      tree.window(id, mode);
      tree.tab(`${id}-marked`, id, { startTab: true, lastAccessed: 1 });
      tree.tab(`${id}-old`, id, { lastAccessed: 1 });
    }
    const { old } = cleanupCandidates(tree.nodes, 1e12, 30);
    expect(old.map((w) => w.tabs.map((t) => t.id))).toEqual([['w-old'], ['v-marked', 'v-old']]);
    for (const id of ['w', 'v']) (tree.nodes.get(id) as WindowNode).archivedAt = 1;
    expect(
      archiveSurplus(
        tree.nodes.values(),
        (id) => tree.nodes.get(id),
        () => 0,
      ),
    ).toEqual(['v']);
  });
});
