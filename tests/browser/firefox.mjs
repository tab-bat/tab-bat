// The test Firefox from `.browsers/firefox`, headless, driven by puppeteer over WebDriver
// BiDi, with the Firefox build of the extension loaded as a temporary add-on. Everything a
// test reads goes through an extension page, as in Chrome (`Session` in lib.mjs).
//
// What Firefox needs for that, all for this test profile only:
// - `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`: without it WebDriver BiDi refuses to open a
//   `moz-extension://` page ("not allowed in this context").
// - A fixed internal id (`extensions.webextensions.uuids`): the address of the extension's
//   pages, and with it its IndexedDB, stays the same after a restart.
// - A temporary add-on is removed when Firefox quits; it is installed again after each start.
//   `keepStorageOnUninstall` and `keepUuidOnUninstall` keep its data and id meanwhile, as
//   `web-ext run` does when it reloads an add-on.
// - Access to private windows, which Firefox gives an add-on only when the user allows it:
//   written into the profile's `extension-preferences.json` before the first start.
import { Browser, computeExecutablePath } from '@puppeteer/browsers';
import puppeteer from 'puppeteer-core';
import { cpSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, Session, tempDir, waitFor } from './lib.mjs';

const GECKO_ID = 'tab-bat@tab-bat';
/** The extension's internal id in the test profile: any fixed UUID. */
const UUID = '6ab0b0e1-7e57-4b0b-8a7b-000000000001';
export const FIREFOX_BUILD = join(ROOT, '.output', 'firefox-mv3');

/** The newest test Firefox in `.browsers/firefox`, or undefined if there is none. */
export function firefoxPath() {
  const cacheDir = join(ROOT, '.browsers');
  const dir = join(cacheDir, 'firefox');
  if (!existsSync(dir)) return undefined;
  // Folders are named "<platform>-<buildId>", for example "win64-stable_159.0.1".
  const buildId = readdirSync(dir)
    .filter((name) => !name.startsWith('.'))
    .map((name) => name.slice(name.indexOf('-') + 1))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .at(-1);
  if (!buildId) return undefined;
  const exe = computeExecutablePath({ cacheDir, browser: Browser.FIREFOX, buildId });
  return existsSync(exe) ? exe : undefined;
}

/**
 * Why the Firefox flow is skipped, or false to run it. Without a test Firefox it is skipped
 * on a developer's machine, with the reason; on CI (`CI` set, as GitHub Actions does) it is
 * not skipped and fails at its first step, so that a failed download or a changed layout of
 * `.browsers/` never turns the only Firefox test off behind a green run.
 */
export function firefoxSkip(path = firefoxPath(), env = process.env) {
  if (path || env.CI) return false;
  return 'no test Firefox: npm run browsers:install';
}

/** The test Firefox, or an error that says what is missing (on CI the flow must run). */
export function requireFirefox(path = firefoxPath()) {
  if (path) return path;
  throw new Error(
    'No test Firefox in .browsers/firefox, and CI is set: the Firefox flow must not be skipped here. Run `npm run browsers:install` before the browser tests.',
  );
}

/** A copy of the Firefox build, so that a build during the run does not change it. */
export function firefoxExtensionCopy() {
  if (!existsSync(join(FIREFOX_BUILD, 'manifest.json')))
    throw new Error('No Firefox build: run `npx wxt build -b firefox` first.');
  const dir = join(tempDir('ext'), 'firefox-mv3');
  cpSync(FIREFOX_BUILD, dir, { recursive: true });
  return dir;
}

/** A new profile for the test Firefox in which the extension may run in private windows. */
export function firefoxProfile() {
  const profile = tempDir('firefox');
  writeFileSync(
    join(profile, 'extension-preferences.json'),
    JSON.stringify({
      [GECKO_ID]: { permissions: ['internal:privateBrowsingAllowed'], origins: [] },
    }),
  );
  return profile;
}

/**
 * Starts the test Firefox with a profile and installs the extension. `startPage` is the page
 * of the window Firefox starts with (puppeteer's default: `about:blank`).
 */
export async function launchFirefox({ profile, extension, startPage }) {
  const browser = await puppeteer.launch({
    browser: 'firefox',
    executablePath: firefoxPath(),
    headless: true,
    args: startPage ? [startPage] : [],
    userDataDir: profile,
    protocolTimeout: 60000,
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
    extraPrefsFirefox: {
      'extensions.webextensions.uuids': JSON.stringify({ [GECKO_ID]: UUID }),
      'extensions.webextensions.keepStorageOnUninstall': true,
      'extensions.webextensions.keepUuidOnUninstall': true,
      'intl.locale.requested': 'de',
    },
  });
  const session = new FirefoxSession(browser);
  try {
    const id = await browser.installExtension(extension);
    if (id !== GECKO_ID) throw new Error(`Installed as ${id}, not ${GECKO_ID}`);
  } catch (error) {
    await session.close();
    throw error;
  }
  return session;
}

class FirefoxSession extends Session {
  constructor(browser) {
    super(browser, undefined, UUID);
    this.base = `moz-extension://${UUID}`;
  }

  /**
   * Firefox loads an extension page in another process and does not tell WebDriver BiDi
   * that the navigation ended: the page is asked until it answers from that address.
   */
  async extensionPage(path) {
    const page = await this.browser.newPage();
    const url = `${this.base}/${path}`;
    // ignore: the end of this navigation is never reported; the wait below sees it.
    page.goto(url, { timeout: 0 }).catch(() => undefined);
    const loaded = await waitFor(
      () =>
        page.evaluate(
          (u) => location.href === u && document.readyState === 'complete' && 'browser' in window,
          url,
        ),
      { timeout: 15000, every: 100, soft: true },
    );
    if (!loaded) throw new Error(`${url} did not load`);
    return page;
  }
}
