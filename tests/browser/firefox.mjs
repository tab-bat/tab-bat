/* global chrome, gBrowser, PrivateBrowsingUtils, SidebarController, Services, Ci -- code run in the extension pages and in Firefox's own windows */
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
//
// What BiDi reaches beyond the pages, through the same switch (`FirefoxSession.inChrome`):
// Firefox's own windows (`browser.xhtml`), where a script reads the menu on a page as it is
// shown, opens the menu of the tab strip and clicks an entry there, and opens the sidebar.
// A right-click on a page (`page.click(…, { button: 'right' })`) opens the real menu, headless
// too, and Firefox fires `menus.onShown`. A permission prompt cannot be answered; with
// `GRANT_WITHOUT_PROMPT` Firefox grants an optional permission asked for in a click without
// one, so that a request in a click and its outcome are tested, not the prompt itself.
import { Browser, computeExecutablePath } from '@puppeteer/browsers';
import puppeteer from 'puppeteer-core';
import { after } from 'node:test';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { QUIET_FIREFOX } from '../../scripts/quiet-browser.mjs';
import { ROOT, Session, tempDir, waitFor } from './lib.mjs';

const GECKO_ID = 'tab-bat@tab-bat';
/** The extension's internal id in the test profile: any fixed UUID. */
const UUID = '6ab0b0e1-7e57-4b0b-8a7b-000000000001';
export const FIREFOX_BUILD = join(ROOT, '.output', 'firefox-mv3');

/**
 * Prefs for `launchFirefox`: optional permissions asked for in a click are granted without
 * the prompt, as if the user had allowed them (the request must still come in a click).
 */
export const GRANT_WITHOUT_PROMPT = { 'extensions.webextOptionalPermissionPrompts': false };
/** Prefs for `launchFirefox`: containers on, with Firefox's default ones (Personal is 1). */
export const WITH_CONTAINERS = { 'privacy.userContext.enabled': true };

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

/**
 * A new profile for the test Firefox in which the extension may run in private windows.
 * `permissions` and `origins` are optional permissions given as if the user had allowed them.
 */
export function firefoxProfile({ permissions = [], origins = [] } = {}) {
  const profile = tempDir('firefox');
  writeFileSync(
    join(profile, 'extension-preferences.json'),
    JSON.stringify({
      [GECKO_ID]: { permissions: ['internal:privateBrowsingAllowed', ...permissions], origins },
    }),
  );
  return profile;
}

let retries = 0;
/** How many times this process had to start Firefox a second time. */
export const firefoxStartRetries = () => retries;

function countRetry(error) {
  retries++;
  // In the test report as well (the junit file CI keeps, as a comment after the file's
  // tests), where a rise shows; said at the end of the file's run.
  const said = `firefox-start-retry: ${String(error.message).slice(0, 200)}`;
  after((t) => t.diagnostic(said));
  try {
    mkdirSync(join(ROOT, '.stats'), { recursive: true });
    const line = `${new Date().toISOString()} ${process.argv[1] ?? ''}: ${String(error.message).slice(0, 200)}
`;
    appendFileSync(join(ROOT, '.stats', 'firefox-start-retries.log'), line);
  } catch {
    // ignore: the count in the process and the line in the output remain.
  }
}

/**
 * Runs `launch` (the start of Firefox, not the install of the extension), and once more when
 * it fails, as it does now and then under load (`session.new timed out`): with the profile
 * as it was before the first try, at the same path, so that a later start finds it there.
 * The second try is said in the output and counted (`firefoxStartRetries`, a line each in the
 * test report `.stats/browser-tests.xml`, which CI keeps, and in the local file
 * `.stats/firefox-start-retries.log`), so
 * that a Firefox that fails every other start does not stay unseen. A Firefox
 * of the first try that still runs on the profile is stopped first (only one started with
 * this test profile: its path is in the command line).
 */
