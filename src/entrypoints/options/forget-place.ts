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

/**
 * Asks the background to forget storage locations (#172): it writes the sync status, so a
 * round running meanwhile does not bring them back. Throws what went wrong.
 */
export async function sendForget(places: ForgetPlace[], key = false): Promise<void> {
  const answer = (await browser.runtime.sendMessage({ type: 'forget-places', places, key })) as
    SettingsAnswer<unknown> | undefined;
  if (!answer) throw new Error('no-answer');
  if (!answer.ok) throw new Error(answer.error);
}
