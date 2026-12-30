/**
 * One round of the sync, out of the sync engine so that it runs in a test:
 * the places are opened, each gets a backup a day, the lists are brought together with them,
 * and the status says how it went. The engine around it keeps the timing, the alarms and the
 * live connection to the server.
 */
import { errorForLog } from '../diagnostics';
import type { BackupData } from '../backup';
import { t } from '../i18n';
import { FileLog } from '../lists/event-log';
import { placeIdOf, type PlaceId } from '../lists/replica';
import {
  syncTargets,
  type PlaceStatus,
  type SyncSettings,
  type SyncStatus,
  type SyncTarget,
} from '../settings';
import { KEY_INCOMPLETE, LIST_LOCKED, PLACE_UNKNOWN } from '../sync/badge';
import { inFolder, KEY_CHECK, keyCheckThere, parseKeyCheck } from '../sync/connect';
import { isUnknown, sealedThere } from '../sync/place-sealed';
import { backupOfPart, backupPartName } from '../sync/backup-envelope';
import {
  encodeEnvelope,
  keyMatches,
  splitEnvelopeText,
  type MachineInfo,
  type OwnMachine,
} from '../sync/format';
import { putFitting } from '../sync/split';
import { within, type SyncStore } from '../sync/store';
import { BACKUPS_KEPT } from '../limits';
import type { ListPlace, ListSync } from './list-sync';
import type { RemoteTree } from './sync-engine';

/** A backup a day into every place. */
export const BACKUP_EVERY_MS = 24 * 60 * 60 * 1000;

/** The key check kept on this device (0.28.1). */
export interface KeyChecks {
  load(): Promise<string | undefined>;
  save(text: string): Promise<void>;
}

/**
 * Whether the key the round holds still fits the key check in a target. Decided from that
 * key, never from the text kept here alone: the key here may have been replaced since the
 * round loaded it, and the text kept here then belongs to the new key, not to the round's.
 */
export async function keyStillFits(
  store: SyncStore,
  folder: string,
  key: CryptoKey,
  checks: KeyChecks,
): Promise<boolean> {
  return fitsCheck(await store.get(inFolder(folder, KEY_CHECK)), key, checks);
}

/** The same from what the target's key check file says (`undefined`: no such file). */
async function fitsCheck(
  text: string | undefined,
  key: CryptoKey,
  checks: KeyChecks,
): Promise<boolean> {
  const there = keyCheckThere(text);
  if (there === 'none') return true;
  // One there but not readable (an empty file too) is not this key's: nothing is written.
  const fits = there !== 'unreadable' && (await keyMatches(key, there));
  // Set up before 0.28.1, the check was not kept here yet. Only then: one kept here may be
  // of a key that replaced the round's meanwhile, and is not written over.
  if (fits && text !== undefined && (await checks.load()) === undefined) await checks.save(text);
  return fits;
}

/**
 * What keeps the round from writing into a place, if anything: with a key, a key check there
 * it does not fit ('key-changed'); without one (no encryption here), any key check there: the
 * place is encrypted for the other devices and gets no plain text ('place-encrypted'). With no
 * key check there, encrypted files that the key here does not open (`PLACE_UNKNOWN`): the
 * check is missing, and what goes out would lie among files of another key. Without a key,
 * one plain file the devices share says that the place is used so; what cannot be read (this
 * device's own first round, stopped) does not hold it up.
 */
export async function placeKeyProblem(
  store: SyncStore,
  folder: string,
  key: CryptoKey | undefined,
  checks: KeyChecks,
): Promise<'key-changed' | 'place-encrypted' | typeof PLACE_UNKNOWN | undefined> {
  const text = await store.get(inFolder(folder, KEY_CHECK));
  if (key && !(await fitsCheck(text, key, checks))) return 'key-changed';
  const there = keyCheckThere(text);
  if (!key) {
    if (there !== 'none') return 'place-encrypted';
    const files = await sealedThere(store, folder, undefined, { plainCounts: true });
    return files === 'other' ? PLACE_UNKNOWN : undefined;
  }
  if (there !== 'none') return undefined;
  return isUnknown(await sealedThere(store, folder, key)) ? PLACE_UNKNOWN : undefined;
}

/**
 * Whether the key on this device lacks a key check that fits it. Looked at after the places,
 * as one of them may have given it (`keyStillFits`); the key and its check as they are now, as
 * both may have been replaced since the round began.
 */
export async function keyIncomplete(
  loadKey: () => Promise<CryptoKey | undefined>,
  checks: KeyChecks,
): Promise<boolean> {
  const check = parseKeyCheck(await checks.load());
  const key = await loadKey();
  return key !== undefined && !(check && (await keyMatches(key, check)));
}

