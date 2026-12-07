/** The setting "close the empty start window": what is stored is shown, a click is stored. */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { closeStartWindowSetting } from '@/lib/settings';
import BrowserStart from './BrowserStart.svelte';

beforeEach(() => fakeBrowser.reset());

const checkbox = () =>
  screen.getByRole('checkbox', {
    name: new RegExp(t.options.closeStartWindow),
  }) as HTMLInputElement;

describe('BrowserStart', () => {
  it('a click is stored, and a second one too', async () => {
    render(BrowserStart);
    // The stored value read first.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(checkbox().checked).toBe(false);
    await fireEvent.click(checkbox());
    await vi.waitFor(async () => expect(await closeStartWindowSetting.getValue()).toBe(true));
    expect(checkbox().checked).toBe(true);
    await fireEvent.click(checkbox());
    expect(checkbox().checked).toBe(false);
    await vi.waitFor(async () => expect(await closeStartWindowSetting.getValue()).toBe(false));
  });

  it('a stored "on" is shown as checked', async () => {
    await closeStartWindowSetting.setValue(true);
    render(BrowserStart);
    await vi.waitFor(() => expect(checkbox().checked).toBe(true));
  });
});
