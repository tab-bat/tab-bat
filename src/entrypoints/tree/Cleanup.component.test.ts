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

describe('clean-up: show an entry in the tree', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    // Timers too, running on with the clock: showing an entry waits for its row with timers,
    // which must not outlive the test (they reach for a page that is gone by then).
    vi.useFakeTimers({
      now: NOW,
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      shouldAdvanceTime: true,
    });
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** A collapsed window with old tabs, so that showing a tab has to unfold it; two copies. */
  async function openFolded() {
    const tree = new TestTree();
    tree.window('plain', { chromeWindowId: null, collapsed: true });
    tree.tab('old-1', 'plain', { chromeTabId: null, lastAccessed: OLD, title: 'Old one' });
    tree.tab('old-2', 'plain', { chromeTabId: null, lastAccessed: OLD, title: 'Old two' });
    tree.window('dup', { chromeWindowId: null, name: 'Copies' });
    tree.tab('copy-1', 'dup', { chromeTabId: null, url: 'https://same.example/', title: 'Same' });
    tree.tab('copy-2', 'dup', { chromeTabId: null, url: 'https://same.example/', title: 'Same' });
    const { client, sent } = connectedView(tree.nodes);
    const { component } = render(Cleanup, { client });
    await component.open();
    await screen.findByRole('heading', { name: 'Clean up' });
    return { client, sent, component };
  }

  const showOldOne = () => screen.getByRole('button', { name: 'Show “Old one” in the tree' });
  const oldTwo = () => screen.getByRole<HTMLInputElement>('checkbox', { name: /^Old two/ });

  it('selects the tab and unfolds its window; Back brings the dialog with its choice', async () => {
    const { client, sent } = await openFolded();
    document.querySelector('details')!.open = true;
    // A choice made before: one tab taken out.
    await fireEvent.click(oldTwo());
    sent.length = 0;
    expect(showOldOne().title).toBe('Show in the tree');
    await fireEvent.click(showOldOne());

    expect(document.querySelector('dialog')!.open).toBe(false);
    expect([...client.selection]).toEqual(['old-1']);
    // Only the window is unfolded: the browser's own tab is not brought to the front.
    expect(sent).toEqual([{ type: 'set-collapsed', nodeId: 'plain', collapsed: false }]);

    await fireEvent.click(await screen.findByRole('button', { name: 'Back to clean-up' }));
    expect(document.querySelector('dialog')!.open).toBe(true);
    expect(screen.queryByRole('button', { name: 'Back to clean-up' })).toBeNull();
    // The window's tabs are still shown, the choice is as it was, the focus is back.
    expect(document.querySelector('details')!.open).toBe(true);
    expect(oldTwo().checked).toBe(false);
    expect(document.activeElement).toBe(showOldOne());
    sent.length = 0;
    await fireEvent.click(screen.getByRole('button', { name: 'Keep (1)' }));
    expect(sent).toEqual([{ type: 'keep-tabs', nodeIds: ['old-1'] }]);
  });

  // That its group does not open or close is checked in the browser test: happy-dom toggles
  // a details element on any click inside its summary.
  it('a window row shows the window', async () => {
    const { client } = await openFolded();
    const [showWindow] = screen.getAllByRole('button', { name: /^Show “.*” in the tree$/ });
    await fireEvent.click(showWindow!);
    expect([...client.selection]).toEqual(['plain']);
  });

  it('works for each copy of a duplicate and comes back to the duplicates', async () => {
    const { client } = await openFolded();
    await fireEvent.click(screen.getByRole('button', { name: 'Duplicate tabs' }));
    for (const details of document.querySelectorAll('details')) details.open = true;
    const keepSecond = () =>
      screen.getByRole<HTMLInputElement>('radio', { name: /^Keep copy 2 of 2/ });
    await fireEvent.click(keepSecond());
    await fireEvent.click(
      screen.getByRole('button', { name: 'Show copy 2 of 2, in Copies, in the tree' }),
    );
    expect([...client.selection]).toEqual(['copy-2']);

    await fireEvent.click(await screen.findByRole('button', { name: 'Back to clean-up' }));
    const tab = screen.getByRole('button', { name: 'Duplicate tabs' });
    expect(tab.getAttribute('aria-pressed')).toBe('true');
    expect(keepSecond().checked).toBe(true);
  });

  it('says in a status that it stepped aside and where the way back is', async () => {
    const { component } = await openFolded();
    document.querySelector('details')!.open = true;
    // In the page before there is anything to say: a status that arrives with its text is
    // not read out.
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    await fireEvent.click(showOldOne());
    expect(status.textContent).toContain('paused');
    expect(status.textContent).toContain('“Back to clean-up”');
    await component.open();
    expect(status.textContent).toBe('');
  });

  it('opening the clean-up again while it waits brings it back as it was', async () => {
    const { component } = await openFolded();
    document.querySelector('details')!.open = true;
    await fireEvent.click(oldTwo());
    await fireEvent.click(showOldOne());
    await component.open();
    expect(document.querySelector('dialog')!.open).toBe(true);
    expect(oldTwo().checked).toBe(false);
  });

  it('End clean-up closes it for good: nothing is sent, the next one starts over', async () => {
    const { component, sent } = await openFolded();
    document.querySelector('details')!.open = true;
    await fireEvent.click(oldTwo());
    await fireEvent.click(showOldOne());
    sent.length = 0;
    await fireEvent.click(screen.getByRole('button', { name: 'End clean-up' }));
    expect(screen.queryByRole('button', { name: 'Back to clean-up' })).toBeNull();
    expect(document.querySelector('dialog')!.open).toBe(false);
    expect(sent).toEqual([]);
    await component.open();
    document.querySelector('details')!.open = true;
    expect(oldTwo().checked).toBe(true);
  });
});
