# Chrome Web Store, English

The listing in English and the privacy practices tab (the privacy practices are asked once, in English, for every language). Which form field each block goes into: [README](README.md). Copy the text inside the blocks; placeholders in angle brackets are filled in by the maintainer.

## Store listing

### Name

Taken from the package (`extName` in `public/_locales/en/messages.json`):

```text
Tab-Bat
```

### Summary

The Chrome Web Store takes the summary from the package: `extDescription` in `public/_locales/en/messages.json`, today "Manage windows and tabs as a tree". To show the longer one below instead, change `extDescription` (at most 132 characters) in a release.

```text
Windows and tabs as a tree: keep closed windows, sort them into lists, sync through your own storage location. Open source.
```

### Description

```text
Tab-Bat shows all your browser windows and their tabs as one tree, in a window of its own. It keeps the windows you close: named ones for good, the others in the archive for a while.

WHAT IT DOES

• The tree: windows and tabs, tabs nested below the tab they came from, notes, separators and sections, and the browser's tab groups. The numbers at the top show how many of all windows and tabs are open, such as "4/25".
• Close and keep: the windows you close are kept. Named and favorite ones stay for good as saved windows, the others go to the archive for a while. With "Keep in the list" a window without a name stays for good too, and with "Move to the archive" you put one away yourself. A click opens them again, as a whole or tab by tab. A window you work through tab by tab shows "Opens next" at the tab that opens next, also on your other devices, and with "Queue ›" you line up the tabs that open first.
• Memory and start: unload tabs you do not need now, and open a big saved window without loading its tabs. "Get missing titles" gets the titles of saved tabs that show only their address. Windows and sections marked with "Open at start" open when the browser starts.
• Lists: windows belong to lists, for example "Work" and "Home". Each device chooses which lists it loads. "Sort windows ›" puts a list's or section's windows in order once, by name, tab count or last used. Lists new to a device arrive as not loaded until you choose to load them.
• Private windows show in the tree while they are open. Tab-Bat never stores them unless you keep one in a list, add a link or page from one after Tab-Bat asks, or let a private list open its windows privately. A private list has a key of its own. (Allow Tab-Bat in Incognito to see them.)
• Search in the tree, and from the address bar with the keyword "tb". If you switch it on, the search also covers the text of the pages open at that moment and of those you load later. This is off by default, and the text stays on your device. "Filter by state" next to the search shows only open entries, only saved ones or only favorites.
• Built for large trees: hundreds of windows and thousands of tabs stay smooth.
• Favorites and a quick list (Alt+Shift+F), keyboard shortcuts for almost everything, undo and redo.
• Right-click menus: "Tab-Bat: Add link to ›" on a link puts it into a window or tab group. If that window is open, the link opens there in the background; otherwise it is saved for later. On the page itself, "Tab-Bat › Add this page to ›" adds a copy of the page the same way, and the page stays open. "Tab-Bat › Move this tab to ›" moves the tab itself, with the tabs below it in the tree. "Move ›" in the tree offers the same targets. Each menu can be switched off in the settings.
• The tree in the browser's side panel (Alt+Shift+S opens and closes it), and docking: the Tab-Bat window at the edge of the screen, browser windows next to it.
• Sync without an account: a storage location you choose keeps your lists outside the browser and syncs them between your devices. This works between Chrome and Firefox too. It can be a folder that your cloud's program syncs (OneDrive, Dropbox, Google Drive, Nextcloud, Syncthing …), a WebDAV server, or a Tab-Bat server you run yourself. By default everything is encrypted on your device, with a key only your devices have.
• Safety net: automatic backups, and a backup into the download folder if you want one. Export and import, also of bookmark files and of the export files of the extension named at the end.
• More than one browser profile: give each a name and a color (off by default). The name shows in the title of the Tab-Bat window, the color in a strip at the top, and the first letter on the toolbar icon.
• Interface in English and German; light, dark and high-contrast themes.

PRIVACY

Without a storage location, everything stays in the browser. With one, your lists go only to the place you set up, end-to-end encrypted by default. Nothing goes to the developer, and there are no analytics.

There is no account, no server of the developer, no tracking and no advertising. Like the browser itself, the tree may load a tab's icon from the tab's website. "Get missing titles" opens the pages of saved tabs for a moment, only when you choose it, and the websites see a visit. What is stored where, and what a storage location can still see: https://tab-bat.com/en/privacy/

PERMISSIONS

Tab-Bat needs access to your tabs and tab groups to show them. It also has a few permissions the browser does not warn about, such as the one for regular sync rounds. Permissions that reach further are asked for only when you switch on the feature that needs them, and given back when you switch it off. These are access to a WebDAV or Tab-Bat server address when you connect it, access to all pages for the search in the text of pages, and downloads for the backup into the download folder.

OPEN SOURCE

Tab-Bat is free software under the GNU Affero General Public License (AGPL-3.0-or-later). Source code, questions and bug reports: https://github.com/tab-bat/tab-bat

Tab-Bat is inspired by Tabs Outliner and imports its export files. It is an independent program without any code from it and has no affiliation with its developer.
```

