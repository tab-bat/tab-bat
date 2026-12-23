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
Tab-Bat shows all your browser windows and their tabs as one tree, in a window of its own. It keeps the windows you close: named ones for good, the others in the archive for a while.

WHAT IT DOES

• The tree: windows and tabs, tabs nested below the tab they came from, notes, separators and sections, and the browser's tab groups. The numbers at the top show how many of all windows and tabs are open, such as "4/25".
• Close and keep: the windows you close are kept. Named and favorite ones stay for good as saved windows, the others go to the archive for a while. With "Keep in the list" a window without a name stays for good too, and with "Move to the archive" you put one away yourself. A click opens them again, as a whole or tab by tab. A window you work through tab by tab shows "Opens next" at the tab that opens next, also on your other devices, and with "Queue ›" you line up the tabs that open first.
• Memory and start: unload tabs you do not need now, and open a big saved window without loading its tabs. "Get missing titles" gets the titles of saved tabs that show only their address. Windows and sections marked with "Open at start" open when the browser starts.
• Lists: windows belong to lists, for example "Work" and "Home". Each device chooses which lists it loads. "Sort windows ›" puts a list's or section's windows in order once, by name, tab count or last used. Lists new to a device arrive as not loaded until you choose to load them.
• Private windows show in the tree while they are open. Tab-Bat never stores them unless you keep one in a list, add a link or page from one after Tab-Bat asks, or let a private list open its windows privately. A private list has a key of its own. (Allow Tab-Bat to run in private windows to see them.)
• Search in the tree, and from the address bar with the keyword "tb". If you switch it on, the search also covers the text of the pages you load. This is off by default, and the text stays on your device. "Filter by state" next to the search shows only open entries, only saved ones or only favorites.
• Built for large trees: hundreds of windows and thousands of tabs stay smooth.
• Favorites and a quick list (Alt+Shift+F), keyboard shortcuts for almost everything, undo and redo.
• Right-click menus: "Tab-Bat: Add link to ›" on a link puts it into a window or tab group. If that window is open, the link opens there in the background; otherwise it is saved for later. On the page itself, "Tab-Bat › Add this page to ›" adds a copy of the page the same way, and the page stays open. "Tab-Bat › Move this tab to ›" moves the tab itself, with the tabs below it in the tree. "Move ›" in the tree offers the same targets. Each menu can be switched off in the settings.
• The tree in Firefox's sidebar, "New tab below" in the menu of the tab strip, and saved tabs that open in their container again if you switch it on.
• Sync without an account: a storage location you choose keeps your lists outside the browser and syncs them between your devices. This works between Firefox and Chrome too. In Firefox it can be a WebDAV server or a Tab-Bat server you run yourself (a local folder works only in Chrome). By default everything is encrypted on your device, with a key only your devices have.
• Safety net: automatic backups, and a backup into the download folder if you want one. Export and import, also of bookmark files and of the export files of the extension named at the end.
• More than one browser profile: give each a name and a color (off by default). The name shows in the title of the Tab-Bat window, the color in a strip at the top, and the first letter on the toolbar icon.
• Interface in English and German; light, dark and high-contrast themes.

PRIVACY

Without a storage location, everything stays in the browser. With one, your lists go only to the place you set up, end-to-end encrypted by default. Nothing goes to the developer, and there are no analytics.

When you connect WebDAV or a Tab-Bat server, Firefox asks you to share "browsing activity". With Tab-Bat these are the addresses and titles of your tabs, and they go only to your own storage location, never to the developer. There is no account, no server of the developer, no tracking and no advertising. Like the browser itself, the tree may load a tab's icon from the tab's website. "Get missing titles" opens the pages of saved tabs for a moment, only when you choose it, and the websites see a visit. Details: https://tab-bat.com/en/privacy/

PERMISSIONS

Tab-Bat needs access to your tabs and tab groups to show them. It also has a few permissions the browser does not warn about, such as the one for regular sync rounds. Permissions that reach further are asked for only when you switch on the feature that needs them, and given back when you switch it off. These are access to a WebDAV or Tab-Bat server address when you connect it, access to all pages for the search in the text of pages, downloads for the backup into the download folder, and cookies for opening saved tabs in their container. Firefox needs that permission for containers; Tab-Bat reads no cookies.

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
Without a storage location, everything stays in the browser. With one, your lists go only to the place you set up, end-to-end encrypted by default. Nothing goes to the developer, and there are no analytics.

Tab-Bat has no account, no server of the developer, no analytics, no tracking, no advertising and no remote code. It does not sell or share data with anyone.

