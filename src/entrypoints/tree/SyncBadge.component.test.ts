/**
 * The sync mark in the tree's head: synced with its time, a ring while a round runs, a "!"
 * with the problem and its time, and a live region that says a problem coming and going,
 * not every round.
 */
import { render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { intlLocale, t } from '@/lib/i18n';
import { clockText } from '@/lib/relative-time';
import { syncSetting, syncStatusSetting, type SyncStatus } from '@/lib/settings';
import SyncBadge from './SyncBadge.svelte';

const synced = Date.now() - 60_000;
const failed = Date.now() - 30_000;

async function setStatus(status: SyncStatus) {
  await syncStatusSetting.setValue(status);
}

beforeEach(async () => {
  fakeBrowser.reset();
  await syncSetting.setValue({
    ...syncSetting.fallback,
    connected: ['webdav'],
    target: 'webdav',
    url: 'https://dav.example/',
    webdav: true,
  });
  await setStatus({ places: { webdav: { lastSync: synced } } });
});

const badge = () => screen.findByRole('button');
const live = () => screen.getByRole('status');

describe('the sync mark in the tree', () => {
  it('synced, syncing, failed and trying again; said when a problem comes and goes', async () => {
    render(SyncBadge);
    const at = (time: number) => clockText(time, Date.now(), intlLocale());
    await waitFor(async () =>
      expect((await badge()).getAttribute('title')).toBe(t.tree.syncOk(at(synced))),
    );
    expect(live().textContent).toBe('');

    // A round runs: a ring, and nothing said.
    await setStatus({
      places: { webdav: { lastSync: synced } },
      syncing: { since: Date.now(), places: ['webdav'] },
    });
    await waitFor(async () =>
      expect((await badge()).getAttribute('title')).toBe(t.tree.syncRunning),
    );
    expect((await badge()).classList.contains('syncing')).toBe(true);
    expect(live().textContent).toBe('');

    // It failed: the problem with its time, said once.
    const problem: SyncStatus = {
      error: 'timeout',
      errors: { webdav: 'timeout' },
      failedAt: failed,
      places: { webdav: { lastSync: synced, failedAt: failed } },
    };
    await setStatus(problem);
    const line = t.options.syncFailedAt(at(failed), t.errors.timeout, true);
    // Which place, what failed, since when: the toolbar icon's tooltip says the same.
    await waitFor(() => expect(live().textContent).toBe(`WebDAV: ${line}`));
    expect((await badge()).getAttribute('title')).toBe(t.tree.syncError([`WebDAV: ${line}`]));
    expect((await badge()).textContent).toContain('!');

    // The lists fail too while WebDAV keeps failing: said as well, with both.
    await setStatus({ ...problem, errors: { webdav: 'timeout', lists: 'lists: boom' } });
    await waitFor(() => expect(live().textContent).toMatch(/^WebDAV: .*\n.*boom/s));
    await setStatus(problem);
    await waitFor(() => expect(live().textContent).toBe(`WebDAV: ${line}`));

    // Tried again: the title says so.
    await setStatus({ ...problem, syncing: { since: Date.now(), places: ['webdav'] } });
    await waitFor(async () =>
      expect((await badge()).getAttribute('title')).toMatch(
        /^Sync problem\.\nWebDAV: Trying again … /,
      ),
    );

    // Through: the problem goes, and that is said.
    const now = Date.now();
    await setStatus({ errors: {}, places: { webdav: { lastSync: now, failedAt: failed } } });
    await waitFor(() => expect(live().textContent).toBe(t.options.syncSyncedAt(at(now))));
    expect((await badge()).getAttribute('title')).toBe(t.tree.syncOk(at(now)));
  });
});
