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
import { MAX_DOWNLOAD_BYTES, MAX_FILE_BYTES, MAX_PARTS } from '../limits';
import { decodeEnvelope, envelopeParts, keyFromCode, SYNC_FORMAT, SyncError } from './format';
import { joinParts, PartsUnreadable } from './split';

/**
 * A part of a daily backup too large for its place: beside it, its name with `.part<n>` and
 * the start of the part's digest (`2026-12-08T10-00-00-000Z.part1-0123456789ab.json`), so that
 * a backup and its parts can be picked together from one folder. The digest makes the parts
 * of a backup written again under its name (a list taken out of it) new files: the parts it
 * had stay until the new ones are complete. Older versions list and keep only names that end
 * in `Z.json`.
 */
const BACKUP_PART = /^(.{1,200})\.part(\d{1,3})-[0-9a-f]{12}\.json$/;

/** The name of a backup's part `index` (counted from 0; the name counts from 1). */
export function backupPartName(file: string, index: number, digest: string): string {
  return `${file.replace(/\.json$/, '')}.part${index + 1}-${digest.slice(0, 12)}.json`;
}

/** The backup a part belongs to (`<time>.json`), or undefined for a name that is no part's. */
export function backupOfPart(name: string): string | undefined {
  const found = BACKUP_PART.exec(name);
  return found ? `${found[1]}.json` : undefined;
}

/**
 * The parts in a device's folder of backups (`names`) that their backup's file does not name:
 * left by a backup written again under its name whose old parts could not be deleted (a
 * failure, a stop between the new file and the deletes). Their names carry the order, so they
 * still join into the backup as it was. `heads` gives the text of each backup's file a part
 * belongs to, undefined when that file is not there: then all its parts are left over. A
 * backup written whole names none of its parts.
 */
export function leftoverParts(
  names: readonly string[],
  heads: ReadonlyMap<string, string | undefined>,
): string[] {
  const named = new Map<string, Set<string>>();
  for (const [file, text] of heads) {
    const digests = text === undefined ? undefined : envelopeParts(text);
    named.set(
      file,
      new Set((digests ?? []).map((digest, index) => backupPartName(file, index, digest))),
    );
  }
  return names.filter((name) => {
    const of = backupOfPart(name);
    return of !== undefined && heads.has(of) && !named.get(of)!.has(name);
  });
}

/**
 * Of files picked together, the one to import and the others (the parts of a backup in parts,
 * if it is one): the first that is no part by its name, else the first.
 */
export function pickedMain<F extends { name: string }>(files: readonly F[]): [F, F[]] | undefined {
  const index = Math.max(
    0,
    files.findIndex((file) => backupOfPart(file.name) === undefined),
  );
  const main = files[index];
  return main && [main, files.filter((_file, at) => at !== index)];
}

/**
 * The files picked with a backup, from a view's message: texts only, at most `MAX_PARTS`, none
 * larger than one download; anything else is left out (then a part is missing, and said so).
 */
export function pickedParts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_PARTS)
    .filter(
      (text): text is string => typeof text === 'string' && text.length <= MAX_DOWNLOAD_BYTES,
    );
}

/**
 * Where the parts of a backup in parts come from (picked with it, or its storage location),
 * and what to say when one is not there or not what the backup lists.
 */
export interface BackupParts {
  get(index: number, digest: string): Promise<string | undefined>;
  unreadable: string;
}

/**
 * The text of a backup as one envelope: a backup in parts joined (every part, or an error),
 * any other text as it is.
 */
async function wholeEnvelope(text: string, parts: BackupParts | undefined): Promise<string> {
  const digests = envelopeParts(text);
  if (!digests) return text;
  if (!parts) throw new Error(t.background.backupPartsPick);
  try {
    return await joinParts(digests, parts.get);
  } catch (error) {
    if (error instanceof PartsUnreadable) throw new Error(parts.unreadable, { cause: error });
    throw error;
  }
}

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
 * (`missing`: none on this device and none typed), or none that fits (`wrong`). `encrypted`:
 * whether the file was; one that was not opens whatever key is there.
 */
export type OpenedEnvelope =
  { data: BackupData; encrypted: boolean } | { needsKey: 'missing' | 'wrong' };

/**
 * Opens a storage location's backup with the key typed in (`code`, a key as shown to write
 * down; `typedKey` makes the key of it, by default a generated key's code only), else with
 * the storage key on this device; a file written without a key opens without one. A backup
 * in parts is joined first, from `parts`; without every part it is not opened at all. Throws
 * an error with a readable message for a file that cannot be read at all (damaged, from a
 * newer or a too old Tab-Bat, parts missing). The typed key is used for this file only: it
 * is not kept.
 */
export async function openBackupEnvelope(
  picked: unknown,
  code: unknown,
  loadKey: () => Promise<CryptoKey | undefined>,
  typedKey: (code: string) => Promise<CryptoKey | undefined> = keyFromCode,
  parts?: BackupParts,
): Promise<OpenedEnvelope> {
  // From a view's message: checked like anything from outside.
  if (typeof picked !== 'string' || picked.length > MAX_FILE_BYTES) {
    throw new Error(t.background.damaged);
  }
  const text = await wholeEnvelope(picked, parts);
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
      const { backup, encrypted } = await decodeEnvelope(text, key);
      return { data: backup, encrypted };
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
