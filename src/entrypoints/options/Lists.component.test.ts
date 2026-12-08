/**
 * Making a list private offers to take it out of this device's older backups: a second,
 * red way in the same question, with the focus on cancel. Chosen, the list is made private
 * first, then the backups are cleaned, and the page says how it went, also what could not
 * be changed. The plain way leaves the backups alone.
 */
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { t } from '@/lib/i18n';
import { backupCleanupsSetting, editValue, listsSetting } from '@/lib/settings';
import { MAIN_LIST } from '@/lib/tree/types';
import { listId } from '@/lib/tree/test-tree';
import type { CleanupJobs } from '@/lib/lists/backup-cleanups';
import App from './App.svelte';

const PLANS = listId('list-plans');

/** What the page asked the background, by type. */
function background() {
  const asked: { type: string; listId?: string }[] = [];
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation(((message: {
    type: string;
    listId?: string;
  }) => {
    asked.push(message);
    if (message.type === 'lists-private') return Promise.resolve({ ok: true, value: 'TBK-KEY' });
    if (message.type === 'lists-clean-backups') {
      return Promise.resolve({
        ok: true,
        value: { changed: 3, failed: 1, notReached: [{ place: 'webdav', name: 'dav.example' }] },
      });
    }
    return Promise.resolve({ ok: true, value: [] });
  }) as never);
  return asked;
}

async function openPlans() {
  const section = await vi.waitFor(() => {
    const found = document.getElementById('lists');
    expect(found).not.toBeNull();
    return found!;
  });
  const row = await vi.waitFor(() => {
    const found = within(section).getByText('Holiday plans').closest('li');
    expect(found).not.toBeNull();
    return found!;
  });
  await fireEvent.click(within(row).getByRole('button', { name: t.options.listMore }));
  await fireEvent.click(
    await within(section).findByRole('button', { name: t.options.listMakePrivate }),
  );
  return screen.findByRole('dialog');
}

describe('making a list private, with its older backups', () => {
  beforeEach(async () => {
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
    await listsSetting.setValue([
      { id: MAIN_LIST, name: 'Main' },
      { id: PLANS, name: 'Holiday plans' },
    ]);
    location.hash = '#lists';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    location.hash = '';
  });

  it('the red way makes it private, then cleans, and says what could not be changed', async () => {
    const asked = background();
    render(App);
    const dialog = await openPlans();
    const clean = within(dialog).getByRole('button', { name: t.options.listMakePrivateClean });
    expect(clean.classList.contains('btn-danger')).toBe(true);
    expect(within(dialog).getByRole('button', { name: t.options.listMakePrivate })).toBeTruthy();
    // The text says it cannot be undone, and what stays.
    expect(dialog.querySelector('#ask-text')!.textContent).toBe(
      t.options.listPrivateConfirm('Holiday plans'),
    );
    // Something that cannot be undone: the focus starts on cancel.
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent?.trim()).toBe(t.common.cancel),
    );

    await fireEvent.click(clean);

    const said = t.options.listCleaned('Holiday plans', 3, 1, [
      t.options.lineWebdav('dav.example'),
    ]);
    await vi.waitFor(() => expect(screen.getByText(said)).toBeTruthy());
    const types = asked.filter((m) => m.type.startsWith('lists-')).map((m) => m.type);
    expect(types.indexOf('lists-private')).toBeLessThan(types.indexOf('lists-clean-backups'));
    expect(asked.find((m) => m.type === 'lists-clean-backups')?.listId).toBe(PLANS);
    // The new key is shown all the same.
    expect(screen.getByText('TBK-KEY')).toBeTruthy();
  });

  it('nothing changed yet: final only once every storage location was looked at', () => {
    const waiting = t.options.listCleaned('Holiday plans', 0, 0, ['WebDAV']);
    expect(waiting).toContain('No backup looked at so far held');
    expect(waiting).not.toContain('any more');
    expect(t.options.listCleaned('Holiday plans', 0, 0, [])).toBe(
      'No older backup of this device held “Holiday plans” any more.',
    );
  });

  it('the plain way leaves the backups alone', async () => {
    const asked = background();
    render(App);
    const dialog = await openPlans();
    await fireEvent.click(within(dialog).getByRole('button', { name: t.options.listMakePrivate }));
    await vi.waitFor(() => expect(screen.getByText('TBK-KEY')).toBeTruthy());
    expect(asked.some((m) => m.type === 'lists-private')).toBe(true);
    expect(asked.some((m) => m.type === 'lists-clean-backups')).toBe(false);
  });

  it('while the cleanup waits, the list says for what; once it is done, nothing', async () => {
    background();
    await editValue(backupCleanupsSetting, (): CleanupJobs => ({
      [PLANS]: { waiting: ['webdav'], browser: true },
    }));
    render(App);
    const text = t.options.listCleanWaiting([
      t.options.listCleanBrowser,
      t.options.lineWebdav(undefined),
    ]);
    await vi.waitFor(() => expect(screen.getByText(text)).toBeTruthy());
    await editValue(backupCleanupsSetting, () => ({ [PLANS]: { seen: 'h' } }));
    await vi.waitFor(() => expect(screen.queryByText(text)).toBeNull());
  });
});
