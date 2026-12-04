/**
 * The daily backup a storage location holds (`backups/<device>/<time>.json`), read back by
 * the import: such a file is an envelope (packed, and sealed with the storage location's key
 * if it has one), not a backup file as the export writes it. The view tells the two apart
 * and hands an envelope to the background, which has the key; what comes out is a backup
 * like any other (private lists inside stay sealed with their own keys).
 *
 * Everything here is pure; the key on this device comes in as `loadKey`.
 */
import type { BackupData } from '../backup';
import { t } from '../i18n';
import { MAX_FILE_BYTES } from '../limits';
import { decodeEnvelope, keyFromCode, SYNC_FORMAT, SyncError } from './format';

/**
 * Whether the text of a picked file is a file of a storage location. Asked of its start
 * only (the format is the first field, and the file may be large); what the file really
 * holds is checked when it is opened.
 */
export function isStorageFile(text: string): boolean {
  const start = text.slice(0, 400);
  return /^\s*\{/.test(start) && new RegExp(`"format"\\s*:\\s*"${SYNC_FORMAT}"`).test(start);
}

/** Why a file cannot be read at all, in words. */
function readable(reason: SyncError['reason']): string {
  if (reason === 'newer') return t.background.newerVersion;
  if (reason === 'old-format') return t.background.oldBackup;
  return t.background.damaged;
}

/**
 * A storage location's backup opened, or why it stays closed: no key that could open it
 * (`missing`: none on this device and none typed), or none that fits (`wrong`).
 */
export type OpenedEnvelope = { data: BackupData } | { needsKey: 'missing' | 'wrong' };

/**
 * Opens a storage location's backup with the key typed in (`code`, a key as shown to write
 * down; `typedKey` makes the key of it, by default a generated key's code only), else with
 * the storage key on this device; a file written without a key opens without one. Throws an
 * error with a readable message for a file that cannot be read at all (damaged, from a newer
 * or a too old Tab-Bat). The typed key is used for this file only: it is not kept.
 */
export async function openBackupEnvelope(
  text: unknown,
  code: unknown,
  loadKey: () => Promise<CryptoKey | undefined>,
  typedKey: (code: string) => Promise<CryptoKey | undefined> = keyFromCode,
): Promise<OpenedEnvelope> {
  // From a view's message: checked like anything from outside.
  if (typeof text !== 'string' || text.length > MAX_FILE_BYTES) {
    throw new Error(t.background.damaged);
  }
  const keys: (CryptoKey | undefined)[] = [];
  if (typeof code === 'string' && code.trim() !== '') {
    const typed = await typedKey(code);
    // Not a key at all (a typo): asked again, the file not touched.
    if (!typed) return { needsKey: 'wrong' };
    keys.push(typed);
  }
  const stored = await loadKey();
  if (stored) keys.push(stored);
  // Without any key, a file written without one still opens.
  if (keys.length === 0) keys.push(undefined);
  for (const key of keys) {
    try {
      return { data: (await decodeEnvelope(text, key)).backup };
    } catch (error) {
      if (!(error instanceof SyncError)) throw error;
      if (error.reason === 'needs-key') return { needsKey: 'missing' };
      // The next key, if there is one.
      if (error.reason === 'wrong-key') continue;
      throw new Error(readable(error.reason), { cause: error });
    }
  }
  return { needsKey: 'wrong' };
}
