/**
 * How a saved window opens: in Chrome the choice "Load only the active tab" says that the
 * tabs still start to load for a moment, since Chrome cannot open a tab unloaded; Firefox can,
 * and there it says nothing of the sort.
 */
import { render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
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
});
