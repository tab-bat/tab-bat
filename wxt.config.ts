import { Browser, computeExecutablePath } from '@puppeteer/browsers';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, type WxtViteConfig } from 'wxt';
import {
  COPIED,
  LICENSE_FILES,
  packageOfModule,
  thirdPartyLicenses,
  type PackageNotice,
} from './src/lib/third-party-licenses.ts';
import { devBuildOf, shownVersion } from './src/lib/version.ts';

const BROWSERS_DIR = resolve('.browsers');
const CHROME_PROFILE_DIR = resolve('.chrome-profile');
const FIREFOX_PROFILE_DIR = resolve('.firefox-profile');
const TEST_CHROME_DEBUG_PORT = 9229;

/**
 * Public key of the local build for the everyday Chrome (`npm run install:chrome`). It fixes
 * the extension id (agfddpneefbpngbacdleacpfbhfhdkch), and with it the stored data, no matter which
 * folder Chrome loads the extension from. Not a secret. Store builds leave it out; the
 * stores assign their own id.
 */
const LOCAL_BUILD_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA0IC1DyewrmN3AURd3moxSTrgyEppICs8vEbVaQ2b20MZMNEWt6bdB+9zFaNNqs18FUjndEgLMBCjqcOF4yBIVltkI/hwX0ghBHjyPlTgNOdmAecmkCzWT2rHVH+snsBsaCjm/U74jX4ntGvi2QHo9xIQVAiZWqEI9LLYDWm/MBbMSG2jj1NSn5ZZoSt44lN4ms4S9cafxK4fxUN/P7p5IuWB+j+nquUGdfXZdAG7ZUxnHtL/pcwkuw34u4ZsUVuGrTqF61OkD0LtoPch7KxCyIsEAuzsJCambwju0YKe/csQNjLE1BHax1IOtXDjhaCbM4N63zhlubBX+fe1fQp8QwIDAQAB';

/**
 * Firefox id of Tab-Bat. Firefox keeps the stored data per id, so it must never change.
 */
const GECKO_ID = 'tab-bat@tab-bat';

/**
 * Path of the newest test browser installed by `npm run browsers:install`,
 * or undefined if none is installed.
 */
function findTestBrowser(browser: Browser.CHROME | Browser.FIREFOX): string | undefined {
  const dir = resolve(BROWSERS_DIR, browser);
  if (!existsSync(dir)) return undefined;

  // Folders are named "<platform>-<buildId>", for example "win64-156.0.8078.80".
  const buildIds = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name.slice(entry.name.indexOf('-') + 1))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const buildId = buildIds.at(-1);
  if (!buildId) return undefined;

  return computeExecutablePath({ cacheDir: BROWSERS_DIR, browser, buildId });
}

/**
 * The packages that code was bundled from, collected over all build steps of one build:
 * only modules that left code in a chunk count. Read for THIRD-PARTY-LICENSES.txt.
 */
const bundledFrom = new Map<string, string>();

/** A Vite plugin, as WXT passes them on (Vite itself is WXT's dependency, not ours). */
type Plugin = Extract<NonNullable<WxtViteConfig['plugins']>[number], { name: string }>;

const collectBundledPackages: Plugin = {
  name: 'tab-bat:bundled-packages',
  generateBundle(_options, bundle) {
    for (const output of Object.values(bundle)) {
      if (output.type !== 'chunk') continue;
      for (const [id, info] of Object.entries(output.modules)) {
        const from = info.renderedLength > 0 ? packageOfModule(id) : undefined;
        if (from && !bundledFrom.has(from.name)) bundledFrom.set(from.name, from.root);
      }
    }
  },
};

/** The licence file of a package (LICENSE, LICENSE.md, licence.txt, …), if it has one. */
function readLicenseFile(root: string): string | undefined {
  const file = readdirSync(root).find((name) => /^licen[cs]e(\.(md|txt))?$/i.test(name));
  return file === undefined ? undefined : readFileSync(join(root, file), 'utf8');
}

function readNotice(root: string): PackageNotice {
  const json: unknown = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const field = (key: string) => {
    const value =
      typeof json === 'object' && json !== null
        ? Object.getOwnPropertyDescriptor(json, key)?.value
        : undefined;
    return typeof value === 'string' ? value : '';
  };
  return {
    name: field('name'),
    version: field('version'),
    license: field('license'),
    text: readLicenseFile(root),
  };
}

