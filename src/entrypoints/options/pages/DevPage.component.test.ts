/**
 * The developer menu's page comes and goes with the developer menu setting (it is inside an
 * `{#if}` on the settings page): what it follows of the settings is taken back each time.
 */
import { cleanup, render } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  devNewsSamplesSetting,
  devTestListSetting,
  listsSetting,
  newsPendingSetting,
  syncStatusSetting,
} from '@/lib/settings';
import DevPage from './DevPage.svelte';

describe('the developer menu page', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('stops following the settings when it goes away', () => {
    const followed = [
      devNewsSamplesSetting,
      newsPendingSetting,
      syncStatusSetting,
      listsSetting,
      devTestListSetting,
    ];
    vi.spyOn(browser.runtime, 'getManifest').mockReturnValue({
      manifest_version: 3,
      name: 'Tab-Bat',
      version: '1.1.0',
    });
    const unwatch = vi.fn();
    for (const setting of followed) {
      vi.spyOn(setting as { watch: (...args: never[]) => () => void }, 'watch').mockReturnValue(
        unwatch,
      );
    }
    const { unmount } = render(DevPage);
    expect(unwatch).not.toHaveBeenCalled();
    unmount();
    expect(unwatch).toHaveBeenCalledTimes(followed.length);
  });
});