### Category

Suggestion: Productivity › Workflow & Planning. Alternative: Make Chrome Yours › Functionality & UI. Pick from the list the dashboard offers at the time.

### Language

English. The German listing is [chrome-de.md](chrome-de.md).

### Graphics

From `npm run screenshots` (needs the test browsers), in `local/store/chrome/en/`: the screenshots `01`–`05` (1280×800; the store takes five, so the sixth waits in `extra/` in case the dashboard ever takes one more) and the small promo tile `promo-440x280`. Which picture shows what: [README](README.md#screenshots). The store icon (128×128) is `public/icon/128.png`.

### Additional fields

- Official URL: https://tab-bat.com/ (once the domain is verified in the Google Search Console)
- Homepage URL: https://tab-bat.com/
- Support URL: https://github.com/tab-bat/tab-bat/issues
- Mature content: no

## Privacy practices

### Single purpose

```text
Tab-Bat manages the browser's windows and tabs as a tree, and keeps closed windows so that they can be opened again.
```

### Permission justifications

One block per permission of the Chrome manifest (`permissions`, `optional_permissions`, `optional_host_permissions` in `wxt.config.ts`). A unit test (`src/lib/store-texts.test.ts`) checks that the headings below are exactly those permissions. The longer table is in [PRIVACY.md](../PRIVACY.md#permissions).

#### `tabs`

```text
Reads the open windows and tabs (address, title, icon) to show them in the tree, and opens, moves and closes them when the user asks. The windows the user closes are kept, named ones for good, the others in the archive for a while, so that they can be opened again. This is the core of the extension. When the user chooses "Get missing titles" or "Get title again", the page of each saved tab concerned opens for a moment in the background, its title and icon are taken, and it closes again. An experiment (Labs in the settings, off by default) opens these pages in a minimized private window instead. Never by itself, and never for tabs of private windows or private lists.
```

#### `tabGroups`

```text
Shows the browser's tab groups in the tree and keeps them (name, color, which tabs) when a window is saved and opened again.
```

#### `storage`

```text
Keeps the settings and the state of the views (which entries are collapsed, window positions) in the extension's own storage.
```

#### `unlimitedStorage`

```text
The tree of a heavy user holds thousands of windows and tabs plus automatic backups of them. Without this permission the browser may refuse to save them when the disk runs nearly full, and the user's saved windows could be lost.
```

#### `alarms`

```text
Starts a sync round with the storage locations the user set up every few minutes, also while the background service worker sleeps.
```

#### `system.display`

```text
Before a window opens at a remembered position, checks that this position is still on a connected screen, so that no window opens off screen. Also used to dock the Tab-Bat window at the edge of a screen when the user switches docking on.
```

#### `favicon`

```text
Shows the icons of tabs in the tree from the browser's own icon store, before the page's own icon is asked for from its website. This avoids loading icons over the network.
```

#### `sidePanel`

```text
Shows Tab-Bat in the browser's side panel when the user opens it (keyboard shortcut, the button in the quick list at the toolbar icon, or the browser's side panel menu). The same shortcut closes the panel again in the current window.
```

#### `contextMenus`

```text
Adds three entries to the browser's right-click menu. "Tab-Bat: Add link to" on links puts the link into one of the user's windows or tab groups in Tab-Bat. Only the link the user right-clicked is read, when they pick an entry. On a page, "Tab-Bat › Add this page to" does the same with that page; its address and title come from its tab, and the page stays open. "Tab-Bat › Move this tab to" on a page moves that tab, with the tabs below it in Tab-Bat's tree, to the window or tab group the user picks. Used in a private window, each entry asks first. Each entry can be switched off in the settings.
```

#### `downloads`

```text
Optional, asked for when the user switches on the backup into the download folder (off by default): writes a backup file into Downloads/Tab-Bat daily or weekly and removes the oldest of those files. Given back when the user switches it off.
```

#### `activeTab`

```text
When the user picks "Tab-Bat: Add link to" in the menu on a link, the extension reads the label of that link in the tab where the menu was used. The label is the link's title or visible text, or that of another link to the same address beside it, such as a video title next to its thumbnail. With it the link is saved with a readable title instead of its bare address, because Chrome gives no link text with the menu click. Only that tab is read, only right after the user's click, and never in private windows. The label becomes the saved entry's title, like a tab's title, and syncs with the list where the user set up a storage location, end-to-end encrypted by default. Nothing else is kept or sent.
```

#### `scripting`

```text
Two uses. (1) With activeTab: when the user picks "Tab-Bat: Add link to" in the menu on a link, it reads the label of that link in that one tab, as the title of the saved entry. The label is the link's title or text, or that of another link to the same address beside it. Chrome gives no link text with the click. The label becomes the saved entry's title, like any title. (2) Only with access to all pages, which is optional and asked for when the user switches on "Also search the text of pages" (off by default). Then it reads a short part of the pages open at that moment and of each page the user loads (description, headings, or else its beginning), so that the local search finds pages by their text. The page text for the search stays on the device and is never sent anywhere. Pages in private windows are never read, nor pages in private lists for the search.
```

#### `<all_urls>`

Not asked for: the dashboard shows no field for an optional host permission. Kept for the record and for a reviewer who asks.

```text
Optional host permission, never held at install. Asked for in two cases, each in the user's click. (1) Access to all pages, together with scripting, when the user switches on the search in the text of pages (see scripting). It is given back when the search is switched off. (2) Access to the server name of the WebDAV or Tab-Bat server the user enters as a storage location (or takes over from a settings file or setup code), with its scheme, on any port, so that the extension can read and write the user's encrypted lists there. Firefox lets no request through with access limited to one port, and the extension asks the same way in both browsers. That access is given back when the storage location is removed or forgotten.
```

### Remote code

```text
No, I am not using remote code. All code is in the package; nothing is fetched or evaluated at run time.
```

### Data usage

What Tab-Bat handles, for the checkboxes "What user data do you plan to collect from users now or in the future?". Nothing reaches the developer; data leaves the browser only to a storage location the user sets up, encrypted by default. Tick:

- **Web history:** yes. The addresses and titles of the user's tabs are the content of the tree; with a WebDAV or Tab-Bat server as storage location they are sent there, end-to-end encrypted unless the user chose no encryption. "Get missing titles" opens saved pages for a moment in the background, only when the user chooses it, and their titles and icons are stored like those of any tab.
- **Website content:** yes, if the form counts data that stays on the device: with "Also search the text of pages" switched on (off by default), a short part of each page's text is stored locally for the search. It never leaves the device. And, for "Tab-Bat: Add link to", the label of the link the user picked, stored as the saved entry's title (covered under Web history: it syncs like every title). "Tab-Bat › Add this page to" and "Tab-Bat › Move this tab to" store only the tab's address and title, like any tab (Web history).
- **Authentication information:** yes: the WebDAV password or the Tab-Bat server token the user enters is stored in the browser and sent only to that server, as its login.
- Personally identifiable information, health, financial and payment information, personal communications, location, user activity: no.

(The Firefox declaration names only browsing activity, because Mozilla counts only data that leaves the browser and a login sent to its own server; see [decision 0015](../decisions/0015-permissions-privacy.md). Whether the Chrome form expects data that stays on the device is for the maintainer to decide when filling it in; ticking it is the careful choice.)

Certify all three:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

### Privacy policy URL

```text
https://tab-bat.com/en/privacy/
```

(The website shows PRIVACY.md from the newest release tag; see RELEASING step 8: the website is deployed before an upload when the statement changed.)
