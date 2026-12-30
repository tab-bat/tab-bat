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
 * - `other`: encrypted files that the key given does not open (or no key was given), or
 *   nothing but files that cannot be read (cut off, empty): not known what they are.
 */
export type SealedThere = 'none' | 'fits' | 'other';

type Look = 'missing' | 'plain' | 'unreadable' | 'sealed' | 'opened';

const at = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

/** What one file says: sealed (and opened by the key), plain, or not readable. */
async function look(
  text: string | undefined,
  key: CryptoKey | undefined,
  open: (key: CryptoKey, text: string) => Promise<unknown>,
): Promise<Look> {
  if (text === undefined) return 'missing';
  const box = parseAs(text, isRecord);
  if (!box) return 'unreadable';
  // A backup in parts: the parts say it, not this file.
  if (Array.isArray(box.parts)) return 'unreadable';
  // Of any format, also a newer one: only what encrypts has a nonce.
  if (typeof box.iv !== 'string') return 'plain';
  if (!key) return 'sealed';
  try {
    await open(key, text);
    return 'opened';
  } catch (error) {
    // The key fits, only the form is an older one.
    return error instanceof SyncError && error.reason === 'old-format' ? 'opened' : 'sealed';
  }
}

/**
 * Looks at the files of a storage location that has no key information. A file that cannot be
 * fetched rejects: what was not read is unknown, and the caller writes nothing.
 */
export async function sealedThere(
  store: SyncStore,
  folder: string,
  key: CryptoKey | undefined,
): Promise<SealedThere> {
  const seen = new Set<Look>();
  /** Gives whether the answer is known: opened by the key, or sealed and no key to try. */
  const note = (found: Look) => {
    seen.add(found);
    return found === 'opened' || (found === 'sealed' && !key);
  };
  const sealed = (path: string, context: string) => async () =>
    look(await store.get(at(folder, path)), key, (k, text) => openText(k, text, { context }));

  if (note(await sealed('settings.json', 'settings')())) return key ? 'fits' : 'other';
  for (const entry of await store.list(at(folder, 'devices'))) {
    if (entry.folder || !entry.name.endsWith('.json')) continue;
    const id = entry.name.slice(0, -'.json'.length);
    if (note(await sealed(`devices/${entry.name}`, `presence|${id}`)())) {
      return key ? 'fits' : 'other';
    }
  }
  for (const entry of await store.list(at(folder, 'lists'))) {
    if (!entry.folder) continue;
    const list = `lists/${entry.name}`;
    const described = await sealed(`${list}/meta.json`, `meta|${entry.name}`)();
    if (note(described)) return key ? 'fits' : 'other';
    if (described !== 'missing') continue;
    // No description (yet): not known whether the list is a private one, so its files, sealed
    // with whatever key, are no sign of an empty storage location.
    if (await holdsFiles(store, at(folder, list))) seen.add('unreadable');
  }
  if (![...seen].some((found) => found === 'sealed' || found === 'plain')) {
    for (const device of await store.list(at(folder, 'backups'))) {
      if (!device.folder) continue;
      const path = `backups/${device.name}`;
      // Its newest: the name is the time.
      const newest = (await store.list(at(folder, path)))
        .filter((entry) => !entry.folder && entry.name.endsWith('.json'))
        .map((entry) => entry.name)
        .sort()
        .at(-1);
      if (newest === undefined) continue;
      const text = await store.get(at(folder, `${path}/${newest}`));
      if (note(await look(text, key, openBackup))) {
        return key ? 'fits' : 'other';
      }
    }
  }
  if (seen.has('sealed')) return 'other';
  return seen.has('unreadable') && !seen.has('plain') ? 'other' : 'none';
}

/** Opens a backup; one of an older form is refused before its key is tried: it says nothing. */
async function openBackup(key: CryptoKey, text: string): Promise<void> {
  try {
    await decodeEnvelope(text, key);
  } catch {
    throw new SyncError('wrong-key');
  }
}

/** Whether a list's folder without a description holds events or snapshots. */
async function holdsFiles(store: SyncStore, list: string): Promise<boolean> {
  if ((await store.list(`${list}/snapshots`)).length > 0) return true;
  return (await store.list(`${list}/events`)).length > 0;
}
