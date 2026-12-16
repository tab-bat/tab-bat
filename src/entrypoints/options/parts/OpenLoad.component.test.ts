/**
 * How a saved window opens: in Chrome the choice "Load only the active tab" says that the
 * tabs still start to load for a moment, since Chrome cannot open a tab unloaded; Firefox can,
 * and there it says nothing of the sort. The option for the tabs marked "Open with the window"
 * can be changed only while only the active tab loads; until then it says why.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { openLoadMarkedSetting, openLoadSetting } from '@/lib/settings';
import OpenLoad from './OpenLoad.svelte';

const platform = vi.hoisted(() => ({ firefox: false }));
vi.mock('@/lib/platform', async (original) => ({
  ...(await original<typeof import('@/lib/platform')>()),
  get isFirefox() {
    return platform.firefox;
  },
}));

beforeEach(() => fakeBrowser.reset());

describe('OpenLoad', () => {
  it('in Chrome, says that the tabs still start to load', async () => {
    platform.firefox = false;
    render(OpenLoad);
    expect(await screen.findByText(t.options.openUnloadedChrome)).toBeTruthy();
  });

  it('in Firefox, which opens tabs unloaded, says nothing of the sort', async () => {
    platform.firefox = true;
    render(OpenLoad);
    await screen.findByText(t.options.openUnloadedHint);
    expect(screen.queryByText(t.options.openUnloadedChrome)).toBeNull();
  });

  const marked = async () => (await screen.findByRole('checkbox')) as HTMLInputElement;
  const described = (box: HTMLElement) =>
    document.getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent;

  it('while all tabs load, the option for marked tabs stays in reach, says why, and does not change', async () => {
    render(OpenLoad);
    const box = await marked();
    expect(box.checked).toBe(true);
    // Not `disabled`: the Tab key reaches it, and a screen reader reads the reason.
    expect(box.disabled).toBe(false);
    expect(box.getAttribute('aria-disabled')).toBe('true');
    expect(described(box)).toBe(t.options.openLoadMarkedFixed);
    await fireEvent.click(box);
    expect(box.checked).toBe(true);
    expect(await openLoadMarkedSetting.getValue()).toBe(true);
  });

  it('once only the active tab loads, it can be switched off and on', async () => {
    render(OpenLoad);
    const box = await marked();
    await fireEvent.click(screen.getByRole('radio', { name: new RegExp(t.options.openUnloaded) }));
    await vi.waitFor(() => expect(box.getAttribute('aria-disabled')).toBeNull());
    expect(box.getAttribute('aria-describedby')).toBeNull();
    expect(screen.queryByText(t.options.openLoadMarkedFixed)).toBeNull();
    for (const on of [false, true]) {
      await fireEvent.click(box);
      await vi.waitFor(async () => expect(await openLoadMarkedSetting.getValue()).toBe(on));
      expect(box.checked).toBe(on);
    }
  });

  it('shows what is stored', async () => {
    await openLoadSetting.setValue('unloaded');
    await openLoadMarkedSetting.setValue(false);
    render(OpenLoad);
    expect((await marked()).checked).toBe(false);
  });
});
