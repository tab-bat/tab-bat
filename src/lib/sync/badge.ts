/** A sync problem in words; the states themselves are in `sync-state.ts`. */
import { explainError } from '../errors';
import { t } from '../i18n';

/** A sync problem as words: the known codes in the user's language, anything else as is. */
export function syncErrorText(error: string | undefined): string | undefined {
  switch (error) {
    case 'no-access':
      return t.options.syncNoAccess;
    case 'no-access-port':
      return t.options.syncNoAccessPort;
    case 'no-consent':
      return t.options.syncNoConsent;
    case 'no-key':
      return t.options.syncNoKey;
    case 'folder-access':
      return t.options.syncFolderAccess;
    case 'no-folder':
      return t.options.syncNoFolder;
    case 'key-changed':
      return t.options.syncKeyChanged;
    case 'place-encrypted':
      return t.options.syncPlaceEncrypted;
    default:
      // Anything else as the user can read it.
      return error === undefined ? undefined : explainError(error);
  }
}
