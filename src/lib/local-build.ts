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

async function readBuildId(): Promise<string | undefined> {
  try {
    const response = await fetch(browser.runtime.getURL(BUILD_FILE as '/'), { cache: 'no-store' });
    const data = (await response.json()) as { builtAt?: string };
    return data.builtAt;
  } catch {
    // ignore: no build file: not a local build.
    return undefined;
  }
}

/**
 * Checks every few seconds whether the build in the folder changed, and reloads the
 * extension if so. The checks run while the service worker runs, which it does while the
 * tree window is open; otherwise the next start of the service worker picks up the update.
 */
export function watchLocalBuild(): void {
  let current: string | undefined;
  const check = async () => {
    const id = await readBuildId();
    if (id === undefined) return;
    if (current === undefined) {
      current = id;
    } else if (id !== current) {
      await reopenTreeWindow.setValue((await getTreeWindowId()) !== null);
      browser.runtime.reload();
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
