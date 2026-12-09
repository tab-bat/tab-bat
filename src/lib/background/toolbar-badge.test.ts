import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { setLocale, t } from '../i18n';
import {
  badgeSyncSetting,
  badgeTabsSetting,
  languageSetting,
  serverSetting,
  syncSetting,
  syncStatusSetting,
  type SyncSettings,
} from '../settings';
import { LIST_LOCKED } from '../sync/badge';
import { BADGE_COUNT_COLOR, BADGE_PROBLEM_COLOR, type Badge } from '../toolbar-badge';
import {
  BADGE_COUNT_DELAY_MS,
  createToolbarBadge,
  followBadgeSettings,
  type ToolbarBadgeDeps,
} from './toolbar-badge';

const webdav: SyncSettings = {
  ...syncSetting.fallback,
  target: 'webdav',
  url: 'https://dav.example.com/',
};
const failing = { error: 'no-access', errors: { webdav: 'no-access' } };

function fakes({ failApply = false } = {}) {
  const state = {
    written: [] as Badge[],
    titles: [] as (string | undefined)[],
    timers: [] as { run: () => void; ms: number }[],
    tabs: undefined as number | undefined,
    counted: 0,
    logged: [] as string[],
    failApply,
  };
  const deps: ToolbarBadgeDeps = {
    apply: (badge) => {
      if (state.failApply) return Promise.reject(new Error('gone'));
      // The tooltip goes its own way (applyTitle).
      state.written.push({ text: badge.text, ...(badge.color ? { color: badge.color } : {}) });
      return Promise.resolve();
    },
    applyTitle: (title) => {
      if (state.failApply) return Promise.reject(new Error('gone'));
      state.titles.push(title);
      return Promise.resolve();
    },
    openTabs: () => {
      state.counted++;
      return state.tabs;
    },
    later: (run, ms) => void state.timers.push({ run, ms }),
    now: () => 1000,
    log: (kind) => void state.logged.push(kind),
  };
  const runTimers = () => {
    for (const timer of state.timers.splice(0)) timer.run();
  };
  return { state, deps, runTimers };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const last = (written: Badge[]) => written.at(-1);

/** A badge with everything read: the defaults, no sync set up. */
function ready(deps: ToolbarBadgeDeps) {
  const badge = createToolbarBadge(deps);
  badge.syncChanged({ status: {}, settings: syncSetting.fallback, server: {} });
  badge.settingsChanged({ showSync: true, showTabs: false });
  return badge;
}

describe('the toolbar badge in the background', () => {
  it('writes nothing until what decides it is read', async () => {
    const { state, deps } = fakes();
    const badge = createToolbarBadge(deps);
    badge.settingsChanged({ showSync: true, showTabs: false });
    badge.syncChanged({ status: failing, settings: webdav });
    await settle();
    // The server's setup not read yet: the sync's state is not known.
    expect(state.written).toEqual([]);
    badge.syncChanged({ server: {} });
    await settle();
    expect(state.written).toEqual([{ text: '!', color: BADGE_PROBLEM_COLOR }]);
  });

  it('shows "!" when the sync needs attention, and clears it when it works again', async () => {
    const { state, deps } = fakes();
    const badge = ready(deps);
    badge.syncChanged({ settings: webdav, status: failing });
    await settle();
    expect(last(state.written)).toEqual({ text: '!', color: BADGE_PROBLEM_COLOR });
    badge.syncChanged({ status: { lastFetch: 900 } });
    await settle();
    expect(last(state.written)).toEqual({ text: '' });
  });

  it('a problem without a storage location set up shows nothing', async () => {
    const { state, deps } = fakes();
    const badge = ready(deps);
    badge.syncChanged({ status: failing });
    await settle();
    expect(state.written).toEqual([{ text: '' }]);
  });

  it('writes only when the badge changes', async () => {
    const { state, deps } = fakes();
    const badge = ready(deps);
    badge.syncChanged({ status: { lastFetch: 1 } });
    badge.syncChanged({ status: { lastFetch: 2 } });
    badge.settingsChanged({ showSync: true });
    await settle();
    expect(state.written).toEqual([{ text: '' }]);
  });

  it('a failed save shows "!" whatever the settings say, until it works again', async () => {
    const { state, deps } = fakes();
    const badge = createToolbarBadge(deps);
    await badge.saveFailing(true);
    expect(state.written).toEqual([{ text: '!', color: BADGE_PROBLEM_COLOR }]);
    badge.syncChanged({ status: {}, settings: syncSetting.fallback, server: {} });
    badge.settingsChanged({ showSync: false, showTabs: false });
    await settle();
    expect(state.written).toHaveLength(1);
    await badge.saveFailing(false);
    expect(last(state.written)).toEqual({ text: '' });
  });

  it('counts the open tabs only while shown, once for many changes', async () => {
    const { state, deps, runTimers } = fakes();
    state.tabs = 5;
    const badge = ready(deps);
    badge.treeChanged();
    expect(state.timers).toEqual([]);
    expect(state.counted).toBe(0);

    badge.settingsChanged({ showTabs: true });
    await settle();
    expect(last(state.written)).toEqual({ text: '5', color: BADGE_COUNT_COLOR });
    state.tabs = 7;
    for (let i = 0; i < 50; i++) badge.treeChanged();
    expect(state.timers.map((timer) => timer.ms)).toEqual([BADGE_COUNT_DELAY_MS]);
    runTimers();
    await settle();
    expect(state.counted).toBe(2);
    expect(last(state.written)).toEqual({ text: '7', color: BADGE_COUNT_COLOR });

    // Switched off while a count waits: not counted, and the badge clears.
    badge.treeChanged();
    badge.settingsChanged({ showTabs: false });
    runTimers();
    await settle();
    expect(state.counted).toBe(2);
    expect(last(state.written)).toEqual({ text: '' });
  });

  it('the "!" wins over the count, which comes back after it', async () => {
    const { state, deps } = fakes();
    state.tabs = 3;
    const badge = ready(deps);
    badge.settingsChanged({ showTabs: true });
    badge.syncChanged({ settings: webdav, status: failing });
    await settle();
    expect(last(state.written)).toEqual({ text: '!', color: BADGE_PROBLEM_COLOR });
    badge.syncChanged({ status: {} });
    await settle();
    expect(last(state.written)).toEqual({ text: '3', color: BADGE_COUNT_COLOR });
  });

  it('before the tree is loaded, the count waits for it', async () => {
    const { state, deps, runTimers } = fakes();
    const badge = ready(deps);
    await settle();
    const before = state.written.length;
    badge.settingsChanged({ showTabs: true });
    await settle();
    expect(state.written).toHaveLength(before);
    state.tabs = 4;
    badge.treeChanged();
    runTimers();
    await settle();
    expect(last(state.written)).toEqual({ text: '4', color: BADGE_COUNT_COLOR });
  });

  it('a badge that could not be written is logged and written again with the next change', async () => {
    const { state, deps } = fakes({ failApply: true });
    const badge = ready(deps);
    await settle();
    expect(state.logged).toEqual(['badge-error', 'badge-error']);
    state.failApply = false;
    badge.syncChanged({ status: {} });
    await settle();
    expect(state.written).toEqual([{ text: '' }]);
    expect(state.titles).toEqual([undefined]);
  });

  it('the tooltip says the problem of each place, written only when it changes', async () => {
    const { state, deps, runTimers } = fakes();
    state.tabs = 3;
    const badge = ready(deps);
    await settle();
    // The default tooltip, once.
    expect(state.titles).toEqual([undefined]);
    badge.settingsChanged({ showTabs: true });
    badge.treeChanged();
    runTimers();
    await settle();
    expect(state.titles).toEqual([undefined]);

    badge.syncChanged({ settings: webdav, status: failing });
    await settle();
    expect(state.titles).toHaveLength(2);
    expect(state.titles.at(-1)).toBe(
      `Sync problem.\nWebDAV: Last attempt failed: ${t.options.syncNoAccess}`,
    );
    // The same problem again: not written again.
    badge.syncChanged({ status: { ...failing } });
    await settle();
    expect(state.titles).toHaveLength(2);
    // Since when it fails is part of it.
    badge.syncChanged({ status: { ...failing, failedAt: 999 } });
    await settle();
    expect(state.titles).toHaveLength(3);
    expect(state.titles.at(-1)).toMatch(/^Sync problem\.\nWebDAV: Last attempt failed at /);

    // A failed save on top: the "!" stays, only the tooltip changes.
    const before = state.written.length;
    await badge.saveFailing(true);
    expect(state.written).toHaveLength(before);
    expect(state.titles.at(-1)).toMatch(/^Saving failed\..*\nSync problem\.\nWebDAV: /s);

    await badge.saveFailing(false);
    badge.syncChanged({ status: {} });
    await settle();
    expect(state.titles.at(-1)).toBeUndefined();
    expect(last(state.written)).toEqual({ text: '3', color: BADGE_COUNT_COLOR });
  });
});

describe('a locked list on the toolbar icon', () => {
  // Was a bug (#262): a list locked here stopped syncing, and the icon showed nothing.
  it('shows "!" and says to enter its key, naming no list', async () => {
    const { state, deps } = fakes();
    const badge = ready(deps);
    badge.syncChanged({
      settings: webdav,
      status: { error: LIST_LOCKED, errors: { locked: LIST_LOCKED } },
    });
    await settle();
    expect(last(state.written)).toEqual({ text: '!', color: BADGE_PROBLEM_COLOR });
    expect(state.titles.at(-1)).toBe(`Sync problem.
Lists: ${t.options.syncListLocked}`);
  });
});

describe('the badge fed from storage', () => {
  beforeEach(() => fakeBrowser.reset());
  afterEach(() => setLocale('en'));

  it('follows the sync and the two settings', async () => {
    const { state, deps, runTimers } = fakes();
    state.tabs = 9;
    await languageSetting.setValue('en');
    followBadgeSettings(createToolbarBadge(deps));
    await settle();
    // The defaults: "!" on, the count off, no sync: nothing.
    expect(last(state.written)).toEqual({ text: '' });

    await syncSetting.setValue(webdav);
    await syncStatusSetting.setValue(failing);
    await settle();
    expect(last(state.written)).toEqual({ text: '!', color: BADGE_PROBLEM_COLOR });

    await badgeSyncSetting.setValue(false);
    await settle();
    expect(last(state.written)).toEqual({ text: '' });

    await badgeTabsSetting.setValue(true);
    await settle();
    expect(last(state.written)).toEqual({ text: '9', color: BADGE_COUNT_COLOR });

    // A server switched on with no file location: its problem shows too.
    await badgeSyncSetting.setValue(true);
    await syncSetting.setValue(syncSetting.fallback);
    await settle();
    expect(last(state.written)).toEqual({ text: '9', color: BADGE_COUNT_COLOR });
    await serverSetting.setValue({ server: { url: 'https://tb.example.com', token: 't' } });
    await settle();
    expect(last(state.written)).toEqual({ text: '!', color: BADGE_PROBLEM_COLOR });
    expect(state.titles.at(-1)).toContain('Sync problem.');
    runTimers();

    // The tooltip follows the language setting.
    await syncStatusSetting.setValue({ error: 'x', errors: { server: 'x' } });
    await languageSetting.setValue('de');
    await settle();
    expect(state.titles.at(-1)).toMatch(/^Problem beim Abgleich\.\nTab-Bat-Server: /);
  });
});
