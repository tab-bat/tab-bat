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
import {
  arrivedListsSetting,
  backupCleanupsSetting,
  editValue,
  hiddenListsSetting,
  listsSetting,
  listStatusSetting,
  lockedListsSetting,
  type ListStatus,
} from '@/lib/settings';
import { withoutSeen } from '@/lib/lists/arrived';
import type { ListId } from '@/lib/tree/types';
import { generateKey } from '@/lib/sync/format';
import { saveListKey } from '@/lib/sync/keystore';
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
    if (message.type === 'lists-private') {
      // As the background does: the list is private, then the key comes back.
      return editValue(listsSetting, (lists) =>
        lists.map((list) => (list.id === message.listId ? { ...list, private: true } : list)),
      ).then(() => ({ ok: true, value: 'TBK-KEY' }));
    }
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
    // In the live region at the section's end, and next to the new key, in view.
    await vi.waitFor(() => expect(screen.getAllByText(said)).toHaveLength(2));
    const shown = document.querySelector('.cleaned')!;
    expect(shown.textContent?.trim()).toBe(said);
    expect(shown.classList.contains('error')).toBe(true);
    const types = asked.filter((m) => m.type.startsWith('lists-')).map((m) => m.type);
    expect(types.indexOf('lists-private')).toBeLessThan(types.indexOf('lists-clean-backups'));
    expect(asked.find((m) => m.type === 'lists-clean-backups')?.listId).toBe(PLANS);
    // The new key is shown all the same, and it has the focus: the button that asked is gone.
    expect(screen.getByText('TBK-KEY')).toBeTruthy();
    expect(document.activeElement?.closest('.key')?.textContent).toContain('TBK-KEY');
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
    // Was a bug (#273): the focus fell to the page, far from the key.
    await vi.waitFor(() => expect(document.activeElement?.classList.contains('key')).toBe(true));
    expect(document.activeElement?.getAttribute('aria-labelledby')).toBe(`key-warning-${PLANS}`);
    expect(document.querySelector('.cleaned')).toBeNull();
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

  it('a list deleted or left here whose backups still wait is said below the lists', async () => {
    background();
    await editValue(backupCleanupsSetting, (): CleanupJobs => ({
      [listId('list-gone')]: { waiting: ['webdav'] },
    }));
    render(App);
    const text = t.options.listCleanWaitingGone(1, [t.options.lineWebdav(undefined)]);
    await vi.waitFor(() => expect(screen.getByText(text)).toBeTruthy());
    await editValue(backupCleanupsSetting, () => ({}));
    await vi.waitFor(() => expect(screen.queryByText(text)).toBeNull());
  });

  // Was a bug (#257): a list locked because it was made private elsewhere was said to have
  // had its key changed, and its backups here to be sealed, though it was public here.
  it('a public list locked here says it was made private elsewhere, and backups hold it readable', async () => {
    background();
    await lockedListsSetting.setValue([PLANS]);
    render(App);
    await vi.waitFor(() => expect(screen.getByText(t.options.listLockedMadePrivate)).toBeTruthy());
    expect(screen.getByText(t.options.listLockedMadePrivateBackups)).toBeTruthy();
    expect(screen.queryByText(t.options.listLocked)).toBeNull();
    expect(screen.queryByText(t.options.listLockedBackups)).toBeNull();
    expect(screen.queryByText(t.options.listWithoutKey)).toBeNull();
  });

  it('a private list locked here says its key was changed, and its backups are sealed', async () => {
    background();
    await listsSetting.setValue([
      { id: MAIN_LIST, name: 'Main' },
      { id: PLANS, name: 'Holiday plans', private: true },
    ]);
    await saveListKey(PLANS, (await generateKey()).key);
    await lockedListsSetting.setValue([PLANS]);
    render(App);
    await vi.waitFor(() => expect(screen.getByText(t.options.listLocked)).toBeTruthy());
    await vi.waitFor(() => expect(screen.getByText(t.options.listLockedBackups)).toBeTruthy());
    expect(screen.queryByText(t.options.listLockedMadePrivate)).toBeNull();
    expect(screen.queryByText(t.options.listLockedMadePrivateBackups)).toBeNull();
  });
});

