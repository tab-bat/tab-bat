/**
 * "Forget this storage location …" and "Forget all storage locations …" (#172), in the
 * background: the one place that writes the sync status, so that a round running meanwhile
 * does not write a forgotten storage location back. What is removed is decided in
 * `src/lib/sync/forget.ts`; nothing in the storage location itself and nothing of the lists
 * here is touched.
 */
import { accessToGiveBack, neededAccess } from '../permissions';
import { editValue, serverSetting, syncSetting, syncStatusSetting, syncTargets } from '../settings';
import {
  forgetInServer,
  forgetInStatus,
  forgetInSync,
  forgottenOrigins,
  isForgetPlace,
  knownPlaces,
  type ForgetPlace,
} from '../sync/forget';
import { settingsSent } from './settings-sync';
import type { SyncEngine } from './sync-engine';

export interface ForgetRequest {
  places: readonly ForgetPlace[];
  /** Also the key on this device: only with the last storage location ("Forget all"). */
  key?: boolean;
}

export interface ForgetDeps {
  /** Not there while the background starts: nothing runs then that could write back. */
  engine: Pick<SyncEngine, 'forgetting' | 'forgotten'> | undefined;
  /** Whether a local folder is kept on this device (its handle). */
  folderKept(): Promise<boolean>;
  clearFolder(): Promise<void>;
  /** The storage key and its key check on this device. */
  clearKey(): Promise<void>;
  /** Whether the page search is on: its access to all pages stays. */
  pageText(): Promise<boolean>;
  /** Everything granted, as `grantedAccess` gives it. */
  granted(): Promise<string[]>;
  remove(entry: string): Promise<unknown>;
  /** The origins of the manifest: the browser does not take them back. */
  fixed: readonly string[];
  firefox: boolean;
  log(kind: string, data?: Record<string, unknown>): void;
}

/**
 * The request as the settings page sent it, checked: storage locations named once each. None
 * only with the key: the last one was forgotten on its own, and the key is to go now.
 */
export function forgetRequestOf(message: { places?: unknown; key?: unknown }): ForgetRequest {
  const places = Array.isArray(message.places) ? message.places.filter(isForgetPlace) : [];
  const key = message.key === true;
  if (places.length === 0 && !key) throw new Error('no-place');
  return { places: [...new Set(places)], key };
}

/**
 * Forgets storage locations on this device: their settings first (nothing uses them from
 * then on), then what the status says of them, the local folder's handle, the key when asked
 * for, the access the browser gave for their addresses, and last what the lists' records know
 * of them. A stop in between leaves the rest for "Forget" once more; nothing is lost by it.
 */
export async function forgetPlaces(request: ForgetRequest, deps: ForgetDeps): Promise<void> {
  const { places } = request;
  const sync = await syncSetting.getValue();
  const server = await serverSetting.getValue();
  // ignore: not known whether a folder is kept: counted as kept, so that forgetting it runs.
  const folderKept = await deps.folderKept().catch(() => true);
  // The key goes only with the last storage location: the others still need it.
  if (request.key && knownPlaces(sync, server, folderKept).some((p) => !places.includes(p))) {
    throw new Error('places-left');
  }
  // None left already (each forgotten on its own): only the key goes.
  if (places.length === 0) {
    await deps.clearKey();
    deps.log('sync-forgotten', { places: [], key: true });
    return;
  }
  const origins = forgottenOrigins(sync, server, places);
  deps.engine?.forgetting(places);
  const syncAfter = await editValue(syncSetting, (now) => forgetInSync(now, places));
  const serverAfter = await editValue(serverSetting, (now) => forgetInServer(now, places));
  const noneLeft =
    knownPlaces(syncAfter, serverAfter, folderKept && !places.includes('local')).length === 0;
  await editValue(syncStatusSetting, (now) => forgetInStatus(now, places, noneLeft));
  // What was sent there says nothing about a storage location set up in its place.
  await editValue(settingsSent, (now) =>
    Object.fromEntries(Object.entries(now).filter(([id]) => !places.some((p) => p === id))),
  );
  if (places.includes('local')) await deps.clearFolder();
  if (request.key) await deps.clearKey();
  // What nothing needs any more goes back; the access keeper does the same for a storage
  // location that was switched on, this also for one switched off or never connected.
  const needed = neededAccess(
    syncTargets(syncAfter).includes('webdav') ? syncAfter.url : undefined,
    serverAfter.server && serverAfter.server.enabled !== false ? serverAfter.server.url : undefined,
    await deps.pageText(),
    deps.firefox,
  );
  for (const entry of accessToGiveBack(
    origins,
    await deps.granted(),
    needed,
    deps.firefox,
    deps.fixed,
  )) {
    // ignore: not given back: the access keeper drops it when the next browser session starts.
    await deps.remove(entry).catch(() => undefined);
  }
  await deps.engine?.forgotten(places);
  deps.log('sync-forgotten', { places: [...places], key: request.key === true });
}
