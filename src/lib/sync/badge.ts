/**
 * The sync's state in a word, for the tree window's head: off (nothing set up), fine
 * (with when it last went through), or a problem (with what it is). Pure.
 */
import { explainError } from '../errors';
import { t } from '../i18n';
import type { SyncStatus } from '../settings';

export type SyncBadge =
  { state: 'off' } | { state: 'ok'; lastSync?: number } | { state: 'error'; error: string };

/** `places`: whether any place is set up and switched on (WebDAV, folder, server). */
export function syncBadge(status: SyncStatus, places: boolean): SyncBadge {
  if (!places) return { state: 'off' };
  const errors = Object.values(status.errors ?? {}).filter((e): e is string => Boolean(e));
  const error = status.error ?? errors[0];
  if (error) return { state: 'error', error };
  const times = Object.values(status.places ?? {})
    .map((place) => place?.lastSync)
    .filter((at): at is number => at !== undefined);
  return times.length > 0 ? { state: 'ok', lastSync: Math.max(...times) } : { state: 'ok' };
}

/** A sync problem as words: the known codes in the user's language, anything else as is. */
export function syncErrorText(error: string | undefined): string | undefined {
  switch (error) {
    case 'no-access':
      return t.options.syncNoAccess;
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
    default:
      // Anything else as the user can read it.
      return error === undefined ? undefined : explainError(error);
  }
}
