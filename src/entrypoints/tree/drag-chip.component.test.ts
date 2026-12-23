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

  /** The chip last set as the drag image. */
  function chipOf(data: DataTransfer): HTMLElement {
    return vi.mocked(data.setDragImage).mock.calls.at(-1)![0] as HTMLElement;
  }
  const dataTransfer = () => ({ setDragImage: vi.fn() }) as unknown as DataTransfer;
  /** An <img> as the row shows it: loaded (with its size) or not. */
  function rowImage(width: number, complete = true): HTMLImageElement {
    const image = document.createElement('img');
    image.setAttribute('loading', 'lazy');
    Object.defineProperty(image, 'complete', { value: complete });
    Object.defineProperty(image, 'naturalWidth', { value: width });
    return image;
  }

  it('is in the page while the browser takes its picture, and goes right after', () => {
    vi.useFakeTimers();
    let seen: { inPage: boolean; text: string } | undefined;
    const data = {
      setDragImage: vi.fn((element: Element) => {
        seen = { inPage: element.isConnected, text: element.textContent ?? '' };
      }),
    } as unknown as DataTransfer;
    setDragChip(data, 'Bee', null);
    expect(seen).toEqual({ inPage: true, text: 'Bee' });
    expect(document.querySelector('[data-drag-chip]')).not.toBeNull();
    vi.advanceTimersByTime(0);
    expect(document.querySelector('[data-drag-chip]')).toBeNull();
  });

  it("draws a tab's shown icon at once, from the row's own picture", () => {
    const drawImage = vi.fn();
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    try {
      const image = rowImage(32);
      const data = dataTransfer();
      setDragChip(data, 'Bee', image);
      const icon = chipOf(data).querySelector('.drag-chip-icon');
      // Already drawn when the browser takes the picture: nothing left to load or decode.
      expect(icon).toBeInstanceOf(HTMLCanvasElement);
      expect(drawImage).toHaveBeenCalledWith(image, 0, 0, expect.any(Number), expect.any(Number));
      // The row's own icon stays where it was.
      expect(image.isConnected).toBe(false);
    } finally {
      getContext.mockRestore();
    }
  });

  it('shows the grey square of the row for an icon that is not there', () => {
    for (const icon of [rowImage(0), rowImage(32, false), placeholder()]) {
      const data = dataTransfer();
      setDragChip(data, 'Bee', icon);
      const shown = chipOf(data).querySelector('.drag-chip-icon');
      expect(shown?.tagName).toBe('SPAN');
      expect(shown?.classList.contains('drag-chip-placeholder')).toBe(true);
    }
    function placeholder() {
      const square = document.createElement('span');
      square.className = 'favicon placeholder';
      return square;
    }
  });

  it('copies the drawn icon of a window or a note', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('data-icon', 'window');
    const data = dataTransfer();
    setDragChip(data, 'Research', svg);
    const shown = chipOf(data).querySelector('.drag-chip-icon');
    expect(shown?.getAttribute('data-icon')).toBe('window');
    expect(shown).not.toBe(svg);
  });

  it('without an icon, only the words', () => {
    const data = dataTransfer();
    setDragChip(data, '2 tabs', null);
    const chip = chipOf(data);
    expect(chip.children).toHaveLength(1);
    expect(chip.textContent).toBe('2 tabs');
    expect(chip.getAttribute('aria-hidden')).toBe('true');
  });
});