/**
 * A backup into a place's folder for this device; the oldest beyond `BACKUPS_KEPT` go, with
 * their parts. One too large for the place goes in parts beside it (`sync/split.ts`), the
 * file of its name last. Then go the parts it no longer names (it was written again under its
 * name), and parts that belong to no backup kept (left by a stop).
 */
export async function uploadBackup(
  dav: SyncStore,
  dir: string,
  backup: BackupData,
  machine: MachineInfo,
  key: CryptoKey | undefined,
): Promise<void> {
  await dav.makeFolders(dir);
  const file = `${new Date(backup.createdAt).toISOString().replace(/[:.]/g, '-')}.json`;
  const digests = await putFitting(
    dav,
    `${dir}/${file}`,
    await encodeEnvelope(backup, { kind: 'backup', machine, key }),
    {
      partPath: (index, digest) => `${dir}/${backupPartName(file, index, digest)}`,
      head: splitEnvelopeText,
    },
  );
  const named = new Set(
    (digests ?? []).map((digest, index) => backupPartName(file, index, digest)),
  );
  const names = (await dav.list(dir))
    .filter((entry) => !entry.folder && entry.name.endsWith('.json'))
    .map((entry) => entry.name);
  const backups = names.filter((name) => backupOfPart(name) === undefined).sort();
  const kept = new Set(backups.slice(-BACKUPS_KEPT));
  const old = [
    ...backups.slice(0, -BACKUPS_KEPT),
    ...names.filter((name) => {
      const of = backupOfPart(name);
      return of !== undefined && (!kept.has(of) || (of === file && !named.has(name)));
    }),
  ];
  for (const name of old) await dav.delete(`${dir}/${name}`);
}

export interface RoundDeps {
  /** The Tab-Bat server as a place, when one is connected; throws when not reachable. */
  serverPlace(): Promise<ListPlace | undefined>;
  /** The live connection follows the server place. */
  live?(server: ListPlace | undefined): void;
  /** The sync key on this device. */
  loadKey(): Promise<CryptoKey | undefined>;
  checks: KeyChecks;
  /**
   * A place that has not followed the key here yet does so now (`followPlace`): the settings
   * were closed, or it was away, when the key was changed. Nothing to do for any other.
   */
  followKey(place: SyncTarget | 'server', store: SyncStore, folder: string): Promise<void>;
  /** A target as set in the settings, or why it cannot be used right now. */
  openStore(
    settings: SyncSettings,
    target: SyncTarget,
  ): Promise<{ store: SyncStore; folder: string } | { error: string }>;
  /** This device as the others see it. */
  machine(settings: SyncSettings): Promise<OwnMachine>;
  status(): Promise<SyncStatus>;
  setStatus(change: Partial<SyncStatus>): Promise<void>;
  /** A backup of everything, private lists sealed. */
  backup(): Promise<BackupData>;
  /** Requests to join in a target: a notice once each. */
  noticeJoinRequests(store: SyncStore, folder: string): Promise<void>;
  /** The settings that go along; `device`: this device's name, written with what changed here. */
  syncSettings(
    store: SyncStore,
    path: string,
    key: CryptoKey | undefined,
    device: string,
    place: string,
  ): Promise<void>;
  lists: ListSync;
  /** The read-only lists as this round read them, for the views. */
  onRemotes(remotes: RemoteTree[]): void;
  log(kind: string, data?: Record<string, unknown>): void;
  now(): number;
  /**
   * A place's own part of the round worked (opened, its key fits, its backup step done):
   * what waits for it alone may run now, before the other places. Also said for a place whose
   * key was changed elsewhere: the round writes nothing more there, but this device's own
   * backups there are still sealed with the key it has, and taking a list out of them (written
   * back with that key) must not wait for the new key, which no longer opens them. Must not
   * throw.
   */
  placeReady?(place: SyncTarget | 'server'): Promise<void>;
}

/** How a round ended: done, nothing to do, or sync is off (no place at all). */
export type RoundResult = 'done' | 'skipped' | 'off';

/**
 * One round. `quick` (live with the server) leaves the other places for the next full
 * one. `progress.stage` says where it is, so that a problem says which step and place it
 * was (0.37.1).
 */
