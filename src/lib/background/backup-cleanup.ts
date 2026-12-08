/**
 * A list made private, taken out of this device's older backups on the user's request: the
 * automatic ones in the browser's database (pinned ones too) and this device's own daily
 * backups in the storage locations. Other devices' backups are not touched, and neither is
 * the download folder. Each backup is read and written with the functions that make and
 * read them (`uploadBackup`, `openLocationBackup`), never as a format of its own here (a
 * backup in parts is read with its parts and written as `uploadBackup` writes it); one that cannot be read, opened or written again stays as it was and is
 * counted, so that the user learns it.
 */
import type { BackupData } from '../backup';
import type { DeviceId } from '../guards';
import type { MachineInfo } from '../sync/format';
import {
  backupFileTime,
  listLocationBackups,
  openLocationBackup,
  type LocationKind,
  type OpenedLocation,
} from '../sync/location-backups';
import { uploadBackup } from './sync-round';

/**
 * Where backups could not be looked at all: the browser's database, a storage location, or the
 * storage locations as a whole (this device's id or its key not readable).
 */
export interface NotReached {
  place: LocationKind | 'browser' | 'locations';
  /** The folder's name, or the host of WebDAV or the server. */
  name?: string;
}

/** What a cleanup did: backups written without the list, and those it could not change. */
export interface BackupCleanup {
  changed: number;
  failed: number;
  /** Places not looked at all: their backups may still hold the list. */
  notReached: NotReached[];
}

export const NOTHING_CLEANED: BackupCleanup = { changed: 0, failed: 0, notReached: [] };

/** Two cleanups as one. */
export function addCleanups(a: BackupCleanup, b: BackupCleanup): BackupCleanup {
  return {
    changed: a.changed + b.changed,
    failed: a.failed + b.failed,
    notReached: [...a.notReached, ...b.notReached],
  };
}

export interface LocationCleanupDeps {
  /** The storage locations this device syncs with, opened (`openLocations`). */
  locations: readonly OpenedLocation[];
  /** This device: only its own folder of backups is changed. */
  self: DeviceId;
  /** The storage key the backups are sealed with; undefined without encryption. */
  key: CryptoKey | undefined;
  /** This device as it writes its backups. */
  machine: MachineInfo;
  /** The backup without the list, or undefined when it holds nothing of it. */
  edit: (data: BackupData) => BackupData | undefined;
}

/**
 * This device's daily backups in every storage location, each read, changed and written back
 * under its own name. A storage location that cannot be listed is named in `notReached`.
 */
export async function cleanLocationBackups({
  locations,
  self,
  key,
  machine,
  edit,
}: LocationCleanupDeps): Promise<BackupCleanup> {
  const result: BackupCleanup = { changed: 0, failed: 0, notReached: [] };
  const listed = await listLocationBackups(locations, { self, names: new Map() });
  for (const place of listed) {
    const own = place.devices.find((device) => device.self);
    const location = locations.find((each) => each.place === place.place);
    if (!location || !('store' in location) || (!own && place.error !== undefined)) {
      result.notReached.push({ place: place.place, ...(place.name ? { name: place.name } : {}) });
      continue;
    }
    for (const backup of own?.backups ?? []) {
      try {
        // With its parts, if it is in parts: all of them, or it is not opened (counted).
        const opened = await openLocationBackup(
          locations,
          { place: place.place, device: self, file: backup.file },
          undefined,
          () => Promise.resolve(key),
        );
        // Sealed with a key this device does not have (any more): cannot be written again.
        if (!('data' in opened)) {
          result.failed++;
          continue;
        }
        const next = edit(opened.data);
        if (!next) continue;
        // Written back under the name it has: a backup whose time does not match its name
        // would be written as a second one beside it, the old one left as it was.
        if (backupFileTime(backup.file) !== next.createdAt) {
          result.failed++;
          continue;
        }
        await uploadBackup(location.store, `backups/${self}`, next, machine, key);
        result.changed++;
      } catch {
        // ignore: counted; a backup that was not written again stays as it was.
        result.failed++;
      }
    }
  }
  return result;
}
