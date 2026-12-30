/**
 * The daily backups the storage locations keep (`backups/<device id>/<time>.json`), listed
 * per storage location and device and read back one at a time, for ⋯ → "Backup from a
 * storage location …". The same for every kind of storage location: a folder, WebDAV and the
 * Tab-Bat server all hold them as files of a `SyncStore`. What a file holds is opened as the
 * import opens a picked one (`openBackupEnvelope`); nothing of it is kept here.
 *
 * Everything here works on stores given to it; which storage locations are set up, and
 * opening them, is the background's (`openLocations` in `background/sync-engine.ts`).
 */
import { isDeviceId, type DeviceId } from '../guards';
import { MAX_BACKUP_DEVICES, MAX_BACKUPS_LISTED, MAX_STAMP } from '../limits';
import type { SyncTarget } from '../settings';
import { t } from '../i18n';
import { backupPartName, openBackupEnvelope, type OpenedEnvelope } from './backup-envelope';
import { KEY_CHECK, keyCheckThere, parseKeyCheck } from './connect';
import { fromBase64, keyFromCode, keyFromPassphrase } from './format';
import type { SyncStore } from './store';

/** A kind of storage location. */
export type LocationKind = SyncTarget | 'server';

/** A storage location set up here: opened to read from, or why it cannot be read now. */
export type OpenedLocation = {
  place: LocationKind;
  /** The folder's name, or the host of WebDAV or the server. */
  name?: string;
} & ({ store: SyncStore } | { error: string });

/** One daily backup: its file in the device's folder and when it was made. */
export interface LocationBackup {
  file: string;
  writtenAt: number;
}

/** A device's backups in a storage location, the newest first. */
export interface DeviceBackups {
  device: DeviceId;
  /** As the device names itself in its note, when this device read it. */
  name?: string;
  /** This device. */
  self: boolean;
  backups: LocationBackup[];
}

/** What a storage location holds; `error`: it, or some of its devices, could not be read. */
export interface LocationBackups {
  place: LocationKind;
  name?: string;
  error?: string;
  devices: DeviceBackups[];
}

/** The devices as this device knows them: its own id, and the names from their notes. */
export interface KnownDevices {
  self: DeviceId | undefined;
  names: ReadonlyMap<DeviceId, string>;
}

/** A backup's file name as the sync round writes it: its time, with `-` for `:` and `.`. */
const BACKUP_NAME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.json$/;

/**
 * When a backup was made, from its file name; undefined for any other name (a file someone
 * put there, a date that does not exist). The name comes from a listing, or back from a view.
 */
