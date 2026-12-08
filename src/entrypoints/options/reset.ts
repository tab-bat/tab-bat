/**
 * Setting settings back to their defaults from the settings page, and giving back the access
 * a setting switched off no longer needs, as its own switch does. One way for both: a
 * section's own reset and Advanced → Reset settings.
 */
import { neededOrigins, pageTextAccess, requestQuietly } from '@/lib/permissions';
import { accessGivenBack, changesToDefault, type AccessGivenBack } from '@/lib/section-reset';
import {
  resettableValues,
  resetToDefaults,
  serverSetting,
  syncSetting,
  syncTargets,
  type ResettableKey,
} from '@/lib/settings';

/** The addresses the storage locations and the server in use need access to. */
export async function syncOrigins(): Promise<string[]> {
  const [sync, rooms] = await Promise.all([syncSetting.getValue(), serverSetting.getValue()]);
  const server = rooms.server && rooms.server.enabled !== false ? rooms.server.url : undefined;
  return neededOrigins(syncTargets(sync).includes('webdav') ? sync.url : undefined, server, false);
}

/**
 * All pages and `scripting` go back, once the page search is off. The storage locations and
 * the server keep their own access: asked for first, in the same click (granted at once, as
 * the browser holds it), so that taking back all pages does not take theirs along. `origins`
 * is a plain array: Chrome refuses a Svelte state proxy.
 */
export async function givePageTextBack(origins: readonly string[]): Promise<void> {
  await requestQuietly((access) => browser.permissions.request(access), {
    origins: [...origins],
  });
  const fixed = browser.runtime.getManifest().permissions ?? [];
  // ignore: not removed: the access stays until it is switched off again.
  await browser.permissions.remove(pageTextAccess(fixed)).catch(() => false);
}

/** The right to downloads goes back, once the backup into the download folder is off. */
export async function giveDownloadsBack(): Promise<void> {
  // ignore: not removed: the access stays, no download is made while off.
  await browser.permissions.remove({ permissions: ['downloads'] }).catch(() => false);
}

async function giveBack(access: AccessGivenBack): Promise<void> {
  if (access === 'page-text') await givePageTextBack(await syncOrigins());
  else await giveDownloadsBack();
}

/**
 * Sets these settings back to their defaults in one write, then gives back the access of
 * those it switched off. Called right in the click that confirmed it (the request that keeps
 * the storage locations' access needs it in Chrome). The values read first only decide what
 * access goes back: whatever they were, the settings are at their defaults afterwards, and
 * access of a setting that is off is not needed.
 */
export async function resetSettings(keys: readonly ResettableKey[]): Promise<void> {
  const changes = changesToDefault(keys, await resettableValues(keys));
  await resetToDefaults(keys);
  for (const access of accessGivenBack(changes)) await giveBack(access);
}
