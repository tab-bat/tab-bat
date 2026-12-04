import { hostOf } from '@/lib/backup-overview';
import { t } from '@/lib/i18n';
import type { SettingsAnswer } from '@/lib/messages';
import type { ForgetPlace } from '@/lib/sync/forget';

/** What a storage location is called when it is forgotten: as in "Where your backups are". */
export function forgetName(
  place: ForgetPlace,
  known: { webdavUrl?: string; serverUrl?: string; folderName?: string | undefined },
): string {
  if (place === 'local') return t.options.lineLocal(known.folderName || undefined);
  const url = place === 'webdav' ? known.webdavUrl : known.serverUrl;
  const name = url ? hostOf(url) : undefined;
  return place === 'webdav' ? t.options.lineWebdav(name) : t.options.lineServer(name);
}

/** What was forgotten: the storage locations, and whether the key went too. */
export type Forgotten = (places: readonly ForgetPlace[], key: boolean) => void;

const listeners = new Set<Forgotten>();

/**
 * Called once the background has forgotten storage locations, from any part of the page
 * ("Forget all" too): the folder's handle and the key go after the settings, so a section
 * that read them again on the settings' change would still see them (#183). Returns how to
 * stop listening.
 */
export function onForgotten(listener: Forgotten): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Asks the background to forget storage locations (#172): it writes the sync status, so a
 * round running meanwhile does not bring them back. Throws what went wrong. Once done, the
 * parts of the page hear of it (`onForgotten`).
 */
export async function sendForget(places: ForgetPlace[], key = false): Promise<void> {
  const answer = (await browser.runtime.sendMessage({ type: 'forget-places', places, key })) as
    SettingsAnswer<unknown> | undefined;
  if (!answer) throw new Error('no-answer');
  if (!answer.ok) throw new Error(answer.error);
  for (const listener of [...listeners]) listener(places, key);
}
