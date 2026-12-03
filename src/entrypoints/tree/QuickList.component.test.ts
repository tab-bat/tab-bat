/**
 * The quick list's keys while its search is typed with an input method: Enter, Escape and
 * the arrows belong to the word being composed, not to the list.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { quickSortSetting } from '@/lib/settings';
import { TestTree } from '@/lib/tree/test-tree';
import { connectedView } from '@/test/view';
import QuickList from './QuickList.svelte';

function shown() {
  const tree = new TestTree();
  tree.window('w1', { chromeWindowId: 1, name: 'Work' });
  tree.tab('a', 'w1', { chromeTabId: 10 });
  tree.window('w2', { chromeWindowId: 2, name: 'Home' });
  tree.tab('b', 'w2', { chromeTabId: 20 });
  const { client, sent } = connectedView(tree.nodes);
  const onClose = vi.fn();
  render(QuickList, { client, onClose, onReveal: vi.fn() });
  const field = screen.getByRole<HTMLInputElement>('combobox');
  return { sent, onClose, field };
}

describe('the quick list while an input method composes the search', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it('Enter, Escape and the arrows are the input method’s: nothing is chosen or closed', async () => {
    const { sent, onClose, field } = shown();
    const marked = field.getAttribute('aria-activedescendant');
    expect(marked).toBeTruthy();
    await fireEvent.keyDown(field, { key: 'ArrowDown', isComposing: true });
    expect(field.getAttribute('aria-activedescendant')).toBe(marked);
    await fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    await fireEvent.keyDown(field, { key: 'Enter', keyCode: 229 });
    await fireEvent.keyDown(field, { key: 'Escape', isComposing: true });
    expect(sent).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('the same keys without a composition move the mark and close', async () => {
    const { onClose, field } = shown();
    const marked = field.getAttribute('aria-activedescendant');
    await fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field.getAttribute('aria-activedescendant')).not.toBe(marked);
    await fireEvent.keyDown(field, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('the quick list and its sort setting', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  it('stops following the setting when it closes: no listener is left per opening', () => {
    const unwatch = vi.fn();
    const watch = vi.spyOn(quickSortSetting, 'watch').mockReturnValue(unwatch);
    const tree = new TestTree();
    tree.window('w1', { chromeWindowId: 1 });
    const { client } = connectedView(tree.nodes);
    const { unmount } = render(QuickList, { client, onClose: vi.fn(), onReveal: vi.fn() });
    expect(watch).toHaveBeenCalledTimes(1);
    expect(unwatch).not.toHaveBeenCalled();
    unmount();
    expect(unwatch).toHaveBeenCalledTimes(1);
  });
});
