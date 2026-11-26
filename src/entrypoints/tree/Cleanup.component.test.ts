/**
 * The clean-up dialog, rendered with a real `TreeClient`: what it suggests and what Keep
 * sends. Keep deletes nothing; it only stops the suggestion.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { TestTree } from '@/lib/tree/test-tree';
import { connectedView } from '@/test/view';
import Cleanup from './Cleanup.svelte';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 5, 1);
const OLD = NOW - 400 * DAY_MS;

/**
 * Saved windows: one unnamed with two old tabs and a recent one, one named with an old tab,
 * one with a tab without a date, and an open one whose tab is old but open.
 */
function view() {
  const tree = new TestTree();
  tree.window('plain', { chromeWindowId: null });
  tree.tab('old-1', 'plain', { chromeTabId: null, lastAccessed: OLD, title: 'Old one' });
  tree.tab('old-2', 'plain', { chromeTabId: null, lastAccessed: OLD, title: 'Old two' });
  tree.tab('recent', 'plain', { chromeTabId: null, lastAccessed: NOW - DAY_MS });
  tree.window('named', { chromeWindowId: null, name: 'Research' });
  tree.tab('old-named', 'named', { chromeTabId: null, lastAccessed: OLD });
  tree.window('undated', { chromeWindowId: null });
  tree.tab('no-date', 'undated', { chromeTabId: null });
  tree.window('open', { chromeWindowId: 1 });
  tree.tab('old-open', 'open', { chromeTabId: 10, lastAccessed: OLD });
  return connectedView(tree.nodes);
}

async function openDialog() {
  const { client, sent } = view();
  const { component } = render(Cleanup, { client });
  await component.open();
  await screen.findByRole('heading', { name: 'Clean up' });
  return { sent };
}

describe('clean-up: Keep', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps the old tabs of unnamed windows, as suggested; nothing is deleted', async () => {
    const { sent } = await openDialog();
    await fireEvent.click(screen.getByRole('button', { name: 'Keep (2)' }));
    expect(sent).toEqual([{ type: 'keep-tabs', nodeIds: ['old-1', 'old-2'] }]);
    expect(document.querySelector('dialog')!.open).toBe(false);
  });

  it('keeps just what is ticked: a tab taken out stays suggested', async () => {
    const { sent } = await openDialog();
    // The window's tabs show when it is opened (happy-dom does not open it on a click).
    document.querySelector('details')!.open = true;
    await fireEvent.click(screen.getByRole('checkbox', { name: /^Old two/ }));
    await fireEvent.click(screen.getByRole('button', { name: 'Keep (1)' }));
    expect(sent).toEqual([{ type: 'keep-tabs', nodeIds: ['old-1'] }]);
  });

  it('a named window is offered but not ticked; ticked by hand, it is kept too', async () => {
    const { sent } = await openDialog();
    const named = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Research' });
    expect(named.checked).toBe(false);
    await fireEvent.click(named);
    await fireEvent.click(screen.getByRole('button', { name: 'Keep (3)' }));
    expect(sent).toEqual([{ type: 'keep-tabs', nodeIds: ['old-1', 'old-2', 'old-named'] }]);
  });

  it('with nothing ticked, Keep and Delete cannot be pressed', async () => {
    const { sent } = await openDialog();
    await fireEvent.click(screen.getByRole('button', { name: 'Select none' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Keep (0)' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Delete (0)' }).disabled).toBe(
      true,
    );
    expect(sent).toEqual([]);
  });

  it('Cancel sends nothing', async () => {
    const { sent } = await openDialog();
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(sent).toEqual([]);
    expect(document.querySelector('dialog')!.open).toBe(false);
  });
});
