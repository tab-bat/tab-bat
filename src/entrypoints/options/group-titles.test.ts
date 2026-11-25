import { describe, expect, it } from 'vitest';
import { t } from '@/lib/i18n';
import { PORTABLE_GROUP_IDS } from '@/lib/portable-settings';
import { groupTitle } from './group-titles';

describe('groupTitle', () => {
  it('names each group by the heading of its section, each differently', () => {
    const titles = PORTABLE_GROUP_IDS.map(groupTitle);
    expect(titles.every((title) => title.length > 0)).toBe(true);
    expect(new Set(titles).size).toBe(titles.length);
    expect(groupTitle('backups')).toBe(t.options.backupHeading);
  });

  it('lists the groups in the order of the settings page', () => {
    expect(PORTABLE_GROUP_IDS).toEqual([
      'usage',
      'appearance',
      'startup',
      'dock',
      'search',
      'cleanup',
      'private',
      'backups',
    ]);
  });
});
