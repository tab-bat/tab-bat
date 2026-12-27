/** What of the settings syncs: each checkbox is stored on a click, on and off again. */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { settingsSyncConfig } from '@/lib/background/settings-sync';
import { t } from '@/lib/i18n';
import { PORTABLE_GROUP_IDS } from '@/lib/portable-settings';
import { groupTitle } from '../group-titles';
import SettingsSync from './SettingsSync.svelte';

beforeEach(() => fakeBrowser.reset());

const box = (name: string) =>
  screen
    .getAllByRole<HTMLInputElement>('checkbox')
    .find((input) => input.closest('label')!.textContent.includes(name))!;

describe('SettingsSync', () => {
  it('"sync the settings" is stored when switched on, and when switched off again', async () => {
    render(SettingsSync);
    expect(box(t.options.transferSyncOwn).checked).toBe(false);
    await fireEvent.click(box(t.options.transferSyncOwn));
    await vi.waitFor(async () => expect((await settingsSyncConfig.getValue()).own).toBe(true));
    await fireEvent.click(box(t.options.transferSyncOwn));
    await vi.waitFor(async () => expect((await settingsSyncConfig.getValue()).own).toBe(false));
    expect(box(t.options.transferSyncOwn).checked).toBe(false);
  });

  it('shows what is stored, and a click on a group leaves the switch as it is', async () => {
    const [group] = PORTABLE_GROUP_IDS;
    await settingsSyncConfig.setValue({ own: true, groups: [...PORTABLE_GROUP_IDS] });
    render(SettingsSync);
    await vi.waitFor(() => expect(box(t.options.transferSyncOwn).checked).toBe(true));
    await fireEvent.click(box(groupTitle(group!)));
    await vi.waitFor(async () =>
      expect(await settingsSyncConfig.getValue()).toEqual({
        own: true,
        groups: PORTABLE_GROUP_IDS.filter((id) => id !== group),
      }),
    );
  });
});
