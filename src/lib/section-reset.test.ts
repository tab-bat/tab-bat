import { describe, expect, it } from 'vitest';
import { PORTABLE_GROUP_IDS, PORTABLE_GROUPS, type PortableGroup } from './portable-settings';
import { accessGivenBack, changesToDefault, resetKeysOf, sectionChanges } from './section-reset';
import { defaultOf, isResettableKey } from './settings';

describe('the settings of a section a reset sets back', () => {
  it('are those that travel, plus the device-only ones of the backups', () => {
    expect(resetKeysOf(['clicking'])).toEqual([...PORTABLE_GROUPS.clicking]);
    expect(resetKeysOf(['backups'])).toEqual([
      'backupInterval',
      'backupsKept',
      'downloadBackup',
      'downloadBackupKeep',
    ]);
  });

  it('never the storage locations, keys, device name, window positions or lists', () => {
    const all = resetKeysOf(PORTABLE_GROUP_IDS);
    for (const key of ['sync', 'rooms', 'machineId', 'dockWidths', 'lists', 'labs', 'containers']) {
      expect(all).not.toContain(key);
      expect(isResettableKey(key)).toBe(false);
    }
  });

  it('a group this version does not know brings none', () => {
    expect(resetKeysOf(['someday' as PortableGroup, 'toString' as PortableGroup])).toEqual([]);
  });
});

describe('what differs from the defaults', () => {
  it('nothing while a section is as Tab-Bat starts, set or not', () => {
    expect(sectionChanges('appearance', {})).toEqual([]);
    expect(sectionChanges('appearance', { motion: 'system', theme: 'system' })).toEqual([]);
  });

  it('each changed setting with its value here and its default, in the order of the page', () => {
    expect(
      sectionChanges('clicking', {
        openWarningTabs: 80,
        clickMode: 'single',
        partialWindow: 'open-all',
      }),
    ).toEqual([
      { key: 'clickMode', from: 'single', to: 'double' },
      { key: 'openWarningTabs', from: 80, to: 50 },
    ]);
  });

  it('only the settings of that section', () => {
    expect(sectionChanges('search', { motion: 'off', searchWords: false })).toEqual([
      { key: 'searchWords', from: false, to: true },
    ]);
  });

  it('objects compare by their content, not by their order or identity', () => {
    expect(
      sectionChanges('window', { quickSort: { grouped: true, reversed: false, by: 'tree' } }),
    ).toEqual([]);
    expect(sectionChanges('appearance', { themeColors: { dark: { bg: '#000000' } } })).toEqual([
      { key: 'themeColors', from: { dark: { bg: '#000000' } }, to: {} },
    ]);
  });

  it('the device-only settings of the backups count too', () => {
    expect(sectionChanges('backups', { downloadBackup: 'weekly', downloadBackupKeep: 10 })).toEqual(
      [{ key: 'downloadBackup', from: 'weekly', to: 'off' }],
    );
  });

  it('takes the defaults from the stored settings', () => {
    expect(changesToDefault(['motion'], { motion: 'off' })).toEqual([
      { key: 'motion', from: 'off', to: defaultOf('motion') },
    ]);
    expect(changesToDefault(['motion'], { motion: 'off' }, () => 'off')).toEqual([]);
  });
});

describe('access given back with a reset', () => {
  it('all pages when the page search goes off, downloads when the download backup does', () => {
    expect(
      accessGivenBack([
        { key: 'searchPageText', from: true, to: false },
        { key: 'downloadBackup', from: 'daily', to: 'off' },
      ]),
    ).toEqual(['page-text', 'downloads']);
  });

  it('none for other settings, or where nothing was switched off', () => {
    expect(accessGivenBack([])).toEqual([]);
    expect(
      accessGivenBack([
        { key: 'searchWords', from: false, to: true },
        { key: 'searchPageText', from: false, to: true },
        { key: 'downloadBackup', from: 'off', to: 'daily' },
        { key: 'downloadBackup', from: 'daily', to: 'weekly' },
      ]),
    ).toEqual([]);
  });
});
