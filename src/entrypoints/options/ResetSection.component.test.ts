/**
 * "Reset to the defaults …" at the end of a section: there only while one of its settings
 * differs from its default; the question lists what goes back; cancelled, nothing changes;
 * confirmed, the section's settings are at their defaults, and access a switched-off setting
 * no longer needs goes back as its switch gives it back.
 */
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import type { AccessRequest } from '@/lib/permissions';
import {
  clickModeSetting,
  downloadBackupSetting,
  motionSetting,
  openWarningSetting,
  searchPageTextSetting,
  serverSetting,
} from '@/lib/settings';
import App from './App.svelte';

const SERVER = 'https://tabs.example.org';

function section(id: string): HTMLElement {
  return document.getElementById(id)!;
}

const resetIn = (id: string) =>
  within(section(id)).queryByRole('button', { name: t.options.resetSection });

/** The browser's permissions: what was asked for and given back. */
function permissions() {
  const asked: AccessRequest[] = [];
  const removed: AccessRequest[] = [];
  const event = { addListener: () => undefined, removeListener: () => undefined };
  Object.assign(fakeBrowser.permissions, {
    onAdded: event,
    onRemoved: event,
    contains: () => Promise.resolve(true),
    getAll: () => Promise.resolve({ origins: [], permissions: [] }),
    request: (access: AccessRequest) => {
      asked.push(access);
      return Promise.resolve(true);
    },
    remove: (access: AccessRequest) => {
      removed.push(access);
      return Promise.resolve(true);
    },
  });
  return { asked, removed };
}

/** The open question, answered with its action or cancelled. */
async function answer(yes: boolean) {
  const dialog = await screen.findByRole('dialog');
  await fireEvent.click(
    within(dialog).getByRole('button', { name: yes ? t.options.resetAction : t.common.cancel }),
  );
}

