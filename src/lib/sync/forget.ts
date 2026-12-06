/**
 * Forgetting a storage location on this device (#172): what of it is removed from the
 * settings and the sync status. Nothing in the storage location itself is touched, and
 * nothing of the lists here: connecting again later works as on a new device (the address,
 * then the key). The key is not part of a storage location (one key for all of them); it is
 * removed only when asked for, with the last one.
 */
import {
  connectedTargets,
  syncSetting,
  type ServerConfig,
  type SyncSettings,
  type SyncStatus,
  type SyncTarget,
} from '../settings';
import { neededOrigins } from '../permissions';

/** A storage location as this device knows it. */
export type ForgetPlace = SyncTarget | 'server';

export const FORGET_PLACES: readonly ForgetPlace[] = ['webdav', 'local', 'server'];

export function isForgetPlace(value: unknown): value is ForgetPlace {
  return typeof value === 'string' && (FORGET_PLACES as readonly string[]).includes(value);
}

/**
 * The storage locations this device knows something of: set up (switched on or off), or with
 * an address, a login or a folder kept for them. Each can be forgotten.
 */
export function knownPlaces(
  sync: SyncSettings,
  server: ServerConfig,
  folderKept: boolean,
): ForgetPlace[] {
  const connected = connectedTargets(sync);
  const known: ForgetPlace[] = [];
  if (
    connected.includes('webdav') ||
    sync.webdav === true ||
    sync.url ||
    sync.user ||
    sync.password
  ) {
    known.push('webdav');
  }
  if (connected.includes('local') || sync.local === true || folderKept) known.push('local');
  if (server.server) known.push('server');
  return known;
}

/** The storage locations set up in these settings: the ones a round may go to once switched on. */
export function placesSetUp(sync: SyncSettings, server: ServerConfig): ForgetPlace[] {
  return [...connectedTargets(sync), ...(server.server ? (['server'] as const) : [])];
}

/**
 * The settings of the storage locations without the forgotten ones: WebDAV's address and
 * login, the switches, and each in the list of those set up. The folder name inside them
 * goes back to its default once neither WebDAV nor a local folder is left (both use it). This
 * device's name and the kind of encryption stay: they are not of a storage location.
 */
export function forgetInSync(settings: SyncSettings, places: readonly ForgetPlace[]): SyncSettings {
  const files = places.filter((place): place is SyncTarget => place !== 'server');
  if (files.length === 0) return settings;
  const connected = connectedTargets(settings).filter((target) => !files.includes(target));
  const next: SyncSettings = {
    ...settings,
    connected,
    // The one connected last, else none (before 0.28.1 the only one).
    target: files.includes(settings.target as SyncTarget)
      ? (connected.at(-1) ?? 'off')
      : settings.target,
  };
  if (files.includes('webdav')) {
    next.url = '';
    next.user = '';
    next.password = '';
    delete next.webdav;
  }
  if (files.includes('local')) delete next.local;
  if (connected.length === 0) next.folder = syncSetting.fallback.folder;
  return next;
}

/** The server's settings without it, when it is forgotten. */
export function forgetInServer(config: ServerConfig, places: readonly ForgetPlace[]): ServerConfig {
  if (!places.includes('server') || !config.server) return config;
  const next = { ...config };
  delete next.server;
  return next;
}

/**
 * The sync status without what it says of the forgotten storage locations: their times,
 * their problems, and them in a round marked as running. With none left (`noneLeft`), the
 * status as a whole goes: its times and its problem were of those storage locations.
 */
export function forgetInStatus(
  status: SyncStatus,
  places: readonly ForgetPlace[],
  noneLeft: boolean,
): SyncStatus {
  if (noneLeft) return Object.keys(status).length === 0 ? status : {};
  return withoutPlaces(status, new Set(places));
}

/**
 * A change of the status without what it says of the given storage locations. For the sync
 * status as a whole and for what a round writes: a round that ran while a storage location
 * was forgotten must not write it back. The problem in the heading (`error`) follows when it
 * was one of theirs. Gives `change` itself when there is nothing of them in it.
 */
export function withoutPlaces<T extends Partial<SyncStatus>>(
  change: T,
  places: ReadonlySet<ForgetPlace>,
): T {
  if (places.size === 0) return change;
  const next: Partial<SyncStatus> = { ...change };
  let changed = false;
  if (
    change.places &&
    FORGET_PLACES.some((place) => places.has(place) && place in change.places!)
  ) {
    const kept = { ...change.places };
    for (const place of places) delete kept[place];
    next.places = kept;
    changed = true;
  }
  if (
    change.errors &&
    FORGET_PLACES.some((place) => places.has(place) && place in change.errors!)
  ) {
    const kept = { ...change.errors };
    let headingWasTheirs = false;
    for (const place of places) {
      if (!(place in kept)) continue;
      if (change.error !== undefined && change.error === kept[place]) headingWasTheirs = true;
      delete kept[place];
    }
    next.errors = kept;
    // The heading said a forgotten storage location's problem: it says the next one, if any.
    // Set to `undefined` rather than left out: a change is laid over the status as it is.
    if (headingWasTheirs) {
      const first = Object.values(kept)[0];
      next.error = first;
      if (first === undefined) next.failedAt = undefined;
    }
    changed = true;
  }
  if (change.syncing?.places.some((place) => places.has(place))) {
    const left = change.syncing.places.filter((place) => !places.has(place));
    next.syncing = left.length > 0 ? { ...change.syncing, places: left } : undefined;
    changed = true;
  }
  return changed ? (next as T) : change;
}

/**
 * The addresses whose access the browser gave for the forgotten storage locations, in both
 * forms of `accessFormsOf` (as `permissions.request` takes them). What is still needed is left
 * to `accessToGiveBack`.
 */
export function forgottenOrigins(
  sync: SyncSettings,
  server: ServerConfig,
  places: readonly ForgetPlace[],
): string[] {
  return [
    ...(places.includes('webdav') ? neededOrigins(sync.url, undefined, false) : []),
    ...(places.includes('server') ? neededOrigins(undefined, server.server?.url, false) : []),
  ];
}
