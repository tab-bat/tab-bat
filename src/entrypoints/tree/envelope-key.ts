/**
 * A storage location's daily backup, opened by the background (it has the storage key): a
 * picked file in the import, or one chosen from ⋯ → "Backup from a storage location …".
 * Without a key that fits on this device, the key is asked for, until one fits or the user
 * gives up (undefined). A typed key is used for this backup only. `passphrase`: the backup
 * comes from a storage location, which also takes its passphrase (a picked file cannot: the
 * salt is in its storage location's key check).
 */
import type { BackupData } from '@/lib/backup';
import { t } from '@/lib/i18n';
import type { SettingsAnswer } from '@/lib/messages';
import type { OpenedEnvelope } from '@/lib/sync/backup-envelope';
import { askText } from '@/lib/ui/ask.svelte';

/** Asks the background to open the backup, with the key typed in if there is one. */
export type OpenRequest = (code: string | undefined) => Promise<unknown>;

export async function openAskingKey(
  request: OpenRequest,
  passphrase = false,
): Promise<BackupData | undefined> {
  let code: string | undefined;
  for (;;) {
    const reply = (await request(code)
      // ignore: no answer: handled right below like a refusal.
      .catch(() => undefined)) as SettingsAnswer<OpenedEnvelope> | undefined;
    if (!reply?.ok) throw new Error(reply ? reply.error : t.dialogs.importUnsealFailed);
    const opened = reply.value;
    if ('data' in opened) return opened.data;
    const typed = await askText({
      title: t.dialogs.importStorageKeyTitle,
      text: `${
        code !== undefined
          ? t.dialogs.importStorageKeyWrong
          : opened.needsKey === 'wrong'
            ? t.dialogs.importStorageKeyOther
            : t.dialogs.importStorageKeyMissing
      }${passphrase ? ` ${t.dialogs.importStorageKeyPassphrase}` : ''}`,
      label: passphrase ? t.dialogs.importStorageKeyOrPassphrase : t.dialogs.importStorageKeyLabel,
      value: '',
      action: t.dialogs.importUnseal,
    });
    if (!typed?.trim()) return undefined;
    // A passphrase as typed, spaces and all; a key without the spaces around it.
    code = passphrase ? typed : typed.trim();
  }
}
