import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../i18n';
import { backupLabel } from './backup-label';

afterEach(() => setLocale('en'));

describe('what the backups list says about a backup', () => {
  it('one made before an update names the version', () => {
    setLocale('en');
    expect(backupLabel({ beforeUpdate: '0.49.0' })).toBe('before the update to 0.49.0');
    setLocale('de');
    expect(backupLabel({ beforeUpdate: '0.49.0' })).toBe('vor dem Update auf 0.49.0');
  });

  it('without a version, or one that is none, it says "an update"', () => {
    setLocale('en');
    expect(backupLabel({ beforeUpdate: '' })).toBe('before an update');
    expect(backupLabel({ beforeUpdate: '<img src=x>' })).toBe('before an update');
    expect(backupLabel({ beforeUpdate: 3 as unknown as string })).toBe('before an update');
    setLocale('de');
    expect(backupLabel({ beforeUpdate: '' })).toBe('vor einem Update');
  });

  it('any other backup: nothing', () => {
    expect(backupLabel({})).toBeUndefined();
  });
});