export async function syncRound(
  deps: RoundDeps,
  settings: SyncSettings,
  quick = false,
  progress: { stage: string } = { stage: '' },
): Promise<RoundResult> {
  const { lists, log } = deps;
  const targets = quick ? [] : syncTargets(settings);
  progress.stage = 'server';
  // Not reachable: the other places go on without it.
  const serverError: { message?: string } = {};
  const server = await deps.serverPlace().catch((error: unknown) => {
    serverError.message = error instanceof Error ? error.message : String(error);
    return undefined;
  });
  deps.live?.(server);
  // Quick, but no server (any more): nothing to do until the next full round.
  if (quick && !server) return 'skipped';
  // Only the server, and it cannot be used now: said, and nothing else to do.
  if (targets.length === 0 && !server && serverError.message) {
    const failedAt = deps.now();
    const current = await deps.status();
    await deps.setStatus({
      error: serverError.message,
      errors: { server: serverError.message },
      failedAt,
      places: { ...current.places, server: { ...current.places?.server, failedAt } },
    });
    return 'skipped';
  }
  // Switched off: the other computers are no longer shown.
  if (targets.length === 0 && !server) return 'off';
  const key = settings.encryption === 'none' ? undefined : await deps.loadKey();
  if (settings.encryption !== 'none' && !key) {
    await deps.setStatus({ error: 'no-key', errors: {}, failedAt: deps.now() });
    return 'skipped';
  }
  const errors: NonNullable<SyncStatus['errors']> = {};
  if (serverError.message) errors.server = serverError.message;
  const stores: { target: SyncTarget; store: SyncStore; folder: string }[] = [];
  for (const target of targets) {
    progress.stage = `open ${target}`;
    // A place that cannot be reached stops only itself, not the others (0.37.1).
    const opened = await deps.openStore(settings, target).catch((error: unknown) => ({
      error: error instanceof Error ? error.message : String(error),
      kind: errorForLog(error),
    }));
    if ('error' in opened) {
      errors[target] = opened.error;
      // A reason this code gave (`no-folder`) or the kind of an error, never its text.
      log('sync-place-error', {
        place: target,
        message: 'kind' in opened ? opened.kind : opened.error,
      });
    } else stores.push({ target, ...opened });
  }

  progress.stage = 'device';
  const machine = await deps.machine(settings);
  const id = machine.id;

  // The lists, and a backup a day into every place.
  const current = await deps.status();
  const writtenAt = deps.now();
  // A backup a day into every place, the server too (0.37.4); made once, when one is due.
  const placeStatus: Partial<Record<SyncTarget | 'server', PlaceStatus>> = {
    ...(current.places ?? {}),
  };
  const backupDue = (place: SyncTarget | 'server') => {
    // Before 0.37.4 there was one time for all file places.
    const last =
      placeStatus[place]?.lastBackup ?? (place === 'server' ? undefined : current.lastBackup);
    return !last || writtenAt - last >= BACKUP_EVERY_MS;
  };
  progress.stage = 'backup';
  let made: BackupData | undefined;
  const backupNow = async () => (made ??= await deps.backup());
  let backedUp = false;
  const places: ListPlace[] = [];
  /**
   * One step of a place besides the lists (its backup, the join requests, the settings): one
   * that fails is said and logged, and the place still takes part in the list sync. A backup
   * too large for the place would otherwise keep the lists from it in every round, and on a
   * full server the tidying up that frees space would never run.
   */
  const aside = async (
    place: SyncTarget | 'server',
    step: string,
    work: () => Promise<void>,
  ): Promise<void> => {
    try {
      await work();
    } catch (error) {
      // The text for the screen; the log gets its kind only: a WebDAV error names the folder
      // the user chose and a status text the server chose.
      errors[place] ??= error instanceof Error ? error.message : String(error);
      log('sync-step-error', { place, step, message: errorForLog(error) });
    }
  };
  /**
   * A place's own part worked (or its key changed elsewhere, see `placeReady`): what waits for
   * it alone runs, also when a later one is slow.
   */
  const ready = async (place: SyncTarget | 'server'): Promise<void> => {
    // ignore: what waits for it is tried again after the round and with the next one.
    await deps.placeReady?.(place).catch(() => undefined);
  };
  for (const { target, store, folder } of stores) {
    progress.stage = target;
    try {
      // The key was changed elsewhere: nothing more with the old one; encrypted there and
      // none here: no plain text. Not known (the check cannot be read): the place is left
      // out of this round.
      if (key) await deps.followKey(target, store, folder);
      const problem = await placeKeyProblem(store, folder, key, deps.checks);
      if (problem) {
        errors[target] = problem;
        if (problem === 'key-changed') await ready(target);
        continue;
      }
    } catch (error) {
      errors[target] = error instanceof Error ? error.message : String(error);
      continue;
    }
    if (backupDue(target)) {
      progress.stage = `backup ${target}`;
      await aside(target, 'backup', async () => {
        // Backups of each device in a folder of their own (0.35.2; before in `<device>/backups`).
        await uploadBackup(store, `${folder}/backups/${id}`, await backupNow(), machine, key);
        placeStatus[target] = { ...placeStatus[target], lastBackup: writtenAt };
        backedUp = true;
      });
    }
    progress.stage = target;
    await aside(target, 'joins', () => deps.noticeJoinRequests(store, folder));
    await aside(target, 'settings', () =>
      deps.syncSettings(store, `${folder}/settings.json`, key, machine.name, target),
    );
    const inside = within(store, folder);
    places.push({ id: placeIdOf(target), store: inside, log: new FileLog(inside) });
    await ready(target);
  }
  if (server) {
    let fits = false;
    try {
      if (key) await deps.followKey('server', server.store, '');
      const problem = await placeKeyProblem(server.store, '', key, deps.checks);
      fits = problem === undefined;
      if (problem) errors.server = problem;
      if (problem === 'key-changed') await ready('server');
    } catch (error) {
      errors.server = error instanceof Error ? error.message : String(error);
    }
    if (fits) {
      if (backupDue('server')) {
        progress.stage = 'backup server';
        await aside('server', 'backup', async () => {
          await uploadBackup(server.store, `backups/${id}`, await backupNow(), machine, key);
          placeStatus.server = { ...placeStatus.server, lastBackup: writtenAt };
          backedUp = true;
        });
      }
      places.push(server);
      await ready('server');
    }
  }
  // Said only once every place was asked: one not reached may have what is missing here.
  const allAsked =
    !quick &&
    serverError.message === undefined &&
    places.length === targets.length + (server ? 1 : 0);
  if (key && (await keyIncomplete(deps.loadKey, deps.checks))) {
    const said = allAsked ? KEY_INCOMPLETE : current.errors?.key;
    if (said !== undefined) errors.key = said;
  }
  let read = false;
  progress.stage = 'lists';
  try {
    // Every place set up, also one left out of this round (quick, or not reachable): what
    // it lacks is kept for it.
    // The server counts when it is on and allowed: there, or not reachable right now.
    const configured: PlaceId[] = [
      ...syncTargets(settings),
      ...(server || serverError.message !== undefined ? (['server'] as const) : []),
    ].map(placeIdOf);
    await lists.round(places, key, machine, configured);
    read = places.length > 0;
    // A locked list is skipped without an error of its own: said, since only the user gets
    // past it (its key entered), on a line of its own before the lists' other problems, which
    // it does not hide. Not for one set to "Not loaded" here: the user chose to do without it
    // on this device.
    if (lists.lockedLoaded().length > 0) errors.locked = LIST_LOCKED;
    // Packs that wait (a gap, one that does not open): said, not hidden.
    if (lists.waiting().length > 0) errors.lists = t.background.listPacksWaiting;
    // A list that failed: said; the others went on.
    const [failed] = lists.listErrors().values();
    if (failed !== undefined) errors.lists ??= failed;
    // A place that failed: said with its name; the others went on.
    for (const [placeId, message] of lists.placeErrors()) {
      const target = placeId as SyncTarget | 'server';
      errors[target] ??= message;
    }
    // "Synced now" only for the places the lists' round got through with: one that failed
    // in it keeps the time of its last good round next to its error.
    const syncedAt = deps.now();
    for (const place of places) {
      if (lists.placeErrors().has(place.id)) continue;
      const placeId = place.id as SyncTarget | 'server';
      placeStatus[placeId] = { ...placeStatus[placeId], lastSync: syncedAt };
    }
  } catch (error) {
    errors.lists = error instanceof Error ? error.message : String(error);
    log('lists-error', { message: errorForLog(error) });
  }
  progress.stage = 'status';
  deps.onRemotes(lists.passive());
  const endedAt = deps.now();
  const failed = Object.keys(errors).length > 0;
  // Each problem of this round with its time, for "Last attempt failed at …".
  for (const place of Object.keys(errors)) {
    if (place === 'lists' || place === 'locked' || place === 'key') continue;
    const placeId = place as SyncTarget | 'server';
    placeStatus[placeId] = { ...placeStatus[placeId], failedAt: endedAt };
  }
  // A quick round goes to the server alone: the problems of the places it left out stay as
  // they are until a round that goes there says otherwise.
  if (quick) {
    for (const target of syncTargets(settings)) {
      const before = current.errors?.[target];
      if (before !== undefined) errors[target] ??= before;
    }
  }
  const firstError = Object.values(errors)[0];
  await deps.setStatus({
    ...(read ? { lastUpload: writtenAt } : {}),
    ...(backedUp ? { lastBackup: writtenAt } : {}),
    ...(read ? { lastFetch: deps.now() } : {}),
    error: firstError,
    errors,
    ...(failed ? { failedAt: endedAt } : {}),
    places: placeStatus,
  });
  return 'done';
}
