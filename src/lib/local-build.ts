import { isRecord } from './guards';
import { getTreeWindowId, showTreeWindow } from './tree-window';

/**
 * Only for the local build that `npm run install:chrome` puts into a folder for the everyday
 * Chrome: Tab-Bat updates itself when a newer build lands in that folder. The install script
 * writes `local-build.json` last, so a changed file means the whole build is there.
 */
const BUILD_FILE = '/local-build.json';
const CHECK_INTERVAL_MS = 3000;

/** Set before reloading, so that the tree window comes back if it was open. */
const reopenTreeWindow = storage.defineItem<boolean>('local:reopenTreeWindowAfterUpdate', {
  fallback: false,
});

/** The build in the folder: when it was built and its version, or undefined if none. */
async function readBuild(): Promise<{ builtAt: string; version: unknown } | undefined> {
  try {
    const response = await fetch(browser.runtime.getURL(BUILD_FILE as '/'), { cache: 'no-store' });
    const data: unknown = await response.json();
    if (!isRecord(data) || typeof data.builtAt !== 'string') return undefined;
    return { builtAt: data.builtAt, version: data.version };
  } catch {
    // ignore: no build file: not a local build.
    return undefined;
  }
}

/**
 * Checks every few seconds whether the build in the folder changed, and if so updates as a
 * store update does: `update` makes the backup before the update and then reloads the
 * extension. The checks run while the service worker runs, which it does while the tree
 * window is open; otherwise the next start of the service worker picks up the update (and
 * the copy the database's upgrade keeps, if the new build raises it, is all there is).
 */
export function watchLocalBuild(update: (version: unknown) => Promise<void>): void {
  let current: string | undefined;
  const check = async () => {
    const build = await readBuild();
    if (build === undefined) return;
    if (current === undefined) {
      current = build.builtAt;
    } else if (build.builtAt !== current) {
      await reopenTreeWindow.setValue((await getTreeWindowId()) !== null);
      await update(build.version);
    }
  };
  void check();
  setInterval(() => void check(), CHECK_INTERVAL_MS);
}

/** After an update: opens the tree window again if it was open before. */
export async function reopenAfterLocalUpdate(): Promise<void> {
  if (!(await reopenTreeWindow.getValue())) return;
  await reopenTreeWindow.setValue(false);
  await showTreeWindow();
}
