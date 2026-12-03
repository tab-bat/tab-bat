import { describe, expect, it } from 'vitest';
import { t } from '@/lib/i18n';
import { PORTABLE_GROUP_IDS } from '@/lib/portable-settings';
import { resetKeysOf } from '@/lib/section-reset';
import { defaultOf } from '@/lib/settings';
import { changeLine, intervalLabel } from './setting-labels';

describe('what a reset sets back, as the page names it', () => {
  it('names each setting and value by the words of the page', () => {
    expect(changeLine({ key: 'openWarningTabs', from: 80, to: 50 })).toBe(
      'Ask before opening many tabs at once: 80 → 50',
    );
    expect(changeLine({ key: 'motion', from: 'off', to: 'system' })).toBe(
      'Animations: Off → As the system says',
    );
    expect(changeLine({ key: 'searchPageText', from: true, to: false })).toBe(
      'Also search the text of pages: on → off',
    );
    expect(changeLine({ key: 'theme', from: 'dark', to: 'system' })).toBe(
      'Colors: Dark → Like the system',
    );
    expect(changeLine({ key: 'downloadBackup', from: 'weekly', to: 'off' })).toBe(
      'Also into the download folder: Weekly → Never',
    );
  });

  it('a switch that says "ask" shows the question, not the stored "do not ask"', () => {
    expect(changeLine({ key: 'privateMoveNoAsk', from: true, to: false })).toBe(
      `${t.options.privateMoveAsk}: off → on`,
    );
    expect(changeLine({ key: 'privateClose', from: 'ask', to: 'discard' })).toBe(
      `${t.options.privateAsk}: on → off`,
    );
  });

  it('a value with no name of its own says whether it was changed', () => {
    expect(changeLine({ key: 'themeColors', from: { dark: { bg: '#000000' } }, to: {} })).toBe(
      'Customized colors: changed → Default',
    );
    expect(
      changeLine({
        key: 'quickSort',
        from: { by: 'name', reversed: false, grouped: true },
        to: defaultOf('quickSort'),
      }),
    ).toBe('Order of the quick list: changed → Default');
  });

  it('has a line for every setting a reset sets back, with no raw value in it', () => {
    for (const key of resetKeysOf(PORTABLE_GROUP_IDS)) {
      const line = changeLine({ key, from: defaultOf(key), to: defaultOf(key) });
      expect(line, key).not.toMatch(/undefined|\[object|^:/);
    }
  });

  it('a value the page does not know is shown as it is', () => {
    expect(changeLine({ key: 'dockMode', from: 'sideways', to: 'off' })).toBe(
      'Docking: sideways → Off',
    );
    expect(changeLine({ key: 'language', from: 'xx', to: 'en' })).toBe('Language: xx → English');
  });

  it('backup intervals by their names', () => {
    expect([15, 60, 360, 1440].map(intervalLabel)).toEqual([
      'every 15 minutes',
      'hourly',
      'every 6 hours',
      'daily',
    ]);
  });
});
