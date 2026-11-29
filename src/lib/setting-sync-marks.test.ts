import { describe, expect, it } from 'vitest';
import { sectionSynced, syncMarkOf, withSectionSync } from './setting-sync-marks';

describe('sync marks at a setting', () => {
  const choice = { own: true, groups: ['clicking', 'appearance'] as const };

  it('says nothing without a storage location', () => {
    expect(syncMarkOf(['clickMode'], choice, false)).toBeUndefined();
    expect(syncMarkOf(['roomsMirrorActive'], choice, false)).toBeUndefined();
  });

  it('is synced, off, or this device only', () => {
    expect(syncMarkOf(['clickMode'], choice, true)).toBe('synced');
    expect(syncMarkOf(['searchWords'], choice, true)).toBe('off');
    expect(syncMarkOf(['clickMode'], { ...choice, own: false }, true)).toBe('off');
    expect(syncMarkOf(['roomsMirrorActive'], choice, true)).toBe('device');
    expect(syncMarkOf([], choice, true)).toBe('device');
  });

  it('is synced only when every group of the setting is', () => {
    expect(syncMarkOf(['theme', 'clickMode'], choice, true)).toBe('synced');
    expect(syncMarkOf(['theme', 'searchMode'], choice, true)).toBe('off');
  });
});

describe('the sync switch of a section', () => {
  it('is on when the sync is on with all of the section’s groups', () => {
    expect(sectionSynced(['clicking'], { own: true, groups: ['clicking', 'window'] })).toBe(true);
    expect(sectionSynced(['clicking', 'window'], { own: true, groups: ['window'] })).toBe(false);
    expect(sectionSynced(['clicking'], { groups: ['clicking'] })).toBe(false);
  });

  it('adds the groups in their usual order and switches the sync on', () => {
    expect(
      withSectionSync({ own: false, groups: ['search'] }, ['window', 'clicking'], true),
    ).toEqual({ own: true, groups: ['clicking', 'window', 'search'] });
  });

  it('takes the groups out and leaves the rest', () => {
    expect(
      withSectionSync({ own: true, groups: ['clicking', 'window', 'search'] }, ['window'], false),
    ).toEqual({ own: true, groups: ['clicking', 'search'] });
    expect(withSectionSync({ groups: ['clicking'] }, ['clicking'], false)).toEqual({
      own: false,
      groups: [],
    });
  });
});
