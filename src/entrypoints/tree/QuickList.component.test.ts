/**
 * The quick list's keys while its search is typed with an input method: Enter, Escape and
 * the arrows belong to the word being composed, not to the list. Its marks of one-by-one and
 * tab-by-tab windows, and what a click on such a window opens.
 */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setLocale, t } from '@/lib/i18n';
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

  it('Enter held down from opening the list chooses nothing', async () => {
    const { sent, field } = shown();
    await fireEvent.keyDown(field, { key: 'Enter', repeat: true });
    expect(sent).toEqual([]);
    await fireEvent.keyDown(field, { key: 'Enter' });
    expect(sent).not.toEqual([]);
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

describe('keys on a button of the quick list', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => vi.restoreAllMocks());

  /** Presses a key on a button; whether the browser may still do what the key does there. */
  const press = (button: HTMLElement, key: string) => {
    button.focus();
    return fireEvent.keyDown(button, { key });
  };

  it('Enter presses the sort button, a sort entry or the close button, and chooses nothing', async () => {
    const { sent, field } = shown();
    const sort = screen.getByRole('button', { name: t.quickList.sortTitle });
    expect(await press(sort, 'Enter')).toBe(true);
    await fireEvent.click(sort);
    expect(await press(screen.getAllByRole('menuitemradio')[0]!, 'Enter')).toBe(true);
    expect(await press(screen.getByRole('button', { name: t.common.close }), 'Enter')).toBe(true);
    expect(sent).toEqual([]);
    // In the field it still chooses.
    expect(await press(field, 'Enter')).toBe(false);
    expect(sent).not.toEqual([]);
  });

  it('as the picker of a target, Enter on the close button picks nothing', async () => {
    const tree = new TestTree();
    tree.window('w1', { chromeWindowId: 1, name: 'Work' });
    tree.tab('a', 'w1', { chromeTabId: 10 });
    const { client } = connectedView(tree.nodes);
    const onPick = vi.fn();
    render(QuickList, { client, onClose: vi.fn(), onReveal: vi.fn(), onPick });
    await press(screen.getByRole('button', { name: t.common.close }), 'Enter');
    expect(onPick).not.toHaveBeenCalled();
    await press(screen.getByRole('combobox'), 'Enter');
    expect(onPick).toHaveBeenCalledOnce();
  });

  it('the arrow keys on a button leave the mark; Escape there still closes', async () => {
    const { onClose, field } = shown();
    const marked = field.getAttribute('aria-activedescendant');
    const sort = screen.getByRole('button', { name: t.quickList.sortTitle });
    expect(await press(sort, 'ArrowDown')).toBe(true);
    expect(field.getAttribute('aria-activedescendant')).toBe(marked);
    await press(sort, 'Escape');
    expect(onClose).toHaveBeenCalled();
  });

  it('after a click on the star of an entry, the keys go on in the list', async () => {
    const { sent, field } = shown();
    const marked = field.getAttribute('aria-activedescendant');
    const star = screen.getAllByRole('button', { name: t.quickList.markFavorite })[0]!;
    await press(star, 'ArrowDown');
    expect(field.getAttribute('aria-activedescendant')).not.toBe(marked);
    expect(await press(star, 'Enter')).toBe(false);
    expect(sent).not.toEqual([]);
  });
});

describe('the quick list closing after a choice', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('gone before its wait is over, it does not close again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const tree = new TestTree();
    tree.window('w1', { chromeWindowId: 1, name: 'Work' });
    tree.tab('a', 'w1', { chromeTabId: 10 });
    const { client } = connectedView(tree.nodes);
    client.stop();
    const onClose = vi.fn();
    const { unmount } = render(QuickList, { client, onClose, onReveal: vi.fn() });
    await fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    vi.advanceTimersByTime(0);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(onClose).not.toHaveBeenCalled();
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

describe('the quick list marks one-by-one and tab-by-tab windows', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => {
    setLocale('en');
    vi.restoreAllMocks();
  });

  /** Closed named windows: one by one and tab by tab, one by one with a pinned tab or none. */
  function marked() {
    const tree = new TestTree();
    tree.window('next', { name: 'Reading', locked: true, nextOnClose: 'order' });
    tree.tab('n1', 'next');
    tree.window('pinned', { name: 'Start', locked: true });
    tree.tab('p1', 'pinned', { pinned: true });
    tree.tab('p2', 'pinned');
    tree.window('none', { name: 'Archive', locked: true });
    tree.tab('x1', 'none');
    tree.window('random', { name: 'Shuffle', nextOnClose: 'random' });
    tree.tab('r1', 'random');
    tree.window('done', { name: 'Finished', locked: true, nextOnClose: 'order' });
    const { client, sent } = connectedView(tree.nodes);
    render(QuickList, { client, onClose: vi.fn(), onReveal: vi.fn() });
    const entry = (name: string) =>
      screen.getAllByRole('option').find((option) => option.textContent?.includes(name))!;
    return { sent, entry };
  }

  it.each(['en', 'de'] as const)('the marks have names for screen readers (%s)', (language) => {
    setLocale(language);
    const { entry } = marked();
    const marks = (name: string) =>
      within(entry(name))
        .queryAllByRole('img')
        .map((mark) => mark.getAttribute('aria-label'));
    expect(marks('Reading')).toEqual([
      t.treeItem.lockedTitle,
      t.treeItem.nextOnCloseTitle('order'),
    ]);
    expect(marks('Start')).toEqual([t.treeItem.lockedTitle]);
    expect(marks('Shuffle')).toEqual([t.treeItem.nextOnCloseTitle('random')]);
  });

  it.each(['en', 'de'] as const)('a one-by-one window says what a click opens (%s)', (language) => {
    setLocale(language);
    const { entry } = marked();
    const q = t.quickList;
    // Reading has no pinned tab: the tooltip does not claim any.
    const reading = q.opensOneByOne({ opens: 'next' }, false);
    expect(entry('Reading').title).toContain(reading);
    expect(reading).not.toBe(q.opensOneByOne({ opens: 'next', start: 'pinned' }, false));
    expect(entry('Start').title).toContain(
      q.opensOneByOne({ opens: 'start', start: 'pinned' }, false),
    );
    expect(entry('Archive').title).toContain(q.opensOneByOne({ opens: 'nothing' }, false));
    // Tab by tab with no tab left: as a click says, been through, not "pin tabs".
    expect(entry('Finished').title).toContain(q.opensOneByOne({ opens: 'through' }, false));
    expect(entry('Shuffle').title).toContain(q.restore);
  });

  it('a click opens it as opening it anywhere does', async () => {
    const { sent, entry } = marked();
    await fireEvent.click(entry('Reading'));
    expect(sent).toEqual([{ type: 'restore', nodeId: 'next' }]);
  });
});
