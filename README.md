# Tab-Bat

An open-source browser extension for Chrome and Firefox that manages windows and tabs as a tree: open and saved windows, tab hierarchies, notes, sections, the browser's tab groups, search, favorites with a quick list, undo and redo.

- **Close and keep:** the windows you close are kept and open again with a click. Named and favorite ones stay for good as saved windows, the others in an archive for a while.
- **Lists:** windows belong to lists ("Work", "Home"); each device chooses which lists it loads.
- **Private windows** show in the tree while they are open and are never stored, unless you keep one in a list or add a link or page from one after Tab-Bat asks. A private list has a key of its own and can open its windows privately; those are stored in it, sealed with its key.
- **Sync without an account:** a storage location you choose keeps the lists outside the browser and syncs them between devices and browsers, end-to-end encrypted by default. It can be a folder your cloud syncs (Chrome only), WebDAV, or a [Tab-Bat server](server/README.md) you run yourself.
- **Safety net:** automatic backups, export and import, and an import from Tabs Outliner, OneTab, Session Buddy and bookmark files.

Without a storage location, everything stays in the browser. With one, your lists go only to the place you set up, end-to-end encrypted by default. Nothing goes to the developer, and there are no analytics. Details: [Privacy](docs/PRIVACY.md).

The interface is available in English and German and follows the browser's language.

