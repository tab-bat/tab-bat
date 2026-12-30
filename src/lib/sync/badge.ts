/** A sync problem in words; the states themselves are in `sync-state.ts`. */
import { explainError } from '../errors';
import { t } from '../i18n';

/**
 * The lists' problem while a list is locked on this device (its key here does not fit, or it
 * was made private elsewhere and no key here opens it): the round skips it until its key is
 * entered. Never names the list: the tooltips and the status are no place for a private
 * list's name.
 */
export const LIST_LOCKED = 'list-locked';

/**
 * The storage location holds encrypted files, but its key check is missing and the key here
 * opens none of them: nothing goes there. Tried again: the file may still arrive.
 */
export const PLACE_UNKNOWN = 'place-unknown';

/**
 * The key on this device has no key check that fits it, and no storage location had one: it
 * goes on syncing, but another device could not be set up from here. Only a new key solves it.
 */
export const KEY_INCOMPLETE = 'key-incomplete';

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
    case PLACE_UNKNOWN:
      return t.options.placeCheckMissing;
    case KEY_INCOMPLETE:
      return t.options.syncKeyIncomplete;
    case LIST_LOCKED:
      return t.options.syncListLocked;
    default:
      // Anything else as the user can read it.
      return error === undefined ? undefined : explainError(error);
  }
}
