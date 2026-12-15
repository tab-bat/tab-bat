import { describe, expect, it } from 'vitest';
import { t } from '@/lib/i18n';
import { TestTree } from '@/lib/tree/test-tree';
import { CHIP_NAME_MAX, chipText } from './drag-chip';

function sample() {
  const tree = new TestTree();
  tree.window('w1', { name: 'Research' });
  tree.tab('a', 'w1', { title: 'A'.repeat(60) });
  tree.tab('b', 'w1', { title: 'Bee' });
  tree.window('w2');
  tree.note('n', 'w2', { text: '' });
  return tree.nodes;
}

describe('the words on the compact drag image', () => {
  const nodes = sample();
  it('names one entry, shortened, or by its kind', () => {
    expect(chipText(nodes, ['b'], 'domains')).toBe('Bee');
    expect(chipText(nodes, ['w1'], 'domains')).toBe('Research');
    const long = chipText(nodes, ['a'], 'domains');
    expect([...long]).toHaveLength(CHIP_NAME_MAX);
    expect(long.endsWith('…')).toBe(true);
    expect(chipText(nodes, ['n'], 'domains')).toBe(t.treeItem.kindNote);
  });
  it('counts several with the words used elsewhere for tabs and windows', () => {
    expect(chipText(nodes, ['a', 'b'], 'domains')).toBe(t.common.tabs(2));
    expect(chipText(nodes, ['w1', 'w2'], 'domains')).toBe(t.common.windows(2));
    expect(chipText(nodes, ['w1', 'a', 'n'], 'domains')).toBe(t.tree.dragEntries(3));
    expect(chipText(nodes, [], 'domains')).toBe('');
  });
});