Get it from the [Chrome Web Store](https://chromewebstore.google.com/detail/tab-bat/ndoedkiidiahnjfdgijfabcjeccimnmk) (Chrome 116 or newer) and from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/tab-bat/) (Firefox 140 or newer). See [Official versions](#official-versions).

- [What Tab-Bat can do](docs/FEATURES.md)
- [Contributing](CONTRIBUTING.md), [decisions](docs/decisions/README.md), [pitfalls](docs/PITFALLS.md), [releasing](docs/RELEASING.md)
- [Changelog](CHANGELOG.md)

<!-- The line of key numbers is written at each release by `node scripts/stats.mjs --release` (docs/RELEASING.md). -->
<!-- stats:start -->

**1.6.1 in numbers:** 7,591 tests (6,487 unit, 507 component, 433 browser, 164 server) · 97 % of lines and 92.1 % of branches covered · 673 of 673 guards caught · 1.39 lines of tests per line of the program. [More statistics](https://tab-bat.com/en/stats/)
<!-- stats:end -->

## Thanks to Tabs Outliner

Tab-Bat is inspired by [Tabs Outliner](https://chromewebstore.google.com/detail/tabs-outliner/eggkanocgddhmamlbiijnphhppkpkmkl), which has shown the idea of "windows and tabs as a tree" for many years. Tab-Bat is an independent implementation without any code from Tabs Outliner and has no affiliation with its developer. If you use and like Tabs Outliner, consider supporting the original as well.

Tab-Bat can import exports from Tabs Outliner (menu ⋯ → Import).

## Requirements

- Node.js 26 or newer

## Development

Once:

```bash
npm install
npm run browsers:install
```

`browsers:install` downloads [Chrome for Testing](https://developer.chrome.com/blog/chrome-for-testing) and a Firefox into `.browsers/`. Both are standalone, without automatic updates, and separate from your regular browsers.

Then:

```bash
npm run dev:chrome
```

This starts Chrome for Testing with Tab-Bat, `npm run dev:firefox` the test Firefox. Code changes reload automatically.

The test profiles live in `.chrome-profile/` and `.firefox-profile/` and are kept between starts. For a fresh start, with the test browsers closed:

```bash
npm run browsers:reset
```

Without `.browsers/`, `npm run dev:chrome` opens no browser. The extension is then in `.output/chrome-mv3-dev` and can be loaded manually.

### Testing like a real installation

`npm run dev:chrome` loads Tab-Bat only after the browser is already running. Everything that happens when the browser starts (autostart, session restore, recognizing windows again) cannot be tested that way. For that there is:

```bash
npm run start:chrome
```

It builds Tab-Bat and starts Chrome for Testing with the extension loaded from the start, with its own persistent profile in `.chrome-profile-real/` and with session restore. After code changes, close the browser and run the command again.

## Your own build for everyday use

To use the current state of the code in the browser you work with, and to get each new build without reinstalling, use the install commands. Each builds Tab-Bat into a fixed folder in the repository (ignored by git). The installed Tab-Bat watches that folder: after the first setup, running the command again is all it takes; within a few seconds Tab-Bat makes a backup, reloads itself and opens its window again. Built from a branch other than `main`, it shows "-dev" and the commit after the version.

| Command                         | For                                                         | Folder                    |
| ------------------------------- | ----------------------------------------------------------- | ------------------------- |
| `npm run install:chrome`        | Chrome and other Chromium browsers (Edge, Brave, Vivaldi …) | `local/out/chrome/dev`    |
| `npm run install:chrome-stable` | The same browsers, for the released state                   | `local/out/chrome/stable` |
| `npm run install:firefox-dev`   | Firefox Developer Edition (or Nightly)                      | `local/out/firefox/dev`   |

If an earlier version of these commands built into `local/chrome` or `local/firefox-addon`, the command says what to do the first time. In Chrome, load the new folder with "Load unpacked" and do not remove the old entry first: removing it deletes its data.

### Chrome

```bash
npm run install:chrome
```

Once, in each browser profile that should have it:

1. Open `chrome://extensions`
2. Turn on developer mode (top right)
3. Click "Load unpacked" and choose the folder `local/out/chrome/dev`

After that, `npm run install:chrome` is enough. If Tab-Bat does not reload itself, use its reload button in `chrome://extensions`. Another folder: environment variable `TAB_BAT_INSTALL_DIR`.

To run the released state in some browsers and the current work in others, use `npm run install:chrome-stable` for the former, on the branch `main` (the command builds what is checked out, it does not switch branches), and load `local/out/chrome/stable` there. Both folders hold the same extension ID, so one browser profile holds one of them: loading the other one replaces it and keeps the data.

### Firefox Developer Edition

An ordinary Firefox keeps only signed extensions. The Developer Edition (or Nightly) keeps an unsigned one when `xpinstall.signatures.required` is `false` in `about:config`; set that once in each profile. Without it, Firefox shows Tab-Bat as disabled there, and `npm run install:firefox-dev` names the profiles that lack it.

```bash
npm run install:firefox-dev
```

The first time, the command also writes a small file into the extensions folder of every profile of the Developer Edition, pointing at `local/out/firefox/dev`; with Firefox's profile manager, that is every profile of its group. Firefox must be closed for that: the command says so if it is running. Then start Firefox and allow Tab-Bat if it asks. A profile added later gets it the same way: close Firefox, run the command again. After that, `npm run install:firefox-dev` is enough. Other folders: `TAB_BAT_FIREFOX_DIR` for the build, `TAB_BAT_FIREFOX_PROFILE` for the profiles (several separated by `;` on Windows, `:` elsewhere).

Each profile keeps its own data, in Chrome as in Firefox; with a storage location, each profile counts as a device of its own.

### The ID of the Chrome build

This build has a fixed ID (`agfddpneefbpngbacdleacpfbhfhdkch`, via the `key` in the manifest). The stored data belongs to that ID, so it survives updates. It also survives a move of the folder: in `chrome://extensions`, click "Load unpacked" and choose the new folder. Chrome then keeps one entry, now with the new folder, and its data. Do not remove the old entry first: removing an extension deletes its data. Check afterwards that "Allow in Incognito" is set as you had it. Store builds get their ID from the store.

### Moving from this build to the store version

The store version has another ID, so it starts empty: Chrome keeps each extension's data apart, and removing an extension deletes its data. Move everything over before removing this build:

1. In this build, write down the key of every private list (Settings → Lists → “More …” → “Show key”), and save the settings (Settings → Data and devices → “Take along as a file” → “Save as a file …”; with the access to the storage locations if you use one).
2. Export everything: ⋯ menu → “Export”, or Settings → Data and devices → “Export lists” → “Export as a file …”. Keep the file until the move is done. The automatic backups do not move along: they belong to this build and go when it is removed. To keep one, save it now (⋯ → “Automatic backups …” → “Download”).
3. Install the store version. In it, load the settings file (Settings → Data and devices → “Take along as a file” → “Take over from another device” → “Choose file …” → “Take over”), then import the export (⋯ → “Import …”): type the keys of the private lists into the key field and press “Open”, select all windows (“All”), choose “Each into its list (made if missing)” and press “Import”.
4. Check that lists, private lists, archive and settings are there. The first list keeps the name the store version gave it; rename it if you like. If you had deleted the first list in this build, the store version’s own first list makes way for the imported lists, as long as nothing of yours is in it: the windows open in the browser and new windows go to the first imported list.
5. Remove this build in `chrome://extensions` right away: as long as both run, both follow the same windows. Do not restart the browser between steps 3 and 5: both would open their window at the start.
6. Set the keyboard shortcuts again at `chrome://extensions/shortcuts`: while both builds were installed, the browser gave the suggested keys to only one of them. The address bar keyword `tb` belongs to the store version once this build is gone.
7. With a storage location: the store version is a new device. Remove the old one under Settings → Data and devices → Other devices → “Remove …” once it no longer shows up.

With a storage location, steps 2 and 3 can also be: connect the same storage location with its key in the store version. The lists then arrive from there, as read-only lists until you set them to active.

Backups in the download folder (Downloads/Tab-Bat, if switched on) stay where they are. The store version does not list them, but can import each one (⋯ → “Import …”).

Firefox keeps the ID `tab-bat@tab-bat` in every build, so there is nothing to move.

## Use in Firefox

For everyday use, install Tab-Bat from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/tab-bat/), or your own build in the Developer Edition with `npm run install:firefox-dev` ([above](#firefox-developer-edition)). To try a build once:

```bash
npm run build:firefox
```

The result is in `.output/firefox-mv3`. Firefox loads unsigned extensions only temporarily: in `about:debugging` → "This Firefox" → "Load Temporary Add-on…", choose the `manifest.json` in it. After a restart of Firefox, Tab-Bat is gone again; the data stays (it belongs to the fixed ID `tab-bat@tab-bat`). For permanent use it needs a signature from addons.mozilla.org, or Firefox Developer Edition/Nightly with `xpinstall.signatures.required` set to `false`.

The main differences from Chrome: no local folder as storage location, no docking, the sidebar instead of the side panel, favicons only from the page itself (Firefox has no favicon store for extensions), stored window positions not checked against the screens, and no local files (`file://`). All differences: [FEATURES.md](docs/FEATURES.md#13-browser-differences).

## Browsers and systems

Supported are Chrome (116 or newer; tested with the current stable version) and Firefox (140 or newer). Other browsers built on Chromium run the Chrome version and should work, but nobody tests them; where one lacks a feature, Tab-Bat leaves it out or says so (for example the side panel). Reports from these browsers are welcome.

| Browser                     | Status                  |
| --------------------------- | ----------------------- |
| Chrome                      | Supported, tested       |
| Firefox                     | Supported, tested       |
| Edge, Brave, Vivaldi, Opera | Should work, not tested |

| System  | Status                                                                                                         |
| ------- | -------------------------------------------------------------------------------------------------------------- |
| Windows | Tested in Chrome and Firefox                                                                                   |
| Linux   | Checked by the automatic tests only (unit tests, Chrome without a screen); under Wayland see below             |
| macOS   | Checked by the unit tests only, for releases; the Mac keys (⌘, ⌥) are handled, but not tried on a real Mac yet |

What differs between Chrome and Firefox is listed in [FEATURES.md](docs/FEATURES.md#13-browser-differences).

## Linux with Wayland

Under Wayland the window manager decides where new windows appear, and ignores the position a program asks for. Restored windows, the tree window and the quick list then open in the middle or on the active screen instead of where they were. Tab-Bat cannot change that; it is the same for every extension. To get the stored positions back, start the browser through XWayland, for example `brave-browser --ozone-platform=x11` or `google-chrome --ozone-platform=x11`.

## Commands

| Command                                 | Purpose                                                    |
| --------------------------------------- | ---------------------------------------------------------- |
| `npm run dev:chrome`, `dev:firefox`     | Development with hot reload in the test browser            |
| `npm run start:chrome`                  | Test like a real installation (Chrome for Testing)         |
| `npm run install:chrome`                | Your own build in Chrome, updated by running it again      |
| `npm run install:chrome-stable`         | The same into a second folder, for the released state      |
| `npm run install:firefox-dev`           | Your own build in Firefox Developer Edition, the same way  |
| `npm run build`                         | Production builds for both browsers into `.output/`        |
| `npm run build:chrome`, `build:firefox` | Production build for one browser                           |
| `npm run zip`                           | ZIPs for the stores (`zip:chrome`, `zip:firefox` for one)  |
| `npm run browsers:install`              | Download or update the test browsers                       |
| `npm run browsers:reset`                | Delete the test profiles                                   |
| `npm test`                              | Unit tests (Vitest)                                        |
| `npm run test:browser`                  | Tests in the real test browser (headless)                  |
| `npm run check:publish`                 | What a push would publish: authors, terms, secrets         |
| `npm run knip`                          | Unused files, exports and dependencies                     |
| `npm run check`                         | Type check (TypeScript and Svelte)                         |
| `npm run lint`                          | ESLint                                                     |
| `npm run format`                        | Format the code with Prettier (`format:check` only checks) |
| `npm run icons`                         | Render the icons from `assets/icon.svg`                    |
| `npm run screenshots:website`           | The website's screenshots into `website/src/assets/`       |

## Technology

- [WXT](https://wxt.dev) as the extension framework (Manifest V3, Chrome and Firefox)
- [Svelte 5](https://svelte.dev) for the interface
- TypeScript, Vitest, ESLint, Prettier

## Structure

- `src/entrypoints/background.ts`: service worker, reacts to browser events
- `src/entrypoints/tree/`: the tree view, the Tab-Bat window (also the list in the side panel)
- `src/entrypoints/options/`, `quicklist/`, `placeholder/`: the settings, the quick list, the page for tabs that do not open by themselves
- `src/lib/`: logic, separate from the interface and covered by unit tests: the tree (`tree/`), lists (`lists/`), sync and storage locations (`sync/`, `shared/`), the database (`storage/`), imports (`import/`)
- `src/lib/background/`: the background's glue to the browser APIs, with the logic next to it
- `src/lib/i18n/`: the interface texts in every language the app offers; `public/_locales/` holds the name and description for the manifest
- `assets/icon.svg`: the icon; `npm run icons` renders `public/icon/*.png` from it
- `server/`: the optional Tab-Bat server for sync (see [server/README.md](server/README.md))
- `website/`: the website, https://tab-bat.com (see [website/README.md](website/README.md)); it shows the privacy policy and other texts of the extension from this repository
- `tests/browser/`: tests in the real browser
- `scripts/`: checks and helpers behind the `npm run` commands; `eslint-rules/`: the project's own lint rules
- `docs/`: features, decisions, pitfalls, releasing
- `local/`: local things that never go into the repository (see [local/README.md](local/README.md))

## Translations

Each part of the interface keeps its texts in `src/lib/i18n/messages/<part>.ts`, English first. TypeScript checks that every language has every text. A new language needs an entry in `LOCALES` (`src/lib/i18n/locale.ts`), a block in each message file and a folder in `public/_locales/`.

## How Tab-Bat is made

Tab-Bat is made by its maintainer together with Claude, an AI model by Anthropic. The same rules hold for people and AI: the principles, the checklist for changes and the checks in [CONTRIBUTING.md](CONTRIBUTING.md); `CLAUDE.md` points AI assistants to them. The maintainer decides what Tab-Bat does and when a version is released.

## Official versions

- Chrome: [Tab-Bat in the Chrome Web Store](https://chromewebstore.google.com/detail/tab-bat/ndoedkiidiahnjfdgijfabcjeccimnmk)
- Firefox: [Tab-Bat at Firefox Add-ons](https://addons.mozilla.org/firefox/addon/tab-bat/)

Only these listings and the [releases of this repository](https://github.com/tab-bat/tab-bat/releases) are Tab-Bat.

## License

[GNU Affero General Public License v3.0 or later](LICENSE) (AGPL-3.0-or-later). In short: you may use, change, host yourself and pass on Tab-Bat, also forks of it, as long as what you pass on, or offer to others over a network (such as a sync server), stays under the same license with its source code.

The name "Tab-Bat" and the icon are not part of the license: [NOTICE](NOTICE) holds the additional terms for them (section 7 of the license). Forks use a name and icon of their own, so that nobody takes them for Tab-Bat. The packages carry the license, the notice and the licenses of the code from other projects they contain (`THIRD-PARTY-LICENSES.txt`).

Contributions come in under the same license, signed off with the Developer Certificate of Origin ([CONTRIBUTING.md](CONTRIBUTING.md#licence-of-contributions)). Security problems: see [SECURITY.md](SECURITY.md).