/** Output of a git command, or undefined without git or outside a repository. */
function git(args: string): string | undefined {
  try {
    return execSync(`git ${args}`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    // ignore: no git (a build from the sources package): no dev name.
    return undefined;
  }
}

/** The version in package.json, which WXT also puts into the manifest. */
function packageVersion(): string {
  return readNotice(resolve('.')).version;
}

/** The commit a local test build names (src/lib/version.ts), per mode. */
function devBuild(mode: string): string | undefined {
  if (mode !== 'everyday') return undefined;
  return devBuildOf(mode, git('rev-parse --abbrev-ref HEAD'), git('rev-parse --short HEAD'));
}

const testChrome = findTestBrowser(Browser.CHROME);
const testFirefox = findTestBrowser(Browser.FIREFOX);
if (testChrome) mkdirSync(CHROME_PROFILE_DIR, { recursive: true });
if (testFirefox) mkdirSync(FIREFOX_PROFILE_DIR, { recursive: true });

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-svelte'],
  vite: ({ mode }) => ({
    plugins: [collectBundledPackages],
    define: { 'import.meta.env.TB_DEV_BUILD': JSON.stringify(devBuild(mode) ?? '') },
  }),
  hooks: {
    'build:before': () => bundledFrom.clear(),
    // Public files are copied after every build step, so all bundled packages are known.
    // Every package carries Tab-Bat's licence, the terms for name and icon, and the
    // notices of the bundled code (checked after zipping by scripts/check-package-zip.mjs).
    'build:publicAssets': (_wxt, files) => {
      const copied = COPIED.map(({ name, version, license, file }) => {
        return { name, version, license, text: readFileSync(resolve(file), 'utf8') };
      });
      const notices = [...[...bundledFrom.values()].map(readNotice), ...copied];
      for (const file of LICENSE_FILES) {
        files.push(
          file === 'THIRD-PARTY-LICENSES.txt'
            ? { relativeDest: file, contents: thirdPartyLicenses(notices) }
            : { relativeDest: file, absoluteSrc: resolve(file) },
        );
      }
    },
  },
  zip: {
    // The sources zip (for addons.mozilla.org) must never carry local files: sample exports
    // and diagnostic logs with real data, the build for the everyday Chrome, test packages,
    // the local server's database. Only what builds the extension; checked after
    // zipping by scripts/check-sources-zip.mjs.
    excludeSources: [
      'local/**',
      '.browsers/**',
      '.chrome-profile*/**',
      '.firefox-profile/**',
      '.claude/**',
      'server/**',
      // The website (tab-bat.com) is built on its own and is no part of the extension.
      'website/**',
      'tickets/**',
      // Reports of npm run coverage; ignored by git.
      'coverage/**',
      'CLAUDE.md',
      '**/*.sqlite*',
      '**/.env*',
    ],
  },
  imports: {
    // Flat config for ESLint >= 9, so that auto-imported globals are known to the linter.
    eslintrc: { enabled: 9 },
  },
  // Manifest V3 in Firefox too (WXT would build V2 for it).
  manifestVersion: 3,
  // Dev mode runs in the test browsers with persistent profiles, never in the everyday ones.
  webExt:
    testChrome || testFirefox
      ? {
          binaries: {
            ...(testChrome ? { chrome: testChrome } : {}),
            ...(testFirefox ? { firefox: testFirefox } : {}),
          },
          chromiumProfile: CHROME_PROFILE_DIR,
          firefoxProfile: FIREFOX_PROFILE_DIR,
          keepProfileChanges: true,
          chromiumArgs: [
            // Restore the previous session on start, like most people's everyday Chrome.
            // (The matching preference is protected and Chrome resets it when set from outside.)
            '--restore-last-session',
            // Lets tools inspect the test browser. It only listens on localhost.
            `--remote-debugging-port=${TEST_CHROME_DEBUG_PORT}`,
          ],
        }
      : { disabled: true },
  manifest: ({ mode, browser }) => ({
    // The key fixes the id of the local Chrome build; Firefox takes its id from gecko.id.
    ...(mode === 'everyday' && browser === 'chrome' ? { key: LOCAL_BUILD_KEY } : {}),
    // Chrome shows a test build as such on its extensions page (Firefox has no version_name).
    ...(browser === 'chrome' && devBuild(mode)
      ? { version_name: shownVersion(packageVersion(), devBuild(mode)) }
      : {}),
    // Texts in public/_locales; the browser picks the language.
    default_locale: 'en',
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    // system.display (Chrome): check that a remembered window position is still on a screen.
    // tabGroups: show and keep the browser's tab groups (Chrome warns: "View and manage tab
    // groups", next to the tabs' "Read browsing history").
    // favicon (Chrome): page icons from the browser's store, asked before the page's own.
    permissions: [
      'tabs',
      'tabGroups',
      'storage',
      // The list and its backups stay, even when the disk runs full.
      'unlimitedStorage',
      // A sync round every few minutes, also while the background sleeps.
      'alarms',
      // contextMenus (Chrome): "Tab-Bat: Add link to" in the menu on links and "Tab-Bat: Add
      // this page to" in the menu on pages; no warning on install (checked with
      // management.getPermissionWarningsByManifest, decision 0015).
      ...(browser === 'chrome' ? ['system.display', 'favicon', 'sidePanel', 'contextMenus'] : []),
      // activeTab and scripting (Chrome): "Add link to" reads the link's label in the tab the
      // menu was used in, as Chrome gives no link text with the click (Firefox does). Only
      // that tab, only after the click; no warning on install (decision 0015).
      ...(browser === 'chrome' ? ['activeTab', 'scripting'] : []),
      // The menu on links, and of the tab strip (Chrome does not let extensions in there).
      ...(browser === 'firefox' ? ['menus'] : []),
    ],
    // The list of the current window in the browser's side panel / sidebar. It only
    // opens on the user's request (shortcut, the browser's side panel menu).
    ...(browser === 'chrome'
      ? { side_panel: { default_path: 'tree.html?panel=1' } }
      : {
          sidebar_action: {
            default_panel: 'tree.html?panel=1',
            default_title: '__MSG_extName__',
            open_at_install: false,
          },
        }),
    // "tb" and a space in the address bar searches the tree; needs no permission.
    omnibox: { keyword: 'tb' },
    optional_host_permissions: ['<all_urls>'],
    // A backup into the download folder now and then, only when switched on. scripting
    // (Firefox; fixed in Chrome): read the text of pages for the search, asked for with the access to all pages when the user
    // switches that on (decision 0015; Firefox grants it without a question of its own).
    // Firefox: saved tabs open in their container again, only when switched on (passing a
    // container needs `cookies`; Firefox grants it without asking, and it reads no cookies).
    optional_permissions: ['downloads', ...(browser === 'firefox' ? ['scripting', 'cookies'] : [])],
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: GECKO_ID,
              // Tab groups for extensions came with Firefox 139, the data consent setting with 140.
              strict_min_version: '140.0',
              // "Without a storage location, everything stays in the browser. With one, your
              // lists go only to the place you set up, end-to-end encrypted by default.
              // Nothing goes to the developer, and there are no analytics." Nothing is needed
              // to use Tab-Bat; tabs' addresses and titles reach a WebDAV or Tab-Bat server only
              // when the user connects one (docs/PRIVACY.md, decision 0015).
              data_collection_permissions: { required: ['none'], optional: ['browsingActivity'] },
            },
          },
        }
      : // Chrome: the quick list opens the side panel with sidePanel.open, which came with 116.
        { minimum_chrome_version: '116' }),
    // An action without a popup, so that action.onClicked fires and opens the tree window.
    // With the quick list as popup, the background sets one with action.setPopup.
    action: {
      default_title: '__MSG_actionTitle__',
    },
    // Private windows: one background for normal and private windows, which keeps
    // the private ones out of the tree and in memory only.
    incognito: 'spanning',
    // The quick list; the name matches QUICK_LIST_COMMAND in lib/tree-window.ts.
    commands: {
      'quick-list': {
        suggested_key: { default: 'Alt+Shift+F' },
        description: '__MSG_quickListCommand__',
      },
      // The others; names as COMMANDS in lib/tree-window.ts. Chrome allows four
      // suggested keys; the closing ones stay free, as in Tabs Outliner.
      'open-tree': {
        suggested_key: { default: 'Alt+Shift+Q' },
        description: '__MSG_openTreeCommand__',
      },
      'side-panel': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: '__MSG_sidePanelCommand__',
      },
      'save-close-all': { description: '__MSG_saveCloseAllCommand__' },
      'save-close-quit': { description: '__MSG_saveCloseQuitCommand__' },
      'save-close-window': { description: '__MSG_saveCloseWindowCommand__' },
      'save-close-tab': { description: '__MSG_saveCloseTabCommand__' },
      'save-close-others': { description: '__MSG_saveCloseOthersCommand__' },
      'close-private': { description: '__MSG_closePrivateCommand__' },
      'adopt-private': { description: '__MSG_adoptPrivateCommand__' },
      // Ctrl+T cannot be taken over; this one does the other thing than Ctrl+T. Chrome
      // keeps Alt+Shift+T for itself and never gives it out (checked in the test Chrome),
      // so only Firefox suggests it; in Chrome the user sets a key (the settings say how).
      'new-tab-other': {
        ...(browser === 'firefox' ? { suggested_key: { default: 'Alt+Shift+T' } } : {}),
        description: '__MSG_newTabOtherCommand__',
      },
    },
  }),
});