Stored in the browser: your lists with their windows and tabs (addresses, titles, notes), automatic backups, settings (with the login and key of a storage location you set up), the text of pages only if you switch on the search in page text (never from private windows), and a diagnostic log without titles or addresses. Private windows are kept in memory only, unless you keep one in a list or set a private list to open its windows privately (that list stores them, sealed with its own key). A single link or page from a private window goes into a list (sealed with that list's key if it is private) if you add it with "Tab-Bat: Add link to" or "Tab-Bat › Add this page to" and say yes when Tab-Bat asks. Only its address and title go along. In the same way, a tab you move out of a private window into a normal one after Tab-Bat asks (also with "Tab-Bat › Move this tab to") goes into that list as a normal tab with the same address, without its history.

Data leaves the browser only when you set it up or choose it. A WebDAV or Tab-Bat server you connect gets your lists, device notes, daily backups and, if you choose, your settings. They are encrypted on the device with a key only your devices have, unless you chose no encryption. Files you save (exports, backups into the download folder, the diagnostic log) go where you save them. Like the browser itself, the tree may load a tab's icon from the tab's website. "Get missing titles" and "Get title again" open the pages of saved tabs for a moment in the background, only when you choose them, and the websites see a visit.

Removing Tab-Bat deletes everything it stored in the browser.

The full policy, with what a storage location can still see despite the encryption: https://tab-bat.com/en/privacy/
```

## Version notes

Pasted into "Release notes" when the version is uploaded (AMO keeps them per version and per language; this one goes into the listing's default language, English). Written for each version from its news in `src/lib/i18n/messages/news.ts` and its changelog section, and replaced by the next version's; a patch version gets one line on what it fixes.

```text
New in 1.6:
• A queue, tab by tab: "Queue ›" in the context menu of saved tabs lines up what opens next in a window worked tab by tab. Numbers show the order, and you can drag tabs onto a number. The queue syncs.
• "Open with the window" in the context menu of a tab, in windows that open their tabs one by one or tab by tab: the tab opens with its window like a pinned one, at its own place.
• "Move to the archive" puts a window there, open or saved, and so does dragging it onto the archive. It keeps its name and favorite mark. "Move back to the list" takes it back without opening it.
• "Keep in the list" for windows without a name: closed, they stay in the list with all their tabs, like named ones. Your other devices need 1.6 for this too.
• Dragging in the tree is easier: a label at the pointer says where the entries land, spots that take nothing are grayed out, and collapsed entries open when you rest on them.
• "Get missing titles" in the context menu of a window, a tab group or a selection gets the titles of saved tabs that show only their address. Tab-Bat opens their pages for a moment in the background, so the websites are visited and the pages are in the browser's history.
• The settings have a search, at the top left.
• Undo takes back reordering open tabs in their window and merging open windows.
• Plus fixes, among them: entries missing after a system crash are no longer deleted on your other devices too, and a window reopened with Ctrl+Shift+T is recognized as the saved one more often.
```

## Notes for reviewers

Pasted into "Notes to Reviewers" with each version, together with the sources zip (`tab-bat-<version>-sources.zip`). AMO takes at most 3000 characters; `src/lib/store-texts.test.ts` checks it.

```text
BUILD
Node 26 or newer with its npm (Windows, macOS or Linux): npm ci, then npm run build:firefox. The result in .output/firefox-mv3 equals the uploaded package file for file. The sources zip holds the repository files the build needs (no dotfiles, no optional sync server). TypeScript and Svelte in src/, bundled by WXT (Vite). No code is fetched, generated or evaluated at run time. The reported innerHTML assignment is in the Svelte runtime (it creates the compiled static templates); Tab-Bat's own code never uses innerHTML or {@html}, titles, addresses and notes are always set as text.

WHAT IT DOES
Shows the windows and tabs as a tree in an extension page (tree.html) and keeps closed windows. Opens at browser start, with Alt+Shift+Q, and from the toolbar button (its quick list offers the Tab-Bat window or the sidebar).

PERMISSIONS
tabs, tabGroups: show the windows and tabs, open and close them on request. "Get missing titles" and "Get title again" open saved pages for a moment in the background, on request only, to take their titles and icons; an experiment (Labs in the settings, off by default) opens them in a minimized private window instead. storage, unlimitedStorage: settings, lists and their backups. alarms: a sync round every few minutes (idle without a storage location). menus: "New tab below" in the tab strip menu, "Tab-Bat: Add link to" on links, "Tab-Bat › Add this page to" and "Tab-Bat › Move this tab to" on pages (only the clicked link, or that tab's address and title, is read, when an entry is picked; the move moves that tab).
Optional, asked for in the click that needs them and given back when switched off: <all_urls> with scripting for "Also search the text of pages" (off by default; keeps a short part of each loaded page locally, never from private windows); the server name of a WebDAV or Tab-Bat server the user connects or takes over from a setup code, with its scheme, on any port (Firefox lets no request through with access limited to one port), together with browsingActivity; downloads for the backup into the download folder; cookies only to pass a tab's cookieStoreId when "Open saved tabs in their Firefox container" is on (no cookies are read).
incognito: spanning, so private windows can be shown while open and kept out of everything stored.

TESTING SYNC
Optional; everything else works without it. In Firefox use WebDAV (a local folder works only in Chrome): Settings -> Data and devices -> Storage location -> WebDAV, with address, user name and app password of any WebDAV account (e.g. Nextcloud). Firefox asks for the address and "browsing activity" in one prompt. Tab-Bat writes into a folder "Tab-Bat"; the key is shown at setup and with "Show key".

PRIVACY POLICY
https://tab-bat.com/en/privacy/
```
