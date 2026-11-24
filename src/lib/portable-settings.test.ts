import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PORTABLE_ITEM_KEYS } from './settings';
import {
  fromSetupCode,
  makeSettingsFile,
  openAccess,
  parseSettingsFile,
  pickPortable,
  reconcileSettings,
  portableKeys,
  settingsChanges,
  SettingsFileError,
  syncAccessOf,
  toSetupCode,
  type SyncAccess,
} from './portable-settings';

describe('portable settings', () => {
  it('lists only settings that exist, and nothing about this computer', () => {
    const source = readFileSync('src/lib/settings.ts', 'utf8');
    for (const key of portableKeys()) expect(source, key).toContain(`'local:${key}'`);
    // Each has its setting, to know its default.
    expect([...PORTABLE_ITEM_KEYS].sort()).toEqual([...portableKeys()].sort());
    for (const own of ['sync', 'machineId', 'syncStatus', 'syncLastWrite', 'dockWidths']) {
      expect(portableKeys()).not.toContain(own);
    }
  });

  it('picks the portable settings that are set, of the chosen groups', () => {
    const stored = { theme: 'dark', clickMode: 'single', machineId: 'x', dockWidths: { a: 1 } };
    expect(pickPortable(stored)).toEqual({ theme: 'dark', clickMode: 'single' });
    expect(pickPortable(stored, ['appearance'])).toEqual({ theme: 'dark' });
  });

  it('tells what taking over would change', () => {
    expect(
      settingsChanges(
        { theme: 'dark', clickMode: 'single' },
        { theme: 'light', clickMode: 'single' },
      ),
    ).toEqual([{ key: 'theme', group: 'appearance', from: 'dark', to: 'light' }]);
    // The same object with its fields in another order is no change.
    expect(
      settingsChanges(
        { quickSort: { by: 'tree', reversed: false, grouped: true } },
        { quickSort: { by: 'tree', grouped: true, reversed: false } },
      ),
    ).toEqual([]);
  });

  it('reads files back, leaves out what it does not know, refuses newer ones', () => {
    const text = JSON.stringify({
      format: 'tab-bat-settings',
      version: 1,
      createdAt: 5,
      settings: { theme: 'sepia', machineId: 'nope' },
    });
    expect(parseSettingsFile(text).settings).toEqual({ theme: 'sepia' });
    expect(() => parseSettingsFile('{"format":"other"}')).toThrow(SettingsFileError);
    expect(() =>
      parseSettingsFile(JSON.stringify({ format: 'tab-bat-settings', version: 99, settings: {} })),
    ).toThrow('newer');
  });

  it('carries the sync access only encrypted, and opens it with the password', async () => {
    const access: SyncAccess = {
      sync: {
        target: 'webdav',
        url: 'https://dav.example/',
        user: 'anna',
        password: 'geheim',
        folder: 'Tab-Bat',
        encryption: 'key',
      },
      key: 'AAAA',
    };
    const file = await makeSettingsFile(
      { theme: 'dark' },
      { value: access, password: 'pass-wort' },
    );
    expect(JSON.stringify(file)).not.toContain('geheim');
    expect(await openAccess(file, 'pass-wort')).toEqual(access);
    await expect(openAccess(file, 'falsch')).rejects.toThrow('wrong-password');
  });

  it('takes over only an access of the right shape, and only its known fields', async () => {
    const sync = {
      target: 'webdav',
      url: 'https://dav.example/',
      user: 'anna',
      password: 'geheim',
      folder: 'Tab-Bat',
      encryption: 'key',
    };
    expect(syncAccessOf({ sync: { ...sync, connected: ['webdav'], extra: 1 }, other: 2 })).toEqual({
      sync: { ...sync, connected: ['webdav'] },
    });
    for (const wrong of [
      null,
      'access',
      { sync: 'x' },
      { sync: { ...sync, url: 5 } },
      { sync: { ...sync, encryption: 'rot13' } },
      { sync: { ...sync, target: 'ftp' } },
      { sync: { ...sync, connected: ['webdav', 'ftp'] } },
      { sync, key: 5 },
    ]) {
      expect(syncAccessOf(wrong), JSON.stringify(wrong)).toBeUndefined();
    }
    // Sealed with the right password, but not an access: no settings, not a type error later.
    const file = await makeSettingsFile(
      {},
      { value: { sync: 'x' } as unknown as SyncAccess, password: 'pass-wort' },
    );
    await expect(openAccess(file, 'pass-wort')).rejects.toThrow('not-settings');
  });

  it('turns a file into a setup code and back', async () => {
    const file = await makeSettingsFile({ theme: 'slate', clickMode: 'double' }, undefined, 7);
    const code = await toSetupCode(file);
    expect(code.startsWith('TBS1-')).toBe(true);
    expect(await fromSetupCode(`  ${code.slice(0, 20)}\n${code.slice(20)} `)).toEqual(file);
    await expect(fromSetupCode('TBS1-kaputt')).rejects.toThrow(SettingsFileError);
  });
});

describe('reconcileSettings', () => {
  const keys = ['theme', 'clickMode', 'motion'];

  it('takes the one changed last, per setting', () => {
    const plan = reconcileSettings(
      keys,
      { theme: 'dark', clickMode: 'single' },
      { theme: 100, clickMode: 300 },
      { theme: { v: 'sepia', t: 200 }, clickMode: { v: 'double', t: 200 } },
    );
    expect(plan.toLocal).toEqual({ theme: { v: 'sepia', t: 200 } });
    expect(plan.toSync).toEqual({ clickMode: { v: 'single', t: 300 } });
  });

  it('lets a new browser take what is synced, and sends up what only it has', () => {
    const plan = reconcileSettings(keys, { motion: 'off' }, {}, { theme: { v: 'slate', t: 5 } }, 9);
    expect(plan.toLocal).toEqual({ theme: { v: 'slate', t: 5 } });
    expect(plan.toSync).toEqual({ motion: { v: 'off', t: 9 } });
  });

  it('does nothing when both agree', () => {
    const plan = reconcileSettings(
      keys,
      { theme: 'dark' },
      { theme: 1 },
      { theme: { v: 'dark', t: 9 } },
    );
    expect(plan).toEqual({ toLocal: {}, toSync: {} });
  });
});
