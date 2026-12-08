/**
 * Which key or passphrase opens which private list sealed in a backup being imported (out of
 * the browser actions, so that the choice can be tested on plain data).
 */
import type { BackupData } from '../backup';
import { generateKey, keyFromCode } from '../sync/format';
import type { ListId } from '../tree/types';
import { isOldBackup, keyForPassphrase, openSealedList } from './sealed-backup';

/** A backup with its private lists opened, as far as the keys reach. */
export interface OpenedPrivateLists {
  /** The backup without its sealed parts; what was opened is in it. */
  data: BackupData;
  /** The key each private list in `data` keeps. */
  keys: Map<ListId, CryptoKey>;
  /** How many sealed lists nothing opened: they stay out. */
  locked: number;
}

/**
 * Opens the private lists sealed in a backup with the keys given (`codes`), or the one this
 * device holds (`ownKey`); a list sealed with a passphrase (taken along when leaving it) with
 * one of the codes as its passphrase. Those nothing opens stay out (`locked`). A list taken
 * along by passphrase or in the clear becomes a new private list with a key of its own, or
 * the one `listKeys` names for it (a list opened before, see `unsealForImport`). A list
 * sealed before 0.41 that a key fits refuses the whole backup (`isOldBackup`).
 */
export async function openPrivateLists(
  data: BackupData,
  codes: readonly string[],
  listKeys: Readonly<Record<string, string>>,
  ownKey: (listId: ListId) => Promise<CryptoKey | undefined>,
): Promise<OpenedPrivateLists> {
  const given = (await Promise.all(codes.map((code) => keyFromCode(code)))).filter(
    (key): key is CryptoKey => key !== undefined,
  );
  const keys = new Map<ListId, CryptoKey>();
  let locked = 0;
  for (const entry of data.sealed ?? []) {
    const { listId } = entry;
    if (entry.passphrase) {
      let opened = false;
      for (const code of codes) {
        try {
          data = await openSealedList(data, listId, (await keyForPassphrase(entry, code))!);
          keys.set(listId, (await generateKey()).key);
          opened = true;
          break;
        } catch (error) {
          // A backup too old to read is said as a whole, before anything changes.
          if (isOldBackup(error)) throw error;
          // Otherwise not this passphrase; a list none opens counts as locked below.
        }
      }
      if (!opened) locked++;
      continue;
    }
    const own = await ownKey(listId);
    let opened = false;
    for (const key of [...given, ...(own ? [own] : [])]) {
      try {
        data = await openSealedList(data, listId, key);
        keys.set(listId, key);
        opened = true;
        break;
      } catch (error) {
        if (isOldBackup(error)) throw error;
        // Otherwise not this key; a list none opens counts as locked below.
      }
    }
    if (!opened) locked++;
  }
  // Opened before (see `unsealForImport`): with the key it had then. Taken along in the
  // clear: private again, with a new key.
  for (const list of data.lists ?? []) {
    if (!list.private || keys.has(list.id)) continue;
    const known = Object.hasOwn(listKeys, list.id) ? listKeys[list.id] : undefined;
    keys.set(list.id, (known ? await keyFromCode(known) : undefined) ?? (await generateKey()).key);
  }
  const rest = { ...data };
  delete rest.sealed;
  return { data: rest, keys, locked };
}

/**
 * The file as the import's choosing step goes on with it: what the keys opened, opened, and
 * what nothing opened still sealed, to be opened with another key. A wrong key is not a
 * reason to leave a list out of the import.
 */
export function openedForChoosing(original: BackupData, opened: OpenedPrivateLists): BackupData {
  const still = (original.sealed ?? []).filter((entry) => !opened.keys.has(entry.listId));
  return still.length > 0 ? { ...opened.data, sealed: still } : opened.data;
}
