import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { syncBadge, syncErrorText } from './badge';

describe('sync problems as words', () => {
  it('the known codes in the user language, anything else as is', () => {
    expect(syncErrorText('no-access')).toBe(t.options.syncNoAccess);
    // Firefox's consent taken back: says that nothing goes there and nothing was deleted.
    expect(syncErrorText('no-consent')).toBe(t.options.syncNoConsent);
    expect(syncErrorText(undefined)).toBeUndefined();
  });
});

describe('the sync in a word', () => {
  it('off without places, whatever the status says', () => {
    expect(syncBadge({ error: 'alt' }, false)).toEqual({ state: 'off' });
  });

  it('a problem, the first one named', () => {
    expect(syncBadge({ error: 'folder-access' }, true)).toEqual({
      state: 'error',
      error: 'folder-access',
    });
    expect(syncBadge({ errors: { webdav: '507' } }, true)).toEqual({
      state: 'error',
      error: '507',
    });
  });

  it('fine, with the latest time any place went through', () => {
    expect(
      syncBadge({ places: { webdav: { lastSync: 5 }, server: { lastSync: 9 } } }, true),
    ).toEqual({ state: 'ok', lastSync: 9 });
    expect(syncBadge({}, true)).toEqual({ state: 'ok' });
  });
});