describe('resetting a section from the section itself', () => {
  let access: ReturnType<typeof permissions>;

  beforeEach(() => {
    fakeBrowser.reset();
    vi.spyOn(fakeBrowser.runtime, 'getManifest').mockReturnValue({
      manifest_version: 3,
      name: 'Tab-Bat',
      version: '1.0.0',
    });
    vi.spyOn(fakeBrowser.extension, 'isAllowedIncognitoAccess').mockResolvedValue(false as never);
    vi.spyOn(fakeBrowser.commands, 'getAll').mockResolvedValue([] as never);
    vi.spyOn(fakeBrowser.runtime, 'getPlatformInfo').mockResolvedValue({
      os: 'win',
      arch: 'x86-64',
    } as never);
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue(undefined);
    access = permissions();
    location.hash = '#clicking';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    location.hash = '';
  });

  it('appears only after a change; cancelled, it keeps; confirmed, the defaults are back', async () => {
    render(App);
    await vi.waitFor(() => expect(section('clicking').querySelector('input')).not.toBeNull());
    // As Tab-Bat starts: nothing to reset.
    await new Promise((done) => setTimeout(done, 50));
    expect(resetIn('clicking')).toBeNull();

    await openWarningSetting.setValue(80);
    await clickModeSetting.setValue('single');
    // Another section's change does not show it here.
    await motionSetting.setValue('off');
    const button = await vi.waitFor(() => {
      const found = resetIn('clicking');
      expect(found).not.toBeNull();
      return found!;
    });

    await fireEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(t.options.resetSectionTitle(t.options.clicking))).toBeTruthy();
    const text = dialog.querySelector('#ask-text')!.textContent!;
    expect(text).toContain(
      `${t.options.openLegend}: ${t.options.singleClick} → ${t.options.doubleClick}`,
    );
    expect(text).toContain(`${t.options.openWarningLabel}: 80 → 50`);
    expect(text).not.toContain(t.options.motion);

    await answer(false);
    await new Promise((done) => setTimeout(done, 50));
    expect(await openWarningSetting.getValue()).toBe(80);
    expect(await clickModeSetting.getValue()).toBe('single');
    expect(resetIn('clicking')).not.toBeNull();

    // From the keyboard: the button has the focus, which the question gives back to it.
    resetIn('clicking')!.focus();
    await fireEvent.click(resetIn('clicking')!);
    await answer(true);
    await vi.waitFor(async () => expect(await openWarningSetting.getValue()).toBe(50));
    expect(await clickModeSetting.getValue()).toBe('double');
    // Written, not removed: the sync has a value to send.
    expect(await fakeBrowser.storage.local.get('openWarningTabs')).toEqual({ openWarningTabs: 50 });
    // Only this section.
    expect(await motionSetting.getValue()).toBe('off');
    await vi.waitFor(() => expect(resetIn('clicking')).toBeNull());
    const status = within(section('clicking')).getByRole('status');
    expect(status.textContent).toBe(t.options.resetDone);
    // The button went with the last change: the focus goes to what was said, not to the top.
    await vi.waitFor(() => expect(document.activeElement).toBe(status));
    // No access given back for settings that need none.
    expect(access.removed).toEqual([]);
  });

  it('the page search going back to off gives back its access, the server keeps its own', async () => {
    location.hash = '#search';
    await searchPageTextSetting.setValue(true);
    await serverSetting.setValue({ server: { url: SERVER, token: 'token', enabled: true } });
    render(App);
    const button = await vi.waitFor(() => {
      const found = resetIn('search');
      expect(found).not.toBeNull();
      return found!;
    });
    await fireEvent.click(button);
    expect((await screen.findByRole('dialog')).textContent).toContain(
      `${t.options.searchPageText}: ${t.options.defaultOn} → ${t.options.defaultOff}`,
    );
    await answer(true);
    await vi.waitFor(async () => expect(await searchPageTextSetting.getValue()).toBe(false));
    await vi.waitFor(() =>
      expect(access.removed).toEqual([{ origins: ['<all_urls>'], permissions: ['scripting'] }]),
    );
    expect(access.asked).toEqual([{ origins: [`${SERVER}/*`] }]);
  });

  it('the backups: the download backup goes too, with its right to downloads', async () => {
    location.hash = '#backups-local';
    await downloadBackupSetting.setValue('daily');
    render(App);
    const button = await vi.waitFor(() => {
      const found = resetIn('backups-local');
      expect(found).not.toBeNull();
      return found!;
    });
    await fireEvent.click(button);
    await answer(true);
    await vi.waitFor(async () => expect(await downloadBackupSetting.getValue()).toBe('off'));
    await vi.waitFor(() => expect(access.removed).toEqual([{ permissions: ['downloads'] }]));
    // The page follows: the choice shows "Never" again.
    const choice = [...section('backups-local').querySelectorAll('select')].find((select) =>
      [...select.options].some((option) => option.value === 'weekly'),
    )!;
    await vi.waitFor(() => expect(choice.value).toBe('off'));
  });

  it('Advanced → Reset settings does the same: access back, the download backup too', async () => {
    location.hash = '#reset-settings';
    await searchPageTextSetting.setValue(true);
    await downloadBackupSetting.setValue('weekly');
    render(App);
    const reset = section('reset-settings');
    for (const part of [t.options.searchHeading, t.options.backupHeading]) {
      await fireEvent.click(await within(reset).findByRole('checkbox', { name: part }));
    }
    await fireEvent.click(within(reset).getByRole('button', { name: t.options.resetChosen }));
    await answer(true);
    await vi.waitFor(async () => expect(await downloadBackupSetting.getValue()).toBe('off'));
    expect(await searchPageTextSetting.getValue()).toBe(false);
    await vi.waitFor(() =>
      expect(access.removed).toEqual([
        { origins: ['<all_urls>'], permissions: ['scripting'] },
        { permissions: ['downloads'] },
      ]),
    );
  });
});