async function launchOnceMore(profile, launch) {
  const before = join(tempDir('firefox-before'), 'profile');
  cpSync(profile, before, { recursive: true });
  try {
    return await launch();
  } catch (error) {
    console.warn(`# Firefox did not start (${error.message}); trying once more`);
    countRetry(error);
    stopFirefoxOn(profile);
    await prefsTakenBack(profile);
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    cpSync(before, profile, { recursive: true });
    return launch();
  }
}

/**
 * Waits until puppeteer has taken back the prefs of a Firefox that ended: once it hears of the
 * end, it removes the `user.js` it wrote (or puts the one before back) and puts the `prefs.js`
 * from before the start back, which it kept as `prefs.js.puppeteer`. It does so in the
 * background, after the process is reported as ended. A copy of the profile made meanwhile
 * failed on a file that went away (`ENOENT` from `cpSync`, naming the folder of the copy), and
 * a start meanwhile lost its own prefs, the extension's fixed id among them, so that no page of
 * the extension loaded.
 */
async function prefsTakenBack(profile) {
  const userJs = join(profile, 'user.js');
  const hadOne = existsSync(`${userJs}.puppeteer`);
  const pending = [hadOne ? `${userJs}.puppeteer` : userJs, join(profile, 'prefs.js.puppeteer')];
  const done = await waitFor(() => Promise.resolve(!pending.some((file) => existsSync(file))), {
    every: 50,
    soft: true,
  });
  if (!done) console.warn('# The prefs of the Firefox that ended are still there');
}

/** Stops the test Firefox processes started with this profile, if any, and waits until they are gone. */
function stopFirefoxOn(profile) {
  try {
    if (process.platform === 'win32') {
      const path = profile.replaceAll("'", "''");
      execFileSync('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "Name='firefox.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${path}') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -PassThru -ErrorAction SilentlyContinue } | Wait-Process -Timeout 30 -ErrorAction SilentlyContinue`,
      ]);
    } else {
      execFileSync('pkill', ['-KILL', '-f', profile]);
      // Until pgrep finds none, which it reports as an error.
      const end = Date.now() + 30000;
      while (Date.now() < end) execFileSync('pgrep', ['-f', profile]);
    }
  } catch {
    // ignore: none running, or none any more (pkill and pgrep exit with 1 then); the removal below tries anyway.
  }
}

/**
 * Starts the test Firefox with a profile and installs the extension. `startPage` is the page
 * of the window Firefox starts with (puppeteer's default: `about:blank`).
 */
export async function launchFirefox({ profile, extension, prefs = {}, startPage }) {
  const browser = await launchOnceMore(profile, () =>
    puppeteer.launch({
      browser: 'firefox',
      executablePath: firefoxPath(),
      headless: true,
      // With its flag: after failed starts Firefox on Windows turns its launcher process off for
      // this path, and then drops a bare address after the arguments meant for the launcher.
      args: startPage ? ['-url', startPage] : [],
      userDataDir: profile,
      protocolTimeout: 60000,
      env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
      extraPrefsFirefox: {
        'extensions.webextensions.uuids': JSON.stringify({ [GECKO_ID]: UUID }),
        'extensions.webextensions.keepStorageOnUninstall': true,
        'extensions.webextensions.keepUuidOnUninstall': true,
        'intl.locale.requested': 'de',
        ...QUIET_FIREFOX,
        ...prefs,
      },
    }),
  );
  const session = new FirefoxSession(browser, profile);
  try {
    const { id } = await browser.installExtension(extension);
    if (id !== GECKO_ID) throw new Error(`Installed as ${id}, not ${GECKO_ID}`);
  } catch (error) {
    await session.close();
    throw error;
  }
  return session;
}

class FirefoxSession extends Session {
  constructor(browser, profile) {
    super(browser, undefined, UUID);
    this.profile = profile;
    this.base = `moz-extension://${UUID}`;
    /** The extension pages opened, whose errors `pageErrors` gathers. */
    this.watched = new Set();
  }

