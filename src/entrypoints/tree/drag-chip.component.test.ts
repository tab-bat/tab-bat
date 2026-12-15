import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '@/lib/i18n';
import { TestTree } from '@/lib/tree/test-tree';
import { CHIP_NAME_MAX, chipText, setDragChip } from './drag-chip';

function sample() {
  const tree = new TestTree();
  tree.window('w1', { name: 'Research' });
  tree.tab('a', 'w1', { title: 'A'.repeat(60) });
  tree.tab('b', 'w1', { title: 'Bee' });
  tree.tab('blank', 'w1', { title: '', url: '' });
  tree.group('g', 'w1', { title: '' });
  tree.window('w2');
  tree.note('n', 'w2', { text: '' });
  tree.window('empty');
  tree.separator('s', undefined, { text: '' });
  return tree.nodes;
}

describe('the words on the compact drag image', () => {
  const nodes = sample();
  it('names one entry, shortened', () => {
    expect(chipText(nodes, ['b'], 'domains')).toBe('Bee');
    expect(chipText(nodes, ['w1'], 'domains')).toBe('Research');
    const long = chipText(nodes, ['a'], 'domains');
    expect([...long]).toHaveLength(CHIP_NAME_MAX);
    expect(long.endsWith('…')).toBe(true);
  });
  it('names an entry without a name by its kind', () => {
    expect(chipText(nodes, ['n'], 'domains')).toBe(t.treeItem.kindNote);
    expect(chipText(nodes, ['blank'], 'domains')).toBe(t.treeItem.kindTab);
    expect(chipText(nodes, ['g'], 'domains')).toBe(t.treeItem.kindGroup);
    expect(chipText(nodes, ['s'], 'domains')).toBe(t.treeItem.kindSeparator);
    // An empty window has its automatic label.
    expect(chipText(nodes, ['empty'], 'domains')).not.toBe('');
  });
  it('counts several with the words used elsewhere for tabs and windows', () => {
    expect(chipText(nodes, ['a', 'b'], 'domains')).toBe(t.common.tabs(2));
    expect(chipText(nodes, ['w1', 'w2'], 'domains')).toBe(t.common.windows(2));
    expect(chipText(nodes, ['w1', 'a', 'n'], 'domains')).toBe(t.tree.dragEntries(3));
    expect(chipText(nodes, [], 'domains')).toBe('');
  });
});

describe('the chip as the drag image', () => {
  afterEach(() => vi.useRealTimers());

  it('is in the page while the browser takes its picture, and goes right after', () => {
    vi.useFakeTimers();
    const icon = document.createElement('img');
    icon.setAttribute('loading', 'lazy');
    let seen: { inPage: boolean; text: string; icon: boolean } | undefined;
    const data = {
      setDragImage: vi.fn((element: Element) => {
        seen = {
          inPage: element.isConnected,
          text: element.textContent ?? '',
          icon: element.querySelector('img.drag-chip-icon:not([loading])') !== null,
        };
      }),
    } as unknown as DataTransfer;
    setDragChip(data, 'Bee', icon);
    expect(seen).toEqual({ inPage: true, text: 'Bee', icon: true });
    // The row's own icon stays where it was: the chip has a copy.
    expect(icon.isConnected).toBe(false);
    expect(document.querySelector('[data-drag-chip]')).not.toBeNull();
    vi.advanceTimersByTime(0);
    expect(document.querySelector('[data-drag-chip]')).toBeNull();
  });

  it('without an icon, only the words', () => {
    const data = { setDragImage: vi.fn() } as unknown as DataTransfer;
    setDragChip(data, '2 tabs', null);
    const chip = vi.mocked(data.setDragImage).mock.calls[0]![0] as HTMLElement;
    expect(chip.children).toHaveLength(1);
    expect(chip.textContent).toBe('2 tabs');
    expect(chip.getAttribute('aria-hidden')).toBe('true');
  });
});
