# Firefox Add-ons, English

The listing on addons.mozilla.org (AMO) in English, the data collection declaration, the privacy policy and the notes for reviewers. Which form field each block goes into: [README](README.md). Copy the text inside the blocks; placeholders in angle brackets are filled in by the maintainer.

## Listing

### Name

Taken from the package (`extName` in `public/_locales/en/messages.json`):

```text
Tab-Bat
```

### Add-on URL

```text
tab-bat
```

### Summary

AMO takes the package's description (`extDescription`, "Manage windows and tabs as a tree") at the first upload; the summary can be edited on the listing afterwards (at most 250 characters).

```text
Shows all your windows and tabs as one tree and keeps the windows you close: saved windows, lists, private lists, backups, and sync through a storage location you choose. Open source, no analytics.
```

### Description

```text
Tab-Bat shows all your browser windows and their tabs as one tree, in a window of its own, and keeps the windows you close: named ones for good, the others in the archive for a while.

WHAT IT DOES

• The tree: windows and tabs, tabs nested below the tab they came from, notes, separators and sections, and the browser's tab groups.
• Close and keep: the windows you close are kept, named and favorite ones for good as saved windows, the others in the archive for a while. A click opens them again, as a whole or tab by tab.
• Lists: windows belong to lists, for example "Work" and "Home". Each device chooses which lists it loads.
• Private windows show in the tree while they are open and are never stored, unless you keep one in a list. A private list has a key of its own. (Allow Tab-Bat to run in private windows to see them.)
• Search in the tree, and from the address bar with the keyword "tb". If you switch it on, also in the text of the pages you load (off by default; the text stays on your device).
• Built for large trees: hundreds of windows and thousands of tabs stay smooth.
• Favorites and a quick list (Alt+Shift+F), keyboard shortcuts for almost everything, undo and redo.
• Add link to: right-click a link in a page to put it into a window or tab group, opened in the background where that window is open, else saved for later.
• The tree in Firefox's sidebar, "New tab below" in the menu of the tab strip, and saved tabs that open in their container again if you switch it on.
• Sync without an account: a storage location you choose keeps your lists outside the browser and syncs them between your devices, also between Firefox and Chrome. In Firefox it can be a WebDAV server or a Tab-Bat server you run yourself (a local folder works only in Chrome). By default everything is encrypted on your device, with a key only your devices have.
• Safety net: automatic backups, export and import, also of bookmark files and of the export files of the extension named at the end, and a backup into the download folder if you want one.
• Interface in English and German; light, dark and high-contrast themes.

PRIVACY

Without a storage location everything stays in the browser; with one, your lists go, end-to-end encrypted by default, only to the place you set up. Nothing goes to the developer, no analytics.

When you connect WebDAV or a Tab-Bat server, Firefox asks you to share "browsing activity": with Tab-Bat these are the addresses and titles of your tabs, and they go only to your own storage location, never to the developer. There is no account, no server of the developer, no tracking and no advertising. Like the browser itself, the tree may load a tab's icon from the tab's website. Details: https://tab-bat.com/en/privacy/

PERMISSIONS

Tab-Bat needs access to your tabs and tab groups to show them, and a few permissions the browser does not warn about, such as the one for regular sync rounds. What reaches further is asked for only when you switch on the feature that needs it, and given back when you switch it off: access to a WebDAV or Tab-Bat server address when you connect it, access to all pages for the search in the text of pages, downloads for the backup into the download folder, and cookies for opening saved tabs in their container (Firefox needs it for that; Tab-Bat reads no cookies).

OPEN SOURCE

Tab-Bat is free software under the GNU Affero General Public License (AGPL-3.0-or-later). Source code, questions and bug reports: https://github.com/tab-bat/tab-bat

Tab-Bat is inspired by Tabs Outliner and imports its export files. It is an independent program without any code from it and has no affiliation with its developer.
```

### Categories