  /**
   * Firefox loads an extension page in another process and does not tell WebDriver BiDi
   * that the navigation ended: the page is asked until it answers from that address.
   *
   * Firefox reports no errors of an extension page over BiDi (`pageerror` never fires, and
   * a script given before the load does not run there): the page notes them itself from the
   * moment it is loaded, and `pageErrors` gathers them, also of a page as it closes. Errors
   * while it loads are not seen.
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
    await page.evaluate(() => {
      window.__testErrors = [];
      addEventListener('error', (event) => {
        // Marked as handled by the page: the browser does not report it either.
        if (event.defaultPrevented) return;
        // The ResizeObserver loop message (`resize-loop.ts`), which Firefox fires as an event
        // that cannot be marked handled; nothing is lost by it.
        if (!event.cancelable && /^ResizeObserver loop/.test(event.message)) return;
        window.__testErrors.push(event.message);
      });
      addEventListener('unhandledrejection', (event) =>
        window.__testErrors.push(`unhandled: ${event.reason?.message ?? event.reason}`),
      );
    });
    const watched = { path, page };
    this.watched.add(watched);
    const close = page.close.bind(page);
    page.close = async (...args) => {
      await this.gatherErrors(watched);
      return close(...args);
    };
    return page;
  }

  /** Takes the errors a watched page noted into `errors`; a page gone or loaded anew has none. */
  async gatherErrors(watched) {
    this.watched.delete(watched);
    if (watched.page.isClosed()) return;
    // ignore: a page that loaded anew (the settings on a change of language) noted nothing.
    const found = await watched.page
      .evaluate(() => window.__testErrors?.splice(0) ?? [])
      .catch(() => []);
    for (const message of found) this.errors.push(`${watched.path}: ${message}`);
    if (!watched.page.isClosed()) this.watched.add(watched);
  }

  /** The errors of the extension pages so far (see `extensionPage`), the open ones included. */
  async pageErrors() {
    for (const watched of [...this.watched]) await this.gatherErrors(watched);
    return this.errors;
  }

  /**
   * The settings page loads itself again when the language changes, and Firefox does not
   * report that navigation either: the page is closed, the next `control()` opens it anew.
   */
  async setStorage(values) {
    if (!('language' in values)) return super.setStorage(values);
    const page = await this.control();
    // ignore: the page may load again before it answers; the value is read back below.
    await page.evaluate((v) => chrome.storage.local.set(v), values).catch(() => undefined);
    await page.close();
    this.page = undefined;
    const stored = await this.storage('language');
    if (stored.language !== values.language) throw new Error('the language was not stored');
  }

  /**
   * On Windows the process puppeteer knows is only Firefox's launcher, which ends after the
   * browser it started. Ended by force (a close can take long under load: 14 s were measured),
   * it can be gone before that browser is, and the next start or a copy of the profile finds
   * its files in use (`EPIPE`, which is how Node names Windows' error 32). So the browser itself
   * is waited for then. Afterwards the profile is free for a copy or the next start
   * (`prefsTakenBack`).
   */
  async close() {
    await super.close();
    const launcher = this.browser.process();
    if (launcher && launcher.exitCode !== 0) stopFirefoxOn(this.profile);
    await prefsTakenBack(this.profile);
  }

