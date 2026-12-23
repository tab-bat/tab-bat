import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { applyIncomingSettings, settingsTimes } from './background/settings-sync';
import {
  changeWarning,
  isPortableKey,
  parseSettingsFile,
  pickPortable,
  portableKeys,
  reconcileSettings,
  SETTINGS_FORMAT,
  splitIncoming,
} from './portable-settings';
import { checkPortable } from './portable-values';
import { PRIVATE_CLOSE_MODES } from './private-windows';
import {
  CLICK_MODES,
  DOCK_MODES,
  DROP_BLOCK_MODES,
  DROP_PREVIEW_MODES,
  effectivePortableSettings,
  MOTION_CHOICES,
  MOVE_INTO_SAVED_MODES,
  PARTIAL_WINDOW_MODES,
  OPEN_LOAD_MODES,
  PORTABLE_ITEM_KEYS,
  SEARCH_MODES,
} from './settings';
import { WINDOW_LABEL_MODES } from './tree/labels';
import { QUICK_SORT_BYS } from './tree/quick-list';

describe('portable settings only with values that fit', () => {
  beforeEach(() => fakeBrowser.reset());

  it('every portable setting has a check, and its default passes it', async () => {
    expect([...portableKeys()].sort()).toEqual([...PORTABLE_ITEM_KEYS].sort());
    const defaults = await effectivePortableSettings();
    for (const [key, value] of Object.entries(defaults)) {
      expect(checkPortable(key, value), key).toEqual(value);
    }
  });

  it('every value a choice may hold passes, from the one list its type is made of', () => {
    const choices: Record<string, readonly string[]> = {
      clickMode: CLICK_MODES,
      partialWindow: PARTIAL_WINDOW_MODES,
      openLoad: OPEN_LOAD_MODES,
      motion: MOTION_CHOICES,
      windowLabel: WINDOW_LABEL_MODES,
      dropPreview: DROP_PREVIEW_MODES,
      dropBlock: DROP_BLOCK_MODES,
      searchMode: SEARCH_MODES,
      dockMode: DOCK_MODES,
      privateClose: PRIVATE_CLOSE_MODES,
      moveIntoSaved: MOVE_INTO_SAVED_MODES,
    };
    for (const [key, values] of Object.entries(choices)) {
      for (const value of values) expect(checkPortable(key, value), `${key} ${value}`).toBe(value);
      expect(checkPortable(key, 'none of them'), key).toBeUndefined();
    }
    for (const by of QUICK_SORT_BYS) {
      expect(checkPortable('quickSort', { by, reversed: false }), by).toEqual({
        by,
        reversed: false,
        grouped: true,
      });
    }
    expect(checkPortable('quickSort', { by: 'size', reversed: false })).toBeUndefined();
  });

  it('a value of the wrong type is left out, for every setting', () => {
    const wrong = [{}, [], null, 'x', Number.NaN, { nested: { deep: true } }];
    for (const key of portableKeys()) {
      for (const value of wrong) {
        // Colours: an object, but without anything that fits, is nothing changed.
        const result = checkPortable(key, value);
        if (key === 'themeColors' && result !== undefined) expect(result).toEqual({});
        else expect(result, `${key}: ${JSON.stringify(value)}`).toBeUndefined();
      }
    }
    expect(checkPortable('language', { de: 1 })).toBeUndefined();
    expect(checkPortable('access', 'nonsense')).toBeUndefined();
    expect(checkPortable('__proto__', {})).toBeUndefined();
  });

  it('keeps the colours that fit, leaves out the others', () => {
    expect(
      checkPortable('themeColors', {
        dark: { bg: '#112233', text: 'red', nope: '#000000' },
        mine: { bg: '#000000' },
      }),
    ).toEqual({ dark: { bg: '#112233' } });
  });

  it('a settings file with "backupInterval: x" leaves the backups as they are', () => {
    const file = parseSettingsFile(
      JSON.stringify({
        format: SETTINGS_FORMAT,
        version: 1,
        createdAt: 1,
        settings: { backupInterval: 'x', motion: 'off', language: 'de', theme: 'neon' },
      }),
    );
    expect(file.settings).toEqual({ motion: 'off', language: 'de' });
    expect(pickPortable({ backupInterval: 15, backupsKept: 1e9 })).toEqual({
      backupInterval: 15,
      backupsKept: 200,
    });
  });

  it('from the sync: a value that does not fit is not taken, and a time ahead counts as now', () => {
    const now = 1000;
    const { toLocal, toSync } = reconcileSettings(
      ['backupInterval', 'theme'],
      { backupInterval: 60, theme: 'dark' },
      { backupInterval: 10, theme: 10 },
      { backupInterval: { v: 'x', t: 500 }, theme: { v: 'light', t: 99_999 } },
      now,
    );
    expect(toLocal).toEqual({ theme: { v: 'light', t: now } });
    // The one here goes back, over the broken one; the one ahead goes back as now.
    expect(toSync).toEqual({
      backupInterval: { v: 60, t: 10 },
      theme: { v: 'light', t: now },
    });
  });

  it('applyIncomingSettings stores nothing that does not fit', async () => {
    await applyIncomingSettings({
      backupInterval: { v: 'x', t: 5 },
      motion: { v: 'off', t: 6 },
    });
    const stored = await fakeBrowser.storage.local.get(['backupInterval', 'motion']);
    expect(stored).toEqual({ motion: 'off' });
    expect(await settingsTimes.getValue()).toEqual({ motion: 6 });
  });

  it('says when taking over throws something away', () => {
    // The size of the archive belongs to a list and is no setting that travels.
    expect(isPortableKey('archiveSize')).toBe(false);
    expect(changeWarning('archiveSize', 50, 0)).toBeUndefined();
    expect(changeWarning('backupsKept', 20, 5)).toBe('loses');
    expect(changeWarning('backupsKept', 5, 20)).toBeUndefined();
    expect(changeWarning('theme', 'a', 'b')).toBeUndefined();
  });

  it('says when taking over drops a question, suggests deleting sooner or reads pages', () => {
    expect(changeWarning('privateClose', 'ask', 'discard')).toBe('asks-less');
    expect(changeWarning('privateClose', 'discard', 'ask')).toBeUndefined();
    // Stored as "do not ask": true drops the question, false asks again.
    expect(changeWarning('privateMoveNoAsk', false, true)).toBe('asks-less');
    expect(changeWarning('privateLeaveNoAsk', false, true)).toBe('asks-less');
    expect(changeWarning('privateLeaveNoAsk', true, false)).toBeUndefined();
    expect(changeWarning('moveIntoSaved', 'open-moved', 'close')).toBeUndefined();
    expect(changeWarning('openWarningTabs', 15, 0)).toBe('asks-less');
    expect(changeWarning('openWarningTabs', 15, 30)).toBeUndefined();
    expect(changeWarning('openWarningTabs', 0, 0)).toBeUndefined();
    expect(changeWarning('cleanupInterval', 0, 7)).toBe('cleans-up-sooner');
    expect(changeWarning('cleanupInterval', 30, 7)).toBeUndefined();
    expect(changeWarning('cleanupInterval', 30, 0)).toBeUndefined();
    expect(changeWarning('cleanupAge', 365, 90)).toBe('cleans-up-sooner');
    expect(changeWarning('cleanupAge', 90, 365)).toBeUndefined();
    expect(changeWarning('searchPageText', false, true)).toBe('reads-pages');
    expect(changeWarning('searchPageText', true, false)).toBeUndefined();
  });

  it('from a storage location, what a file would warn about is not taken in unasked', () => {
    const effective = { privateClose: 'ask', openWarningTabs: 15, backupsKept: 20, motion: 'on' };
    const incoming = {
      privateClose: { v: 'discard', t: 9 },
      openWarningTabs: { v: 0, t: 9 },
      backupsKept: { v: 5, t: 9 },
      searchPageText: { v: true, t: 9 },
      cleanupAge: { v: 400, t: 9 },
      motion: { v: 'off', t: 9 },
    };
    const { taken, held } = splitIncoming(effective, incoming);
    expect(Object.keys(taken)).toEqual(['cleanupAge', 'motion']);
    // The others wait for the user.
    expect(Object.keys(held)).toEqual([
      'privateClose',
      'openWarningTabs',
      'backupsKept',
      'searchPageText',
    ]);
    // The other direction is taken like every other setting.
    const back = {
      privateClose: { v: 'ask', t: 9 },
      openWarningTabs: { v: 30, t: 9 },
      backupsKept: { v: 40, t: 9 },
    };
    expect(
      splitIncoming({ privateClose: 'discard', openWarningTabs: 0, backupsKept: 20 }, back),
    ).toEqual({ taken: back, held: {} });
    // A name every object has is not read as a value in effect, nor set on either side.
    const named = Object.fromEntries([
      ['toString', { v: 1, t: 1 }],
      ['__proto__', { v: 1, t: 1 }],
    ]);
    expect(splitIncoming({}, named)).toEqual({ taken: {}, held: {} });
  });
});

