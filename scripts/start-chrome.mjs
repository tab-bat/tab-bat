// Starts Chrome for Testing with the production build loaded like a normal installation.
//
// Unlike `npm run dev:chrome`, the extension is present from the very start of the browser, so
// browser start (auto-open), session restore and recognition after a restart behave as
// they will for users. The profile in .chrome-profile-real persists between starts.
import { Browser, computeExecutablePath } from '@puppeteer/browsers';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const browsersDir = resolve('.browsers');
const chromeDir = resolve(browsersDir, 'chrome');
const extensionDir = resolve('.output/chrome-mv3');
const profileDir = resolve('.chrome-profile-real');
const DEBUG_PORT = 9230;

if (!existsSync(chromeDir)) {
  console.error('Chrome for Testing is missing. Run `npm run browsers:install` first.');
  process.exit(1);
}
if (!existsSync(extensionDir)) {
  console.error('Build is missing. Run `npm run build:chrome` first.');
  process.exit(1);
}

if (await isRunning()) {
  console.error('The test Chrome is still running. Please close all its windows first.');
  process.exit(1);
}

// Chrome keeps running the service worker of an unpacked extension from its own storage,
// even after a restart and a version change, so a new build would not take effect.
// Deleting that storage makes Chrome load the current build. It only affects this test
// profile (and drops service workers of websites visited in it).
rmSync(resolve(profileDir, 'Default', 'Service Worker'), { recursive: true, force: true });

const buildId = readdirSync(chromeDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
  .map((entry) => entry.name.slice(entry.name.indexOf('-') + 1))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  .at(-1);
const chrome = computeExecutablePath({ cacheDir: browsersDir, browser: Browser.CHROME, buildId });

const child = spawn(
  chrome,
  [
    `--user-data-dir=${profileDir}`,
    `--load-extension=${extensionDir}`,
    `--disable-extensions-except=${extensionDir}`,
    // Restore the previous session, like most people's everyday Chrome.
    '--restore-last-session',
    '--no-first-run',
    '--no-default-browser-check',
    // Lets tools inspect the test browser. It only listens on localhost.
    `--remote-debugging-port=${DEBUG_PORT}`,
  ],
  { detached: true, stdio: 'ignore' },
);
child.unref();
console.log(`Chrome for Testing started (profile: ${profileDir}).`);
console.log('After code changes: close the browser, run `npm run start:chrome` again.');

/** The test Chrome answers on its debugging port while it is running. */
async function isRunning() {
  try {
    await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`, {
      signal: AbortSignal.timeout(1000),
    });
    return true;
  } catch {
    return false;
  }
}
