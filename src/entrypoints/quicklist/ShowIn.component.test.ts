/**
 * The quick list's buttons into Tab-Bat: the Tab-Bat window, and the side panel (Chrome) or
 * sidebar (Firefox), which must open right in the click (the browser refuses it after
 * anything awaited), and is left out where the browser has none.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { PanelApi } from '@/lib/side-panel';
import ShowIn from './ShowIn.svelte';

function shown(
  api: PanelApi,
  { hasCurrent = true, windowId }: { hasCurrent?: boolean; windowId?: number | null } = {},
) {
  const onWindow = vi.fn();
  const onDone = vi.fn();
  render(ShowIn, {
    hasCurrent,
    windowId: windowId === null ? undefined : (windowId ?? 7),
    onWindow,
    onDone,
    api,
  });
  return { onWindow, onDone };
}

const chrome = () => ({ sidePanel: { open: vi.fn(() => Promise.resolve()) } });
const firefox = () => ({
  sidebarAction: { open: vi.fn(() => Promise.resolve()), toggle: vi.fn(() => Promise.resolve()) },
});

describe('the quick list’s way into Tab-Bat', () => {
  it('Chrome: opens the side panel in the current window right in the click', () => {
    const api = chrome();
    const { onWindow, onDone } = shown(api);
    expect(screen.getByRole('group', { name: 'Show in Tab-Bat:' })).toBeTruthy();
    // No await between the click and the call: the click's user gesture still holds.
    void fireEvent.click(screen.getByRole('button', { name: 'In the side panel' }));
    expect(api.sidePanel.open).toHaveBeenCalledWith({ windowId: 7 });
    expect(onDone).toHaveBeenCalled();
    expect(onWindow).not.toHaveBeenCalled();
  });

  it('Chrome: waits for the window to be known', () => {
    const api = chrome();
    shown(api, { windowId: null });
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'In the side panel' });
    expect(button.disabled).toBe(true);
  });

  it('Firefox: opens the sidebar (never toggles it shut) right in the click', () => {
    const api = firefox();
    shown(api);
    void fireEvent.click(screen.getByRole('button', { name: 'In the sidebar' }));
    expect(api.sidebarAction.open).toHaveBeenCalled();
    expect(api.sidebarAction.toggle).not.toHaveBeenCalled();
  });

  it('shows the window in the Tab-Bat window', async () => {
    const api = chrome();
    const { onWindow } = shown(api);
    await fireEvent.click(screen.getByRole('button', { name: 'In the Tab-Bat window' }));
    expect(onWindow).toHaveBeenCalled();
    expect(api.sidePanel.open).not.toHaveBeenCalled();
  });

  it('outside a window of the tree, both open Tab-Bat', () => {
    shown(chrome(), { hasCurrent: false });
    expect(screen.queryByRole('group', { name: 'Show in Tab-Bat:' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open Tab-Bat' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open in the side panel' })).toBeTruthy();
  });

  it('a browser without a side panel: only the Tab-Bat window', async () => {
    const { onWindow } = shown({});
    expect(screen.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
      'Show in Tab-Bat',
    ]);
    await fireEvent.click(screen.getByRole('button', { name: 'Show in Tab-Bat' }));
    expect(onWindow).toHaveBeenCalled();
  });
});
