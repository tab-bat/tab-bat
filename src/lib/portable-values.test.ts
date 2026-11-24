import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { applyIncomingSettings, settingsTimes } from './background/settings-sync';
import {
  loses,
  parseSettingsFile,
  pickPortable,
  portableKeys,
  reconcileSettings,
  SETTINGS_FORMAT,
} from './portable-settings';
import { checkPortable } from './portable-values';
import { effectivePortableSettings, PORTABLE_ITEM_KEYS } from './settings';

describe('portable settings only with values that fit', () => {
  beforeEach(() => fakeBrowser.reset());

  it('every portable setting has a check, and its default passes it', async () => {
    expect([...portableKeys()].sort()).toEqual([...PORTABLE_ITEM_KEYS].sort());
    const defaults = await effectivePortableSettings();
    for (const [key, value] of Object.entries(defaults)) {
      expect(checkPortable(key, value), key).toEqual(value);
    }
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
    expect(loses('archiveSize', 50, 0)).toBe(true);
    expect(loses('archiveSize', -1, 1000)).toBe(true);
    expect(loses('archiveSize', 50, -1)).toBe(false);
    expect(loses('backupsKept', 20, 5)).toBe(true);
    expect(loses('backupsKept', 5, 20)).toBe(false);
    expect(loses('theme', 'a', 'b')).toBe(false);
  });
});

describe('setting back to the defaults goes out like any change', () => {
  beforeEach(() => fakeBrowser.reset());
  it('writes the default instead of removing the value', async () => {
    const { resetPortable } = await import('./settings');
    await fakeBrowser.storage.local.set({ motion: 'off', backupInterval: 15 });
    await resetPortable(['motion', 'backupInterval', 'not-portable']);
    const stored = await fakeBrowser.storage.local.get(['motion', 'backupInterval']);
    expect(stored).toEqual({ motion: 'system', backupInterval: 60 });
  });
});
