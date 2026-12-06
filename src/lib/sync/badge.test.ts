import { describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { syncErrorText } from './badge';

describe('sync problems as words', () => {
  it('the known codes in the user language, anything else as is', () => {
    expect(syncErrorText('no-access')).toBe(t.options.syncNoAccess);
    // Firefox with access held only as an earlier version asked for it, with the port.
    expect(syncErrorText('no-access-port')).toBe(t.options.syncNoAccessPort);
    // Firefox's consent taken back: says that nothing goes there and nothing was deleted.
    expect(syncErrorText('no-consent')).toBe(t.options.syncNoConsent);
    expect(syncErrorText('no-key')).toBe(t.options.syncNoKey);
    expect(syncErrorText('folder-access')).toBe(t.options.syncFolderAccess);
    expect(syncErrorText('no-folder')).toBe(t.options.syncNoFolder);
    expect(syncErrorText('key-changed')).toBe(t.options.syncKeyChanged);
    expect(syncErrorText('place-encrypted')).toBe(t.options.syncPlaceEncrypted);
    expect(syncErrorText('timeout')).toBe(t.errors.timeout);
    expect(syncErrorText(undefined)).toBeUndefined();
  });
});
