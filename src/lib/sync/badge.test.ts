import { describe, expect, it } from 'vitest';
import { syncBadge } from './badge';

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