describe('setting back to the defaults goes out like any change', () => {
  beforeEach(() => fakeBrowser.reset());
  it('writes the default instead of removing the value', async () => {
    const { resetToDefaults } = await import('./settings');
    await fakeBrowser.storage.local.set({ motion: 'off', backupInterval: 15 });
    await resetToDefaults(['motion', 'backupInterval', 'not-portable']);
    const stored = await fakeBrowser.storage.local.get(['motion', 'backupInterval']);
    expect(stored).toEqual({ motion: 'system', backupInterval: 60 });
  });

  it('sets the device-only settings of a section back too, never the storage location', async () => {
    const { resetToDefaults } = await import('./settings');
    const sync = { target: 'webdav', url: 'https://dav.example', folder: 'Tab-Bat' };
    await fakeBrowser.storage.local.set({ downloadBackup: 'daily', downloadBackupKeep: 3, sync });
    await resetToDefaults(['downloadBackup', 'downloadBackupKeep', 'sync', 'dockWidths']);
    expect(
      await fakeBrowser.storage.local.get(['downloadBackup', 'downloadBackupKeep', 'sync']),
    ).toEqual({ downloadBackup: 'off', downloadBackupKeep: 10, sync });
    expect(await fakeBrowser.storage.local.get('dockWidths')).toEqual({});
  });

  it('writes all of them in one step, so that their times are noted together', async () => {
    const { resetToDefaults } = await import('./settings');
    const changes: string[][] = [];
    fakeBrowser.storage.onChanged.addListener((change) => changes.push(Object.keys(change)));
    await fakeBrowser.storage.local.set({ motion: 'off', backupInterval: 15, theme: 'dark' });
    changes.length = 0;
    await resetToDefaults(['motion', 'backupInterval', 'theme']);
    expect(changes.map((keys) => keys.sort())).toEqual([['backupInterval', 'motion', 'theme']]);
    await resetToDefaults(['not-portable']);
    expect(changes).toHaveLength(1);
  });
});