  /**
   * Quits Firefox as its menu does, and waits until it has ended and its profile is free for the
   * next start (`prefsTakenBack`). `close()` ends the session over WebDriver BiDi, which can close
   * tabs one by one before Firefox quits: Tab-Bat then sees a tab the user closed (and lets its
   * entry go), not a window closing with the browser. A test of what a restart keeps quits this
   * way, and so does one that needs Firefox to restore its windows ("Open previous windows and
   * tabs"): over BiDi it closes every window first and has nothing to restore.
   */
  async quit() {
    const firefox = this.browser.process();
    const ended = new Promise((resolve) => {
      if (!firefox || firefox.exitCode !== null) resolve();
      else firefox.once('exit', resolve);
    });
    const [context] = await this.chromeWindows();
    // ignore: the connection ends with Firefox, often before the answer; the wait below sees it.
    this.inChrome(context, () => {
      Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);
    }).catch(() => undefined);
    const quit = await Promise.race([
      ended.then(() => true),
      new Promise((r) => setTimeout(() => r(false), 30000).unref()),
    ]);
    if (!quit) {
      await this.close();
      throw new Error('Firefox did not quit');
    }
    // ignore: the connection is gone with the browser.
    await this.browser.disconnect().catch(() => undefined);
    await prefsTakenBack(this.profile);
  }

  /** Firefox's own windows (`browser.xhtml`), as BiDi browsing contexts. */
  async chromeWindows() {
    const { result } = await this.browser.connection.send('browsingContext.getTree', {
      'moz:scope': 'chrome',
    });
    return result.contexts
      .filter((c) => c.url === 'chrome://browser/content/browser.xhtml')
      .map((c) => c.context);
  }

  /**
   * Runs a function in one of Firefox's own windows (with its `gBrowser`, `document`, …) and
   * returns its result through JSON. The arguments go in as one string argument of JSON, not
   * written into the code.
   */
  async inChrome(context, fn, ...args) {
    const functionDeclaration = `async (json) => JSON.stringify(await (${fn})(...JSON.parse(json)) ?? null)`;
    const { result } = await this.browser.connection.send('script.callFunction', {
      functionDeclaration,
      arguments: [{ type: 'string', value: JSON.stringify(args) }],
      target: { context },
      awaitPromise: true,
      resultOwnership: 'none',
    });
    if (result.type === 'exception') throw new Error(`in Firefox: ${result.exceptionDetails.text}`);
    return JSON.parse(result.result.value);
  }

  /** The window of Firefox one of whose tabs shows this address, waited for. */
  async chromeWindowWith(url) {
    const found = await waitFor(async () => {
      for (const context of await this.chromeWindows()) {
        const has = await this.inChrome(
          context,
          (u) => gBrowser.tabs.some((tab) => tab.linkedBrowser.currentURI.spec === u),
          url,
        );
        if (has) return context;
      }
      return undefined;
    });
    if (!found) throw new Error(`no window of Firefox shows ${url}`);
    return found;
  }

  /**
   * Tab-Bat's entries in the menu on a page where one is open now: their labels in the order
   * shown (a submenu's entries after it), and whether that window is private; undefined while
   * no such menu is open.
   */
  async shownPageMenu() {
    for (const context of await this.chromeWindows()) {
      const shown = await this.inChrome(context, () => {
        const menu = document.getElementById('contentAreaContextMenu');
        if (menu.state !== 'open') return null;
        const labels = [...menu.querySelectorAll('menu, menuitem')]
          .filter((item) => item.id.startsWith('tab-bat'))
          .map((item) => item.label);
        return { labels, private: PrivateBrowsingUtils.isWindowPrivate(window) };
      });
      if (shown) return shown;
    }
    return undefined;
  }

  /**
   * The popup of the toolbar button, opened for a browser window. Puppeteer knows no page for
   * it: what `run` is given runs in an extension page, with the popup's window as its first
   * argument (undefined once it is closed).
   */
  async openPopup(windowId) {
    await this.run(async (id) => {
      await browser.windows.update(id, { focused: true });
      await browser.action.openPopup({ windowId: id });
    }, windowId);
    const shown = await waitFor(
      () => this.inPopup((v) => Boolean(v?.document.querySelector('.popup .quick input'))),
      { soft: true },
    );
    if (!shown) throw new Error('the popup did not open');
  }

  /**
   * Runs code with the open popup's window, in an extension page: `popupViewer`, else that of
   * `run`. The popup of a private window is only seen from a page in a private window.
   */
  async inPopup(code, ...args) {
    const given = ['view', ...args.map((arg) => JSON.stringify(arg))].join(', ');
    const page = this.popupViewer ?? (await this.control());
    return page.evaluate(`{
      const [view] = browser.extension.getViews({ type: 'popup' });
      (${code})(${given});
    }`);
  }

  /** Closes the menus open in any window of Firefox (on a page and on the tab strip). */
  async closeMenus() {
    for (const context of await this.chromeWindows()) {
      await this.inChrome(context, () => {
        for (const id of ['contentAreaContextMenu', 'tabContextMenu']) {
          const menu = document.getElementById(id);
          if (menu.state === 'open' || menu.state === 'showing') menu.hidePopup();
        }
      });
    }
  }

  /**
   * Opens the menu of the tab strip on the tab at `index` of a window and returns the labels
   * of Tab-Bat's entries in it. The tab is selected first: opened without the pointer, the
   * menu is about the selected tab.
   */
  async openTabMenu(context, index) {
    return this.inChrome(
      context,
      async (i) => {
        gBrowser.selectedTab = gBrowser.tabs[i];
        const menu = document.getElementById('tabContextMenu');
        const shown = new Promise((r) => menu.addEventListener('popupshown', r, { once: true }));
        menu.openPopup(gBrowser.tabs[i], { position: 'after_start', isContextMenu: true });
        const opened = await Promise.race([
          shown.then(() => true),
          new Promise((r) => setTimeout(() => r(false), 5000)),
        ]);
        if (!opened) throw new Error(`the tab strip menu did not open (state: ${menu.state})`);
        return [...menu.querySelectorAll('menuitem')]
          .filter((item) => item.id.startsWith('tab-bat'))
          .map((item) => item.label);
      },
      index,
    );
  }

  /** Clicks the entry with this label in the open menu of the tab strip; false if not there. */
  async clickTabMenu(context, label) {
    return this.inChrome(
      context,
      (wanted) => {
        const menu = document.getElementById('tabContextMenu');
        const item = [...menu.querySelectorAll('menuitem')].find(
          (entry) => entry.id.startsWith('tab-bat') && entry.label === wanted,
        );
        if (!item) return false;
        menu.activateItem(item);
        return true;
      },
      label,
    );
  }

  /**
   * Asks for optional permissions in a click on the settings page, as the settings do; granted
   * without a prompt only with `GRANT_WITHOUT_PROMPT`. Returns the browser's answer.
   */
  async grant(request) {
    const page = await this.control();
    await page.evaluate((r) => {
      document.getElementById('test-grant')?.remove();
      const button = document.createElement('button');
      button.id = 'test-grant';
      button.textContent = 'grant';
      button.style.cssText =
        'position:fixed;top:0;left:0;z-index:2147483647;width:80px;height:40px';
      button.onclick = () => {
        window.__granted = browser.permissions.request(r).then(
          (granted) => granted,
          (error) => `refused: ${error.message}`,
        );
      };
      document.body.append(button);
    }, request);
    await page.click('#test-grant');
    return page.evaluate(async () => {
      const granted = await window.__granted;
      document.getElementById('test-grant').remove();
      return granted;
    });
  }

  /** Opens Tab-Bat's sidebar in a window of Firefox, as its button does. */
  async openSidebar(context) {
    await this.inChrome(context, async () => {
      const id = [...SidebarController.sidebars.keys()].find((key) => key.startsWith('tab-bat'));
      if (!id) throw new Error('Firefox knows no sidebar of Tab-Bat');
      await SidebarController.show(id);
      if (!SidebarController.isOpen || SidebarController.currentID !== id) {
        throw new Error(`the sidebar did not open (showing: ${SidebarController.currentID})`);
      }
    });
  }
}
