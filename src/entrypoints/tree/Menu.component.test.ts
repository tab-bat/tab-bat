/**
 * The ⋯ menu: the wait for the list of the automatic backups ends with the menu, so that
 * nothing of a closed view runs on.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { TestTree } from '@/lib/tree/test-tree';
import { connectedView } from '@/test/view';
import Menu from './Menu.svelte';

describe('the ⋯ menu', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('closed while it waits for the list of backups, it leaves no timer', async () => {
    const tree = new TestTree();
    tree.window('w1', { name: 'Work' });
    const { client } = connectedView(tree.nodes);
    // Only the menu's own timers count: the client's ping stops first (and it sends nothing).
    client.stop();
    const { unmount } = render(Menu, {
      client,
      openWindowCount: 0,
      onCleanup: vi.fn(),
      onDuplicates: vi.fn(),
    });
    await fireEvent.click(screen.getByRole('button', { name: t.dialogs.menu }));
    await fireEvent.click(screen.getByRole('menuitem', { name: t.dialogs.autoBackupsMenu }));
    // Svelte's own timer of the events done; the wait for the backups is left.
    vi.advanceTimersByTime(0);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