describe('lists that arrived later: the quiet note in Settings → Lists', () => {
  const TRIP = listId('list-trip');

  /** The background as it answers the note: a status chosen or the note hidden. */
  function answering() {
    const asked: { type: string; listId?: ListId; listIds?: ListId[] }[] = [];
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation(((message: {
      type: string;
      listId?: ListId;
      listIds?: ListId[];
      status?: ListStatus;
    }) => {
      asked.push(message);
      if (message.type === 'lists-arrived-seen') {
        return editValue(arrivedListsSetting, (now) => withoutSeen(now, message.listIds)).then(
          () => ({ ok: true, value: undefined }),
        );
      }
      if (message.type === 'lists-status') {
        return editValue(listStatusSetting, (now) => ({
          ...now,
          [message.listId!]: message.status!,
        }))
          .then(() => editValue(arrivedListsSetting, (now) => withoutSeen(now, [message.listId])))
          .then(() => ({ ok: true, value: undefined }));
      }
      return Promise.resolve({ ok: true, value: [] });
    }) as never);
    return asked;
  }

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
      { id: TRIP, name: '', private: true },
    ]);
    await listStatusSetting.setValue({ [PLANS]: 'unloaded', [TRIP]: 'unloaded' });
    await arrivedListsSetting.setValue([PLANS, TRIP]);
    location.hash = '#lists';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    location.hash = '';
  });

  const rowOf = (name: string) =>
    within(document.getElementById('lists')!).getByText(name).closest('li')!;

  it('says how many arrived and marks their rows; a status chosen takes that list out', async () => {
    const asked = answering();
    render(App);
    await vi.waitFor(() => expect(screen.getByText(t.options.listsArrived(2))).toBeTruthy());
    expect(within(rowOf('Holiday plans')).getByText(t.options.listNewHere)).toBeTruthy();
    expect(within(rowOf('Main')).queryByText(t.options.listNewHere)).toBeNull();
    // The line says how many, never which.
    expect(screen.getByText(t.options.listsArrived(2)).textContent).not.toContain('Holiday');

    const select = within(rowOf('Holiday plans')).getByRole('combobox');
    await fireEvent.change(select, { target: { value: 'passive' } });
    await vi.waitFor(() => expect(screen.getByText(t.options.listsArrived(1))).toBeTruthy());
    expect(within(rowOf('Holiday plans')).queryByText(t.options.listNewHere)).toBeNull();
    expect(asked.some((m) => m.type === 'lists-status' && m.listId === PLANS)).toBe(true);
  });

  it('"Hide note" ends it for the lists it named; it does not come back for them', async () => {
    const asked = answering();
    render(App);
    const hide = await screen.findByRole('button', { name: t.options.listsArrivedHide });
    await fireEvent.click(hide);
    await vi.waitFor(() => expect(screen.queryByText(t.options.listsArrived(2))).toBeNull());
    expect(asked.find((m) => m.type === 'lists-arrived-seen')?.listIds).toEqual([PLANS, TRIP]);
    expect(await arrivedListsSetting.getValue()).toEqual([]);
    expect(screen.queryByText(t.options.listNewHere)).toBeNull();
    // The button went with the line: the focus is on the Lists heading, not on the page.
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(document.querySelector('#lists button.title')),
    );
  });

  it('a list hidden here leaves the note, and is not new when shown again', async () => {
    const asked = answering();
    render(App);
    const row = await vi.waitFor(() => rowOf('Holiday plans'));
    await fireEvent.click(within(row).getByRole('button', { name: t.options.listMore }));
    await fireEvent.click(
      await within(document.getElementById('lists')!).findByRole('button', {
        name: t.options.listHide,
      }),
    );
    await vi.waitFor(() =>
      expect(asked.find((m) => m.type === 'lists-arrived-seen')?.listIds).toEqual([PLANS]),
    );
    expect(await arrivedListsSetting.getValue()).toEqual([TRIP]);
    await hiddenListsSetting.setValue([]);
    await vi.waitFor(() => expect(screen.getByText(t.options.listsArrived(1))).toBeTruthy());
    expect(within(rowOf('Holiday plans')).queryByText(t.options.listNewHere)).toBeNull();
  });

  it('a list hidden here, or loaded since, is not counted', async () => {
    answering();
    await hiddenListsSetting.setValue([TRIP]);
    await listStatusSetting.setValue({ [PLANS]: 'active', [TRIP]: 'unloaded' });
    render(App);
    await vi.waitFor(() => expect(rowOf('Holiday plans')).toBeTruthy());
    expect(screen.queryByText(t.options.listsArrived(1))).toBeNull();
    expect(screen.queryByText(t.options.listsArrived(2))).toBeNull();
  });

  // The hint at the storage locations links here from another page; its link goes with
  // its page, and the focus fell to the start of the page.
  it('reached by a link from another page, the focus is on the Lists heading', async () => {
    answering();
    location.hash = '#sync';
    render(App);
    location.hash = '#lists';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    const title = document.querySelector<HTMLButtonElement>('#lists button.title')!;
    await vi.waitFor(() => expect(document.activeElement).toBe(title));
    expect(title.textContent).toContain(t.options.lists);
  });
});