export function backupFileTime(value: unknown): number | undefined {
  // The longest name that fits is 29 characters; a longer one is not tried.
  if (typeof value !== 'string' || value.length > 29) return undefined;
  const parts = BACKUP_NAME.exec(value);
  if (!parts) return undefined;
  const [, year, month, day, hour, minute, second, ms] = parts;
  const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}.${ms}Z`;
  const time = Date.parse(iso);
  // A day that does not exist (30 February) would move to another one.
  if (!(time >= 0 && time <= MAX_STAMP) || new Date(time).toISOString() !== iso) return undefined;
  return time;
}

/** Whether a name is that of a daily backup. */
export function isBackupFileName(value: unknown): value is string {
  return backupFileTime(value) !== undefined;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The backups of one storage location, per device. One device's folder that cannot be read
 * leaves the others shown, with the error; a storage location that cannot be read at all
 * shows the error and no devices (unknown, not "none").
 */
async function backupsIn(location: OpenedLocation, known: KnownDevices): Promise<LocationBackups> {
  const head = { place: location.place, ...(location.name ? { name: location.name } : {}) };
  if ('error' in location) return { ...head, error: location.error, devices: [] };
  const { store } = location;
  let entries;
  try {
    entries = await store.list('backups');
  } catch (error) {
    return { ...head, error: message(error), devices: [] };
  }
  // Only devices' folders: the name is used in a path. Bounded, this device first.
  const ids = entries
    .filter((entry) => entry.folder && isDeviceId(entry.name))
    .map((entry) => entry.name as DeviceId)
    .sort((a, b) => Number(b === known.self) - Number(a === known.self) || a.localeCompare(b))
    .slice(0, MAX_BACKUP_DEVICES);
  let failed: string | undefined;
  const devices = await Promise.all(
    ids.map(async (device): Promise<DeviceBackups | undefined> => {
      let files;
      try {
        files = await store.list(`backups/${device}`);
      } catch (error) {
        failed ??= message(error);
        return undefined;
      }
      const backups = files
        .filter((entry) => !entry.folder)
        .map((entry) => ({ file: entry.name, writtenAt: backupFileTime(entry.name) }))
        .filter((backup): backup is LocationBackup => backup.writtenAt !== undefined)
        .sort((a, b) => b.writtenAt - a.writtenAt)
        .slice(0, MAX_BACKUPS_LISTED);
      if (backups.length === 0) return undefined;
      const name = known.names.get(device);
      return { device, ...(name ? { name } : {}), self: device === known.self, backups };
    }),
  );
  return {
    ...head,
    ...(failed !== undefined ? { error: failed } : {}),
    devices: devices.filter((device) => device !== undefined),
  };
}

/** The backups of every storage location set up, each read on its own. */
export function listLocationBackups(
  locations: readonly OpenedLocation[],
  known: KnownDevices,
): Promise<LocationBackups[]> {
  return Promise.all(locations.map((location) => backupsIn(location, known)));
}

/** Which backup a view asks for: from its message, checked here. */
export interface BackupRequest {
  place: unknown;
  device: unknown;
  file: unknown;
}

/**
 * The text of one backup, as its storage location holds it. Throws with a code or a text
 * for the user: no such storage location here, one that cannot be read now, a request that
 * names no backup, a backup no longer there (a newer one took its place).
 */
export async function readLocationBackup(
  locations: readonly OpenedLocation[],
  request: BackupRequest,
): Promise<string> {
  const location = locations.find((each) => each.place === request.place);
  if (!location) throw new Error('no-place');
  if ('error' in location) throw new Error(location.error);
  // From a view's message: a device id and a backup's name, nothing that leaves the folder.
  if (!isDeviceId(request.device) || !isBackupFileName(request.file)) {
    throw new Error('damaged');
  }
  const text = await location.store.get(`backups/${request.device}/${request.file}`);
  if (text === undefined) throw new Error(t.background.locationBackupGone);
  return text;
}

/**
 * One backup of a storage location opened, as a picked file is (`openBackupEnvelope`): with
 * the key typed in (`code`), else with the storage key on this device. What is typed may
 * also be the passphrase of a storage location that uses one: its key is made with the salt
 * and rounds of that location's key check, as connecting does. A backup in parts is read
 * with its parts beside it, all of them or none.
 */
export async function openLocationBackup(
  locations: readonly OpenedLocation[],
  request: BackupRequest,
  code: unknown,
  loadKey: () => Promise<CryptoKey | undefined>,
): Promise<OpenedEnvelope> {
  const text = await readLocationBackup(locations, request);
  const location = locations.find((each) => each.place === request.place);
  const typedKey = async (typed: string): Promise<CryptoKey | undefined> => {
    const key = await keyFromCode(typed);
    if (key || !location || !('store' in location)) return key;
    const check = parseKeyCheck(
      // ignore: its key check not readable now: only a generated key can be typed then.
      await location.store.get(KEY_CHECK).catch(() => undefined),
    );
    if (check?.kind !== 'passphrase' || check.salt === undefined) return undefined;
    return keyFromPassphrase(typed, fromBase64(check.salt), check.rounds);
  };
  const parts = {
    get: (index: number, digest: string) => {
      if (!location || !('store' in location)) return Promise.resolve(undefined);
      const file = backupPartName(String(request.file), index, digest);
      return location.store.get(`backups/${String(request.device)}/${file}`);
    },
    unreadable: t.background.backupPartsMissing,
  };
  return openBackupEnvelope(text, code, loadKey, typedKey, parts);
}

/**
 * A backup opened to be added. `notEncrypted`: it is not encrypted, although its storage
 * location is: written before the storage location got its key, or put there by someone who
 * can write to it and does not have the key. Nothing tells the two apart, so the user is
 * asked before it is added.
 */
export type BackupToAdd = OpenedEnvelope & { notEncrypted?: true };

/**
 * One backup of a storage location opened to be added (`openLocationBackup`), saying when it
 * is not encrypted although its storage location is: this device uses encryption
 * (`encryptedHere`), or a key check lies there (also one that cannot be read). Not by the key
 * check alone: who can write there can take it away. Nor by a key kept on this device: it
 * stays when encryption is switched off here. Rejects when the key check cannot be asked for.
 */
export async function openBackupToAdd(
  locations: readonly OpenedLocation[],
  request: BackupRequest,
  code: unknown,
  loadKey: () => Promise<CryptoKey | undefined>,
  encryptedHere: boolean,
): Promise<BackupToAdd> {
  const opened = await openLocationBackup(locations, request, code, loadKey);
  if (!('data' in opened) || opened.encrypted) return opened;
  const location = locations.find((each) => each.place === request.place);
  const encryptedThere = async () =>
    location !== undefined &&
    'store' in location &&
    keyCheckThere(await location.store.get(KEY_CHECK)) !== 'none';
  return encryptedHere || (await encryptedThere()) ? { ...opened, notEncrypted: true } : opened;
}
