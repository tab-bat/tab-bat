/**
 * Whether a storage location without key information (`keycheck.json`) holds encrypted files
 * all the same: the file is missing (a cloud folder that has not arrived completely, a file
 * deleted by hand), and the storage location is not empty and not unencrypted. Only read.
 *
 * Looked at is what is sealed with the key of the storage location: the shared settings, the
 * devices' notes, the lists' descriptions and the daily backups. A private list's own files
 * (`secret.json`, its events and snapshots) are sealed with a key of its own, also in a storage
 * location used without encryption, and say nothing about it; its description does.
 */
import { isRecord, parseAs } from '../guards';
import { decodeEnvelope, openText, SyncError } from './format';
import type { SyncStore } from './store';

/**
 * - `none`: nothing encrypted there (empty, or in use without encryption).
 * - `fits`: encrypted files, and the key given opens at least one of them. Not each: after a
 *   new key, files sealed with the one before stay for a while.
 * - `other`: encrypted files that the key given does not open (or no key was given).
 * - `unclear`: nothing but files that cannot be read (cut off, empty), or folders of lists and
 *   of other devices without a file yet, as in a cloud folder still arriving.
 */
export type SealedThere = 'none' | 'fits' | 'other' | 'unclear';

type Look = 'missing' | 'plain' | 'unreadable' | 'sealed' | 'opened';

const at = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

/** What a file says without a key: sealed, plain, or not readable. */
export function sealedOrPlain(text: string | undefined): Exclude<Look, 'opened'> {
  if (text === undefined) return 'missing';
  const box = parseAs(text, isRecord);
  if (!box) return 'unreadable';
  // A backup in parts: the parts say it, not this file.
  if (Array.isArray(box.parts)) return 'unreadable';
  // Of any format, also a newer one: only what encrypts has a nonce.
  return typeof box.iv === 'string' ? 'sealed' : 'plain';
}

/** The same with a key to try: whether it opens the file. */
async function look(
  text: string | undefined,
  key: CryptoKey | undefined,
  open: (key: CryptoKey, text: string) => Promise<unknown>,
): Promise<Look> {
  const found = sealedOrPlain(text);
  if (found !== 'sealed' || !key) return found;
  try {
    await open(key, text!);
    return 'opened';
  } catch (error) {
    // The key fits, only the form is an older one.
    return error instanceof SyncError && error.reason === 'old-format' ? 'opened' : 'sealed';
  }
}

/**
 * Looks at the files of a storage location that has no key information. What the devices
 * share (the settings, the lists' descriptions) decides first: one of them sealed, and it is
 * encrypted; else one of them plain, and it is in use without encryption, whatever single
 * devices left there before. Only without either do the devices' notes and backups say it.
 *
 * `plainCounts`, for a device that uses it without encryption already: one plain shared file
 * is enough, also beside sealed ones left from before. `machineId`: this device, whose own
 * empty backup folder says nothing. A file that cannot be fetched rejects: what was not read
 * is unknown, and the caller writes nothing.
 */
export async function sealedThere(
  store: SyncStore,
  folder: string,
  key: CryptoKey | undefined,
  { plainCounts = false, machineId }: { plainCounts?: boolean; machineId?: string | null } = {},
): Promise<SealedThere> {
  const seen = new Set<Look>();
  const sealed = async (path: string, context: string) => {
    const found = await look(await store.get(at(folder, path)), key, (k, text) =>
      openText(k, text, { context }),
    );
    seen.add(found);
    return found;
  };
  /** What is known already, if anything: more files would not change it. */
  const known = (): SealedThere | undefined => {
    if (seen.has('opened')) return 'fits';
    if (plainCounts && seen.has('plain')) return 'none';
    return seen.has('sealed') && !key && !plainCounts ? 'other' : undefined;
  };

  await sealed('settings.json', 'settings');
  if (known()) return known()!;
  for (const entry of await store.list(at(folder, 'lists'))) {
    if (!entry.folder) continue;
    // No description (yet): not known whether the list is a private one, so its files, sealed
    // with whatever key, are no sign of an empty storage location; nor is an empty folder.
    if ((await sealed(`lists/${entry.name}/meta.json`, `meta|${entry.name}`)) === 'missing') {
      seen.add('unreadable');
    }
    if (known()) return known()!;
  }
  if (seen.has('plain') && !seen.has('sealed')) return 'none';
  for (const entry of await store.list(at(folder, 'devices'))) {
    if (entry.folder || !entry.name.endsWith('.json')) continue;
    const id = entry.name.slice(0, -'.json'.length);
    if ((await sealed(`devices/${entry.name}`, `presence|${id}`)) === 'opened') return 'fits';
    if (seen.has('sealed') && !key) return 'other';
  }
  if (!seen.has('sealed') && !seen.has('plain')) {
    for (const device of await store.list(at(folder, 'backups'))) {
      if (!device.folder) continue;
      const path = `backups/${device.name}`;
      // Its newest: the name is the time.
      const newest = (await store.list(at(folder, path)))
        .filter((entry) => !entry.folder && entry.name.endsWith('.json'))
        .map((entry) => entry.name)
        .sort()
        .at(-1);
      if (newest === undefined) {
        if (device.name !== machineId) seen.add('unreadable');
        continue;
      }
      const found = await look(await store.get(at(folder, `${path}/${newest}`)), key, openBackup);
      if (found === 'opened') return 'fits';
      seen.add(found);
    }
  }
  if (seen.has('sealed')) return 'other';
  return seen.has('unreadable') && !seen.has('plain') ? 'unclear' : 'none';
}

/** Whether a storage location without key information is unknown to the key looked with. */
export const isUnknown = (there: SealedThere): boolean => there === 'other' || there === 'unclear';

/** Opens a backup; one of an older form is refused before its key is tried: it says nothing. */
async function openBackup(key: CryptoKey, text: string): Promise<void> {
  try {
    await decodeEnvelope(text, key);
  } catch {
    throw new SyncError('wrong-key');
  }
}