Tabs. (AMO's categories for Firefox have no "Productivity"; a second one is not needed.)

### Tags

Choose from the tags AMO offers, for example: tab manager, tabs, sidebar, session, privacy, productivity.

### Graphics

From `npm run screenshots` (needs the test browsers), in `local/store/firefox/`: all six screenshots `01`–`06` (1280×800, the size AMO shows; AMO has no practical limit on their number). AMO keeps one set of screenshots for all languages, only their captions are per language, so the set is in English; the German captions are in [firefox-de.md](firefox-de.md#graphics). The pictures are taken in Chrome and show only Tab-Bat's own window, which looks the same in Firefox; their words name only what Firefox has (no local folder as storage location), and the quick list in picture 03 shows Firefox's sidebar, not Chrome's side panel. The icon comes from the package. The English captions, one per picture, in this order:

```text
01 All your windows and tabs as a tree
02 Close windows, pick up later
03 Found in no time
04 Your lists, on all your devices
05 Built for lots of tabs
06 Light, dark or colorful
```

### Additional details

- Homepage: https://tab-bat.com/
- Support email: info@tab-bat.com (the public address the website shows too; never the address the store accounts sign in with)
- Support website: https://github.com/tab-bat/tab-bat/issues
- License: GNU Affero General Public License v3.0 (the project is "or later", see `LICENSE` and `package.json`; if AMO offers "AGPL-3.0-or-later", take that).
- This add-on requires payment, non-free services or software, or additional hardware: no.
- Experimental: no.

## Data collection

Read by AMO from the package (`browser_specific_settings.gecko.data_collection_permissions` in `wxt.config.ts`); nothing to fill in, but the listing shows it. A unit test (`src/lib/store-texts.test.ts`) checks that this line is the manifest's:

`{"required":["none"],"optional":["browsingActivity"]}`

- **Required: none.** Nothing is needed to use Tab-Bat; without a storage location nothing leaves the browser.
- **Optional: browsing activity.** Asked for in the click that connects a WebDAV or Tab-Bat server (or takes over its access from a settings file or setup code), together with access to its address: the lists (tabs' addresses and titles) then go to that storage location, end-to-end encrypted by default. Declined: the storage location is not connected. Taken back later in about:addons: the sync to it pauses with a message, nothing is deleted. Given back when the last such storage location is removed, switched off or forgotten.
- Not declared, on purpose ([decision 0015](../decisions/0015-permissions-privacy.md)): website content (the page text for the search never leaves the device), authentication information (the WebDAV password or server token goes only to its own server, as its login), personal communications (notes are the user's own notes on their tabs).

## Privacy policy

AMO's privacy policy field takes text. Paste this, or the whole of [PRIVACY.md](../PRIVACY.md):

```text
Without a storage location everything stays in the browser; with one, your lists go, end-to-end encrypted by default, only to the place you set up. Nothing goes to the developer, no analytics.

Tab-Bat has no account, no server of the developer, no analytics, no tracking, no advertising and no remote code. It does not sell or share data with anyone.

Stored in the browser: your lists with their windows and tabs (addresses, titles, notes), automatic backups, settings (with the login and key of a storage location you set up), the text of pages only if you switch on the search in page text (never from private windows), and a diagnostic log without titles or addresses. Private windows are kept in memory only, unless you keep one in a list.

Leaves the browser only when you set it up: to a WebDAV or Tab-Bat server you connect, your lists, device notes, daily backups and, if you choose, your settings, encrypted on the device with a key only your devices have (unless you chose no encryption). Files you save (exports, backups into the download folder, the diagnostic log) go where you save them. Like the browser itself, the tree may load a tab's icon from the tab's website.

Removing Tab-Bat deletes everything it stored in the browser.

The full policy, with what a storage location can still see despite the encryption: https://tab-bat.com/en/privacy/
```

## Version notes

Pasted into "Release notes" when the version is uploaded (AMO keeps them per version and per language; this one goes into the listing's default language, English). Written for each version from its news in `src/lib/i18n/messages/news.ts` and its changelog section, and replaced by the next version's; a patch version gets one line on what it fixes.

```text
New in 1.1:
• Add link to: right-click a link on a page to put it into a window or tab group in Tab-Bat.
• Tab groups as favorites, and "Close the other tabs and keep them".
• Ctrl+A selects step by step: the window, the list, all lists, then everything. "Move all windows to ›" and "Copy all windows to ›" move a whole list at once.
• Tabs in containers are marked in the tree.
• Sync: the key is asked for right when connecting, "Show key", backups from every storage location, "Forget this storage location", setup codes that include the Tab-Bat server, and when the last sync ran.
• Settings: reset a single section, search in the help, what is stored where, and "What is new" at any time.
• Large trees react much faster, plus many fixes, especially for sync and encryption.
```

## Notes for reviewers

Pasted into "Notes to Reviewers" with each version, together with the sources zip (`tab-bat-<version>-sources.zip`).

```text
BUILD
Build on Windows, macOS or Linux with Node 26 or newer and the npm that comes with it (https://nodejs.org): npm ci, then npm run build:firefox. The extension is in .output/firefox-mv3 and is the same, file for file, as the uploaded package. The sources zip holds the files of the git repository that the build needs (dotfiles and the optional sync server are left out). The code is TypeScript and Svelte (in src/), bundled and minified by WXT (Vite); the readable sources are in the zip. No code is fetched, generated or evaluated at run time. The innerHTML assignment the validator reports is in the Svelte runtime (it creates the compiled, static component templates from strings and clones them); Tab-Bat's own code never uses innerHTML or Svelte's {@html}, and page titles, addresses and notes are always set as text.

WHAT IT DOES
Tab-Bat shows the windows and tabs as a tree in an extension page (tree.html) and keeps closed windows. It opens at browser start, with Alt+Shift+Q, and from the quick list that the toolbar button shows ("In the Tab-Bat window", or "In the sidebar" for the sidebar); with that quick list switched off, the button opens it directly.

PERMISSIONS
tabs, tabGroups: read and show the windows and tabs, open and close them on request. storage, unlimitedStorage: settings, and the lists with their backups (they can be large). alarms: a sync round every few minutes (it does nothing while no storage location is set up). menus: "New tab below" in the tab strip menu, and "Tab-Bat: Add link to" in the menu on links (only the link the user right-clicked is read, when they pick an entry).
Optional, asked for in the click that needs them and given back when the feature is switched off: <all_urls> with scripting for "Also search the text of pages" (off by default; reads a short part of each loaded page and keeps it locally, never in private windows); a single origin for a WebDAV or Tab-Bat server the user connects (or takes over from a settings file or setup code), in the same request as the data consent browsingActivity; downloads for the backup into the download folder; cookies only to pass a tab's cookieStoreId when "Open saved tabs in their Firefox container" is on (switched on in the settings, or with one click on a notice the tree shows once when it sees tabs in containers; no cookies are read).
incognito: spanning, so that private windows can be shown while open and kept out of everything stored.

TESTING SYNC
Sync is optional; everything else works without it. A local folder as storage location works only in Chrome. In Firefox, use a WebDAV server: Settings -> Data and devices -> Storage location -> WebDAV, with the address, user name and an app password of any WebDAV account (for example a Nextcloud). Firefox then asks for the address and "browsing activity" in one prompt. Tab-Bat writes into a folder "Tab-Bat" there; the key is shown at setup, and again with "Show key" under "Key that encrypts the storage location".

PRIVACY POLICY
https://tab-bat.com/en/privacy/
```
