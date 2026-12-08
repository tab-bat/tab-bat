/** The badge's two settings: the defaults are shown, a click is stored. */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { badgeSyncSetting, badgeTabsSetting } from '@/lib/settings';
import ToolbarBadge from './ToolbarBadge.svelte';

beforeEach(() => fakeBrowser.reset());

const box = (name: string) =>
  screen.getByRole('checkbox', {
    name: new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
  }) as HTMLInputElement;

describe('ToolbarBadge', () => {
  it('"!" for the sync is on and the count off by default; clicks are stored', async () => {
    render(ToolbarBadge);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(box(t.options.badgeSync).checked).toBe(true);
    expect(box(t.options.badgeTabs).checked).toBe(false);
    await fireEvent.click(box(t.options.badgeSync));
    await fireEvent.click(box(t.options.badgeTabs));
    await vi.waitFor(async () => {
      expect(await badgeSyncSetting.getValue()).toBe(false);
      expect(await badgeTabsSetting.getValue()).toBe(true);
    });
  });

  it('shows what is stored', async () => {
    await badgeTabsSetting.setValue(true);
    render(ToolbarBadge);
    await vi.waitFor(() => expect(box(t.options.badgeTabs).checked).toBe(true));
  });
});
